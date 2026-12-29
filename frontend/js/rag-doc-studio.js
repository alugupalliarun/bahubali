/* Bahubali — RAG Document Assistant Studio (powered by Katappa AI + Gemini API).
 * Upload PDF, Word, Excel, PowerPoint, Text, Markdown, CSV, HTML, or scanned images.
 * Runs offline RapidOCR ONNX on scanned pages/images, indexes overlapping chunks into an
 * isolated session vector store, and answers strictly grounded questions via Katappa AI
 * with exact page citations and source excerpts. Strict CSP: zero inline scripts or on*=. */

window.RagDocStudio = {
  SESSION_KEY: "pdfready_rag_session_id",
  CONSENT_KEY: "pdfready_rag_consent",

  _esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  _loadSessionId() {
    try {
      return sessionStorage.getItem(this.SESSION_KEY) || "";
    } catch (_) {
      return "";
    }
  },

  _saveSessionId(sid) {
    try {
      if (sid) sessionStorage.setItem(this.SESSION_KEY, sid);
      else sessionStorage.removeItem(this.SESSION_KEY);
    } catch (_) {}
  },

  _loadConsent() {
    try {
      return sessionStorage.getItem(this.CONSENT_KEY) === "1";
    } catch (_) {
      return false;
    }
  },

  _saveConsent(val) {
    try {
      sessionStorage.setItem(this.CONSENT_KEY, val ? "1" : "0");
    } catch (_) {}
  },

  async mount(ws, app, initialFiles = []) {
    let sessionId = this._loadSessionId();
    let consent = this._loadConsent();
    let activeDoc = null;
    let messages = [];
    let busy = false;
    let providerLabel = "Katappa AI · Gemini";

    ws.innerHTML = `
      <div class="rds-studio">
        <div class="rds-left">
          <div class="rds-panel">
            <div class="rds-panel-head">
              <strong>1. Upload Document</strong>
              <span class="badge" id="rdsProviderBadge">${this._esc(providerLabel)}</span>
            </div>
            <div class="dropzone rds-drop" id="rdsDrop" tabindex="0" role="button" aria-label="Upload document for Katappa RAG">
              <input type="file" id="rdsFileInput" class="sr-only" accept=".pdf,.docx,.docm,.xlsx,.xlsm,.csv,.tsv,.pptx,.pptm,.txt,.md,.markdown,.html,.htm,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff" />
              <strong>Drop a PDF, Word, Excel, PPTX, TXT, or scan image</strong>
              <small>Auto OCR on scanned PDFs &amp; images · Max 50 MB</small>
              <button type="button" class="btn btn-primary btn-sm" id="rdsPickBtn" style="margin-top:8px;">Choose Document</button>
            </div>
            <label class="rds-consent">
              <input type="checkbox" id="rdsConsent" ${consent ? "checked" : ""} />
              <span>I consent to sending extracted text from my uploaded file to the server-side Gemini API to answer my questions.</span>
            </label>
            <div id="rdsUploadStatus"></div>
            <div id="rdsDocMeta" class="rds-doc-meta hidden"></div>
            <div class="rds-left-actions">
              <button type="button" class="btn btn-ghost btn-sm" id="rdsEndSession">End Session &amp; Delete</button>
            </div>
          </div>

          <div class="rds-panel rds-note-panel">
            <strong>How Katappa Guards Your Files</strong>
            <ul class="rds-tips">
              <li>Offline <strong>RapidOCR ONNX</strong> extracts text from scanned PDFs and photos automatically.</li>
              <li>Text is split into overlapping chunks with exact page numbers in an isolated vector store.</li>
              <li>Your Gemini API key stays strictly on the server — never exposed in the browser.</li>
              <li>Answers cite exact pages and say <em>"I don't know"</em> when a fact is not in your document.</li>
              <li>Data auto-deletes within 1 hour or immediately with <strong>End Session &amp; Delete</strong>.</li>
            </ul>
          </div>
        </div>

        <div class="rds-right">
          <div class="rds-chat-shell">
            <div class="rds-chat-head">
              <div>
                <strong>Katappa — Your loyal PDF guardian</strong>
                <div class="muted" style="font-size:.78rem;">"Your command is my duty." · Answers grounded strictly in your uploaded document.</div>
              </div>
              <span class="rds-online-dot" id="rdsReadyDot">No file indexed</span>
            </div>

            <div class="rds-messages" id="rdsMessages" aria-live="polite"></div>

            <div class="rds-composer">
              <textarea id="rdsQuestion" rows="2" placeholder="Upload a document on the left, then ask Katappa any question (English, Hindi, Hinglish…)" maxlength="2000"></textarea>
              <button type="button" class="btn btn-primary btn-md" id="rdsSendBtn">Ask Katappa</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const drop = ws.querySelector("#rdsDrop");
    const fileInput = ws.querySelector("#rdsFileInput");
    const pickBtn = ws.querySelector("#rdsPickBtn");
    const consentBox = ws.querySelector("#rdsConsent");
    const upStatus = ws.querySelector("#rdsUploadStatus");
    const docMeta = ws.querySelector("#rdsDocMeta");
    const readyDot = ws.querySelector("#rdsReadyDot");
    const msgBox = ws.querySelector("#rdsMessages");
    const qInput = ws.querySelector("#rdsQuestion");
    const sendBtn = ws.querySelector("#rdsSendBtn");
    const endBtn = ws.querySelector("#rdsEndSession");

    const renderMessages = () => {
      if (!messages.length) {
        const chips = [
          "Summarize this document",
          "What are the key points?",
          "List important dates, prices, or numbers",
        ];
        msgBox.innerHTML = `
          <div class="rds-empty">
            <div class="rds-empty-title">Katappa is ready to read your documents</div>
            <p class="muted">${activeDoc ? `Ask anything about <strong>${this._esc(activeDoc.filename)}</strong> — every answer cites its source page.` : "Consent and upload a PDF, Word, Excel, PowerPoint, text file, or scanned image on the left."}</p>
            ${activeDoc ? `<div class="rds-chips">${chips.map((c) => `<button type="button" class="rag-chip" data-rds-chip="${this._esc(c)}">${this._esc(c)}</button>`).join("")}</div>` : ""}
          </div>
        `;
        msgBox.querySelectorAll("[data-rds-chip]").forEach((b) => {
          b.addEventListener("click", () => {
            qInput.value = b.dataset.rdsChip;
            askKatappa();
          });
        });
        return;
      }

      msgBox.innerHTML = messages
        .map((m, mi) => {
          const isUser = m.role === "user";
          const cites = (m.sources || []).map((c, idx) =>
            `<button type="button" class="rag-src-pill" data-cite-msg="${mi}" data-cite-idx="${idx}" title="Show source excerpt">${this._esc(c.label || (c.page_number ? `Page ${c.page_number}` : "Source"))}</button>`
          ).join("");
          return `
            <div class="rds-msg ${isUser ? "is-user" : "is-bot"} ${m.isError ? "is-err" : ""}">
              <div class="rds-msg-author">${isUser ? "You" : "Katappa AI"}</div>
              <div class="rds-msg-text">${this._esc(m.text).replace(/\n/g, "<br>")}</div>
              ${m.foundLabel ? `<div class="rds-found">${this._esc(m.foundLabel)}</div>` : ""}
              ${cites ? `<div class="rds-cites">${cites}</div><div class="rds-excerpt hidden" id="rdsEx_${mi}"></div>` : ""}
              ${m.metaText ? `<div class="rds-meta-line">${this._esc(m.metaText)}</div>` : ""}
            </div>`;
        })
        .join("");

      msgBox.querySelectorAll("[data-cite-msg]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mi = Number(btn.dataset.citeMsg);
          const ci = Number(btn.dataset.citeIdx);
          const ex = msgBox.querySelector(`#rdsEx_${mi}`);
          const c = messages[mi]?.sources?.[ci];
          if (!ex || !c) return;
          ex.textContent = `"${c.snippet || c.text || ""}"`;
          ex.classList.toggle("hidden");
        });
      });
      msgBox.scrollTop = msgBox.scrollHeight;
    };

    const updateDocMeta = () => {
      if (activeDoc) {
        const pg = activeDoc.pages_total ?? activeDoc.pages ?? 1;
        const ocr = activeDoc.pages_ocr ?? activeDoc.ocr_pages ?? 0;
        const chunks = activeDoc.chunk_count ?? activeDoc.chunks ?? 0;
        const ocrLbl = ocr ? ` · ${ocr} OCR page${ocr === 1 ? "" : "s"}` : "";
        docMeta.innerHTML = `
          <div class="rds-doc-card">
            <strong>${this._esc(activeDoc.filename)}</strong>
            <div class="muted">${pg} page${pg === 1 ? "" : "s"}${ocrLbl} · ${chunks} chunks indexed</div>
          </div>`;
        docMeta.classList.remove("hidden");
        readyDot.textContent = `Indexed: ${activeDoc.filename}`;
        readyDot.classList.add("is-ready");
        qInput.placeholder = `Your command is my duty… Ask Katappa about ${activeDoc.filename}`;
      } else {
        docMeta.classList.add("hidden");
        readyDot.textContent = "No file indexed";
        readyDot.classList.remove("is-ready");
        qInput.placeholder = "Upload a document on the left, then ask Katappa any question…";
      }
    };

    const syncStatus = async () => {
      try {
        const qs = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
        const r = await fetch(`/api/rag/status${qs}`, { cache: "no-store" });
        if (!r.ok) return;
        const d = await r.json();
        if (d.session_id) {
          sessionId = d.session_id;
          this._saveSessionId(sessionId);
        }
        providerLabel = d.configured ? `Katappa · ${d.model || d.provider || "Gemini"}` : "AI key not configured";
        ws.querySelector("#rdsProviderBadge").textContent = providerLabel;
        if (d.active_pdf) {
          activeDoc = d.active_pdf;
          updateDocMeta();
          renderMessages();
        }
      } catch (_) {}
    };

    const uploadFile = async (file) => {
      if (!file || busy) return;
      if (!consentBox.checked) {
        upStatus.innerHTML = `<div class="error-card">Please tick the consent checkbox above before uploading your document to Katappa AI.</div>`;
        consentBox.focus();
        return;
      }
      busy = true;
      upStatus.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill is-working" id="rdsBar" style="width:4%"></div></div><div class="progress-meta"><span id="rdsMsg">Uploading &amp; running OCR / indexing…</span><span id="rdsPct">4%</span></div></div>`;
      const fd = new FormData();
      fd.append("file", file);
      fd.append("consent", "true");
      if (sessionId) fd.append("session_id", sessionId);
      try {
        const data = await window.FolioAPI.postForm("/api/rag/upload", fd, (pct, msg) => {
          const b = ws.querySelector("#rdsBar"), m = ws.querySelector("#rdsMsg"), p = ws.querySelector("#rdsPct");
          if (b) { b.style.width = `${pct}%`; b.classList.toggle("is-working", pct > 0 && pct < 100); }
          if (m) m.textContent = msg;
          if (p) p.textContent = `${pct}%`;
        });
        if (data.session_id) {
          sessionId = data.session_id;
          this._saveSessionId(sessionId);
        }
        activeDoc = {
          filename: data.filename || file.name,
          pages_total: data.pages_total ?? 1,
          pages_ocr: data.pages_ocr ?? 0,
          chunk_count: data.chunk_count ?? 0,
          embed_backend: data.embed_backend || "",
        };
        const pg = activeDoc.pages_total;
        const ocr = activeDoc.pages_ocr;
        const chunks = activeDoc.chunk_count;
        messages = [
          {
            role: "assistant",
            text: `I have read "${activeDoc.filename}" (${pg} page${pg === 1 ? "" : "s"}${ocr ? `, ${ocr} OCR'd` : ""}, ${chunks} chunks indexed). Ask me anything — your command is my duty.`,
            metaText: activeDoc.embed_backend ? `Embeddings: ${activeDoc.embed_backend} · Auto-deletes within 1 hour` : "",
          },
        ];
        upStatus.innerHTML = `<div class="result-card success"><strong>Indexed cleanly!</strong> Ready for grounded questions.</div>`;
        updateDocMeta();
        renderMessages();
        app.toast(`Katappa indexed "${activeDoc.filename}"!`, "success");
      } catch (err) {
        upStatus.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
        app.toast(err.message, "error");
      } finally {
        busy = false;
      }
    };

    const askKatappa = async () => {
      const q = qInput.value.trim();
      if (!q || busy) return;
      if (!activeDoc) {
        app.toast("Upload a document first so Katappa can answer from it.", "error");
        return;
      }
      if (!consentBox.checked) {
        app.toast("Please tick the consent checkbox first.", "error");
        return;
      }
      busy = true;
      sendBtn.disabled = true;
      qInput.value = "";
      messages.push({ role: "user", text: q });
      messages.push({ role: "assistant", text: "Searching your document & consulting Katappa AI…" });
      renderMessages();

      const history = messages
        .slice(0, -2)
        .filter((m) => !m.isError && (m.role === "user" || m.role === "assistant"))
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.text }));

      try {
        const r = await fetch("/api/rag/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "pdf",
            question: q,
            session_id: sessionId,
            consent: true,
            history,
          }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || "Could not get an answer.");
        messages.pop();
        messages.push({
          role: "assistant",
          text: data.answer || "I don't know.",
          foundLabel: data.found_label || (data.not_found ? "Not found" : ""),
          sources: data.sources || [],
          metaText: data.from_cache
            ? "Cached answer (0 API calls)"
            : data.used_api === false
              ? "Answered locally (0 API calls)"
              : data.model
                ? `Grounded via ${data.model}`
                : "",
        });
      } catch (err) {
        messages.pop();
        messages.push({ role: "assistant", isError: true, text: err.message || "Error contacting Katappa AI." });
      } finally {
        busy = false;
        sendBtn.disabled = false;
        renderMessages();
      }
    };

    consentBox.addEventListener("change", () => {
      consent = consentBox.checked;
      this._saveConsent(consent);
    });
    pickBtn.addEventListener("click", (e) => { e.stopPropagation(); fileInput.click(); });
    drop.addEventListener("click", () => fileInput.click());
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("drag-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag-over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("drag-over");
      const f = e.dataTransfer.files?.[0];
      if (f) uploadFile(f);
    });
    fileInput.addEventListener("change", () => {
      const f = fileInput.files?.[0];
      if (f) uploadFile(f);
      fileInput.value = "";
    });
    sendBtn.addEventListener("click", askKatappa);
    qInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); askKatappa(); }
    });
    endBtn.addEventListener("click", async () => {
      if (sessionId) {
        try { await fetch(`/api/rag/session/${encodeURIComponent(sessionId)}`, { method: "DELETE" }); } catch (_) {}
      }
      sessionId = "";
      this._saveSessionId("");
      activeDoc = null;
      messages = [];
      upStatus.innerHTML = "";
      updateDocMeta();
      renderMessages();
      app.toast("Katappa session and document data deleted.", "success");
    });

    renderMessages();
    await syncStatus();
    if (initialFiles && initialFiles.length && consentBox.checked) {
      uploadFile(initialFiles[0]);
    }
  },
};
