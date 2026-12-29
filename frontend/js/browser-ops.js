/* 100% IN-BROWSER processing engines (ZERO bytes uploaded to server!)
 * Uses self-hosted pdf-lib.min.js, jszip.min.js, and HTML5 Canvas. */

window.BrowserOps = {
  _friendlyError(err, filename = "PDF") {
    const msg = String((err && err.message) || err || "");
    if (/encrypted/i.test(msg)) {
      return `"${filename}" is password-protected. Please unlock it with Unlock PDF first.`;
    }
    if (/invalid pdf|failed to parse|no pdf header|corrupt/i.test(msg)) {
      return `"${filename}" appears corrupted or unreadable. Try Repair PDF first.`;
    }
    return msg || `Could not process "${filename}".`;
  },

  parsePageSpec(spec, total) {
    const raw = (spec || "").trim().toLowerCase();
    if (!raw || raw === "all") return Array.from({ length: total }, (_, i) => i);
    if (raw === "odd") return Array.from({ length: total }, (_, i) => i).filter((i) => (i + 1) % 2 === 1);
    if (raw === "even") return Array.from({ length: total }, (_, i) => i).filter((i) => (i + 1) % 2 === 0);
    if (raw === "reverse") return Array.from({ length: total }, (_, i) => total - 1 - i);
    const out = [];
    for (const part of raw.split(",")) {
      const p = part.trim();
      if (!p) continue;
      if (p.includes("-")) {
        const [as, bs] = p.split("-", 2).map((s) => s.trim());
        const a = as ? parseInt(as, 10) : 1;
        const b = bs ? parseInt(bs, 10) : total;
        if (Number.isNaN(a) || Number.isNaN(b) || a < 1 || b < 1 || a > total || b > total) {
          throw new Error(`Page range "${p}" is out of bounds (1–${total}).`);
        }
        const step = a <= b ? 1 : -1;
        for (let k = a; step > 0 ? k <= b : k >= b; k += step) out.push(k - 1);
      } else {
        const n = parseInt(p, 10);
        if (Number.isNaN(n) || n < 1 || n > total) {
          throw new Error(`Page number "${p}" is out of bounds (1–${total}).`);
        }
        out.push(n - 1);
      }
    }
    if (!out.length) throw new Error("No valid pages specified.");
    return out;
  },

  async mergePDFs(files, onProgress) {
    const { PDFDocument } = window.PDFLib;
    const merged = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      onProgress && onProgress(Math.round((i / files.length) * 90), `Merging ${files[i].name} (${i + 1}/${files.length})…`);
      const bytes = await files[i].arrayBuffer();
      let src;
      try {
        src = await PDFDocument.load(bytes, { ignoreEncryption: false });
      } catch (err) {
        throw new Error(this._friendlyError(err, files[i].name));
      }
      const copied = await merged.copyPages(src, src.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    }
    onProgress && onProgress(95, "Saving merged PDF…");
    const outBytes = await merged.save();
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    return {
      blob: new Blob([outBytes], { type: "application/pdf" }),
      filename: "merged.pdf",
      summary: { pages: merged.getPageCount(), files_merged: files.length, processed_locally: true },
    };
  },

  async rotatePDF(file, angle, pageSpec, onProgress) {
    const { PDFDocument, degrees } = window.PDFLib;
    onProgress && onProgress(25, "Reading PDF locally…");
    const bytes = await file.arrayBuffer();
    let doc;
    try {
      doc = await PDFDocument.load(bytes);
    } catch (err) {
      throw new Error(this._friendlyError(err, file.name));
    }
    const indices = this.parsePageSpec(pageSpec, doc.getPageCount());
    indices.forEach((idx) => {
      const p = doc.getPage(idx);
      const cur = p.getRotation().angle || 0;
      p.setRotation(degrees((cur + angle) % 360));
    });
    onProgress && onProgress(85, "Writing rotated PDF…");
    const outBytes = await doc.save();
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    const stem = file.name.replace(/\.[^.]+$/, "");
    return {
      blob: new Blob([outBytes], { type: "application/pdf" }),
      filename: `${stem}_rotated.pdf`,
      summary: { rotated_pages: indices.length, angle, processed_locally: true },
    };
  },

  async removePagesPDF(file, pageSpec, onProgress) {
    const { PDFDocument } = window.PDFLib;
    onProgress && onProgress(25, "Reading PDF locally…");
    const bytes = await file.arrayBuffer();
    let src;
    try {
      src = await PDFDocument.load(bytes);
    } catch (err) {
      throw new Error(this._friendlyError(err, file.name));
    }
    const total = src.getPageCount();
    const toRemove = new Set(this.parsePageSpec(pageSpec, total));
    const keep = Array.from({ length: total }, (_, i) => i).filter((i) => !toRemove.has(i));
    if (!keep.length) throw new Error("Cannot remove every page — keep at least 1 page.");
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, keep);
    copied.forEach((p) => out.addPage(p));
    onProgress && onProgress(85, "Saving PDF…");
    const outBytes = await out.save();
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    const stem = file.name.replace(/\.[^.]+$/, "");
    return {
      blob: new Blob([outBytes], { type: "application/pdf" }),
      filename: `${stem}_removed.pdf`,
      summary: { removed: toRemove.size, pages_left: keep.length, processed_locally: true },
    };
  },

  async extractPagesPDF(file, pageSpec, onProgress) {
    const { PDFDocument } = window.PDFLib;
    onProgress && onProgress(25, "Reading PDF locally…");
    const bytes = await file.arrayBuffer();
    let src;
    try {
      src = await PDFDocument.load(bytes);
    } catch (err) {
      throw new Error(this._friendlyError(err, file.name));
    }
    const total = src.getPageCount();
    const pick = this.parsePageSpec(pageSpec, total);
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, pick);
    copied.forEach((p) => out.addPage(p));
    onProgress && onProgress(85, "Saving extracted PDF…");
    const outBytes = await out.save();
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    const stem = file.name.replace(/\.[^.]+$/, "");
    return {
      blob: new Blob([outBytes], { type: "application/pdf" }),
      filename: `${stem}_extracted.pdf`,
      summary: { extracted_pages: pick.length, source_pages: total, processed_locally: true },
    };
  },

  async splitPDF(file, mode, rangeSpec, everyN, onProgress) {
    const { PDFDocument } = window.PDFLib;
    onProgress && onProgress(20, "Loading PDF locally…");
    const bytes = await file.arrayBuffer();
    let src;
    try {
      src = await PDFDocument.load(bytes);
    } catch (err) {
      throw new Error(this._friendlyError(err, file.name));
    }
    const total = src.getPageCount();
    const stem = file.name.replace(/\.[^.]+$/, "");
    const groups = [];

    if (mode === "all") {
      for (let i = 0; i < total; i++) groups.push([`page_${i + 1}`, [i]]);
    } else if (mode === "every") {
      const step = Math.max(1, parseInt(everyN, 10) || 1);
      for (let s = 0; s < total; s += step) {
        const end = Math.min(total, s + step);
        groups.push([`p${s + 1}-${end}`, Array.from({ length: end - s }, (_, k) => s + k)]);
      }
    } else {
      if (rangeSpec.includes(";")) {
        rangeSpec.split(";").forEach((grp, idx) => {
          if (grp.trim()) groups.push([`part_${idx + 1}`, this.parsePageSpec(grp, total)]);
        });
      } else {
        groups.push(["extracted", this.parsePageSpec(rangeSpec, total)]);
      }
    }

    if (!groups.length) throw new Error("No valid page groups specified.");

    if (groups.length === 1) {
      const out = await PDFDocument.create();
      const copied = await out.copyPages(src, groups[0][1]);
      copied.forEach((p) => out.addPage(p));
      const outBytes = await out.save();
      onProgress && onProgress(100, "Done (0 bytes uploaded)");
      return {
        blob: new Blob([outBytes], { type: "application/pdf" }),
        filename: `${stem}_${groups[0][0]}.pdf`,
        summary: { files: 1, pages: out.getPageCount(), processed_locally: true },
      };
    }

    const zip = new window.JSZip();
    for (let g = 0; g < groups.length; g++) {
      onProgress && onProgress(Math.round(25 + (g / groups.length) * 65), `Building ${groups[g][0]}.pdf…`);
      const out = await PDFDocument.create();
      const copied = await out.copyPages(src, groups[g][1]);
      copied.forEach((p) => out.addPage(p));
      const outBytes = await out.save();
      zip.file(`${stem}_${groups[g][0]}.pdf`, outBytes);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    return {
      blob: zipBlob,
      filename: `${stem}_split.zip`,
      summary: { files: groups.length, source_pages: total, processed_locally: true },
    };
  },

  async imagesToPDF(files, pageSize = "a4", orientation = "auto", margin = 20, onProgress) {
    const { PDFDocument } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const presets = { a4: [595.28, 841.89], letter: [612, 792] };

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      onProgress && onProgress(Math.round((i / files.length) * 90), `Adding ${file.name}…`);
      // Draw through canvas so WebP/BMP/GIF/EXIF all convert cleanly to embedded JPEG/PNG bytes
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      const isPng = file.type === "image/png";
      const imgBlob = await new Promise((resolve) => canvas.toBlob(resolve, isPng ? "image/png" : "image/jpeg", 0.92));
      if (!imgBlob) throw new Error(`Could not encode "${file.name}" in this browser.`);
      const imgBytes = await imgBlob.arrayBuffer();
      const embedded = isPng ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);

      const dims = embedded.scale(1);
      if (pageSize === "fit") {
        const page = pdfDoc.addPage([dims.width * 0.75, dims.height * 0.75]);
        page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      } else {
        let [pw, ph] = presets[pageSize] || presets.a4;
        const makeLand = orientation === "landscape" || (orientation === "auto" && dims.width > dims.height);
        if (makeLand) [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
        else [pw, ph] = [Math.min(pw, ph), Math.max(pw, ph)];
        const page = pdfDoc.addPage([pw, ph]);
        const availW = Math.max(20, pw - margin * 2);
        const availH = Math.max(20, ph - margin * 2);
        const scale = Math.min(availW / dims.width, availH / dims.height);
        const dw = dims.width * scale;
        const dh = dims.height * scale;
        page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      }
      bitmap.close && bitmap.close();
    }

    const outBytes = await pdfDoc.save();
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    return {
      blob: new Blob([outBytes], { type: "application/pdf" }),
      filename: "images.pdf",
      summary: { pages: pdfDoc.getPageCount(), processed_locally: true },
    };
  },

  async convertImagesBatch(files, targetFmt = "webp", quality = 0.86, maxWidth = 0, grayscale = false, onProgress) {
    const mimeMap = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", bmp: "image/bmp" };
    const ext = targetFmt === "jpeg" ? "jpg" : targetFmt;
    const mime = mimeMap[targetFmt] || "image/webp";

    const convertOne = async (file) => {
      const bitmap = await createImageBitmap(file);
      let w = bitmap.width;
      let h = bitmap.height;
      if (maxWidth > 0 && w > maxWidth) {
        const r = maxWidth / w;
        w = maxWidth;
        h = Math.max(1, Math.round(h * r));
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (mime === "image/jpeg" || mime === "image/bmp") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      }
      if (grayscale) ctx.filter = "grayscale(100%)";
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close && bitmap.close();
      // Canvas re-encode automatically strips all EXIF/GPS metadata!
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
      if (!blob) {
        throw new Error(`This browser does not support encoding ${ext.toUpperCase()} images. Try PNG, JPG, or WEBP.`);
      }
      const stem = file.name.replace(/\.[^.]+$/, "");
      return { blob, name: `${stem}.${ext}`, width: w, height: h };
    };

    if (files.length === 1) {
      onProgress && onProgress(50, "Converting & stripping EXIF locally…");
      const one = await convertOne(files[0]);
      onProgress && onProgress(100, "Done (0 bytes uploaded)");
      return {
        blob: one.blob,
        filename: one.name,
        summary: {
          output_format: ext.toUpperCase(),
          dimensions: `${one.width}×${one.height}`,
          exif_stripped: true,
          processed_locally: true,
        },
      };
    }

    const zip = new window.JSZip();
    for (let i = 0; i < files.length; i++) {
      onProgress && onProgress(Math.round((i / files.length) * 90), `Converting ${files[i].name}…`);
      const one = await convertOne(files[i]);
      zip.file(one.name, one.blob);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    onProgress && onProgress(100, "Done (0 bytes uploaded)");
    return {
      blob: zipBlob,
      filename: `converted_${ext}_images.zip`,
      summary: { files_converted: files.length, output_format: ext.toUpperCase(), exif_stripped: true, processed_locally: true },
    };
  },
};
