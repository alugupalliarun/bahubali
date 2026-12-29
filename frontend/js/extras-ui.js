/* Interactive UI panels for extended Bahubali PDF & document tools. */

window.ExtrasUI = {
  _esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  /* 1. Alternate & Mix PDF (Front & Back Scans) */
  mountAlternateMix(ws, initialFiles, app) {
    let fileA = (initialFiles && initialFiles[0]) || null;
    let fileB = (initialFiles && initialFiles[1]) || null;
    ws.innerHTML = `
      <div class="controls-grid">
        <div class="dropzone dropzone-sm" id="mxDropA"><input type="file" id="mxFileA" accept=".pdf" class="sr-only" /><strong>PDF A (Front pages)</strong><small id="mxNameA">${fileA ? this._esc(fileA.name) : "Click or drop PDF A"}</small></div>
        <div class="dropzone dropzone-sm" id="mxDropB"><input type="file" id="mxFileB" accept=".pdf" class="sr-only" /><strong>PDF B (Back pages)</strong><small id="mxNameB">${fileB ? this._esc(fileB.name) : "Click or drop PDF B"}</small></div>
      </div>
      <div class="field field-check" style="margin-top:12px;"><input id="mxRevB" type="checkbox" /><label for="mxRevB">Reverse PDF B order (for flipped back-side stacks)</label></div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-md" id="mxRun">Alternate &amp; Merge</button></div>
      <div id="mxStatus"></div>`;
    const bind = (dz, inp, lbl, set) => {
      const el = ws.querySelector(dz), i = ws.querySelector(inp);
      el.addEventListener("click", () => i.click());
      i.addEventListener("change", () => { if (i.files[0]) { set(i.files[0]); ws.querySelector(lbl).textContent = i.files[0].name; } });
    };
    bind("#mxDropA", "#mxFileA", "#mxNameA", (f) => (fileA = f));
    bind("#mxDropB", "#mxFileB", "#mxNameB", (f) => (fileB = f));
    ws.querySelector("#mxRun").addEventListener("click", async () => {
      const st = ws.querySelector("#mxStatus");
      if (!fileA || !fileB) { st.innerHTML = `<div class="error-card">Select both PDF A and PDF B.</div>`; return; }
      const fd = new FormData();
      fd.append("file_a", fileA); fd.append("file_b", fileB);
      fd.append("reverse_b", ws.querySelector("#mxRevB").checked ? "true" : "false");
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/alternate-mix", fd);
        app.renderServerResult(st, res, "Alternate & Mix");
        app.addRecent(res.filename, "Alternate & Mix", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) { st.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    });
  },

  /* 2. Create PDF (Blank MS Word-style Rich Editor) */
  mountCreatePdf(ws, app) {
    ws.innerHTML = `
      <div class="word-ribbon">
        <div class="ribbon-group">
          <select id="crBlock" class="ribbon-select"><option value="P">Normal</option><option value="H1">Heading 1</option><option value="H2">Heading 2</option><option value="H3">Heading 3</option></select>
          <select id="crFont" class="ribbon-select"><option value="Helvetica, Arial, sans-serif">Sans</option><option value="Georgia, serif">Serif</option><option value="'Courier New', monospace">Mono</option></select>
        </div>
        <div class="ribbon-group">
          <button type="button" class="ribbon-btn" data-cr="bold"><strong>B</strong></button>
          <button type="button" class="ribbon-btn" data-cr="italic"><em>I</em></button>
          <button type="button" class="ribbon-btn" data-cr="underline"><u>U</u></button>
          <button type="button" class="ribbon-btn" data-cr="insertUnorderedList">• List</button>
          <button type="button" class="ribbon-btn" data-cr="insertOrderedList">1. List</button>
          <button type="button" class="ribbon-btn" id="crTable">Table</button>
          <button type="button" class="ribbon-btn" id="crBreak">Page Break</button>
        </div>
        <div class="ribbon-group" style="margin-left:auto;border-right:none;">
          <input id="crName" type="text" value="document" style="padding:5px 8px;border:1px solid var(--border);border-radius:6px;width:130px;" />
          <button type="button" class="btn btn-ghost btn-sm" id="crDocx">Export .DOCX</button>
          <button type="button" class="btn btn-primary btn-sm" id="crPdf">Export PDF</button>
        </div>
      </div>
      <div class="word-desk">
        <div class="word-page is-flow"><div id="crEditor" class="word-editable" contenteditable="true"><h1>Untitled Document</h1><p>Start typing here like Microsoft Word...</p></div></div>
      </div>
      <div id="crStatus"></div>`;
    const ed = ws.querySelector("#crEditor");
    const exec = (cmd, val = null) => { ed.focus(); document.execCommand(cmd, false, val); };
    ws.querySelectorAll("[data-cr]").forEach((b) => { b.addEventListener("mousedown", (e) => e.preventDefault()); b.addEventListener("click", () => exec(b.dataset.cr)); });
    ws.querySelector("#crBlock").addEventListener("change", (e) => exec("formatBlock", e.target.value));
    ws.querySelector("#crFont").addEventListener("change", (e) => exec("fontName", e.target.value));
    ws.querySelector("#crTable").addEventListener("mousedown", (e) => e.preventDefault());
    ws.querySelector("#crTable").addEventListener("click", () => exec("insertHTML", `<table style="border-collapse:collapse;width:100%;"><tr><th>Col 1</th><th>Col 2</th></tr><tr><td>A</td><td>B</td></tr></table><p><br></p>`));
    ws.querySelector("#crBreak").addEventListener("mousedown", (e) => e.preventDefault());
    ws.querySelector("#crBreak").addEventListener("click", () => exec("insertHTML", `<hr data-page-break="true" style="border:none;border-top:1px dashed #CBD5E1;margin:18pt 0;"><p><br></p>`));

    ws.querySelector("#crPdf").addEventListener("click", async () => {
      const fd = new FormData();
      fd.append("html_content", ed.innerHTML);
      fd.append("filename", (ws.querySelector("#crName").value || "document") + ".pdf");
      try {
        const res = await window.FolioAPI.postForm("/api/convert/html-raw", fd);
        app.renderServerResult(ws.querySelector("#crStatus"), res, "Create PDF");
        app.addRecent(res.filename, "Create PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) { ws.querySelector("#crStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    });
    ws.querySelector("#crDocx").addEventListener("click", async () => {
      const fd = new FormData();
      fd.append("html_content", ed.innerHTML);
      fd.append("filename", (ws.querySelector("#crName").value || "document") + ".docx");
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/html-to-docx", fd);
        app.renderServerResult(ws.querySelector("#crStatus"), res, "Export .DOCX");
      } catch (err) { ws.querySelector("#crStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    });
  },

  /* 3. Invoice / GST Bill Generator */
  mountInvoice(ws, app) {
    let items = [
      { description: "Consulting Services", qty: 2, rate: 150 },
      { description: "PDF Automation Setup", qty: 1, rate: 250 },
    ];
    ws.innerHTML = `
      <div class="controls-grid">
        <div class="field"><label>Your Business / Seller</label><input id="ivSeller" type="text" value="Acme Studio" /></div>
        <div class="field"><label>Bill To / Client</label><input id="ivBuyer" type="text" value="Client Corp" /></div>
        <div class="field"><label>Invoice #</label><input id="ivNo" type="text" value="INV-2026-001" /></div>
        <div class="field"><label>Date</label><input id="ivDate" type="text" value="${new Date().toISOString().slice(0, 10)}" /></div>
        <div class="field"><label>Currency</label><select id="ivCurr"><option value="$">$</option><option value="₹">₹</option><option value="€">€</option><option value="£">£</option></select></div>
        <div class="field"><label>Tax / GST (%)</label><input id="ivTax" type="number" min="0" max="100" value="18" /></div>
      </div>
      <div style="margin-top:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><strong>Line Items</strong><button type="button" class="btn btn-ghost btn-sm" id="ivAdd">+ Add Row</button></div>
        <div id="ivItems" style="display:grid;gap:8px;"></div>
      </div>
      <div class="field" style="margin-top:12px;"><label>Notes</label><input id="ivNotes" type="text" value="Payment due within 14 days. Thank you!" /></div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-md" id="ivRun">Generate Invoice PDF</button></div>
      <div id="ivStatus"></div>`;
    const renderItems = () => {
      ws.querySelector("#ivItems").innerHTML = items.map((it, i) => `
        <div style="display:grid;grid-template-columns:1fr 80px 110px 36px;gap:8px;">
          <input type="text" value="${this._esc(it.description)}" data-d="${i}" placeholder="Description" style="padding:7px 9px;border:1px solid var(--border);border-radius:7px;" />
          <input type="number" min="0" step="0.5" value="${it.qty}" data-q="${i}" placeholder="Qty" style="padding:7px 9px;border:1px solid var(--border);border-radius:7px;" />
          <input type="number" min="0" step="0.01" value="${it.rate}" data-r="${i}" placeholder="Rate" style="padding:7px 9px;border:1px solid var(--border);border-radius:7px;" />
          <button type="button" class="tool-btn" data-x="${i}" style="color:var(--redact);">✕</button>
        </div>`).join("");
      ws.querySelectorAll("[data-d]").forEach((e) => e.addEventListener("input", () => (items[e.dataset.d].description = e.value)));
      ws.querySelectorAll("[data-q]").forEach((e) => e.addEventListener("input", () => (items[e.dataset.q].qty = Number(e.value) || 0)));
      ws.querySelectorAll("[data-r]").forEach((e) => e.addEventListener("input", () => (items[e.dataset.r].rate = Number(e.value) || 0)));
      ws.querySelectorAll("[data-x]").forEach((e) => e.addEventListener("click", () => { items.splice(Number(e.dataset.x), 1); renderItems(); }));
    };
    ws.querySelector("#ivAdd").addEventListener("click", () => { items.push({ description: "", qty: 1, rate: 0 }); renderItems(); });
    ws.querySelector("#ivRun").addEventListener("click", async () => {
      const payload = {
        seller: ws.querySelector("#ivSeller").value, buyer: ws.querySelector("#ivBuyer").value,
        invoice_no: ws.querySelector("#ivNo").value, date: ws.querySelector("#ivDate").value,
        currency: ws.querySelector("#ivCurr").value, tax_pct: Number(ws.querySelector("#ivTax").value) || 0,
        notes: ws.querySelector("#ivNotes").value, items,
      };
      const fd = new FormData();
      fd.append("payload", JSON.stringify(payload));
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/invoice", fd);
        app.renderServerResult(ws.querySelector("#ivStatus"), res, "Invoice PDF");
        app.addRecent(res.filename, "Invoice", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) { ws.querySelector("#ivStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    });
    renderItems();
  },

  /* 4. Deep Inspector + Privacy Risk Scanner + Redaction Checker + Size Analyzer */
  async mountPrivacyScanner(root, file) {
    if (!file) return;
    root.innerHTML = `<div class="muted">Analyzing structure, fonts, image sizes, PII &amp; hidden risks…</div>`;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await window.FolioAPI.postForm("/api/pdf/deep-inspect", fd);
      const r = res.report;
      const riskCls = r.risk_level === "HIGH" ? "badge-redact" : r.risk_level === "MEDIUM" ? "badge-server" : "badge-local";
      root.innerHTML = `
        <div class="result-card ${r.risk_level === "HIGH" ? "is-warn" : ""}" style="margin-top:0;">
          <div class="result-head">
            <span class="result-title">${this._esc(res.filename)}</span>
            <span class="badge ${riskCls}">Privacy Risk: ${r.risk_level}</span>
          </div>
          <div class="result-stats">
            <span class="stat-pill">Pages: <strong>${r.page_count}</strong></span>
            <span class="stat-pill">Words: <strong>${r.word_count}</strong></span>
            <span class="stat-pill">Size: <strong>${window.FolioAPI.formatBytes(r.file_size_bytes)}</strong></span>
            <span class="stat-pill">Images: <strong>${r.image_count} (${r.image_share_percent}%)</strong></span>
            <span class="stat-pill">Fonts: <strong>${r.fonts_count}</strong></span>
            <span class="stat-pill">Attachments: <strong>${r.attachments}</strong></span>
            <span class="stat-pill">Annotations: <strong>${r.annotations}</strong></span>
            <span class="stat-pill">Links: <strong>${r.links}</strong></span>
            <span class="stat-pill">Forms: <strong>${r.form_fields}</strong></span>
          </div>
          <p class="muted" style="font-size:.84rem;margin:6px 0;"><strong>Why is it this size?</strong> ${this._esc(r.size_hint)}</p>
          ${r.risk_findings.length ? `<h4 style="margin:12px 0 6px;">Findings</h4><ul style="margin:0;padding-left:18px;font-size:.86rem;">${r.risk_findings.map((f) => `<li>${this._esc(f)}</li>`).join("")}</ul>` : `<p style="color:var(--emerald);font-weight:700;margin:8px 0 0;">✓ No obvious privacy risks, metadata leaks, or fake redactions detected.</p>`}
          ${r.fonts.length ? `<h4 style="margin:12px 0 6px;">Fonts Used</h4><div style="display:flex;flex-wrap:wrap;gap:5px;">${r.fonts.map((f) => `<span class="badge badge-neutral">${this._esc(f)}</span>`).join("")}</div>` : ""}
        </div>`;
    } catch (err) {
      root.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
    }
  },

  /* 5. Honest Local PDF Q&A (BM25 Passage Search) */
  mountChat(root, file) {
    if (!file) return;
    root.innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <input id="chQ" type="text" placeholder="Ask about this PDF (e.g. total amount, deadline, summary)..." style="flex:1;padding:10px 12px;border:1px solid var(--border);border-radius:9px;background:var(--bg);color:var(--ink);" />
        <button type="button" class="btn btn-primary btn-md" id="chAsk">Search PDF</button>
      </div>
      <div class="muted" style="font-size:.78rem;margin-bottom:10px;">Runs locally via passage search (no cloud LLM).</div>
      <div id="chOut"></div>`;
    const run = async () => {
      const q = root.querySelector("#chQ").value.trim();
      if (!q) return;
      const fd = new FormData();
      fd.append("file", file); fd.append("question", q);
      root.querySelector("#chOut").innerHTML = `<div class="muted">Searching pages…</div>`;
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/chat", fd);
        root.querySelector("#chOut").innerHTML = res.sources.length
          ? res.sources.map((s) => `<div class="result-card" style="margin-top:8px;"><span class="badge badge-neutral">Page ${s.page}</span><p style="margin:8px 0 0;font-size:.9rem;line-height:1.5;">${this._esc(s.excerpt)}</p></div>`).join("")
          : `<div class="error-card">${this._esc(res.answer)}</div>`;
      } catch (err) { root.querySelector("#chOut").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    };
    root.querySelector("#chAsk").addEventListener("click", run);
    root.querySelector("#chQ").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  },

  /* 6. PDF Viewer & Fullscreen Presentation Mode */
  async mountViewer(root, file) {
    if (!file) return;
    const session = await window.Studios._inspectFile(file);
    const total = session.info.page_count;
    let cur = 1, dpi = 150;
    root.innerHTML = `
      <div class="studio-toolbar">
        <button type="button" class="tool-btn" id="vwPrev">← Prev</button>
        <span id="vwLbl" style="font-weight:700;font-size:.86rem;">Page 1 / ${total}</span>
        <button type="button" class="tool-btn" id="vwNext">Next →</button>
        <button type="button" class="tool-btn" id="vwOut">−</button>
        <button type="button" class="tool-btn" id="vwIn">+</button>
        <a class="btn btn-ghost btn-sm" id="vwShot" download="page_1.png" style="margin-left:auto;">Save Page PNG</a>
        <button type="button" class="btn btn-primary btn-sm" id="vwFull">Fullscreen</button>
      </div>
      <div class="studio-canvas-wrap" id="vwWrap">
        <img id="vwImg" src="/api/pdf/page/${session.job_id}/1?dpi=150" style="max-width:100%;box-shadow:var(--shadow-lg);background:#fff;" alt="PDF Page" />
      </div>`;
    const sync = () => {
      const url = `/api/pdf/page/${session.job_id}/${cur}?dpi=${dpi}`;
      root.querySelector("#vwImg").src = url;
      root.querySelector("#vwLbl").textContent = `Page ${cur} / ${total}`;
      const shot = root.querySelector("#vwShot");
      shot.href = url; shot.download = `page_${cur}.png`;
    };
    root.querySelector("#vwPrev").addEventListener("click", () => { cur = Math.max(1, cur - 1); sync(); });
    root.querySelector("#vwNext").addEventListener("click", () => { cur = Math.min(total, cur + 1); sync(); });
    root.querySelector("#vwOut").addEventListener("click", () => { dpi = Math.max(80, dpi - 30); sync(); });
    root.querySelector("#vwIn").addEventListener("click", () => { dpi = Math.min(240, dpi + 30); sync(); });
    root.querySelector("#vwFull").addEventListener("click", () => { const w = root.querySelector("#vwWrap"); if (w.requestFullscreen) w.requestFullscreen(); });
    sync();
  },

  /* 7. Edit PDF Metadata */
  async mountEditMetadata(root, file, app) {
    if (!file) return;
    const session = await window.Studios._inspectFile(file);
    const m = session.info.metadata || {};
    root.innerHTML = `
      <div class="controls-grid">
        <div class="field"><label>Title</label><input id="mdTitle" type="text" value="${this._esc(m.title || "")}" /></div>
        <div class="field"><label>Author</label><input id="mdAuthor" type="text" value="${this._esc(m.author || "")}" /></div>
        <div class="field"><label>Subject</label><input id="mdSubj" type="text" value="${this._esc(m.subject || "")}" /></div>
        <div class="field"><label>Keywords</label><input id="mdKw" type="text" value="${this._esc(m.keywords || "")}" /></div>
        <div class="field"><label>Creator</label><input id="mdCreator" type="text" value="${this._esc(m.creator || "")}" /></div>
      </div>
      <div class="action-bar">
        <button type="button" class="btn btn-primary btn-md" id="mdSave">Save Metadata</button>
        <button type="button" class="btn btn-danger btn-sm" id="mdWipe">Wipe All Metadata</button>
      </div>
      <div id="mdStatus"></div>`;
    const send = async (wipe) => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("remove_metadata", "true");
      if (!wipe) {
        fd.append("custom_metadata", JSON.stringify({
          title: root.querySelector("#mdTitle").value,
          author: root.querySelector("#mdAuthor").value,
          subject: root.querySelector("#mdSubj").value,
          keywords: root.querySelector("#mdKw").value,
          creator: root.querySelector("#mdCreator").value,
        }));
      }
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/clean-metadata", fd);
        window.FolioAPI.deleteJob(session.job_id).catch(() => {});
        app.renderServerResult(root.querySelector("#mdStatus"), res, "Metadata");
        app.addRecent(res.filename, "Metadata", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) { root.querySelector("#mdStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    };
    root.querySelector("#mdSave").addEventListener("click", () => send(false));
    root.querySelector("#mdWipe").addEventListener("click", () => send(true));
  },
};
