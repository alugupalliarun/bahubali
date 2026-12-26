"""Font registry for Bahubali: combines locally bundled Google Fonts + installed Windows system fonts
so BOTH the live Word-style browser editor AND PyMuPDF PDF export render exact matching fonts."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from backend.config import FRONTEND_DIR

BUNDLED_FONTS_DIR = FRONTEND_DIR / "fonts"
WIN_FONTS_DIR = Path("C:/Windows/Fonts")

# key -> (display_name, category, regular_candidates, bold_candidates, italic_candidates, bold_italic_candidates)
_FONT_DEFS: list[tuple[str, str, str, list[str], list[str], list[str], list[str]]] = [
    # Bundled open-source fonts
    ("inter", "Inter", "Sans", ["Inter-Regular.ttf"], ["Inter-Bold.ttf", "Inter-Regular.ttf"], [], []),
    ("roboto", "Roboto", "Sans", ["Roboto-Regular.ttf"], ["Roboto-Bold.ttf", "Roboto-Regular.ttf"], [], []),
    ("opensans", "Open Sans", "Sans", ["OpenSans-Regular.ttf"], [], [], []),
    ("lato", "Lato", "Sans", ["Lato-Regular.ttf"], ["Lato-Bold.ttf"], [], []),
    ("poppins", "Poppins", "Sans", ["Poppins-Regular.ttf"], ["Poppins-Bold.ttf"], [], []),
    ("montserrat", "Montserrat", "Sans", ["Montserrat-Regular.ttf"], [], [], []),
    ("notosans", "Noto Sans", "Sans", ["NotoSans-Regular.ttf"], [], [], []),
    ("merriweather", "Merriweather", "Serif", ["Merriweather-Regular.ttf"], [], [], []),
    ("lora", "Lora", "Serif", ["Lora-Regular.ttf"], [], [], []),
    ("playfair", "Playfair Display", "Serif", ["PlayfairDisplay-Regular.ttf"], [], [], []),
    ("jetbrains", "JetBrains Mono", "Mono", ["JetBrainsMono-Regular.ttf"], [], [], []),
    ("sourcecode", "Source Code Pro", "Mono", ["SourceCodePro-Regular.ttf"], [], [], []),

    # Installed Windows classic Office/PDF fonts
    ("arial", "Arial", "Sans", ["arial.ttf"], ["arialbd.ttf"], ["ariali.ttf"], ["arialbi.ttf"]),
    ("calibri", "Calibri", "Sans", ["calibri.ttf"], ["calibrib.ttf"], ["calibrii.ttf"], ["calibriz.ttf"]),
    ("segoe", "Segoe UI", "Sans", ["segoeui.ttf"], ["segoeuib.ttf"], ["segoeuii.ttf"], ["segoeuiz.ttf"]),
    ("verdana", "Verdana", "Sans", ["verdana.ttf"], ["verdanab.ttf"], ["verdanai.ttf"], ["verdanaz.ttf"]),
    ("tahoma", "Tahoma", "Sans", ["tahoma.ttf"], ["tahomabd.ttf"], [], []),
    ("trebuchet", "Trebuchet MS", "Sans", ["trebuc.ttf"], ["trebucbd.ttf"], ["trebucit.ttf"], ["trebucbi.ttf"]),
    ("candara", "Candara", "Sans", ["Candara.ttf"], ["Candarab.ttf"], ["Candarai.ttf"], ["Candaraz.ttf"]),
    ("century", "Century Gothic", "Sans", ["GOTHIC.TTF"], ["GOTHICB.TTF"], ["GOTHICI.TTF"], ["GOTHICBI.TTF"]),
    ("franklin", "Franklin Gothic", "Sans", ["framd.ttf"], ["FRADM.TTF"], ["framdit.ttf"], ["FRADMIT.TTF"]),
    ("gill", "Gill Sans", "Sans", ["GIL_____.TTF"], ["GILB____.TTF"], ["GILI____.TTF"], ["GILBI___.TTF"]),
    ("garamond", "Garamond", "Serif", ["GARA.TTF"], ["GARABD.TTF"], ["GARAIT.TTF"], []),
    ("georgia", "Georgia", "Serif", ["georgia.ttf"], ["georgiab.ttf"], ["georgiai.ttf"], ["georgiaz.ttf"]),
    ("times", "Times New Roman", "Serif", ["times.ttf"], ["timesbd.ttf"], ["timesi.ttf"], ["timesbi.ttf"]),
    ("cambria", "Cambria", "Serif", ["cambria.ttc", "cambriab.ttf"], ["cambriab.ttf"], ["cambriai.ttf"], ["cambriaz.ttf"]),
    ("palatino", "Palatino Linotype", "Serif", ["pala.ttf"], ["palab.ttf"], ["palai.ttf"], ["palabi.ttf"]),
    ("bookman", "Bookman Old Style", "Serif", ["BOOKOS.TTF"], ["BOOKOSB.TTF"], ["BOOKOSI.TTF"], ["BOOKOSBI.TTF"]),
    ("baskerville", "Baskerville", "Serif", ["BASKVILL.TTF"], [], [], []),
    ("constantia", "Constantia", "Serif", ["constan.ttf"], ["constanb.ttf"], ["constani.ttf"], ["constanz.ttf"]),
    ("rockwell", "Rockwell", "Serif", ["ROCK.TTF"], ["ROCKB.TTF"], ["ROCKI.TTF"], ["ROCKBI.TTF"]),
    ("courier", "Courier New", "Mono", ["cour.ttf"], ["courbd.ttf"], ["couri.ttf"], ["courbi.ttf"]),
    ("consolas", "Consolas", "Mono", ["consola.ttf"], ["consolab.ttf"], ["consolai.ttf"], ["consolaz.ttf"]),
    ("lucida", "Lucida Console", "Mono", ["lucon.ttf"], [], [], []),
    ("impact", "Impact", "Display", ["impact.ttf"], [], [], []),
    ("comicsans", "Comic Sans MS", "Script", ["comic.ttf"], ["comicbd.ttf"], ["comici.ttf"], ["comicz.ttf"]),
    ("gabriola", "Gabriola", "Script", ["Gabriola.ttf"], [], [], []),
    ("segoeprint", "Segoe Print", "Script", ["segoepr.ttf"], ["segoeprb.ttf"], [], []),

    # Multilingual / Global Script Fonts (Indian, East Asian, Thai, RTL, Cyrillic, Greek)
    ("nirmala", "Nirmala UI (Telugu/Hindi/Tamil/Kannada/Malayalam/Bengali/Gujarati/Punjabi)", "Multilingual", ["Nirmala.ttc", "Nirmala.ttf"], ["NirmalaB.ttf", "Nirmala.ttc"], [], []),
    ("leelawadee", "Leelawadee UI (Thai)", "Multilingual", ["LeelawUI.ttf"], ["LeelaUIb.ttf", "LeelawUI.ttf"], [], []),
    ("yahei", "Microsoft YaHei (Chinese)", "Multilingual", ["msyh.ttc", "simsun.ttc"], ["msyhbd.ttc", "msyh.ttc"], [], []),
    ("yugothic", "Yu Gothic (Japanese)", "Multilingual", ["YuGothR.ttc", "msgothic.ttc"], ["YuGothB.ttc", "YuGothR.ttc"], [], []),
    ("malgun", "Malgun Gothic (Korean)", "Multilingual", ["malgun.ttf"], ["malgunbd.ttf", "malgun.ttf"], [], []),
    ("sylfaen", "Sylfaen (Cyrillic/Greek/Armenian/Georgian)", "Multilingual", ["sylfaen.ttf"], [], [], []),
    ("ebrima", "Ebrima (Ethiopic/N'Ko/Vai/Osmanya)", "Multilingual", ["ebrima.ttf"], ["ebrimabd.ttf", "ebrima.ttf"], [], []),
    ("gadugi", "Gadugi (Cherokee/Canadian)", "Multilingual", ["gadugi.ttf"], ["gadugib.ttf", "gadugi.ttf"], [], []),
]


def detect_script_and_font(text: str) -> dict[str, Any]:
    """Auto-recognize script/language family from text and recommend the best installed local font."""
    s = text or ""
    checks = [
        ("Telugu", "Telugu", "\u0C00", "\u0C7F", "nirmala", "'Nirmala UI', 'Noto Sans Telugu', sans-serif", True),
        ("Devanagari", "Hindi / Marathi / Sanskrit / Nepali", "\u0900", "\u097F", "nirmala", "'Nirmala UI', 'Noto Sans Devanagari', sans-serif", True),
        ("Tamil", "Tamil", "\u0B80", "\u0BFF", "nirmala", "'Nirmala UI', 'Noto Sans Tamil', sans-serif", True),
        ("Kannada", "Kannada", "\u0C80", "\u0CFF", "nirmala", "'Nirmala UI', 'Noto Sans Kannada', sans-serif", True),
        ("Malayalam", "Malayalam", "\u0D00", "\u0D7F", "nirmala", "'Nirmala UI', 'Noto Sans Malayalam', sans-serif", True),
        ("Bengali", "Bengali / Assamese", "\u0980", "\u09FF", "nirmala", "'Nirmala UI', 'Noto Sans Bengali', sans-serif", True),
        ("Gujarati", "Gujarati", "\u0A80", "\u0AFF", "nirmala", "'Nirmala UI', 'Noto Sans Gujarati', sans-serif", True),
        ("Gurmukhi", "Punjabi", "\u0A00", "\u0A7F", "nirmala", "'Nirmala UI', 'Noto Sans Gurmukhi', sans-serif", True),
        ("Odia", "Odia", "\u0B00", "\u0B7F", "nirmala", "'Nirmala UI', 'Noto Sans Oriya', sans-serif", True),
        ("Arabic", "Arabic / Urdu / Persian", "\u0600", "\u06FF", "segoe", "'Segoe UI', 'Arial', sans-serif", True),
        ("Hebrew", "Hebrew", "\u0590", "\u05FF", "segoe", "'Segoe UI', 'Arial', sans-serif", True),
        ("Thai", "Thai", "\u0E00", "\u0E7F", "leelawadee", "'Leelawadee UI', sans-serif", False),
        ("Hangul", "Korean", "\uAC00", "\uD7AF", "malgun", "'Malgun Gothic', sans-serif", False),
        ("Japanese", "Japanese (Hiragana/Katakana)", "\u3040", "\u30FF", "yugothic", "'Yu Gothic', 'MS Gothic', sans-serif", False),
        ("CJK", "Chinese / Japanese Kanji", "\u4E00", "\u9FFF", "yahei", "'Microsoft YaHei', 'Yu Gothic', sans-serif", False),
        ("Cyrillic", "Russian / Ukrainian / Cyrillic", "\u0400", "\u04FF", "arial", "'Arial', 'Segoe UI', sans-serif", False),
        ("Greek", "Greek", "\u0370", "\u03FF", "arial", "'Arial', 'Segoe UI', sans-serif", False),
    ]
    counts: dict[str, int] = {}
    for ch in s:
        for script_id, _langs, lo, hi, _fk, _css, _cs in checks:
            if lo <= ch <= hi:
                counts[script_id] = counts.get(script_id, 0) + 1
                break
    if counts:
        best_id = max(counts, key=counts.get)
        for script_id, langs, _lo, _hi, fk, css, cs in checks:
            if script_id == best_id:
                return {
                    "script": script_id,
                    "languages": langs,
                    "font_key": fk,
                    "css_family": css,
                    "needs_complex_shaping": cs,
                }
    # Check Latin extended accents (Spanish, French, German, Portuguese, Italian, Polish, Turkish, Vietnamese)
    has_accents = any(("\u00C0" <= ch <= "\u024F") or ("\u1E00" <= ch <= "\u1EFF") for ch in s)
    return {
        "script": "Latin Extended" if has_accents else "Latin",
        "languages": "Spanish / French / German / Portuguese / European" if has_accents else "English / Spanish / Latin languages",
        "font_key": "inter",
        "css_family": "Inter, Arial, Helvetica, sans-serif",
        "needs_complex_shaping": False,
    }


def match_local_font(pdf_font_name: str | None, text_sample: str = "") -> dict[str, Any]:
    """Match an embedded PDF font name (e.g. 'ABCDEF+Calibri-Bold') to the closest installed local font
    so both the browser editor and PyMuPDF PDF export preserve the original typeface instead of replacing with Arial."""
    import re

    # First prioritize non-Latin script fonts (Indic, CJK, Thai, RTL, Cyrillic, Greek)
    if text_sample:
        det = detect_script_and_font(text_sample)
        if det["script"] not in ("Latin", "Latin Extended"):
            return {
                "key": det["font_key"],
                "name": det["css_family"].split(",")[0].strip().strip("'"),
                "css_family": det["css_family"],
                "pdf_font": str(pdf_font_name or ""),
                "matched": True,
                "script": det["script"],
            }

    raw = str(pdf_font_name or "").strip()
    # Strip 6-char subset prefix e.g. 'ABCDEF+Calibri-Bold' -> 'Calibri-Bold'
    cleaned = re.sub(r"^[A-Z]{6}\+", "", raw)
    # Strip style suffixes for family matching
    base = re.sub(r"[-_,](Bold|Italic|Oblique|Regular|Medium|Light|SemiBold|Black|Thin|ExtraBold|Roman|MT|PSMT|PS|BoldMT|ItalicMT|BoldItalicMT)+$", "", cleaned, flags=re.IGNORECASE)
    low = re.sub(r"[^a-z0-9]", "", base.lower())
    full_low = re.sub(r"[^a-z0-9]", "", cleaned.lower())

    # Well-known PDF/PostScript/LaTeX aliases -> local font keys
    alias_map = [
        ("timesnewroman", "times"), ("timesroman", "times"), ("times", "times"), ("nimbusrom", "times"),
        ("liberationsans", "arial"), ("helveticaneue", "arial"), ("helvetica", "arial"), ("arial", "arial"),
        ("calibri", "calibri"), ("cambria", "cambria"), ("candara", "candara"), ("consolas", "consolas"),
        ("constantia", "constantia"), ("couriernew", "courier"), ("courier", "courier"), ("nimbusmon", "courier"),
        ("georgia", "georgia"), ("garamond", "garamond"), ("ebgaramond", "garamond"),
        ("palatino", "palatino"), ("bookman", "bookman"), ("baskerville", "baskerville"),
        ("rockwell", "rockwell"), ("verdana", "verdana"), ("tahoma", "tahoma"),
        ("trebuchet", "trebuchet"), ("centurygothic", "century"), ("franklin", "franklin"),
        ("gillsans", "gill"), ("impact", "impact"), ("comicsans", "comicsans"),
        ("segoeprint", "segoeprint"), ("segoeui", "segoe"), ("segoe", "segoe"),
        ("inter", "inter"), ("roboto", "roboto"), ("opensans", "opensans"),
        ("lato", "lato"), ("poppins", "poppins"), ("montserrat", "montserrat"),
        ("notosans", "notosans"), ("merriweather", "merriweather"), ("lora", "lora"),
        ("playfair", "playfair"), ("jetbrains", "jetbrains"), ("sourcecode", "sourcecode"),
        ("dejavusansmono", "consolas"), ("dejavusans", "inter"), ("dejavuserif", "georgia"),
        ("liberationserif", "times"), ("liberationmono", "courier"),
        ("cmr", "times"), ("cmbx", "times"), ("cmti", "times"), ("cmtt", "courier"), ("cms", "arial"),
        ("nirmala", "nirmala"), ("mangal", "nirmala"), ("gautami", "nirmala"),
        ("lucidaconsole", "lucida"), ("lucida", "lucida"),
    ]

    matched_key = None
    for needle, fk in alias_map:
        if needle in low or needle in full_low:
            matched_key = fk
            break

    # Direct match against _FONT_DEFS labels/keys
    if not matched_key:
        for k, label, _cat, reg, _b, _i, _bi in _FONT_DEFS:
            lk = re.sub(r"[^a-z0-9]", "", label.lower())
            if lk and (lk in low or (len(low) >= 4 and low in lk)):
                if _resolve_font_file(reg):
                    matched_key = k
                    break

    if matched_key:
        for k, label, cat, reg, _b, _i, _bi in _FONT_DEFS:
            if k == matched_key and _resolve_font_file(reg):
                generic = "monospace" if cat == "Mono" else "serif" if cat == "Serif" else "sans-serif"
                return {
                    "key": k,
                    "name": label,
                    "css_family": f"'{label}', {generic}",
                    "pdf_font": cleaned or raw,
                    "matched": True,
                    "script": "Latin",
                }

    # Unmatched font: classify serif/mono/sans honestly without silently claiming Arial
    if any(x in full_low for x in ("mono", "code", "fixed", "typewriter", "consol")):
        return {"key": "courier", "name": "Courier New", "css_family": "'Courier New', monospace", "pdf_font": cleaned or raw, "matched": False, "script": "Latin"}
    if any(x in full_low for x in ("serif", "roman", "book", "antiqua", "minion", "caslon", "sabon", "charter")):
        return {"key": "times", "name": "Times New Roman", "css_family": "'Times New Roman', serif", "pdf_font": cleaned or raw, "matched": False, "script": "Latin"}
    return {"key": "inter", "name": "Inter", "css_family": "'Inter', sans-serif", "pdf_font": cleaned or raw, "matched": False, "script": "Latin"}


def _resolve_font_file(candidates: list[str]) -> Path | None:
    for name in candidates:
        p1 = BUNDLED_FONTS_DIR / name
        if p1.exists() and p1.stat().st_size > 1000:
            return p1
        p2 = WIN_FONTS_DIR / name
        if p2.exists() and p2.stat().st_size > 1000:
            return p2
    return None


def list_available_fonts() -> list[dict[str, Any]]:
    """Return every verified font installed locally (bundled + Windows system fonts)."""
    out: list[dict[str, Any]] = []
    for key, label, cat, reg, bold, ital, bi in _FONT_DEFS:
        reg_p = _resolve_font_file(reg)
        if not reg_p:
            continue
        bold_p = _resolve_font_file(bold) if bold else None
        ital_p = _resolve_font_file(ital) if ital else None
        bi_p = _resolve_font_file(bi) if bi else None
        has_bold = bool(bold_p and bold_p != reg_p)
        has_italic = bool(ital_p and ital_p != reg_p)
        has_bi = bool(bi_p and bi_p not in (reg_p, bold_p, ital_p))
        out.append(
            {
                "key": key,
                "name": label,
                "category": cat,
                "css": f"'{label}', {'monospace' if cat=='Mono' else 'serif' if cat=='Serif' else 'sans-serif'}",
                "url": f"/api/fonts/file/{key}",
                "url_bold": f"/api/fonts/file/{key}?variant=bold" if has_bold else None,
                "url_italic": f"/api/fonts/file/{key}?variant=italic" if has_italic else None,
                "url_bold_italic": f"/api/fonts/file/{key}?variant=bold_italic" if has_bi else None,
                "has_bold": has_bold,
                "has_italic": has_italic,
                "has_bold_italic": has_bi,
                "bundled": BUNDLED_FONTS_DIR in reg_p.parents,
            }
        )
    return out


def get_font_file_path(key: str, variant: str = "regular") -> Path | None:
    for k, _label, _cat, reg, bold, ital, bi in _FONT_DEFS:
        if k == key:
            if variant == "bold":
                return _resolve_font_file(bold) or _resolve_font_file(reg)
            if variant == "italic":
                return _resolve_font_file(ital) or _resolve_font_file(reg)
            if variant == "bold_italic":
                return _resolve_font_file(bi) or _resolve_font_file(bold) or _resolve_font_file(reg)
            return _resolve_font_file(reg)
    return None


def build_pymupdf_font_css_and_archive():
    """Return (css_font_faces, pymupdf.Archive) so insert_htmlbox embeds every used font crisply."""
    import pymupdf

    arch = pymupdf.Archive()
    dirs_added: set[str] = set()
    rules: list[str] = []

    for d in (BUNDLED_FONTS_DIR, WIN_FONTS_DIR):
        if d.exists() and str(d) not in dirs_added:
            arch.add(str(d))
            dirs_added.add(str(d))

    for key, label, _cat, reg, bold, ital, bi in _FONT_DEFS:
        rp = _resolve_font_file(reg)
        if not rp:
            continue
        # Register regular, bold, italic, bold-italic using basenames inside archive
        rules.append(f"@font-face {{ font-family: '{label}'; src: url('{rp.name}'); font-weight: 400; font-style: normal; }}")
        bp = _resolve_font_file(bold)
        if bp:
            rules.append(f"@font-face {{ font-family: '{label}'; src: url('{bp.name}'); font-weight: 700; font-style: normal; }}")
        ip = _resolve_font_file(ital)
        if ip:
            rules.append(f"@font-face {{ font-family: '{label}'; src: url('{ip.name}'); font-weight: 400; font-style: italic; }}")
        bip = _resolve_font_file(bi)
        if bip:
            rules.append(f"@font-face {{ font-family: '{label}'; src: url('{bip.name}'); font-weight: 700; font-style: italic; }}")

    return "\n".join(rules), arch
