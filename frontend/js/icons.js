/* Crisp custom SVG logo icons for every Bahubali tool (zero emoji, zero single-letter placeholders). */

window.TOOL_LOGOS = {
  // Helper builds a crisp 24x24 inline SVG with uniform stroke geometry
  _svg(body, viewBox = "0 0 24 24") {
    return `<svg viewBox="${viewBox}" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  },

  // Colored badge theme per tool ID / category so every tool looks distinct & unmistakable
  palette(tool) {
    const id = tool.id;
    if (tool.isRedact || id === "redact" || id === "auto-redact-pii") return { bg: "#FEE2E2", fg: "#DC2626" };
    if (["merge", "split", "remove-pages", "extract-pages", "organize", "scan-to-pdf", "alternate-mix", "split-half", "split-size", "split-text", "split-bookmarks", "flip", "reverse-dup"].includes(id)) return { bg: "#FEE2E2", fg: "#DC2626" };
    if (["compress", "repair", "ocr", "flatten", "grayscale", "rasterize"].includes(id)) return { bg: "#DCFCE7", fg: "#15803D" };
    if (["word-to-pdf", "pdf-to-word"].includes(id)) return { bg: "#DBEAFE", fg: "#1D4ED8" };
    if (["excel-to-pdf", "pdf-to-excel", "invoice-maker"].includes(id)) return { bg: "#DCFCE7", fg: "#15803D" };
    if (["powerpoint-to-pdf", "pdf-to-pptx", "pdf-viewer"].includes(id)) return { bg: "#FFEDD5", fg: "#C2410C" };
    if (["jpg-to-pdf", "pdf-to-jpg", "extract-images", "image-convert"].includes(id)) return { bg: "#FEF3C7", fg: "#B45309" };
    if (["html-to-pdf", "pdf-to-md", "pdf-to-epub", "extract-text"].includes(id)) return { bg: "#EDE9FE", fg: "#6D28D9" };
    if (["unlock", "protect", "sign", "compare", "change-password", "privacy-scanner", "clean-metadata", "edit-metadata"].includes(id)) return { bg: "#E0E7FF", fg: "#4338CA" };
    if (["summarize", "translate", "pdf-chat", "rag-doc-assistant"].includes(id)) return { bg: "#F3E8FF", fg: "#7E22CE" };
    if (id === "book-maker") return { bg: "#FEF3C7", fg: "#781F27" };
    return { bg: "#EEF2FF", fg: "#4F46E5" };
  },

  svg(id, size = 22) {
    const map = {
      // ---- ORGANIZE ----
      "merge": `<rect x="3" y="4" width="8" height="10" rx="1.5"/><rect x="13" y="10" width="8" height="10" rx="1.5"/><path d="M11 9h2m-1-1v2"/><path d="M7 18h4m-2-2 2 2-2 2"/>`,
      "split": `<rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/><path d="M12 3v18" stroke-dasharray="2 2"/>`,
      "remove-pages": `<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="m10 12 4 4m0-4-4 4"/>`,
      "extract-pages": `<path d="M6 3h8l4 4v14H6z"/><path d="M14 14h6m-2-2 2 2-2 2"/>`,
      "organize": `<rect x="3" y="3" width="7" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="8" rx="1.5"/><rect x="3" y="13" width="7" height="8" rx="1.5"/><rect x="14" y="13" width="7" height="8" rx="1.5"/>`,
      "scan-to-pdf": `<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><rect x="8" y="8" width="8" height="8" rx="1"/><path d="M6 12h12"/>`,
      "alternate-mix": `<path d="M4 7h12m-3-3 3 3-3 3"/><path d="M20 17H8m3-3-3 3 3 3"/>`,
      "split-half": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 2v20" stroke-dasharray="2.5 2"/>`,
      "split-size": `<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M9 6v12m6-12v12"/><path d="M7 10h0M12 10h0M17 10h0"/>`,
      "split-text": `<path d="M5 6h14M5 12h8M5 18h14"/><path d="M16 10v4m-2-2h4"/>`,
      "split-bookmarks": `<path d="M6 3h12v18l-6-4-6 4V3z"/><path d="M9 8h6"/>`,
      "flip": `<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M3 8v8l6-4-6-4z"/><path d="M21 8v8l-6-4 6-4z"/>`,
      "reverse-dup": `<path d="M4 9h13l-3-3M20 15H7l3 3"/>`,
      "n-up": `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h18"/>`,
      "booklet": `<path d="M2 5c3-1 6-1 10 1 4-2 7-2 10-1v13c-3-1-6-1-10 1-4-2-7-2-10-1V5z"/><path d="M12 6v13"/>`,
      "book-maker": `<path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2V4z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8V4z"/><path d="M5 8h4M5 11h4M15 8h4M15 11h4"/>`,
      "resize-pages": `<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 16 16 8m-4 0h4v4"/>`,

      // ---- OPTIMIZE ----
      "compress": `<path d="M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6"/>`,
      "repair": `<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5 2.5-2.5z"/>`,
      "ocr": `<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 16l4-8 4 8M9.5 13h5"/>`,
      "flatten": `<path d="M4 8l8-4 8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/>`,
      "grayscale": `<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" opacity="0.85"/>`,
      "rasterize": `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>`,
      "invert-colors": `<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18" fill="currentColor" opacity="0.85"/>`,

      // ---- CONVERT TO / FROM PDF ----
      "jpg-to-pdf": `<rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 14 4-3 3 2 3-3 4 4"/><path d="M17 18h4m-2-2 2 2-2 2"/>`,
      "pdf-to-jpg": `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="m21 15-5-4-5 5-3-2-5 4"/>`,
      "word-to-pdf": `<path d="M4 4h11l5 5v11H4z"/><path d="M7 11l1.5 6 2-4 2 4L14 11"/>`,
      "pdf-to-word": `<path d="M4 4h11l5 5v11H4z"/><path d="M7.5 11l1.3 6L10.5 13l1.7 4 1.3-6"/>`,
      "powerpoint-to-pdf": `<path d="M4 4h11l5 5v11H4z"/><path d="M9 17v-7h3a2.2 2.2 0 1 1 0 4.4H9"/>`,
      "pdf-to-pptx": `<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/><path d="M9 10h6"/>`,
      "excel-to-pdf": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M15 9v11M3 14h18"/>`,
      "pdf-to-excel": `<path d="M4 4h16v16H4z"/><path d="M4 10h16M4 15h16M10 4v16"/>`,
      "html-to-pdf": `<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>`,
      "pdf-to-md": `<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 15V9l3 3.5L12 9v6M17 9v6m-2-2 2 2 2-2"/>`,
      "pdf-to-epub": `<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H19v19H6.5A2.5 2.5 0 0 1 4 18.5v-14z"/><path d="M8 7h7M8 11h7M8 15h4"/>`,
      "pdfa": `<path d="M4 20h16M6 20V10m4 10V10m4 10V10m4 10V10M3 10l9-6 9 6H3z"/>`,
      "extract-images": `<rect x="3" y="4" width="14" height="13" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 14 4-3 3 2 3-3 4 4"/><path d="M18 16l3 3m0-3-3 3" opacity="0.2"/><path d="M18 18h4m-2-2 2 2-2 2"/>`,
      "extract-text": `<path d="M5 6V4h14v2M12 4v16M9 20h6"/>`,
      "extract-attachments": `<path d="m21 11.5-8.5 8.5a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-2.8-2.8l8.3-8.3"/>`,
      "universal-convert": `<path d="M7 7h11l-3-3M17 17H6l3 3"/><rect x="3" y="10" width="4" height="4" rx="1"/><rect x="17" y="10" width="4" height="4" rx="1"/>`,
      "image-convert": `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 16-5-5-6 6-2-2-5 5"/>`,

      // ---- EDIT ----
      "rotate": `<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>`,
      "page-numbers": `<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>`,
      "bates": `<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 12h4M14 10v4M17 10v4"/>`,
      "headers-footers": `<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M7 7h10M7 17h10" stroke-width="2.5"/><path d="M7 11h10M7 13.5h6" opacity="0.45"/>`,
      "watermark": `<path d="M12 2.5s6.5 7 6.5 11.5a6.5 6.5 0 1 1-13 0C5.5 9.5 12 2.5 12 2.5z"/>`,
      "crop": `<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>`,
      "edit": `<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>`,
      "create-pdf": `<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M12 11v6m-3-3h6"/>`,
      "forms": `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m8 11 2 2 4-4"/><path d="M8 16h8"/>`,
      "invoice-maker": `<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2V3z"/><path d="M9 8h6M9 12h6M9 16h3"/>`,

      // ---- SECURITY ----
      "unlock": `<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/>`,
      "protect": `<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/>`,
      "change-password": `<circle cx="8" cy="12" r="4"/><path d="M12 12h9m-3-2v4m-3-1v3"/>`,
      "sign": `<path d="M3 17c2.5-4 4.5-4 6 0s3.5 1 5-3c1-2.5 2-1.5 3.5 1h3.5"/><path d="M3 20h18"/>`,
      "redact": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 9h12" stroke-width="3.2"/><path d="M6 14h8" stroke-width="3.2"/>`,
      "auto-redact-pii": `<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z"/><path d="m9 12 6 0" stroke-width="2.6"/>`,
      "compare": `<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/><path d="M10 12h4"/>`,
      "privacy-scanner": `<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>`,
      "clean-metadata": `<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/><path d="M10 11v5m4-5v5"/>`,
      "edit-metadata": `<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>`,

      // ---- INTELLIGENCE & MORE ----
      "summarize": `<path d="M4 6h16M4 11h12M4 16h8"/><circle cx="18" cy="16" r="2.5"/>`,
      "translate": `<path d="m4 6 8 0M8 4v2M6 6c0 4 2.5 7 6 8M10 6c0 3-2.5 6-6 8"/><path d="m13 20 3.5-9 3.5 9M14.3 17h4.4"/>`,
      "pdf-chat": `<path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.6-4.8A8 8 0 1 1 21 12z"/><path d="M9 10h6M9 14h4"/>`,
      "rag-doc-assistant": `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/><circle cx="18" cy="18" r="3" fill="currentColor" opacity="0.25"/>`,
      "pdf-viewer": `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
      "workflow": `<circle cx="6" cy="6" r="3"/><circle cx="18" cy="12" r="3"/><circle cx="6" cy="18" r="3"/><path d="M9 6h3a3 3 0 0 1 3 3M9 18h3a3 3 0 0 0 3-3"/>`,
      "pdf-target-size": `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>`,
      "pdf-long-image": `<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M7 9h10M7 15h10"/>`,
      "word-to-excel": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M12 4v16"/>`,
      "excel-to-word": `<path d="M5 3h10l4 4v14H5z"/><path d="M8 11h8M8 15h6"/>`,
      "office-clean": `<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>`,
      "resume-builder": `<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="10" cy="9" r="2"/><path d="M7 14h10M7 17h7"/>`,
      "image-studio": `<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>`,
      "text-lab": `<path d="M4 7V4h16v3M12 4v16M9 20h6"/>`,
      "dev-lab": `<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13 4l-2 16"/>`,
      "security-lab": `<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><path d="M12 15v2"/>`,
      "design-lab": `<path d="M12 3a9 9 0 1 0 9 9c0-1.5-1.2-2-2.5-2H16a2 2 0 0 1-2-2V5.5C14 4.2 13.5 3 12 3z"/><circle cx="8" cy="11" r="1" fill="currentColor"/><circle cx="11" cy="7.5" r="1" fill="currentColor"/>`,
      "utilities-lab": `<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>`,
    };
    const body = map[id] || `<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>`;
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  },
};
