"""Extract plain text from PDF and DOCX resume documents."""

from dataclasses import dataclass
import io
import logging

from app.domain.resume.exceptions import ResumeValidationError
from app.domain.resume.steps.file_validator import DOCX_MIME, PDF_MIME

logger = logging.getLogger(__name__)

MAX_PDF_PAGES = 10
OCR_TEXT_THRESHOLD = 100


@dataclass(frozen=True)
class TextExtractionResult:
    """Extracted document text plus page/OCR telemetry for downstream transparency."""

    text: str
    total_pages: int = 1
    processed_pages: int = 1
    truncated: bool = False
    ocr_pages: tuple[int, ...] = ()
    warnings: tuple[str, ...] = ()


def _extract_pdf_pages(file_bytes: bytes) -> tuple[list[str], int]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(file_bytes))
    page_count = len(reader.pages)
    pages_text = [page.extract_text() or "" for page in reader.pages[:MAX_PDF_PAGES]]
    return pages_text, page_count


def _extract_pdf_text(file_bytes: bytes) -> tuple[str, int]:
    pages_text, page_count = _extract_pdf_pages(file_bytes)
    non_empty = [text for text in pages_text if text]
    return "\n\n".join(non_empty), page_count


_DEFAULT_EXTRACT_PDF_TEXT = _extract_pdf_text


def _group_contiguous_pages(page_numbers: list[int]) -> list[tuple[int, int]]:
    if not page_numbers:
        return []
    ordered = sorted(set(page_numbers))
    ranges: list[tuple[int, int]] = []
    start = prev = ordered[0]
    for page_num in ordered[1:]:
        if page_num == prev + 1:
            prev = page_num
        else:
            ranges.append((start, prev))
            start = prev = page_num
    ranges.append((start, prev))
    return ranges


def _extract_pdf_ocr_pages(file_bytes: bytes, page_numbers: list[int]) -> dict[int, str]:
    if not page_numbers:
        return {}
    try:
        from pdf2image import convert_from_bytes
        from pytesseract import image_to_string
    except ImportError as exc:
        raise ResumeValidationError("OCR dependencies are not installed") from exc

    extracted: dict[int, str] = {}
    try:
        for start, end in _group_contiguous_pages(page_numbers):
            images = convert_from_bytes(
                file_bytes,
                dpi=250,
                first_page=start,
                last_page=end,
                thread_count=1,
                timeout=60,
            )
            for offset, image in enumerate(images):
                extracted[start + offset] = image_to_string(image, lang="vie+eng", timeout=30)
        return extracted
    except Exception as exc:
        raise ResumeValidationError(f"PDF OCR failed: {exc}") from exc


def _extract_pdf_with_ocr(file_bytes: bytes) -> str:
    pages = _extract_pdf_ocr_pages(file_bytes, list(range(1, MAX_PDF_PAGES + 1)))
    return "\n\n".join(pages[p] for p in sorted(pages))


_DEFAULT_EXTRACT_PDF_WITH_OCR = _extract_pdf_with_ocr


def extract_pdf_with_metadata(file_bytes: bytes) -> TextExtractionResult:
    warnings: list[str] = []
    ocr_pages: list[int] = []

    if _extract_pdf_text is not _DEFAULT_EXTRACT_PDF_TEXT:
        try:
            text, page_count = _extract_pdf_text(file_bytes)
        except Exception as exc:
            raise ResumeValidationError(f"PDF text extraction failed: {exc}") from exc
        if page_count > MAX_PDF_PAGES:
            msg = f"PDF has {page_count} pages; only the first {MAX_PDF_PAGES} pages were processed."
            warnings.append(msg)
            logger.warning(msg)
        if len(text.strip()) < OCR_TEXT_THRESHOLD:
            logger.info("PDF contains little embedded text; attempting OCR")
            try:
                ocr_text = _extract_pdf_with_ocr(file_bytes)
                if ocr_text.strip():
                    text = ocr_text
                    ocr_pages = list(range(1, min(page_count, MAX_PDF_PAGES) + 1))
            except ResumeValidationError:
                if not text.strip():
                    raise
                msg = "OCR fallback failed; continuing with limited embedded text."
                warnings.append(msg)
                logger.warning(msg)
        return TextExtractionResult(
            text=text,
            total_pages=page_count,
            processed_pages=min(page_count, MAX_PDF_PAGES),
            truncated=page_count > MAX_PDF_PAGES,
            ocr_pages=tuple(ocr_pages),
            warnings=tuple(warnings),
        )

    try:
        pages_text, page_count = _extract_pdf_pages(file_bytes)
    except Exception as exc:
        raise ResumeValidationError(f"PDF text extraction failed: {exc}") from exc

    processed_pages = min(page_count, MAX_PDF_PAGES)
    truncated = page_count > MAX_PDF_PAGES
    if truncated:
        msg = f"PDF has {page_count} pages; only the first {MAX_PDF_PAGES} pages were processed."
        warnings.append(msg)
        logger.warning(msg)

    sparse_pages = [
        idx + 1
        for idx, page_text in enumerate(pages_text)
        if len(page_text.strip()) < OCR_TEXT_THRESHOLD
    ]
    if sparse_pages:
        logger.info("Running OCR for sparse PDF pages %s", sparse_pages)
        try:
            if _extract_pdf_with_ocr is not _DEFAULT_EXTRACT_PDF_WITH_OCR:
                whole_ocr = _extract_pdf_with_ocr(file_bytes).strip()
                if whole_ocr:
                    combined = "\n\n".join(t for t in pages_text if t.strip())
                    if len(whole_ocr) > len(combined):
                        logger.info("Extracted %d characters from PDF (OCR fallback)", len(whole_ocr))
                        return TextExtractionResult(
                            text=whole_ocr,
                            total_pages=page_count,
                            processed_pages=processed_pages,
                            truncated=truncated,
                            ocr_pages=tuple(sparse_pages),
                            warnings=tuple(warnings),
                        )
            else:
                ocr_map = _extract_pdf_ocr_pages(file_bytes, sparse_pages)
                for page_num in sparse_pages:
                    candidate = (ocr_map.get(page_num) or "").strip()
                    if candidate and len(candidate) > len(pages_text[page_num - 1].strip()):
                        pages_text[page_num - 1] = candidate
                        ocr_pages.append(page_num)
        except ResumeValidationError:
            if not any(text.strip() for text in pages_text):
                raise
            msg = f"OCR fallback failed for pages {sparse_pages}; continuing with partial embedded text."
            warnings.append(msg)
            logger.warning(msg)

    text = "\n\n".join(page_text for page_text in pages_text if page_text.strip())
    logger.info("Extracted %d characters from PDF", len(text))
    return TextExtractionResult(
        text=text,
        total_pages=page_count,
        processed_pages=processed_pages,
        truncated=truncated,
        ocr_pages=tuple(ocr_pages),
        warnings=tuple(warnings),
    )


def extract_text_from_pdf(file_bytes: bytes) -> str:
    return extract_pdf_with_metadata(file_bytes).text


def extract_text_from_docx(file_bytes: bytes) -> str:
    from docx import Document

    try:
        document = Document(io.BytesIO(file_bytes))
        parts: list[str] = []

        def append(value: str) -> None:
            cleaned = value.strip()
            if cleaned:
                parts.append(cleaned)

        for paragraph in document.paragraphs:
            append(paragraph.text)

        for table in document.tables:
            for row in table.rows:
                append(" | ".join(cell.text.strip() for cell in row.cells))

        for section in document.sections:
            for container in (section.header, section.footer):
                for paragraph in container.paragraphs:
                    append(paragraph.text)

        # Text boxes are not exposed by python-docx's high-level API.
        for node in document.element.xpath(".//w:txbxContent//w:t"):
            append(node.text or "")

        result = "\n".join(parts)
        logger.info("Extracted %d characters from DOCX", len(result))
        return result
    except Exception as exc:
        raise ResumeValidationError(f"DOCX text extraction failed: {exc}") from exc


def extract_text_with_metadata(file_bytes: bytes, mime_type: str) -> TextExtractionResult:
    if mime_type == PDF_MIME:
        return extract_pdf_with_metadata(file_bytes)
    if mime_type == DOCX_MIME:
        return TextExtractionResult(text=extract_text_from_docx(file_bytes))
    raise ResumeValidationError(f"Unsupported MIME type: {mime_type}")


def extract_text(file_bytes: bytes, mime_type: str) -> str:
    return extract_text_with_metadata(file_bytes, mime_type).text
