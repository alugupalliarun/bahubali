# Bahubali — “Bahubali – All in One PDF”

Bahubali combines the strongest workflows identified by reverse-engineering three leading tools using **REA** (`capture_browser_scenario`), redesigned with an original, clean, responsive UI that works on desktop and mobile:

## REA Reverse-Engineering Evidence

| Target | Evidence ID | Observed Findings |
|---|---|---|
| [KnifeLemon/Filee](https://github.com/KnifeLemon/Filee) | `ev_eb70ef56c7c19409d9d76b274cb6c94a3a58d3f1f7878aa3b60f12fc0789533e` | Cursor-centered "donut" menu showing only compatible formats/tools; ring flip (`Tab` / wheel) for secondary actions; local-first multi-format conversion matrix; staged drop list; clean/strip metadata & rasterize PDF. |
| [iLovePDF](https://www.ilovepdf.com/) | `ev_f86c28fb03610458a9b686ca202919d5093a0bef5ae1cd40b0517f6e136cfd59` | 31 cataloged tools organized into Workflows, Organize, Optimize, Convert, Edit, Security, and Intelligence categories. |
| [Adobe Acrobat](https://acrobat.adobe.com/link/acrobat) | `ev_6978b2f2078faf3800d22f7a9dec8bfcfcbc4aec341f05a6c93e336128926f8a` | Redirected to Adobe IMS login (`auth.services.adobe.com`). Public `www.adobe.com/acrobat/online.html` (`ev_345d3c2f99c771756a44ef9dfd760eff81d61aa65ea37373fe489e496658cb05`) returned Akamai EdgeSuite "Access Denied" — neither boundary was bypassed. Document Studio patterns (canvas + contextual inspector, Fill & Sign, True Redact, Compare) came from public documentation. |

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
