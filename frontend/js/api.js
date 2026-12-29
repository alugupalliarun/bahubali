/* Upload/API layer with real XHR progress bar, clear error parsing, and instant delete-now support. */

window.FolioAPI = {
  MAX_FILE_BYTES: 50 * 1024 * 1024,
  MAX_BATCH_BYTES: 100 * 1024 * 1024,

  formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  },

  validateClientFiles(files, maxBatch = this.MAX_BATCH_BYTES) {
    let total = 0;
    for (const f of files) {
      if (f.size === 0) {
        throw new Error(`"${f.name}" is empty (0 bytes).`);
      }
      if (f.size > this.MAX_FILE_BYTES) {
        throw new Error(`"${f.name}" is ${this.formatBytes(f.size)}, which exceeds the 50 MB per-file limit.`);
      }
      total += f.size;
    }
    if (total > maxBatch) {
      throw new Error(`Combined upload size (${this.formatBytes(total)}) exceeds the 100 MB batch limit.`);
    }
  },

  postForm(url, formData, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url, true);
      xhr.responseType = "json";

      let procTimer = null;
      let procStartMs = 0;
      let currentPct = 0;

      const emit = (pct, msg) => {
        currentPct = Math.max(currentPct, pct);
        if (onProgress) onProgress(currentPct, msg);
      };

      const stopTimer = () => {
        if (procTimer !== null) {
          clearInterval(procTimer);
          procTimer = null;
        }
      };

      // Choose a gentler curve for heavy endpoints (OCR, office convert, translate, compress)
      // Choose a gentler curve for heavy endpoints (OCR, office convert, translate, compress, target-size, book, resume)
      const isHeavy = /\/(ocr|translate|convert|pdf-to-word|pdf-to-pptx|pdf-to-excel|word-to-pdf|excel-to-pdf|powerpoint-to-pdf|word-to-excel|excel-to-word|compress|target-compress|long-image|redact|rag\/upload|book\/export|resume)/i.test(url);
      const tauSec = isHeavy ? 8.0 : 3.2;

      xhr.upload.onprogress = (e) => {
        if (onProgress && e.lengthComputable) {
          // Upload takes 0%..20% so processing gets the visible 20%..95% runway
          const upPct = Math.min(20, Math.max(1, Math.round((e.loaded / e.total) * 20)));
          emit(upPct, `Uploading ${this.formatBytes(e.loaded)} / ${this.formatBytes(e.total)}…`);
        }
      };

      xhr.upload.onload = () => {
        procStartMs = Date.now();
        emit(22, "Uploaded — processing document…");
        stopTimer();
        procTimer = setInterval(() => {
          const elapsedSec = (Date.now() - procStartMs) / 1000;
          // Smooth asymptotic climb from 22% toward 95% (never freezes at 94% or fakes 100%)
          const nextPct = Math.min(95, Math.round(22 + 73 * (1 - Math.exp(-elapsedSec / tauSec))));
          const timeLbl = elapsedSec >= 1 ? `${elapsedSec.toFixed(1)}s` : `${Math.round(elapsedSec * 1000)}ms`;
          let stage = `Processing document (${timeLbl})…`;
          if (elapsedSec >= 12) stage = `Finalizing output (${timeLbl})…`;
          else if (elapsedSec >= 4.5) stage = `Working through pages (${timeLbl})…`;
          else if (elapsedSec >= 1.5) stage = `Processing document (${timeLbl})…`;
          emit(nextPct, stage);
        }, 250);
      };

      xhr.onload = () => {
        stopTimer();
        let data = xhr.response;
        if (!data && xhr.responseText) {
          try { data = JSON.parse(xhr.responseText); } catch (_) { data = null; }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) onProgress(100, "Complete");
          resolve(data);
        } else {
          let msg = data && (data.detail || data.message);
          if (!msg) {
            if (xhr.status === 413) msg = "File exceeds the 50 MB size limit.";
            else if (xhr.status === 502 || xhr.status === 503 || xhr.status === 504) msg = "Server is busy or timed out while processing this file. Please try again.";
            else msg = `Server error (${xhr.status})`;
          }
          reject(new Error(typeof msg === "string" ? msg : JSON.stringify(msg)));
        }
      };

      xhr.onerror = () => { stopTimer(); reject(new Error("Network error: could not reach the local server.")); };
      xhr.ontimeout = () => { stopTimer(); reject(new Error("Request timed out while processing this file.")); };
      xhr.onabort = () => { stopTimer(); reject(new Error("Processing was cancelled.")); };
      xhr.send(formData);
    });
  },

  async getPrivacy() {
    const res = await fetch("/api/privacy", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load privacy status.");
    return res.json();
  },

  async deleteJob(jobId) {
    const res = await fetch(`/api/files/${encodeURIComponent(jobId)}`, { method: "DELETE" });
    return res.json();
  },

  triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
};
