"""Offline neural OCR engine powered by RapidOCR ONNX + OpenCV preprocessing + PyMuPDF searchable PDF layer."""

from __future__ import annotations

import io
import re
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import pymupdf
from PIL import Image, ImageOps

from backend.config import MAX_OCR_PAGES

_OCR_INSTANCE = None


def get_ocr_engine():
    """Lazy-load RapidOCR ONNX engine once per process."""
    global _OCR_INSTANCE
    if _OCR_INSTANCE is None:
        from rapidocr_onnxruntime import RapidOCR

        _OCR_INSTANCE = RapidOCR()
    return _OCR_INSTANCE


def preprocess_for_ocr(img_rgb: np.ndarray, enhance: bool = True, deskew: bool = True) -> np.ndarray:
    """Optional contrast boost, denoising, and gentle deskew for scanned documents."""
    out = img_rgb.copy()
    if enhance:
        gray = cv2.cvtColor(out, cv2.COLOR_RGB2GRAY)
        # Gentle adaptive contrast using CLAHE
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        enhanced = clahe.apply(gray)
        out = cv2.cvtColor(enhanced, cv2.COLOR_GRAY2RGB)
    if deskew:
        out = _deskew_image(out)
    return out


def _deskew_image(img_rgb: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    coords = np.column_stack(np.where(thresh > 0))
    if len(coords) < 200:
        return img_rgb
    angle = cv2.minAreaRect(coords)[-1]
    if angle < -45:
        angle = -(90 + angle)
    else:
        angle = -angle
    # Only apply small skew corrections to avoid accidental 90-degree flips
    if abs(angle) < 0.5 or abs(angle) > 15:
        return img_rgb
    h, w = img_rgb.shape[:2]
    center = (w // 2, h // 2)
    mat = cv2.getRotationMatrix2D(center, angle, 1.0)
    return cv2.warpAffine(
        img_rgb, mat, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )


def enhance_scan_image(pil_img: Image.Image, mode: str = "clean", deskew: bool = True) -> Image.Image:
    """Enhance camera photo of a document for Scan-to-PDF."""
    img = ImageOps.exif_transpose(pil_img).convert("RGB")
    arr = np.array(img)
    if deskew:
        arr = _deskew_image(arr)
    if mode == "bw":
        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
        blur = cv2.GaussianBlur(gray, (3, 3), 0)
        bw = cv2.adaptiveThreshold(
            blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 21, 10
        )
        return Image.fromarray(bw).convert("RGB")
    if mode == "grayscale":
        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        return Image.fromarray(clahe.apply(gray)).convert("RGB")
    if mode == "clean":
        # Remove mild uneven shadows by dividing by large median/blur background
        lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        bg = cv2.GaussianBlur(l_ch, (0, 0), sigmaX=25, sigmaY=25)
        bg = np.clip(bg, 1, 255)
        norm = np.clip((l_ch.astype(np.float32) / bg.astype(np.float32)) * 235.0, 0, 255).astype(np.uint8)
        clahe = cv2.createCLAHE(clipLimit=1.5, tileGridSize=(8, 8))
        norm = clahe.apply(norm)
        merged = cv2.merge([norm, a_ch, b_ch])
        return Image.fromarray(cv2.cvtColor(merged, cv2.COLOR_LAB2RGB))
    return Image.fromarray(arr)


def _parse_page_range(spec: str, total_pages: int) -> set[int]:
    """Parse 1-based page range string (e.g. '1-5, 8, 12-') into 0-based indices."""
    text = (spec or "").strip()
    if not text:
        return set(range(total_pages))
    selected: set[int] = set()
    for part in text.replace(";", ",").split(","):
        tok = part.strip()
        if not tok:
            continue
        if "-" in tok:
            pieces = tok.split("-", 1)
            start = int(pieces[0].strip()) if pieces[0].strip() else 1
            end = int(pieces[1].strip()) if pieces[1].strip() else total_pages
            for p in range(max(1, start), min(total_pages, end) + 1):
                selected.add(p - 1)
        else:
            p = int(tok)
            if 1 <= p <= total_pages:
                selected.add(p - 1)
    if not selected:
        raise ValueError(f"Page range '{text}' does not match any page in this {total_pages}-page PDF.")
    return selected


def _ocr_array_internal(img_rgb: np.ndarray, enhance: bool = True, deskew: bool = False) -> tuple[list[dict[str, Any]], str, float, np.ndarray]:
    """Run RapidOCR and also return the exact deskewed RGB frame used for box coordinates."""
    engine = get_ocr_engine()
    base_rgb = _deskew_image(img_rgb) if deskew else img_rgb
    prepped = preprocess_for_ocr(base_rgb, enhance=enhance, deskew=False)
    result, _elapsed = engine(prepped)
    items: list[dict[str, Any]] = []
    if not result:
        return items, "", 0.0, base_rgb

    parsed = []
    for entry in result:
        pts, text, conf = entry[0], str(entry[1]).strip(), float(entry[2])
        if not text:
            continue
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
        parsed.append({"box": [x0, y0, x1, y1], "quad": pts, "text": text, "confidence": conf})

    parsed.sort(key=lambda r: (round(r["box"][1] / 12), r["box"][0]))
    text_lines = [r["text"] for r in parsed]
    avg_conf = sum(r["confidence"] for r in parsed) / len(parsed) if parsed else 0.0
    return parsed, "\n".join(text_lines), avg_conf, base_rgb


def ocr_image_array(img_rgb: np.ndarray, enhance: bool = True, deskew: bool = False) -> tuple[list[dict[str, Any]], str, float]:
    """Run RapidOCR on an RGB numpy array. Returns (boxes, plain_text, avg_confidence)."""
    parsed, text, avg_conf, _ = _ocr_array_internal(img_rgb, enhance=enhance, deskew=deskew)
    return parsed, text, avg_conf


def _overlay_invisible_text(
    page: pymupdf.Page,
    items: list[dict[str, Any]],
    img_w: int,
    img_h: int,
    rect: pymupdf.Rect,
) -> None:
    scale_x = rect.width / img_w
    scale_y = rect.height / img_h
    ox, oy = rect.x0, rect.y0
    for item in items:
        x0, y0, x1, y1 = item["box"]
        px0, py0, px1, py1 = ox + x0 * scale_x, oy + y0 * scale_y, ox + x1 * scale_x, oy + y1 * scale_y
        box_h = max(4.0, py1 - py0)
        box_w = max(4.0, px1 - px0)
        fontsize = max(4.0, min(72.0, box_h * 0.85))
        txt = item["text"]
        est_w = max(1.0, len(txt) * fontsize * 0.5)
        if est_w > box_w * 1.15:
            fontsize = max(3.5, fontsize * (box_w / est_w))
        baseline = pymupdf.Point(px0, py1 - box_h * 0.12)
        try:
            page.insert_text(baseline, txt, fontsize=fontsize, fontname="helv", render_mode=3)
        except Exception:
            ascii_txt = txt.encode("latin-1", "replace").decode("latin-1")
            page.insert_text(baseline, ascii_txt, fontsize=fontsize, fontname="helv", render_mode=3)


def ocr_pdf_to_searchable(
    src_path: Path,
    dest_pdf_path: Path,
    dpi: int = 200,
    enhance: bool = True,
    deskew: bool = False,
    skip_existing_text: bool = True,
    page_range: str = "",
) -> dict[str, Any]:
    """Create a searchable PDF while preserving EVERY page of the source document."""
    src = pymupdf.open(str(src_path))
    out = pymupdf.open()
    total_src_pages = len(src)
    target_indices = _parse_page_range(page_range, total_src_pages)

    all_text_pages: list[str] = []
    confidences: list[float] = []
    total_words = 0
    ocr_runs = 0
    existing_kept = 0
    copied_unchanged = 0
    skipped_limit = 0

    zoom = dpi / 72.0
    mat = pymupdf.Matrix(zoom, zoom)

    for i in range(total_src_pages):
        sp = src[i]
        rect = sp.rect

        # Never drop pages outside the selected range — copy verbatim
        if i not in target_indices:
            out.insert_pdf(src, from_page=i, to_page=i)
            copied_unchanged += 1
            continue

        existing = sp.get_text("text").strip()
        if skip_existing_text and len(existing) > 40:
            out.insert_pdf(src, from_page=i, to_page=i)
            all_text_pages.append(f"[Page {i + 1}]\n{existing}")
            total_words += len(existing.split())
            existing_kept += 1
            continue

        # Never drop pages beyond the OCR pass cap — copy verbatim
        if ocr_runs >= MAX_OCR_PAGES:
            out.insert_pdf(src, from_page=i, to_page=i)
            skipped_limit += 1
            copied_unchanged += 1
            continue

        pix = sp.get_pixmap(matrix=mat, colorspace=pymupdf.csRGB, alpha=False)
        img_rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)

        items, text, avg_conf, align_rgb = _ocr_array_internal(img_rgb, enhance=enhance, deskew=deskew)
        ocr_runs += 1
        if avg_conf > 0:
            confidences.append(avg_conf)

        # Keep vector sharpness & links when unrotated and not deskewed; otherwise draw deskewed image
        if not deskew and sp.rotation == 0:
            out.insert_pdf(src, from_page=i, to_page=i)
            new_page = out[-1]
            _overlay_invisible_text(new_page, items, pix.width, pix.height, rect)
        else:
            new_page = out.new_page(width=rect.width, height=rect.height)
            buf = io.BytesIO()
            Image.fromarray(align_rgb).save(buf, format="JPEG", quality=88, optimize=True)
            new_page.insert_image(new_page.rect, stream=buf.getvalue())
            _overlay_invisible_text(new_page, items, align_rgb.shape[1], align_rgb.shape[0], new_page.rect)

        if text:
            all_text_pages.append(f"[Page {i + 1}]\n{text}")
        total_words += len(text.split())

    out.set_metadata({"producer": "Bahubali Local OCR (RapidOCR ONNX)"})
    out.save(str(dest_pdf_path), garbage=3, deflate=True)
    out.close()
    src.close()

    extracted = "\n\n--- Page Break ---\n\n".join(all_text_pages)
    if len(extracted) > 80000:
        extracted = extracted[:80000] + "\n\n... [Preview truncated for speed; full text is inside the downloaded PDF]"

    notes: list[str] = []
    if existing_kept:
        notes.append(f"{existing_kept} page(s) already had selectable text and were kept intact.")
    if skipped_limit:
        notes.append(
            f"OCR pass cap ({MAX_OCR_PAGES} scanned pages per run) reached — {skipped_limit} additional page(s) were kept unchanged in the PDF. Use Page Range to OCR more."
        )
    if not notes and ocr_runs > 0 and total_words == 0:
        notes.append("No readable text was detected on the OCR'd pages. Try 260 DPI or enable Auto-deskew.")

    return {
        "pages_total": total_src_pages,
        "pages_processed": ocr_runs,
        "pages_existing_text": existing_kept,
        "pages_copied_unchanged": copied_unchanged,
        "pages_skipped_limit": skipped_limit,
        "word_count": total_words,
        "average_confidence": round(sum(confidences) / len(confidences), 3) if confidences else 0.0,
        "extracted_text": extracted,
        "engine": "RapidOCR ONNX (offline neural OCR)",
        "note": " ".join(notes) if notes else None,
    }


def ocr_image_file(src_path: Path, dest_pdf_path: Path | None = None, enhance: bool = True, deskew: bool = True) -> dict[str, Any]:
    """Run OCR on a standalone image file and optionally emit a searchable single-page PDF."""
    pil = ImageOps.exif_transpose(Image.open(src_path)).convert("RGB")
    img_rgb = np.array(pil)
    items, text, avg_conf, align_rgb = _ocr_array_internal(img_rgb, enhance=enhance, deskew=deskew)

    if dest_pdf_path is not None:
        h, w = align_rgb.shape[:2]
        doc = pymupdf.open()
        page = doc.new_page(width=w * 0.75, height=h * 0.75)
        buf = io.BytesIO()
        Image.fromarray(align_rgb).save(buf, format="JPEG", quality=90, optimize=True)
        page.insert_image(page.rect, stream=buf.getvalue())
        _overlay_invisible_text(page, items, w, h, page.rect)
        doc.save(str(dest_pdf_path), garbage=3, deflate=True)
        doc.close()

    return {
        "pages_total": 1,
        "pages_processed": 1,
        "word_count": len(text.split()),
        "average_confidence": round(avg_conf, 3),
        "extracted_text": text,
        "boxes": items,
        "engine": "RapidOCR ONNX (offline neural OCR)",
    }


# Regex library for sensitive PII detection (used by True Redact & Clean)
PII_PATTERNS: dict[str, re.Pattern[str]] = {
    "email": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    "phone": re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}(?!\d)"),
    "ssn": re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),
    "credit_card": re.compile(r"\b(?:\d[ -]*?){13,19}\b"),
    "ipv4": re.compile(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b"),
    "iban": re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b"),
}


def _luhn_valid(digits: str) -> bool:
    if not (13 <= len(digits) <= 19) or not digits.isdigit():
        return False
    total = 0
    for idx, ch in enumerate(reversed(digits)):
        n = int(ch)
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def find_pii_matches(text: str, categories: list[str] | None = None) -> list[dict[str, str]]:
    """Find sensitive PII strings locally with zero external API calls."""
    selected = categories or ["email", "phone", "ssn", "credit_card", "iban"]
    hits: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for cat in selected:
        pat = PII_PATTERNS.get(cat)
        if not pat:
            continue
        for m in pat.finditer(text):
            val = m.group(0).strip()
            if cat == "credit_card":
                digits = re.sub(r"\D", "", val)
                if not _luhn_valid(digits):
                    continue
            key = (cat, val)
            if key not in seen:
                seen.add(key)
                hits.append({"category": cat, "value": val})
    return hits
