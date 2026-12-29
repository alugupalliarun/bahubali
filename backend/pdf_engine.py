"""Core PDF engine powered by PyMuPDF (MuPDF) with true destructive redaction, editing, forms, compare, repair, security, and optimization."""

from __future__ import annotations

import base64
import difflib
import io
import re
import zipfile
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import pymupdf
from PIL import Image, ImageOps

from backend.ocr_engine import find_pii_matches


def _hex_to_rgb01(color: str | None, default: tuple[float, float, float] = (0, 0, 0)) -> tuple[float, float, float]:
    if not color:
        return default
    s = color.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6:
        return default
    try:
        return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)
    except ValueError:
        return default


def parse_page_ranges(spec: str, total_pages: int) -> list[int]:
    """Parse 1-indexed page specs like '1-3, 5, 8-10', 'odd', 'even', 'reverse' into 0-indexed page list."""
    raw = (spec or "").strip().lower()
    if not raw or raw == "all":
        return list(range(total_pages))
    if raw == "odd":
        return [i for i in range(total_pages) if (i + 1) % 2 == 1]
    if raw == "even":
        return [i for i in range(total_pages) if (i + 1) % 2 == 0]
    if raw == "reverse":
        return list(reversed(range(total_pages)))

    pages: list[int] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            bounds = part.split("-", 1)
            if len(bounds) != 2:
                raise ValueError(f"Invalid page range '{part}'.")
            a_s, b_s = bounds[0].strip(), bounds[1].strip()
            a = int(a_s) if a_s else 1
            b = int(b_s) if b_s else total_pages
            if a < 1 or b < 1 or a > total_pages or b > total_pages:
                raise ValueError(f"Page range '{part}' is out of bounds (1-{total_pages}).")
            step = 1 if a <= b else -1
            pages.extend(range(a - 1, b - 1 + step, step))
        else:
            p = int(part)
            if p < 1 or p > total_pages:
                raise ValueError(f"Page number {p} is out of bounds (1-{total_pages}).")
            pages.append(p - 1)
    if not pages:
        raise ValueError("No valid pages specified.")
    return pages


def open_pdf_safe(pdf_path: Path, password: str | None = None) -> pymupdf.Document:
    """Open PDF and handle encrypted or corrupted documents cleanly."""
    try:
        doc = pymupdf.open(str(pdf_path))
    except Exception as exc:
        raise ValueError("This PDF appears corrupted or unreadable. Try Repair PDF first.") from exc
    if doc.is_encrypted:
        if not password:
            doc.close()
            raise PermissionError("This PDF is password-protected. Please enter the password.")
        if not doc.authenticate(password):
            doc.close()
            raise PermissionError("Incorrect password for this PDF.")
    return doc


def get_pdf_info(pdf_path: Path, password: str | None = None) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    try:
        pages_meta = []
        total_images = 0
        total_annots = 0
        total_fields = 0
        total_chars = 0
        for i, p in enumerate(doc):
            r = p.rect
            imgs = len(p.get_images())
            annots = list(p.annots() or [])
            widgets = list(p.widgets() or [])
            total_images += imgs
            total_annots += len(annots)
            total_fields += len(widgets)
            total_chars += len(p.get_text("text"))
            pages_meta.append(
                {
                    "page": i + 1,
                    "width": round(r.width, 1),
                    "height": round(r.height, 1),
                    "rotation": p.rotation,
                    "images": imgs,
                    "annotations": len(annots),
                    "form_fields": len(widgets),
                }
            )
        return {
            "page_count": len(doc),
            "file_size_bytes": pdf_path.stat().st_size,
            "is_encrypted": doc.needs_pass or doc.is_encrypted,
            "metadata": {k: v for k, v in (doc.metadata or {}).items() if v},
            "has_xmp_metadata": bool(doc.get_xml_metadata()),
            "embedded_files_count": doc.embfile_count(),
            "toc_entries": len(doc.get_toc()),
            "total_images": total_images,
            "total_annotations": total_annots,
            "total_form_fields": total_fields,
            "total_text_chars": total_chars,
            "likely_scanned": total_chars < 30 * max(1, len(doc)) and total_images > 0,
            "pages": pages_meta,
        }
    finally:
        doc.close()


def render_pdf_page_png(
    pdf_path: Path,
    page_num: int = 1,
    dpi: int = 120,
    password: str | None = None,
) -> tuple[bytes, float, float]:
    doc = open_pdf_safe(pdf_path, password)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        zoom = max(0.3, min(3.5, dpi / 72.0))
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        return pix.tobytes("png"), page.rect.width, page.rect.height
    finally:
        doc.close()


def render_pdf_bg_no_text_png(
    pdf_path: Path,
    page_num: int = 1,
    dpi: int = 140,
    password: str | None = None,
    strip_images: bool = False,
) -> tuple[bytes, float, float]:
    """Render a PDF page with ONLY the text layer (and optionally embedded images) removed, preserving vector shapes/borders."""
    doc = open_pdf_safe(pdf_path, password)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        pw, ph = page.rect.width, page.rect.height
        page.add_redact_annot(page.rect, fill=False)
        page.apply_redactions(
            images=pymupdf.PDF_REDACT_IMAGE_REMOVE if strip_images else pymupdf.PDF_REDACT_IMAGE_NONE,
            graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
        )
        zoom = max(0.5, min(3.0, dpi / 72.0))
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        return pix.tobytes("png"), pw, ph
    finally:
        doc.close()


def extract_page_images(
    pdf_path: Path,
    page_num: int = 1,
    password: str | None = None,
) -> dict[str, Any]:
    """Extract embedded images on a PDF page with exact normalized coordinates and PNG data URIs for interactive resizing."""
    doc = open_pdf_safe(pdf_path, password)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        pw, ph = max(1.0, page.rect.width), max(1.0, page.rect.height)
        items: list[dict[str, Any]] = []
        seen_keys: set[tuple[int, int, int, int]] = set()

        for img_info in page.get_images(full=True):
            xref = img_info[0]
            try:
                rects = page.get_image_rects(xref)
                base = doc.extract_image(xref)
                if not base or not base.get("image"):
                    continue
                pil = Image.open(io.BytesIO(base["image"])).convert("RGBA")
                buf = io.BytesIO()
                pil.save(buf, format="PNG")
                data_url = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
            except Exception:
                continue

            for r in rects:
                key = (round(r.x0), round(r.y0), round(r.x1), round(r.y1))
                if key in seen_keys or r.width < 8 or r.height < 8:
                    continue
                seen_keys.add(key)
                items.append(
                    {
                        "id": f"p{page_num}_img{len(items)}",
                        "xref": xref,
                        "x0": round(max(0.0, r.x0) / pw * 100, 3),
                        "y0": round(max(0.0, r.y0) / ph * 100, 3),
                        "x1": round(min(pw, r.x1) / pw * 100, 3),
                        "y1": round(min(ph, r.y1) / ph * 100, 3),
                        "nat_w": pil.width,
                        "nat_h": pil.height,
                        "dataUrl": data_url,
                    }
                )
        return {"page": idx + 1, "page_width": round(pw, 2), "page_height": round(ph, 2), "images": items}
    finally:
        doc.close()


def _span_to_html(span: dict[str, Any], detected_fonts: dict[str, dict[str, Any]] | None = None) -> str:
    import html as _html
    from backend.fonts import match_local_font

    raw = str(span.get("text", ""))
    if not raw:
        return ""
    esc = _html.escape(raw)
    pdf_font = str(span.get("font", "") or "")
    flags = int(span.get("flags", 0))
    info = match_local_font(pdf_font, raw)
    if detected_fonts is not None and info["key"] not in detected_fonts:
        detected_fonts[info["key"]] = {
            "key": info["key"],
            "name": info["name"],
            "css": info["css_family"],
            "pdf_font": info["pdf_font"],
            "matched": info["matched"],
        }
    ff = info["css_family"]
    fs = max(5.0, min(144.0, float(span.get("size", 11.5))))
    col = _int_color_to_hex(span.get("color"))
    low_f = pdf_font.lower()
    is_bold = bool(flags & 16) or any(k in low_f for k in ("bold", "heavy", "black", "semibold", "demi", "cmbx", "-bd", "bd."))
    is_italic = bool(flags & 2) or any(k in low_f for k in ("italic", "oblique", "cmti", "slanted"))
    fw = "700" if is_bold else "400"
    fst = "italic" if is_italic else "normal"
    return f'<span data-pdf-font="{_html.escape(info["pdf_font"])}" style="font-family:{ff};font-size:{fs:.1f}pt;font-weight:{fw};font-style:{fst};color:{col};">{esc}</span>'


def extract_page_word_html(pdf_path: Path, page_num: int = 1, password: str | None = None) -> dict[str, Any]:
    """Extract a PDF page into seamless flowable Word-style HTML preserving original matched fonts & alignment."""
    doc = open_pdf_safe(pdf_path, password)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        pw, ph = max(1.0, page.rect.width), max(1.0, page.rect.height)
        data = page.get_text("dict")
        text_blocks = [b for b in data.get("blocks", []) if b.get("type") == 0]
        text_blocks.sort(key=lambda b: (round(b["bbox"][1] / 6), b["bbox"][0]))
        detected_fonts: dict[str, dict[str, Any]] = {}

        # Find real table regions so we emit clean editable HTML tables instead of fragmented cells
        table_rects: list[pymupdf.Rect] = []
        table_entries: list[tuple[float, float, str]] = []
        try:
            finder = page.find_tables()
            for tbl in finder.tables:
                tr = pymupdf.Rect(tbl.bbox)
                rows = tbl.extract()
                if not rows or not any(any(c for c in r) for r in rows):
                    continue
                table_rects.append(tr)
                tr_html = []
                for r_i, row in enumerate(rows):
                    tag = "th" if r_i == 0 else "td"
                    import html as _html
                    cells = "".join(
                        f'<{tag} style="border:1px solid #94A3B8;padding:4px 6px;vertical-align:top;">{_html.escape(str(c or "").strip()).replace(chr(10), "<br>")}</{tag}>'
                        for c in row
                    )
                    tr_html.append(f"<tr>{cells}</tr>")
                t_html = (
                    f'<div data-top="{tr.y0 / ph * 100:.3f}" data-left="{tr.x0 / pw * 100:.3f}" '
                    f'style="margin:6pt 0;"><table style="border-collapse:collapse;width:100%;font-size:10pt;">'
                    f'{"".join(tr_html)}</table></div>'
                )
                table_entries.append((tr.y0, tr.x0, t_html))
        except Exception:
            pass

        items: list[tuple[float, float, str]] = list(table_entries)
        margins_left: list[float] = []
        margins_top: list[float] = []

        # Compute rough page left/right bounds to detect paragraph alignment accurately
        all_x0 = [float(b["bbox"][0]) for b in text_blocks if b.get("lines")]
        all_x1 = [float(b["bbox"][2]) for b in text_blocks if b.get("lines")]
        doc_left = min(all_x0) if all_x0 else 42.0
        doc_right = max(all_x1) if all_x1 else pw - 42.0
        doc_mid = (doc_left + doc_right) / 2.0

        for b in text_blocks:
            br = pymupdf.Rect(b["bbox"])
            center = pymupdf.Point((br.x0 + br.x1) / 2, (br.y0 + br.y1) / 2)
            if any(tr.contains(center) for tr in table_rects):
                continue
            lines_html = []
            max_fs = 0.0
            for ln in b.get("lines", []):
                spans = ln.get("spans", [])
                if not spans:
                    continue
                line_txt = "".join(str(s.get("text", "")) for s in spans).strip()
                if not line_txt:
                    continue
                for s in spans:
                    max_fs = max(max_fs, float(s.get("size", 11.0)))
                lines_html.append("".join(_span_to_html(s, detected_fonts) for s in spans))
            if not lines_html:
                continue
            margins_left.append(br.x0)
            margins_top.append(br.y0)

            # Detect alignment (center / right / left) from block geometry
            b_mid = (br.x0 + br.x1) / 2.0
            b_width = br.x1 - br.x0
            align = "left"
            if b_width < (doc_right - doc_left) * 0.78:
                if abs(b_mid - doc_mid) < 18 and br.x0 > doc_left + 25:
                    align = "center"
                elif abs(br.x1 - doc_right) < 18 and br.x0 > doc_left + 90:
                    align = "right"

            joined = " ".join(lines_html) if len(lines_html) > 1 and max_fs < 16 else "<br>".join(lines_html)
            if max_fs >= 18:
                tag = "h1"
                style = f"margin:0 0 6pt 0;line-height:1.22;text-align:{align};"
            elif max_fs >= 14.5:
                tag = "h2"
                style = f"margin:0 0 5pt 0;line-height:1.26;text-align:{align};"
            else:
                tag = "p"
                style = f"margin:0 0 6pt 0;line-height:1.38;text-align:{align};"
            items.append((br.y0, br.x0, f"<{tag} style=\"{style}\">{joined}</{tag}>"))

        items.sort(key=lambda x: (x[0], x[1]))
        pad_left = min(margins_left) if margins_left else 42.0
        pad_top = min(margins_top) if margins_top else 42.0
        pad_left = max(18.0, min(96.0, pad_left))
        pad_top = max(16.0, min(110.0, pad_top))

        return {
            "page": idx + 1,
            "page_width": round(pw, 2),
            "page_height": round(ph, 2),
            "pad_left_pct": round(pad_left / pw * 100, 2),
            "pad_top_pct": round(pad_top / ph * 100, 2),
            "pad_right_pct": round(pad_left / pw * 100, 2),
            "pad_left_pt": round(pad_left, 1),
            "pad_top_pt": round(pad_top, 1),
            "pad_right_pt": round(pad_left, 1),
            "html": "\n".join(x[2] for x in items),
            "has_text": len(items) > 0,
            "detected_fonts": list(detected_fonts.values()),
        }
    finally:
        doc.close()


def extract_full_document_html(pdf_path: Path, password: str | None = None, max_pages: int = 40) -> dict[str, Any]:
    """Extract all pages into one continuous MS Word-style HTML document with detected original fonts."""
    doc = open_pdf_safe(pdf_path, password)
    total = len(doc)
    doc.close()
    sections = []
    merged_fonts: dict[str, dict[str, Any]] = {}
    for pg in range(1, min(total, max_pages) + 1):
        pdata = extract_page_word_html(pdf_path, page_num=pg, password=password)
        for df in pdata.get("detected_fonts", []):
            merged_fonts[df["key"]] = df
        if pg > 1:
            sections.append('<hr data-page-break="true" style="border:none;border-top:1px dashed #CBD5E1;margin:18pt 0;">')
        sections.append(pdata["html"] or "<p></p>")
    return {
        "page_count": total,
        "html": "\n".join(sections),
        "detected_fonts": list(merged_fonts.values()),
    }


def save_word_edited_pdf(
    pdf_path: Path,
    out_path: Path,
    mode: str,
    page_edits: list[dict[str, Any]] | None = None,
    full_html: str | None = None,
    password: str | None = None,
) -> dict[str, Any]:
    """Save MS Word-style edits & resized/moved images cleanly back to a crisp vector PDF with embedded fonts."""
    from backend.fonts import build_pymupdf_font_css_and_archive
    from backend.security import sanitize_html

    font_faces_css, font_arch = build_pymupdf_font_css_and_archive()
    base_css = font_faces_css + """
    body { font-family: 'Inter', 'Arial', Helvetica, sans-serif; color: #0F172A; line-height: 1.4; font-size: 11pt; margin: 0; padding: 0; }
    h1 { font-size: 20pt; margin: 0 0 8pt 0; line-height: 1.2; }
    h2 { font-size: 15pt; margin: 10pt 0 6pt 0; line-height: 1.25; }
    h3 { font-size: 12.5pt; margin: 8pt 0 4pt 0; }
    p { margin: 0 0 6pt 0; }
    ul, ol { margin: 4pt 0 8pt 18pt; padding: 0; }
    table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 9.5pt; }
    th, td { border: 0.75pt solid #94A3B8; padding: 4pt 6pt; vertical-align: top; text-align: left; }
    th { background: #F1F5F9; font-weight: bold; }
    hr { border: none; border-top: 0.5pt solid #CBD5E1; margin: 10pt 0; }
    """

    def _insert_page_images(page: pymupdf.Page, imgs: list[dict[str, Any]]) -> int:
        r = page.rect
        placed = 0
        for im in imgs:
            durl = str(im.get("dataUrl", ""))
            if "," not in durl:
                continue
            try:
                raw = base64.b64decode(durl.split(",", 1)[1])
                box = pymupdf.Rect(
                    float(im.get("x0", 10)) / 100.0 * r.width,
                    float(im.get("y0", 10)) / 100.0 * r.height,
                    float(im.get("x1", 40)) / 100.0 * r.width,
                    float(im.get("y1", 40)) / 100.0 * r.height,
                )
                box.normalize()
                if box.width >= 4 and box.height >= 4:
                    page.insert_image(box, stream=raw, keep_proportion=bool(im.get("keepAspect", False)), overlay=True)
                    placed += 1
            except Exception:
                continue
        return placed

    if mode == "document":
        safe = sanitize_html(full_html or "")
        parts = re.split(r'<hr[^>]*data-page-break="true"[^>]*\/?>', safe, flags=re.IGNORECASE)
        writer = pymupdf.DocumentWriter(str(out_path))
        mediabox = pymupdf.Rect(0, 0, 595, 842)
        where = pymupdf.Rect(42, 42, 553, 800)
        total_pages = 0
        for part in parts:
            doc_html = f"<html><head><meta charset='utf-8'><style>{base_css}</style></head><body>{part}</body></html>"
            story = pymupdf.Story(html=doc_html, archive=font_arch)
            more = True
            while more and total_pages < 200:
                device = writer.begin_page(mediabox)
                more, _ = story.place(where)
                story.draw(device)
                writer.end_page()
                total_pages += 1
        writer.close()
        return {"pages": total_pages, "mode": "document_flow"}

    doc = open_pdf_safe(pdf_path, password)
    edited_count = 0
    images_placed = 0
    try:
        for item in page_edits or []:
            pnum = int(item.get("page", 1))
            if pnum < 1 or pnum > len(doc):
                continue
            page = doc[pnum - 1]
            r = page.rect
            raw_html = str(item.get("html", ""))
            safe = sanitize_html(raw_html)
            pad_l = max(12.0, min(140.0, float(item.get("pad_left_pt", 36.0))))
            pad_t = max(12.0, min(140.0, float(item.get("pad_top_pt", 36.0))))
            pad_r = max(12.0, min(140.0, float(item.get("pad_right_pt", 36.0))))
            page_imgs = item.get("images")
            replace_imgs = bool(item.get("replace_images", False)) and isinstance(page_imgs, list)

            page.add_redact_annot(r, fill=False)
            page.apply_redactions(
                images=pymupdf.PDF_REDACT_IMAGE_REMOVE if replace_imgs else pymupdf.PDF_REDACT_IMAGE_NONE,
                graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                text=pymupdf.PDF_REDACT_TEXT_REMOVE,
            )

            # Place images beneath text or alongside cleanly
            if replace_imgs:
                images_placed += _insert_page_images(page, page_imgs)

            target_rect = pymupdf.Rect(pad_l, pad_t, max(pad_l + 60, r.width - pad_r), max(pad_t + 60, r.height - 20))
            page.insert_htmlbox(target_rect, safe, css=base_css, archive=font_arch, scale_low=0.55)
            edited_count += 1

        doc.save(str(out_path), garbage=4, deflate=True, clean=True)
        return {"pages": len(doc), "edited_pages": edited_count, "images_placed": images_placed, "mode": "direct_page"}
    finally:
        doc.close()


def merge_pdfs(pdf_paths: list[Path], out_path: Path, add_toc: bool = False) -> dict[str, Any]:
    out = pymupdf.open()
    toc = []
    cur = 1
    for p in pdf_paths:
        src = open_pdf_safe(p)
        if add_toc:
            toc.append([1, p.stem.split("_", 2)[-1], cur])
        out.insert_pdf(src)
        cur += len(src)
        src.close()
    if add_toc and toc:
        out.set_toc(toc)
    out.save(str(out_path), garbage=3, deflate=True)
    count = len(out)
    out.close()
    return {"pages": count, "files_merged": len(pdf_paths)}


def split_pdf(
    pdf_path: Path,
    out_dir: Path,
    mode: str = "ranges",
    ranges: str = "",
    every_n: int = 1,
    equal_parts: int = 2,
    password: str | None = None,
) -> list[Path]:
    src = open_pdf_safe(pdf_path, password)
    total = len(src)
    outputs: list[Path] = []
    try:
        groups: list[tuple[str, list[int]]] = []
        if mode == "all":
            groups = [(f"page_{i + 1}", [i]) for i in range(total)]
        elif mode == "every":
            step = max(1, every_n)
            for start in range(0, total, step):
                end = min(total, start + step)
                groups.append((f"pages_{start + 1}-{end}", list(range(start, end))))
        elif mode == "parts":
            k = max(2, min(equal_parts, total))
            size = (total + k - 1) // k
            part_idx = 1
            for start in range(0, total, size):
                end = min(total, start + size)
                groups.append((f"part_{part_idx}_p{start + 1}-{end}", list(range(start, end))))
                part_idx += 1
        else:
            # Comma/semicolon separated ranges; each semicolon group = 1 file
            if ";" in ranges:
                for idx, grp in enumerate(ranges.split(";"), 1):
                    grp = grp.strip()
                    if not grp:
                        continue
                    pgs = parse_page_ranges(grp, total)
                    groups.append((f"extract_{idx}", pgs))
            else:
                pgs = parse_page_ranges(ranges, total)
                groups.append(("extracted", pgs))

        for label, pgs in groups:
            out = pymupdf.open()
            for pi in pgs:
                out.insert_pdf(src, from_page=pi, to_page=pi)
            fp = out_dir / f"{label}.pdf"
            out.save(str(fp), garbage=3, deflate=True)
            out.close()
            outputs.append(fp)
    finally:
        src.close()
    return outputs


def organize_pdf(
    pdf_path: Path,
    out_path: Path,
    actions: list[dict[str, Any]],
    password: str | None = None,
) -> dict[str, Any]:
    """Build a new PDF from explicit page descriptors: [{source_page: 1..N | null(blank), rotation: 0|90|180|270}]."""
    src = open_pdf_safe(pdf_path, password)
    out = pymupdf.open()
    try:
        ref_w, ref_h = (src[0].rect.width, src[0].rect.height) if len(src) > 0 else (595.0, 842.0)
        for act in actions:
            sp = act.get("source_page")
            rot = int(act.get("rotation", 0)) % 360
            if sp is None or act.get("blank"):
                np_ = out.new_page(width=ref_w, height=ref_h)
                if rot:
                    np_.set_rotation(rot)
            else:
                idx = int(sp) - 1
                if idx < 0 or idx >= len(src):
                    raise ValueError(f"Page {sp} out of range.")
                out.insert_pdf(src, from_page=idx, to_page=idx)
                if rot:
                    out[-1].set_rotation((out[-1].rotation + rot) % 360)
        if len(out) == 0:
            raise ValueError("Resulting PDF must contain at least one page.")
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out)}
    finally:
        out.close()
        src.close()


def rotate_pdf(pdf_path: Path, out_path: Path, angle: int = 90, page_spec: str = "all", password: str | None = None) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    try:
        targets = parse_page_ranges(page_spec, len(doc))
        for i in targets:
            p = doc[i]
            p.set_rotation((p.rotation + angle) % 360)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"rotated_pages": len(targets), "angle": angle}
    finally:
        doc.close()


def crop_pdf(
    pdf_path: Path,
    out_path: Path,
    top_pct: float = 0,
    right_pct: float = 0,
    bottom_pct: float = 0,
    left_pct: float = 0,
    page_spec: str = "all",
    password: str | None = None,
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    try:
        targets = parse_page_ranges(page_spec, len(doc))
        for i in targets:
            p = doc[i]
            r = p.cropbox
            w, h = r.width, r.height
            l_off = max(0.0, min(0.45, left_pct / 100.0)) * w
            r_off = max(0.0, min(0.45, right_pct / 100.0)) * w
            t_off = max(0.0, min(0.45, top_pct / 100.0)) * h
            b_off = max(0.0, min(0.45, bottom_pct / 100.0)) * h
            new_box = pymupdf.Rect(r.x0 + l_off, r.y0 + t_off, r.x1 - r_off, r.y1 - b_off)
            if new_box.width > 10 and new_box.height > 10:
                p.set_cropbox(new_box)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"cropped_pages": len(targets)}
    finally:
        doc.close()


def compress_pdf(
    pdf_path: Path,
    out_path: Path,
    level: str = "balanced",
    password: str | None = None,
) -> dict[str, Any]:
    """Compress PDF by deduplicating streams, purging garbage, and optionally re-encoding embedded images."""
    orig_size = pdf_path.stat().st_size
    doc = open_pdf_safe(pdf_path, password)
    try:
        # Clean embedded image sizes for balanced/extreme levels
        if level in {"balanced", "extreme"}:
            max_dim = 1600 if level == "balanced" else 1000
            jpeg_q = 72 if level == "balanced" else 48
            seen_xrefs: set[int] = set()
            for page in doc:
                for img in page.get_images(full=True):
                    xref = img[0]
                    if xref in seen_xrefs:
                        continue
                    seen_xrefs.add(xref)
                    try:
                        base = doc.extract_image(xref)
                        if not base or not base.get("image"):
                            continue
                        pil = Image.open(io.BytesIO(base["image"]))
                        if pil.mode in ("RGBA", "LA", "P"):
                            bg = Image.new("RGB", pil.size, (255, 255, 255))
                            conv = pil.convert("RGBA")
                            bg.paste(conv, mask=conv.split()[-1])
                            pil = bg
                        else:
                            pil = pil.convert("RGB")
                        if max(pil.size) > max_dim:
                            pil.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
                        buf = io.BytesIO()
                        pil.save(buf, format="JPEG", quality=jpeg_q, optimize=True)
                        new_bytes = buf.getvalue()
                        # Only replace if strictly smaller
                        if len(new_bytes) < len(base["image"]):
                            page.replace_image(xref, stream=new_bytes)
                    except Exception:
                        continue

        doc.save(
            str(out_path),
            garbage=4,
            deflate=True,
            deflate_images=True,
            deflate_fonts=True,
            clean=True,
        )
        new_size = out_path.stat().st_size
        saved_pct = round((1.0 - (new_size / max(1, orig_size))) * 100, 1)
        return {
            "original_bytes": orig_size,
            "compressed_bytes": new_size,
            "saved_percent": saved_pct,
            "level": level,
        }
    finally:
        doc.close()


def watermark_pdf(
    pdf_path: Path,
    out_path: Path,
    text: str = "CONFIDENTIAL",
    opacity: float = 0.28,
    font_size: float = 44,
    color: str = "#D94F3D",
    angle: int = 45,
    position: str = "center",
    page_spec: str = "all",
    image_path: Path | None = None,
    password: str | None = None,
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    rgb = _hex_to_rgb01(color, (0.85, 0.31, 0.24))
    alpha = max(0.05, min(1.0, float(opacity)))
    try:
        targets = parse_page_ranges(page_spec, len(doc))
        for i in targets:
            page = doc[i]
            rect = page.rect
            if image_path is not None and image_path.exists():
                pil = ImageOps.exif_transpose(Image.open(image_path)).convert("RGBA")
                r_ch, g_ch, b_ch, a_ch = pil.split()
                a_ch = a_ch.point(lambda x: int(x * alpha))
                pil = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch))
                buf = io.BytesIO()
                pil.save(buf, format="PNG")
                tw = rect.width * 0.42
                th = tw * (pil.height / max(1, pil.width))
                if position == "top-left":
                    box = pymupdf.Rect(30, 30, 30 + tw, 30 + th)
                elif position == "bottom-right":
                    box = pymupdf.Rect(rect.width - tw - 30, rect.height - th - 30, rect.width - 30, rect.height - 30)
                else:
                    cx, cy = rect.width / 2, rect.height / 2
                    box = pymupdf.Rect(cx - tw / 2, cy - th / 2, cx + tw / 2, cy + th / 2)
                page.insert_image(box, stream=buf.getvalue(), overlay=True)
            else:
                wm_text = _safe_pdf_text(str(text or "CONFIDENTIAL"), "helv")
                if position == "tile":
                    tile_fs = max(12, min(48, font_size * 0.55))
                    for y in range(60, int(rect.height), 190):
                        for x in range(40, int(rect.width), 220):
                            page.insert_text(
                                pymupdf.Point(x, y),
                                wm_text,
                                fontsize=tile_fs,
                                fontname="helv",
                                color=rgb,
                                fill_opacity=alpha,
                                morph=(pymupdf.Point(x, y), pymupdf.Matrix(angle)) if angle else None,
                            )
                else:
                    tw = pymupdf.get_text_length(wm_text, fontname="helv", fontsize=font_size)
                    if position == "top-left":
                        pt = pymupdf.Point(36, 36 + font_size)
                    elif position == "top-right":
                        pt = pymupdf.Point(max(24, rect.width - tw - 36), 36 + font_size)
                    elif position == "bottom-left":
                        pt = pymupdf.Point(36, rect.height - 36)
                    elif position == "bottom-right":
                        pt = pymupdf.Point(max(24, rect.width - tw - 36), rect.height - 36)
                    else:
                        pt = pymupdf.Point(max(12, (rect.width - tw) / 2), rect.height / 2 + font_size * 0.25)
                    page.insert_text(
                        pt,
                        wm_text,
                        fontsize=font_size,
                        fontname="helv",
                        color=rgb,
                        fill_opacity=alpha,
                        morph=(pymupdf.Point(rect.width / 2, rect.height / 2), pymupdf.Matrix(angle))
                        if position == "center" and angle != 0
                        else None,
                    )
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"stamped_pages": len(targets)}
    finally:
        doc.close()


def add_page_numbers(
    pdf_path: Path,
    out_path: Path,
    position: str = "bottom-center",
    fmt: str = "{n} / {total}",
    start_number: int = 1,
    font_size: float = 10,
    color: str = "#334155",
    margin: float = 28,
    skip_first: bool = False,
    password: str | None = None,
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    rgb = _hex_to_rgb01(color, (0.2, 0.25, 0.33))
    total = len(doc)
    try:
        for i, page in enumerate(doc):
            if skip_first and i == 0:
                continue
            label = fmt.replace("{n}", str(start_number + i)).replace("{total}", str(start_number + total - 1))
            r = page.rect
            tw = pymupdf.get_text_length(label, fontname="helv", fontsize=font_size)
            if "left" in position:
                x = margin
            elif "right" in position:
                x = r.width - margin - tw
            else:
                x = (r.width - tw) / 2
            y = margin + font_size if "top" in position else r.height - margin
            page.insert_text(pymupdf.Point(x, y), label, fontsize=font_size, fontname="helv", color=rgb)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"pages_numbered": total - (1 if skip_first and total > 0 else 0)}
    finally:
        doc.close()


def protect_pdf(
    pdf_path: Path,
    out_path: Path,
    user_password: str,
    owner_password: str | None = None,
    allow_print: bool = True,
    allow_copy: bool = False,
    allow_modify: bool = False,
) -> dict[str, Any]:
    if not user_password:
        raise ValueError("Please provide a password to encrypt the PDF.")
    doc = open_pdf_safe(pdf_path)
    try:
        perms = pymupdf.PDF_PERM_ACCESSIBILITY
        if allow_print:
            perms |= pymupdf.PDF_PERM_PRINT | pymupdf.PDF_PERM_PRINT_HQ
        if allow_copy:
            perms |= pymupdf.PDF_PERM_COPY
        if allow_modify:
            perms |= pymupdf.PDF_PERM_MODIFY | pymupdf.PDF_PERM_ANNOTATE | pymupdf.PDF_PERM_FORM
        doc.save(
            str(out_path),
            encryption=pymupdf.PDF_ENCRYPT_AES_256,
            user_pw=user_password,
            owner_pw=owner_password or user_password,
            permissions=perms,
            garbage=3,
            deflate=True,
        )
        return {"encryption": "AES-256", "pages": len(doc)}
    finally:
        doc.close()


def unlock_pdf(pdf_path: Path, out_path: Path, password: str) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    try:
        doc.save(str(out_path), encryption=pymupdf.PDF_ENCRYPT_NONE, garbage=3, deflate=True)
        return {"unlocked": True, "pages": len(doc)}
    finally:
        doc.close()


def flatten_pdf(pdf_path: Path, out_path: Path, password: str | None = None) -> dict[str, Any]:
    """Flatten interactive form fields and annotations permanently into page content."""
    doc = open_pdf_safe(pdf_path, password)
    try:
        doc.bake()
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"flattened": True, "pages": len(doc)}
    finally:
        doc.close()


def grayscale_pdf(pdf_path: Path, out_path: Path, dpi: int = 150, password: str | None = None) -> dict[str, Any]:
    src = open_pdf_safe(pdf_path, password)
    out = pymupdf.open()
    zoom = max(1.0, min(3.0, dpi / 72.0))
    try:
        for sp in src:
            pix = sp.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csGRAY, alpha=False)
            np_ = out.new_page(width=sp.rect.width, height=sp.rect.height)
            np_.insert_image(np_.rect, stream=pix.tobytes("png"))
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out), "dpi": dpi}
    finally:
        out.close()
        src.close()


def rasterize_pdf(pdf_path: Path, out_path: Path, dpi: int = 150, password: str | None = None) -> dict[str, Any]:
    """Turn every PDF page into a flat raster image PDF (removes selectable text/vectors/scripts)."""
    src = open_pdf_safe(pdf_path, password)
    out = pymupdf.open()
    zoom = max(0.8, min(3.5, dpi / 72.0))
    try:
        for sp in src:
            pix = sp.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
            np_ = out.new_page(width=sp.rect.width, height=sp.rect.height)
            buf = io.BytesIO()
            Image.frombytes("RGB", [pix.width, pix.height], pix.samples).save(buf, format="JPEG", quality=88, optimize=True)
            np_.insert_image(np_.rect, stream=buf.getvalue())
        out.set_metadata({"producer": "Bahubali Rasterizer"})
        out.save(str(out_path), garbage=4, deflate=True)
        return {"pages": len(out), "dpi": dpi, "selectable_text_removed": True}
    finally:
        out.close()
        src.close()


def repair_pdf(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    """Attempt to rebuild xref table and repair damaged/truncated PDF structures."""
    recovered_pages = 0
    method = "direct_rebuild"
    try:
        doc = pymupdf.open(str(pdf_path))
        doc.save(str(out_path), garbage=4, deflate=True, clean=True, linear=False)
        recovered_pages = len(doc)
        doc.close()
    except Exception:
        method = "stream_fallback"
        raw = pdf_path.read_bytes()
        try:
            doc = pymupdf.open(stream=raw, filetype="pdf")
        except Exception as exc:
            raise ValueError("PDF is too severely corrupted to recover any readable pages.") from exc
        out = pymupdf.open()
        for i in range(len(doc)):
            try:
                out.insert_pdf(doc, from_page=i, to_page=i)
                recovered_pages += 1
            except Exception:
                continue
        if recovered_pages == 0:
            doc.close()
            out.close()
            raise ValueError("PDF is too severely corrupted to recover any readable pages.")
        out.save(str(out_path), garbage=4, deflate=True, clean=True)
        out.close()
        doc.close()
    return {"repaired": True, "recovered_pages": recovered_pages, "method": method}


def scrub_metadata_pdf(
    pdf_path: Path,
    out_path: Path,
    remove_metadata: bool = True,
    remove_annotations: bool = False,
    remove_embedded_files: bool = True,
    remove_javascript: bool = True,
    custom_metadata: dict[str, str] | None = None,
    password: str | None = None,
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    try:
        doc.scrub(
            attached_files=remove_embedded_files,
            clean_pages=True,
            embedded_files=remove_embedded_files,
            hidden_text=False,
            javascript=remove_javascript,
            metadata=remove_metadata,
            redactions=True,
            redact_images=0,
            remove_links=False,
            reset_fields=False,
            reset_responses=False,
            thumbnails=True,
            xml_metadata=remove_metadata,
        )
        if remove_annotations:
            for page in doc:
                for a in list(page.annots() or []):
                    page.delete_annot(a)
        if custom_metadata:
            clean = {k: v for k, v in custom_metadata.items() if k in {"title", "author", "subject", "keywords", "creator", "producer"}}
            doc.set_metadata(clean)
        elif remove_metadata:
            doc.set_metadata({})
        doc.save(str(out_path), garbage=4, deflate=True, clean=True)
        return {"cleaned": True, "pages": len(doc)}
    finally:
        doc.close()


def convert_to_pdfa(pdf_path: Path, out_path: Path, title: str = "", password: str | None = None) -> dict[str, Any]:
    """Produce an archival PDF/A-2b oriented PDF (flattened, cleaned, XMP PDF/A-2b tag, metadata)."""
    doc = open_pdf_safe(pdf_path, password)
    try:
        doc.bake()
        doc.scrub(
            attached_files=True,
            javascript=True,
            thumbnails=True,
            metadata=False,
            xml_metadata=True,
            redactions=True,
            redact_images=0,
            clean_pages=True,
        )
        import html as _html_esc
        raw_title = title or (doc.metadata or {}).get("title") or pdf_path.stem
        doc_title = _html_esc.escape(str(raw_title), quote=True)
        doc.set_metadata({"title": str(raw_title), "producer": "Bahubali PDF/A-2b Archival Export"})
        xmp = f"""<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
      <pdfaid:part>2</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">{doc_title}</rdf:li></rdf:Alt></dc:title>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
      <pdf:Producer>Bahubali Archival Exporter</pdf:Producer>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>"""
        doc.set_xml_metadata(xmp)
        doc.save(str(out_path), garbage=4, deflate=True, clean=True)
        return {
            "pages": len(doc),
            "standard_target": "PDF/A-2b (XMP tagged, flattened, JS removed)",
            "note": "Basic PDF/A-2b archival prep completed. Full ISO VeraPDF certification requires ICC profile + complete font subsetting via Ghostscript.",
        }
    finally:
        doc.close()


# ---------------- TRUE DESTRUCTIVE REDACTION ---------------- #

def search_text_for_redaction(
    pdf_path: Path,
    terms: list[str] | None = None,
    auto_pii: list[str] | None = None,
    password: str | None = None,
) -> list[dict[str, Any]]:
    """Locate exact PDF bounding boxes for requested terms and/or auto-detected PII."""
    doc = open_pdf_safe(pdf_path, password)
    matches: list[dict[str, Any]] = []
    try:
        term_list = [t.strip() for t in (terms or []) if t.strip()]
        for i, page in enumerate(doc):
            r = page.rect
            page_text = page.get_text("text")
            local_terms = list(term_list)
            if auto_pii:
                for pii in find_pii_matches(page_text, auto_pii):
                    if pii["value"] not in local_terms:
                        local_terms.append(pii["value"])
            seen_rects: set[tuple[int, int, int, int]] = set()
            for t in local_terms:
                for rect in page.search_for(t):
                    key = (round(rect.x0), round(rect.y0), round(rect.x1), round(rect.y1))
                    if key in seen_rects:
                        continue
                    seen_rects.add(key)
                    matches.append(
                        {
                            "page": i + 1,
                            "term": t,
                            "rect": [rect.x0, rect.y0, rect.x1, rect.y1],
                            "rect_pct": [
                                round(rect.x0 / max(1, r.width) * 100, 3),
                                round(rect.y0 / max(1, r.height) * 100, 3),
                                round(rect.x1 / max(1, r.width) * 100, 3),
                                round(rect.y1 / max(1, r.height) * 100, 3),
                            ],
                        }
                    )
        return matches
    finally:
        doc.close()


def apply_true_redactions(
    pdf_path: Path,
    out_path: Path,
    boxes: list[dict[str, Any]] | None = None,
    terms: list[str] | None = None,
    auto_pii: list[str] | None = None,
    fill_color: str = "#000000",
    remove_images_mode: str = "pixels",
    scrub_metadata: bool = True,
    password: str | None = None,
) -> dict[str, Any]:
    """
    PERMANENTLY remove text, vector graphics, image pixels, and links underneath redaction zones.
    Unlike overlay boxes, redacted content is deleted from PDF content streams and purged with garbage=4.
    Also runs a post-redaction verification scan confirming 0 leaked text strings.
    """
    doc = open_pdf_safe(pdf_path, password)
    rgb = _hex_to_rgb01(fill_color, (0.0, 0.0, 0.0))
    redacted_terms_to_verify: set[str] = set()
    applied_count = 0
    pages_touched: set[int] = set()

    img_flag = pymupdf.PDF_REDACT_IMAGE_REMOVE if remove_images_mode == "remove" else pymupdf.PDF_REDACT_IMAGE_PIXELS

    try:
        term_list = [t.strip() for t in (terms or []) if t.strip()]
        for i, page in enumerate(doc):
            page_text = page.get_text("text")
            local_terms = list(term_list)
            if auto_pii:
                for pii in find_pii_matches(page_text, auto_pii):
                    if pii["value"] not in local_terms:
                        local_terms.append(pii["value"])
            for t in local_terms:
                rects = page.search_for(t)
                if rects:
                    redacted_terms_to_verify.add(t)
                for rect in rects:
                    # Slight expansion prevents subpixel glyph fringes
                    exp = pymupdf.Rect(rect.x0 - 0.8, rect.y0 - 0.8, rect.x1 + 0.8, rect.y1 + 0.8)
                    for link in list(page.get_links()):
                        if pymupdf.Rect(link.get("from", (0, 0, 0, 0))).intersects(exp):
                            page.delete_link(link)
                    for an in list(page.annots() or []):
                        if an.rect.intersects(exp):
                            try:
                                page.delete_annot(an)
                            except Exception:
                                pass
                    for wg in list(page.widgets() or []):
                        if wg.rect.intersects(exp):
                            try:
                                page.delete_widget(wg)
                            except Exception:
                                pass
                    page.add_redact_annot(exp, fill=rgb)
                    applied_count += 1
                    pages_touched.add(i + 1)

        # Explicit user-drawn rectangles (normalized percentages 0..100 or PDF points)
        for box in boxes or []:
            pnum = int(box.get("page", 1))
            if pnum < 1 or pnum > len(doc):
                continue
            page = doc[pnum - 1]
            r = page.rect
            if "x0_pct" in box:
                rect = pymupdf.Rect(
                    float(box["x0_pct"]) / 100.0 * r.width,
                    float(box["y0_pct"]) / 100.0 * r.height,
                    float(box["x1_pct"]) / 100.0 * r.width,
                    float(box["y1_pct"]) / 100.0 * r.height,
                )
            else:
                rect = pymupdf.Rect(float(box["x0"]), float(box["y0"]), float(box["x1"]), float(box["y1"]))
            rect.normalize()
            if rect.width < 1 or rect.height < 1:
                continue
            # Also capture any text underneath so we can verify 0 leak!
            under = page.get_text("text", clip=rect).strip()
            for token in re.findall(r"\S{4,}", under)[:25]:
                redacted_terms_to_verify.add(token)
            # Remove clickable links, annotations, and widget values overlapping redaction box
            for link in list(page.get_links()):
                lrect = pymupdf.Rect(link.get("from", (0, 0, 0, 0)))
                if lrect.intersects(rect):
                    page.delete_link(link)
            for an in list(page.annots() or []):
                if an.rect.intersects(rect):
                    try:
                        page.delete_annot(an)
                    except Exception:
                        pass
            for wg in list(page.widgets() or []):
                if wg.rect.intersects(rect):
                    try:
                        if wg.field_value:
                            redacted_terms_to_verify.add(str(wg.field_value).strip())
                        page.delete_widget(wg)
                    except Exception:
                        pass
            page.add_redact_annot(rect, fill=rgb)
            applied_count += 1
            pages_touched.add(pnum)

        if applied_count == 0:
            raise ValueError("No redaction areas or matching sensitive text found.")

        # Apply REAL destructive redactions across every page
        for page in doc:
            page.apply_redactions(
                images=img_flag,
                graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_TOUCHED,
                text=pymupdf.PDF_REDACT_TEXT_REMOVE,
            )

        if scrub_metadata:
            doc.scrub(
                attached_files=True,
                clean_pages=True,
                embedded_files=True,
                hidden_text=True,
                javascript=True,
                metadata=True,
                redactions=True,
                redact_images=0,
                remove_links=False,
                reset_fields=False,
                reset_responses=False,
                thumbnails=True,
                xml_metadata=True,
            )
            doc.set_metadata({})

        # Purge unreferenced objects from PDF binary
        doc.save(str(out_path), garbage=4, deflate=True, clean=True)
    finally:
        doc.close()

    # Post-redaction verification scan on the SAVED output file!
    leaked_terms: list[str] = []
    raw_leaks: list[str] = []
    vdoc = pymupdf.open(str(out_path))
    try:
        full_after = "\n".join(p.get_text("text") for p in vdoc).lower()
        for t in sorted(redacted_terms_to_verify):
            # Only verify explicit search terms & tokens >= 4 chars
            if len(t) >= 4 and t.lower() in full_after:
                leaked_terms.append(t)
        raw_bytes = out_path.read_bytes().lower()
        for t in sorted(redacted_terms_to_verify):
            if len(t) >= 4 and t.lower().encode("utf-8", "ignore") in raw_bytes:
                raw_leaks.append(t)
    finally:
        vdoc.close()

    return {
        "redactions_applied": applied_count,
        "pages_redacted": sorted(pages_touched),
        "metadata_scrubbed": scrub_metadata,
        "verified_text_terms_checked": len(redacted_terms_to_verify),
        "leaked_text_matches": len(leaked_terms),
        "leaked_raw_byte_matches": len(raw_leaks),
        "verified_clean": len(leaked_terms) == 0 and len(raw_leaks) == 0,
        "note": "Text, vector graphics, and image pixels under each box were removed from PDF content streams and purged via garbage=4.",
    }


# ---------------- VISUAL EDIT, ANNOTATE & SIGN ---------------- #

def _map_pdf_font(font_name: str | None, flags: int = 0) -> str:
    """Map an arbitrary PDF font name/flags to a reliable PyMuPDF Base14 font."""
    fn = (font_name or "").lower()
    is_bold = bool(flags & 16) or any(k in fn for k in ("bold", "black", "heavy", "semibold", "demi", "-bd", "medi"))
    is_italic = bool(flags & 2) or any(k in fn for k in ("italic", "oblique", "-it", "slant"))
    if any(k in fn for k in ("cour", "mono", "consol", "menlo", "fira")):
        if is_bold and is_italic:
            return "cobi"
        if is_bold:
            return "cobo"
        if is_italic:
            return "coit"
        return "cour"
    if any(k in fn for k in ("times", "serif", "georgia", "garamond", "cambria", "palatino", "book", "minion")):
        if is_bold and is_italic:
            return "tibi"
        if is_bold:
            return "tibo"
        if is_italic:
            return "tiit"
        return "tiro"
    if is_bold and is_italic:
        return "hebi"
    if is_bold:
        return "hebo"
    if is_italic:
        return "heit"
    return "helv"


def _int_color_to_hex(col: int | None) -> str:
    if not isinstance(col, int):
        return "#111827"
    r = (col >> 16) & 255
    g = (col >> 8) & 255
    b = col & 255
    return f"#{r:02x}{g:02x}{b:02x}"


def _sample_bg_hex(pix: pymupdf.Pixmap, rect: pymupdf.Rect, zoom: float) -> str:
    """Sample average pixel color right outside a text line bbox so edits blend seamlessly."""
    try:
        arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
        sx0 = max(0, min(pix.width - 1, int(rect.x0 * zoom)))
        sx1 = max(sx0 + 1, min(pix.width, int(rect.x1 * zoom)))
        sy_top = max(0, int(rect.y0 * zoom) - 2)
        sy_bot = min(pix.height - 1, int(rect.y1 * zoom) + 2)
        samples = []
        if sy_top >= 0:
            samples.append(arr[sy_top, sx0:sx1])
        if sy_bot < pix.height:
            samples.append(arr[sy_bot, sx0:sx1])
        if samples:
            pts = np.vstack(samples)
            med = np.median(pts, axis=0)
            return f"#{int(med[0]):02x}{int(med[1]):02x}{int(med[2]):02x}"
    except Exception:
        pass
    return "#ffffff"


def extract_editable_lines(pdf_path: Path, page_num: int = 1, password: str | None = None) -> dict[str, Any]:
    """Return every selectable text line on a PDF page with accurate normalized coordinates and styling."""
    doc = open_pdf_safe(pdf_path, password)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        r = page.rect
        pw, ph = max(1.0, r.width), max(1.0, r.height)
        zoom = 1.0
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
        data = page.get_text("dict")
        lines_out: list[dict[str, Any]] = []

        for block in data.get("blocks", []):
            if block.get("type") != 0:
                continue
            for ln in block.get("lines", []):
                spans = ln.get("spans", [])
                if not spans:
                    continue
                text = "".join(str(sp.get("text", "")) for sp in spans).rstrip("\n")
                if not text.strip():
                    continue
                bbox = pymupdf.Rect(ln["bbox"])
                if bbox.width < 2 or bbox.height < 2:
                    continue
                # Pick dominant span (most characters) for style defaults
                dom = max(spans, key=lambda sp: len(str(sp.get("text", "")).strip()))
                origin = dom.get("origin") or (bbox.x0, bbox.y1 - bbox.height * 0.2)
                fs = max(6.0, min(96.0, float(dom.get("size", 12.0))))
                font_code = _map_pdf_font(dom.get("font"), int(dom.get("flags", 0)))
                color_hex = _int_color_to_hex(dom.get("color"))
                bg_hex = _sample_bg_hex(pix, bbox, zoom)
                lines_out.append(
                    {
                        "id": f"p{page_num}_l{len(lines_out)}",
                        "text": text,
                        "x0": round(bbox.x0 / pw * 100, 4),
                        "y0": round(bbox.y0 / ph * 100, 4),
                        "x1": round(bbox.x1 / pw * 100, 4),
                        "y1": round(bbox.y1 / ph * 100, 4),
                        "origin_x": round(float(origin[0]) / pw * 100, 4),
                        "origin_y": round(float(origin[1]) / ph * 100, 4),
                        "fontSize": round(fs, 2),
                        "font": font_code,
                        "color": color_hex,
                        "bg": bg_hex,
                    }
                )
        return {
            "page": idx + 1,
            "page_width": round(pw, 2),
            "page_height": round(ph, 2),
            "lines": lines_out,
        }
    finally:
        doc.close()


_VALID_BASE14_FONTS = {
    "helv", "hebo", "heit", "hebi",
    "tiro", "tibo", "tiit", "tibi",
    "cour", "cobo", "coit", "cobi",
}


def _safe_font(name: str | None) -> str:
    return name if name in _VALID_BASE14_FONTS else "helv"


def _safe_pdf_text(text: str, fontname: str) -> str:
    # Base14 PDF fonts use WinAnsi/Latin-1; avoid throwing on rare unicode glyphs
    try:
        text.encode("latin-1")
        return text
    except UnicodeEncodeError:
        replacements = {
            "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"',
            "\u2013": "-", "\u2014": "--", "\u2026": "...", "\u2022": "*",
            "\u00a0": " ", "\u20b9": "Rs.", "\u20ac": "EUR ",
        }
        cleaned = text
        for k, v in replacements.items():
            cleaned = cleaned.replace(k, v)
        return cleaned.encode("latin-1", "replace").decode("latin-1")


def apply_edit_operations(
    pdf_path: Path,
    out_path: Path,
    operations: list[dict[str, Any]],
    password: str | None = None,
) -> dict[str, Any]:
    """Apply rich edit/annotate/sign operations using normalized percentages (0..100)."""
    doc = open_pdf_safe(pdf_path, password)
    applied = 0
    try:
        # First pass: group & apply true text-replace redactions per page cleanly
        replace_by_page: dict[int, list[tuple[pymupdf.Rect, dict[str, Any]]]] = {}
        for op in operations:
            if op.get("type") == "replace_redact":
                pidx = max(0, min(int(op.get("page", 1)) - 1, len(doc) - 1))
                p = doc[pidx]
                r = p.rect
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                if rect.width < 1 or rect.height < 1:
                    continue
                # Slight pad prevents tiny glyph descender fringes
                exp = pymupdf.Rect(
                    max(0, rect.x0 - 0.8),
                    max(0, rect.y0 - 0.8),
                    min(r.width, rect.x1 + 0.8),
                    min(r.height, rect.y1 + 0.8),
                )
                p.add_redact_annot(exp, fill=_hex_to_rgb01(op.get("bg", "#ffffff"), (1, 1, 1)))
                replace_by_page.setdefault(pidx, []).append((rect, op))

        for pidx, items in replace_by_page.items():
            p = doc[pidx]
            r = p.rect
            p.apply_redactions(
                images=pymupdf.PDF_REDACT_IMAGE_NONE,
                graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                text=pymupdf.PDF_REDACT_TEXT_REMOVE,
            )
            for rect, op in items:
                raw_text = str(op.get("text", ""))
                if raw_text != "":
                    fs = max(6.0, min(96.0, float(op.get("fontSize", 12))))
                    font = _safe_font(op.get("font"))
                    col = _hex_to_rgb01(op.get("color", "#111827"))
                    txt = _safe_pdf_text(raw_text, font)
                    lines = txt.splitlines() or [txt]
                    if len(lines) == 1:
                        # Single-line replacement: use exact baseline insert_text so tight boxes NEVER silently drop text!
                        if op.get("origin_y") is not None:
                            bx = float(op.get("origin_x", op["x0"])) / 100.0 * r.width
                            by = float(op["origin_y"]) / 100.0 * r.height
                        else:
                            bx = rect.x0 + 1.0
                            by = rect.y1 - max(1.5, rect.height * 0.2)
                        p.insert_text(
                            pymupdf.Point(bx, by),
                            lines[0],
                            fontsize=fs,
                            fontname=font,
                            color=col,
                        )
                    else:
                        # Multi-line replacement: expand width/height generously to page margin if needed
                        box = pymupdf.Rect(rect.x0, rect.y0, max(rect.x1, r.width - 24), min(r.height - 12, max(rect.y1, rect.y0 + fs * 1.45 * len(lines) + 8)))
                        rc = p.insert_textbox(box, txt, fontsize=fs, fontname=font, color=col)
                        if rc < 0:
                            # Auto-fit fallback so text is never lost
                            for step_fs in [fs * 0.85, fs * 0.72, 7.0]:
                                if p.insert_textbox(box, txt, fontsize=step_fs, fontname=font, color=col) >= 0:
                                    break
                applied += 1

        # Second pass: draw text, shapes, highlights, ink, images, signatures, notes
        for op in operations:
            kind = op.get("type")
            if kind == "replace_redact":
                continue
            p = doc[max(0, min(int(op.get("page", 1)) - 1, len(doc) - 1))]
            r = p.rect
            col = _hex_to_rgb01(op.get("color", "#111827"))
            fill = _hex_to_rgb01(op["fill"]) if op.get("fill") else None
            opacity = max(0.05, min(1.0, float(op.get("opacity", 1.0))))

            if kind == "text":
                x = float(op.get("x", 10)) / 100.0 * r.width
                y = float(op.get("y", 10)) / 100.0 * r.height
                fs = max(6.0, min(96.0, float(op.get("fontSize", 14))))
                font = _safe_font(op.get("font"))
                raw_txt = str(op.get("text", "")).strip()
                if not raw_txt:
                    continue
                needs_unicode = any(ord(ch) > 255 for ch in raw_txt)
                req_font_key = str(op.get("font_key") or "").strip()
                use_fontname = font
                txt = raw_txt
                if needs_unicode or req_font_key:
                    from backend.fonts import detect_script_and_font, get_font_file_path
                    fk = req_font_key or detect_script_and_font(raw_txt)["font_key"]
                    fpath = get_font_file_path(fk) or get_font_file_path("nirmala") or get_font_file_path("inter")
                    if fpath is not None and fpath.exists():
                        alias = f"uadd_{fk}_{applied}"
                        try:
                            p.insert_font(fontname=alias, fontfile=str(fpath))
                            use_fontname = alias
                        except Exception:
                            txt = _safe_pdf_text(raw_txt, font)
                    else:
                        txt = _safe_pdf_text(raw_txt, font)
                else:
                    txt = _safe_pdf_text(raw_txt, font)
                txt_lines = txt.splitlines()
                line_h = fs * 1.28
                if op.get("bg"):
                    try:
                        max_lw = max(pymupdf.get_text_length(ln, fontname=font, fontsize=fs) for ln in txt_lines)
                    except Exception:
                        max_lw = max(len(ln) * fs * 0.52 for ln in txt_lines)
                    bg_rect = pymupdf.Rect(x - 3, y - fs, x + max_lw + 6, y + (len(txt_lines) - 1) * line_h + 4)
                    p.draw_rect(bg_rect, fill=_hex_to_rgb01(op["bg"]), color=None, fill_opacity=opacity)
                for lidx, ln in enumerate(txt_lines):
                    p.insert_text(
                        pymupdf.Point(x, y + lidx * line_h),
                        ln,
                        fontsize=fs,
                        fontname=use_fontname,
                        color=col,
                        fill_opacity=opacity,
                    )
                applied += 1

            elif kind in {"rect", "highlight", "whiteout"}:
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                if kind == "whiteout":
                    w_fill = _hex_to_rgb01(op.get("fill") or "#ffffff", (1, 1, 1))
                    p.draw_rect(rect, color=w_fill, fill=w_fill, width=0.5, fill_opacity=1.0)
                elif kind == "highlight":
                    p.draw_rect(rect, color=None, fill=col, fill_opacity=min(opacity, 0.38))
                else:
                    p.draw_rect(
                        rect,
                        color=col,
                        fill=fill,
                        width=max(0.5, float(op.get("strokeWidth", 2))),
                        fill_opacity=opacity if fill else 0,
                        stroke_opacity=opacity,
                    )
                applied += 1

            elif kind == "underline":
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                p.draw_line(pymupdf.Point(rect.x0, rect.y1), pymupdf.Point(rect.x1, rect.y1), color=col, width=max(1.2, float(op.get("strokeWidth", 1.8))))
                applied += 1

            elif kind == "strike":
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                ym = (rect.y0 + rect.y1) / 2.0
                p.draw_line(pymupdf.Point(rect.x0, ym), pymupdf.Point(rect.x1, ym), color=col, width=max(1.2, float(op.get("strokeWidth", 1.8))))
                applied += 1

            elif kind == "arrow":
                import math
                p1 = pymupdf.Point(float(op["x0"]) / 100.0 * r.width, float(op["y0"]) / 100.0 * r.height)
                p2 = pymupdf.Point(float(op["x1"]) / 100.0 * r.width, float(op["y1"]) / 100.0 * r.height)
                sw = max(1.0, float(op.get("strokeWidth", 2.0)))
                p.draw_line(p1, p2, color=col, width=sw)
                ang = math.atan2(p2.y - p1.y, p2.x - p1.x)
                hl = max(8.0, sw * 4.2)
                pa = pymupdf.Point(p2.x - hl * math.cos(ang - 0.45), p2.y - hl * math.sin(ang - 0.45))
                pb = pymupdf.Point(p2.x - hl * math.cos(ang + 0.45), p2.y - hl * math.sin(ang + 0.45))
                sh = p.new_shape()
                sh.draw_polyline([p2, pa, pb, p2])
                sh.finish(color=col, fill=col, width=0.5)
                sh.commit()
                applied += 1

            elif kind == "checkmark":
                cx = float(op.get("x", 10)) / 100.0 * r.width
                cy = float(op.get("y", 10)) / 100.0 * r.height
                sz = max(8.0, float(op.get("size", 14.0)))
                pts = [
                    pymupdf.Point(cx - sz * 0.45, cy + sz * 0.02),
                    pymupdf.Point(cx - sz * 0.12, cy + sz * 0.38),
                    pymupdf.Point(cx + sz * 0.48, cy - sz * 0.36),
                ]
                p.draw_polyline(pts, color=col, width=max(1.8, sz * 0.15))
                applied += 1

            elif kind == "cross":
                cx = float(op.get("x", 10)) / 100.0 * r.width
                cy = float(op.get("y", 10)) / 100.0 * r.height
                sz = max(8.0, float(op.get("size", 14.0))) * 0.38
                w_c = max(1.8, sz * 0.38)
                p.draw_line(pymupdf.Point(cx - sz, cy - sz), pymupdf.Point(cx + sz, cy + sz), color=col, width=w_c)
                p.draw_line(pymupdf.Point(cx + sz, cy - sz), pymupdf.Point(cx - sz, cy + sz), color=col, width=w_c)
                applied += 1

            elif kind == "dot":
                cx = float(op.get("x", 10)) / 100.0 * r.width
                cy = float(op.get("y", 10)) / 100.0 * r.height
                rad = max(3.0, float(op.get("size", 10.0)) * 0.35)
                p.draw_circle(pymupdf.Point(cx, cy), rad, color=col, fill=col)
                applied += 1

            elif kind == "ellipse":
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                p.draw_oval(rect, color=col, fill=fill, width=max(0.5, float(op.get("strokeWidth", 2))))
                applied += 1

            elif kind == "line":
                p1 = pymupdf.Point(float(op["x0"]) / 100.0 * r.width, float(op["y0"]) / 100.0 * r.height)
                p2 = pymupdf.Point(float(op["x1"]) / 100.0 * r.width, float(op["y1"]) / 100.0 * r.height)
                p.draw_line(p1, p2, color=col, width=max(0.5, float(op.get("strokeWidth", 2))))
                applied += 1

            elif kind == "ink":
                pts = op.get("points") or []
                if len(pts) >= 2:
                    mpts = [pymupdf.Point(float(pt[0]) / 100.0 * r.width, float(pt[1]) / 100.0 * r.height) for pt in pts]
                    p.draw_polyline(mpts, color=col, width=max(0.8, float(op.get("strokeWidth", 2.2))), stroke_opacity=opacity)
                    applied += 1

            elif kind == "link":
                uri = str(op.get("uri", "")).strip()
                if not uri:
                    continue
                low_u = uri.lower()
                if low_u.startswith(("javascript:", "vbscript:", "data:", "file:")):
                    continue
                if not low_u.startswith(("http://", "https://", "mailto:")):
                    if uri.startswith("#") and uri[1:].isdigit():
                        tgt_pg = max(0, min(int(uri[1:]) - 1, len(doc) - 1))
                        rect = pymupdf.Rect(
                            float(op["x0"]) / 100.0 * r.width,
                            float(op["y0"]) / 100.0 * r.height,
                            float(op["x1"]) / 100.0 * r.width,
                            float(op["y1"]) / 100.0 * r.height,
                        )
                        rect.normalize()
                        if rect.width > 2 and rect.height > 2:
                            p.insert_link({"kind": pymupdf.LINK_GOTO, "from": rect, "page": tgt_pg})
                            applied += 1
                        continue
                    uri = "https://" + uri
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                if rect.width > 2 and rect.height > 2:
                    p.insert_link({"kind": pymupdf.LINK_URI, "from": rect, "uri": uri})
                    applied += 1

            elif kind == "note":
                pt = pymupdf.Point(float(op.get("x", 10)) / 100.0 * r.width, float(op.get("y", 10)) / 100.0 * r.height)
                annot = p.add_text_annot(pt, str(op.get("text", "Note")))
                annot.set_colors(stroke=col)
                annot.update()
                applied += 1

            elif kind in {"image", "signature"}:
                data_url = str(op.get("dataUrl", ""))
                if "," in data_url:
                    raw = base64.b64decode(data_url.split(",", 1)[1])
                else:
                    continue
                if len(raw) > 15 * 1024 * 1024:
                    raise ValueError("Inserted image exceeds 15 MB limit.")
                try:
                    with Image.open(io.BytesIO(raw)) as check_im:
                        check_im.verify()
                except Exception as exc:
                    raise ValueError("Inserted image data is invalid or corrupted.") from exc
                rect = pymupdf.Rect(
                    float(op["x0"]) / 100.0 * r.width,
                    float(op["y0"]) / 100.0 * r.height,
                    float(op["x1"]) / 100.0 * r.width,
                    float(op["y1"]) / 100.0 * r.height,
                )
                rect.normalize()
                if rect.width > 4 and rect.height > 4:
                    p.insert_image(rect, stream=raw, keep_proportion=True, overlay=True)
                    applied += 1

        doc.save(str(out_path), garbage=3, deflate=True)
        return {"operations_applied": applied, "pages": len(doc)}
    finally:
        doc.close()


# ---------------- INTERACTIVE FORMS STUDIO ---------------- #

def list_form_fields(pdf_path: Path, password: str | None = None) -> list[dict[str, Any]]:
    doc = open_pdf_safe(pdf_path, password)
    fields: list[dict[str, Any]] = []
    try:
        for i, page in enumerate(doc):
            r = page.rect
            for w in page.widgets() or []:
                wr = w.rect
                fields.append(
                    {
                        "page": i + 1,
                        "name": w.field_name or f"field_{len(fields) + 1}",
                        "type": w.field_type_string,
                        "value": w.field_value,
                        "options": w.choice_values or [],
                        "readonly": bool(w.field_flags & 1),
                        "rect_pct": [
                            round(wr.x0 / max(1, r.width) * 100, 2),
                            round(wr.y0 / max(1, r.height) * 100, 2),
                            round(wr.x1 / max(1, r.width) * 100, 2),
                            round(wr.y1 / max(1, r.height) * 100, 2),
                        ],
                    }
                )
        return fields
    finally:
        doc.close()


def apply_form_changes(
    pdf_path: Path,
    out_path: Path,
    values: dict[str, Any] | None = None,
    new_fields: list[dict[str, Any]] | None = None,
    flatten: bool = False,
    password: str | None = None,
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path, password)
    filled = 0
    created = 0
    try:
        if values:
            for page in doc:
                for w in page.widgets() or []:
                    if w.field_name in values:
                        val = values[w.field_name]
                        if w.field_type_string == "CheckBox":
                            w.field_value = bool(val) and str(val).lower() not in {"false", "0", "off", ""}
                        else:
                            w.field_value = str(val)
                        w.update()
                        filled += 1

        for nf in new_fields or []:
            pnum = max(1, min(int(nf.get("page", 1)), len(doc)))
            page = doc[pnum - 1]
            r = page.rect
            rect = pymupdf.Rect(
                float(nf.get("x0", 10)) / 100.0 * r.width,
                float(nf.get("y0", 10)) / 100.0 * r.height,
                float(nf.get("x1", 40)) / 100.0 * r.width,
                float(nf.get("y1", 15)) / 100.0 * r.height,
            )
            rect.normalize()
            w = pymupdf.Widget()
            w.rect = rect
            w.field_name = str(nf.get("name") or f"field_{created + 1}")
            ftype = str(nf.get("type", "text")).lower()
            if ftype == "checkbox":
                w.field_type = pymupdf.PDF_WIDGET_TYPE_CHECKBOX
                w.field_value = bool(nf.get("value", False))
            elif ftype == "dropdown":
                w.field_type = pymupdf.PDF_WIDGET_TYPE_COMBOBOX
                w.choice_values = [str(x) for x in (nf.get("options") or ["Option 1", "Option 2"])]
                w.field_value = str(nf.get("value") or w.choice_values[0])
            else:
                w.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
                w.field_value = str(nf.get("value", ""))
                w.text_fontsize = float(nf.get("fontSize", 11))
            w.border_color = (0.05, 0.43, 0.43)
            w.fill_color = (0.95, 0.99, 0.99)
            page.add_widget(w)
            created += 1

        if flatten:
            doc.bake()
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"filled_fields": filled, "created_fields": created, "flattened": flatten}
    finally:
        doc.close()


# ---------------- COMPARE PDF ---------------- #

def compare_pdfs(pdf_a: Path, pdf_b: Path, out_diff_pdf: Path | None = None) -> dict[str, Any]:
    """Compare two PDFs via both text diff and pixel-level visual diff."""
    da = pymupdf.open(str(pdf_a))
    db = pymupdf.open(str(pdf_b))
    try:
        max_pages = max(len(da), len(db))
        text_a = "\n".join(p.get_text("text") for p in da).splitlines()
        text_b = "\n".join(p.get_text("text") for p in db).splitlines()
        diff_lines = list(
            difflib.unified_diff(text_a, text_b, fromfile="Document A", tofile="Document B", lineterm="")
        )
        added = sum(1 for l in diff_lines if l.startswith("+") and not l.startswith("+++"))
        removed = sum(1 for l in diff_lines if l.startswith("-") and not l.startswith("---"))

        page_diffs = []
        diff_doc = pymupdf.open() if out_diff_pdf else None

        for i in range(min(max_pages, 15)):
            if i < len(da) and i < len(db):
                pa = da[i].get_pixmap(matrix=pymupdf.Matrix(1.2, 1.2), colorspace=pymupdf.csRGB, alpha=False)
                pb = db[i].get_pixmap(matrix=pymupdf.Matrix(1.2, 1.2), colorspace=pymupdf.csRGB, alpha=False)
                ia = np.frombuffer(pa.samples, dtype=np.uint8).reshape(pa.height, pa.width, 3)
                ib = np.frombuffer(pb.samples, dtype=np.uint8).reshape(pb.height, pb.width, 3)
                h = max(ia.shape[0], ib.shape[0])
                w = max(ia.shape[1], ib.shape[1])
                ca = np.full((h, w, 3), 255, dtype=np.uint8)
                cb = np.full((h, w, 3), 255, dtype=np.uint8)
                ca[: ia.shape[0], : ia.shape[1]] = ia
                cb[: ib.shape[0], : ib.shape[1]] = ib
                abs_diff = cv2.absdiff(ca, cb)
                gray_diff = cv2.cvtColor(abs_diff, cv2.COLOR_RGB2GRAY)
                _, mask = cv2.threshold(gray_diff, 18, 255, cv2.THRESH_BINARY)
                changed_pct = round(float(np.count_nonzero(mask)) / float(h * w) * 100.0, 2)
                # Build visual overlay: blend dim original B with bright coral highlights on changed pixels
                vis = (cb.astype(np.float32) * 0.82 + 255 * 0.18).astype(np.uint8)
                vis[mask > 0] = [225, 65, 45]
            else:
                changed_pct = 100.0
                src_p = da[i] if i < len(da) else db[i]
                px = src_p.get_pixmap(matrix=pymupdf.Matrix(1.2, 1.2), colorspace=pymupdf.csRGB, alpha=False)
                vis = np.frombuffer(px.samples, dtype=np.uint8).reshape(px.height, px.width, 3).copy()
                # Tint missing/extra page
                tint = [245, 190, 190] if i < len(da) else [185, 240, 200]
                vis = cv2.addWeighted(vis, 0.72, np.full_like(vis, tint), 0.28, 0)

            page_diffs.append({"page": i + 1, "changed_percent": changed_pct})
            if diff_doc is not None:
                img_buf = io.BytesIO()
                Image.fromarray(vis).save(img_buf, format="PNG")
                np_ = diff_doc.new_page(width=vis.shape[1] * 0.65, height=vis.shape[0] * 0.65)
                np_.insert_image(np_.rect, stream=img_buf.getvalue())

        if diff_doc is not None and out_diff_pdf is not None:
            diff_doc.save(str(out_diff_pdf), garbage=3, deflate=True)
            diff_doc.close()

        return {
            "pages_a": len(da),
            "pages_b": len(db),
            "lines_added": added,
            "lines_removed": removed,
            "identical": added == 0 and removed == 0 and all(p["changed_percent"] == 0 for p in page_diffs),
            "page_diffs": page_diffs,
            "unified_diff": "\n".join(diff_lines[:400]),
        }
    finally:
        da.close()
        db.close()
