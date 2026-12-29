/* Complete Bahubali Tool Catalog — covers every single feature from all 7 PDF suites
 * plus extra universal format & image converters. Every tool maps to a real working handler. */

window.FOLIOLAB_CATEGORIES = [
  { id: "all", label: "All Tools" },
  { id: "organize", label: "Organize PDF" },
  { id: "optimize", label: "Optimize PDF" },
  { id: "to-pdf", label: "Convert to PDF" },
  { id: "from-pdf", label: "Convert from PDF" },
  { id: "edit", label: "Edit PDF" },
  { id: "security", label: "PDF Security" },
  { id: "intelligence", label: "PDF Intelligence" },
  { id: "more", label: "More" },
];

// Exact 7-column mega-menu matching all core PDF suites
window.FOLIOLAB_MEGAMENU = [
  { heading: "ORGANIZE PDF", ids: ["merge", "split", "remove-pages", "extract-pages", "organize", "scan-to-pdf"] },
  { heading: "OPTIMIZE PDF", ids: ["compress", "repair", "ocr"] },
  { heading: "CONVERT TO PDF", ids: ["jpg-to-pdf", "word-to-pdf", "powerpoint-to-pdf", "excel-to-pdf", "html-to-pdf"] },
  { heading: "CONVERT FROM PDF", ids: ["pdf-to-jpg", "pdf-to-word", "pdf-to-pptx", "pdf-to-excel", "pdfa"] },
  { heading: "EDIT PDF", ids: ["rotate", "page-numbers", "watermark", "crop", "edit", "forms", "book-maker"] },
  { heading: "PDF SECURITY", ids: ["unlock", "protect", "sign", "redact", "compare"] },
  { heading: "PDF INTELLIGENCE", ids: ["rag-doc-assistant", "summarize", "translate", "pdf-to-md"] },
];

window.FOLIOLAB_TOOLS = [
  // ---- ORGANIZE PDF ----
  { id: "merge", title: "Merge PDF", category: "organize", icon: "⊕", mode: "browser", accept: ".pdf", multiple: true, desc: "Combine multiple PDFs into one.", keywords: "combine join concat pdf" },
  { id: "split", title: "Split PDF", category: "organize", icon: "⧄", mode: "browser", accept: ".pdf", multiple: false, desc: "Split a PDF by range or every page.", keywords: "split divide range burst" },
  { id: "remove-pages", title: "Remove pages", category: "organize", icon: "✕", mode: "browser", accept: ".pdf", multiple: false, desc: "Delete specific pages from a PDF.", keywords: "remove delete drop pages" },
  { id: "extract-pages", title: "Extract pages", category: "organize", icon: "↗", mode: "browser", accept: ".pdf", multiple: false, desc: "Save chosen pages as a new PDF.", keywords: "extract pull select pages" },
  { id: "organize", title: "Organize PDF", category: "organize", icon: "⊞", mode: "server", accept: ".pdf", multiple: false, desc: "Reorder, rotate, duplicate, or delete pages.", keywords: "reorder rearrange sort blank" },
  { id: "scan-to-pdf", title: "Scan to PDF", category: "organize", icon: "◫", mode: "server", accept: ".png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff", multiple: true, desc: "Clean up document photos and save as PDF.", keywords: "scan camera mobile deskew receipt" },

  // ---- OPTIMIZE PDF ----
  { id: "compress", title: "Compress PDF", category: "optimize", icon: "⇕", mode: "server", accept: ".pdf", multiple: true, desc: "Reduce PDF file size cleanly.", keywords: "compress shrink reduce size optimize" },
  { id: "repair", title: "Repair PDF", category: "optimize", icon: "🛠", mode: "server", accept: ".pdf", multiple: false, desc: "Recover readable pages from damaged PDFs.", keywords: "repair fix corrupt damaged" },
  { id: "ocr", title: "OCR PDF", category: "optimize", icon: "⌕", mode: "server", accept: ".pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff", multiple: false, desc: "Make scanned PDFs and photos searchable.", keywords: "ocr scan searchable text recognize" },

  // ---- CONVERT TO PDF ----
  { id: "jpg-to-pdf", title: "JPG to PDF", category: "to-pdf", icon: "▣", mode: "browser", accept: ".png,.jpg,.jpeg,.webp,.bmp,.gif", multiple: true, desc: "Turn JPG, PNG, or WebP images into PDF.", keywords: "jpg png webp image to pdf photo" },
  { id: "word-to-pdf", title: "WORD to PDF", category: "to-pdf", icon: "W", mode: "server", accept: ".docx,.docm,.rtf,.txt", multiple: true, desc: "Convert Word (.docx) documents to PDF.", keywords: "word docx to pdf" },
  { id: "powerpoint-to-pdf", title: "POWERPOINT to PDF", category: "to-pdf", icon: "P", mode: "server", accept: ".pptx,.pptm", multiple: true, desc: "Convert PowerPoint (.pptx) slides to PDF.", keywords: "powerpoint pptx ppt to pdf" },
  { id: "excel-to-pdf", title: "EXCEL to PDF", category: "to-pdf", icon: "X", mode: "server", accept: ".xlsx,.xlsm,.csv,.tsv,.json", multiple: true, desc: "Convert Excel (.xlsx) or CSV sheets to PDF.", keywords: "excel xlsx csv to pdf spreadsheet" },
  { id: "html-to-pdf", title: "HTML to PDF", category: "to-pdf", icon: "</>", mode: "server", accept: ".html,.htm", multiple: false, desc: "Upload an HTML file or paste code to PDF.", keywords: "html code markup to pdf" },

  // ---- CONVERT FROM PDF ----
  { id: "pdf-to-jpg", title: "PDF to JPG", category: "from-pdf", icon: "▤", mode: "server", accept: ".pdf", multiple: true, desc: "Export pages as JPG, PNG, WebP, or TIFF.", keywords: "pdf to jpg png webp tiff cbz images" },
  { id: "pdf-to-word", title: "PDF to WORD", category: "from-pdf", icon: "W", mode: "server", accept: ".pdf", multiple: true, desc: "Convert PDF into editable .docx Word file.", keywords: "pdf to word docx doc" },
  { id: "pdf-to-pptx", title: "PDF to POWERPOINT", category: "from-pdf", icon: "P", mode: "server", accept: ".pdf", multiple: true, desc: "Turn PDF pages into .pptx slides.", keywords: "pdf to ppt pptx powerpoint slides" },
  { id: "pdf-to-excel", title: "PDF to EXCEL", category: "from-pdf", icon: "X", mode: "server", accept: ".pdf", multiple: true, desc: "Extract PDF tables into .xlsx or .csv.", keywords: "pdf to excel xlsx csv table data" },
  { id: "pdfa", title: "PDF to PDF/A", category: "from-pdf", icon: "A", mode: "server", accept: ".pdf", multiple: true, desc: "Convert PDF for long-term archiving.", keywords: "pdfa archive iso" },

  // ---- EDIT PDF ----
  { id: "rotate", title: "Rotate PDF", category: "edit", icon: "↻", mode: "browser", accept: ".pdf", multiple: false, desc: "Rotate pages by 90°, 180°, or 270°.", keywords: "rotate turn orientation" },
  { id: "page-numbers", title: "Add page numbers", category: "edit", icon: "#", mode: "server", accept: ".pdf", multiple: false, desc: "Insert custom page numbers on pages.", keywords: "number pagination header footer" },
  { id: "watermark", title: "Add watermark", category: "edit", icon: "◈", mode: "server", accept: ".pdf", multiple: false, desc: "Stamp text or logo overlays on pages.", keywords: "watermark stamp logo confidential" },
  { id: "crop", title: "Crop PDF", category: "edit", icon: "⬚", mode: "server", accept: ".pdf", multiple: false, desc: "Trim margins from one or all pages.", keywords: "crop trim margin cut" },
  { id: "edit", title: "Edit PDF", category: "edit", icon: "✎", mode: "server", accept: ".pdf", multiple: false, desc: "Edit text directly like Microsoft Word.", keywords: "edit word ms text editor direct replace" },
  { id: "forms", title: "PDF Forms", category: "edit", icon: "☑", mode: "server", accept: ".pdf", multiple: false, desc: "Fill or create interactive form fields.", keywords: "form fillable checkbox dropdown" },

  // ---- PDF SECURITY ----
  { id: "unlock", title: "Unlock PDF", category: "security", icon: "🔓", mode: "server", accept: ".pdf", multiple: false, desc: "Remove password security from a PDF.", keywords: "decrypt unlock remove password" },
  { id: "protect", title: "Protect PDF", category: "security", icon: "🔒", mode: "server", accept: ".pdf", multiple: false, desc: "Encrypt PDF with an AES-256 password.", keywords: "encrypt lock password secure" },
  { id: "sign", title: "Sign PDF", category: "security", icon: "✒", mode: "server", accept: ".pdf", multiple: false, desc: "Draw, type, or upload a signature onto PDF.", keywords: "sign signature esign stamp" },
  { id: "redact", title: "Redact PDF", category: "security", icon: "█", mode: "server", isRedact: true, accept: ".pdf", multiple: false, desc: "Permanently remove text, images & metadata.", keywords: "redact black out pii ssn email remove" },
  { id: "compare", title: "Compare PDF", category: "security", icon: "∥", mode: "server", accept: ".pdf", multiple: false, desc: "Spot text and visual differences side by side.", keywords: "compare diff version changes" },

  // ---- PDF INTELLIGENCE ----
  { id: "rag-doc-assistant", title: "RAG Document Assistant", category: "intelligence", icon: "?", mode: "server", accept: ".pdf,.docx,.docm,.xlsx,.xlsm,.csv,.tsv,.pptx,.pptm,.txt,.md,.markdown,.html,.htm,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff", multiple: false, desc: "Upload documents, ask questions, and get AI-powered answers grounded in your files.", cta: "Chat with Documents", keywords: "rag document assistant katappa ai chat pdf ocr gemini grounded questions" },
  { id: "summarize", title: "AI Summarizer", category: "intelligence", icon: "≡", mode: "server", accept: ".pdf", multiple: false, desc: "Local extractive summary, keywords & PII scan.", keywords: "summarize ai summary key points" },
  { id: "translate", title: "Translate PDF", category: "intelligence", icon: "文", mode: "server", accept: ".pdf", multiple: false, desc: "Translate PDF text into 16 languages.", keywords: "translate language spanish french hindi tamil arabic chinese" },
  { id: "pdf-to-md", title: "PDF to Markdown", category: "intelligence", icon: "M", mode: "server", accept: ".pdf", multiple: true, desc: "Convert PDFs to clean Markdown (.md).", keywords: "pdf to markdown md llm notes" },

  // ---- EXTRA UNIVERSAL & UTILITY TOOLS ----
  { id: "alternate-mix", title: "Alternate & Mix PDF", category: "more", icon: "⇅", mode: "server", accept: ".pdf", multiple: false, desc: "Interleave front & back scan PDFs.", keywords: "alternate mix interleave front back scan" },
  { id: "split-half", title: "Split PDF in Half", category: "more", icon: "◫", mode: "server", accept: ".pdf", multiple: false, desc: "Cut 2-page spread scans into single pages.", keywords: "split half cut book scan vertical horizontal" },
  { id: "split-size", title: "Split by Size", category: "more", icon: "▤", mode: "server", accept: ".pdf", multiple: false, desc: "Split a large PDF into chunks under N MB.", keywords: "split size mb limit chunk" },
  { id: "split-text", title: "Split by Text", category: "more", icon: "¶", mode: "server", accept: ".pdf", multiple: false, desc: "Start a new PDF wherever a keyword appears.", keywords: "split text keyword heading" },
  { id: "split-bookmarks", title: "Split by Bookmarks", category: "more", icon: "🔖", mode: "server", accept: ".pdf", multiple: false, desc: "Split a PDF by top-level chapters/TOC.", keywords: "split bookmarks chapters toc" },
  { id: "flip", title: "Flip PDF", category: "more", icon: "⇄", mode: "server", accept: ".pdf", multiple: false, desc: "Mirror pages horizontally or vertically.", keywords: "flip mirror horizontal vertical" },
  { id: "reverse-dup", title: "Reverse / Duplicate", category: "more", icon: "⇄", mode: "server", accept: ".pdf", multiple: false, desc: "Reverse page order or duplicate each page.", keywords: "reverse duplicate pages order" },
  { id: "n-up", title: "N-up (Pages/Sheet)", category: "more", icon: "⊞", mode: "server", accept: ".pdf", multiple: false, desc: "Place 2, 4, 6, or 9 pages per sheet.", keywords: "nup n-up multiple pages per sheet print" },
  { id: "booklet", title: "Booklet Maker", category: "more", icon: "📖", mode: "server", accept: ".pdf", multiple: false, desc: "Impose pages for double-sided booklet folding.", keywords: "booklet saddle stitch duplex fold print" },
  { id: "book-maker", title: "Book Maker", category: "edit", icon: "B", mode: "server", accept: "", multiple: false, desc: "Book layout studio: spreads, master pages, TOC, crop marks & EPUB.", keywords: "book maker novel ebook epub layout spreads master pages trim bleed crop marks toc chapters publishing" },
  { id: "resize-pages", title: "Resize & Margins", category: "more", icon: "⤢", mode: "server", accept: ".pdf", multiple: false, desc: "Resize to A4, Letter, A3, A5 or add margins.", keywords: "resize scale paper size margins padding" },
  { id: "bates", title: "Bates Numbering", category: "more", icon: "№", mode: "server", accept: ".pdf", multiple: false, desc: "Stamp sequential legal Bates numbers.", keywords: "bates numbering legal stamp exhibit" },
  { id: "headers-footers", title: "Headers & Footers", category: "more", icon: "☰", mode: "server", accept: ".pdf", multiple: false, desc: "Add custom headers and footers with date/page.", keywords: "header footer date page" },
  { id: "invert-colors", title: "Invert / Dark Mode PDF", category: "more", icon: "◑", mode: "server", accept: ".pdf", multiple: false, desc: "Convert PDF to dark, sepia, or high-contrast.", keywords: "invert dark mode sepia high contrast colors" },
  { id: "create-pdf", title: "Create PDF", category: "more", icon: "＋", mode: "server", accept: "", multiple: false, desc: "Write a formatted document and export PDF/DOCX.", keywords: "create new blank write rich text pdf" },
  { id: "invoice-maker", title: "Invoice Generator", category: "more", icon: "₹", mode: "server", accept: "", multiple: false, desc: "Build clean GST/tax invoices and export PDF.", keywords: "invoice gst bill receipt generator" },
  { id: "pdf-to-epub", title: "PDF to EPUB", category: "more", icon: "📚", mode: "server", accept: ".pdf", multiple: false, desc: "Convert PDFs into EPUB e-book files.", keywords: "pdf to epub ebook reader" },
  { id: "extract-images", title: "Extract PDF Images", category: "more", icon: "🖼", mode: "server", accept: ".pdf", multiple: false, desc: "Pull all embedded images into a ZIP.", keywords: "extract images photos zip" },
  { id: "extract-text", title: "Extract Text", category: "more", icon: "T", mode: "server", accept: ".pdf", multiple: false, desc: "Export all text from a PDF as .txt.", keywords: "extract text txt copy plain" },
  { id: "extract-attachments", title: "Extract Attachments", category: "more", icon: "📎", mode: "server", accept: ".pdf", multiple: false, desc: "Download embedded files from inside a PDF.", keywords: "extract attachments embedded files" },
  { id: "privacy-scanner", title: "Inspect & Privacy Scan", category: "more", icon: "🛡", mode: "server", accept: ".pdf", multiple: false, desc: "Audit PII, fake redactions, fonts, size & risks.", keywords: "privacy risk scanner size analyzer fonts inspector redaction checker" },
  { id: "edit-metadata", title: "Edit Metadata", category: "more", icon: "ℹ", mode: "server", accept: ".pdf", multiple: false, desc: "Edit Title/Author/Subject or scrub all metadata.", keywords: "edit metadata title author subject clean scrub" },
  { id: "auto-redact-pii", title: "Auto-Redact PII", category: "more", icon: "⊘", mode: "server", isRedact: true, accept: ".pdf", multiple: false, desc: "One-click permanent removal of emails, phones & SSNs.", keywords: "auto redact pii email phone ssn card iban" },
  { id: "pdf-chat", title: "Ask PDF (Local Search)", category: "more", icon: "?", mode: "server", accept: ".pdf", multiple: false, desc: "Search and quote matching passages with page numbers.", keywords: "chat ask question search pdf local" },
  { id: "pdf-viewer", title: "PDF Viewer & Slides", category: "more", icon: "👁", mode: "server", accept: ".pdf", multiple: false, desc: "View PDFs page by page or present fullscreen.", keywords: "viewer presentation slides fullscreen read" },
  { id: "change-password", title: "Change Password", category: "more", icon: "🔑", mode: "server", accept: ".pdf", multiple: false, desc: "Update PDF password and print/copy permissions.", keywords: "change password permissions restrict" },
  { id: "universal-convert", title: "Format Converter", category: "more", icon: "⇄", mode: "server", accept: ".pdf,.docx,.docm,.xlsx,.xlsm,.csv,.tsv,.json,.pptx,.pptm,.md,.markdown,.html,.htm,.txt,.log,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.gif,.ico", multiple: true, desc: "Convert any supported document, data, or image.", keywords: "convert format any csv json md" },
  { id: "image-convert", title: "Image Converter", category: "more", icon: "✦", mode: "browser", accept: ".png,.jpg,.jpeg,.webp,.bmp,.gif", multiple: true, desc: "Convert, resize, and strip EXIF from images.", keywords: "image convert resize webp jpg png exif" },
  { id: "flatten", title: "Flatten PDF", category: "more", icon: "▤", mode: "server", accept: ".pdf", multiple: true, desc: "Make forms and annotations static.", keywords: "flatten bake static form" },
  { id: "grayscale", title: "Grayscale PDF", category: "more", icon: "◐", mode: "server", accept: ".pdf", multiple: true, desc: "Convert color pages to black & white.", keywords: "grayscale bw monochrome" },
  { id: "rasterize", title: "Rasterize PDF", category: "more", icon: "▦", mode: "server", accept: ".pdf", multiple: true, desc: "Turn pages into flat image pixels.", keywords: "rasterize image non-selectable" },
  { id: "clean-metadata", title: "Clean Metadata", category: "more", icon: "🧹", mode: "server", accept: ".pdf", multiple: false, desc: "Scrub hidden metadata, files & scripts.", keywords: "metadata clean scrub sanitize" },
  { id: "pdf-target-size", title: "Compress to Target KB", category: "optimize", icon: "⇕", mode: "server", accept: ".pdf", multiple: false, desc: "Shrink a PDF to an exact KB/MB limit.", keywords: "compress target size 200kb 500kb 1mb 2mb" },
  { id: "pdf-long-image", title: "PDF to Long Image", category: "from-pdf", icon: "▤", mode: "server", accept: ".pdf", multiple: false, desc: "Stitch PDF pages vertically into one image.", keywords: "long image vertical stitch scroll png jpg" },
  { id: "word-to-excel", title: "Word to Excel", category: "more", icon: "X", mode: "server", accept: ".docx,.docm", multiple: false, desc: "Extract tables from Word into .xlsx.", keywords: "word docx to excel xlsx tables" },
  { id: "excel-to-word", title: "Excel to Word", category: "more", icon: "W", mode: "server", accept: ".xlsx,.xlsm,.csv,.tsv", multiple: false, desc: "Convert spreadsheets into Word tables.", keywords: "excel xlsx csv to word docx" },
  { id: "office-clean", title: "Clean Office Metadata", category: "security", icon: "🧹", mode: "server", accept: ".docx,.xlsx,.pptx", multiple: false, desc: "Scrub author, comments & history from Office files.", keywords: "office metadata docx xlsx pptx comments clean" },
  { id: "resume-builder", title: "Resume Builder", category: "more", icon: "📄", mode: "server", accept: "", multiple: false, desc: "Resume studio: 12 templates, ATS check, Gemini optimization, JSON/MD/PDF export.", keywords: "resume cv builder ats templates career pdf json markdown" },
  { id: "image-studio", title: "Image Effects Studio", category: "more", icon: "✦", mode: "browser", accept: "", multiple: false, desc: "20+ filters, watermark, border, palette & export.", keywords: "image effects filters grayscale sepia duotone sketch emboss blur sharpen palette watermark border" },
  { id: "text-lab", title: "Text Lab", category: "more", icon: "T", mode: "browser", accept: "", multiple: false, desc: "24 text transforms: case, sort, extract, encode.", keywords: "text case counter sort dedupe slug extract email url base64 rot13 binary frequency" },
  { id: "dev-lab", title: "Data & Dev Lab", category: "more", icon: "</>", mode: "browser", accept: "", multiple: false, desc: "JSON/CSV, Regex, Hash, UUID, JWT, Time & Email.", keywords: "json csv regex hash sha256 uuid jwt url timestamp base email header spf dkim dmarc" },
  { id: "security-lab", title: "Password & Secret Lab", category: "security", icon: "🔑", mode: "browser", accept: "", multiple: false, desc: "Generate strong passwords & scan for leaked keys.", keywords: "password generator strength secret api key scanner" },
  { id: "design-lab", title: "Design & Color Lab", category: "more", icon: "◈", mode: "browser", accept: "", multiple: false, desc: "WCAG contrast checker & CSS gradient builder.", keywords: "color contrast wcag gradient css design" },
  { id: "utilities-lab", title: "Units & Finance Lab", category: "more", icon: "∑", mode: "browser", accept: "", multiple: false, desc: "Unit converter & loan EMI calculator.", keywords: "unit converter emi loan finance calculator" },
  { id: "workflow", title: "Workflows", category: "more", icon: "⛓", mode: "server", accept: ".pdf", multiple: false, desc: "Chain multiple PDF steps into one run.", keywords: "workflow automate chain pipeline" },
];

window.FORMAT_TARGETS = {
  pdf: ["docx", "xlsx", "pptx", "md", "html", "txt", "csv", "json", "png", "jpg", "webp", "cbz", "pdfa"],
  docx: ["pdf", "md", "txt", "html"],
  docm: ["pdf", "md", "txt", "html"],
  xlsx: ["pdf", "csv", "tsv", "json", "md", "html"],
  xlsm: ["pdf", "csv", "tsv", "json", "md", "html"],
  csv: ["pdf", "xlsx", "tsv", "json", "md", "html"],
  tsv: ["pdf", "xlsx", "csv", "json", "md", "html"],
  json: ["pdf", "xlsx", "csv", "tsv", "md", "html"],
  pptx: ["pdf", "md", "txt", "html", "png", "jpg"],
  pptm: ["pdf", "md", "txt", "html", "png", "jpg"],
  md: ["pdf", "docx", "html", "txt"],
  markdown: ["pdf", "docx", "html", "txt"],
  html: ["pdf", "docx", "md", "txt"],
  htm: ["pdf", "docx", "md", "txt"],
  txt: ["pdf", "docx", "md", "html"],
  log: ["pdf", "html", "md"],
  png: ["pdf", "jpg", "webp", "bmp", "tiff", "gif", "ico"],
  jpg: ["pdf", "png", "webp", "bmp", "tiff", "gif", "ico"],
  jpeg: ["pdf", "png", "webp", "bmp", "tiff", "gif", "ico"],
  webp: ["pdf", "png", "jpg", "bmp", "tiff", "gif", "ico"],
  bmp: ["pdf", "png", "jpg", "webp", "tiff", "gif", "ico"],
  tif: ["pdf", "png", "jpg", "webp", "bmp", "gif"],
  tiff: ["pdf", "png", "jpg", "webp", "bmp", "gif"],
  gif: ["pdf", "png", "jpg", "webp", "bmp"],
  ico: ["pdf", "png", "jpg", "webp"],
};

window.getDonutRingsForFiles = function (files) {
  if (!files || !files.length) return [[], []];
  const exts = [...new Set(files.map((f) => (f.name.split(".").pop() || "").toLowerCase()))];
  const allPdf = exts.every((e) => e === "pdf");
  const allImg = exts.every((e) => ["png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff", "ico"].includes(e));

  if (allPdf && files.length > 1) {
    return [
      [
        { label: "Merge PDF", sub: "Local", action: "tool", toolId: "merge" },
        { label: "Compress", sub: "Batch", action: "tool", toolId: "compress" },
        { label: "→ WORD", sub: "DOCX", action: "convert", target: "docx" },
        { label: "→ JPG", sub: "ZIP", action: "convert", target: "jpg" },
        { label: "Grayscale", sub: "Batch", action: "tool", toolId: "grayscale" },
        { label: "Compare 2", sub: "Diff", action: "tool", toolId: "compare" },
      ],
      [
        { label: "Flatten", sub: "Batch", action: "tool", toolId: "flatten" },
        { label: "→ MD", sub: "Markdown", action: "convert", target: "md" },
        { label: "→ EXCEL", sub: "XLSX", action: "convert", target: "xlsx" },
        { label: "PDF/A", sub: "Archive", action: "convert", target: "pdfa" },
        { label: "Rasterize", sub: "Pixels", action: "tool", toolId: "rasterize" },
        { label: "All Formats", sub: "Convert", action: "tool", toolId: "universal-convert" },
      ],
    ];
  }

  if (allPdf) {
    return [
      [
        { label: "Edit PDF", sub: "Word-style", action: "tool", toolId: "edit" },
        { label: "Redact", sub: "Permanent", action: "tool", toolId: "redact", isRedact: true },
        { label: "Sign PDF", sub: "Signature", action: "tool", toolId: "sign" },
        { label: "OCR PDF", sub: "Searchable", action: "tool", toolId: "ocr" },
        { label: "Compress", sub: "Smaller", action: "tool", toolId: "compress" },
        { label: "Split", sub: "Local", action: "tool", toolId: "split" },
        { label: "→ WORD", sub: "DOCX", action: "convert", target: "docx" },
        { label: "Translate", sub: "16 langs", action: "tool", toolId: "translate" },
      ],
      [
        { label: "→ EXCEL", sub: "Tables", action: "convert", target: "xlsx" },
        { label: "→ PPTX", sub: "Slides", action: "convert", target: "pptx" },
        { label: "→ JPG", sub: "Images", action: "convert", target: "jpg" },
        { label: "→ MD", sub: "Markdown", action: "convert", target: "md" },
        { label: "Watermark", sub: "Stamp", action: "tool", toolId: "watermark" },
        { label: "Protect", sub: "Password", action: "tool", toolId: "protect" },
        { label: "Remove Pgs", sub: "Local", action: "tool", toolId: "remove-pages" },
        { label: "Extract Pgs", sub: "Local", action: "tool", toolId: "extract-pages" },
      ],
    ];
  }

  if (allImg) {
    return [
      [
        { label: "JPG → PDF", sub: "Local", action: "tool", toolId: "jpg-to-pdf" },
        { label: "Scan PDF", sub: "Enhance", action: "tool", toolId: "scan-to-pdf" },
        { label: "→ WEBP", sub: "Compact", action: "convert", target: "webp" },
        { label: "→ PNG", sub: "Lossless", action: "convert", target: "png" },
        { label: "→ JPG", sub: "Photo", action: "convert", target: "jpg" },
        { label: "OCR Text", sub: "Searchable", action: "tool", toolId: "ocr" },
      ],
      [
        { label: "→ TIFF", sub: "Print", action: "convert", target: "tiff" },
        { label: "→ BMP", sub: "Raw", action: "convert", target: "bmp" },
        { label: "→ ICO", sub: "Icon", action: "convert", target: "ico" },
        { label: "Img Studio", sub: "Resize", action: "tool", toolId: "image-convert" },
      ],
    ];
  }

  const firstExt = exts[0] || "";
  const targets = window.FORMAT_TARGETS[firstExt] || ["pdf"];
  const r1 = targets.slice(0, 6).map((t) => ({ label: `→ ${t.toUpperCase()}`, sub: "Convert", action: "convert", target: t }));
  const r2 = [...targets.slice(6).map((t) => ({ label: `→ ${t.toUpperCase()}`, sub: "Convert", action: "convert", target: t })), { label: "Converter", sub: "Options", action: "tool", toolId: "universal-convert" }];
  return [r1, r2.length ? r2 : r1];
};
