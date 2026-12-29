"""Extended PDF & document utilities for Bahubali:
Alternate/Mix, Split (Half/Size/Text/Bookmarks), Flip, N-up, Booklet, Resize/Margins,
Bates Numbering, Headers & Footers, Invert/Sepia/Contrast, PDF→EPUB, Invoice Generator,
Attachments Extractor, Structure/Font/Size/Privacy Risk Inspector, Redaction Checker,
and Local Document Q&A (BM25 passage search, zero fake cloud AI)."""

from __future__ import annotations

import datetime
import html as _html
import io
import math
import re
import uuid
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import pymupdf
from PIL import Image, ImageOps

from backend.ocr_engine import find_pii_matches
from backend.pdf_engine import _hex_to_rgb01, open_pdf_safe


# ---------------- PAGE MANAGEMENT ---------------- #

def alternate_mix_pdfs(pdf_a: Path, pdf_b: Path, out_path: Path, reverse_b: bool = False) -> dict[str, Any]:
    """Interleave pages from two PDFs (A1, B1, A2, B2...) — ideal for front/back scans."""
    da = open_pdf_safe(pdf_a)
    db = open_pdf_safe(pdf_b)
    out = pymupdf.open()
    try:
        idx_b = list(reversed(range(len(db)))) if reverse_b else list(range(len(db)))
        n = max(len(da), len(idx_b))
        for i in range(n):
            if i < len(da):
                out.insert_pdf(da, from_page=i, to_page=i)
            if i < len(idx_b):
                bp = idx_b[i]
                out.insert_pdf(db, from_page=bp, to_page=bp)
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out), "reversed_b": reverse_b}
    finally:
        out.close()
        da.close()
        db.close()


def flip_pdf(pdf_path: Path, out_path: Path, direction: str = "horizontal", dpi: int = 150) -> dict[str, Any]:
    """Mirror every page horizontally or vertically."""
    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    zoom = max(1.0, min(2.5, dpi / 72.0))
    try:
        for sp in src:
            pix = sp.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
            pil = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            pil = ImageOps.flip(pil) if direction == "vertical" else ImageOps.mirror(pil)
            buf = io.BytesIO()
            pil.save(buf, format="PNG")
            np_ = out.new_page(width=sp.rect.width, height=sp.rect.height)
            np_.insert_image(np_.rect, stream=buf.getvalue())
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out), "direction": direction}
    finally:
        out.close()
        src.close()


def reverse_or_duplicate_pages(pdf_path: Path, out_path: Path, action: str = "reverse", times: int = 2) -> dict[str, Any]:
    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    try:
        if action == "duplicate":
            reps = max(2, min(5, int(times)))
            for i in range(len(src)):
                for _ in range(reps):
                    out.insert_pdf(src, from_page=i, to_page=i)
        else:
            for i in range(len(src) - 1, -1, -1):
                out.insert_pdf(src, from_page=i, to_page=i)
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out), "action": action}
    finally:
        out.close()
        src.close()


def split_pdf_half(pdf_path: Path, out_path: Path, orientation: str = "vertical") -> dict[str, Any]:
    """Cut each PDF page in half (left/right vertical split or top/bottom horizontal split) — great for 2-page book scans."""
    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    try:
        for i, sp in enumerate(src):
            r = sp.rect
            if orientation == "horizontal":
                mid = r.y0 + r.height / 2.0
                clips = [pymupdf.Rect(r.x0, r.y0, r.x1, mid), pymupdf.Rect(r.x0, mid, r.x1, r.y1)]
            else:
                mid = r.x0 + r.width / 2.0
                clips = [pymupdf.Rect(r.x0, r.y0, mid, r.height + r.y0), pymupdf.Rect(mid, r.y0, r.x1, r.y1)]
            for c in clips:
                np_ = out.new_page(width=c.width, height=c.height)
                np_.show_pdf_page(np_.rect, src, i, clip=c)
        out.save(str(out_path), garbage=3, deflate=True)
        return {"source_pages": len(src), "output_pages": len(out), "orientation": orientation}
    finally:
        out.close()
        src.close()


def split_pdf_by_size(pdf_path: Path, out_dir: Path, max_mb: float = 1.0) -> list[Path]:
    """Split a PDF into multiple PDFs each roughly under max_mb MB (O(N) page sizing instead of O(N^2) re-saves)."""
    src = open_pdf_safe(pdf_path)
    limit = max(50_000, int(max_mb * 1024 * 1024))
    outputs: list[Path] = []
    try:
        # Estimate each page's standalone byte weight once so 100+ page PDFs stay fast
        page_est: list[int] = []
        for i in range(len(src)):
            one = pymupdf.open()
            one.insert_pdf(src, from_page=i, to_page=i)
            page_est.append(max(2048, len(one.tobytes(deflate=True))))
            one.close()

        groups: list[list[int]] = []
        cur_group: list[int] = []
        cur_est = 0
        for i, est in enumerate(page_est):
            if cur_group and cur_est + est > limit:
                groups.append(cur_group)
                cur_group = [i]
                cur_est = est
            else:
                cur_group.append(i)
                cur_est += est
        if cur_group:
            groups.append(cur_group)

        for part, pgs in enumerate(groups, 1):
            out = pymupdf.open()
            for pi in pgs:
                out.insert_pdf(src, from_page=pi, to_page=pi)
            fp = out_dir / f"part_{part:02d}.pdf"
            out.save(str(fp), garbage=3, deflate=True)
            out.close()
            outputs.append(fp)
        return outputs
    finally:
        src.close()


def split_pdf_by_text(pdf_path: Path, out_dir: Path, keyword: str) -> list[Path]:
    """Start a new PDF every time a page contains keyword (case-insensitive)."""
    kw = (keyword or "").strip().lower()
    if not kw:
        raise ValueError("Please enter a keyword to split on.")
    src = open_pdf_safe(pdf_path)
    groups: list[list[int]] = []
    try:
        for i, p in enumerate(src):
            txt = p.get_text("text").lower()
            if not groups or kw in txt:
                groups.append([i])
            else:
                groups[-1].append(i)
        outputs: list[Path] = []
        for idx, pgs in enumerate(groups, 1):
            out = pymupdf.open()
            for pi in pgs:
                out.insert_pdf(src, from_page=pi, to_page=pi)
            fp = out_dir / f"section_{idx:02d}.pdf"
            out.save(str(fp), garbage=3, deflate=True)
            out.close()
            outputs.append(fp)
        return outputs
    finally:
        src.close()


def split_pdf_by_bookmarks(pdf_path: Path, out_dir: Path) -> list[Path]:
    """Split PDF at top-level TOC bookmark boundaries."""
    src = open_pdf_safe(pdf_path)
    try:
        toc = [item for item in (src.get_toc() or []) if item[0] == 1 and 1 <= item[2] <= len(src)]
        if not toc:
            raise ValueError("This PDF has no top-level bookmarks/table of contents to split on.")
        starts = sorted(set(item[2] - 1 for item in toc))
        if starts[0] != 0:
            starts.insert(0, 0)
        outputs: list[Path] = []
        for idx, s in enumerate(starts):
            e = starts[idx + 1] - 1 if idx + 1 < len(starts) else len(src) - 1
            if e < s:
                continue
            out = pymupdf.open()
            out.insert_pdf(src, from_page=s, to_page=e)
            fp = out_dir / f"chapter_{idx + 1:02d}_p{s + 1}-{e + 1}.pdf"
            out.save(str(fp), garbage=3, deflate=True)
            out.close()
            outputs.append(fp)
        return outputs
    finally:
        src.close()


def nup_pdf(pdf_path: Path, out_path: Path, per_sheet: int = 4, margin: float = 18, border: bool = True) -> dict[str, Any]:
    """Combine N PDF pages (2, 4, 6, 9) onto a single sheet (N-up printing)."""
    layouts = {2: (2, 1, True), 4: (2, 2, False), 6: (3, 2, True), 9: (3, 3, False)}
    cols, rows, land = layouts.get(per_sheet, (2, 2, False))
    sw, sh = (842, 595) if land else (595, 842)
    cell_w = (sw - margin * (cols + 1)) / cols
    cell_h = (sh - margin * (rows + 1)) / rows

    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    try:
        total = len(src)
        for start in range(0, total, per_sheet):
            sheet = out.new_page(width=sw, height=sh)
            for k in range(per_sheet):
                pi = start + k
                if pi >= total:
                    break
                c = k % cols
                r = k // cols
                x0 = margin + c * (cell_w + margin)
                y0 = margin + r * (cell_h + margin)
                box = pymupdf.Rect(x0, y0, x0 + cell_w, y0 + cell_h)
                sheet.show_pdf_page(box, src, pi)
                if border:
                    sheet.draw_rect(box, color=(0.7, 0.74, 0.79), width=0.6)
        out.save(str(out_path), garbage=3, deflate=True)
        return {"source_pages": total, "sheets": len(out), "per_sheet": per_sheet}
    finally:
        out.close()
        src.close()


def booklet_pdf(pdf_path: Path, out_path: Path, margin: float = 16) -> dict[str, Any]:
    """Impose PDF pages into saddle-stitch booklet order (2-up landscape sheets ready for duplex folding)."""
    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    try:
        n = len(src)
        padded = ((n + 3) // 4) * 4
        sw, sh = 842, 595
        half_w = (sw - margin * 3) / 2
        half_h = sh - margin * 2
        left_box = pymupdf.Rect(margin, margin, margin + half_w, margin + half_h)
        right_box = pymupdf.Rect(margin * 2 + half_w, margin, sw - margin, margin + half_h)

        # Saddle-stitch imposition order: (P-1, 0), (1, P-2), (P-3, 2), (3, P-4)...
        seq = list(range(padded))
        for s in range(padded // 2):
            if s % 2 == 0:
                l_idx, r_idx = seq[-(s + 1)], seq[s]
            else:
                l_idx, r_idx = seq[s], seq[-(s + 1)]
            sheet = out.new_page(width=sw, height=sh)
            if l_idx < n:
                sheet.show_pdf_page(left_box, src, l_idx)
            if r_idx < n:
                sheet.show_pdf_page(right_box, src, r_idx)
            sheet.draw_line(pymupdf.Point(sw / 2, 10), pymupdf.Point(sw / 2, sh - 10), color=(0.8, 0.83, 0.87), dashes="[3 3] 0", width=0.5)
        out.save(str(out_path), garbage=3, deflate=True)
        return {"source_pages": n, "padded_pages": padded, "booklet_sheets": len(out)}
    finally:
        out.close()
        src.close()


def resize_pdf_pages(pdf_path: Path, out_path: Path, page_size: str = "a4", margin_pt: float = 0) -> dict[str, Any]:
    """Scale PDF pages onto standard paper size (A4/Letter/Legal/A3/A5) with optional added white margins."""
    sizes = {"a4": (595, 842), "letter": (612, 792), "legal": (612, 1008), "a3": (842, 1191), "a5": (420, 595)}
    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    try:
        for i, sp in enumerate(src):
            base_w, base_h = sizes.get(page_size.lower(), (sp.rect.width, sp.rect.height))
            if page_size.lower() != "keep":
                if sp.rect.width > sp.rect.height:
                    tw, th = max(base_w, base_h), min(base_w, base_h)
                else:
                    tw, th = min(base_w, base_h), max(base_w, base_h)
            else:
                tw, th = sp.rect.width + margin_pt * 2, sp.rect.height + margin_pt * 2
            np_ = out.new_page(width=tw, height=th)
            inner = pymupdf.Rect(margin_pt, margin_pt, max(margin_pt + 20, tw - margin_pt), max(margin_pt + 20, th - margin_pt))
            np_.show_pdf_page(inner, src, i)
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out), "page_size": page_size.upper(), "margin_pt": margin_pt}
    finally:
        out.close()
        src.close()


# ---------------- LEGAL STAMPS, COLORS & HEADERS ---------------- #

def bates_number_pdf(
    pdf_path: Path,
    out_path: Path,
    prefix: str = "DOC-",
    suffix: str = "",
    start_number: int = 1,
    digits: int = 4,
    position: str = "bottom-right",
    font_size: float = 10,
    color: str = "#0F172A",
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path)
    rgb = _hex_to_rgb01(color, (0.06, 0.09, 0.16))
    digits = max(1, min(10, int(digits)))
    margin = 26
    try:
        for i, page in enumerate(doc):
            num_str = str(start_number + i).zfill(digits)
            label = f"{prefix}{num_str}{suffix}"
            r = page.rect
            tw = pymupdf.get_text_length(label, fontname="cour", fontsize=font_size)
            x = margin if "left" in position else (r.width - tw) / 2 if "center" in position else r.width - margin - tw
            y = margin + font_size if "top" in position else r.height - margin
            page.insert_text(pymupdf.Point(x, y), label, fontsize=font_size, fontname="cour", color=rgb)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {
            "pages_stamped": len(doc),
            "range": f"{prefix}{str(start_number).zfill(digits)}{suffix} → {prefix}{str(start_number + len(doc) - 1).zfill(digits)}{suffix}",
        }
    finally:
        doc.close()


def headers_footers_pdf(
    pdf_path: Path,
    out_path: Path,
    header_left: str = "",
    header_center: str = "",
    header_right: str = "",
    footer_left: str = "",
    footer_center: str = "",
    footer_right: str = "",
    font_size: float = 9.5,
    color: str = "#475569",
    skip_first: bool = False,
) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path)
    rgb = _hex_to_rgb01(color, (0.28, 0.33, 0.41))
    today = datetime.date.today().isoformat()
    total = len(doc)

    def fmt(s: str, n: int) -> str:
        return s.replace("{page}", str(n)).replace("{n}", str(n)).replace("{total}", str(total)).replace("{date}", today)

    try:
        for i, page in enumerate(doc):
            if skip_first and i == 0:
                continue
            r = page.rect
            m = 26
            hy = m + font_size
            fy = r.height - m
            slots = [
                (fmt(header_left, i + 1), m, hy, "left"),
                (fmt(header_center, i + 1), r.width / 2, hy, "center"),
                (fmt(header_right, i + 1), r.width - m, hy, "right"),
                (fmt(footer_left, i + 1), m, fy, "left"),
                (fmt(footer_center, i + 1), r.width / 2, fy, "center"),
                (fmt(footer_right, i + 1), r.width - m, fy, "right"),
            ]
            for text, x, y, align in slots:
                if not text:
                    continue
                tw = pymupdf.get_text_length(text, fontname="helv", fontsize=font_size)
                px = x if align == "left" else x - tw / 2 if align == "center" else x - tw
                page.insert_text(pymupdf.Point(px, y), text, fontsize=font_size, fontname="helv", color=rgb)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"pages_updated": total - (1 if skip_first and total > 0 else 0)}
    finally:
        doc.close()


def color_filter_pdf(pdf_path: Path, out_path: Path, mode: str = "dark", dpi: int = 150) -> dict[str, Any]:
    """Convert PDF color palette: dark (invert), sepia (warm reading), contrast (high contrast)."""
    src = open_pdf_safe(pdf_path)
    out = pymupdf.open()
    zoom = max(1.0, min(2.5, dpi / 72.0))
    try:
        for sp in src:
            pix = sp.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
            arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3).astype(np.float32)
            if mode == "dark":
                # Clean dark-mode inversion (soft slate black instead of harsh #000)
                arr = 255.0 - arr
                arr = np.clip(arr * 0.90 + 16.0, 0, 255)
            elif mode == "sepia":
                r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
                nr = 0.393 * r + 0.769 * g + 0.189 * b
                ng = 0.349 * r + 0.686 * g + 0.168 * b
                nb = 0.272 * r + 0.534 * g + 0.131 * b
                arr = np.clip(np.stack([nr, ng, nb], axis=-1), 0, 255)
            elif mode == "contrast":
                arr = np.clip((arr - 128.0) * 1.55 + 128.0, 0, 255)
            buf = io.BytesIO()
            Image.fromarray(arr.astype(np.uint8)).save(buf, format="PNG")
            np_ = out.new_page(width=sp.rect.width, height=sp.rect.height)
            np_.insert_image(np_.rect, stream=buf.getvalue())
        out.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(out), "mode": mode}
    finally:
        out.close()
        src.close()


# ---------------- EXPORT: EPUB, ATTACHMENTS, INVOICE ---------------- #

def pdf_to_epub(pdf_path: Path, out_path: Path, title: str = "", author: str = "") -> dict[str, Any]:
    """Build a valid EPUB 3 e-book directly from a PDF without requiring Calibre."""
    doc = open_pdf_safe(pdf_path)
    meta = doc.metadata or {}
    book_title = (title or meta.get("title") or pdf_path.stem).strip()
    book_author = (author or meta.get("author") or "Bahubali").strip()
    uid = f"urn:uuid:{uuid.uuid4()}"

    chapters: list[tuple[str, str]] = []
    try:
        for i, p in enumerate(doc, 1):
            paras = [ln.strip() for ln in p.get_text("text").splitlines() if ln.strip()]
            body = "\n".join(f"<p>{_html.escape(ln)}</p>" for ln in paras) or "<p>(Blank page)</p>"
            chapters.append((f"Page {i}", body))
    finally:
        doc.close()

    with zipfile.ZipFile(out_path, "w") as zf:
        zf.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        zf.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
            '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        )
        manifest_items = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>']
        spine_items = []
        nav_lis = []
        for idx, (ctitle, body) in enumerate(chapters, 1):
            fname = f"chap_{idx:03d}.xhtml"
            xhtml = (
                f'<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html>'
                f'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>{_html.escape(ctitle)}</title></head>'
                f'<body><h2>{_html.escape(ctitle)}</h2>{body}</body></html>'
            )
            zf.writestr(f"OEBPS/{fname}", xhtml)
            manifest_items.append(f'<item id="c{idx}" href="{fname}" media-type="application/xhtml+xml"/>')
            spine_items.append(f'<itemref idref="c{idx}"/>')
            nav_lis.append(f'<li><a href="{fname}">{_html.escape(ctitle)}</a></li>')

        zf.writestr(
            "OEBPS/nav.xhtml",
            f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'
            f'<head><title>Contents</title></head><body><nav epub:type="toc"><ol>{"".join(nav_lis)}</ol></nav></body></html>',
        )
        opf = (
            f'<?xml version="1.0" encoding="utf-8"?>'
            f'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">'
            f'<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f'<dc:identifier id="uid">{uid}</dc:identifier>'
            f'<dc:title>{_html.escape(book_title)}</dc:title>'
            f'<dc:creator>{_html.escape(book_author)}</dc:creator>'
            f'<dc:language>en</dc:language></metadata>'
            f'<manifest>{"".join(manifest_items)}</manifest>'
            f'<spine>{"".join(spine_items)}</spine></package>'
        )
        zf.writestr("OEBPS/content.opf", opf)

    return {"chapters": len(chapters), "title": book_title}


def extract_attachments_zip(pdf_path: Path, out_zip: Path) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path)
    try:
        names = doc.embfile_names()
        if not names:
            raise ValueError("No embedded file attachments found in this PDF.")
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for nm in names:
                data = doc.embfile_get(nm)
                safe_nm = re.sub(r"[^A-Za-z0-9._-]+", "_", nm.replace("\\", "/").split("/")[-1]) or "attachment"
                zf.writestr(safe_nm, data)
        return {"attachments_extracted": len(names), "files": names}
    finally:
        doc.close()


def generate_invoice_pdf(data: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Generate a crisp GST/Tax Invoice PDF from structured form fields."""
    from backend.convert_engine import _render_html_to_pdf

    seller = _html.escape(str(data.get("seller", "Your Company")))
    buyer = _html.escape(str(data.get("buyer", "Client Name")))
    inv_no = _html.escape(str(data.get("invoice_no", "INV-001")))
    date_s = _html.escape(str(data.get("date", datetime.date.today().isoformat())))
    currency = _html.escape(str(data.get("currency", "$")))
    tax_pct = max(0.0, min(100.0, float(data.get("tax_pct", 0))))
    notes = _html.escape(str(data.get("notes", "Thank you for your business.")))
    items = data.get("items") or []

    rows_html = []
    subtotal = 0.0
    for it in items:
        desc = _html.escape(str(it.get("description", "Item")))
        qty = float(it.get("qty", 1))
        rate = float(it.get("rate", 0))
        amt = qty * rate
        subtotal += amt
        rows_html.append(f"<tr><td>{desc}</td><td style='text-align:right'>{qty:g}</td><td style='text-align:right'>{currency}{rate:,.2f}</td><td style='text-align:right'>{currency}{amt:,.2f}</td></tr>")
    tax_amt = subtotal * (tax_pct / 100.0)
    grand = subtotal + tax_amt

    body = f"""
    <div style="border-bottom:2.5pt solid #4F46E5;padding-bottom:10pt;margin-bottom:16pt;">
      <table style="border:none;margin:0;">
        <tr>
          <td style="border:none;padding:0;background:transparent;"><h1 style="margin:0;border:none;color:#0F172A;font-size:22pt;">INVOICE</h1><div style="color:#475569;">#{inv_no} · {date_s}</div></td>
          <td style="border:none;padding:0;text-align:right;background:transparent;"><strong style="font-size:12pt;color:#4F46E5;">{seller}</strong></td>
        </tr>
      </table>
    </div>
    <p style="margin-bottom:14pt;"><strong>Bill To:</strong><br>{buyer.replace(chr(10), '<br>')}</p>
    <table>
      <tr><th style="background:#EEF2FF;color:#0F172A;">Description</th><th style="background:#EEF2FF;color:#0F172A;text-align:right;">Qty</th><th style="background:#EEF2FF;color:#0F172A;text-align:right;">Rate</th><th style="background:#EEF2FF;color:#0F172A;text-align:right;">Amount</th></tr>
      {''.join(rows_html) or '<tr><td colspan="4">No line items</td></tr>'}
    </table>
    <table style="width:45%;margin-left:auto;margin-top:12pt;">
      <tr><td style="border:none;">Subtotal</td><td style="border:none;text-align:right;">{currency}{subtotal:,.2f}</td></tr>
      <tr><td style="border:none;">Tax ({tax_pct:g}%)</td><td style="border:none;text-align:right;">{currency}{tax_amt:,.2f}</td></tr>
      <tr><td style="border-top:1.5pt solid #0F172A;font-weight:bold;font-size:12pt;">Total</td><td style="border-top:1.5pt solid #0F172A;text-align:right;font-weight:bold;font-size:12pt;color:#4F46E5;">{currency}{grand:,.2f}</td></tr>
    </table>
    <p style="margin-top:24pt;color:#475569;font-size:9.5pt;">{notes}</p>
    """
    _render_html_to_pdf(body, out_path)
    return {"invoice_no": inv_no, "subtotal": round(subtotal, 2), "tax": round(tax_amt, 2), "total": round(grand, 2)}


# ---------------- INSPECTORS, PRIVACY SCANNER & LOCAL Q&A ---------------- #

def deep_inspect_pdf(pdf_path: Path) -> dict[str, Any]:
    """Combined Structure Inspector + Font Inspector + Size Analyzer + Privacy Risk & Redaction Checker."""
    doc = open_pdf_safe(pdf_path)
    file_size = pdf_path.stat().st_size
    try:
        fonts_set: set[str] = set()
        img_bytes_total = 0
        img_count = 0
        annots_count = 0
        links_count = 0
        widgets_count = 0
        js_hits = 0
        full_text_parts = []
        page_sizes = []
        dark_rect_risks = 0

        for i, p in enumerate(doc):
            r = p.rect
            page_sizes.append({"page": i + 1, "size": f"{round(r.width)}×{round(r.height)} pt", "orientation": "Landscape" if r.width > r.height else "Portrait"})
            for f in p.get_fonts() or []:
                if f[3]:
                    fonts_set.add(str(f[3]))
            for im in p.get_images(full=True) or []:
                img_count += 1
                try:
                    info = doc.extract_image(im[0])
                    if info and info.get("image"):
                        img_bytes_total += len(info["image"])
                except Exception:
                    pass
            annots_count += len(list(p.annots() or []))
            links_count += len(p.get_links() or [])
            widgets_count += len(list(p.widgets() or []))
            txt = p.get_text("text")
            full_text_parts.append(txt)

            # Redaction checker: detect dark filled rectangles drawn OVER selectable text!
            for dr in p.get_drawings() or []:
                fill = dr.get("fill")
                if fill and len(fill) == 3 and max(fill) < 0.15:
                    rect = dr.get("rect")
                    if rect and rect.width > 12 and rect.height > 6:
                        under = p.get_text("text", clip=rect).strip()
                        if len(under) >= 3:
                            dark_rect_risks += 1

        # Check PDF catalog for JS indicators
        raw_bytes = pdf_path.read_bytes()
        if b"/JavaScript" in raw_bytes or b"/JS " in raw_bytes or b"/OpenAction" in raw_bytes:
            js_hits += 1

        full_text = "\n".join(full_text_parts)
        words = len(re.findall(r"\S+", full_text))
        pii = find_pii_matches(full_text)
        pii_counts = dict(Counter(h["category"] for h in pii))
        meta = {k: v for k, v in (doc.metadata or {}).items() if v}

        risks: list[str] = []
        if meta:
            risks.append(f"Hidden metadata present ({', '.join(meta.keys())})")
        if doc.get_xml_metadata():
            risks.append("XMP XML metadata stream present")
        if doc.embfile_count() > 0:
            risks.append(f"{doc.embfile_count()} embedded attachment(s)")
        if js_hits:
            risks.append("Possible JavaScript / OpenAction trigger detected")
        if dark_rect_risks > 0:
            risks.append(f"FAKE REDACTION WARNING: {dark_rect_risks} dark box(es) appear to cover selectable text underneath!")
        if pii:
            risks.append(f"Sensitive PII detected: {pii_counts}")

        risk_level = "HIGH" if dark_rect_risks > 0 or js_hits else "MEDIUM" if (meta or pii or doc.embfile_count() > 0) else "LOW"
        img_pct = round(min(100.0, img_bytes_total / max(1, file_size) * 100.0), 1)
        return {
            "file_size_bytes": file_size,
            "page_count": len(doc),
            "word_count": words,
            "character_count": len(full_text),
            "fonts_count": len(fonts_set),
            "fonts": sorted(fonts_set)[:40],
            "image_count": img_count,
            "estimated_image_bytes": img_bytes_total,
            "image_share_percent": img_pct,
            "size_hint": "Embedded images make up most of this PDF — run Compress PDF to shrink it." if img_pct > 50 else "PDF size is mostly vector content/text/streams.",
            "annotations": annots_count,
            "links": links_count,
            "form_fields": widgets_count,
            "attachments": doc.embfile_count(),
            "bookmarks": len(doc.get_toc() or []),
            "metadata": meta,
            "has_xmp": bool(doc.get_xml_metadata()),
            "javascript_detected": bool(js_hits),
            "fake_redaction_warnings": dark_rect_risks,
            "pii_counts": pii_counts,
            "risk_level": risk_level,
            "risk_findings": risks,
            "page_sizes": page_sizes[:20],
        }
    finally:
        doc.close()


def chat_search_pdf(pdf_path: Path, question: str, top_k: int = 4) -> dict[str, Any]:
    """Honest local BM25/overlap passage Q&A (no cloud LLM required!)."""
    q = (question or "").strip()
    if not q:
        raise ValueError("Please ask a question about the PDF.")
    q_toks = [w.lower() for w in re.findall(r"[A-Za-z0-9_]{2,}", q) if w.lower() not in {"the", "and", "for", "what", "when", "where", "how", "why", "who", "this", "that", "with", "from", "are", "was", "does", "can", "about", "tell", "give", "pdf"}]
    if not q_toks:
        q_toks = [w.lower() for w in re.findall(r"[A-Za-z0-9_]+", q)]

    doc = open_pdf_safe(pdf_path)
    chunks: list[tuple[int, str]] = []
    try:
        for i, p in enumerate(doc, 1):
            text = p.get_text("text").strip()
            for para in re.split(r"\n{2,}", text):
                clean = re.sub(r"\s+", " ", para).strip()
                if len(clean) >= 20:
                    chunks.append((i, clean[:600]))
    finally:
        doc.close()

    if not chunks:
        return {"answer": "No selectable text found. Run OCR PDF first for scanned documents.", "sources": [], "mode": "Local Passage Search (no cloud AI)"}

    q_set = set(q_toks)
    scored = []
    for pg, txt in chunks:
        toks = [w.lower() for w in re.findall(r"[A-Za-z0-9_]{2,}", txt)]
        tf = Counter(toks)
        overlap = sum(math.log1p(tf.get(t, 0)) for t in q_set if tf.get(t, 0) > 0)
        if q.lower() in txt.lower():
            overlap += 3.0
        if overlap > 0:
            scored.append((overlap, pg, txt))
    scored.sort(key=lambda x: x[0], reverse=True)
    top = scored[:top_k]
    if not top:
        return {"answer": f"No direct passages matched '{q}'. Try different keywords from the document.", "sources": [], "mode": "Local Passage Search (no cloud AI)"}

    answer = "\n\n".join(f"[Page {pg}] {txt}" for _, pg, txt in top)
    return {
        "answer": answer,
        "sources": [{"page": pg, "score": round(sc, 2), "excerpt": txt} for sc, pg, txt in top],
        "mode": "Local Passage Search (no cloud AI)",
    }


# ---------------- EXTRA PDF & OFFICE ENGINES ---------------- #

def compress_pdf_target_size(pdf_path: Path, out_path: Path, target_kb: int = 500) -> dict[str, Any]:
    """Shrink PDF toward an exact KB target using binary-search DPI + JPEG quality."""
    target_bytes = max(20_000, int(target_kb) * 1024)
    orig_bytes = pdf_path.stat().st_size
    if orig_bytes <= target_bytes:
        out_path.write_bytes(pdf_path.read_bytes())
        return {"original_bytes": orig_bytes, "output_bytes": orig_bytes, "target_kb": target_kb, "already_under_target": True}

    src = open_pdf_safe(pdf_path)
    best_bytes: bytes | None = None
    best_params = (72, 35)
    try:
        # Try fast lossless deflate/garbage first
        lossless = src.tobytes(garbage=4, deflate=True, clean=True)
        if len(lossless) <= target_bytes:
            out_path.write_bytes(lossless)
            return {"original_bytes": orig_bytes, "output_bytes": len(lossless), "target_kb": target_kb, "method": "lossless"}

        # Search descending DPI/quality presets to hit target cleanly while keeping best legibility
        presets = [
            (150, 75), (130, 68), (115, 60), (100, 52), (90, 45),
            (80, 40), (72, 35), (64, 30), (56, 26), (48, 22),
        ]
        for dpi, q in presets:
            tmp = pymupdf.open()
            zoom = dpi / 72.0
            for sp in src:
                pix = sp.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
                pil = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                buf = io.BytesIO()
                pil.save(buf, format="JPEG", quality=q, optimize=True)
                np_ = tmp.new_page(width=sp.rect.width, height=sp.rect.height)
                np_.insert_image(np_.rect, stream=buf.getvalue())
            cand = tmp.tobytes(garbage=4, deflate=True)
            tmp.close()
            best_bytes = cand
            best_params = (dpi, q)
            if len(cand) <= target_bytes:
                break

        out_path.write_bytes(best_bytes or lossless)
        final_sz = out_path.stat().st_size
        return {
            "original_bytes": orig_bytes,
            "output_bytes": final_sz,
            "target_kb": target_kb,
            "dpi_used": best_params[0],
            "quality_used": best_params[1],
            "hit_target": final_sz <= target_bytes,
        }
    finally:
        src.close()


def pdf_to_long_image(pdf_path: Path, out_path: Path, fmt: str = "png", dpi: int = 120, gap: int = 12, max_pages: int = 20) -> dict[str, Any]:
    """Stitch PDF pages vertically into a single continuous scroll image."""
    src = open_pdf_safe(pdf_path)
    zoom = max(0.7, min(2.0, dpi / 72.0))
    rendered: list[Image.Image] = []
    try:
        pages_n = min(len(src), max_pages)
        for i in range(pages_n):
            pix = src[i].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
            rendered.append(Image.frombytes("RGB", [pix.width, pix.height], pix.samples))
    finally:
        src.close()

    if not rendered:
        raise ValueError("PDF has no pages to stitch.")
    max_w = max(im.width for im in rendered)
    total_h = sum(im.height for im in rendered) + gap * max(0, len(rendered) - 1)
    # Guard against absurd memory allocation
    if total_h > 28000:
        scale = 28000 / total_h
        rendered = [im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.Resampling.LANCZOS) for im in rendered]
        max_w = max(im.width for im in rendered)
        total_h = sum(im.height for im in rendered) + gap * max(0, len(rendered) - 1)

    canvas = Image.new("RGB", (max_w, total_h), (241, 245, 249))
    y = 0
    for im in rendered:
        canvas.paste(im, ((max_w - im.width) // 2, y))
        y += im.height + gap

    tf = "jpeg" if fmt.lower() in {"jpg", "jpeg"} else fmt.lower()
    kwargs = {"quality": 88} if tf in {"jpeg", "webp"} else {"optimize": True}
    canvas.save(str(out_path), format=tf.upper(), **kwargs)
    return {"pages_stitched": len(rendered), "width": max_w, "height": total_h, "format": tf}


def scrub_office_metadata(src_path: Path, out_path: Path) -> dict[str, Any]:
    """Scrub author, company, timestamps, comments & revision metadata from DOCX/XLSX/PPTX OOXML ZIP."""
    removed: list[str] = []
    dropped_paths: set[str] = set()
    try:
        zin_ctx = zipfile.ZipFile(src_path, "r")
    except zipfile.BadZipFile as exc:
        raise ValueError("File is not a valid Office OOXML document (.docx/.xlsx/.pptx).") from exc
    with zin_ctx as zin:
        for item in zin.infolist():
            low = item.filename.lower()
            if any(skip in low for skip in ("docprops/custom.xml", "docprops/thumbnail", "comments.xml", "comments", "revision")):
                dropped_paths.add(item.filename.lower())
        dropped_names = {Path(p).name.lower() for p in dropped_paths}

        with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                nm = item.filename
                low = nm.lower()
                if low == "docprops/core.xml":
                    clean_core = (
                        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                        'xmlns:dc="http://purl.org/dc/elements/1.1/" '
                        'xmlns:dcterms="http://purl.org/dc/terms/" '
                        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                        '<dc:title/><dc:creator/><cp:lastModifiedBy/><dc:subject/><dc:description/><cp:keywords/>'
                        '</cp:coreProperties>'
                    ).encode("utf-8")
                    zout.writestr(item, clean_core)
                    removed.append(f"{nm} (scrubbed)")
                    continue
                if low in dropped_paths:
                    removed.append(nm)
                    continue
                data = zin.read(nm)
                if low == "docprops/app.xml":
                    txt = data.decode("utf-8", errors="replace")
                    txt = re.sub(r"<Company>.*?</Company>", "<Company/>", txt, flags=re.S)
                    txt = re.sub(r"<Manager>.*?</Manager>", "<Manager/>", txt, flags=re.S)
                    data = txt.encode("utf-8")
                    removed.append(f"{nm} (scrubbed)")
                elif low.endswith(".rels") and dropped_names:
                    txt = data.decode("utf-8", errors="replace")
                    for dn in dropped_names:
                        txt = re.sub(rf'<Relationship\b[^>]*Target="[^"]*{re.escape(dn)}"[^>]*/>', "", txt, flags=re.I)
                    data = txt.encode("utf-8")
                elif low == "[content_types].xml" and dropped_names:
                    txt = data.decode("utf-8", errors="replace")
                    for dn in dropped_names:
                        txt = re.sub(rf'<Override\b[^>]*PartName="[^"]*{re.escape(dn)}"[^>]*/>', "", txt, flags=re.I)
                    data = txt.encode("utf-8")
                elif low.endswith(".xml") and low.startswith("word/document"):
                    txt = data.decode("utf-8", errors="replace")
                    txt = re.sub(r'\s+w:rsid[A-Za-z]*="[^"]*"', "", txt)
                    data = txt.encode("utf-8")
                zout.writestr(item, data)
    return {"cleaned_entries": len(removed), "removed": removed[:20]}


def word_to_excel(src_path: Path, out_path: Path) -> dict[str, Any]:
    """Extract every table (and optional paragraphs) from a Word .docx file into Excel .xlsx."""
    import openpyxl
    from docx import Document as DocxDocument

    dd = DocxDocument(str(src_path))
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    t_count = 0
    for idx, tbl in enumerate(dd.tables, 1):
        ws = wb.create_sheet(title=f"Table_{idx}")
        for row in tbl.rows:
            ws.append([c.text.replace("\n", " ").strip() for c in row.cells])
        t_count += 1
    paras = [p.text.strip() for p in dd.paragraphs if p.text.strip()]
    if paras or t_count == 0:
        ws = wb.create_sheet(title="Text")
        ws.append(["Line", "Text"])
        for i, p in enumerate(paras, 1):
            ws.append([i, p])
    wb.save(str(out_path))
    return {"tables_extracted": t_count, "sheets": len(wb.sheetnames)}


def excel_to_word(src_path: Path, out_path: Path) -> dict[str, Any]:
    """Convert Excel/CSV/TSV worksheets into formatted Word .docx tables."""
    from docx import Document as DocxDocument
    from backend.convert_engine import read_tabular_file

    sheets = read_tabular_file(src_path)
    dd = DocxDocument()
    for sname, rows in sheets:
        dd.add_heading(sname, level=2)
        if not rows:
            dd.add_paragraph("(Empty sheet)")
            continue
        cols = min(12, max(len(r) for r in rows))
        sample_rows = rows[:200]
        tbl = dd.add_table(rows=len(sample_rows), cols=cols)
        tbl.style = "Table Grid"
        for ri, r in enumerate(sample_rows):
            for ci in range(cols):
                tbl.cell(ri, ci).text = str(r[ci]) if ci < len(r) else ""
    dd.save(str(out_path))
    return {"sheets": len(sheets)}


def generate_resume_pdf(data: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Generate a clean ATS-friendly Resume/CV PDF from structured inputs."""
    from backend.convert_engine import _render_html_to_pdf

    name = _html.escape(str(data.get("name", "Your Name")))
    role = _html.escape(str(data.get("role", "Job Title")))
    contact = _html.escape(str(data.get("contact", "email@example.com | +1 555-0100 | City")))
    summary = _html.escape(str(data.get("summary", ""))).replace("\n", "<br>")
    exp = _html.escape(str(data.get("experience", ""))).replace("\n", "<br>")
    edu = _html.escape(str(data.get("education", ""))).replace("\n", "<br>")
    skills = _html.escape(str(data.get("skills", ""))).replace("\n", ", ")

    body = f"""
    <div style="border-bottom:2pt solid #4F46E5;padding-bottom:8pt;margin-bottom:12pt;">
      <h1 style="margin:0;border:none;font-size:22pt;color:#0F172A;">{name}</h1>
      <div style="font-size:12pt;color:#4F46E5;font-weight:bold;margin:2pt 0;">{role}</div>
      <div style="font-size:9.5pt;color:#475569;">{contact}</div>
    </div>
    {f'<h2>Summary</h2><p>{summary}</p>' if summary else ''}
    {f'<h2>Experience</h2><p>{exp}</p>' if exp else ''}
    {f'<h2>Education</h2><p>{edu}</p>' if edu else ''}
    {f'<h2>Skills</h2><p>{skills}</p>' if skills else ''}
    """
    _render_html_to_pdf(body, out_path)
    return {"name": name, "role": role}
