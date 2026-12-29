"""True in-place PDF content-stream text editor for Bahubali.

Replaces ONLY the target text operator inside the page's content stream:
- Preserves untouched pages, text, images, links, forms, metadata, and vectors bit-for-bit.
- Reuses the exact embedded font, size, color, Tc/Tw/Tz spacing, baseline, Tm position & rotation.
- Never covers old text with a white box, never rebuilds pages from HTML/Word/images.
- Detects missing glyphs in embedded subset fonts and never substitutes silently.
- Detects line/cell overflow and offers explicit spacing/size adjustments.
- Detects scanned pages (no real text layer) and refuses to fake-edit them.
"""

from __future__ import annotations

import io
import math
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pymupdf

try:
    from fontTools.ttLib import TTFont
except Exception:
    TTFont = None


# ---------------- Matrix Helpers (PDF 6-tuple [a, b, c, d, e, f]) ---------------- #

def _mat_mul(m1: list[float], m2: list[float]) -> list[float]:
    a1, b1, c1, d1, e1, f1 = m1
    a2, b2, c2, d2, e2, f2 = m2
    return [
        a1 * a2 + b1 * c2,
        a1 * b2 + b1 * d2,
        c1 * a2 + d1 * c2,
        c1 * b2 + d1 * d2,
        e1 * a2 + f1 * c2 + e2,
        e1 * b2 + f1 * d2 + f2,
    ]


def _mat_apply(m: list[float], x: float, y: float) -> tuple[float, float]:
    return (x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5])


def _identity() -> list[float]:
    return [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]


def _cmyk_to_hex(c: float, m: float, y: float, k: float) -> str:
    r = int(round(255 * (1 - c) * (1 - k)))
    g = int(round(255 * (1 - m) * (1 - k)))
    b = int(round(255 * (1 - y) * (1 - k)))
    return f"#{max(0, min(255, r)):02X}{max(0, min(255, g)):02X}{max(0, min(255, b)):02X}"


def _rgb_to_hex(r: float, g: float, b: float) -> str:
    return f"#{max(0, min(255, int(round(r * 255)))):02X}{max(0, min(255, int(round(g * 255)))):02X}{max(0, min(255, int(round(b * 255)))):02X}"


def _contains_devanagari(text: str) -> bool:
    return any("\u0900" <= ch <= "\u097F" for ch in text)


def _needs_complex_shaping(text: str) -> bool:
    if not _contains_devanagari(text):
        return False
    return any(ch in ("\u093F", "\u094D", "\u0940", "\u0947", "\u0948", "\u094B", "\u094C") for ch in text)


# ---------------- PDF Content Stream Tokenizer (byte-exact) ---------------- #

@dataclass
class Token:
    kind: str
    raw: bytes
    start: int
    end: int
    value: Any = None


_WHITESPACE = frozenset(b"\x00\t\n\x0c\r ")
_DELIMS = frozenset(b"()<>[]{}/%")


def tokenize_stream(data: bytes) -> list[Token]:
    tokens: list[Token] = []
    n = len(data)
    i = 0
    while i < n:
        b = data[i]
        if b in _WHITESPACE:
            i += 1
            continue
        if b == 0x25:  # % comment
            j = i + 1
            while j < n and data[j] not in (0x0A, 0x0D):
                j += 1
            i = j
            continue
        if b == 0x28:  # ( literal string
            start = i
            i += 1
            depth = 1
            out = bytearray()
            while i < n and depth > 0:
                ch = data[i]
                if ch == 0x5C and i + 1 < n:
                    nxt = data[i + 1]
                    if nxt == ord("n"):
                        out.append(0x0A); i += 2
                    elif nxt == ord("r"):
                        out.append(0x0D); i += 2
                    elif nxt == ord("t"):
                        out.append(0x09); i += 2
                    elif nxt == ord("b"):
                        out.append(0x08); i += 2
                    elif nxt == ord("f"):
                        out.append(0x0C); i += 2
                    elif nxt in (0x0A, 0x0D):
                        i += 2
                        if nxt == 0x0D and i < n and data[i] == 0x0A:
                            i += 1
                    elif 0x30 <= nxt <= 0x37:
                        oct_digits = data[i + 1 : i + 4]
                        m = re.match(rb"[0-7]{1,3}", oct_digits)
                        if m:
                            out.append(int(m.group(0), 8) & 0xFF)
                            i += 1 + len(m.group(0))
                        else:
                            out.append(nxt); i += 2
                    else:
                        out.append(nxt); i += 2
                elif ch == 0x28:
                    depth += 1
                    out.append(ch)
                    i += 1
                elif ch == 0x29:
                    depth -= 1
                    if depth > 0:
                        out.append(ch)
                    i += 1
                else:
                    out.append(ch)
                    i += 1
            tokens.append(Token("str", data[start:i], start, i, bytes(out)))
            continue
        if b == 0x3C:
            if i + 1 < n and data[i + 1] == 0x3C:
                tokens.append(Token("<<", data[i : i + 2], i, i + 2, "<<"))
                i += 2
                continue
            start = i
            j = data.find(b">", i + 1)
            if j == -1:
                j = n - 1
            hex_clean = re.sub(rb"\s+", b"", data[i + 1 : j])
            if len(hex_clean) % 2 == 1:
                hex_clean += b"0"
            try:
                raw_bytes = bytes.fromhex(hex_clean.decode("ascii", "ignore"))
            except Exception:
                raw_bytes = b""
            i = j + 1
            tokens.append(Token("hex", data[start:i], start, i, raw_bytes))
            continue
        if b == 0x3E:
            if i + 1 < n and data[i + 1] == 0x3E:
                tokens.append(Token(">>", data[i : i + 2], i, i + 2, ">>"))
                i += 2
                continue
            i += 1
            continue
        if b == 0x5B:
            tokens.append(Token("[", b"[", i, i + 1, "["))
            i += 1
            continue
        if b == 0x5D:
            tokens.append(Token("]", b"]", i, i + 1, "]"))
            i += 1
            continue
        if b == 0x2F:
            start = i
            i += 1
            while i < n and data[i] not in _WHITESPACE and data[i] not in _DELIMS:
                i += 1
            raw_name = data[start + 1 : i].decode("latin-1")
            name = re.sub(r"#([0-9A-Fa-f]{2})", lambda m: chr(int(m.group(1), 16)), raw_name)
            tokens.append(Token("name", data[start:i], start, i, name))
            continue
        start = i
        while i < n and data[i] not in _WHITESPACE and data[i] not in _DELIMS:
            i += 1
        raw = data[start:i]
        try:
            val: Any = float(raw) if b"." in raw else int(raw)
            tokens.append(Token("num", raw, start, i, val))
        except ValueError:
            tokens.append(Token("kw", raw, start, i, raw.decode("latin-1")))
    return tokens


def _encode_pdf_literal(raw: bytes) -> bytes:
    out = bytearray(b"(")
    for ch in raw:
        if ch in (0x28, 0x29, 0x5C):
            out.append(0x5C)
            out.append(ch)
        elif ch == 0x0A:
            out.extend(b"\\n")
        elif ch == 0x0D:
            out.extend(b"\\r")
        elif ch == 0x09:
            out.extend(b"\\t")
        else:
            out.append(ch)
    out.append(0x29)
    return bytes(out)


def _encode_pdf_hex(raw: bytes) -> bytes:
    return b"<" + raw.hex().upper().encode("ascii") + b">"


# ---------------- Font Metadata & ToUnicode CMap ---------------- #

def _parse_tounicode_cmap(cmap_bytes: bytes) -> tuple[dict[int, str], dict[str, int], int]:
    text = cmap_bytes.decode("latin-1", "ignore")
    c2u: dict[int, str] = {}
    u2c: dict[str, int] = {}
    code_len = 1

    def _hex_to_str(hx: str) -> str:
        hx = re.sub(r"\s+", "", hx)
        if len(hx) % 2 == 1:
            hx = "0" + hx
        try:
            raw = bytes.fromhex(hx)
        except ValueError:
            return ""
        if len(raw) >= 2 and len(raw) % 2 == 0:
            try:
                return raw.decode("utf-16-be")
            except Exception:
                pass
        return raw.decode("latin-1", "replace")

    for block in re.findall(r"beginbfchar\s*(.*?)\s*endbfchar", text, re.S):
        for src_h, dst_h in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block):
            code_len = max(code_len, max(1, len(src_h) // 2))
            code = int(src_h, 16)
            u = _hex_to_str(dst_h)
            c2u[code] = u
            # For 1-byte simple fonts, never let high-byte aliases (e.g. 0xAD soft hyphen) claim ASCII chars
            if u and (u not in u2c or (code == ord(u[0]) and len(u) == 1)):
                u2c[u] = code

    for block in re.findall(r"beginbfrange\s*(.*?)\s*endbfrange", text, re.S):
        for s_h, e_h, arr in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[(.*?)\]", block, re.S):
            code_len = max(code_len, max(1, len(s_h) // 2))
            s_i = int(s_h, 16)
            vals = re.findall(r"<([0-9A-Fa-f]+)>", arr)
            for off, d_h in enumerate(vals):
                u = _hex_to_str(d_h)
                c2u[s_i + off] = u
                if u and u not in u2c:
                    u2c[u] = s_i + off
        for s_h, e_h, d_h in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block):
            code_len = max(code_len, max(1, len(s_h) // 2))
            s_i, e_i = int(s_h, 16), int(e_h, 16)
            d_h_clean = re.sub(r"\s+", "", d_h)
            if len(d_h_clean) % 2 == 1:
                d_h_clean = "0" + d_h_clean
            try:
                d_bytes = bytes.fromhex(d_h_clean)
            except ValueError:
                continue
            d_start = int(d_h_clean, 16)
            if len(d_bytes) == 2:
                for off in range(e_i - s_i + 1):
                    cp = d_start + off
                    if 0 <= cp <= 0x10FFFF:
                        try:
                            u = chr(cp)
                        except ValueError:
                            continue
                        c2u[s_i + off] = u
                        if u not in u2c:
                            u2c[u] = s_i + off
            else:
                for off in range(e_i - s_i + 1):
                    try:
                        u = (d_start + off).to_bytes(len(d_bytes), "big").decode("utf-16-be", "ignore")
                    except Exception:
                        continue
                    c2u[s_i + off] = u
                    if u and u not in u2c:
                        u2c[u] = s_i + off

    return c2u, u2c, code_len


def _parse_w_array(w_text: str) -> dict[int, float]:
    widths: dict[int, float] = {}
    toks = tokenize_stream(w_text.encode("latin-1", "ignore"))
    i = 0
    while i < len(toks):
        if toks[i].kind != "num":
            i += 1
            continue
        start = int(toks[i].value)
        i += 1
        if i >= len(toks):
            break
        if toks[i].kind == "[":
            i += 1
            cid = start
            while i < len(toks) and toks[i].kind != "]":
                if toks[i].kind == "num":
                    widths[cid] = float(toks[i].value)
                    cid += 1
                i += 1
            i += 1
        elif toks[i].kind == "num" and i + 1 < len(toks) and toks[i + 1].kind == "num":
            end = int(toks[i].value)
            w = float(toks[i + 1].value)
            for cid in range(start, end + 1):
                widths[cid] = w
            i += 2
    return widths


@dataclass
class FontInfo:
    res_name: str
    xref: int
    basefont: str
    subtype: str
    is_subset: bool
    is_type0: bool
    code_len: int
    is_bold: bool
    is_italic: bool
    encoding_name: str
    font_weight: int = 400
    cid_to_uni: dict[int, str] = field(default_factory=dict)
    uni_to_cid: dict[str, int] = field(default_factory=dict)
    widths: dict[int, float] = field(default_factory=dict)
    default_width: float = 550.0
    has_tounicode: bool = False
    is_embedded: bool = False
    has_gsub: bool = False
    pymupdf_font: Any = None
    ttf_cmap: dict[int, str] = field(default_factory=dict)
    ttf_glyph_widths: dict[str, float] = field(default_factory=dict)

    def decode_bytes(self, raw: bytes) -> tuple[str, list[int]]:
        codes: list[int] = []
        chars: list[str] = []
        step = 2 if (self.is_type0 or self.code_len == 2) else 1
        if step == 2:
            for i in range(0, len(raw) - 1, 2):
                c = (raw[i] << 8) | raw[i + 1]
                codes.append(c)
                if c in self.cid_to_uni:
                    chars.append(self.cid_to_uni[c])
                elif c == 0:
                    continue
                else:
                    chars.append(chr(c) if 0x20 <= c <= 0x10FFFF else "")
            return "".join(chars), codes
        for b in raw:
            codes.append(b)
            if b in self.cid_to_uni:
                chars.append(self.cid_to_uni[b])
            elif self.encoding_name == "MacRomanEncoding":
                chars.append(bytes([b]).decode("mac_roman", "replace"))
            else:
                chars.append(bytes([b]).decode("cp1252", "replace"))
        return "".join(chars), codes

    def check_missing_chars(self, text: str) -> list[str]:
        missing: list[str] = []
        seen: set[str] = set()
        for ch in text:
            if ch in seen or self._can_encode_char(ch):
                continue
            seen.add(ch)
            missing.append(ch)
        return missing

    def _can_encode_char(self, ch: str) -> bool:
        if ch in self.uni_to_cid:
            return True
        if self.is_type0:
            return False
        if self.is_subset:
            try:
                enc = "mac_roman" if self.encoding_name == "MacRomanEncoding" else "cp1252"
                code = ch.encode(enc)[0]
                if code in self.widths and (not self.has_tounicode or code in self.cid_to_uni):
                    return True
                if self.ttf_cmap and ord(ch) in self.ttf_cmap:
                    return code in self.widths
            except UnicodeEncodeError:
                return False
            return False
        enc = "mac_roman" if self.encoding_name == "MacRomanEncoding" else "cp1252"
        try:
            b = ch.encode(enc)
            if len(b) == 1:
                if self.pymupdf_font is not None:
                    return self.pymupdf_font.has_glyph(ord(ch)) > 0 or ch == " "
                return True
        except UnicodeEncodeError:
            return False
        return False

    def encode_text(self, text: str) -> tuple[bytes, bool]:
        if self.is_type0 or self.code_len == 2:
            out = bytearray()
            for ch in text:
                if ch not in self.uni_to_cid:
                    raise ValueError(f"Character '{ch}' (U+{ord(ch):04X}) is missing from embedded font '{self.basefont}'.")
                cid = self.uni_to_cid[ch]
                out.append((cid >> 8) & 0xFF)
                out.append(cid & 0xFF)
            return bytes(out), True
        out = bytearray()
        enc = "mac_roman" if self.encoding_name == "MacRomanEncoding" else "cp1252"
        for ch in text:
            # For printable ASCII in 1-byte simple fonts, avoid invisible soft-hyphen (0xAD) / ligature aliases
            if 0x20 <= ord(ch) <= 0x7E:
                out.append(ord(ch))
            elif ch in self.uni_to_cid and self.uni_to_cid[ch] <= 255:
                out.append(self.uni_to_cid[ch])
            else:
                out.extend(ch.encode(enc))
        return bytes(out), False

    def code_width(self, code: int) -> float:
        if code in self.widths:
            return self.widths[code]
        if not self.is_type0 and self.pymupdf_font is not None:
            try:
                ch = self.cid_to_uni.get(code) or bytes([code]).decode("cp1252", "ignore")
                if ch:
                    return self.pymupdf_font.text_length(ch, fontsize=1000.0)
            except Exception:
                pass
        return self.default_width

    def text_width_1000(self, codes: list[int], tc: float = 0.0, tw: float = 0.0, fs: float = 12.0, tz: float = 100.0) -> float:
        if not codes:
            return 0.0
        total = 0.0
        scale = fs / 1000.0
        space_code = self.uni_to_cid.get(" ", 32)
        for c in codes:
            total += self.code_width(c) * scale + tc
            if c == space_code or (not self.is_type0 and c == 32):
                total += tw
        return total * (tz / 100.0)


def _std14_pymupdf_name(basefont: str) -> str | None:
    bf = basefont.lower()
    if "helvetica" in bf or "arial" in bf:
        if "bold" in bf and ("oblique" in bf or "italic" in bf):
            return "hebi"
        if "bold" in bf:
            return "hebo"
        if "oblique" in bf or "italic" in bf:
            return "heit"
        return "helv"
    if "times" in bf:
        if "bold" in bf and "italic" in bf:
            return "tibi"
        if "bold" in bf:
            return "tibo"
        if "italic" in bf:
            return "tiit"
        return "tiro"
    if "courier" in bf:
        if "bold" in bf and ("oblique" in bf or "italic" in bf):
            return "cobi"
        if "bold" in bf:
            return "cobo"
        if "oblique" in bf or "italic" in bf:
            return "coit"
        return "cour"
    return None


def _build_page_fonts(doc: pymupdf.Document, page: pymupdf.Page) -> dict[str, FontInfo]:
    fonts: dict[str, FontInfo] = {}
    for entry in page.get_fonts(full=True):
        xref, ext, ftype, basefont, res_name, enc_name = entry[:6]
        is_subset = bool(re.match(r"^[A-Z]{6}\+", basefont or ""))
        clean_bf = (basefont or "").split("+", 1)[-1]
        low = clean_bf.lower()
        is_bold = bool(re.search(r"(^|[-_,\s])(bold|bd|blk|black|heavy|semibold|demibold|demi|extrabold|ultrabold)($|[-_,\s]|mt|ps|it)", low)) or any(k in low for k in ("bold", "black", "heavy", "semibold", "demibold"))
        is_italic = bool(re.search(r"(^|[-_,\s])(italic|oblique|slant|it|ob)($|[-_,\s]|mt|ps)", low)) or any(k in low for k in ("italic", "oblique", "slant"))
        font_weight = 700 if is_bold else 400
        is_type0 = ftype == "Type0"

        # Inspect PDF FontDescriptor (/Flags, /FontWeight) on base font or Type0 descendant font
        fd_owner_xref = xref
        if is_type0:
            df_k0 = doc.xref_get_key(xref, "DescendantFonts")
            if df_k0[0] in ("array", "xref"):
                try:
                    df_s0 = df_k0[1] if df_k0[0] == "array" else doc.xref_object(int(df_k0[1].split()[0]))
                    m_r0 = re.search(r"(\d+)\s+0\s+R", df_s0)
                    if m_r0:
                        fd_owner_xref = int(m_r0.group(1))
                except Exception:
                    pass
        try:
            fd_k = doc.xref_get_key(fd_owner_xref, "FontDescriptor")
            if fd_k[0] in ("dict", "xref"):
                fd_str = fd_k[1] if fd_k[0] == "dict" else doc.xref_object(int(fd_k[1].split()[0]))
                m_flags = re.search(r"/Flags\s+(-?\d+)", fd_str)
                if m_flags:
                    fd_flags = int(m_flags.group(1))
                    if fd_flags & 0x40:  # Italic bit (PDF spec Table 123, bit 7 = 1<<6)
                        is_italic = True
                    if fd_flags & 0x40000:  # ForceBold bit (bit 19 = 1<<18)
                        is_bold = True
                        font_weight = max(font_weight, 700)
                m_fw = re.search(r"/FontWeight\s+(\d+)", fd_str)
                if m_fw:
                    fw_val = int(m_fw.group(1))
                    if fw_val >= 100:
                        font_weight = min(900, max(100, fw_val))
                        if fw_val >= 600:
                            is_bold = True
        except Exception:
            pass

        fi = FontInfo(
            res_name=res_name,
            xref=xref,
            basefont=basefont or res_name,
            subtype=ftype or "",
            is_subset=is_subset,
            is_type0=is_type0,
            code_len=2 if is_type0 else 1,
            is_bold=is_bold,
            is_italic=is_italic,
            encoding_name=enc_name or "WinAnsiEncoding",
            font_weight=font_weight,
        )

        tu_key = doc.xref_get_key(xref, "ToUnicode")
        if tu_key[0] == "xref":
            try:
                tu_xref = int(tu_key[1].split()[0])
                tu_bytes = doc.xref_stream(tu_xref) or b""
                if tu_bytes:
                    c2u, u2c, clen = _parse_tounicode_cmap(tu_bytes)
                    fi.cid_to_uni = c2u
                    fi.uni_to_cid = u2c
                    fi.code_len = clen if is_type0 else 1
                    fi.has_tounicode = bool(c2u)
            except Exception:
                pass

        if not is_type0:
            enc_key = doc.xref_get_key(xref, "Encoding")
            if enc_key[0] in ("dict", "xref"):
                try:
                    enc_obj = enc_key[1] if enc_key[0] == "dict" else doc.xref_object(int(enc_key[1].split()[0]))
                    if "MacRomanEncoding" in enc_obj:
                        fi.encoding_name = "MacRomanEncoding"
                    m_diff = re.search(r"/Differences\s*\[(.*?)\]", enc_obj, re.S)
                    if m_diff:
                        dtoks = tokenize_stream(m_diff.group(1).encode("latin-1", "ignore"))
                        cur = 0
                        for dt in dtoks:
                            if dt.kind == "num":
                                cur = int(dt.value)
                            elif dt.kind == "name":
                                uni = pymupdf.Font("helv").glyph_name_to_unicode(dt.value)
                                if uni and cur not in fi.cid_to_uni:
                                    fi.cid_to_uni[cur] = chr(uni)
                                    fi.uni_to_cid[chr(uni)] = cur
                                cur += 1
                except Exception:
                    pass

        if not is_type0:
            fc_k = doc.xref_get_key(xref, "FirstChar")
            w_k = doc.xref_get_key(xref, "Widths")
            if fc_k[0] == "int" and w_k[0] in ("array", "xref"):
                try:
                    first_c = int(fc_k[1])
                    w_str = w_k[1] if w_k[0] == "array" else doc.xref_object(int(w_k[1].split()[0]))
                    nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", w_str)]
                    for off, val in enumerate(nums):
                        fi.widths[first_c + off] = val
                except Exception:
                    pass
        else:
            df_k = doc.xref_get_key(xref, "DescendantFonts")
            if df_k[0] in ("array", "xref"):
                try:
                    df_str = df_k[1] if df_k[0] == "array" else doc.xref_object(int(df_k[1].split()[0]))
                    m_ref = re.search(r"(\d+)\s+0\s+R", df_str)
                    if m_ref:
                        cid_xref = int(m_ref.group(1))
                        dw_k = doc.xref_get_key(cid_xref, "DW")
                        if dw_k[0] in ("int", "float", "real"):
                            fi.default_width = float(dw_k[1])
                        w_k = doc.xref_get_key(cid_xref, "W")
                        if w_k[0] in ("array", "xref"):
                            w_str = w_k[1] if w_k[0] == "array" else doc.xref_object(int(w_k[1].split()[0]))
                            fi.widths = _parse_w_array(w_str)
                except Exception:
                    pass

        try:
            _bname, fext, _ftype_out, fbuf = doc.extract_font(xref)
            if fbuf and len(fbuf) > 100:
                fi.is_embedded = True
                if TTFont is not None and fext in ("ttf", "otf", "cff", "cid"):
                    try:
                        tt = TTFont(io.BytesIO(fbuf))
                        cmap = tt.getBestCmap() or {}
                        fi.ttf_cmap = cmap
                        fi.has_gsub = "GSUB" in tt
                        upm = float(tt["head"].unitsPerEm) if "head" in tt else 1000.0
                        if "hmtx" in tt:
                            for gn, (adv, _) in tt["hmtx"].metrics.items():
                                fi.ttf_glyph_widths[gn] = (adv / upm) * 1000.0
                        if not fi.is_subset and 0 < len(cmap) < 180:
                            fi.is_subset = True
                        tt.close()
                    except Exception:
                        pass
        except Exception:
            pass

        s14 = _std14_pymupdf_name(clean_bf)
        if s14:
            try:
                fi.pymupdf_font = pymupdf.Font(s14)
            except Exception:
                pass
        if not fi.widths and fi.pymupdf_font is not None:
            fi.default_width = 500.0
        fonts[res_name] = fi
    return fonts


# ---------------- Content Stream Parsing into Editable Spans ---------------- #

@dataclass
class TextOpSpan:
    span_id: str
    stream_xref: int
    op_index: int
    op_kind: str
    op_start: int
    op_end: int
    raw_text: str
    codes: list[int]
    font_res: str
    font_size: float
    effective_size: float
    tc: float
    tw: float
    tz: float
    tl: float
    tr: int
    color_hex: str
    tm: list[float]
    ctm: list[float]
    rotation_deg: float
    bbox_pdf: tuple[float, float, float, float]
    bbox_pct: tuple[float, float, float, float]
    width_pt: float
    baseline_xy: tuple[float, float]


def _extract_spans_from_stream(stream_xref: int, data: bytes, fonts: dict[str, FontInfo], page: pymupdf.Page) -> list[TextOpSpan]:
    tokens = tokenize_stream(data)
    spans: list[TextOpSpan] = []
    pw, ph = page.rect.width, page.rect.height
    rot_mat = page.rotation_matrix
    cb = page.cropbox

    def _pdf_to_viewer_pct(x_pdf: float, y_pdf: float) -> tuple[float, float]:
        pt = pymupdf.Point(x_pdf - cb.x0, cb.y1 - y_pdf) * rot_mat
        return (pt.x / max(1.0, pw) * 100.0, pt.y / max(1.0, ph) * 100.0)

    state = {"ctm": _identity(), "font": "", "fs": 12.0, "tc": 0.0, "tw": 0.0, "tz": 100.0, "tl": 0.0, "tr": 0, "fill": "#000000"}
    stack: list[dict[str, Any]] = []
    tm = _identity()
    tlm = _identity()
    in_bt = False
    operands: list[Token] = []
    op_counter = 0
    idx = 0
    n = len(tokens)

    while idx < n:
        tok = tokens[idx]
        idx += 1
        if tok.kind == "[":
            arr_start = tok.start
            inner: list[Token] = []
            depth = 1
            while idx < n and depth > 0:
                t2 = tokens[idx]
                idx += 1
                if t2.kind == "[":
                    depth += 1
                elif t2.kind == "]":
                    depth -= 1
                    if depth == 0:
                        operands.append(Token("array", data[arr_start:t2.end], arr_start, t2.end, inner))
                        break
                else:
                    inner.append(t2)
            continue
        if tok.kind == "<<":
            depth = 1
            while idx < n and depth > 0:
                t2 = tokens[idx]
                idx += 1
                if t2.kind == "<<":
                    depth += 1
                elif t2.kind == ">>":
                    depth -= 1
            continue
        if tok.kind != "kw":
            operands.append(tok)
            continue

        op = tok.value
        if op == "q":
            stack.append({**state, "ctm": list(state["ctm"])})
        elif op == "Q":
            if stack:
                state = stack.pop()
        elif op == "cm" and len(operands) >= 6:
            vals = [float(o.value) for o in operands[-6:] if o.kind == "num"]
            if len(vals) == 6:
                state["ctm"] = _mat_mul(vals, state["ctm"])
        elif op == "rg" and len(operands) >= 3:
            vals = [float(o.value) for o in operands[-3:] if o.kind == "num"]
            if len(vals) == 3:
                state["fill"] = _rgb_to_hex(*vals)
        elif op == "g" and operands and operands[-1].kind == "num":
            gv = float(operands[-1].value)
            state["fill"] = _rgb_to_hex(gv, gv, gv)
        elif op == "k" and len(operands) >= 4:
            vals = [float(o.value) for o in operands[-4:] if o.kind == "num"]
            if len(vals) == 4:
                state["fill"] = _cmyk_to_hex(*vals)
        elif op in ("sc", "scn") and operands:
            nums = [float(o.value) for o in operands if o.kind == "num"]
            if len(nums) == 3:
                state["fill"] = _rgb_to_hex(*nums)
            elif len(nums) == 4:
                state["fill"] = _cmyk_to_hex(*nums)
            elif len(nums) == 1:
                state["fill"] = _rgb_to_hex(nums[0], nums[0], nums[0])
        elif op == "BT":
            in_bt = True
            tm = _identity()
            tlm = _identity()
        elif op == "ET":
            in_bt = False
        elif op == "Tf" and len(operands) >= 2 and operands[-2].kind == "name" and operands[-1].kind == "num":
            state["font"] = operands[-2].value
            state["fs"] = float(operands[-1].value)
        elif op == "Tc" and operands and operands[-1].kind == "num":
            state["tc"] = float(operands[-1].value)
        elif op == "Tw" and operands and operands[-1].kind == "num":
            state["tw"] = float(operands[-1].value)
        elif op == "Tz" and operands and operands[-1].kind == "num":
            state["tz"] = float(operands[-1].value)
        elif op == "TL" and operands and operands[-1].kind == "num":
            state["tl"] = float(operands[-1].value)
        elif op == "Tr" and operands and operands[-1].kind == "num":
            state["tr"] = int(operands[-1].value)
        elif op == "Tm" and len(operands) >= 6:
            vals = [float(o.value) for o in operands[-6:] if o.kind == "num"]
            if len(vals) == 6:
                tm = vals
                tlm = list(vals)
        elif op == "Td" and len(operands) >= 2:
            tx, ty = float(operands[-2].value), float(operands[-1].value)
            tlm = _mat_mul([1, 0, 0, 1, tx, ty], tlm)
            tm = list(tlm)
        elif op == "TD" and len(operands) >= 2:
            tx, ty = float(operands[-2].value), float(operands[-1].value)
            state["tl"] = -ty
            tlm = _mat_mul([1, 0, 0, 1, tx, ty], tlm)
            tm = list(tlm)
        elif op == "T*":
            tlm = _mat_mul([1, 0, 0, 1, 0, -state["tl"]], tlm)
            tm = list(tlm)
        elif in_bt and op in ("Tj", "TJ", "'", '"') and operands:
            op_start, op_end = operands[0].start, tok.end
            if op == "'":
                tlm = _mat_mul([1, 0, 0, 1, 0, -state["tl"]], tlm)
                tm = list(tlm)
            elif op == '"' and len(operands) >= 3:
                state["tw"] = float(operands[-3].value)
                state["tc"] = float(operands[-2].value)
                tlm = _mat_mul([1, 0, 0, 1, 0, -state["tl"]], tlm)
                tm = list(tlm)

            fi = fonts.get(state["font"])
            full_text = ""
            all_codes: list[int] = []
            w_text_space = 0.0
            tz_scale = state["tz"] / 100.0
            fs, tc, tw = state["fs"], state["tc"], state["tw"]

            if op in ("Tj", "'", '"'):
                str_tok = operands[-1]
                if str_tok.kind in ("str", "hex"):
                    raw_b = str_tok.value
                    if fi:
                        full_text, all_codes = fi.decode_bytes(raw_b)
                        w_text_space = fi.text_width_1000(all_codes, tc=tc, tw=tw, fs=fs, tz=state["tz"])
                    else:
                        full_text = raw_b.decode("cp1252", "replace")
                        all_codes = list(raw_b)
                        w_text_space = len(full_text) * fs * 0.5 * tz_scale
            elif op == "TJ" and operands[-1].kind == "array":
                parts: list[str] = []
                for it in operands[-1].value:
                    if it.kind in ("str", "hex"):
                        if fi:
                            t_part, c_part = fi.decode_bytes(it.value)
                            parts.append(t_part)
                            all_codes.extend(c_part)
                            w_text_space += fi.text_width_1000(c_part, tc=tc, tw=tw, fs=fs, tz=state["tz"])
                        else:
                            t_part = it.value.decode("cp1252", "replace")
                            parts.append(t_part)
                            all_codes.extend(list(it.value))
                            w_text_space += len(t_part) * fs * 0.5 * tz_scale
                    elif it.kind == "num":
                        kern = float(it.value)
                        if kern < -180:
                            parts.append(" ")
                        w_text_space += (-kern / 1000.0) * fs * tz_scale
                full_text = "".join(parts)

            if full_text and state["tr"] != 3:
                total_m = _mat_mul(tm, state["ctm"])
                scale_x = math.hypot(total_m[0], total_m[1])
                scale_y = math.hypot(total_m[2], total_m[3])
                eff_size = abs(fs) * max(0.01, scale_y)
                rot_deg = round(math.degrees(math.atan2(total_m[1], total_m[0])), 1)
                if rot_deg == -0.0:
                    rot_deg = 0.0

                p0 = _mat_apply(total_m, 0.0, 0.0)
                p1 = _mat_apply(total_m, w_text_space, 0.0)
                p2 = _mat_apply(total_m, 0.0, abs(fs) * 0.82)
                p3 = _mat_apply(total_m, w_text_space, abs(fs) * 0.82)
                corners_pct = [_pdf_to_viewer_pct(px, py) for px, py in (p0, p1, p2, p3)]
                xs_pct, ys_pct = [c[0] for c in corners_pct], [c[1] for c in corners_pct]
                corners_pdf = [(px - cb.x0, cb.y1 - py) for px, py in (p0, p1, p2, p3)]
                desc_pt = abs(fs) * 0.25 * scale_y
                xs_p, ys_p = [c[0] for c in corners_pdf], [c[1] for c in corners_pdf]

                spans.append(TextOpSpan(
                    span_id=f"s{stream_xref}_{op_counter}",
                    stream_xref=stream_xref,
                    op_index=op_counter,
                    op_kind=op,
                    op_start=op_start,
                    op_end=op_end,
                    raw_text=full_text,
                    codes=all_codes,
                    font_res=state["font"],
                    font_size=fs,
                    effective_size=round(eff_size, 2),
                    tc=tc, tw=tw, tz=state["tz"], tl=state["tl"], tr=state["tr"],
                    color_hex=state["fill"],
                    tm=list(tm), ctm=list(state["ctm"]), rotation_deg=rot_deg,
                    bbox_pdf=(min(xs_p), min(ys_p), max(xs_p), max(ys_p) + desc_pt),
                    bbox_pct=(min(xs_pct), min(ys_pct), max(xs_pct), max(ys_pct)),
                    width_pt=round(w_text_space * scale_x, 2),
                    baseline_xy=p0,
                ))
                op_counter += 1

            tm = _mat_mul([1, 0, 0, 1, w_text_space, 0], tm)
        operands = []
    return spans


def _get_page_spans_and_fonts(doc: pymupdf.Document, page: pymupdf.Page) -> tuple[list[TextOpSpan], dict[str, FontInfo]]:
    fonts = _build_page_fonts(doc, page)
    spans: list[TextOpSpan] = []
    for cxref in page.get_contents():
        raw = doc.xref_stream(cxref)
        if raw:
            spans.extend(_extract_spans_from_stream(cxref, raw, fonts, page))
    return spans, fonts


def _estimate_available_width_pt(target: TextOpSpan, all_spans: list[TextOpSpan], page: pymupdf.Page) -> float:
    cb = page.cropbox
    rot = math.radians(target.rotation_deg)
    ux, uy = math.cos(rot), math.sin(rot)
    tx0, ty0 = target.baseline_xy
    min_limit = target.width_pt
    cand_limits: list[float] = []
    margin = 10.0
    if abs(ux) > 1e-4:
        cand_limits.append((((cb.x1 - margin) if ux > 0 else (cb.x0 + margin)) - tx0) / ux)
    if abs(uy) > 1e-4:
        cand_limits.append((((cb.y1 - margin) if uy > 0 else (cb.y0 + margin)) - ty0) / uy)
    band = max(4.0, target.effective_size * 0.7)
    for other in all_spans:
        if other.span_id == target.span_id:
            continue
        if abs((other.rotation_deg - target.rotation_deg + 180) % 360 - 180) > 5.0:
            continue
        dx, dy = other.baseline_xy[0] - tx0, other.baseline_xy[1] - ty0
        along = dx * ux + dy * uy
        perp = abs(-dx * uy + dy * ux)
        if along > target.width_pt * 0.5 and perp <= band:
            cand_limits.append(along - 3.0)
    positive = [c for c in cand_limits if c > 0]
    return max(min_limit, min(positive)) if positive else max(min_limit, page.rect.width - 40.0)


def inspect_stream_spans(pdf_path: Path, page_num: int = 1, password: str | None = None) -> dict[str, Any]:
    doc = pymupdf.open(str(pdf_path))
    if doc.needs_pass and (not password or not doc.authenticate(password)):
        doc.close()
        raise ValueError("This PDF is password-protected. Please enter the password.")
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        spans, fonts = _get_page_spans_and_fonts(doc, page)
        visible_spans = [s for s in spans if s.raw_text.strip()]
        img_count = len(page.get_images(full=True))
        is_scanned = len(visible_spans) == 0 and (img_count > 0 or len(page.get_text("text").strip()) == 0)
        from backend.fonts import detect_script_and_font, match_local_font
        out_spans = []
        for s in visible_spans:
            fi = fonts.get(s.font_res)
            avail_w = _estimate_available_width_pt(s, visible_spans, page)
            sc = detect_script_and_font(s.raw_text)
            mf = match_local_font(fi.basefont if fi else s.font_res, s.raw_text)
            out_spans.append({
                "span_id": s.span_id,
                "text": s.raw_text,
                "font_res": s.font_res,
                "font_name": fi.basefont if fi else s.font_res,
                "matched_font_name": mf["name"],
                "matched_font_key": mf["key"],
                "font_matched": mf["matched"],
                "is_subset": fi.is_subset if fi else False,
                "is_embedded": fi.is_embedded if fi else False,
                "is_type0": fi.is_type0 if fi else False,
                "is_bold": fi.is_bold if fi else False,
                "is_italic": fi.is_italic if fi else False,
                "font_weight": fi.font_weight if fi else 400,
                "has_gsub": fi.has_gsub if fi else False,
                "font_size": round(s.font_size, 2),
                "effective_size": s.effective_size,
                "color_hex": s.color_hex,
                "tc": round(s.tc, 3),
                "tw": round(s.tw, 3),
                "tz": round(s.tz, 2),
                "rotation_deg": s.rotation_deg,
                "page_rotation": page.rotation,
                "bbox_pct": {"x0": round(s.bbox_pct[0], 3), "y0": round(s.bbox_pct[1], 3), "x1": round(s.bbox_pct[2], 3), "y1": round(s.bbox_pct[3], 3)},
                "width_pt": s.width_pt,
                "available_width_pt": round(avail_w, 2),
                "is_devanagari": _contains_devanagari(s.raw_text),
                "script": sc["script"],
                "languages": sc["languages"],
                "auto_font_key": mf["key"],
                "auto_css_family": mf["css_family"],
                "needs_complex_shaping": sc["needs_complex_shaping"],
            })
        return {
            "page": idx + 1, "page_count": len(doc),
            "page_width": round(page.rect.width, 2), "page_height": round(page.rect.height, 2),
            "page_rotation": page.rotation, "is_scanned": is_scanned,
            "scan_message": "This page appears to be scanned (no selectable text layer). Run OCR PDF first instead of editing text directly." if is_scanned else None,
            "image_count": img_count, "link_count": len(page.get_links()), "widget_count": len(list(page.widgets() or [])),
            "spans": out_spans,
        }
    finally:
        doc.close()


def _measure_replacement_font_width(font_file: Path, text: str, fs: float, tc: float, tw: float, tz: float) -> float:
    fobj = pymupdf.Font(fontfile=str(font_file))
    return (fobj.text_length(text, fontsize=fs) + len(text) * tc + text.count(" ") * tw) * (tz / 100.0)


def _encode_with_external_ttf(font_file: Path, text: str) -> bytes:
    if TTFont is None:
        raise ValueError("fontTools is required to embed custom fonts.")
    tt = TTFont(str(font_file))
    cmap = tt.getBestCmap() or {}
    gorder = tt.getReverseGlyphMap()
    out = bytearray()
    try:
        for ch in text:
            gname = cmap.get(ord(ch))
            if not gname or gname not in gorder:
                raise ValueError(f"Replacement font '{font_file.name}' is missing character '{ch}' (U+{ord(ch):04X}).")
            gid = gorder[gname]
            out.append((gid >> 8) & 0xFF)
            out.append(gid & 0xFF)
    finally:
        tt.close()
    return bytes(out)


def _save_zero_rebuild(doc: pymupdf.Document, src_path: Path, out_path: Path, is_encrypted: bool) -> str:
    if not is_encrypted and src_path.resolve() == out_path.resolve():
        try:
            doc.saveIncr()
            return "incremental"
        except Exception:
            pass
    tmp_path = out_path.with_suffix(".tmp.pdf")
    doc.save(str(tmp_path), garbage=0, deflate=False, clean=False)
    doc.close()
    shutil.move(str(tmp_path), str(out_path))
    return "non_destructive_rewrite"


def apply_stream_edits(
    pdf_path: Path,
    out_path: Path,
    page_num: int,
    edits: list[dict[str, Any]],
    password: str | None = None,
    custom_font_files: dict[str, Path] | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    from backend.fonts import get_font_file_path

    custom_font_files = custom_font_files or {}
    if not dry_run:
        shutil.copy2(pdf_path, out_path)
        work_path = out_path
    else:
        work_path = pdf_path

    doc = pymupdf.open(str(work_path))
    is_enc = bool(doc.needs_pass or doc.is_encrypted)
    if doc.needs_pass and (not password or not doc.authenticate(password)):
        doc.close()
        raise ValueError("This PDF is password-protected. Please enter the password.")

    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        page = doc[idx]
        spans, fonts = _get_page_spans_and_fonts(doc, page)
        visible_spans = [s for s in spans if s.raw_text.strip()]
        span_map = {s.span_id: s for s in spans}

        if len(visible_spans) == 0 and (len(page.get_images(full=True)) > 0 or len(page.get_text("text").strip()) == 0):
            return {"ok": False, "status": "scanned_page", "message": "This page appears to be scanned (no selectable text layer). Run OCR PDF first instead of editing text directly."}

        warnings: list[dict[str, Any]] = []
        plan: list[dict[str, Any]] = []
        embedded_ext_fonts: dict[str, tuple[str, Path]] = {}

        for ed in edits:
            sid = str(ed.get("span_id", ""))
            new_text = str(ed.get("new_text", "")).replace("\r\n", "\n").replace("\r", "\n")
            new_lines = new_text.split("\n")
            text_no_nl = "".join(new_lines)
            longest_line = max(new_lines, key=len) if new_lines else ""
            overflow_action = ed.get("overflow_action")
            fb_key = ed.get("fallback_font_key") or None
            req_fs = ed.get("font_size")
            req_color = ed.get("color_hex") or None
            dx_pt = float(ed.get("dx_pt") or 0.0)
            dy_pt = float(ed.get("dy_pt") or 0.0)
            if sid not in span_map:
                warnings.append({"span_id": sid, "status": "span_not_found", "message": f"Text span '{sid}' not found on page {page_num}."})
                continue
            sp = span_map[sid]
            has_style_or_move = (
                bool(fb_key)
                or (req_fs is not None and abs(float(req_fs) - sp.font_size) > 0.05)
                or (req_color is not None and str(req_color).upper() != sp.color_hex.upper())
                or abs(dx_pt) > 0.1
                or abs(dy_pt) > 0.1
            )
            if new_text == sp.raw_text and not has_style_or_move:
                continue
            fi = fonts.get(sp.font_res)
            if not fi:
                warnings.append({"span_id": sid, "status": "font_not_found", "message": f"Font resource '{sp.font_res}' not found."})
                continue

            ext_font_path: Path | None = None
            if fb_key:
                if fb_key.startswith("upload:") and fb_key in custom_font_files:
                    ext_font_path = custom_font_files[fb_key]
                else:
                    variant = "bold_italic" if (fi.is_bold and fi.is_italic) else "bold" if fi.is_bold else "italic" if fi.is_italic else "regular"
                    ext_font_path = get_font_file_path(fb_key, variant=variant)
                if ext_font_path is None or not ext_font_path.exists():
                    warnings.append({"span_id": sid, "status": "font_not_found", "message": f"Selected font '{fb_key}' is not available."})
                    continue

            from backend.fonts import detect_script_and_font
            sc_info = detect_script_and_font(text_no_nl)
            if sc_info["needs_complex_shaping"] and any(
                ("\u093E" <= c <= "\u094F") or ("\u09BE" <= c <= "\u09CD") or ("\u0A3E" <= c <= "\u0A4D")
                or ("\u0ABE" <= c <= "\u0ACD") or ("\u0B3E" <= c <= "\u0B4D") or ("\u0BBE" <= c <= "\u0BCD")
                or ("\u0C3E" <= c <= "\u0C56") or ("\u0CBE" <= c <= "\u0CCD") or ("\u0D3E" <= c <= "\u0D4D")
                or ("\u0600" <= c <= "\u06FF") or ("\u0590" <= c <= "\u05FF")
                for c in text_no_nl
            ):
                warnings.append({
                    "span_id": sid, "status": "complex_shaping_required", "script": f"{sc_info['script']} ({sc_info['languages']})", "font_name": fi.basefont,
                    "message": (
                        f"{sc_info['script']} ({sc_info['languages']}) editing with vowel marks, conjuncts, or RTL reordering "
                        f"requires an OpenType HarfBuzz text shaper to place glyphs correctly. HarfBuzz (uharfbuzz) is not installed "
                        f"on this server, so raw content-stream replacement would misplace marks. Recommended font detected: "
                        f"'{sc_info['font_key']}'. Nothing was silently altered."
                    ),
                })
                continue

            encoded_lines: list[bytes] = []
            if ext_font_path is None:
                missing = fi.check_missing_chars(text_no_nl)
                if missing:
                    warnings.append({
                        "span_id": sid, "status": "missing_glyphs", "font_name": fi.basefont, "is_subset": fi.is_subset, "missing_chars": missing,
                        "message": f"The embedded{' subset' if fi.is_subset else ''} font '{fi.basefont}' does not contain {', '.join(repr(c) for c in missing)}. Upload a full .ttf/.otf font or choose a closest match.",
                        "choices": ["upload_font", "choose_fallback"],
                    })
                    continue
                use_hex = False
                for ln in new_lines:
                    eraw, uh = fi.encode_text(ln)
                    encoded_lines.append(eraw)
                    if uh:
                        use_hex = True
                encoded_raw = encoded_lines[0] if encoded_lines else b""
                long_raw, _ = fi.encode_text(longest_line)
                new_codes = [(long_raw[k] << 8) | long_raw[k + 1] for k in range(0, len(long_raw) - 1, 2)] if (fi.is_type0 or fi.code_len == 2) else list(long_raw)
                new_w_ts = fi.text_width_1000(new_codes, tc=sp.tc, tw=sp.tw, fs=sp.font_size, tz=sp.tz)
            else:
                try:
                    for ln in new_lines:
                        encoded_lines.append(_encode_with_external_ttf(ext_font_path, ln))
                except ValueError as ve:
                    warnings.append({"span_id": sid, "status": "missing_glyphs", "font_name": ext_font_path.name, "is_subset": False, "message": str(ve), "choices": ["upload_font", "choose_fallback"]})
                    continue
                encoded_raw = encoded_lines[0] if encoded_lines else b""
                use_hex = True
                new_w_ts = _measure_replacement_font_width(ext_font_path, longest_line, sp.font_size, sp.tc, sp.tw, sp.tz)

            total_m = _mat_mul(sp.tm, sp.ctm)
            scale_x = math.hypot(total_m[0], total_m[1])
            new_w_pt = new_w_ts * scale_x
            orig_w_pt = sp.width_pt
            avail_w_pt = _estimate_available_width_pt(sp, visible_spans, page)

            use_tc, use_fs = sp.tc, (max(4.0, min(144.0, float(req_fs))) if req_fs is not None else sp.font_size)
            # Recompute width if user changed font size explicitly
            if abs(use_fs - sp.font_size) > 0.05:
                if ext_font_path is not None:
                    new_w_ts = _measure_replacement_font_width(ext_font_path, longest_line, use_fs, sp.tc, sp.tw, sp.tz)
                else:
                    new_w_ts = fi.text_width_1000(new_codes, tc=sp.tc, tw=sp.tw, fs=use_fs, tz=sp.tz)
                new_w_pt = new_w_ts * scale_x
            # Allow text to expand naturally into genuinely empty space up to the next span or page margin!
            overflow_limit = max(orig_w_pt * 1.05, avail_w_pt)
            if new_w_pt > orig_w_pt + 2.0 and new_w_pt > overflow_limit and not overflow_action:
                excess_ts = (new_w_pt - orig_w_pt) / max(0.01, scale_x * (sp.tz / 100.0))
                suggested_tc = sp.tc - (excess_ts / max(1, len(longest_line)))
                suggested_size = use_fs * (overflow_limit / max(1.0, new_w_pt))
                warnings.append({
                    "span_id": sid, "status": "overflow",
                    "orig_width_pt": round(orig_w_pt, 2), "new_width_pt": round(new_w_pt, 2), "available_width_pt": round(avail_w_pt, 2),
                    "suggested_tc": round(suggested_tc, 3), "suggested_size": round(max(4.0, suggested_size), 2),
                    "message": f"New text ({new_w_pt:.1f} pt) exceeds available space ({avail_w_pt:.1f} pt) and may collide with neighboring content or page edge. Choose to reduce spacing ({suggested_tc:.2f} pt), reduce size ({suggested_size:.1f} pt), or allow overflow.",
                    "choices": ["reduce_spacing", "reduce_size", "allow_overflow"],
                })
                continue

            if overflow_action == "reduce_spacing" and len(longest_line) > 0:
                excess_ts = (new_w_pt - overflow_limit) / max(0.01, scale_x * (sp.tz / 100.0))
                use_tc = sp.tc - (excess_ts / max(1, len(longest_line)))
            elif overflow_action == "reduce_size" and new_w_pt > 0:
                use_fs = max(4.0, use_fs * (overflow_limit / new_w_pt))

            plan.append({
                "span": sp, "font_info": fi, "encoded_raw": encoded_raw, "encoded_lines": encoded_lines,
                "use_hex": use_hex, "ext_font_path": ext_font_path, "use_tc": use_tc, "use_fs": use_fs,
                "use_color": req_color, "dx_pt": dx_pt, "dy_pt": dy_pt,
                "orig_width_pt": orig_w_pt, "new_width_pt": round(new_w_pt, 2), "overflow_action": overflow_action,
            })

        if warnings or dry_run or not plan:
            doc.close()
            if dry_run and not warnings:
                return {"ok": True, "status": "ready", "planned_edits": len(plan), "warnings": []}
            return {"ok": False if warnings else True, "status": "needs_confirmation" if warnings else "no_changes", "warnings": warnings, "planned_edits": len(plan)}

        for item in plan:
            ep = item["ext_font_path"]
            if ep is not None and str(ep) not in embedded_ext_fonts:
                res_name = f"FEdit{len(embedded_ext_fonts) + 1}"
                page.insert_font(fontname=res_name, fontfile=str(ep))
                embedded_ext_fonts[str(ep)] = (res_name, ep)

        by_stream: dict[int, list[dict[str, Any]]] = {}
        for item in plan:
            by_stream.setdefault(item["span"].stream_xref, []).append(item)

        applied_count = 0
        edited_bboxes = []
        used_embedded_font = True
        for sxref, items in by_stream.items():
            raw_stream = bytearray(doc.xref_stream(sxref) or b"")
            items.sort(key=lambda x: x["span"].op_start, reverse=True)
            for item in items:
                sp = item["span"]
                enc_lines = item.get("encoded_lines") or [item["encoded_raw"]]
                prefix, suffix = bytearray(), bytearray()
                if sp.op_kind == "'":
                    prefix.extend(b"T* ")
                elif sp.op_kind == '"':
                    prefix.extend(f"{sp.tw:g} Tw {sp.tc:g} Tc T* ".encode("ascii"))
                if item["ext_font_path"] is not None:
                    used_embedded_font = False
                    res_name = embedded_ext_fonts[str(item["ext_font_path"])][0]
                    prefix.extend(f"/{res_name} {item['use_fs']:g} Tf ".encode("ascii"))
                    suffix.extend(f" /{sp.font_res} {sp.font_size:g} Tf".encode("ascii"))
                elif abs(item["use_fs"] - sp.font_size) > 1e-3:
                    prefix.extend(f"/{sp.font_res} {item['use_fs']:g} Tf ".encode("ascii"))
                    suffix.extend(f" /{sp.font_res} {sp.font_size:g} Tf".encode("ascii"))
                if abs(item["use_tc"] - sp.tc) > 1e-4:
                    prefix.extend(f"{item['use_tc']:g} Tc ".encode("ascii"))
                    suffix.extend(f" {sp.tc:g} Tc".encode("ascii"))
                # Optional RGB color override (restores original color afterward so neighbors stay untouched)
                ucol = item.get("use_color")
                if ucol and re.match(r"^#[0-9A-Fa-f]{6}$", str(ucol)):
                    nr, ng, nb = int(ucol[1:3], 16) / 255.0, int(ucol[3:5], 16) / 255.0, int(ucol[5:7], 16) / 255.0
                    oc = sp.color_hex if re.match(r"^#[0-9A-Fa-f]{6}$", sp.color_hex or "") else "#000000"
                    or_, og_, ob_ = int(oc[1:3], 16) / 255.0, int(oc[3:5], 16) / 255.0, int(oc[5:7], 16) / 255.0
                    prefix.extend(f"{nr:.3f} {ng:.3f} {nb:.3f} rg ".encode("ascii"))
                    suffix.extend(f" {or_:.3f} {og_:.3f} {ob_:.3f} rg".encode("ascii"))
                # Optional move offset (dx_pt right, dy_pt down in viewer -> -dy in PDF user space)
                dx_m = float(item.get("dx_pt") or 0.0)
                dy_m = float(item.get("dy_pt") or 0.0)
                if abs(dx_m) > 0.1 or abs(dy_m) > 0.1:
                    prefix.extend(f"{dx_m:g} {-dy_m:g} Td ".encode("ascii"))
                    suffix.extend(f" {-dx_m:g} {dy_m:g} Td".encode("ascii"))

                if len(enc_lines) <= 1:
                    encoded_bytes = _encode_pdf_hex(enc_lines[0]) if item["use_hex"] else _encode_pdf_literal(enc_lines[0])
                    mid = encoded_bytes + b" Tj"
                else:
                    leading = round(item["use_fs"] * 1.22, 3)
                    parts_m = bytearray()
                    for li, lraw in enumerate(enc_lines):
                        eb = _encode_pdf_hex(lraw) if item["use_hex"] else _encode_pdf_literal(lraw)
                        if li > 0:
                            parts_m.extend(f" 0 -{leading:g} Td ".encode("ascii"))
                        parts_m.extend(eb + b" Tj")
                    restore_y = round(leading * (len(enc_lines) - 1), 3)
                    parts_m.extend(f" 0 {restore_y:g} Td".encode("ascii"))
                    mid = bytes(parts_m)

                raw_stream[sp.op_start : sp.op_end] = bytes(prefix) + mid + bytes(suffix)
                applied_count += 1
                edited_bboxes.append({"span_id": sp.span_id, "bbox_pdf": sp.bbox_pdf, "bbox_pct": sp.bbox_pct, "old_text": sp.raw_text, "new_text": next(e["new_text"] for e in edits if e["span_id"] == sp.span_id)})
            doc.update_stream(sxref, bytes(raw_stream))

        save_mode = _save_zero_rebuild(doc, out_path, out_path, is_enc)
        if save_mode == "incremental":
            doc.close()
        return {"ok": True, "status": "applied", "mode": "keep_original_format", "save_mode": save_mode, "applied_edits": applied_count, "used_embedded_font": used_embedded_font, "edited_bboxes": edited_bboxes, "warnings": []}
    except Exception:
        try:
            doc.close()
        except Exception:
            pass
        raise

