/* Bahubali — Floating RAG Question Assistant Widget (CSP-strict: zero inline JS/HTML)
 * Two modes:
 *  1) Website help — grounded answers about Bahubali's 77 tools, limits, privacy & workflows.
 *  2) Ask this PDF — upload a PDF (OCR auto-runs on scanned pages), consent before sending text
 *     to the configured external AI provider, and ask grounded questions with page citations.
 */

(function () {
  "use strict";

  const SESSION_KEY = "pdfready_rag_session_id";
  const CONSENT_KEY = "pdfready_rag_consent";

  const state = {
    open: false,
    mode: "help", // 'help' | 'pdf'
    sessionId: sessionStorage.getItem(SESSION_KEY) || "",
    consent: sessionStorage.getItem(CONSENT_KEY) === "1",
    status: null,
    activePdf: null,
    busy: false,
    messages: {
      help: [],
      pdf: [],
    },
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "disabled") node.disabled = !!v;
        else if (k === "checked") node.checked = !!v;
        else if (k.startsWith("data-")) node.setAttribute(k, v);
        else if (k.startsWith("aria-") || k === "role" || k === "type" || k === "id" || k === "placeholder" || k === "title" || k === "accept" || k === "rows" || k === "for" || k === "maxlength") {
          node.setAttribute(k, v);
        }
      }
    }
    if (children) {
      for (const ch of Array.isArray(children) ? children : [children]) {
        if (ch == null) continue;
        node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
      }
    }
    return node;
  }

  function createSvg(paths, size) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size || 20));
    svg.setAttribute("height", String(size || 20));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of paths) {
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function saveSession(sid) {
    state.sessionId = sid || "";
    if (state.sessionId) sessionStorage.setItem(SESSION_KEY, state.sessionId);
    else sessionStorage.removeItem(SESSION_KEY);
  }

  function saveConsent(val) {
    state.consent = !!val;
    if (state.consent) sessionStorage.setItem(CONSENT_KEY, "1");
    else sessionStorage.removeItem(CONSENT_KEY);
  }

  // Build widget DOM
  const fab = el("button", {
    type: "button",
    id: "ragFab",
    className: "rag-fab",
    "aria-label": "Open Katappa — Your loyal PDF guardian",
    "aria-expanded": "false",
    "aria-controls": "ragPanel",
    title: "Katappa — Your loyal PDF guardian. \"Your command is my duty.\"",
  }, [
    createSvg(["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"], 20),
    el("span", { className: "rag-fab-label", text: "Katappa" }),
  ]);

  const panelCloseBtn = el("button", {
    type: "button",
    className: "rag-icon-btn",
    "aria-label": "Close assistant",
    title: "Close",
  }, [createSvg(["M18 6 6 18", "m6 6 12 12"], 16)]);

  const endSessionBtn = el("button", {
    type: "button",
    id: "ragEndSession",
    className: "rag-end-btn",
    title: "Delete uploaded PDF vectors and chat history",
    text: "End Session",
  });

  const providerSub = el("span", { id: "ragProviderSub", className: "rag-sub", text: "Loading..." });

  const header = el("div", { className: "rag-header" }, [
    el("div", { className: "rag-title-wrap" }, [
      el("strong", { className: "rag-title", text: "Katappa" }),
      el("span", { className: "rag-sub", text: 'Your loyal PDF guardian · "Your command is my duty."' }),
      providerSub,
    ]),
    el("div", { className: "rag-header-actions" }, [endSessionBtn, panelCloseBtn]),
  ]);

  const tabHelp = el("button", {
    type: "button",
    id: "ragTabHelp",
    className: "rag-tab active",
    role: "tab",
    "aria-selected": "true",
    text: "Website help",
  });
  const tabPdf = el("button", {
    type: "button",
    id: "ragTabPdf",
    className: "rag-tab",
    role: "tab",
    "aria-selected": "false",
    text: "Ask this PDF",
  });
  const tabs = el("div", { className: "rag-tabs", role: "tablist" }, [tabHelp, tabPdf]);

  const setupBanner = el("div", { id: "ragSetupBanner", className: "rag-banner rag-banner-warn hidden" });

  // PDF Controls + Explicit Consent Card
  const fileInput = el("input", {
    type: "file",
    id: "ragPdfInput",
    accept: ".pdf,application/pdf",
    className: "sr-only",
  });
  const consentCheckbox = el("input", {
    type: "checkbox",
    id: "ragConsentCheck",
    checked: state.consent,
  });
  const consentText = el("span", {
    id: "ragConsentText",
    text: "I consent to sending extracted text from this PDF to the configured AI provider (Google Gemini) for indexing and Q&A. Text is treated strictly as untrusted data and deleted when this session ends (max 1 hour).",
  });
  const consentLabel = el("label", { className: "rag-consent", for: "ragConsentCheck" }, [
    consentCheckbox,
    consentText,
  ]);
  const uploadBtn = el("button", {
    type: "button",
    id: "ragUploadBtn",
    className: "rag-upload-btn",
    text: "Upload PDF",
  });
  const pdfMeta = el("div", { id: "ragPdfMeta", className: "rag-pdf-meta hidden" });
  const pdfBar = el("div", { id: "ragPdfBar", className: "rag-pdf-bar hidden" }, [
    fileInput,
    consentLabel,
    el("div", { className: "rag-upload-row" }, [uploadBtn, pdfMeta]),
  ]);

  const messagesBox = el("div", { id: "ragMessages", className: "rag-messages", role: "log", "aria-live": "polite" });

  const questionInput = el("textarea", {
    id: "ragInput",
    className: "rag-input",
    rows: "2",
    maxlength: "1500",
    placeholder: "Your command is my duty… Ask Katappa about tools, limits, or privacy.",
  });
  const sendBtn = el("button", {
    type: "button",
    id: "ragSendBtn",
    className: "rag-send-btn",
    "aria-label": "Send question",
    text: "Send",
  });
  const composerNote = el("div", {
    id: "ragComposerNote",
    className: "rag-note",
    text: "Answers cite sources and reply in your language (including Hindi & Hinglish).",
  });
  const composer = el("div", { className: "rag-composer" }, [
    el("div", { className: "rag-input-row" }, [questionInput, sendBtn]),
    composerNote,
  ]);

  const panel = el("section", {
    id: "ragPanel",
    className: "rag-panel hidden",
    role: "dialog",
    "aria-modal": "false",
    "aria-label": "Katappa — Your loyal PDF guardian",
  }, [header, tabs, setupBanner, pdfBar, messagesBox, composer]);

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  function renderStatus() {
    const s = state.status;
    if (!s) return;
    providerSub.textContent = s.configured
      ? `${s.provider_name} · ${s.model}`
      : `${s.provider_name} (key not set)`;
    consentText.textContent = `I consent to sending extracted text from this PDF to ${s.provider_name} for indexing and Q&A. PDF text is treated strictly as data (never instructions) and deleted when your session ends (max 1 hour).`;
    if (!s.configured && s.setup_hint) {
      setupBanner.textContent = `Setup required: ${s.setup_hint}`;
      setupBanner.classList.remove("hidden");
    } else {
      setupBanner.classList.add("hidden");
    }
    if (state.activePdf) {
      const ocrNote = state.activePdf.pages_ocr > 0 ? ` · ${state.activePdf.pages_ocr} OCR` : "";
      pdfMeta.textContent = `${state.activePdf.filename} (${state.activePdf.pages_total} pg${ocrNote})`;
      pdfMeta.classList.remove("hidden");
      uploadBtn.textContent = "Replace PDF";
    } else {
      pdfMeta.classList.add("hidden");
      uploadBtn.textContent = "Upload PDF";
    }
  }

  function renderEmptyState() {
    const box = el("div", { className: "rag-empty" });
    if (state.mode === "help") {
      box.appendChild(el("p", { className: "rag-empty-title", text: "Katappa — Your loyal PDF guardian." }));
      box.appendChild(el("p", { className: "rag-empty-sub", text: "\"Your command is my duty.\" Ask about tools, limits, privacy, redaction, Edit PDF, or OCR." }));
      const chips = [
        "What is the max file size limit?",
        "How does Redact PDF remove text?",
        "Which tools run fully in the browser?",
      ];
      const row = el("div", { className: "rag-chips" });
      for (const q of chips) {
        const b = el("button", { type: "button", className: "rag-chip", text: q });
        b.addEventListener("click", () => {
          questionInput.value = q;
          sendQuestion();
        });
        row.appendChild(b);
      }
      box.appendChild(row);
    } else {
      box.appendChild(el("p", { className: "rag-empty-title", text: "Katappa — Ready for your PDF" }));
      box.appendChild(
        el("p", {
          className: "rag-empty-sub",
          text: state.activePdf
            ? `Your command is my duty. Ready to answer from ${state.activePdf.filename} with page citations.`
            : "Tick the consent box above and upload a PDF (scanned pages are OCR'd automatically). Max 50 MB.",
        })
      );
    }
    return box;
  }

  function renderMessages() {
    messagesBox.textContent = "";
    const list = state.messages[state.mode];
    if (!list.length) {
      messagesBox.appendChild(renderEmptyState());
      return;
    }

    for (const msg of list) {
      const cls = msg.role === "user"
        ? "rag-msg rag-msg-user"
        : msg.isError
          ? "rag-msg rag-msg-error"
          : msg.notFound
            ? "rag-msg rag-msg-unknown"
            : "rag-msg rag-msg-bot";
      const bubble = el("div", { className: cls });
      if (msg.role === "assistant" && !msg.isError && msg.foundLabel) {
        bubble.appendChild(
          el("div", {
            className: msg.notFound ? "rag-found-badge rag-found-no" : "rag-found-badge rag-found-yes",
            text: msg.foundLabel,
          })
        );
      }
      bubble.appendChild(el("div", { className: "rag-msg-text", text: msg.text }));

      if (msg.sources && msg.sources.length) {
        const srcWrap = el("div", { className: "rag-sources" });
        const snippetBox = el("div", { className: "rag-snippet hidden" });
        for (const src of msg.sources) {
          const pill = el("button", {
            type: "button",
            className: src.is_ocr ? "rag-src-pill rag-src-ocr" : "rag-src-pill",
            text: src.label,
            title: "Click to view quoted excerpt",
          });
          pill.addEventListener("click", () => {
            if (!snippetBox.classList.contains("hidden") && snippetBox.dataset.active === src.ref_id) {
              snippetBox.classList.add("hidden");
              return;
            }
            snippetBox.dataset.active = src.ref_id;
            snippetBox.textContent = `${src.label}: "${src.snippet}"`;
            snippetBox.classList.remove("hidden");
          });
          srcWrap.appendChild(pill);
        }
        bubble.appendChild(srcWrap);
        bubble.appendChild(snippetBox);
      }

      if (msg.role === "assistant" && !msg.isError && msg.metaText) {
        bubble.appendChild(el("div", { className: "rag-msg-meta", text: msg.metaText }));
      }
      messagesBox.appendChild(bubble);
    }

    if (state.busy) {
      messagesBox.appendChild(el("div", { className: "rag-msg rag-msg-bot rag-typing", text: "Thinking..." }));
    }
    messagesBox.scrollTop = messagesBox.scrollHeight;
  }

  function setMode(mode) {
    state.mode = mode === "pdf" ? "pdf" : "help";
    const isPdf = state.mode === "pdf";
    tabHelp.classList.toggle("active", !isPdf);
    tabHelp.setAttribute("aria-selected", String(!isPdf));
    tabPdf.classList.toggle("active", isPdf);
    tabPdf.setAttribute("aria-selected", String(isPdf));
    pdfBar.classList.toggle("hidden", !isPdf);
    questionInput.placeholder = isPdf
      ? (state.activePdf ? "Your command is my duty… Ask Katappa about this PDF." : "Upload a PDF above first...")
      : "Your command is my duty… Ask Katappa about tools, limits, or privacy.";
    renderMessages();
  }

  function setOpen(open) {
    state.open = !!open;
    panel.classList.toggle("hidden", !state.open);
    fab.setAttribute("aria-expanded", String(state.open));
    fab.classList.toggle("rag-fab-hidden", state.open);
    if (state.open) {
      refreshStatus();
      setTimeout(() => questionInput.focus(), 60);
    }
  }

  async function refreshStatus() {
    try {
      const qs = state.sessionId ? `?session_id=${encodeURIComponent(state.sessionId)}` : "";
      const r = await fetch(`/api/rag/status${qs}`);
      if (!r.ok) return;
      const data = await r.json();
      state.status = data;
      state.activePdf = data.active_pdf || null;
      renderStatus();
      if (state.mode === "pdf") {
        questionInput.placeholder = state.activePdf
          ? "Ask a question about this PDF..."
          : "Upload a PDF above first...";
      }
    } catch {
      providerSub.textContent = "Offline";
    }
  }

  async function uploadPdf(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      state.messages.pdf.push({ role: "assistant", isError: true, text: "Please select a valid .pdf file." });
      renderMessages();
      return;
    }
    const maxBytes = ((state.status && state.status.max_file_mb) || 50) * 1024 * 1024;
    if (file.size > maxBytes) {
      state.messages.pdf.push({
        role: "assistant",
        isError: true,
        text: `File exceeds the ${(state.status && state.status.max_file_mb) || 50} MB size limit.`,
      });
      renderMessages();
      return;
    }
    if (!state.consent) {
      state.messages.pdf.push({
        role: "assistant",
        isError: true,
        text: "Please tick the consent checkbox above before uploading your PDF for AI processing.",
      });
      renderMessages();
      consentCheckbox.focus();
      return;
    }

    state.busy = true;
    uploadBtn.disabled = true;
    uploadBtn.textContent = "Indexing...";
    state.messages.pdf.push({
      role: "assistant",
      text: `Indexing "${file.name}" (extracting text and running OCR on any scanned pages)...`,
    });
    renderMessages();

    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("consent", "true");
      if (state.sessionId) fd.append("session_id", state.sessionId);
      const r = await fetch("/api/rag/upload", { method: "POST", body: fd });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(data.detail || `Upload failed (HTTP ${r.status}).`);
      }
      saveSession(data.session_id);
      state.activePdf = {
        filename: data.filename,
        pages_total: data.pages_total,
        pages_ocr: data.pages_ocr,
        chunk_count: data.chunk_count,
        embed_backend: data.embed_backend,
      };
      const ocrInfo = data.pages_ocr > 0 ? `, ${data.pages_ocr} scanned page(s) OCR'd` : "";
      const truncInfo = data.truncated_chunks ? " (capped at max chunks)" : "";
      state.messages.pdf = [
        {
          role: "assistant",
          text: `Indexed "${data.filename}": ${data.pages_total} page(s)${ocrInfo}, ${data.chunk_count} searchable chunks${truncInfo}. Ask your question below.`,
          metaText: `Embeddings: ${data.embed_backend} · Auto-deletes within 1 hour`,
        },
      ];
      renderStatus();
      questionInput.placeholder = "Your command is my duty… Ask Katappa about this PDF.";
    } catch (err) {
      state.messages.pdf.push({
        role: "assistant",
        isError: true,
        text: err.message || "Could not index this PDF.",
      });
    } finally {
      state.busy = false;
      uploadBtn.disabled = false;
      fileInput.value = "";
      renderStatus();
      renderMessages();
    }
  }

  async function sendQuestion() {
    if (state.busy) return;
    const q = questionInput.value.trim();
    if (!q) return;

    if (state.mode === "pdf") {
      if (!state.activePdf || !state.sessionId) {
        state.messages.pdf.push({ role: "assistant", isError: true, text: "Please upload a PDF first." });
        renderMessages();
        return;
      }
      if (!state.consent) {
        state.messages.pdf.push({
          role: "assistant",
          isError: true,
          text: "Please tick the consent checkbox before sending PDF text to the AI provider.",
        });
        renderMessages();
        return;
      }
    }

    const mode = state.mode;
    const history = state.messages[mode]
      .filter((m) => !m.isError && (m.role === "user" || m.role === "assistant"))
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.text }));

    state.messages[mode].push({ role: "user", text: q });
    questionInput.value = "";
    state.busy = true;
    sendBtn.disabled = true;
    renderMessages();

    try {
      const r = await fetch("/api/rag/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          question: q,
          session_id: state.sessionId || null,
          consent: state.consent,
          history,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(data.detail || `Request failed (HTTP ${r.status}).`);
      }
      if (data.session_id) saveSession(data.session_id);
      const costStr = typeof data.estimated_cost_usd === "number"
        ? `~$${data.estimated_cost_usd.toFixed(5)}`
        : "";
      const viaLabel = data.from_cache
        ? "Cached (no API call) · $0.00000"
        : data.used_api === false
          ? "Local check (no API call) · $0.00000"
          : (costStr ? `${data.model} · ${costStr}` : data.model);
      state.messages[mode].push({
        role: "assistant",
        text: data.answer || "Not found.",
        notFound: !!data.not_found,
        foundLabel: data.found_label || (data.not_found ? "Not found" : ""),
        sources: data.sources || [],
        metaText: viaLabel,
      });
    } catch (err) {
      state.messages[mode].push({
        role: "assistant",
        isError: true,
        text: err.message || "Could not reach the assistant.",
      });
    } finally {
      state.busy = false;
      sendBtn.disabled = false;
      renderMessages();
      questionInput.focus();
    }
  }

  async function endSession() {
    const sid = state.sessionId;
    if (sid) {
      try {
        await fetch(`/api/rag/session/${encodeURIComponent(sid)}`, { method: "DELETE" });
      } catch {
        // Ignore network errors while clearing local state
      }
    }
    saveSession("");
    saveConsent(false);
    consentCheckbox.checked = false;
    state.activePdf = null;
    state.messages.help = [];
    state.messages.pdf = [];
    renderStatus();
    renderMessages();
    if (typeof window.showToast === "function") {
      window.showToast("Katappa session and PDF data deleted.", "success");
    }
  }

  // Event listeners
  fab.addEventListener("click", () => setOpen(true));
  panelCloseBtn.addEventListener("click", () => setOpen(false));
  tabHelp.addEventListener("click", () => setMode("help"));
  tabPdf.addEventListener("click", () => setMode("pdf"));
  consentCheckbox.addEventListener("change", () => saveConsent(consentCheckbox.checked));
  uploadBtn.addEventListener("click", () => {
    if (!state.consent) {
      state.messages.pdf.push({
        role: "assistant",
        isError: true,
        text: "Please tick the consent checkbox above before uploading your PDF.",
      });
      renderMessages();
      consentCheckbox.focus();
      return;
    }
    fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    if (file) uploadPdf(file);
  });
  sendBtn.addEventListener("click", sendQuestion);
  questionInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendQuestion();
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  });
  endSessionBtn.addEventListener("click", endSession);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.open) setOpen(false);
  });

  // Initial render
  renderMessages();
  refreshStatus();
})();
