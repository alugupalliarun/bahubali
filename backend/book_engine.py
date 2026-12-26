"""DesignCraft-inspired Book Layout & Publishing Engine for Bahubali.

Supports:
- Real book trim sizes (6x9, 5.5x8.5, 5x8, A5, A4, Letter, 8x8 Square)
- Mirrored inside/outside margins (gutter) for facing book spreads
- Master/parent page running headers (alternating book/chapter title) & folios (Roman front matter + Arabic body)
- Two-pass automatic Table of Contents with exact computed chapter page numbers
- Threaded chapter pagination powered by pymupdf.Story (selectable text + embedded local fonts)
- Optional odd-page (recto) chapter starts, drop caps, first-line indent, 1 or 2 columns, justified typography
- Print-ready 0.125" bleed & vector corner crop marks / registration ticks
- Optional saddle-stitch booklet imposition (4-up printer spreads)
- Valid EPUB 3 export (pure Python stdlib zipfile)
- PDF-to-Book draft chapter importer
"""

from __future__ import annotations

import base64
import datetime as _dt
import html as _html
import io
import re
import uuid
import zipfile
from pathlib import Path
from typing import Any

import pymupdf

from backend.fonts import build_pymupdf_font_css_and_archive, list_available_fonts

TRIM_SIZES: dict[str, tuple[float, float, str]] = {
    "6x9": (432.0, 648.0, '6" × 9" US Trade'),
    "5.5x8.5": (396.0, 612.0, '5.5" × 8.5" Digest'),
    "5x8": (360.0, 576.0, '5" × 8" Novel'),
    "a5": (419.53, 595.28, "A5 (148 × 210 mm)"),
    "a4": (595.28, 841.89, "A4 (210 × 297 mm)"),
    "letter": (612.0, 792.0, '8.5" × 11" Letter'),
    "8x8": (576.0, 576.0, '8" × 8" Square'),
}

_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_DATA_IMG_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$", re.I)


def _safe_hex(val: Any, default: str) -> str:
    s = str(val or "").strip()
    return s if _HEX_RE.match(s) else default


def _hex_to_rgb(hex_color: str) -> tuple[float, float, float]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def _to_roman(num: int) -> str:
    if num <= 0:
        return ""
    vals = [(1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"),
            (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")]
    out = []
    for v, sym in vals:
        while num >= v:
            out.append(sym)
            num -= v
    return "".join(out)


def _decode_cover_image(data_url: str | None) -> tuple[bytes, str] | None:
    if not data_url:
        return None
    s = str(data_url).strip()
    m = _DATA_IMG_RE.match(s)
    if not m:
        return None
    ext = "jpeg" if m.group(1).lower() in ("jpg", "jpeg") else m.group(1).lower()
    raw = base64.b64decode(m.group(2))
    if len(raw) > 6 * 1024 * 1024:
        raise ValueError("Cover image exceeds 6 MB limit.")
    return raw, ext


def _inline_md(text: str) -> str:
    esc = _html.escape(text)
    esc = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", esc)
    esc = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"<em>\1</em>", esc)
    return esc


def _markdown_to_book_html(body: str, *, drop_cap: bool, indent_first: bool, accent: str) -> str:
    """Convert plain text / lightweight markdown chapter body into book-styled HTML."""
    lines = (body or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks: list[str] = []
    para_buf: list[str] = []
    list_buf: list[tuple[str, str]] = []
    first_para_done = False

    def flush_para() -> None:
        nonlocal first_para_done
        if not para_buf:
            return
        joined = " ".join(x.strip() for x in para_buf if x.strip())
        para_buf.clear()
        if not joined:
            return
        rendered = _inline_md(joined)
        if not first_para_done:
            first_para_done = True
            if drop_cap and len(joined) >= 2 and joined[0].isalnum():
                ch = _html.escape(joined[0])
                rest = _inline_md(joined[1:])
                blocks.append(
                    f'<p class="no-indent"><span class="dropcap" style="color:{accent};">{ch}</span>{rest}</p>'
                )
                return
            blocks.append(f'<p class="no-indent">{rendered}</p>')
            return
        cls = "indent" if indent_first else "spaced"
        blocks.append(f'<p class="{cls}">{rendered}</p>')

    def flush_list() -> None:
        if not list_buf:
            return
        tag = list_buf[0][0]
        items = "".join(f"<li>{_inline_md(txt)}</li>" for _, txt in list_buf)
        list_buf.clear()
        blocks.append(f"<{tag}>{items}</{tag}>")

    for raw in lines:
        s = raw.strip()
        if not s:
            flush_para()
            flush_list()
            continue
        if s in ("---", "***", "___"):
            flush_para()
            flush_list()
            blocks.append(f'<div class="scene-break" style="color:{accent};">✦ &nbsp; ✦ &nbsp; ✦</div>')
            continue
        if s.startswith("## "):
            flush_para()
            flush_list()
            blocks.append(f"<h3>{_inline_md(s[3:].strip())}</h3>")
            continue
        if s.startswith("# "):
            flush_para()
            flush_list()
            blocks.append(f"<h2>{_inline_md(s[2:].strip())}</h2>")
            continue
        if s.startswith("> "):
            flush_para()
            flush_list()
            blocks.append(f'<blockquote style="border-left:2.5pt solid {accent};">{_inline_md(s[2:].strip())}</blockquote>')
            continue
        if re.match(r"^[-*•]\s+", s):
            flush_para()
            if list_buf and list_buf[0][0] != "ul":
                flush_list()
            list_buf.append(("ul", re.sub(r"^[-*•]\s+", "", s)))
            continue
        if re.match(r"^\d+[.)]\s+", s):
            flush_para()
            if list_buf and list_buf[0][0] != "ol":
                flush_list()
            list_buf.append(("ol", re.sub(r"^\d+[.)]\s+", "", s)))
            continue
        flush_list()
        para_buf.append(s)

    flush_para()
    flush_list()
    return "\n".join(blocks)


def _normalize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    raw_chapters = payload.get("chapters") or []
    if not isinstance(raw_chapters, list) or not raw_chapters:
        raise ValueError("Add at least one chapter before exporting.")
    if len(raw_chapters) > 120:
        raise ValueError("Maximum 120 chapters per book export.")

    chapters = []
    total_chars = 0
    for idx, ch in enumerate(raw_chapters, 1):
        title = str(ch.get("title") or f"Chapter {idx}").strip()[:180]
        subtitle = str(ch.get("subtitle") or "").strip()[:240]
        body = str(ch.get("body") or "")
        total_chars += len(title) + len(subtitle) + len(body)
        if total_chars > 2_000_000:
            raise ValueError("Book content exceeds 2 MB text limit.")
        chapters.append({"title": title, "subtitle": subtitle, "body": body})

    trim_key = str(payload.get("trim_size") or "6x9").lower()
    if trim_key not in TRIM_SIZES:
        trim_key = "6x9"
    tw, th, trim_label = TRIM_SIZES[trim_key]

    margins = payload.get("margins") or {}
    m_top = max(24.0, min(120.0, float(margins.get("top", 54))))
    m_bottom = max(24.0, min(120.0, float(margins.get("bottom", 54))))
    m_inside = max(24.0, min(130.0, float(margins.get("inside", 64))))
    m_outside = max(24.0, min(120.0, float(margins.get("outside", 46))))

    available_fonts = {f["key"]: f for f in list_available_fonts()}
    font_key = str(payload.get("font_key") or "georgia").lower()
    if font_key not in available_fonts:
        font_key = "georgia" if "georgia" in available_fonts else next(iter(available_fonts), "times")
    font_entry = available_fonts.get(font_key)
    font_name = font_entry["name"] if font_entry else "Georgia"
    font_generic = "monospace" if (font_entry and font_entry["category"] == "Mono") else "serif" if (font_entry and font_entry["category"] == "Serif") else "sans-serif"
    font_css = f"'{font_name}', {font_generic}"

    return {
        "title": str(payload.get("title") or "Untitled Book").strip()[:180],
        "subtitle": str(payload.get("subtitle") or "").strip()[:240],
        "author": str(payload.get("author") or "").strip()[:140],
        "publisher": str(payload.get("publisher") or "").strip()[:140],
        "year": str(payload.get("year") or _dt.date.today().year).strip()[:12],
        "edition": str(payload.get("edition") or "First Edition").strip()[:60],
        "isbn": str(payload.get("isbn") or "").strip()[:40],
        "copyright_note": str(payload.get("copyright_note") or "All rights reserved.").strip()[:600],
        "cover_image": payload.get("cover_image") or None,
        "chapters": chapters,
        "trim_key": trim_key,
        "trim_w": tw,
        "trim_h": th,
        "trim_label": trim_label,
        "m_top": m_top,
        "m_bottom": m_bottom,
        "m_inside": m_inside,
        "m_outside": m_outside,
        "font_key": font_key,
        "font_name": font_name,
        "font_css": font_css,
        "font_size": max(7.5, min(22.0, float(payload.get("font_size", 10.5)))),
        "line_height": max(1.1, min(2.2, float(payload.get("line_height", 1.45)))),
        "columns": 2 if int(payload.get("columns", 1)) == 2 else 1,
        "align": "left" if str(payload.get("align") or "justify") == "left" else "justify",
        "drop_cap": bool(payload.get("drop_cap", True)),
        "indent_first": bool(payload.get("indent_first", True)),
        "odd_chapter_start": bool(payload.get("odd_chapter_start", True)),
        "include_cover": bool(payload.get("include_cover", True)),
        "include_copyright": bool(payload.get("include_copyright", True)),
        "include_toc": bool(payload.get("include_toc", True)),
        "running_headers": bool(payload.get("running_headers", True)),
        "page_numbers": bool(payload.get("page_numbers", True)),
        "folio_pos": str(payload.get("folio_pos") or "bottom-outside"),
        "opener_style": str(payload.get("opener_style") or "classic"),
        "paper_color": _safe_hex(payload.get("paper_color"), "#FFFFFF"),
        "ink_color": _safe_hex(payload.get("ink_color"), "#1A1C22"),
        "accent_color": _safe_hex(payload.get("accent_color"), "#781F27"),
        "bleed_marks": bool(payload.get("bleed_marks", False)),
        "booklet_impose": bool(payload.get("booklet_impose", False)),
    }


def _page_margins(cfg: dict[str, Any], is_odd: bool) -> tuple[float, float, float, float]:
    """Return (left, top, right, bottom) honoring mirrored inside/outside book gutters."""
    if is_odd:
        return (cfg["m_inside"], cfg["m_top"], cfg["m_outside"], cfg["m_bottom"])
    return (cfg["m_outside"], cfg["m_top"], cfg["m_inside"], cfg["m_bottom"])


def _build_book_css(cfg: dict[str, Any], font_faces_css: str) -> str:
    col_css = "column-count:2; column-gap:16pt;" if cfg["columns"] == 2 else ""
    indent_css = "text-indent:16pt; margin:0 0 2pt 0;" if cfg["indent_first"] else "margin:0 0 8pt 0;"
    return f"""
{font_faces_css}
body {{
  font-family: {cfg['font_css']};
  font-size: {cfg['font_size']:.2f}pt;
  line-height: {cfg['line_height']:.2f};
  color: {cfg['ink_color']};
  margin: 0;
  padding: 0;
}}
.ch-body {{
  text-align: {cfg['align']};
  {col_css}
}}
.ch-body p.indent {{ {indent_css} }}
.ch-body p.spaced {{ margin: 0 0 8pt 0; }}
.ch-body p.no-indent {{ margin: 0 0 4pt 0; text-indent: 0; }}
.ch-body h2 {{
  font-size: {cfg['font_size'] * 1.28:.1f}pt;
  font-weight: 700;
  margin: 14pt 0 5pt 0;
  color: {cfg['ink_color']};
  text-align: left;
  page-break-after: avoid;
}}
.ch-body h3 {{
  font-size: {cfg['font_size'] * 1.12:.1f}pt;
  font-weight: 700;
  font-style: italic;
  margin: 11pt 0 4pt 0;
  color: {cfg['ink_color']};
  text-align: left;
  page-break-after: avoid;
}}
.ch-body blockquote {{
  margin: 10pt 14pt;
  padding: 2pt 0 2pt 10pt;
  font-style: italic;
  color: #44403C;
  text-align: left;
}}
.ch-body ul, .ch-body ol {{ margin: 6pt 0 8pt 18pt; padding: 0; text-align: left; }}
.ch-body li {{ margin-bottom: 3pt; }}
.dropcap {{
  font-size: {cfg['font_size'] * 2.5:.1f}pt;
  font-weight: 700;
  line-height: 0.9;
  padding-right: 2pt;
}}
.scene-break {{
  text-align: center;
  margin: 14pt 0;
  font-size: {cfg['font_size'] * 0.9:.1f}pt;
  letter-spacing: 4pt;
}}
.opener {{
  text-align: {'left' if cfg['opener_style'] == 'minimal' else 'center'};
  margin-top: {'12pt' if cfg['opener_style'] == 'minimal' else '48pt'};
  margin-bottom: 24pt;
}}
.opener-kicker {{
  font-size: {max(7.5, cfg['font_size'] * 0.78):.1f}pt;
  letter-spacing: 2.2pt;
  text-transform: uppercase;
  color: {cfg['accent_color']};
  margin-bottom: 6pt;
}}
.opener-title {{
  font-size: {cfg['font_size'] * 1.95:.1f}pt;
  font-weight: 700;
  line-height: 1.15;
  color: {cfg['ink_color']};
  margin: 0 0 6pt 0;
}}
.opener-sub {{
  font-size: {cfg['font_size'] * 1.05:.1f}pt;
  font-style: italic;
  color: #57534E;
  margin: 0 0 10pt 0;
}}
"""


def _draw_crop_marks(page: pymupdf.Page, trim_rect: pymupdf.Rect, bleed: float) -> None:
    """Draw print-shop corner crop marks and registration ticks outside the bleed area."""
    sh = page.new_shape()
    mark_len = 12.0
    gap = 3.0
    x0, y0, x1, y1 = trim_rect.x0, trim_rect.y0, trim_rect.x1, trim_rect.y1
    # Top-left
    sh.draw_line((x0, y0 - bleed - gap), (x0, y0 - bleed - gap - mark_len))
    sh.draw_line((x0 - bleed - gap, y0), (x0 - bleed - gap - mark_len, y0))
    # Top-right
    sh.draw_line((x1, y0 - bleed - gap), (x1, y0 - bleed - gap - mark_len))
    sh.draw_line((x1 + bleed + gap, y0), (x1 + bleed + gap + mark_len, y0))
    # Bottom-left
    sh.draw_line((x0, y1 + bleed + gap), (x0, y1 + bleed + gap + mark_len))
    sh.draw_line((x0 - bleed - gap, y1), (x0 - bleed - gap - mark_len, y1))
    # Bottom-right
    sh.draw_line((x1, y1 + bleed + gap), (x1, y1 + bleed + gap + mark_len))
    sh.draw_line((x1 + bleed + gap, y1), (x1 + bleed + gap + mark_len, y1))
    sh.finish(color=(0.0, 0.0, 0.0), width=0.45)
    sh.commit()


def _paginate_chapter_to_doc(
    doc: pymupdf.Document,
    ch_idx: int,
    ch: dict[str, str],
    cfg: dict[str, Any],
    css: str,
    arch: pymupdf.Archive,
    ox: float,
    oy: float,
    pw: float,
    ph: float,
    paper_rgb: tuple[float, float, float],
    bleed: float,
    start_body_num: int,
) -> tuple[int, list[dict[str, Any]]]:
    """Render one chapter across as many pages as needed via pymupdf.Story."""
    tw, th = cfg["trim_w"], cfg["trim_h"]
    accent_rgb = _hex_to_rgb(cfg["accent_color"])
    rule_orn = (
        f'<div style="width:42pt;border-top:1.5pt solid {cfg["accent_color"]};margin:8pt {"auto" if cfg["opener_style"] != "minimal" else "0"};"></div>'
        if cfg["opener_style"] in ("classic", "royal") else ""
    )
    kicker_txt = f"Chapter {ch_idx}" if cfg["opener_style"] != "royal" else f"✦ &nbsp; Chapter {ch_idx} &nbsp; ✦"
    ch_html = (
        f'<div class="opener">'
        f'<div class="opener-kicker">{kicker_txt}</div>'
        f'<div class="opener-title">{_html.escape(ch["title"])}</div>'
        + (f'<div class="opener-sub">{_html.escape(ch["subtitle"])}</div>' if ch["subtitle"] else "")
        + rule_orn
        + '</div>'
        + f'<div class="ch-body">'
        + _markdown_to_book_html(ch["body"], drop_cap=cfg["drop_cap"], indent_first=cfg["indent_first"], accent=cfg["accent_color"])
        + '</div>'
    )

    story = pymupdf.Story(html=ch_html, user_css=css, archive=arch)
    page_meta: list[dict[str, Any]] = []
    cur_num = start_body_num
    more = 1
    local_pg = 0
    # Render threaded story pages via DocumentWriter (PyMuPDF Story API requires a Device, not a Page)
    writer_buf = io.BytesIO()
    writer = pymupdf.DocumentWriter(writer_buf)
    page_specs: list[tuple[int, bool, bool]] = []
    while more and local_pg < 400:
        is_odd = (cur_num % 2 == 1)
        ml, mt, mr, mb = _page_margins(cfg, is_odd)
        rect = pymupdf.Rect(ox + ml, oy + mt, ox + tw - mr, oy + th - mb)
        dev = writer.begin_page(pymupdf.Rect(0, 0, pw, ph))
        more, _filled = story.place(rect)
        story.draw(dev)
        writer.end_page()
        page_specs.append((cur_num, is_odd, local_pg == 0))
        cur_num += 1
        local_pg += 1
    writer.close()

    story_pdf = pymupdf.open(stream=writer_buf.getvalue(), filetype="pdf")
    try:
        for s_idx, (pnum, is_odd, is_op) in enumerate(page_specs):
            page = doc.new_page(width=pw, height=ph)
            if cfg["paper_color"].upper() != "#FFFFFF":
                fill_r = pymupdf.Rect(ox - bleed, oy - bleed, ox + tw + bleed, oy + th + bleed)
                page.draw_rect(fill_r, color=None, fill=paper_rgb)
            page.show_pdf_page(pymupdf.Rect(0, 0, pw, ph), story_pdf, s_idx)
            page_meta.append({
                "page_index": len(doc) - 1,
                "kind": "body",
                "folio": str(pnum),
                "is_odd": is_odd,
                "is_opener": is_op,
                "chapter_title": ch["title"],
            })
            if cfg["opener_style"] == "royal" and is_op:
                ml, mt, mr, mb = _page_margins(cfg, is_odd)
                tr = pymupdf.Rect(ox + ml * 0.45, oy + mt * 0.45, ox + tw - mr * 0.45, oy + th - mb * 0.45)
                page.draw_rect(tr, color=accent_rgb, width=0.55)
    finally:
        story_pdf.close()
    return cur_num, page_meta


def _apply_imposition_booklet(src_doc: pymupdf.Document, trim_w: float, trim_h: float) -> pymupdf.Document:
    """Impose pages as saddle-stitch printer spreads (padded to multiple of 4)."""
    n = len(src_doc)
    padded = ((n + 3) // 4) * 4
    out = pymupdf.open()
    sw, sh = trim_w * 2, trim_h
    pairs: list[tuple[int, int]] = []
    for i in range(padded // 2):
        if i % 2 == 0:
            pairs.append((padded - 1 - i, i))
        else:
            pairs.append((i, padded - 1 - i))
    for left_idx, right_idx in pairs:
        sp = out.new_page(width=sw, height=sh)
        if 0 <= left_idx < n:
            sp.show_pdf_page(pymupdf.Rect(0, 0, trim_w, trim_h), src_doc, left_idx)
        if 0 <= right_idx < n:
            sp.show_pdf_page(pymupdf.Rect(trim_w, 0, sw, sh), src_doc, right_idx)
    return out


def generate_book_pdf(payload: dict[str, Any], out_path: Path) -> dict[str, Any]:
    cfg = _normalize_payload(payload)
    cover_img = _decode_cover_image(cfg["cover_image"])
    font_faces_css, arch = build_pymupdf_font_css_and_archive()
    css = _build_book_css(cfg, font_faces_css)

    tw, th = cfg["trim_w"], cfg["trim_h"]
    bleed = 9.0 if (cfg["bleed_marks"] and not cfg["booklet_impose"]) else 0.0
    slug = 18.0 if (cfg["bleed_marks"] and not cfg["booklet_impose"]) else 0.0
    ox = oy = bleed + slug
    pw, ph = tw + 2 * (bleed + slug), th + 2 * (bleed + slug)
    paper_rgb = _hex_to_rgb(cfg["paper_color"])
    ink_rgb = _hex_to_rgb(cfg["ink_color"])
    accent_rgb = _hex_to_rgb(cfg["accent_color"])

    # PASS 1: Paginate chapters to determine exact real starting page numbers for Auto TOC
    tmp_doc = pymupdf.open()
    body_num = 1
    toc_entries: list[tuple[int, str, int]] = []
    for idx, ch in enumerate(cfg["chapters"], 1):
        if cfg["odd_chapter_start"] and body_num % 2 == 0:
            tmp_doc.new_page(width=pw, height=ph)
            body_num += 1
        toc_entries.append((idx, ch["title"], body_num))
        body_num, _ = _paginate_chapter_to_doc(
            tmp_doc, idx, ch, cfg, css, arch, ox, oy, pw, ph, paper_rgb, bleed, body_num
        )
    tmp_doc.close()

    # PASS 2: Build the final publication PDF (Cover -> Copyright -> Auto TOC -> Chapters)
    doc = pymupdf.open()
    all_meta: list[dict[str, Any]] = []
    front_num = 1

    # Cover Page
    if cfg["include_cover"]:
        pg = doc.new_page(width=pw, height=ph)
        fill_r = pymupdf.Rect(ox - bleed, oy - bleed, ox + tw + bleed, oy + th + bleed)
        pg.draw_rect(fill_r, color=None, fill=paper_rgb)
        if cover_img:
            raw_b, _ext = cover_img
            pg.insert_image(fill_r, stream=raw_b, keep_proportion=False)
            # Subtle bottom scrim for title legibility
            scrim = pymupdf.Rect(ox, oy + th * 0.56, ox + tw, oy + th)
            pg.draw_rect(scrim, color=None, fill=(0.06, 0.07, 0.09), fill_opacity=0.68)
            title_col = "#FFFFFF"
            sub_col = "#E8DFC9"
        else:
            # Elegant bordered book cover
            frame = pymupdf.Rect(ox + 28, oy + 28, ox + tw - 28, oy + th - 28)
            pg.draw_rect(frame, color=accent_rgb, width=1.4)
            inner = pymupdf.Rect(ox + 34, oy + 34, ox + tw - 34, oy + th - 34)
            pg.draw_rect(inner, color=accent_rgb, width=0.5)
            title_col = cfg["ink_color"]
            sub_col = cfg["accent_color"]

        cover_html = (
            f'<div style="font-family:{cfg["font_css"]};text-align:center;color:{title_col};">'
            f'<div style="font-size:{max(8, cfg["font_size"] * 0.8):.1f}pt;letter-spacing:2.4pt;text-transform:uppercase;color:{sub_col};margin-bottom:16pt;">{_html.escape(cfg["edition"])}</div>'
            f'<div style="font-size:{cfg["font_size"] * 2.7:.1f}pt;font-weight:700;line-height:1.12;margin-bottom:12pt;">{_html.escape(cfg["title"])}</div>'
            + (f'<div style="font-size:{cfg["font_size"] * 1.2:.1f}pt;font-style:italic;color:{sub_col};margin-bottom:26pt;">{_html.escape(cfg["subtitle"])}</div>' if cfg["subtitle"] else "")
            + (f'<div style="width:52pt;border-top:1.5pt solid {sub_col};margin:14pt auto;"></div>')
            + (f'<div style="font-size:{cfg["font_size"] * 1.15:.1f}pt;letter-spacing:1.2pt;margin-top:22pt;">{_html.escape(cfg["author"])}</div>' if cfg["author"] else "")
            + '</div>'
        )
        c_top = oy + (th * 0.61 if cover_img else th * 0.28)
        c_rect = pymupdf.Rect(ox + 48, c_top, ox + tw - 48, oy + th - 48)
        pg.insert_htmlbox(c_rect, cover_html, css=font_faces_css, archive=arch)
        all_meta.append({"page_index": len(doc) - 1, "kind": "cover", "folio": "", "is_odd": True, "is_opener": True, "chapter_title": ""})
        front_num += 1

    # Copyright Page
    if cfg["include_copyright"]:
        pg = doc.new_page(width=pw, height=ph)
        if cfg["paper_color"].upper() != "#FFFFFF":
            pg.draw_rect(pymupdf.Rect(ox - bleed, oy - bleed, ox + tw + bleed, oy + th + bleed), color=None, fill=paper_rgb)
        ml, mt, mr, mb = _page_margins(cfg, is_odd=False)
        cp_lines = [
            f"<strong>{_html.escape(cfg['title'])}</strong>",
            _html.escape(cfg["edition"]),
            f"Copyright © {_html.escape(cfg['year'])} {_html.escape(cfg['author'] or cfg['publisher'] or 'Author')}",
        ]
        if cfg["publisher"]:
            cp_lines.append(f"Published by {_html.escape(cfg['publisher'])}")
        if cfg["isbn"]:
            cp_lines.append(f"ISBN: {_html.escape(cfg['isbn'])}")
        cp_lines.append(_html.escape(cfg["copyright_note"]))
        cp_html = (
            f'<div style="font-family:{cfg["font_css"]};font-size:{max(7.5, cfg["font_size"] * 0.86):.1f}pt;'
            f'line-height:1.5;color:{cfg["ink_color"]};">'
            + "<br><br>".join(cp_lines)
            + "</div>"
        )
        pg.insert_htmlbox(pymupdf.Rect(ox + ml, oy + th * 0.56, ox + tw - mr, oy + th - mb), cp_html, css=font_faces_css, archive=arch)
        all_meta.append({"page_index": len(doc) - 1, "kind": "copyright", "folio": "", "is_odd": False, "is_opener": True, "chapter_title": ""})
        front_num += 1

    # Auto Table of Contents
    if cfg["include_toc"]:
        toc_rows = "".join(
            f'<tr>'
            f'<td style="padding:5pt 8pt 5pt 0;border-bottom:0.5pt dotted #A8A29E;font-size:{cfg["font_size"]:.1f}pt;">'
            f'<span style="color:{cfg["accent_color"]};font-weight:700;margin-right:6pt;">{idx}.</span>{_html.escape(t)}'
            f'</td>'
            f'<td style="padding:5pt 0;border-bottom:0.5pt dotted #A8A29E;text-align:right;font-weight:700;width:36pt;font-size:{cfg["font_size"]:.1f}pt;">{pgn}</td>'
            f'</tr>'
            for idx, t, pgn in toc_entries
        )
        toc_html = (
            f'<div class="opener" style="margin-top:24pt;margin-bottom:18pt;">'
            f'<div class="opener-kicker">Contents</div>'
            f'<div class="opener-title" style="font-size:{cfg["font_size"] * 1.7:.1f}pt;">Table of Contents</div>'
            f'<div style="width:42pt;border-top:1.2pt solid {cfg["accent_color"]};margin:8pt auto;"></div>'
            f'</div>'
            f'<table style="width:100%;border-collapse:collapse;">{toc_rows}</table>'
        )
        toc_story = pymupdf.Story(html=toc_html, user_css=css, archive=arch)
        toc_buf = io.BytesIO()
        toc_writer = pymupdf.DocumentWriter(toc_buf)
        toc_odds: list[bool] = []
        more = 1
        while more and len(toc_odds) < 20:
            is_odd = (front_num % 2 == 1)
            ml, mt, mr, mb = _page_margins(cfg, is_odd)
            dev = toc_writer.begin_page(pymupdf.Rect(0, 0, pw, ph))
            more, _ = toc_story.place(pymupdf.Rect(ox + ml, oy + mt, ox + tw - mr, oy + th - mb))
            toc_story.draw(dev)
            toc_writer.end_page()
            toc_odds.append(is_odd)
            front_num += 1
        toc_writer.close()
        toc_pdf = pymupdf.open(stream=toc_buf.getvalue(), filetype="pdf")
        try:
            start_f = front_num - len(toc_odds)
            for t_idx, is_odd in enumerate(toc_odds):
                pg = doc.new_page(width=pw, height=ph)
                if cfg["paper_color"].upper() != "#FFFFFF":
                    pg.draw_rect(pymupdf.Rect(ox - bleed, oy - bleed, ox + tw + bleed, oy + th + bleed), color=None, fill=paper_rgb)
                pg.show_pdf_page(pymupdf.Rect(0, 0, pw, ph), toc_pdf, t_idx)
                all_meta.append({"page_index": len(doc) - 1, "kind": "toc", "folio": _to_roman(start_f + t_idx), "is_odd": is_odd, "is_opener": True, "chapter_title": "Contents"})
        finally:
            toc_pdf.close()

    # Chapters
    body_num = 1
    for idx, ch in enumerate(cfg["chapters"], 1):
        if cfg["odd_chapter_start"] and body_num % 2 == 0:
            blank = doc.new_page(width=pw, height=ph)
            if cfg["paper_color"].upper() != "#FFFFFF":
                blank.draw_rect(pymupdf.Rect(ox - bleed, oy - bleed, ox + tw + bleed, oy + th + bleed), color=None, fill=paper_rgb)
            all_meta.append({"page_index": len(doc) - 1, "kind": "blank", "folio": "", "is_odd": False, "is_opener": True, "chapter_title": ""})
            body_num += 1
        body_num, ch_meta = _paginate_chapter_to_doc(
            doc, idx, ch, cfg, css, arch, ox, oy, pw, ph, paper_rgb, bleed, body_num
        )
        all_meta.extend(ch_meta)

    # Master / Parent Page Overlays: Running Headers, Folios, Crop Marks
    muted_rgb = tuple(min(1.0, c * 0.65 + 0.30) for c in ink_rgb)
    for m in all_meta:
        pg = doc[m["page_index"]]
        ml, mt, mr, mb = _page_margins(cfg, m["is_odd"])
        if cfg["running_headers"] and m["kind"] == "body" and not m["is_opener"]:
            hdr_text = m["chapter_title"] if m["is_odd"] else cfg["title"]
            hdr_rect = pymupdf.Rect(ox + ml, oy + max(12.0, mt - 24.0), ox + tw - mr, oy + mt - 6.0)
            align_flag = pymupdf.TEXT_ALIGN_RIGHT if m["is_odd"] else pymupdf.TEXT_ALIGN_LEFT
            pg.insert_textbox(hdr_rect, hdr_text[:80], fontsize=max(7.0, cfg["font_size"] * 0.78), fontname="helv", color=muted_rgb, align=align_flag)
            pg.draw_line((ox + ml, oy + mt - 8.0), (ox + tw - mr, oy + mt - 8.0), color=(0.80, 0.78, 0.74), width=0.35)

        if cfg["page_numbers"] and m["folio"]:
            fp = cfg["folio_pos"]
            if fp == "bottom-outside":
                al = pymupdf.TEXT_ALIGN_RIGHT if m["is_odd"] else pymupdf.TEXT_ALIGN_LEFT
                f_rect = pymupdf.Rect(ox + ml, oy + th - mb + 14.0, ox + tw - mr, oy + th - max(8.0, mb - 30.0))
            elif fp == "top-outside":
                al = pymupdf.TEXT_ALIGN_RIGHT if m["is_odd"] else pymupdf.TEXT_ALIGN_LEFT
                f_rect = pymupdf.Rect(ox + ml, oy + max(10.0, mt - 24.0), ox + tw - mr, oy + mt - 6.0)
            else:
                al = pymupdf.TEXT_ALIGN_CENTER
                f_rect = pymupdf.Rect(ox + ml, oy + th - mb + 14.0, ox + tw - mr, oy + th - max(8.0, mb - 30.0))
            pg.insert_textbox(f_rect, m["folio"], fontsize=max(7.5, cfg["font_size"] * 0.82), fontname="helv", color=muted_rgb, align=al)

        if cfg["bleed_marks"] and not cfg["booklet_impose"]:
            _draw_crop_marks(pg, pymupdf.Rect(ox, oy, ox + tw, oy + th), bleed)

    # Set real PDF Metadata & Bookmarks/Outline (TOC)
    doc.set_metadata({
        "title": cfg["title"],
        "author": cfg["author"],
        "subject": cfg["subtitle"],
        "creator": "Bahubali Book Maker (DesignCraft Layout Engine)",
        "producer": "PyMuPDF",
    })
    toc_outline = []
    body_map = {m["folio"]: m["page_index"] + 1 for m in all_meta if m["kind"] == "body" and m["folio"]}
    for idx, t, pgn in toc_entries:
        real_pg = body_map.get(str(pgn))
        if real_pg:
            toc_outline.append([1, f"{idx}. {t}", real_pg])
    if toc_outline:
        doc.set_toc(toc_outline)

    final_doc = _apply_imposition_booklet(doc, tw, th) if cfg["booklet_impose"] else doc
    page_count = len(final_doc)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    final_doc.save(str(out_path), garbage=3, deflate=True)
    if final_doc is not doc:
        final_doc.close()
    doc.close()

    return {
        "pages": page_count,
        "chapters": len(cfg["chapters"]),
        "trim_label": cfg["trim_label"],
        "font_name": cfg["font_name"],
        "bleed_marks": cfg["bleed_marks"],
        "booklet_impose": cfg["booklet_impose"],
        "toc": [{"index": i, "title": t, "page": pgn} for i, t, pgn in toc_entries],
    }


def generate_book_epub(payload: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Generate a standards-compliant EPUB 3 file using Python stdlib zipfile."""
    cfg = _normalize_payload(payload)
    cover_img = _decode_cover_image(cfg["cover_image"])
    book_id = f"urn:uuid:{uuid.uuid4()}"
    modified = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    style_css = f"""
body {{ font-family: {cfg['font_css']}; line-height: {cfg['line_height']:.2f}; color: {cfg['ink_color']}; margin: 1.2em; }}
h1 {{ color: {cfg['ink_color']}; text-align: center; margin-top: 2em; }}
h2 {{ margin-top: 1.4em; }}
p {{ text-align: {cfg['align']}; margin: {'0 0 0.25em 0' if cfg['indent_first'] else '0 0 0.8em 0'}; {'text-indent: 1.4em;' if cfg['indent_first'] else ''} }}
p.no-indent {{ text-indent: 0; }}
.dropcap {{ font-size: 2.2em; font-weight: bold; color: {cfg['accent_color']}; float: left; line-height: 0.9; padding-right: 0.12em; }}
blockquote {{ border-left: 3px solid {cfg['accent_color']}; padding-left: 1em; font-style: italic; margin: 1em 1.2em; }}
.scene-break {{ text-align: center; letter-spacing: 0.4em; margin: 1.4em 0; color: {cfg['accent_color']}; }}
.kicker {{ text-transform: uppercase; letter-spacing: 0.18em; font-size: 0.78em; color: {cfg['accent_color']}; text-align: center; }}
.subtitle {{ font-style: italic; text-align: center; color: #57534E; }}
"""
    manifest_items = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
                      '<item id="css" href="style.css" media-type="text/css"/>']
    spine_items = []
    nav_links = []
    files: dict[str, bytes] = {"OEBPS/style.css": style_css.encode("utf-8")}

    if cover_img:
        raw_b, ext = cover_img
        mime = "image/jpeg" if ext == "jpeg" else f"image/{ext}"
        files[f"OEBPS/cover.{ext}"] = raw_b
        manifest_items.append(f'<item id="cover-img" href="cover.{ext}" media-type="{mime}" properties="cover-image"/>')

    if cfg["include_cover"]:
        cov_img_tag = f'<p class="no-indent" style="text-align:center;"><img src="cover.{"jpeg" if cover_img[1]=="jpeg" else cover_img[1]}" alt="Cover" style="max-width:100%;height:auto;"/></p>' if cover_img else ""
        cov_xhtml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head>'
            f'<title>{_html.escape(cfg["title"])}</title><link rel="stylesheet" href="style.css"/></head>'
            f'<body>{cov_img_tag}<p class="kicker">{_html.escape(cfg["edition"])}</p>'
            f'<h1>{_html.escape(cfg["title"])}</h1>'
            + (f'<p class="subtitle">{_html.escape(cfg["subtitle"])}</p>' if cfg["subtitle"] else "")
            + (f'<p class="no-indent" style="text-align:center;margin-top:2em;"><strong>{_html.escape(cfg["author"])}</strong></p>' if cfg["author"] else "")
            + '</body></html>'
        )
        files["OEBPS/titlepage.xhtml"] = cov_xhtml.encode("utf-8")
        manifest_items.append('<item id="titlepage" href="titlepage.xhtml" media-type="application/xhtml+xml"/>')
        spine_items.append('<itemref idref="titlepage"/>')

    for idx, ch in enumerate(cfg["chapters"], 1):
        fname = f"chapter_{idx:03d}.xhtml"
        body_html = _markdown_to_book_html(ch["body"], drop_cap=cfg["drop_cap"], indent_first=cfg["indent_first"], accent=cfg["accent_color"])
        xhtml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head>'
            f'<title>{_html.escape(ch["title"])}</title><link rel="stylesheet" href="style.css"/></head>'
            f'<body><p class="kicker">Chapter {idx}</p><h1>{_html.escape(ch["title"])}</h1>'
            + (f'<p class="subtitle">{_html.escape(ch["subtitle"])}</p>' if ch["subtitle"] else "")
            + body_html
            + '</body></html>'
        )
        files[f"OEBPS/{fname}"] = xhtml.encode("utf-8")
        manifest_items.append(f'<item id="ch{idx}" href="{fname}" media-type="application/xhtml+xml"/>')
        spine_items.append(f'<itemref idref="ch{idx}"/>')
        nav_links.append(f'<li><a href="{fname}">{_html.escape(ch["title"])}</a></li>')

    nav_xhtml = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'
        f'<head><title>Contents</title><link rel="stylesheet" href="style.css"/></head>'
        f'<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>{"".join(nav_links)}</ol></nav></body></html>'
    )
    files["OEBPS/nav.xhtml"] = nav_xhtml.encode("utf-8")

    content_opf = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">'
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<dc:identifier id="uid">{book_id}</dc:identifier>'
        f'<dc:title>{_html.escape(cfg["title"])}</dc:title>'
        f'<dc:creator>{_html.escape(cfg["author"] or "Author")}</dc:creator>'
        f'<dc:publisher>{_html.escape(cfg["publisher"] or "Bahubali Book Maker")}</dc:publisher>'
        '<dc:language>en</dc:language>'
        f'<meta property="dcterms:modified">{modified}</meta>'
        '</metadata>'
        f'<manifest>{"".join(manifest_items)}</manifest>'
        f'<spine>{"".join(spine_items)}</spine>'
        '</package>'
    )
    files["OEBPS/content.opf"] = content_opf.encode("utf-8")

    container_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
        '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>'
        '</container>'
    )
    files["META-INF/container.xml"] = container_xml.encode("utf-8")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(str(out_path), "w") as zf:
        zf.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        for path, data in files.items():
            zf.writestr(path, data, compress_type=zipfile.ZIP_DEFLATED)

    return {"chapters": len(cfg["chapters"]), "title": cfg["title"], "format": "epub3"}


def extract_pdf_to_chapters(pdf_path: Path, max_pages: int = 100) -> dict[str, Any]:
    """Import an existing PDF's text into draft book chapters for re-typesetting."""
    doc = pymupdf.open(str(pdf_path))
    try:
        meta = doc.metadata or {}
        toc = doc.get_toc() or []
        total = min(len(doc), max_pages)
        chapters = []
        if toc:
            top = [(t, max(1, p)) for lvl, t, p in toc if lvl == 1 and 1 <= p <= total]
            for i, (t, start_p) in enumerate(top[:40]):
                end_p = top[i + 1][1] - 1 if i + 1 < len(top) else total
                body = "\n\n".join(doc[p - 1].get_text("text").strip() for p in range(start_p, min(end_p, total) + 1))
                if body.strip():
                    chapters.append({"title": t.strip()[:120], "subtitle": "", "body": body.strip()})
        if not chapters:
            # Group every page as a draft chapter (or chunked every 3 pages if large)
            step = 1 if total <= 8 else 3
            for s in range(0, total, step):
                e = min(total, s + step)
                body = "\n\n".join(doc[p].get_text("text").strip() for p in range(s, e))
                if body.strip():
                    lbl = f"Section {s + 1}" if step == 1 else f"Pages {s + 1}–{e}"
                    chapters.append({"title": lbl, "subtitle": "", "body": body.strip()})
        return {
            "title": (meta.get("title") or pdf_path.stem).strip()[:120],
            "author": (meta.get("author") or "").strip()[:100],
            "chapters": chapters or [{"title": "Chapter 1", "subtitle": "", "body": ""}],
            "page_count": len(doc),
        }
    finally:
        doc.close()
