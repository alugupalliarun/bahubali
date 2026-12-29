# BAHUBALI

### All-in-One PDF & Document Workspace

**Edit. Convert. Create. Protect.**

A unified document productivity platform featuring 79 tools for PDF editing, document conversion, publishing, security, AI assistance, and everyday productivity.

Powered by Python, FastAPI, and Vanilla JavaScript, Bahubali combines local browser processing with secure server-side document operations.

[Features](#features) · [Technology](#technology-stack) · [Security](#security--privacy) · [Installation](#installation) · [Architecture](#project-structure)

---

## Product Overview

Bahubali brings essential document workflows together in one workspace, combining professional PDF editing, intelligent document processing, publishing capabilities, and AI-powered assistance.

| Capability | Description |
|---|---|
| 79 Integrated Tools | A comprehensive collection of PDF, document, image, and productivity utilities. |
| RAG Document Assistant | Dedicated full-page studio for uploading PDF, Office, text, or scanned images, auto-OCR, and grounded Q&A via Katappa AI. |
| Advanced PDF Editor | Direct content-stream editing with font and formatting preservation. |
| Book Maker Studio | Multi-chapter book design with professional publishing exports. |
| ATS Resume Studio | 12 resume templates with Gemini-powered optimization. |
| Katappa AI | RAG-powered document assistant with page-level citations. |
| Neural OCR | Offline OCR using RapidOCR and ONNX Runtime. |
| PDF Security | Encryption, digital signing, PII redaction, and destructive redaction. |
| Privacy Architecture | Browser-local processing and isolated temporary server storage. |

## Features

### Document Editing & Management

- Direct PDF content-stream editing.
- Original font, formatting, spacing, and color preservation.
- Word-like reflow editing.
- PDF annotations, shapes, stamps, and forms.
- Merge, split, extract, reorder, rotate, and organize pages.
- Watermarks, headers, footers, page numbering, and cropping.

### Book Maker Studio

A dedicated publishing environment for designing structured, multi-chapter books.

- Facing-page layouts and mirrored gutter margins.
- Running headers, footers, and page numbering.
- Automatic Table of Contents.
- Print-ready PDF with 0.125-inch bleed and crop marks.
- Booklet imposition.
- PDF and EPUB 3 exports.

### ATS Resume Studio

A professional resume creation and optimization environment.

- 12 templates: 8 single-column ATS-friendly and 4 two-column designs.
- Inline and sidebar editing.
- Drag-and-drop section organization.
- Offline keyword matching.
- Gemini-powered AI Skills Tailoring.
- One-click ATS-friendly resume generation.
- Before-and-after ATS scores (0–100).
- PDF, JSON, and Markdown exports.

### Katappa — AI PDF Guardian

An integrated AI assistant with two operating modes.

**Website Help**
- Application guidance.
- Tool explanations.
- Workflow assistance.

**Ask This PDF**
- Document-grounded question answering.
- Automatic OCR for scanned pages.
- Retrieval-Augmented Generation (RAG).
- Page-level citations.
- Explicit consent before sending document text to Gemini.
- Session isolation and immediate deletion.

### PDF Security & Protection

- AES-256 PDF encryption.
- Unlock and password management.
- Digital signing.
- Automated PII redaction.
- PDF comparison.
- Office metadata cleaning.

**Destructive Redaction**

Permanently removes sensitive content from designated PDF regions, including text, intersecting vector graphics, and image pixels. The resulting document undergoes compaction and automated leak scanning.

### Offline Neural OCR

- RapidOCR ONNX inference.
- OpenCV image preprocessing (CLAHE contrast, denoising, deskewing, and automatic upscaling for low-resolution scans).
- Reading-order horizontal line grouping and searchable PDF generation.
- Invisible text-layer insertion (Unicode-capable font when installed).
- Honest script scope: bundled RapidOCR ONNX excels at English, Latin scripts, digits, and CJK; Indic scripts (Hindi/Telugu/Tamil) require a dedicated Indic OCR model not bundled in this offline container.

---

## Technology Stack

### Backend

| Technology | Purpose |
|---|---|
| Python 3.12 | Application runtime |
| FastAPI | Backend API framework |
| Uvicorn | ASGI server |
| PyMuPDF | PDF processing and rendering |
| pymupdf4llm | PDF content extraction |
| pdf2docx | PDF to Word conversion |
| python-docx | Word document processing |
| openpyxl | Spreadsheet processing |
| python-pptx | Presentation processing |
| RapidOCR / ONNX Runtime | Offline OCR |
| OpenCV / Pillow / NumPy | Image processing |
| Google Gemini API | AI-powered features |
| scikit-learn | TF-IDF and BM25 fallback |
| SQLite | Local retrieval index |
| cryptography | Security and encryption |

### Frontend

- HTML5 and CSS3.
- Vanilla JavaScript with ES6 modules.
- Self-hosted `pdf-lib`.
- Self-hosted `JSZip`.
- HTML5 Canvas.
- 14 bundled open-source TTF fonts.
- Responsive light and dark themes.

### Application Architecture

- Modular frontend and backend.
- Strict Content Security Policy.
- No inline JavaScript.
- No inline event handlers.
- Self-hosted browser dependencies.

---

## Security & Privacy

Bahubali uses a hybrid processing architecture.

| Operation | Processing |
|---|---|
| Core browser tools | Local browser execution |
| Heavy document operations | Isolated backend processing |
| Neural OCR | Backend processing |
| Gemini AI | External API, when triggered |
| PDF translation | External MyMemory API |

### Data Protection

- UUID-based isolated temporary directories.
- Automatic server-side cleanup within one hour.
- Immediate deletion option.
- File extension and magic-byte validation.
- Executable file blocking.
- ZIP decompression safeguards.
- HTML sanitization.
- Path traversal protection.
- JavaScript URL blocking.
- Server-side API key management.

### File Processing Limits

| Resource | Limit |
|---|---:|
| Individual file | 50 MB |
| Batch upload | 100 MB |
| Files per batch | 30 |
| OCR passes per run | 50 |

---

## Installation

### Requirements

- Python 3.12
- pip
- Git

### Setup

```bash
git clone YOUR_REPOSITORY_URL
cd bahubali

pip install -r requirements.txt
```

### Environment Configuration

Create `.env` in the project root:

```env
GEMINI_API_KEY=your_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

The API key is optional and required only for Gemini-powered functionality.

**Never expose API keys in frontend code or commit `.env` to Git.**

### Run Locally

```bash
python start.py
```

For local HTTPS:

```bash
python start.py --https
```

Access the application:

`http://127.0.0.1:8000`

### Production Build

```bash
python build_prod.py
```

Includes Python and JavaScript syntax validation and production distribution generation.

### Deployment

Deployment configurations are provided for compatible Docker and Python hosting environments.

- Docker
- Render
- Railway
- Hugging Face Spaces
- Coolify

Configure `GEMINI_API_KEY` through your hosting provider's private environment-variable settings.

---

## Project Structure

```text
bahubali/
│
├── backend/
│   ├── app.py
│   ├── config.py
│   ├── pdf_engine.py
│   ├── stream_editor.py
│   ├── fonts.py
│   ├── ocr_engine.py
│   ├── convert_engine.py
│   ├── book_engine.py
│   ├── resume_engine.py
│   ├── rag_engine.py
│   ├── pdf_extras.py
│   ├── security.py
│   └── workflow_engine.py
│
├── frontend/
│   ├── index.html
│   ├── styles.css
│   ├── assets/
│   ├── fonts/
│   ├── vendor/
│   └── js/
│
├── Dockerfile
├── render.yaml
├── build_prod.py
├── requirements.txt
└── start.py
```

---

## Known Limitations

- PDF translation sends extracted text to the MyMemory translation API.
- Gemini-powered functionality transmits relevant text to Google Gemini when triggered.
- Complex Indic and RTL OpenType ligatures in raw PDF content streams may require HarfBuzz for exact glyph shaping.
- Book Maker supports PDF and EPUB 3 exports but does not currently include IDML or CMYK spot-color publishing workflows.

---

## Project Principles

**Privacy** — Minimize unnecessary data transfers and provide control over document processing.

**Performance** — Combine browser-native execution with specialized backend processing.

**Functionality** — Bring document editing, publishing, conversion, and AI assistance into one workspace.

**Accessibility** — Provide a straightforward, responsive experience across desktop and mobile devices.

---

<div align="center">

### BAHUBALI

**One Workspace. Complete Document Productivity.**

*Edit. Convert. Create. Protect.*

</div>