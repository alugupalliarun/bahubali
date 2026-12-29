"""Universal format conversion engine: PDF <-> Office, Markdown, HTML, CSV, JSON, Images, CBZ, Scan-to-PDF."""

from __future__ import annotations

import base64
import csv
import io
import json
import re
import zipfile
from pathlib import Path
from typing import Any

import markdown as md_lib
import openpyxl
import pymupdf
import pymupdf4llm
from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from PIL import Image, ImageDraw, ImageFont, ImageOps
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

from backend.config import IMAGE_EXTENSIONS
from backend.ocr_engine import enhance_scan_image
from backend.pdf_engine import open_pdf_safe
from backend.security import escape_html_text, sanitize_html

_BASE_CSS = """
body { font-family: Helvetica, Arial, sans-serif; font-size: 10.5pt; color: #1a202c; line-height: 1.48; }
h1 { font-size: 18pt; color: #0d4b4b; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4pt; margin-top: 10pt; }
h2 { font-size: 14pt; color: #0d6e6e; margin-top: 12pt; }
h3 { font-size: 11.5pt; color: #1e293b; margin-top: 10pt; }
table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 9pt; }
th { background: #e6f2f2; color: #0d4b4b; font-weight: bold; border: 0.6pt solid #94a3b8; padding: 4pt 6pt; text-align: left; }
td { border: 0.6pt solid #cbd5e1; padding: 4pt 6pt; vertical-align: top; }
tr:nth-child(even) td { background: #f8fafc; }
pre, code { font-family: Courier, monospace; font-size: 9pt; background: #f1f5f9; }
pre { padding: 6pt; border: 0.5pt solid #cbd5e1; }
blockquote { border-left: 3pt solid #0d6e6e; padding-left: 8pt; color: #475569; margin: 6pt 0; }
"""


def _render_html_to_pdf(html_body: str, out_pdf: Path, landscape: bool = False, margin: float = 36) -> dict[str, Any]:
    """Render sanitized HTML to crisp paginated PDF natively with PyMuPDF Story (no headless Chrome required)."""
    safe_body = sanitize_html(html_body)
    full_html = f"<html><head><meta charset='utf-8'><style>{_BASE_CSS}</style></head><body>{safe_body}</body></html>"
    width, height = (842, 595) if landscape else (595, 842)
    mediabox = pymupdf.Rect(0, 0, width, height)
    where = pymupdf.Rect(margin, margin, width - margin, height - margin)

    story = pymupdf.Story(html=full_html)
    writer = pymupdf.DocumentWriter(str(out_pdf))
    more = True
    pages = 0
    while more and pages < 200:
        device = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(device)
        writer.end_page()
        pages += 1
    writer.close()
    return {"pages": pages}


# ---------------- PDF -> OTHER FORMATS ---------------- #

def pdf_to_docx(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    from pdf2docx import Converter

    chk = open_pdf_safe(pdf_path)
    pages = len(chk)
    chk.close()
    cv = Converter(str(pdf_path))
    try:
        cv.convert(str(out_path))
    finally:
        cv.close()
    return {"pages": pages, "engine": "pdf2docx", "note": "Complex multi-column layouts or custom embedded fonts may shift slightly in editable Word format."}


def pdf_to_markdown(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    chk = open_pdf_safe(pdf_path)
    chk.close()
    md_text = pymupdf4llm.to_markdown(str(pdf_path))
    out_path.write_text(md_text, encoding="utf-8")
    return {"characters": len(md_text), "lines": md_text.count("\n") + 1, "engine": "pymupdf4llm"}


def pdf_to_txt(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path)
    try:
        parts = [f"--- Page {i + 1} ---\n{p.get_text('text').strip()}" for i, p in enumerate(doc)]
    finally:
        doc.close()
    txt = "\n\n".join(parts)
    out_path.write_text(txt, encoding="utf-8")
    return {"pages": len(parts), "characters": len(txt)}


def pdf_to_html(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path)
    try:
        sections = [f"<section class='pdf-page'><h2>Page {i + 1}</h2>{p.get_text('html')}</section>" for i, p in enumerate(doc)]
    finally:
        doc.close()
    html_out = f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>{escape_html_text(pdf_path.stem)}</title><style>{_BASE_CSS}</style></head><body>{''.join(sections)}</body></html>"
    out_path.write_text(html_out, encoding="utf-8")
    return {"pages": len(sections)}


def _sanitize_sheet_name(name: str, used: set[str]) -> str:
    cleaned = re.sub(r"[\[\]:*?/\\]", "_", name).strip() or "Sheet"
    base = cleaned[:28]
    cand = cleaned[:31]
    n = 2
    while cand.lower() in used:
        cand = f"{base}_{n}"[:31]
        n += 1
    used.add(cand.lower())
    return cand


def _coerce_excel_cell(val: str) -> Any:
    s = val.strip()
    if not s:
        return ""
    if re.fullmatch(r"-?\d{1,15}", s):
        try:
            return int(s)
        except ValueError:
            return val
    if re.fullmatch(r"-?\d{1,12}\.\d{1,8}", s):
        try:
            return float(s)
        except ValueError:
            return val
    return val


def pdf_to_tables_data(pdf_path: Path) -> list[dict[str, Any]]:
    """Extract tables via PyMuPDF find_tables(); fall back to line-grouped text if no bordered tables exist."""
    doc = open_pdf_safe(pdf_path)
    extracted: list[dict[str, Any]] = []
    try:
        for i, page in enumerate(doc):
            try:
                finder = page.find_tables()
                for tidx, tbl in enumerate(finder.tables):
                    rows = tbl.extract()
                    if rows and any(any(c for c in row) for row in rows):
                        clean_rows = [[str(c).replace("\n", " ").strip() if c is not None else "" for c in row] for row in rows]
                        extracted.append({"name": f"Page{i + 1}_Table{tidx + 1}", "rows": clean_rows, "page": i + 1})
            except Exception:
                continue
        if not extracted:
            # Structured fallback: split each page's non-empty lines into rows
            for i, page in enumerate(doc):
                lines = [ln.strip() for ln in page.get_text("text").splitlines() if ln.strip()]
                if lines:
                    extracted.append({"name": f"Page{i + 1}_Text", "rows": [["Line", "Content"]] + [[str(idx + 1), ln] for idx, ln in enumerate(lines)], "page": i + 1})
        return extracted
    finally:
        doc.close()


def pdf_to_xlsx(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    tables = pdf_to_tables_data(pdf_path)
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    used_names: set[str] = set()
    for idx, t in enumerate(tables or [{"name": "Empty", "rows": [["No tables or text detected"]]}]):
        sname = _sanitize_sheet_name(t["name"] or f"Sheet{idx + 1}", used_names)
        ws = wb.create_sheet(title=sname)
        for row in t["rows"]:
            ws.append([_coerce_excel_cell(str(c)) for c in row])
    wb.save(str(out_path))
    return {"sheets": len(wb.sheetnames), "tables_extracted": len(tables)}


def pdf_to_csv(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    tables = pdf_to_tables_data(pdf_path)
    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        for idx, t in enumerate(tables):
            if idx > 0:
                writer.writerow([])
            writer.writerow([f"# {t['name']}"])
            for row in t["rows"]:
                writer.writerow(row)
    return {"tables_extracted": len(tables)}


def pdf_to_json(pdf_path: Path, out_path: Path) -> dict[str, Any]:
    doc = open_pdf_safe(pdf_path)
    try:
        pages = [{"page": i + 1, "width": round(p.rect.width, 1), "height": round(p.rect.height, 1), "text": p.get_text("text").strip()} for i, p in enumerate(doc)]
        meta = doc.metadata or {}
    finally:
        doc.close()
    tables = pdf_to_tables_data(pdf_path)
    payload = {"metadata": meta, "page_count": len(pages), "pages": pages, "tables": tables}
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"pages": len(pages), "tables": len(tables)}


def pdf_to_pptx(pdf_path: Path, out_path: Path, mode: str = "editable") -> dict[str, Any]:
    """Convert PDF pages to PowerPoint slides (editable text boxes preserving color/bold/italic, or crisp image slides)."""
    doc = open_pdf_safe(pdf_path)
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]
    try:
        for i, page in enumerate(doc):
            slide = prs.slides.add_slide(blank)
            if mode == "image":
                pix = page.get_pixmap(matrix=pymupdf.Matrix(2.0, 2.0), alpha=False)
                img_buf = io.BytesIO(pix.tobytes("png"))
                aspect = pix.width / max(1, pix.height)
                max_w, max_h = 13.333, 7.5
                if aspect > max_w / max_h:
                    w, h = max_w, max_w / aspect
                else:
                    h, w = max_h, max_h * aspect
                slide.shapes.add_picture(img_buf, Inches((max_w - w) / 2), Inches((max_h - h) / 2), width=Inches(w), height=Inches(h))
            else:
                # Editable mode: place extracted text blocks accurately as native PPTX text boxes with formatting!
                pw, ph = page.rect.width, page.rect.height
                sx = 12.333 / max(1, pw)
                sy = 6.9 / max(1, ph)
                blocks = page.get_text("dict").get("blocks", [])
                added_any = False
                for b in blocks:
                    if b.get("type") == 0:
                        lines = b.get("lines", [])
                        raw_lines = ["".join(s.get("text", "") for s in ln.get("spans", [])) for ln in lines]
                        if not "".join(raw_lines).strip():
                            continue
                        x0, y0, x1, y1 = b["bbox"]
                        tb = slide.shapes.add_textbox(
                            Inches(0.5 + x0 * sx),
                            Inches(0.3 + y0 * sy),
                            Inches(max(0.8, (x1 - x0) * sx + 0.3)),
                            Inches(max(0.35, (y1 - y0) * sy + 0.18)),
                        )
                        tf = tb.text_frame
                        tf.word_wrap = True
                        for li, ln in enumerate(lines):
                            p = tf.paragraphs[0] if li == 0 else tf.add_paragraph()
                            for s in ln.get("spans", []):
                                txt = str(s.get("text", ""))
                                if not txt:
                                    continue
                                run = p.add_run()
                                run.text = txt
                                fs = max(8.0, min(40.0, float(s.get("size", 12)) * 0.9))
                                run.font.size = Pt(fs)
                                flags = int(s.get("flags", 0))
                                fn_low = str(s.get("font", "")).lower()
                                run.font.bold = bool(flags & 16) or "bold" in fn_low
                                run.font.italic = bool(flags & 2) or "italic" in fn_low or "oblique" in fn_low
                                col = int(s.get("color", 0))
                                run.font.color.rgb = RGBColor((col >> 16) & 255, (col >> 8) & 255, col & 255)
                        added_any = True
                if not added_any:
                    pix = page.get_pixmap(matrix=pymupdf.Matrix(1.6, 1.6), alpha=False)
                    slide.shapes.add_picture(io.BytesIO(pix.tobytes("png")), Inches(0.5), Inches(0.3), height=Inches(6.9))
        prs.save(str(out_path))
        return {"slides": len(doc), "mode": mode}
    finally:
        doc.close()


def pdf_to_images_zip(pdf_path: Path, out_zip: Path, fmt: str = "png", dpi: int = 160, extract_embedded: bool = False) -> dict[str, Any]:
    """Render every page as PNG/JPG/WEBP/TIFF (or extract embedded images) into a ZIP (or CBZ comic archive)."""
    doc = open_pdf_safe(pdf_path)
    zoom = max(0.8, min(3.5, dpi / 72.0))
    norm_fmt = "jpeg" if fmt.lower() in {"jpg", "jpeg"} else fmt.lower()
    ext = "jpg" if norm_fmt == "jpeg" else norm_fmt
    count = 0
    try:
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            if extract_embedded:
                seen: set[int] = set()
                for pi, page in enumerate(doc):
                    for ii, img in enumerate(page.get_images(full=True)):
                        xref = img[0]
                        if xref in seen:
                            continue
                        seen.add(xref)
                        base = doc.extract_image(xref)
                        if base and base.get("image"):
                            e = base.get("ext", "png")
                            zf.writestr(f"page_{pi + 1:03d}_img_{ii + 1:02d}.{e}", base["image"])
                            count += 1
            else:
                for i, page in enumerate(doc):
                    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
                    pil = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                    buf = io.BytesIO()
                    save_kwargs = {"quality": 90} if norm_fmt in {"jpeg", "webp"} else {}
                    pil.save(buf, format=norm_fmt.upper(), **save_kwargs)
                    zf.writestr(f"page_{i + 1:03d}.{ext}", buf.getvalue())
                    count += 1
        return {"images_exported": count, "format": ext, "dpi": dpi}
    finally:
        doc.close()


# ---------------- OFFICE / TEXT / DATA -> PDF & OTHER FORMATS ---------------- #

def _docx_runs_to_html(paragraph) -> str:
    """Convert Word paragraph runs to inline HTML preserving bold, italic, underline, font size, and color."""
    out: list[str] = []
    for run in paragraph.runs:
        raw = run.text
        if not raw:
            continue
        txt = escape_html_text(raw).replace("\n", "<br>")
        styles: list[str] = []
        if run.font and run.font.color and run.font.color.rgb:
            styles.append(f"color:#{run.font.color.rgb}")
        if run.font and run.font.size:
            pt_sz = run.font.size.pt
            if 6 <= pt_sz <= 72:
                styles.append(f"font-size:{pt_sz:.1f}pt")
        if styles:
            txt = f'<span style="{";".join(styles)}">{txt}</span>'
        if run.bold:
            txt = f"<strong>{txt}</strong>"
        if run.italic:
            txt = f"<em>{txt}</em>"
        if run.underline:
            txt = f"<u>{txt}</u>"
        out.append(txt)
    if not out and paragraph.text.strip():
        return escape_html_text(paragraph.text.strip())
    return "".join(out)


def _docx_align_css(paragraph) -> str:
    try:
        al = str(paragraph.alignment or "").upper()
        if "CENTER" in al:
            return "text-align:center;"
        if "RIGHT" in al:
            return "text-align:right;"
        if "JUSTIFY" in al:
            return "text-align:justify;"
    except Exception:
        pass
    return ""


def _iter_docx_block_items(doc: DocxDocument):
    """Yield Paragraph and Table objects in true document reading order."""
    from docx.oxml.table import CT_Tbl
    from docx.oxml.text.paragraph import CT_P
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    for child in doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            yield Paragraph(child, doc)
        elif isinstance(child, CT_Tbl):
            yield Table(child, doc)


def docx_to_html_body(src_path: Path) -> str:
    doc = DocxDocument(str(src_path))
    parts: list[str] = []
    open_list: str | None = None
    embedded_imgs_seen = 0

    def close_list() -> None:
        nonlocal open_list
        if open_list:
            parts.append(f"</{open_list}>")
            open_list = None

    for item in _iter_docx_block_items(doc):
        if hasattr(item, "runs"):  # Paragraph
            # Preserve inline images inside paragraph XML (bounded to 25 images for safety)
            if embedded_imgs_seen < 25:
                for blip in item._element.xpath(".//*[local-name()='blip']"):
                    rid = blip.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
                    if rid and rid in doc.part.related_parts:
                        rel_part = doc.part.related_parts[rid]
                        ct = str(getattr(rel_part, "content_type", ""))
                        if ct.startswith("image/") and len(rel_part.blob) <= 5 * 1024 * 1024:
                            b64 = base64.b64encode(rel_part.blob).decode("ascii")
                            close_list()
                            parts.append(f'<p style="text-align:center;"><img src="data:{ct};base64,{b64}" style="max-width:100%;height:auto;" /></p>')
                            embedded_imgs_seen += 1

            # Respect explicit page breaks inside DOCX
            has_br = bool(item._element.xpath(".//*[local-name()='br' and @*[local-name()='type']='page']"))
            if has_br:
                close_list()
                parts.append('<div style="page-break-after:always;"></div>')

            inner = _docx_runs_to_html(item)
            if not inner.strip():
                continue
            style = (item.style.name or "").lower()
            align_css = _docx_align_css(item)
            style_attr = f' style="{align_css}"' if align_css else ""

            if "list bullet" in style:
                if open_list != "ul":
                    close_list()
                    parts.append("<ul>")
                    open_list = "ul"
                parts.append(f"<li{style_attr}>{inner}</li>")
            elif "list number" in style:
                if open_list != "ol":
                    close_list()
                    parts.append("<ol>")
                    open_list = "ol"
                parts.append(f"<li{style_attr}>{inner}</li>")
            else:
                close_list()
                if "heading 1" in style or "title" in style:
                    parts.append(f"<h1{style_attr}>{inner}</h1>")
                elif "heading 2" in style:
                    parts.append(f"<h2{style_attr}>{inner}</h2>")
                elif "heading 3" in style:
                    parts.append(f"<h3{style_attr}>{inner}</h3>")
                else:
                    parts.append(f"<p{style_attr}>{inner}</p>")
        else:  # Table
            close_list()
            rows_html = []
            for ridx, row in enumerate(item.rows):
                tag = "th" if ridx == 0 else "td"
                cells = "".join(f"<{tag}>{escape_html_text(c.text.strip()).replace(chr(10), '<br>')}</{tag}>" for c in row.cells)
                rows_html.append(f"<tr>{cells}</tr>")
            parts.append(f"<table>{''.join(rows_html)}</table>")
    close_list()
    return "\n".join(parts) if parts else "<p>(Empty document)</p>"


def docx_to_pdf(src_path: Path, out_path: Path) -> dict[str, Any]:
    body = docx_to_html_body(src_path)
    return _render_html_to_pdf(body, out_path)


def docx_to_text_or_md(src_path: Path, out_path: Path, as_md: bool = False) -> dict[str, Any]:
    doc = DocxDocument(str(src_path))
    lines = []
    for p in doc.paragraphs:
        txt = p.text.strip()
        if not txt:
            continue
        style = (p.style.name or "").lower()
        if as_md and ("heading 1" in style or "title" in style):
            lines.append(f"# {txt}")
        elif as_md and "heading 2" in style:
            lines.append(f"## {txt}")
        elif as_md and "heading 3" in style:
            lines.append(f"### {txt}")
        else:
            lines.append(txt)
    for tbl in doc.tables:
        if as_md:
            for ridx, row in enumerate(tbl.rows):
                vals = [c.text.replace("\n", " ").strip() for c in row.cells]
                lines.append("| " + " | ".join(vals) + " |")
                if ridx == 0:
                    lines.append("| " + " | ".join("---" for _ in vals) + " |")
        else:
            for row in tbl.rows:
                lines.append("\t".join(c.text.replace("\n", " ").strip() for c in row.cells))
    content = "\n\n".join(lines)
    out_path.write_text(content, encoding="utf-8")
    return {"characters": len(content)}


def read_tabular_file(src_path: Path) -> list[tuple[str, list[list[str]]]]:
    """Read XLSX/XLSM/CSV/TSV/JSON into list of (sheet_name, rows)."""
    ext = src_path.suffix.lower()
    if ext in {".xlsx", ".xlsm"}:
        wb = openpyxl.load_workbook(str(src_path), data_only=True, read_only=True)
        sheets = []
        try:
            for name in wb.sheetnames:
                ws = wb[name]
                rows = [["" if v is None else str(v) for v in row] for row in ws.iter_rows(values_only=True)]
                if rows:
                    sheets.append((name, rows[:5000]))
        finally:
            wb.close()
        return sheets or [("Sheet1", [])]
    if ext in {".csv", ".tsv"}:
        delim = "\t" if ext == ".tsv" else ","
        with src_path.open("r", encoding="utf-8-sig", errors="replace", newline="") as f:
            rows = list(csv.reader(f, delimiter=delim))
        return [(src_path.stem[:31], rows[:5000])]
    if ext == ".json":
        data = json.loads(src_path.read_text(encoding="utf-8", errors="replace"))
        if isinstance(data, list) and data and isinstance(data[0], dict):
            cols = list(dict.fromkeys(k for item in data if isinstance(item, dict) for k in item.keys()))
            rows = [cols] + [[str(item.get(c, "")) for c in cols] for item in data if isinstance(item, dict)]
            return [(src_path.stem[:31], rows)]
        if isinstance(data, dict):
            rows = [["Key", "Value"]] + [[str(k), json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else str(v)] for k, v in data.items()]
            return [(src_path.stem[:31], rows)]
        return [(src_path.stem[:31], [["Value"], [str(data)]])]
    raise ValueError(f"Unsupported tabular format '{ext}'.")


def spreadsheet_convert(src_path: Path, out_path: Path, target_fmt: str) -> dict[str, Any]:
    sheets = read_tabular_file(src_path)
    tf = target_fmt.lower()
    if tf == "pdf":
        parts = []
        truncated_notes: list[str] = []
        for sname, rows in sheets:
            parts.append(f"<h2>{escape_html_text(sname)}</h2>")
            if not rows:
                parts.append("<p>(Empty sheet)</p>")
                continue
            total_cols = max(len(r) for r in rows)
            max_cols = min(20, total_cols)
            max_rows = 500
            if len(rows) > max_rows or total_cols > max_cols:
                truncated_notes.append(f"{sname} ({min(len(rows), max_rows)}/{len(rows)} rows, {max_cols}/{total_cols} cols)")
            tr_html = []
            for ridx, r in enumerate(rows[:max_rows]):
                tag = "th" if ridx == 0 else "td"
                cells = "".join(f"<{tag}>{escape_html_text(r[c] if c < len(r) else '')}</{tag}>" for c in range(max_cols))
                tr_html.append(f"<tr>{cells}</tr>")
            parts.append(f"<table>{''.join(tr_html)}</table>")
        res = _render_html_to_pdf("".join(parts), out_path, landscape=True, margin=24)
        if truncated_notes:
            res["note"] = "Large sheets truncated for readable PDF layout: " + ", ".join(truncated_notes) + "."
        return res
    if tf == "xlsx":
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        for sname, rows in sheets:
            ws = wb.create_sheet(title=sname[:31] or "Sheet")
            for r in rows:
                ws.append(r)
        wb.save(str(out_path))
        return {"sheets": len(sheets)}
    if tf in {"csv", "tsv"}:
        delim = "\t" if tf == "tsv" else ","
        with out_path.open("w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, delimiter=delim)
            for _, rows in sheets:
                for r in rows:
                    w.writerow(r)
        return {"rows": sum(len(r) for _, r in sheets)}
    if tf == "json":
        obj = {}
        for sname, rows in sheets:
            if len(rows) >= 2:
                headers = rows[0]
                obj[sname] = [{headers[i] if i < len(headers) else f"col_{i}": r[i] if i < len(r) else "" for i in range(max(len(headers), len(r)))} for r in rows[1:]]
            else:
                obj[sname] = rows
        out_path.write_text(json.dumps(obj if len(obj) > 1 else next(iter(obj.values()), []), indent=2, ensure_ascii=False), encoding="utf-8")
        return {"sheets": len(sheets)}
    if tf == "md":
        lines = []
        for sname, rows in sheets:
            lines.append(f"## {sname}")
            for ridx, r in enumerate(rows[:300]):
                lines.append("| " + " | ".join(c.replace("\n", " ") for c in r) + " |")
                if ridx == 0:
                    lines.append("| " + " | ".join("---" for _ in r) + " |")
        out_path.write_text("\n\n".join(lines), encoding="utf-8")
        return {"sheets": len(sheets)}
    if tf == "html":
        parts = []
        for sname, rows in sheets:
            parts.append(f"<h2>{escape_html_text(sname)}</h2><table>")
            for ridx, r in enumerate(rows[:500]):
                tag = "th" if ridx == 0 else "td"
                parts.append("<tr>" + "".join(f"<{tag}>{escape_html_text(c)}</{tag}>" for c in r) + "</tr>")
            parts.append("</table>")
        out_path.write_text(f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{_BASE_CSS}</style></head><body>{''.join(parts)}</body></html>", encoding="utf-8")
        return {"sheets": len(sheets)}
    raise ValueError(f"Unsupported spreadsheet target format '{target_fmt}'.")


def _pptx_rgb(color_obj) -> tuple[float, float, float] | None:
    try:
        if color_obj and color_obj.type is not None and color_obj.rgb:
            rgb = color_obj.rgb
            return (rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0)
    except Exception:
        pass
    return None


def pptx_to_pdf(src_path: Path, out_path: Path) -> dict[str, Any]:
    """Render each PPTX slide cleanly onto a widescreen PDF page preserving fills, colors, alignment & tables."""
    prs = Presentation(str(src_path))
    doc = pymupdf.open()
    sw_pt = prs.slide_width / 12700.0
    sh_pt = prs.slide_height / 12700.0
    try:
        for idx, slide in enumerate(prs.slides, 1):
            page = doc.new_page(width=sw_pt, height=sh_pt)
            # Preserve slide background fill when solid
            bg_rgb = (1.0, 1.0, 1.0)
            try:
                if slide.background.fill.type == 1:
                    c = _pptx_rgb(slide.background.fill.fore_color)
                    if c:
                        bg_rgb = c
            except Exception:
                pass
            page.draw_rect(page.rect, fill=bg_rgb, color=(0.88, 0.90, 0.92), width=0.8)

            for shape in slide.shapes:
                try:
                    x0 = shape.left / 12700.0
                    y0 = shape.top / 12700.0
                    x1 = x0 + shape.width / 12700.0
                    y1 = y0 + shape.height / 12700.0
                    rect = pymupdf.Rect(x0, y0, x1, y1)
                    if shape.shape_type == 13 and hasattr(shape, "image"):
                        page.insert_image(rect, stream=shape.image.blob, keep_proportion=True)
                    elif shape.has_table:
                        tbl = shape.table
                        nrows, ncols = len(tbl.rows), len(tbl.columns)
                        if nrows and ncols:
                            cw = rect.width / ncols
                            rh = rect.height / nrows
                            for ri, row in enumerate(tbl.rows):
                                for ci, cell in enumerate(row.cells):
                                    crect = pymupdf.Rect(x0 + ci * cw, y0 + ri * rh, x0 + (ci + 1) * cw, y0 + (ri + 1) * rh)
                                    cfill = (0.93, 0.95, 0.97) if ri == 0 else None
                                    page.draw_rect(crect, color=(0.65, 0.70, 0.76), fill=cfill, width=0.6)
                                    ctxt = cell.text.strip()
                                    if ctxt:
                                        page.insert_textbox(pymupdf.Rect(crect.x0 + 3, crect.y0 + 2, crect.x1 - 3, crect.y1 - 2), ctxt, fontsize=9.5, fontname="hebo" if ri == 0 else "helv", color=(0.08, 0.10, 0.12))
                    elif shape.has_text_frame:
                        # Optional solid shape fill
                        try:
                            if shape.fill.type == 1:
                                sfill = _pptx_rgb(shape.fill.fore_color)
                                if sfill:
                                    page.draw_rect(rect, fill=sfill, color=None)
                        except Exception:
                            pass
                        txt = shape.text_frame.text.strip()
                        if txt:
                            fs = 14.0
                            col = (0.08, 0.10, 0.12)
                            is_bold = False
                            is_italic = False
                            align = pymupdf.TEXT_ALIGN_LEFT
                            for p in shape.text_frame.paragraphs:
                                if p.alignment == PP_ALIGN.CENTER:
                                    align = pymupdf.TEXT_ALIGN_CENTER
                                elif p.alignment == PP_ALIGN.RIGHT:
                                    align = pymupdf.TEXT_ALIGN_RIGHT
                                for run in p.runs:
                                    if run.font.size:
                                        fs = max(8.0, min(48.0, run.font.size.pt))
                                    rc = _pptx_rgb(run.font.color)
                                    if rc:
                                        col = rc
                                    is_bold = bool(run.font.bold)
                                    is_italic = bool(run.font.italic)
                                    break
                                break
                            fname = "hebi" if (is_bold and is_italic) else "hebo" if is_bold else "heit" if is_italic else "helv"
                            rc_fit = page.insert_textbox(rect, txt, fontsize=fs, fontname=fname, color=col, align=align)
                            if rc_fit < 0:
                                for step_fs in (fs * 0.8, fs * 0.65, 8.0):
                                    if page.insert_textbox(rect, txt, fontsize=step_fs, fontname=fname, color=col, align=align) >= 0:
                                        break
                except Exception:
                    continue
        if len(doc) == 0:
            doc.new_page(width=720, height=405)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"slides": len(doc), "note": "Complex PowerPoint animations, SmartArt, and custom theme gradients may differ in PDF export."}
    finally:
        doc.close()


def pptx_to_text_or_md(src_path: Path, out_path: Path, as_md: bool = True) -> dict[str, Any]:
    prs = Presentation(str(src_path))
    parts = []
    for idx, slide in enumerate(prs.slides, 1):
        items = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                t = shape.text_frame.text.strip()
                if t:
                    items.append(t)
        heading = f"## Slide {idx}" if as_md else f"=== Slide {idx} ==="
        parts.append(heading + "\n\n" + "\n\n".join(items))
    out_path.write_text("\n\n---\n\n".join(parts), encoding="utf-8")
    return {"slides": len(prs.slides)}


def text_or_markup_convert(raw_text: str, src_ext: str, out_path: Path, target_fmt: str) -> dict[str, Any]:
    ext = src_ext.lower()
    tf = target_fmt.lower()
    if ext in {".md", ".markdown"}:
        html_body = md_lib.markdown(raw_text, extensions=["tables", "fenced_code", "nl2br"])
    elif ext in {".html", ".htm"}:
        html_body = sanitize_html(raw_text)
    else:
        html_body = f"<pre style='white-space:pre-wrap;'>{escape_html_text(raw_text)}</pre>"

    if tf == "pdf":
        return _render_html_to_pdf(html_body, out_path)
    if tf == "html":
        out_path.write_text(f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{_BASE_CSS}</style></head><body>{html_body}</body></html>", encoding="utf-8")
        return {"bytes": out_path.stat().st_size}
    if tf == "txt":
        plain = BeautifulSoup(html_body, "html.parser").get_text("\n") if ext in {".html", ".htm"} else raw_text
        out_path.write_text(plain, encoding="utf-8")
        return {"characters": len(plain)}
    if tf == "md":
        if ext in {".html", ".htm"}:
            soup = BeautifulSoup(html_body, "html.parser")
            lines = []
            for el in soup.find_all(["h1", "h2", "h3", "p", "li", "pre"]):
                t = el.get_text(" ").strip()
                if not t:
                    continue
                if el.name == "h1":
                    lines.append(f"# {t}")
                elif el.name == "h2":
                    lines.append(f"## {t}")
                elif el.name == "h3":
                    lines.append(f"### {t}")
                elif el.name == "li":
                    lines.append(f"- {t}")
                elif el.name == "pre":
                    lines.append(f"```\n{t}\n```")
                else:
                    lines.append(t)
            out_path.write_text("\n\n".join(lines), encoding="utf-8")
        else:
            out_path.write_text(raw_text, encoding="utf-8")
        return {"bytes": out_path.stat().st_size}
    if tf == "docx":
        docx = DocxDocument()
        soup = BeautifulSoup(html_body, "html.parser")
        for el in soup.find_all(["h1", "h2", "h3", "p", "li", "pre"]):
            t = el.get_text(" ").strip()
            if not t:
                continue
            if el.name == "h1":
                docx.add_heading(t, level=1)
            elif el.name == "h2":
                docx.add_heading(t, level=2)
            elif el.name == "h3":
                docx.add_heading(t, level=3)
            elif el.name == "li":
                docx.add_paragraph(t, style="List Bullet")
            else:
                docx.add_paragraph(t)
        docx.save(str(out_path))
        return {"bytes": out_path.stat().st_size}
    raise ValueError(f"Unsupported conversion to '{target_fmt}'.")


# ---------------- IMAGES & SCAN-TO-PDF ---------------- #

def images_to_pdf(
    image_paths: list[Path],
    out_path: Path,
    page_size: str = "a4",
    orientation: str = "portrait",
    margin: float = 20,
    scan_enhance: str | None = None,
    deskew: bool = False,
) -> dict[str, Any]:
    """Convert one or more images (or mobile camera scans) into a single clean PDF."""
    sizes = {"a4": (595, 842), "letter": (612, 792), "fit": None}
    doc = pymupdf.open()
    try:
        for ip in image_paths:
            pil = ImageOps.exif_transpose(Image.open(ip)).convert("RGB")
            if scan_enhance:
                pil = enhance_scan_image(pil, mode=scan_enhance, deskew=deskew)
            buf = io.BytesIO()
            pil.save(buf, format="JPEG", quality=90, optimize=True)
            img_bytes = buf.getvalue()

            if page_size == "fit":
                pw, ph = pil.width * 0.75, pil.height * 0.75
                page = doc.new_page(width=pw, height=ph)
                page.insert_image(page.rect, stream=img_bytes)
            else:
                pw, ph = sizes.get(page_size, (595, 842))
                if orientation == "landscape" or (orientation == "auto" and pil.width > pil.height):
                    pw, ph = max(pw, ph), min(pw, ph)
                else:
                    pw, ph = min(pw, ph), max(pw, ph)
                page = doc.new_page(width=pw, height=ph)
                rect = pymupdf.Rect(margin, margin, pw - margin, ph - margin)
                page.insert_image(rect, stream=img_bytes, keep_proportion=True)
        doc.save(str(out_path), garbage=3, deflate=True)
        return {"pages": len(doc), "scan_mode": scan_enhance or "none"}
    finally:
        doc.close()


def convert_image_file(
    src_path: Path,
    out_path: Path,
    target_fmt: str = "webp",
    quality: int = 86,
    max_width: int | None = None,
    strip_metadata: bool = True,
    grayscale: bool = False,
) -> dict[str, Any]:
    """Image converter with resize, quality, grayscale, and EXIF metadata stripping."""
    pil = ImageOps.exif_transpose(Image.open(src_path))
    if max_width and max_width > 0 and pil.width > max_width:
        ratio = max_width / float(pil.width)
        pil = pil.resize((max_width, max(1, int(pil.height * ratio))), Image.Resampling.LANCZOS)
    if grayscale:
        pil = ImageOps.grayscale(pil)

    tf = target_fmt.lower().lstrip(".")
    if tf in {"jpg", "jpeg"}:
        tf = "jpeg"
        if pil.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", pil.size, (255, 255, 255))
            rgba = pil.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[-1])
            pil = bg
        else:
            pil = pil.convert("RGB")
    elif tf == "bmp":
        pil = pil.convert("RGB")
    elif tf == "ico":
        pil = pil.convert("RGBA")
        pil.thumbnail((256, 256), Image.Resampling.LANCZOS)

    save_kwargs: dict[str, Any] = {}
    if tf in {"jpeg", "webp"}:
        save_kwargs["quality"] = max(10, min(100, int(quality)))
    if tf == "jpeg":
        save_kwargs["optimize"] = True
    if tf == "png":
        save_kwargs["optimize"] = True
    if tf == "ico":
        save_kwargs["sizes"] = [(256, 256), (128, 128), (64, 64), (32, 32)]

    # Strip EXIF/metadata cleanly without copying millions of pixels into a Python list!
    if strip_metadata:
        pil = Image.frombytes(pil.mode, pil.size, pil.tobytes())

    pil.save(str(out_path), format=tf.upper(), **save_kwargs)
    return {
        "width": pil.width,
        "height": pil.height,
        "format": tf,
        "original_bytes": src_path.stat().st_size,
        "output_bytes": out_path.stat().st_size,
        "metadata_stripped": strip_metadata,
    }


def universal_convert(src_path: Path, out_path: Path, target_fmt: str, options: dict[str, Any] | None = None) -> dict[str, Any]:
    """Unified multi-format document, data, and image conversion router."""
    opts = options or {}
    src_ext = src_path.suffix.lower()
    tf = target_fmt.lower().lstrip(".")

    if src_ext == ".pdf":
        if tf == "docx":
            return pdf_to_docx(src_path, out_path)
        if tf == "md":
            return pdf_to_markdown(src_path, out_path)
        if tf == "txt":
            return pdf_to_txt(src_path, out_path)
        if tf == "html":
            return pdf_to_html(src_path, out_path)
        if tf == "xlsx":
            return pdf_to_xlsx(src_path, out_path)
        if tf == "csv":
            return pdf_to_csv(src_path, out_path)
        if tf == "json":
            return pdf_to_json(src_path, out_path)
        if tf == "pptx":
            return pdf_to_pptx(src_path, out_path, mode=opts.get("pptx_mode", "editable"))
        if tf in {"png", "jpg", "jpeg", "webp", "tiff", "cbz"}:
            img_fmt = "jpg" if tf == "cbz" else tf
            return pdf_to_images_zip(src_path, out_path, fmt=img_fmt, dpi=int(opts.get("dpi", 160)), extract_embedded=bool(opts.get("extract_embedded", False)))
        if tf == "pdfa":
            from backend.pdf_engine import convert_to_pdfa
            return convert_to_pdfa(src_path, out_path)

    elif src_ext in {".docx", ".docm"}:
        if tf == "pdf":
            return docx_to_pdf(src_path, out_path)
        if tf == "txt":
            return docx_to_text_or_md(src_path, out_path, as_md=False)
        if tf == "md":
            return docx_to_text_or_md(src_path, out_path, as_md=True)
        if tf == "html":
            body = docx_to_html_body(src_path)
            out_path.write_text(f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{_BASE_CSS}</style></head><body>{body}</body></html>", encoding="utf-8")
            return {"bytes": out_path.stat().st_size}

    elif src_ext in {".xlsx", ".xlsm", ".csv", ".tsv", ".json"}:
        return spreadsheet_convert(src_path, out_path, tf)

    elif src_ext in {".pptx", ".pptm"}:
        if tf == "pdf":
            return pptx_to_pdf(src_path, out_path)
        if tf in {"md", "txt"}:
            return pptx_to_text_or_md(src_path, out_path, as_md=(tf == "md"))
        if tf == "html":
            tmp = out_path.with_suffix(".md")
            try:
                pptx_to_text_or_md(src_path, tmp, as_md=True)
                body = md_lib.markdown(tmp.read_text(encoding="utf-8"))
            finally:
                tmp.unlink(missing_ok=True)
            out_path.write_text(f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{_BASE_CSS}</style></head><body>{body}</body></html>", encoding="utf-8")
            return {"bytes": out_path.stat().st_size}
        if tf in {"png", "jpg", "jpeg"}:
            tmp_pdf = out_path.with_suffix(".tmp.pdf")
            pptx_to_pdf(src_path, tmp_pdf)
            res = pdf_to_images_zip(tmp_pdf, out_path, fmt=tf, dpi=int(opts.get("dpi", 150)))
            tmp_pdf.unlink(missing_ok=True)
            return res

    elif src_ext in {".txt", ".md", ".markdown", ".html", ".htm", ".log"}:
        raw = src_path.read_text(encoding="utf-8", errors="replace")
        return text_or_markup_convert(raw, src_ext, out_path, tf)

    elif src_ext in IMAGE_EXTENSIONS:
        if tf == "pdf":
            return images_to_pdf([src_path], out_path, page_size=opts.get("page_size", "fit"), orientation=opts.get("orientation", "auto"))
        if tf in {"png", "jpg", "jpeg", "webp", "bmp", "tiff", "gif", "ico"}:
            return convert_image_file(
                src_path, out_path, target_fmt=tf,
                quality=int(opts.get("quality", 86)),
                max_width=int(opts["max_width"]) if opts.get("max_width") else None,
                strip_metadata=bool(opts.get("strip_metadata", True)),
                grayscale=bool(opts.get("grayscale", False)),
            )

    raise ValueError(f"Conversion from '{src_ext}' to '.{tf}' is not supported.")
