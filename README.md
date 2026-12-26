# Bahubali — “Bahubali – All in One PDF”

Bahubali combines the strongest workflows identified by reverse-engineering three leading tools using **REA** (`capture_browser_scenario`), redesigned with an original, clean, responsive UI that works on desktop and mobile:

## Key Architecture & Privacy Guarantees

- **100% In-Browser Tools (zero upload):** Merge PDF, Split/Extract Pages, Rotate PDF, Images → PDF, and Image Convert/Resize/Grayscale/EXIF-Strip run locally using self-hosted `pdf-lib.min.js`, `jszip.min.js`, and HTML5 Canvas (zero external CDNs).
- **Server Tools (auto-deleted ≤ 1 hour):** Every server job lives in an isolated UUID folder under `_ephemeral_uploads/`. A background janitor sweeps expired jobs every 60 seconds and deletes anything older than 3,600 seconds. Users can also click **Delete From Server Now** (`DELETE /api/files/{job_id}`) immediately after downloading.
- **True Destructive Redaction:** Uses PyMuPDF `page.add_redact_annot()` + `page.apply_redactions(images=PDF_REDACT_IMAGE_PIXELS|REMOVE, graphics=PDF_REDACT_LINE_ART_REMOVE_IF_TOUCHED, text=PDF_REDACT_TEXT_REMOVE)`, strips overlapping links and optional metadata/XMP/JS/embedded files, saves with `garbage=4, deflate=True, clean=True`, and performs an automatic **post-redaction leak scan** on both extracted text and raw file bytes.
- **Security Controls:** 50 MB per-file limit, 100 MB per-batch limit, magic-byte sniffing, executable blocking (`MZ`/ELF/`.exe`/`.ps1`/`.sh`/etc.), zip-bomb entry & decompressed size guards, HTML sanitization (removes `<script>`, `<iframe>`, event handlers, `javascript:` URIs), strict CSP/nosniff/DENY headers, and optional HTTPS via `--https`.
- **Offline Neural OCR:** Powered locally by `RapidOCR ONNX` + OpenCV preprocessing (CLAHE contrast boost & deskew) → invisible searchable text layer (`render_mode=3`) + extracted plain text.
- **Honest Local Summarizer:** Offline extractive TF-frequency summarizer + PII detector (no fake cloud AI). No fake "Translate PDF" button is shown because no cloud LLM is connected.

## Running Locally

```powershell
# HTTP (default)
python start.py

# HTTPS (auto-generates local dev TLS certificate in _local_certs/)
python start.py --https
```

Then open `http://127.0.0.1:8000` (or `https://127.0.0.1:8000` when using `--https`).

## Running Automated Verification

```powershell
python tests/test_all_tools.py
```
