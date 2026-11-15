import io

from docx import Document

from app.domain.resume.steps import text_extractor


def test_docx_extractor_reads_paragraph_table_header_and_footer():
    document = Document()
    document.add_paragraph("Backend engineer")
    table = document.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "Python"
    table.cell(0, 1).text = "FastAPI"
    document.sections[0].header.paragraphs[0].text = "Candidate CV"
    document.sections[0].footer.paragraphs[0].text = "Page footer"
    stream = io.BytesIO()
    document.save(stream)

    result = text_extractor.extract_text_from_docx(stream.getvalue())

    assert "Backend engineer" in result
    assert "Python | FastAPI" in result
    assert "Candidate CV" in result
    assert "Page footer" in result


def test_pdf_extractor_uses_ocr_when_embedded_text_is_short(monkeypatch):
    monkeypatch.setattr(
        text_extractor,
        "_extract_pdf_text",
        lambda _: ("too short", 1),
    )
    monkeypatch.setattr(
        text_extractor,
        "_extract_pdf_with_ocr",
        lambda _: "OCR extracted resume text",
    )

    assert text_extractor.extract_text_from_pdf(b"pdf") == (
        "OCR extracted resume text"
    )


def test_pdf_extractor_ocrs_only_sparse_pages_in_hybrid_pdf(monkeypatch):
    page_1 = "Nguyen Van A - Senior Backend Engineer with 5 years of FastAPI, Python, PostgreSQL experience." * 2
    page_3 = "Projects & Certifications: AWS Solutions Architect Associate, Kubernetes Administrator, Built microservices." * 2
    monkeypatch.setattr(
        text_extractor,
        "_extract_pdf_pages",
        lambda _: ([page_1, "", page_3], 3),
    )
    requested_pages: list[list[int]] = []

    def fake_ocr_pages(_file_bytes: bytes, page_numbers: list[int]) -> dict[int, str]:
        requested_pages.append(list(page_numbers))
        return {2: "Scanned Experience: Led payment reconciliation pipeline at FinTech Corp"}

    monkeypatch.setattr(text_extractor, "_extract_pdf_ocr_pages", fake_ocr_pages)

    meta = text_extractor.extract_pdf_with_metadata(b"hybrid-pdf")

    assert requested_pages == [[2]]
    assert page_1 in meta.text
    assert "Scanned Experience: Led payment reconciliation pipeline" in meta.text
    assert page_3 in meta.text
    assert meta.total_pages == 3
    assert meta.processed_pages == 3
    assert meta.truncated is False
    assert meta.ocr_pages == (2,)
    assert meta.warnings == ()


def test_pdf_extractor_reports_truncation_metadata_when_exceeding_max_pages(monkeypatch):
    long_pages = [f"Page {idx} " + ("Backend engineering experience summary. " * 4) for idx in range(1, 11)]
    monkeypatch.setattr(
        text_extractor,
        "_extract_pdf_pages",
        lambda _: (long_pages, 12),
    )

    meta = text_extractor.extract_pdf_with_metadata(b"long-pdf")

    assert meta.total_pages == 12
    assert meta.processed_pages == 10
    assert meta.truncated is True
    assert any("12" in w and "10" in w for w in meta.warnings)


def test_pdf_extractor_partial_ocr_failure_keeps_embedded_pages_with_warning(monkeypatch):
    from app.domain.resume.exceptions import ResumeValidationError

    page_1 = "Embedded profile text with enough characters to exceed the per-page OCR threshold cleanly." * 2
    monkeypatch.setattr(
        text_extractor,
        "_extract_pdf_pages",
        lambda _: ([page_1, ""], 2),
    )

    def fail_ocr(_file_bytes: bytes, _page_numbers: list[int]) -> dict[int, str]:
        raise ResumeValidationError("tesseract missing")

    monkeypatch.setattr(text_extractor, "_extract_pdf_ocr_pages", fail_ocr)

    meta = text_extractor.extract_pdf_with_metadata(b"partial-pdf")

    assert page_1 in meta.text
    assert meta.ocr_pages == ()
    assert any("OCR" in w for w in meta.warnings)


def test_conftest_optional_dataset_skips_when_missing(monkeypatch, tmp_path):
    import pytest
    import tests.conftest as test_conftest

    monkeypatch.setattr(test_conftest, "DATA_DIR", tmp_path / "nonexistent-dataset-dir")
    with pytest.raises(pytest.skip.Exception):
        test_conftest._load_optional_dataset("evaluation_requests.json")
