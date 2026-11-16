import importlib.util
import unittest
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from asn1crypto import keys, x509 as asn1_x509
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from pyhanko.pdf_utils import generic, writer
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign import fields, signers
from pyhanko.sign.diff_analysis import DiffResult, ModificationLevel
from pyhanko_certvalidator import ValidationContext
from pyhanko_certvalidator.registry import SimpleCertificateStore


spec = importlib.util.spec_from_file_location(
    "smartca_verifier", Path(__file__).with_name("verify-smartca-pdf.py")
)
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


def fixture_signer(name):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, name)])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=1))
        .sign(key, hashes.SHA256())
    )
    return signers.SimpleSigner(
        signing_cert=asn1_x509.Certificate.load(cert.public_bytes(serialization.Encoding.DER)),
        signing_key=keys.PrivateKeyInfo.load(key.private_bytes(
            serialization.Encoding.DER,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )),
        cert_registry=SimpleCertificateStore(),
    )


def sign(source, signer, field_name):
    return signers.sign_pdf(
        IncrementalPdfFileWriter(BytesIO(source)),
        signers.PdfSignatureMetadata(field_name=field_name),
        signer=signer,
        new_field_spec=fields.SigFieldSpec(field_name, box=(20, 20, 140, 60)),
    ).getvalue()


class SmartCaPdfTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pdf = writer.PdfFileWriter()
        contents = pdf.add_object(generic.StreamObject(stream_data=b"q Q"))
        pdf.insert_page(writer.PageObject(contents, (0, 0, 300, 300)))
        source = BytesIO()
        pdf.write(source)
        cls.source = source.getvalue()
        cls.employer = fixture_signer("Fixture employer")
        cls.candidate = fixture_signer("Fixture candidate")
        cls.first = sign(cls.source, cls.employer, "Employer")
        cls.second = sign(cls.first, cls.candidate, "Candidate")
        cls.context = ValidationContext(
            trust_roots=[cls.employer.signing_cert, cls.candidate.signing_cert],
            allow_fetching=False,
        )

    def test_accepts_both_signatures_when_first_creates_acroform(self):
        self.assertNotIn("/AcroForm", PdfFileReader(BytesIO(self.source)).root)
        employer = self.employer.signing_cert.sha256.hex()
        candidate = self.candidate.signing_cert.sha256.hex()
        verifier.verify_pdf(BytesIO(self.source), BytesIO(self.first), self.context, [employer])
        verifier.verify_pdf(BytesIO(self.first), BytesIO(self.second), self.context, [employer, candidate])

    def test_enforces_diff_policy_on_first_signature(self):
        with patch.object(
            verifier.SIGNING_DIFF_POLICY,
            "review_file",
            return_value=DiffResult(ModificationLevel.OTHER, set()),
        ):
            with self.assertRaisesRegex(ValueError, "outside the new signatures"):
                verifier.verify_pdf(
                    BytesIO(self.source), BytesIO(self.first), self.context,
                    [self.employer.signing_cert.sha256.hex()],
                )

    def test_diff_policy_rejects_an_unrelated_page_edit(self):
        pdf = IncrementalPdfFileWriter(BytesIO(self.source))
        page_ref, _ = pdf.find_page_for_modification(0)
        page_ref.get_object()[generic.pdf_name("/Rotate")] = generic.NumberObject(90)
        pdf.mark_update(page_ref)
        edited = BytesIO()
        pdf.write(edited)

        with self.assertRaisesRegex(verifier.PdfRejected, "outside the new signatures"):
            verifier.verify_pdf(BytesIO(self.source), edited, self.context, [])


if __name__ == "__main__":
    unittest.main()
