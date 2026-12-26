"""Central configuration and security limits for Bahubali."""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
UPLOAD_ROOT = BASE_DIR / "_ephemeral_uploads"
CERT_DIR = BASE_DIR / "_local_certs"

# Hard privacy & security limits
MAX_FILE_BYTES = 50 * 1024 * 1024          # 50 MB per file
MAX_BATCH_BYTES = 100 * 1024 * 1024        # 100 MB per request/batch
MAX_BATCH_FILES = 30                       # Max files per batch operation
AUTO_DELETE_SECONDS = 3600                 # 1 hour max server retention
CLEANUP_INTERVAL_SECONDS = 60              # Janitor sweeps every 60 seconds
MAX_DECOMPRESSED_BYTES = 150 * 1024 * 1024 # Zip-bomb guard for OOXML/ZIP
MAX_ZIP_ENTRIES = 5000                     # Zip-bomb entry count guard
MAX_PDF_PAGES_RENDER = 60                  # Preview safety cap per call
MAX_OCR_PAGES = 50                         # Max neural OCR passes per job (remaining pages kept verbatim)

# Strictly forbidden extensions (executables / active scripts)
FORBIDDEN_EXTENSIONS = {
    ".exe", ".dll", ".sys", ".bat", ".cmd", ".ps1", ".vbs", ".js",
    ".mjs", ".cjs", ".jar", ".msi", ".scr", ".com", ".pif", ".sh",
    ".bash", ".zsh", ".php", ".py", ".rb", ".pl", ".hta", ".reg",
}

# Allowed input extensions across PDF, Office, text, structured data, and images
ALLOWED_EXTENSIONS = {
    ".pdf",
    ".docx", ".docm", ".rtf",
    ".xlsx", ".xlsm", ".csv", ".tsv", ".json",
    ".pptx", ".pptm",
    ".txt", ".md", ".markdown", ".html", ".htm", ".log",
    ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".ico",
    ".zip",
}

IMAGE_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".ico",
}

SPREADSHEET_EXTENSIONS = {".xlsx", ".xlsm", ".csv", ".tsv", ".json"}
DOCUMENT_EXTENSIONS = {".docx", ".docm", ".rtf", ".txt", ".md", ".markdown", ".html", ".htm", ".log"}
PRESENTATION_EXTENSIONS = {".pptx", ".pptm"}

# Ensure runtime directories exist
UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
CERT_DIR.mkdir(parents=True, exist_ok=True)
