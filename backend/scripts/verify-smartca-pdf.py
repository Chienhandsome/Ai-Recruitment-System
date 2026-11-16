"""Verify the expected signer sequence against the SmartCA trust bundle."""
import sys

from pyhanko.keys import load_certs_from_pemder
from pyhanko.sign.diff_analysis import DEFAULT_DIFF_POLICY, DiffResult, ModificationLevel
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko.sign.validation.status import SignatureCoverageLevel
from pyhanko_certvalidator import ValidationContext


def main():
    source, pdf, roots, *fingerprints = sys.argv[1:]
    context = ValidationContext(
        trust_roots=list(load_certs_from_pemder([roots])), allow_fetching=False
    )
    with open(source, "rb") as baseline, open(pdf, "rb") as stream:
        original = PdfFileReader(baseline)
        reader = PdfFileReader(stream)
        signatures = reader.embedded_signatures
        previous_fields = {signature.field_name for signature in original.embedded_signatures}
        new_fields = {signature.field_name for signature in signatures} - previous_fields
        # The first signature can introduce the form dictionary. Once it
        # exists, permit only the fields for newly added signatures to change.
        if "/AcroForm" in original.root:
            changes = DEFAULT_DIFF_POLICY.review_file(reader, original.xrefs.total_revisions - 1)
            if (
                not isinstance(changes, DiffResult)
                or changes.modification_level > ModificationLevel.FORM_FILLING
                or not changes.changed_form_fields <= new_fields
            ):
                raise ValueError("The signing result modified fields or content outside the new signatures")
        if len(signatures) != len(fingerprints):
            raise ValueError("Unexpected signature count")
        for index, (signature, fingerprint) in enumerate(zip(signatures, fingerprints)):
            status = validate_pdf_signature(signature, signer_validation_context=context)
            if not status.bottom_line or signature.signer_cert.sha256.hex() != fingerprint:
                raise ValueError("Invalid signature or certificate mismatch")
            if index == len(signatures) - 1 and status.coverage != SignatureCoverageLevel.ENTIRE_FILE:
                raise ValueError("The final signature does not cover the entire file")


if __name__ == "__main__":
    main()
