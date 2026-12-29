"""Security helpers: safe filenames, magic-byte sniffing, zip-bomb checks, HTML sanitization, ephemeral file janitor."""

from __future__ import annotations

import asyncio
import html
import re
import shutil
import time
import uuid
import zipfile
from pathlib import Path
from typing import Iterable

from bs4 import BeautifulSoup
from fastapi import HTTPException, UploadFile
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from backend.config import (
    ALLOWED_EXTENSIONS,
    AUTO_DELETE_SECONDS,
    CLEANUP_INTERVAL_SECONDS,
    FORBIDDEN_EXTENSIONS,
    MAX_BATCH_BYTES,
    MAX_DECOMPRESSED_BYTES,
    MAX_FILE_BYTES,
    MAX_ZIP_ENTRIES,
    UPLOAD_ROOT,
)

# Magic byte signatures
MAGIC_PDF = b"%PDF-"
MAGIC_ZIP = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")
MAGIC_PNG = b"\x89PNG\r\n\x1a\n"
MAGIC_JPEG = b"\xff\xd8\xff"
MAGIC_GIF = (b"GIF87a", b"GIF89a")
MAGIC_BMP = b"BM"
MAGIC_TIFF = (b"II*\x00", b"MM\x00*")
MAGIC_ICO = b"\x00\x00\x01\x00"
MAGIC_RTF = b"{\\rtf"

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
_JOB_ID_RE = re.compile(r"^[0-9a-f]{32}$")

_DANGEROUS_HTML_TAGS = {
    "script", "iframe", "frame", "frameset", "object", "embed",
    "applet", "form", "input", "button", "select", "textarea",
    "meta", "link", "base", "noscript", "svg", "math", "style",
}


def sanitize_filename(name: str | None, fallback: str = "file") -> str:
    """Strip paths, control chars, and unsafe characters from filenames."""
    raw = (name or fallback).replace("\\", "/").split("/")[-1]
    raw = raw.strip().strip(".")
    raw = _SAFE_NAME_RE.sub("_", raw)
    if not raw or raw in {".", ".."}:
        raw = fallback
    if len(raw) > 120:
        stem = Path(raw).stem[:90]
        ext = Path(raw).suffix[:20]
        raw = f"{stem}{ext}"
    return raw


def safe_stem(name: str | None, fallback: str = "document") -> str:
    stem = Path(sanitize_filename(name, fallback)).stem
    return stem or fallback


def get_extension(name: str | None) -> str:
    return Path(name or "").suffix.lower()


def validate_job_id(job_id: str) -> str:
    if not _JOB_ID_RE.match(job_id or ""):
        raise HTTPException(status_code=400, detail="Invalid job identifier.")
    return job_id


def check_zip_bomb(data_path: Path) -> None:
    """Verify ZIP/OOXML container does not exceed entry count or decompressed size limits."""
    try:
        with zipfile.ZipFile(data_path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ZIP_ENTRIES:
                raise HTTPException(
                    status_code=400,
                    detail=f"Archive contains too many entries ({len(infos)} > {MAX_ZIP_ENTRIES}).",
                )
            total_size = sum(info.file_size for info in infos)
            comp_size = max(1, data_path.stat().st_size)
            if total_size > MAX_DECOMPRESSED_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail="Archive exceeds safe decompressed size limit (possible zip bomb).",
                )
            if comp_size > 1024 * 1024 and (total_size / comp_size) > 100:
                raise HTTPException(
                    status_code=400,
                    detail="Archive compression ratio is abnormally high (possible zip bomb).",
                )
            for info in infos:
                # Guard individual small-container zip bombs (e.g. 200 KB -> 140 MB)
                if info.file_size > 5 * 1024 * 1024 and info.compress_size > 0 and (info.file_size / info.compress_size) > 120:
                    raise HTTPException(
                        status_code=400,
                        detail="An entry inside the archive has an abnormally high compression ratio (possible zip bomb).",
                    )
                if info.filename.startswith("/") or ".." in Path(info.filename).parts:
                    raise HTTPException(
                        status_code=400,
                        detail="Archive contains unsafe path traversal entries.",
                    )
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="File is not a valid ZIP/Office document.") from exc


def sniff_and_validate_bytes(head: bytes, filename: str, full_path: Path | None = None) -> str:
    """Validate file extension and magic bytes. Returns normalized extension."""
    ext = get_extension(filename)

    if ext in FORBIDDEN_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"File type '{ext}' is blocked for security reasons.",
        )

    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext or '(none)'}'.",
        )

    if not head:
        raise HTTPException(status_code=400, detail=f"'{sanitize_filename(filename)}' is empty (0 bytes).")

    # Block sneaky executables even when renamed
    if head.startswith(b"MZ") or head.startswith(b"\x7fELF") or head.startswith(b"\xca\xfe\xba\xbe"):
        raise HTTPException(
            status_code=400,
            detail=f"'{sanitize_filename(filename)}' appears to be an executable binary and was rejected.",
        )

    if ext == ".pdf":
        # Some PDFs have minor leading whitespace/BOM before %PDF-
        if MAGIC_PDF not in head[:1024]:
            raise HTTPException(
                status_code=400,
                detail=f"'{sanitize_filename(filename)}' does not have a valid PDF header (%PDF-).",
            )
    elif ext in {".docx", ".docm", ".xlsx", ".xlsm", ".pptx", ".pptm", ".zip"}:
        if not head.startswith(MAGIC_ZIP):
            raise HTTPException(
                status_code=400,
                detail=f"'{sanitize_filename(filename)}' is not a valid ZIP/Office OOXML archive.",
            )
        if full_path is not None:
            check_zip_bomb(full_path)
    elif ext == ".png":
        if not head.startswith(MAGIC_PNG):
            raise HTTPException(status_code=400, detail="File header does not match PNG format.")
    elif ext in {".jpg", ".jpeg"}:
        if not head.startswith(MAGIC_JPEG):
            raise HTTPException(status_code=400, detail="File header does not match JPEG format.")
    elif ext == ".gif":
        if not head.startswith(MAGIC_GIF):
            raise HTTPException(status_code=400, detail="File header does not match GIF format.")
    elif ext == ".bmp":
        if not head.startswith(MAGIC_BMP):
            raise HTTPException(status_code=400, detail="File header does not match BMP format.")
    elif ext in {".tif", ".tiff"}:
        if not head.startswith(MAGIC_TIFF):
            raise HTTPException(status_code=400, detail="File header does not match TIFF format.")
    elif ext == ".webp":
        if not (len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"):
            raise HTTPException(status_code=400, detail="File header does not match WEBP format.")
    elif ext == ".ico":
        if not head.startswith(MAGIC_ICO):
            raise HTTPException(status_code=400, detail="File header does not match ICO format.")
    elif ext == ".rtf":
        if not head.lstrip().startswith(MAGIC_RTF):
            raise HTTPException(status_code=400, detail="File header does not match RTF format.")
    elif ext in {".txt", ".md", ".markdown", ".html", ".htm", ".csv", ".tsv", ".json", ".log"}:
        # Reject files full of NUL bytes (likely disguised binary)
        sample = head[:1024]
        if sample.count(b"\x00") > max(2, len(sample) // 20):
            raise HTTPException(
                status_code=400,
                detail=f"'{sanitize_filename(filename)}' appears to be binary rather than text.",
            )

    return ext


def sanitize_html(raw_html: str) -> str:
    """Strip scripts, iframes, event handlers, and javascript: URIs before rendering HTML to PDF."""
    soup = BeautifulSoup(raw_html, "html.parser")
    for tag in soup.find_all(True):
        if tag.attrs is None:
            continue
        if tag.name.lower() in _DANGEROUS_HTML_TAGS:
            tag.decompose()
            continue
        for attr in list(tag.attrs.keys()):
            al = attr.lower()
            if al.startswith("on"):
                del tag.attrs[attr]
            elif al in {"href", "src", "action", "xlink:href"}:
                raw_val = str(tag.attrs[attr])
                norm = re.sub(r"[\s\x00-\x1f]+", "", raw_val).lower()
                if norm.startswith(("javascript:", "vbscript:", "file:")):
                    del tag.attrs[attr]
                elif norm.startswith("data:") and not norm.startswith("data:image/"):
                    del tag.attrs[attr]
                elif al == "src" and norm.startswith(("http://", "https://", "//")):
                    # Block remote image/resource fetches during server-side HTML->PDF (SSRF protection)
                    del tag.attrs[attr]
    return str(soup)


def escape_html_text(text: str) -> str:
    return html.escape(text, quote=True)


def create_job_dir() -> tuple[str, Path]:
    job_id = uuid.uuid4().hex
    job_dir = UPLOAD_ROOT / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    # Write creation marker for exact TTL tracking
    (job_dir / ".meta_created").write_text(str(time.time()), encoding="utf-8")
    return job_id, job_dir


def delete_job_dir(job_id: str) -> bool:
    validate_job_id(job_id)
    target = (UPLOAD_ROOT / job_id).resolve()
    if UPLOAD_ROOT.resolve() not in target.parents:
        raise HTTPException(status_code=400, detail="Invalid path.")
    if target.exists():
        shutil.rmtree(target, ignore_errors=True)
        return True
    return False


def get_job_remaining_seconds(job_dir: Path) -> int:
    meta = job_dir / ".meta_created"
    try:
        created = float(meta.read_text(encoding="utf-8").strip()) if meta.exists() else job_dir.stat().st_mtime
    except (OSError, ValueError):
        created = job_dir.stat().st_mtime
    elapsed = time.time() - created
    return max(0, int(AUTO_DELETE_SECONDS - elapsed))


def cleanup_expired_jobs() -> int:
    """Remove any ephemeral job directory older than AUTO_DELETE_SECONDS (1 hour)."""
    removed = 0
    now = time.time()
    if not UPLOAD_ROOT.exists():
        return 0
    for child in UPLOAD_ROOT.iterdir():
        if not child.is_dir():
            continue
        meta = child / ".meta_created"
        try:
            created = float(meta.read_text(encoding="utf-8").strip()) if meta.exists() else child.stat().st_mtime
            if now - created >= AUTO_DELETE_SECONDS:
                shutil.rmtree(child, ignore_errors=True)
                removed += 1
        except OSError:
            continue
    return removed


def ephemeral_stats() -> dict:
    """Return non-sensitive privacy dashboard counts."""
    count = 0
    oldest_remaining = AUTO_DELETE_SECONDS
    total_bytes = 0
    if UPLOAD_ROOT.exists():
        for child in UPLOAD_ROOT.iterdir():
            if not child.is_dir():
                continue
            count += 1
            rem = get_job_remaining_seconds(child)
            if rem < oldest_remaining:
                oldest_remaining = rem
            for p in child.rglob("*"):
                if p.is_file() and p.name != ".meta_created":
                    try:
                        total_bytes += p.stat().st_size
                    except OSError:
                        pass
    return {
        "active_temp_jobs": count,
        "temp_storage_bytes": total_bytes,
        "auto_delete_seconds": AUTO_DELETE_SECONDS,
        "next_expiry_seconds": oldest_remaining if count > 0 else None,
        "max_file_mb": MAX_FILE_BYTES // (1024 * 1024),
        "max_batch_mb": MAX_BATCH_BYTES // (1024 * 1024),
    }


async def save_upload_safe(
    upload: UploadFile,
    dest_dir: Path,
    allowed_exts: Iterable[str] | None = None,
    max_bytes: int = MAX_FILE_BYTES,
    prefix: str = "",
) -> tuple[Path, str, int]:
    """Stream upload to disk with strict size cap, extension check, and magic-byte validation."""
    raw_filename = upload.filename or "file"
    if "\x00" in raw_filename:
        raise HTTPException(status_code=400, detail="Filename contains invalid null bytes.")
    safe_name = sanitize_filename(raw_filename)
    ext = get_extension(safe_name)

    if ext in FORBIDDEN_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"Blocked file type '{ext}'.")
    if allowed_exts is not None:
        allowed_set = {e.lower() for e in allowed_exts}
        if ext not in allowed_set:
            raise HTTPException(
                status_code=400,
                detail=f"'{safe_name}' has unsupported extension '{ext}'. Allowed: {', '.join(sorted(allowed_set))}",
            )

    target_name = f"{prefix}{uuid.uuid4().hex[:8]}_{safe_name}"
    dest = dest_dir / target_name
    size = 0
    head = bytearray()

    try:
        with dest.open("wb") as out:
            while True:
                chunk = await upload.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > max_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=f"'{safe_name}' exceeds the {max_bytes // (1024 * 1024)} MB file size limit.",
                    )
                if len(head) < 2048:
                    head.extend(chunk[: 2048 - len(head)])
                out.write(chunk)
    except Exception:
        dest.unlink(missing_ok=True)
        raise

    try:
        sniff_and_validate_bytes(bytes(head), safe_name, full_path=dest)
    except Exception:
        dest.unlink(missing_ok=True)
        raise

    return dest, safe_name, size


async def save_batch_uploads(
    uploads: list[UploadFile],
    dest_dir: Path,
    allowed_exts: Iterable[str] | None = None,
    max_files: int = 30,
) -> list[tuple[Path, str, int]]:
    if not uploads:
        raise HTTPException(status_code=400, detail="Please upload at least one file.")
    if len(uploads) > max_files:
        raise HTTPException(status_code=400, detail=f"Too many files in batch (max {max_files}).")
    saved: list[tuple[Path, str, int]] = []
    total = 0
    for idx, up in enumerate(uploads):
        p, name, sz = await save_upload_safe(up, dest_dir, allowed_exts=allowed_exts, prefix=f"{idx:02d}_")
        total += sz
        if total > MAX_BATCH_BYTES:
            for sp, _, _ in saved:
                sp.unlink(missing_ok=True)
            p.unlink(missing_ok=True)
            raise HTTPException(
                status_code=413,
                detail=f"Combined batch exceeds {MAX_BATCH_BYTES // (1024 * 1024)} MB limit.",
            )
        saved.append((p, name, sz))
    return saved


async def janitor_loop() -> None:
    """Periodic background sweep deleting expired server uploads."""
    while True:
        try:
            cleanup_expired_jobs()
        except Exception:
            pass
        await asyncio.sleep(CLEANUP_INTERVAL_SECONDS)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Apply hardened HTTP security headers and auto-delete transparency headers."""

    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), payment=(), usb=()"
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "media-src 'self' blob:; "
            "connect-src 'self' blob:; "
            "font-src 'self' data:; "
            "worker-src 'self' blob:; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "frame-ancestors 'none';"
        )
        if request.url.scheme == "https":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        if request.url.path.startswith("/api/"):
            response.headers["X-Auto-Delete-Seconds"] = str(AUTO_DELETE_SECONDS)
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
        return response
