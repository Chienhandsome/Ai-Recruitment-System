"""Verify the expected signer sequence against the SmartCA trust bundle."""
import sys

from pyhanko.keys import load_certs_from_pemder
from pyhanko.pdf_utils import generic
from pyhanko.pdf_utils.misc import PdfReadError
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.diff_analysis import DEFAULT_DIFF_POLICY, DiffResult, ModificationLevel
from pyhanko.sign.diff_analysis.form_rules_api import FormUpdatingRule
from pyhanko.sign.diff_analysis.policies import StandardDiffPolicy
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko.sign.validation.errors import SignatureValidationError
from pyhanko.sign.validation.status import SignatureCoverageLevel
from pyhanko_certvalidator import ValidationContext


class PdfRejected(ValueError):
    pass


class EmptyFormBaseline:
    def __init__(self, revision, signature_flags):
        self.revision_resolver = revision
        self.root = generic.DictionaryObject(revision.root)
        form = generic.DictionaryObject({generic.pdf_name("/Fields"): generic.ArrayObject()})
        if isinstance(signature_flags, generic.NumberObject) and signature_flags in (1, 3):
            form[generic.pdf_name("/SigFlags")] = signature_flags
        self.root[generic.pdf_name("/AcroForm")] = form

    def __getattr__(self, name):
        return getattr(self.revision_resolver, name)


class SigningFormRule(FormUpdatingRule):
    def apply(self, old, new):
        # pyHanko 0.38.1 requires two dictionaries to compare form fields.
        # Adapt only the form rule; the other rules see the real prior catalog.
        if "/AcroForm" not in old.root:
            if "/AcroForm" not in new.root:
                return
            new_form = new.root["/AcroForm"]
            if isinstance(new_form, generic.DictionaryObject):
                old = EmptyFormBaseline(old, new_form.get("/SigFlags"))
        yield from super().apply(old, new)


SIGNING_DIFF_POLICY = StandardDiffPolicy(
    global_rules=DEFAULT_DIFF_POLICY.global_rules,
    form_rule=SigningFormRule(DEFAULT_DIFF_POLICY.form_rule.field_rules),
)


def verify_pdf(baseline, stream, context, fingerprints):
    original = PdfFileReader(baseline)
    reader = PdfFileReader(stream)
    signatures = reader.embedded_signatures
    previous_fields = {signature.field_name for signature in original.embedded_signatures}
    new_fields = {signature.field_name for signature in signatures} - previous_fields
    # Compare against the input revision even when the signature creates AcroForm.
    changes = SIGNING_DIFF_POLICY.review_file(reader, original.xrefs.total_revisions - 1)
    if (
        not isinstance(changes, DiffResult)
        or changes.modification_level > ModificationLevel.FORM_FILLING
        or not changes.changed_form_fields <= new_fields
    ):
        raise PdfRejected("The signing result modified fields or content outside the new signatures")
    if len(signatures) != len(fingerprints):
        raise PdfRejected("Unexpected signature count")
    for index, (signature, fingerprint) in enumerate(zip(signatures, fingerprints)):
        status = validate_pdf_signature(
            signature, signer_validation_context=context, diff_policy=SIGNING_DIFF_POLICY
        )
        if not status.bottom_line or signature.signer_cert.sha256.hex() != fingerprint:
            raise PdfRejected("Invalid signature or certificate mismatch")
        if index == len(signatures) - 1 and status.coverage != SignatureCoverageLevel.ENTIRE_FILE:
            raise PdfRejected("The final signature does not cover the entire file")


def main():
    source, pdf, roots, *fingerprints = sys.argv[1:]
    context = ValidationContext(
        trust_roots=list(load_certs_from_pemder([roots])), allow_fetching=False
    )
    with open(source, "rb") as baseline, open(pdf, "rb") as stream:
        verify_pdf(baseline, stream, context, fingerprints)


if __name__ == "__main__":
    try:
        main()
    except (PdfRejected, PdfReadError, SignatureValidationError) as error:
        print(error, file=sys.stderr)
        sys.exit(42)  # The caller distinguishes PDF rejection from execution failure.
