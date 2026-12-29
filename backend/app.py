"""Bahubali FastAPI application: privacy-first PDF studio, universal format converter, true redaction & local OCR."""

from __future__ import annotations

import asyncio
import json
import logging
import mimetypes
import re
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from backend import ai_local, convert_engine, fonts, ocr_engine, pdf_engine, pdf_extras, rag_engine, stream_editor, translate_engine, workflow_engine
from backend.config import (
    ALLOWED_EXTENSIONS,
    AUTO_DELETE_SECONDS,
    FRONTEND_DIR,
    IMAGE_EXTENSIONS,
    MAX_BATCH_BYTES,
    MAX_BATCH_FILES,
    MAX_FILE_BYTES,
    UPLOAD_ROOT,
)
from backend.security import (
    SecurityHeadersMiddleware,
    cleanup_expired_jobs,
    create_job_dir,
    delete_job_dir,
    ephemeral_stats,
    get_job_remaining_seconds,
    janitor_loop,
    safe_stem,
    sanitize_filename,
    save_batch_uploads,
    save_upload_safe,
    validate_job_id,
)

# Register reliable MIME types
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx")


async def _rag_janitor_loop() -> None:
    while True:
        try:
            rag_engine.cleanup_expired_sessions()
        except Exception:
            pass
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    cleanup_expired_jobs()
    rag_engine.cleanup_expired_sessions()
    try:
        rag_engine.ensure_help_indexed(force=False)
    except Exception:
        logging.getLogger("pdfready.rag").exception("Initial help index failed")
    task = asyncio.create_task(janitor_loop())
    rag_task = asyncio.create_task(_rag_janitor_loop())
    try:
        yield
    finally:
        task.cancel()
        rag_task.cancel()
        for t in (task, rag_task):
            try:
                await t
            except asyncio.CancelledError:
                pass


app = FastAPI(title="Bahubali — All in One PDF", version="1.0.0", lifespan=lifespan)
app.add_middleware(SecurityHeadersMiddleware)


def _job_response(job_id: str, output_path: Path, download_name: str, summary: dict[str, Any] | None = None, extra: dict[str, Any] | None = None) -> JSONResponse:
    job_dir = UPLOAD_ROOT / job_id
    # Store safe output filename metadata for download
    meta = {
        "output_file": output_path.name,
        "download_name": sanitize_filename(download_name),
        "size_bytes": output_path.stat().st_size,
    }
    (job_dir / ".output_meta.json").write_text(json.dumps(meta), encoding="utf-8")
    payload: dict[str, Any] = {
        "ok": True,
        "job_id": job_id,
        "filename": meta["download_name"],
        "size_bytes": meta["size_bytes"],
        "download_url": f"/api/download/{job_id}",
        "delete_url": f"/api/files/{job_id}",
        "auto_delete_seconds": get_job_remaining_seconds(job_dir),
        "privacy_notice": "Processed temporarily on this server and automatically deleted within 1 hour. You can also click Delete Now immediately.",
        "summary": summary or {},
    }
    if extra:
        payload.update(extra)
    return JSONResponse(payload)


def _handle_pdf_err(exc: Exception) -> None:
    if isinstance(exc, HTTPException):
        raise exc
    if isinstance(exc, PermissionError):
        raise HTTPException(status_code=423, detail=str(exc)) from exc
    if isinstance(exc, (ValueError, KeyError)):
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if type(exc).__name__ in ("FileDataError", "FzErrorSyntax", "FzErrorFormat"):
        raise HTTPException(status_code=400, detail="This PDF appears corrupted or unreadable.") from exc
    logging.getLogger("pdfready").exception("Unhandled processing error")
    raise HTTPException(status_code=500, detail="Processing failed due to an internal error. Please try again or check the file.") from exc


# ---------------- SYSTEM, PRIVACY & DOWNLOAD ---------------- #

@app.get("/api/health")
def health():
    return {"ok": True, "service": "Bahubali", "tagline": "Bahubali – All in One PDF", "version": "1.0.0"}


@app.get("/api/privacy")
def privacy_status():
    return {"ok": True, **ephemeral_stats()}


@app.get("/api/capabilities")
def capabilities():
    return {
        "ok": True,
        "max_file_bytes": MAX_FILE_BYTES,
        "max_batch_bytes": MAX_BATCH_BYTES,
        "max_batch_files": MAX_BATCH_FILES,
        "auto_delete_seconds": AUTO_DELETE_SECONDS,
        "allowed_extensions": sorted(ALLOWED_EXTENSIONS),
        "ocr_engine": "RapidOCR ONNX (local, offline neural OCR)",
        "redaction_engine": "PyMuPDF destructive content-stream removal + garbage=4 purge + leak verification",
        "pdf_to_office": {"docx": "pdf2docx", "xlsx": "PyMuPDF find_tables + openpyxl", "pptx": "PyMuPDF + python-pptx"},
        "html_to_pdf": "PyMuPDF Story (sanitized HTML, no external browser)",
        "ai_summarizer": "Local extractive TF-frequency summarizer (no cloud API)",
        "translation_cloud": True,
        "translation_provider": "MyMemory API (text sent externally during translation)",
    }


@app.get("/api/download/{job_id}")
def download_job(job_id: str):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    meta_path = job_dir / ".output_meta.json"
    if not job_dir.exists() or not meta_path.exists():
        raise HTTPException(status_code=404, detail="File not found or already deleted (1-hour auto-expiry).")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    out_file = (job_dir / meta["output_file"]).resolve()
    if job_dir.resolve() not in out_file.parents or not out_file.exists():
        raise HTTPException(status_code=404, detail="Output file missing or expired.")
    media, _ = mimetypes.guess_type(meta["download_name"])
    return FileResponse(
        path=str(out_file),
        filename=meta["download_name"],
        media_type=media or "application/octet-stream",
        headers={
            "X-Auto-Delete-Seconds": str(get_job_remaining_seconds(job_dir)),
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.delete("/api/files/{job_id}")
def delete_job(job_id: str):
    deleted = delete_job_dir(job_id)
    return {"ok": True, "deleted": deleted, "job_id": job_id}


# ---------------- INSPECTION & LIVE PAGE PREVIEW ---------------- #

@app.post("/api/pdf/inspect")
async def api_pdf_inspect(file: UploadFile = File(...), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        info = pdf_engine.get_pdf_info(pdf_path, password=password or None)
        fields = pdf_engine.list_form_fields(pdf_path, password=password or None)
        return {
            "ok": True,
            "job_id": job_id,
            "filename": name,
            "info": info,
            "form_fields": fields,
            "auto_delete_seconds": get_job_remaining_seconds(job_dir),
        }
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.get("/api/pdf/page/{job_id}/{page_num}")
def api_pdf_page_preview(job_id: str, page_num: int, dpi: int = Query(120, ge=48, le=260), password: str = Query("")):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        png, w, h = pdf_engine.render_pdf_page_png(pdfs[0], page_num=page_num, dpi=dpi, password=password or None)
        return Response(
            content=png,
            media_type="image/png",
            headers={
                "X-Page-Width": str(round(w, 2)),
                "X-Page-Height": str(round(h, 2)),
                "X-Auto-Delete-Seconds": str(get_job_remaining_seconds(job_dir)),
            },
        )
    except Exception as exc:
        _handle_pdf_err(exc)


@app.get("/api/pdf/text-lines/{job_id}/{page_num}")
def api_pdf_text_lines(job_id: str, page_num: int, password: str = Query("")):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        data = pdf_engine.extract_editable_lines(pdfs[0], page_num=page_num, password=password or None)
        return {"ok": True, **data}
    except Exception as exc:
        _handle_pdf_err(exc)


@app.get("/api/fonts")
def api_list_fonts():
    flist = fonts.list_available_fonts()
    return {"ok": True, "count": len(flist), "fonts": flist}


@app.get("/api/fonts/file/{font_key}")
def api_font_file(font_key: str, variant: str = Query("regular")):
    if variant not in ("regular", "bold", "italic", "bold_italic"):
        raise HTTPException(status_code=400, detail="Invalid font variant.")
    fp = fonts.get_font_file_path(font_key, variant=variant)
    if not fp or not fp.exists():
        raise HTTPException(status_code=404, detail="Font not found.")
    media = "font/ttf" if fp.suffix.lower() == ".ttf" else "font/ttc" if fp.suffix.lower() == ".ttc" else "font/otf"
    return FileResponse(str(fp), media_type=media, headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/pdf/page-bg/{job_id}/{page_num}")
def api_pdf_page_bg(
    job_id: str,
    page_num: int,
    dpi: int = Query(130, ge=48, le=240),
    password: str = Query(""),
    strip_images: bool = Query(False),
):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        png, w, h = pdf_engine.render_pdf_bg_no_text_png(pdfs[0], page_num=page_num, dpi=dpi, password=password or None, strip_images=strip_images)
        return Response(
            content=png,
            media_type="image/png",
            headers={"X-Page-Width": str(round(w, 2)), "X-Page-Height": str(round(h, 2))},
        )
    except Exception as exc:
        _handle_pdf_err(exc)


@app.get("/api/pdf/page-images/{job_id}/{page_num}")
def api_pdf_page_images(job_id: str, page_num: int, password: str = Query("")):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        return {"ok": True, **pdf_engine.extract_page_images(pdfs[0], page_num=page_num, password=password or None)}
    except Exception as exc:
        _handle_pdf_err(exc)


@app.get("/api/pdf/page-html/{job_id}/{page_num}")
def api_pdf_page_html(job_id: str, page_num: int, password: str = Query("")):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        return {"ok": True, **pdf_engine.extract_page_word_html(pdfs[0], page_num=page_num, password=password or None)}
    except Exception as exc:
        _handle_pdf_err(exc)


@app.get("/api/pdf/doc-html/{job_id}")
def api_pdf_doc_html(job_id: str, password: str = Query("")):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        return {"ok": True, **pdf_engine.extract_full_document_html(pdfs[0], password=password or None)}
    except Exception as exc:
        _handle_pdf_err(exc)


@app.get("/api/pdf/stream-spans/{job_id}/{page_num}")
def api_pdf_stream_spans(job_id: str, page_num: int, password: str = Query("")):
    validate_job_id(job_id)
    job_dir = UPLOAD_ROOT / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Session expired or deleted.")
    pdfs = sorted(p for p in job_dir.glob("*.pdf") if not p.name.startswith("out_"))
    if not pdfs:
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    try:
        return {"ok": True, **stream_editor.inspect_stream_spans(pdfs[0], page_num=page_num, password=password or None)}
    except Exception as exc:
        _handle_pdf_err(exc)


@app.post("/api/pdf/stream-edit")
async def api_pdf_stream_edit(
    file: UploadFile = File(...),
    page_num: int = Form(1),
    edits: str = Form("[]"),
    all_page_edits: str = Form(""),
    font_file: UploadFile | None = File(None),
    font_upload_key: str = Form(""),
    dry_run: bool = Form(False),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        custom_fonts: dict[str, Path] = {}
        if font_file is not None and font_file.filename:
            ext = Path(font_file.filename).suffix.lower()
            if ext not in {".ttf", ".otf"}:
                raise HTTPException(status_code=400, detail="Only .ttf and .otf font files are supported.")
            max_font = 20 * 1024 * 1024
            fpath = job_dir / f"custom_font{ext}"
            fsize = 0
            fhead = bytearray()
            with fpath.open("wb") as fout:
                while True:
                    chunk = await font_file.read(1024 * 1024)
                    if not chunk:
                        break
                    fsize += len(chunk)
                    if fsize > max_font:
                        fout.close()
                        fpath.unlink(missing_ok=True)
                        raise HTTPException(status_code=413, detail="Uploaded font file exceeds 20 MB limit.")
                    if len(fhead) < 16:
                        fhead.extend(chunk[: 16 - len(fhead)])
                    fout.write(chunk)
            if not (bytes(fhead).startswith((b"\x00\x01\x00\x00", b"OTTO", b"true", b"ttcf"))):
                fpath.unlink(missing_ok=True)
                raise HTTPException(status_code=400, detail="Uploaded file is not a valid TTF/OTF font.")
            custom_fonts[font_upload_key or "upload:custom"] = fpath

        out_path = job_dir / "out_stream_edited.pdf"

        # Multi-page stream edit support: apply queued edits across all modified pages sequentially
        if all_page_edits.strip():
            by_page = json.loads(all_page_edits)
            if not isinstance(by_page, dict):
                raise HTTPException(status_code=400, detail="all_page_edits must be an object mapping page numbers to edits.")
            non_empty = sorted(
                ((int(pk), plist) for pk, plist in by_page.items() if isinstance(plist, list) and plist),
                key=lambda x: x[0],
            )
            if not non_empty:
                delete_job_dir(job_id)
                return {"ok": True, "status": "no_changes", "warnings": []}

            cur_in = pdf_path
            all_warnings: list[dict[str, Any]] = []
            applied_total = 0
            edited_pages_list: list[int] = []
            for step_i, (pg, plist) in enumerate(non_empty):
                step_out = out_path if step_i == len(non_empty) - 1 else (job_dir / f"stream_step_{step_i}.pdf")
                res = stream_editor.apply_stream_edits(
                    cur_in, step_out, page_num=pg, edits=plist,
                    password=password or None, custom_font_files=custom_fonts, dry_run=dry_run,
                )
                if res.get("status") in ("needs_confirmation", "scanned_page"):
                    for w in res.get("warnings", []):
                        w.setdefault("page_num", pg)
                        all_warnings.append(w)
                    delete_job_dir(job_id)
                    return {
                        "ok": res.get("ok", True),
                        "status": res["status"],
                        "page_num": pg,
                        "message": f"Page {pg}: {res.get('message', 'Action needed before saving.')}",
                        "warnings": all_warnings,
                    }
                if res.get("status") == "no_changes":
                    continue
                applied_total += int(res.get("applied_edits", len(plist)))
                edited_pages_list.append(pg)
                cur_in = step_out

            if not edited_pages_list or not out_path.exists():
                delete_job_dir(job_id)
                return {"ok": True, "status": "no_changes", "warnings": []}
            return _job_response(
                job_id,
                out_path,
                f"{safe_stem(name)}_edited.pdf",
                {"applied_edits": applied_total, "edited_pages": edited_pages_list, "mode": "in_place_stream_multipage"},
            )

        parsed_edits = json.loads(edits) if edits.strip() else []
        res = stream_editor.apply_stream_edits(pdf_path, out_path, page_num=page_num, edits=parsed_edits, password=password or None, custom_font_files=custom_fonts, dry_run=dry_run)
        if not res.get("ok") or res.get("status") in ("needs_confirmation", "no_changes", "scanned_page", "ready"):
            delete_job_dir(job_id)
            return res
        return _job_response(job_id, out_path, f"{safe_stem(name)}_edited.pdf", res)
    except HTTPException:
        delete_job_dir(job_id)
        raise
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/save-word-edit")
async def api_save_word_edit(
    file: UploadFile = File(...),
    mode: str = Form("direct"),
    page_edits: str = Form("[]"),
    full_html: str = Form(""),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_edited.pdf"
        res = await asyncio.to_thread(
            pdf_engine.save_word_edited_pdf,
            pdf_path,
            out_path,
            mode=mode,
            page_edits=json.loads(page_edits) if page_edits.strip() else [],
            full_html=full_html,
            password=password or None,
        )
        return _job_response(job_id, out_path, f"{safe_stem(name)}_edited.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/html-to-docx")
async def api_html_to_docx(html_content: str = Form(...), filename: str = Form("edited_document.docx")):
    job_id, job_dir = create_job_dir()
    try:
        if len(html_content.encode("utf-8")) > 10 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Document exceeds 10 MB limit.")
        out_path = job_dir / "out_edited.docx"
        res = convert_engine.text_or_markup_convert(html_content, ".html", out_path, "docx")
        dl = sanitize_filename(filename if filename.endswith(".docx") else f"{filename}.docx")
        return _job_response(job_id, out_path, dl, res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/preview-direct")
async def api_pdf_preview_direct(file: UploadFile = File(...), page_num: int = Form(1, ge=1), dpi: int = Form(110, ge=48, le=260), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, _, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        png, _, _ = pdf_engine.render_pdf_page_png(pdf_path, page_num=page_num, dpi=dpi, password=password or None)
        return Response(content=png, media_type="image/png")
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        delete_job_dir(job_id)


# ---------------- ORGANIZE, OPTIMIZE, SECURITY ---------------- #

@app.post("/api/pdf/merge")
async def api_pdf_merge(files: list[UploadFile] = File(...), add_toc: bool = Form(False)):
    job_id, job_dir = create_job_dir()
    try:
        saved = await save_batch_uploads(files, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_merged.pdf"
        res = pdf_engine.merge_pdfs([s[0] for s in saved], out_path, add_toc=add_toc)
        return _job_response(job_id, out_path, "merged.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/split")
async def api_pdf_split(
    file: UploadFile = File(...),
    mode: str = Form("ranges"),
    ranges: str = Form(""),
    every_n: int = Form(1),
    equal_parts: int = Form(2),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        split_dir = job_dir / "split_out"
        split_dir.mkdir(exist_ok=True)
        outputs = pdf_engine.split_pdf(pdf_path, split_dir, mode=mode, ranges=ranges, every_n=every_n, equal_parts=equal_parts, password=password or None)
        stem = safe_stem(name)
        if len(outputs) == 1:
            out_path = job_dir / "out_split.pdf"
            outputs[0].replace(out_path)
            return _job_response(job_id, out_path, f"{stem}_split.pdf", {"files": 1})
        out_zip = job_dir / "out_split.zip"
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for fp in outputs:
                zf.write(fp, arcname=f"{stem}_{fp.name}")
        return _job_response(job_id, out_zip, f"{stem}_split.zip", {"files": len(outputs)})
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/organize")
async def api_pdf_organize(file: UploadFile = File(...), actions: str = Form(...), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        parsed = json.loads(actions)
        out_path = job_dir / "out_organized.pdf"
        res = pdf_engine.organize_pdf(pdf_path, out_path, parsed, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_organized.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/rotate")
async def api_pdf_rotate(file: UploadFile = File(...), angle: int = Form(90), pages: str = Form("all"), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_rotated.pdf"
        res = pdf_engine.rotate_pdf(pdf_path, out_path, angle=angle, page_spec=pages, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_rotated.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/crop")
async def api_pdf_crop(
    file: UploadFile = File(...),
    top_pct: float = Form(0),
    right_pct: float = Form(0),
    bottom_pct: float = Form(0),
    left_pct: float = Form(0),
    pages: str = Form("all"),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_cropped.pdf"
        res = pdf_engine.crop_pdf(pdf_path, out_path, top_pct, right_pct, bottom_pct, left_pct, pages, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_cropped.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/compress")
async def api_pdf_compress(file: UploadFile = File(...), level: str = Form("balanced"), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_compressed.pdf"
        res = await asyncio.to_thread(pdf_engine.compress_pdf, pdf_path, out_path, level=level, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_compressed.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/watermark")
async def api_pdf_watermark(
    file: UploadFile = File(...),
    text: str = Form("CONFIDENTIAL"),
    opacity: float = Form(0.28),
    font_size: float = Form(44),
    color: str = Form("#D94F3D"),
    angle: int = Form(45),
    position: str = Form("center"),
    pages: str = Form("all"),
    password: str = Form(""),
    watermark_image: UploadFile | None = File(None),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        wm_img_path = None
        if watermark_image is not None and watermark_image.filename:
            wm_img_path, _, _ = await save_upload_safe(watermark_image, job_dir, allowed_exts=IMAGE_EXTENSIONS, prefix="wm_")
        out_path = job_dir / "out_watermarked.pdf"
        res = pdf_engine.watermark_pdf(pdf_path, out_path, text=text, opacity=opacity, font_size=font_size, color=color, angle=angle, position=position, page_spec=pages, image_path=wm_img_path, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_watermarked.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/page-numbers")
async def api_pdf_page_numbers(
    file: UploadFile = File(...),
    position: str = Form("bottom-center"),
    fmt: str = Form("{n} / {total}"),
    start_number: int = Form(1),
    font_size: float = Form(10),
    color: str = Form("#334155"),
    margin: float = Form(28),
    skip_first: bool = Form(False),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_numbered.pdf"
        res = pdf_engine.add_page_numbers(pdf_path, out_path, position=position, fmt=fmt, start_number=start_number, font_size=font_size, color=color, margin=margin, skip_first=skip_first, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_numbered.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/protect")
async def api_pdf_protect(
    file: UploadFile = File(...),
    user_password: str = Form(...),
    owner_password: str = Form(""),
    allow_print: bool = Form(True),
    allow_copy: bool = Form(False),
    allow_modify: bool = Form(False),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_protected.pdf"
        res = pdf_engine.protect_pdf(pdf_path, out_path, user_password=user_password, owner_password=owner_password or None, allow_print=allow_print, allow_copy=allow_copy, allow_modify=allow_modify)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_protected.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/unlock")
async def api_pdf_unlock(file: UploadFile = File(...), password: str = Form(...)):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_unlocked.pdf"
        res = pdf_engine.unlock_pdf(pdf_path, out_path, password=password)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_unlocked.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/flatten")
async def api_pdf_flatten(file: UploadFile = File(...), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_flattened.pdf"
        res = pdf_engine.flatten_pdf(pdf_path, out_path, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_flattened.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/grayscale")
async def api_pdf_grayscale(file: UploadFile = File(...), dpi: int = Form(150, ge=48, le=300), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_gray.pdf"
        res = pdf_engine.grayscale_pdf(pdf_path, out_path, dpi=dpi, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_grayscale.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/rasterize")
async def api_pdf_rasterize(file: UploadFile = File(...), dpi: int = Form(150, ge=48, le=300), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_rasterized.pdf"
        res = pdf_engine.rasterize_pdf(pdf_path, out_path, dpi=dpi, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_rasterized.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/repair")
async def api_pdf_repair(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_repaired.pdf"
        res = pdf_engine.repair_pdf(pdf_path, out_path)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_repaired.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/clean-metadata")
async def api_pdf_clean(
    file: UploadFile = File(...),
    remove_metadata: bool = Form(True),
    remove_annotations: bool = Form(False),
    remove_embedded_files: bool = Form(True),
    remove_javascript: bool = Form(True),
    custom_metadata: str = Form(""),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        meta = json.loads(custom_metadata) if custom_metadata.strip() else None
        out_path = job_dir / "out_cleaned.pdf"
        res = pdf_engine.scrub_metadata_pdf(pdf_path, out_path, remove_metadata, remove_annotations, remove_embedded_files, remove_javascript, meta, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_cleaned.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/pdfa")
async def api_pdf_pdfa(file: UploadFile = File(...), title: str = Form(""), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_pdfa.pdf"
        res = pdf_engine.convert_to_pdfa(pdf_path, out_path, title=title, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_pdfa.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


# ---------------- TRUE REDACTION ---------------- #

@app.post("/api/pdf/redact-search")
async def api_redact_search(
    file: UploadFile = File(...),
    terms: str = Form("[]"),
    auto_pii: str = Form("[]"),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, _, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        matches = pdf_engine.search_text_for_redaction(pdf_path, json.loads(terms), json.loads(auto_pii), password=password or None)
        return {"ok": True, "count": len(matches), "matches": matches}
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        delete_job_dir(job_id)


@app.post("/api/pdf/redact")
async def api_pdf_redact(
    file: UploadFile = File(...),
    boxes: str = Form("[]"),
    terms: str = Form("[]"),
    auto_pii: str = Form("[]"),
    fill_color: str = Form("#000000"),
    remove_images_mode: str = Form("pixels"),
    scrub_metadata: bool = Form(True),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_redacted.pdf"
        res = await asyncio.to_thread(
            pdf_engine.apply_true_redactions,
            pdf_path, out_path,
            boxes=json.loads(boxes),
            terms=json.loads(terms),
            auto_pii=json.loads(auto_pii),
            fill_color=fill_color,
            remove_images_mode=remove_images_mode,
            scrub_metadata=scrub_metadata,
            password=password or None,
        )
        return _job_response(job_id, out_path, f"{safe_stem(name)}_redacted.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


# ---------------- EDIT, ANNOTATE, SIGN & FORMS ---------------- #

@app.post("/api/pdf/edit")
async def api_pdf_edit(file: UploadFile = File(...), operations: str = Form(...), password: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_edited.pdf"
        res = pdf_engine.apply_edit_operations(pdf_path, out_path, json.loads(operations), password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_edited.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/forms")
async def api_pdf_forms(
    file: UploadFile = File(...),
    values: str = Form("{}"),
    new_fields: str = Form("[]"),
    flatten: bool = Form(False),
    password: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_form.pdf"
        res = pdf_engine.apply_form_changes(pdf_path, out_path, json.loads(values), json.loads(new_fields), flatten=flatten, password=password or None)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_form.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


# ---------------- COMPARE ---------------- #

@app.post("/api/pdf/compare")
async def api_pdf_compare(file_a: UploadFile = File(...), file_b: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        pa, na, _ = await save_upload_safe(file_a, job_dir, allowed_exts={".pdf"}, prefix="a_")
        pb, nb, _ = await save_upload_safe(file_b, job_dir, allowed_exts={".pdf"}, prefix="b_")
        out_diff = job_dir / "out_diff.pdf"
        res = await asyncio.to_thread(pdf_engine.compare_pdfs, pa, pb, out_diff_pdf=out_diff)
        return _job_response(job_id, out_diff, f"compare_{safe_stem(na)}_vs_{safe_stem(nb)}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


# ---------------- OCR & LOCAL SUMMARIZER ---------------- #

@app.post("/api/ocr")
async def api_ocr(
    file: UploadFile = File(...),
    dpi: int = Form(200, ge=72, le=300),
    enhance: bool = Form(True),
    deskew: bool = Form(False),
    skip_existing_text: bool = Form(True),
    page_range: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        src_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"} | IMAGE_EXTENSIONS)
        out_pdf = job_dir / "out_ocr.pdf"
        if src_path.suffix.lower() == ".pdf":
            res = await asyncio.to_thread(
                ocr_engine.ocr_pdf_to_searchable,
                src_path,
                out_pdf,
                dpi=dpi,
                enhance=enhance,
                deskew=deskew,
                skip_existing_text=skip_existing_text,
                page_range=page_range,
            )
        else:
            res = await asyncio.to_thread(ocr_engine.ocr_image_file, src_path, out_pdf, enhance=enhance, deskew=deskew)
            res.pop("boxes", None)
        return _job_response(job_id, out_pdf, f"{safe_stem(name)}_ocr.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/summarize")
async def api_pdf_summarize(file: UploadFile = File(...), max_sentences: int = Form(6)):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        res = ai_local.summarize_pdf(pdf_path, max_sentences=max(2, min(15, max_sentences)))
        return {"ok": True, "filename": name, "summary_data": res}
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        delete_job_dir(job_id)


@app.post("/api/pdf/translate")
async def api_pdf_translate(
    file: UploadFile = File(...),
    target_lang: str = Form("es"),
    source_lang: str = Form("en"),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_translated.pdf"
        res = await asyncio.to_thread(translate_engine.translate_pdf, pdf_path, out_path, target_lang=target_lang, source_lang=source_lang)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_{target_lang}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


# ---------------- UNIVERSAL CONVERSIONS & SCAN-TO-PDF ---------------- #

@app.post("/api/convert")
async def api_convert(
    file: UploadFile = File(...),
    target_format: str = Form(...),
    options: str = Form("{}"),
):
    job_id, job_dir = create_job_dir()
    try:
        src_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts=ALLOWED_EXTENSIONS)
        tf = target_format.lower().lstrip(".")
        opts = json.loads(options) if options.strip() else {}
        stem = safe_stem(name)

        # Pick output filename extension accurately
        if src_path.suffix.lower() == ".pdf" and tf in {"png", "jpg", "jpeg", "webp", "tiff"}:
            out_ext = ".zip"
            dl_name = f"{stem}_{tf}.zip"
        elif src_path.suffix.lower() in {".pptx", ".pptm"} and tf in {"png", "jpg", "jpeg"}:
            out_ext = ".zip"
            dl_name = f"{stem}_slides_{tf}.zip"
        elif tf == "cbz":
            out_ext = ".cbz"
            dl_name = f"{stem}.cbz"
        elif tf == "pdfa":
            out_ext = ".pdf"
            dl_name = f"{stem}_pdfa.pdf"
        else:
            out_ext = f".{tf}"
            dl_name = f"{stem}.{tf}"

        out_path = job_dir / f"out_converted{out_ext}"
        res = await asyncio.to_thread(convert_engine.universal_convert, src_path, out_path, tf, options=opts)
        return _job_response(job_id, out_path, dl_name, res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/convert/html-raw")
async def api_convert_html_raw(html_content: str = Form(...), filename: str = Form("document.pdf"), landscape: bool = Form(False)):
    job_id, job_dir = create_job_dir()
    try:
        if len(html_content.encode("utf-8")) > 5 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="HTML input exceeds 5 MB limit.")
        out_path = job_dir / "out_html.pdf"
        res = convert_engine._render_html_to_pdf(html_content, out_path, landscape=landscape)
        dl = sanitize_filename(filename if filename.endswith(".pdf") else f"{filename}.pdf")
        return _job_response(job_id, out_path, dl, res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/images-to-pdf")
async def api_images_to_pdf(
    files: list[UploadFile] = File(...),
    page_size: str = Form("a4"),
    orientation: str = Form("auto"),
    margin: float = Form(20),
    scan_enhance: str = Form(""),
    deskew: bool = Form(False),
):
    job_id, job_dir = create_job_dir()
    try:
        saved = await save_batch_uploads(files, job_dir, allowed_exts=IMAGE_EXTENSIONS)
        out_path = job_dir / "out_images.pdf"
        res = await asyncio.to_thread(
            convert_engine.images_to_pdf,
            [s[0] for s in saved], out_path,
            page_size=page_size, orientation=orientation, margin=margin,
            scan_enhance=scan_enhance or None, deskew=deskew,
        )
        return _job_response(job_id, out_path, "scanned_document.pdf" if scan_enhance else "images.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/workflow")
async def api_workflow(
    file: UploadFile = File(...),
    steps: str = Form(...),
    password: str = Form(""),
    output_format: str = Form("pdf"),
):
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        fmt = (output_format or "pdf").strip().lower().lstrip(".")
        final_out, report = await asyncio.to_thread(
            workflow_engine.run_workflow,
            pdf_path,
            job_dir,
            json.loads(steps),
            password=password or None,
            output_format=fmt,
        )
        stem = safe_stem(name)
        if fmt == "pdf":
            dl_name = f"{stem}_workflow.pdf"
        elif fmt in {"png", "jpg", "webp", "tiff"}:
            dl_name = f"{stem}_workflow_{fmt}.zip"
        elif fmt == "pdfa":
            dl_name = f"{stem}_workflow_pdfa.pdf"
        else:
            dl_name = f"{stem}_workflow.{fmt}"
        return _job_response(
            job_id,
            final_out,
            dl_name,
            {"steps_completed": len(report), "output_format": fmt.upper(), "report": report},
        )
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


# ---------------- EXTENDED PDF & DOCUMENT FEATURES ---------------- #

@app.post("/api/pdf/alternate-mix")
async def api_alternate_mix(file_a: UploadFile = File(...), file_b: UploadFile = File(...), reverse_b: bool = Form(False)):
    job_id, job_dir = create_job_dir()
    try:
        pa, na, _ = await save_upload_safe(file_a, job_dir, allowed_exts={".pdf"}, prefix="a_")
        pb, _, _ = await save_upload_safe(file_b, job_dir, allowed_exts={".pdf"}, prefix="b_")
        out_path = job_dir / "out_mixed.pdf"
        res = pdf_extras.alternate_mix_pdfs(pa, pb, out_path, reverse_b=reverse_b)
        return _job_response(job_id, out_path, f"{safe_stem(na)}_mixed.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/flip")
async def api_flip_pdf(file: UploadFile = File(...), direction: str = Form("horizontal"), dpi: int = Form(150, ge=48, le=300)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_flipped.pdf"
        res = pdf_extras.flip_pdf(p, out_path, direction=direction, dpi=dpi)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_flipped.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/reverse-dup")
async def api_reverse_dup(file: UploadFile = File(...), action: str = Form("reverse"), times: int = Form(2)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_revdup.pdf"
        res = pdf_extras.reverse_or_duplicate_pages(p, out_path, action=action, times=times)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_{action}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/split-half")
async def api_split_half(file: UploadFile = File(...), orientation: str = Form("vertical")):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_half.pdf"
        res = pdf_extras.split_pdf_half(p, out_path, orientation=orientation)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_split_half.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/split-size")
async def api_split_size(file: UploadFile = File(...), max_mb: float = Form(1.0)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        sdir = job_dir / "sz_out"; sdir.mkdir(exist_ok=True)
        outs = pdf_extras.split_pdf_by_size(p, sdir, max_mb=max_mb)
        out_zip = job_dir / "out_size_split.zip"
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for fp in outs:
                zf.write(fp, arcname=f"{safe_stem(name)}_{fp.name}")
        return _job_response(job_id, out_zip, f"{safe_stem(name)}_by_size.zip", {"files": len(outs), "max_mb": max_mb})
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/split-text")
async def api_split_text(file: UploadFile = File(...), keyword: str = Form(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        sdir = job_dir / "tx_out"; sdir.mkdir(exist_ok=True)
        outs = pdf_extras.split_pdf_by_text(p, sdir, keyword=keyword)
        out_zip = job_dir / "out_text_split.zip"
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for fp in outs:
                zf.write(fp, arcname=f"{safe_stem(name)}_{fp.name}")
        return _job_response(job_id, out_zip, f"{safe_stem(name)}_by_text.zip", {"files": len(outs), "keyword": keyword})
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/split-bookmarks")
async def api_split_bookmarks(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        sdir = job_dir / "bm_out"; sdir.mkdir(exist_ok=True)
        outs = pdf_extras.split_pdf_by_bookmarks(p, sdir)
        out_zip = job_dir / "out_bm_split.zip"
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for fp in outs:
                zf.write(fp, arcname=f"{safe_stem(name)}_{fp.name}")
        return _job_response(job_id, out_zip, f"{safe_stem(name)}_chapters.zip", {"files": len(outs)})
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/n-up")
async def api_nup(file: UploadFile = File(...), per_sheet: int = Form(4), margin: float = Form(18), border: bool = Form(True)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_nup.pdf"
        res = pdf_extras.nup_pdf(p, out_path, per_sheet=per_sheet, margin=margin, border=border)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_{per_sheet}up.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/booklet")
async def api_booklet(file: UploadFile = File(...), margin: float = Form(16)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_booklet.pdf"
        res = pdf_extras.booklet_pdf(p, out_path, margin=margin)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_booklet.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/resize-pages")
async def api_resize_pages(file: UploadFile = File(...), page_size: str = Form("a4"), margin_pt: float = Form(0)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_resized.pdf"
        res = pdf_extras.resize_pdf_pages(p, out_path, page_size=page_size, margin_pt=margin_pt)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_{page_size}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/bates")
async def api_bates(
    file: UploadFile = File(...),
    prefix: str = Form("EXH-"),
    suffix: str = Form(""),
    start_number: int = Form(1),
    digits: int = Form(4),
    position: str = Form("bottom-right"),
    font_size: float = Form(10),
    color: str = Form("#0F172A"),
):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_bates.pdf"
        res = pdf_extras.bates_number_pdf(p, out_path, prefix, suffix, start_number, digits, position, font_size, color)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_bates.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/headers-footers")
async def api_headers_footers(
    file: UploadFile = File(...),
    header_left: str = Form(""),
    header_center: str = Form(""),
    header_right: str = Form(""),
    footer_left: str = Form(""),
    footer_center: str = Form(""),
    footer_right: str = Form(""),
    font_size: float = Form(9.5),
    color: str = Form("#475569"),
    skip_first: bool = Form(False),
):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_hf.pdf"
        res = pdf_extras.headers_footers_pdf(p, out_path, header_left, header_center, header_right, footer_left, footer_center, footer_right, font_size, color, skip_first)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_header_footer.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/color-filter")
async def api_color_filter(file: UploadFile = File(...), mode: str = Form("dark"), dpi: int = Form(150, ge=48, le=300)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_color.pdf"
        res = pdf_extras.color_filter_pdf(p, out_path, mode=mode, dpi=dpi)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_{mode}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/to-epub")
async def api_pdf_to_epub(file: UploadFile = File(...), title: str = Form(""), author: str = Form("")):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_book.epub"
        res = pdf_extras.pdf_to_epub(p, out_path, title=title, author=author)
        return _job_response(job_id, out_path, f"{safe_stem(name)}.epub", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/extract-attachments")
async def api_extract_attachments(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_zip = job_dir / "out_attachments.zip"
        res = pdf_extras.extract_attachments_zip(p, out_zip)
        return _job_response(job_id, out_zip, f"{safe_stem(name)}_attachments.zip", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/invoice")
async def api_invoice(payload: str = Form(...)):
    job_id, job_dir = create_job_dir()
    try:
        data = json.loads(payload)
        out_path = job_dir / "out_invoice.pdf"
        res = pdf_extras.generate_invoice_pdf(data, out_path)
        return _job_response(job_id, out_path, f"invoice_{safe_stem(str(data.get('invoice_no', '001')))}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/deep-inspect")
async def api_deep_inspect(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        res = await asyncio.to_thread(pdf_extras.deep_inspect_pdf, p)
        return {"ok": True, "filename": name, "report": res}
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        delete_job_dir(job_id)


@app.post("/api/pdf/chat")
async def api_pdf_chat(file: UploadFile = File(...), question: str = Form(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        res = pdf_extras.chat_search_pdf(p, question=question)
        return {"ok": True, "filename": name, **res}
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        delete_job_dir(job_id)


@app.post("/api/pdf/change-password")
async def api_change_password(file: UploadFile = File(...), old_password: str = Form(""), new_password: str = Form(...), allow_print: bool = Form(True), allow_copy: bool = Form(False)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        tmp_unlocked = job_dir / "tmp_unlocked.pdf"
        if old_password:
            pdf_engine.unlock_pdf(p, tmp_unlocked, old_password)
            src = tmp_unlocked
        else:
            src = p
        out_path = job_dir / "out_reprotected.pdf"
        res = pdf_engine.protect_pdf(src, out_path, user_password=new_password, allow_print=allow_print, allow_copy=allow_copy)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_newpass.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/target-compress")
async def api_target_compress(file: UploadFile = File(...), target_kb: int = Form(500)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        out_path = job_dir / "out_target.pdf"
        res = await asyncio.to_thread(pdf_extras.compress_pdf_target_size, p, out_path, target_kb=max(20, min(50000, target_kb)))
        return _job_response(job_id, out_path, f"{safe_stem(name)}_{target_kb}kb.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/long-image")
async def api_long_image(file: UploadFile = File(...), fmt: str = Form("png"), dpi: int = Form(120, ge=48, le=240)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        ext = "jpg" if fmt.lower() in {"jpg", "jpeg"} else fmt.lower()
        out_path = job_dir / f"out_long.{ext}"
        res = await asyncio.to_thread(pdf_extras.pdf_to_long_image, p, out_path, fmt=ext, dpi=dpi)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_long.{ext}", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/office/clean-metadata")
async def api_office_clean(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".docx", ".xlsx", ".pptx"})
        ext = p.suffix.lower()
        out_path = job_dir / f"out_clean{ext}"
        res = pdf_extras.scrub_office_metadata(p, out_path)
        return _job_response(job_id, out_path, f"{safe_stem(name)}_clean{ext}", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/convert/word-to-excel")
async def api_word_to_excel(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".docx", ".docm"})
        out_path = job_dir / "out_tables.xlsx"
        res = pdf_extras.word_to_excel(p, out_path)
        return _job_response(job_id, out_path, f"{safe_stem(name)}.xlsx", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/convert/excel-to-word")
async def api_excel_to_word(file: UploadFile = File(...)):
    job_id, job_dir = create_job_dir()
    try:
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts={".xlsx", ".xlsm", ".csv", ".tsv"})
        out_path = job_dir / "out_doc.docx"
        res = pdf_extras.excel_to_word(p, out_path)
        return _job_response(job_id, out_path, f"{safe_stem(name)}.docx", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/pdf/resume")
async def api_resume(payload: str = Form(...)):
    from backend import resume_engine
    job_id, job_dir = create_job_dir()
    try:
        data = json.loads(payload)
        out_path = job_dir / "out_resume.pdf"
        res = await asyncio.to_thread(resume_engine.generate_resume_pdf, data, out_path)
        name_val = (data.get("basics") or {}).get("name") or data.get("name") or "cv"
        return _job_response(job_id, out_path, f"resume_{safe_stem(str(name_val))}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/resume/tailor-skills")
async def api_resume_tailor_skills(payload: dict[str, Any] = Body(...)):
    from backend import resume_engine
    try:
        res = resume_engine.tailor_skills_with_gemini(payload)
        return JSONResponse({"ok": True, **res})
    except PermissionError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except RuntimeError as exc:
        detail = str(exc)
        status = 503 if "not configured" in detail.lower() else 502
        raise HTTPException(status_code=status, detail=detail) from exc
    except Exception as exc:
        _handle_pdf_err(exc)


@app.post("/api/resume/optimize-ats")
async def api_resume_optimize_ats(payload: dict[str, Any] = Body(...)):
    from backend import resume_engine
    try:
        res = resume_engine.optimize_resume_ats_with_gemini(payload)
        return JSONResponse({"ok": True, **res})
    except PermissionError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except RuntimeError as exc:
        detail = str(exc)
        status = 503 if "not configured" in detail.lower() else 502
        raise HTTPException(status_code=status, detail=detail) from exc
    except Exception as exc:
        _handle_pdf_err(exc)


# ---------------- RAG QUESTION ASSISTANT ---------------- #

@app.get("/api/rag/status")
def api_rag_status(session_id: str | None = Query(default=None)):
    try:
        return rag_engine.get_status(session_id=session_id)
    except Exception as exc:
        _handle_pdf_err(exc)


@app.post("/api/rag/reindex-help")
def api_rag_reindex_help():
    try:
        info = rag_engine.ensure_help_indexed(force=True)
        return {"ok": True, **info}
    except Exception as exc:
        _handle_pdf_err(exc)


@app.post("/api/rag/upload")
async def api_rag_upload(
    file: UploadFile = File(...),
    consent: str = Form("false"),
    session_id: str = Form(""),
):
    job_id, job_dir = create_job_dir()
    try:
        consent_bool = str(consent).strip().lower() in {"1", "true", "yes", "on"}
        rag_allowed = {
            ".pdf", ".docx", ".docm", ".xlsx", ".xlsm", ".csv", ".tsv",
            ".pptx", ".pptm", ".txt", ".md", ".markdown", ".html", ".htm",
            ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff",
        }
        p, name, _ = await save_upload_safe(file, job_dir, allowed_exts=rag_allowed)
        pdf_for_rag = p
        if p.suffix.lower() != ".pdf":
            converted_pdf = job_dir / f"{safe_stem(Path(name).stem)}_rag.pdf"
            await asyncio.to_thread(convert_engine.universal_convert, p, converted_pdf, "pdf")
            pdf_for_rag = converted_pdf
        sid = session_id.strip() or None
        res = await asyncio.to_thread(
            rag_engine.index_pdf_for_session,
            pdf_for_rag,
            name,
            consent_bool,
            sid,
        )
        return JSONResponse(res)
    except PermissionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        # Original PDF bytes are never needed after text/OCR extraction & chunk indexing
        delete_job_dir(job_id)


@app.post("/api/rag/ask")
async def api_rag_ask(request: Request):
    try:
        payload = await request.json()
        if not isinstance(payload, dict):
            raise ValueError("Invalid JSON body.")
        mode = str(payload.get("mode", "help"))
        question = str(payload.get("question", ""))
        session_id = str(payload.get("session_id") or "").strip() or None
        consent_bool = bool(payload.get("consent", False))
        history = payload.get("history") if isinstance(payload.get("history"), list) else None
        client_ip = request.client.host if request.client else "local"
        res = await asyncio.to_thread(
            rag_engine.ask_rag,
            mode,
            question,
            session_id,
            consent_bool,
            client_ip,
            history,
        )
        return JSONResponse(res)
    except PermissionError as exc:
        detail = str(exc)
        status = 429 if "rate limit" in detail.lower() or "limit reached" in detail.lower() else 400
        raise HTTPException(status_code=status, detail=detail) from exc
    except RuntimeError as exc:
        detail = str(exc)
        status = 503 if "not configured" in detail.lower() else 502
        raise HTTPException(status_code=status, detail=detail) from exc
    except Exception as exc:
        _handle_pdf_err(exc)


@app.delete("/api/rag/session/{session_id}")
def api_rag_delete_session(session_id: str):
    try:
        deleted = rag_engine.delete_session(session_id)
        return {"ok": True, "deleted": deleted}
    except Exception as exc:
        _handle_pdf_err(exc)


# ---------------- BOOK MAKER STUDIO ---------------- #

@app.post("/api/book/export-pdf")
async def api_book_export_pdf(payload: dict[str, Any] = Body(...)):
    from backend import book_engine
    job_id, job_dir = create_job_dir()
    try:
        title_slug = re.sub(r"[^A-Za-z0-9_-]+", "_", str(payload.get("title") or "book")).strip("_")[:60] or "book"
        out_path = job_dir / f"{title_slug}.pdf"
        res = await asyncio.to_thread(book_engine.generate_book_pdf, payload, out_path)
        return _job_response(job_id, out_path, f"{title_slug}.pdf", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/book/export-epub")
async def api_book_export_epub(payload: dict[str, Any] = Body(...)):
    from backend import book_engine
    job_id, job_dir = create_job_dir()
    try:
        title_slug = re.sub(r"[^A-Za-z0-9_-]+", "_", str(payload.get("title") or "book")).strip("_")[:60] or "book"
        out_path = job_dir / f"{title_slug}.epub"
        res = book_engine.generate_book_epub(payload, out_path)
        return _job_response(job_id, out_path, f"{title_slug}.epub", res)
    except Exception as exc:
        delete_job_dir(job_id)
        _handle_pdf_err(exc)


@app.post("/api/book/import-pdf")
async def api_book_import_pdf(file: UploadFile = File(...)):
    from backend import book_engine
    job_id, job_dir = create_job_dir()
    try:
        pdf_path, _, _ = await save_upload_safe(file, job_dir, allowed_exts={".pdf"})
        res = book_engine.extract_pdf_to_chapters(pdf_path)
        return JSONResponse({"ok": True, **res})
    except Exception as exc:
        _handle_pdf_err(exc)
    finally:
        delete_job_dir(job_id)


# ---------------- STATIC FRONTEND ---------------- #

if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/")
def index():
    idx = FRONTEND_DIR / "index.html"
    if not idx.exists():
        return {"message": "Bahubali API is running. Frontend index.html not found."}
    return FileResponse(str(idx), media_type="text/html")


@app.get("/favicon.svg")
@app.get("/favicon.ico")
def favicon():
    fav_png = FRONTEND_DIR / "assets" / "favicon.png"
    if fav_png.exists():
        return FileResponse(str(fav_png), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" fill="none">'
        '<path d="M18 2.5L31 7v11.2c0 8.1-5.4 13.4-13 15.8C10.4 31.6 5 26.3 5 18.2V7L18 2.5Z" fill="#17191F" stroke="#C69B45" stroke-width="2.1" stroke-linejoin="round"/>'
        '<path d="M18 5.8L28 9.2v8.8c0 6.1-3.9 10.4-10 12.6-6.1-2.2-10-6.5-10-12.6V9.2L18 5.8Z" fill="#781F27"/>'
        '<path d="M12.5 13h8.2l2.8 2.8V24a1.2 1.2 0 0 1-1.2 1.2h-9.8a1.2 1.2 0 0 1-1.2-1.2v-9.8A1.2 1.2 0 0 1 12.5 13Z" fill="#E8DFC9"/>'
        '<path d="M20.7 13v2.8h2.8" fill="#C69B45"/>'
        '<path d="M11.5 11.4 14 8.2l4 2.4 4-2.4 2.5 3.2" stroke="#C69B45" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'
        '<path d="M18 14.4v9.2M15.2 19.6h5.6" stroke="#781F27" stroke-width="1.9" stroke-linecap="round"/>'
        '<circle cx="18" cy="14.4" r="1.2" fill="#C69B45"/>'
        '</svg>'
    )
    return Response(content=svg, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
