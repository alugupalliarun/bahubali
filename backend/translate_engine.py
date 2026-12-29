"""Real PDF translation engine powered by MyMemoryTranslator (with Google fallback) + in-place box layout preservation."""

from __future__ import annotations

import html as _html
import re
from pathlib import Path
from typing import Any

import pymupdf
from deep_translator import GoogleTranslator, MyMemoryTranslator

SUPPORTED_LANGUAGES: dict[str, tuple[str, str, str]] = {
    "en": ("English", "en-GB", "en"),
    "es": ("Spanish", "es-ES", "es"),
    "fr": ("French", "fr-FR", "fr"),
    "de": ("German", "de-DE", "de"),
    "it": ("Italian", "it-IT", "it"),
    "pt": ("Portuguese", "pt-PT", "pt"),
    "nl": ("Dutch", "nl-NL", "nl"),
    "pl": ("Polish", "pl-PL", "pl"),
    "tr": ("Turkish", "tr-TR", "tr"),
    "ru": ("Russian", "ru-RU", "ru"),
    "hi": ("Hindi", "hi-IN", "hi"),
    "ta": ("Tamil", "ta-IN", "ta"),
    "ar": ("Arabic", "ar-SA", "ar"),
    "zh": ("Chinese (Simplified)", "zh-CN", "zh-CN"),
    "ja": ("Japanese", "ja-JP", "ja"),
    "ko": ("Korean", "ko-KR", "ko"),
}


def _chunk_text(text: str, limit: int = 420) -> list[str]:
    text = text.strip()
    if len(text) <= limit:
        return [text]
    chunks: list[str] = []
    cur = ""
    for part in re.split(r"(?<=[.!?])\s+", text):
        if len(cur) + len(part) + 1 <= limit:
            cur = f"{cur} {part}".strip()
        else:
            if cur:
                chunks.append(cur)
            if len(part) > limit:
                for i in range(0, len(part), limit):
                    chunks.append(part[i : i + limit])
                cur = ""
            else:
                cur = part
    if cur:
        chunks.append(cur)
    return chunks


def _should_skip_translation(text: str) -> bool:
    t = text.strip()
    if len(t) < 2:
        return True
    if not re.search(r"[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u0B80-\u0BFF\u4E00-\u9FFF]", t):
        return True
    # Keep standalone URLs/emails untouched
    if re.fullmatch(r"https?://\S+", t) or re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", t):
        return True
    return False


def _translate_segment(text: str, src_code: str, tgt_code: str, cache: dict[str, str]) -> str:
    clean = text.strip()
    if _should_skip_translation(clean):
        return clean
    if clean in cache:
        return cache[clean]
    _, mm_tgt, g_tgt = SUPPORTED_LANGUAGES[tgt_code]
    mm_src = SUPPORTED_LANGUAGES.get(src_code, ("Auto", "en-GB", "auto"))[1]
    g_src = "auto" if src_code == "auto" else SUPPORTED_LANGUAGES.get(src_code, ("Auto", "en-GB", "auto"))[2]

    out_parts: list[str] = []
    for chunk in _chunk_text(clean):
        translated = None
        try:
            mm = MyMemoryTranslator(source=mm_src if src_code != "auto" else "en-GB", target=mm_tgt)
            translated = mm.translate(chunk)
        except Exception:
            try:
                translated = GoogleTranslator(source=g_src, target=g_tgt).translate(chunk)
            except Exception:
                translated = chunk
        out_parts.append(str(translated or chunk))
    result = " ".join(out_parts)
    cache[clean] = result
    return result


def _int_color_to_hex(col: int) -> str:
    r = (col >> 16) & 0xFF
    g = (col >> 8) & 0xFF
    b = col & 0xFF
    return f"#{r:02X}{g:02X}{b:02X}"


def _pick_unicode_font(tgt_code: str) -> Path | None:
    if tgt_code not in {"hi", "te", "ta", "kn", "ml", "bn", "gu", "pa", "th", "ar", "he", "ru", "el", "zh", "ja", "ko"}:
        return None
    win_fonts = Path("C:/Windows/Fonts")
    candidates = {
        "hi": ["Nirmala.ttc", "Nirmala.ttf"],
        "te": ["Nirmala.ttc", "Nirmala.ttf"],
        "ta": ["Nirmala.ttc", "Nirmala.ttf"],
        "kn": ["Nirmala.ttc", "Nirmala.ttf"],
        "ml": ["Nirmala.ttc", "Nirmala.ttf"],
        "bn": ["Nirmala.ttc", "Nirmala.ttf"],
        "gu": ["Nirmala.ttc", "Nirmala.ttf"],
        "pa": ["Nirmala.ttc", "Nirmala.ttf"],
        "th": ["LeelawUI.ttf"],
        "ar": ["segoeui.ttf", "arial.ttf"],
        "he": ["segoeui.ttf", "arial.ttf"],
        "ru": ["arial.ttf", "segoeui.ttf"],
        "el": ["arial.ttf", "segoeui.ttf"],
        "zh": ["msyh.ttc", "simsun.ttc"],
        "ja": ["YuGothR.ttc", "msgothic.ttc"],
        "ko": ["malgun.ttf"],
    }
    for fname in candidates.get(tgt_code, []):
        fp = win_fonts / fname
        if fp.exists():
            return fp
    return None


def translate_pdf(
    src_path: Path,
    out_path: Path,
    target_lang: str = "es",
    source_lang: str = "en",
    max_pages: int = 12,
) -> dict[str, Any]:
    """Translate text in-place inside each block/cell's original bounding box while preserving graphics, tables, colors & sizes."""
    tgt = target_lang.lower()
    if tgt not in SUPPORTED_LANGUAGES:
        raise ValueError(f"Unsupported target language '{target_lang}'.")
    src_l = source_lang.lower()
    if src_l != "auto" and src_l not in SUPPORTED_LANGUAGES:
        src_l = "en"

    from backend.pdf_engine import open_pdf_safe

    doc = open_pdf_safe(src_path)
    translated_pages_text: list[str] = []
    pages_done = min(len(doc), max_pages)
    unicode_font_path = _pick_unicode_font(tgt)
    cache: dict[str, str] = {}

    try:
        for i in range(pages_done):
            page = doc[i]
            rect = page.rect
            blocks = [b for b in page.get_text("dict").get("blocks", []) if b.get("type") == 0]

            # Detect table cell rects so translated text stays strictly inside cell borders!
            table_rects: list[pymupdf.Rect] = []
            try:
                finder = page.find_tables()
                for tbl in finder.tables:
                    for cell in getattr(tbl, "cells", []) or []:
                        if cell:
                            table_rects.append(pymupdf.Rect(cell))
            except Exception:
                pass

            # Detect form widget rects so we don't duplicate fillable form values on top of widgets
            widget_rects: list[pymupdf.Rect] = []
            try:
                for wg in page.widgets() or []:
                    if wg.rect:
                        widget_rects.append(pymupdf.Rect(wg.rect))
            except Exception:
                pass

            # Collect logical text items (use line granularity inside tables, block granularity outside)
            items: list[dict[str, Any]] = []
            for b in blocks:
                lines = b.get("lines", [])
                if not lines:
                    continue
                b_rect = pymupdf.Rect(b["bbox"])
                center = pymupdf.Point((b_rect.x0 + b_rect.x1) / 2, (b_rect.y0 + b_rect.y1) / 2)
                if any(wr.contains(center) for wr in widget_rects):
                    continue
                in_table = any(tr.contains(center) for tr in table_rects)

                # Multi-line prose blocks outside tables stay unified for better translation flow
                groups = [[ln] for ln in lines] if (in_table or len(lines) == 1) else [lines]
                # If a single "block" contains visually separated lines (gap > 1.8x font size), split them!
                if not in_table and len(lines) > 1:
                    split_groups: list[list[dict[str, Any]]] = [[lines[0]]]
                    for prev, curr in zip(lines, lines[1:]):
                        prev_fs = max((float(s.get("size", 11)) for s in prev.get("spans", [])), default=11.0)
                        gap = curr["bbox"][1] - prev["bbox"][3]
                        x_jump = abs(curr["bbox"][0] - prev["bbox"][0])
                        if gap > prev_fs * 0.65 or x_jump > 18:
                            split_groups.append([curr])
                        else:
                            split_groups[-1].append(curr)
                    groups = split_groups

                for grp in groups:
                    spans = [s for ln in grp for s in ln.get("spans", []) if str(s.get("text", ""))]
                    if not spans:
                        continue
                    text = " ".join("".join(str(s["text"]) for s in ln.get("spans", [])).strip() for ln in grp).strip()
                    if not text:
                        continue
                    gx0 = min(ln["bbox"][0] for ln in grp)
                    gy0 = min(ln["bbox"][1] for ln in grp)
                    gx1 = max(ln["bbox"][2] for ln in grp)
                    gy1 = max(ln["bbox"][3] for ln in grp)
                    # Skip lines that fall inside an interactive form widget box
                    if any(wr.contains(pymupdf.Point((gx0 + gx1) / 2, (gy0 + gy1) / 2)) for wr in widget_rects):
                        continue
                    box = pymupdf.Rect(gx0, gy0, gx1, gy1)
                    # Snap to enclosing table cell width so text wraps neatly instead of crossing cell borders
                    enc_cell = next((tr for tr in table_rects if tr.contains(pymupdf.Point((gx0 + gx1) / 2, (gy0 + gy1) / 2))), None)
                    if enc_cell is not None:
                        box = pymupdf.Rect(enc_cell.x0 + 4, gy0 - 1, enc_cell.x1 - 4, enc_cell.y1 - 2)
                    else:
                        # Give a tiny bit of room to the right up to page margin when translation runs longer
                        box = pymupdf.Rect(gx0, gy0 - 1, min(rect.width - 24, max(gx1 + 12, gx0 + (gx1 - gx0) * 1.15)), min(rect.height - 16, gy1 + max(4, (gy1 - gy0) * 0.28)))

                    first_s = spans[0]
                    fs = float(first_s.get("size", 11.0))
                    flags = int(first_s.get("flags", 0))
                    fname_low = str(first_s.get("font", "")).lower()
                    is_bold = bool(flags & 16) or "bold" in fname_low
                    is_italic = bool(flags & 2) or "italic" in fname_low or "oblique" in fname_low
                    color_hex = _int_color_to_hex(int(first_s.get("color", 0)))
                    items.append({
                        "text": text,
                        "box": box,
                        "fs": fs,
                        "is_bold": is_bold,
                        "is_italic": is_italic,
                        "color": color_hex,
                        "in_table": enc_cell is not None,
                    })

            if not items:
                translated_pages_text.append("")
                continue

            # Translate every text item
            plain_lines: list[str] = []
            for it in items:
                tr = _translate_segment(it["text"], src_l, tgt, cache)
                it["translated"] = tr
                plain_lines.append(tr)
            translated_pages_text.append("\n".join(plain_lines))

            # Strip ONLY old text layer; keep images, banners, table borders & shapes intact!
            page.add_redact_annot(rect, fill=False)
            page.apply_redactions(
                images=pymupdf.PDF_REDACT_IMAGE_NONE,
                graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                text=pymupdf.PDF_REDACT_TEXT_REMOVE,
            )

            font_alias = f"u_{tgt}"
            if unicode_font_path is not None:
                try:
                    page.insert_font(fontname=font_alias, fontfile=str(unicode_font_path))
                except Exception:
                    pass

            for it in items:
                tr_text = it["translated"]
                box: pymupdf.Rect = it["box"]
                fs = max(5.5, it["fs"])
                if unicode_font_path is not None:
                    r_hex = int(it["color"][1:3], 16) / 255.0
                    g_hex = int(it["color"][3:5], 16) / 255.0
                    b_hex = int(it["color"][5:7], 16) / 255.0
                    try:
                        page.insert_textbox(box, tr_text, fontsize=fs * 0.9, fontname=font_alias, color=(r_hex, g_hex, b_hex))
                        continue
                    except Exception:
                        pass
                fw = "bold" if it["is_bold"] else "normal"
                fst = "italic" if it["is_italic"] else "normal"
                css = f"body{{margin:0;padding:0;font-family:Helvetica,Arial,sans-serif;font-size:{fs:.1f}pt;font-weight:{fw};font-style:{fst};color:{it['color']};line-height:1.18;}}"
                page.insert_htmlbox(box, f"<div>{_html.escape(tr_text)}</div>", css=css, scale_low=0.52)

        doc.save(str(out_path), garbage=4, deflate=True, clean=True)
        return {
            "pages_translated": pages_done,
            "pages_skipped_limit": max(0, len(doc) - pages_done),
            "target_language": SUPPORTED_LANGUAGES[tgt][0],
            "extracted_text": "\n\n--- Page Break ---\n\n".join(translated_pages_text),
            "provider": "MyMemory Translation API (text sent externally during translation)",
            "layout_mode": "in_place_boxes",
        }
    finally:
        doc.close()
