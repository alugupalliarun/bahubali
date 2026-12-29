/* Interactive Document Studios for Bahubali
 * - True Redact Studio (boxes + search + PII auto-detect + post-redaction verification)
 * - Visual Edit, Annotate & Sign Studio (draw/type/upload signature, true text-replace, ink, shapes, highlight, notes)
 * - Organize Pages Studio (drag-reorder thumbnails, rotate, duplicate, blank, delete)
 * - Crop PDF Studio (live visual frame + sliders)
 * - PDF Forms Studio (detect/fill/add/flatten AcroForm fields)
 * - Compare PDF Studio (unified text diff + pixel visual diff)
 * - Workflow Chainer Studio (multi-step pipeline) */

window.Studios = {
  _esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  async _inspectFile(file, password = "") {
    const fd = new FormData();
    fd.append("file", file);
    if (password) fd.append("password", password);
    return window.FolioAPI.postForm("/api/pdf/inspect", fd);
  },

  _ptrPct(ev, svg) {
    const rect = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const y = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
    return [x, y];
  },

  /* ---------------- 1. TRUE REDACT STUDIO ---------------- */
  async mountRedact(root, file, app) {
    if (!file) return;
    root.innerHTML = `<div class="muted">Inspecting PDF and rendering page preview…</div>`;
    let session;
    try {
      session = await this._inspectFile(file);
    } catch (err) {
      root.innerHTML = `<div class="error-card"><strong>Could not open PDF:</strong> ${this._esc(err.message)}</div>`;
      return;
    }

    let total = session.info.page_count;
    let curPage = 1;
    let boxes = []; // {page, x0_pct, y0_pct, x1_pct, y1_pct, label}
    let terms = [];
    let drawing = null;
    let rdUndo = [];
    let rdRedo = [];
    const pushRdUndo = () => {
      rdUndo.push(JSON.parse(JSON.stringify({ boxes, terms })));
      if (rdUndo.length > 40) rdUndo.shift();
      rdRedo = [];
    };

    const renderShell = () => {
      root.innerHTML = `
        <div class="error-card" style="margin-top:0; margin-bottom:14px;">
          Content under each box is permanently removed — text, images, links, and metadata.
        </div>
        <div class="studio-toolbar">
          <button type="button" class="tool-btn" id="rdPrev">← Prev</button>
          <span id="rdPageLbl" style="font-size:.85rem;font-weight:700;">Page ${curPage} / ${total}</span>
          <button type="button" class="tool-btn" id="rdNext">Next →</button>
          <button type="button" class="tool-btn" id="rdUndo" title="Undo">↶ Undo</button>
          <button type="button" class="tool-btn" id="rdRedo" title="Redo">↷ Redo</button>
          <span style="margin-left:auto;font-size:.8rem;color:var(--muted);">Drag on page to draw a redaction box</span>
        </div>
        <div class="studio-layout">
          <div class="studio-canvas-wrap">
            <div class="page-stage">
              <img id="rdImg" src="/api/pdf/page/${session.job_id}/${curPage}?dpi=130" alt="PDF Page ${curPage}" />
              <svg id="rdSvg" class="page-overlay-svg" viewBox="0 0 100 100" preserveAspectRatio="none"></svg>
            </div>
          </div>
          <aside class="studio-inspector">
            <h4>Search &amp; Redact Text</h4>
            <div style="display:flex;gap:6px;">
              <input id="rdTermInput" type="text" placeholder="Word, name, account #…" style="flex:1;padding:7px 9px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--ink);" />
              <button type="button" class="btn btn-ghost btn-sm" id="rdAddTerm">Add</button>
            </div>
            <div id="rdTermChips" style="display:flex;flex-wrap:wrap;gap:5px;"></div>

            <h4>Auto-Detect PII (Offline)</h4>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:.8rem;">
              <label><input type="checkbox" class="rdPii" value="email" /> Emails</label>
              <label><input type="checkbox" class="rdPii" value="phone" /> Phones</label>
              <label><input type="checkbox" class="rdPii" value="ssn" /> SSN</label>
              <label><input type="checkbox" class="rdPii" value="credit_card" /> Cards</label>
              <label><input type="checkbox" class="rdPii" value="iban" /> IBAN</label>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="rdPreviewHits">Preview Matching Boxes</button>

            <div class="field" style="gap:4px;">
              <label for="rdColor">Redaction Fill Color</label>
              <select id="rdColor">
                <option value="#000000">Solid Black (#000000)</option>
                <option value="#1f2937">Charcoal (#1f2937)</option>
                <option value="#ffffff">White (#FFFFFF)</option>
              </select>
            </div>
            <div class="field" style="gap:4px;">
              <label for="rdImgMode">Image Redaction</label>
              <select id="rdImgMode">
                <option value="pixels">Erase Covered Pixels Only (recommended)</option>
                <option value="remove">Remove Entire Touched Image</option>
              </select>
            </div>
            <label style="font-size:.8rem;"><input type="checkbox" id="rdScrub" checked /> Also scrub metadata, XMP, JS &amp; attachments</label>

            <h4>Marked Boxes (<span id="rdBoxCount">0</span>)</h4>
            <div id="rdBoxList" class="box-list"></div>

            <button type="button" class="btn btn-danger btn-md" id="rdApply">Permanently Redact PDF</button>
            <div id="rdStatus"></div>
          </aside>
        </div>
      `;

      const svg = root.querySelector("#rdSvg");
      const img = root.querySelector("#rdImg");

      const redraw = () => {
        const NS = "http://www.w3.org/2000/svg";
        svg.innerHTML = "";
        boxes.filter((b) => b.page === curPage).forEach((b) => {
          const r = document.createElementNS(NS, "rect");
          r.setAttribute("x", Math.min(b.x0_pct, b.x1_pct));
          r.setAttribute("y", Math.min(b.y0_pct, b.y1_pct));
          r.setAttribute("width", Math.abs(b.x1_pct - b.x0_pct));
          r.setAttribute("height", Math.abs(b.y1_pct - b.y0_pct));
          r.setAttribute("fill", "rgba(220,38,38,0.40)");
          r.setAttribute("stroke", "#DC2626");
          r.setAttribute("stroke-width", "0.5");
          r.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(r);
        });
        if (drawing) {
          const r = document.createElementNS(NS, "rect");
          r.setAttribute("x", Math.min(drawing.x0, drawing.x1));
          r.setAttribute("y", Math.min(drawing.y0, drawing.y1));
          r.setAttribute("width", Math.abs(drawing.x1 - drawing.x0));
          r.setAttribute("height", Math.abs(drawing.y1 - drawing.y0));
          r.setAttribute("fill", "rgba(220,38,38,0.25)");
          r.setAttribute("stroke", "#DC2626");
          r.setAttribute("stroke-dasharray", "1.5 1");
          r.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(r);
        }
        root.querySelector("#rdBoxCount").textContent = String(boxes.length);
        const list = root.querySelector("#rdBoxList");
        list.innerHTML = boxes
          .map(
            (b, i) => `
          <div class="box-item">
            <span>P${b.page} · ${this._esc(b.label || "Manual box")}</span>
            <button type="button" class="tool-btn" data-del-box="${i}" style="padding:2px 6px;">✕</button>
          </div>`
          )
          .join("");
        list.querySelectorAll("[data-del-box]").forEach((btn) => {
          btn.addEventListener("click", () => {
            pushRdUndo();
            boxes.splice(Number(btn.dataset.delBox), 1);
            redraw();
          });
        });

        const tc = root.querySelector("#rdTermChips");
        tc.innerHTML = terms
          .map((t, i) => `<span class="staged-chip">${this._esc(t)} <button type="button" data-del-term="${i}">✕</button></span>`)
          .join("");
        tc.querySelectorAll("[data-del-term]").forEach((btn) => {
          btn.addEventListener("click", () => {
            pushRdUndo();
            terms.splice(Number(btn.dataset.delTerm), 1);
            redraw();
          });
        });
      };

      const setPage = (p) => {
        curPage = Math.max(1, Math.min(total, p));
        root.querySelector("#rdPageLbl").textContent = `Page ${curPage} / ${total}`;
        img.src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=130`;
        redraw();
      };

      root.querySelector("#rdPrev").addEventListener("click", () => setPage(curPage - 1));
      root.querySelector("#rdNext").addEventListener("click", () => setPage(curPage + 1));
      root.querySelector("#rdUndo")?.addEventListener("click", () => {
        if (!rdUndo.length) return;
        rdRedo.push(JSON.parse(JSON.stringify({ boxes, terms })));
        const snap = rdUndo.pop();
        boxes = snap.boxes; terms = snap.terms;
        redraw();
      });
      root.querySelector("#rdRedo")?.addEventListener("click", () => {
        if (!rdRedo.length) return;
        rdUndo.push(JSON.parse(JSON.stringify({ boxes, terms })));
        const snap = rdRedo.pop();
        boxes = snap.boxes; terms = snap.terms;
        redraw();
      });

      svg.addEventListener("pointerdown", (e) => {
        const [x, y] = this._ptrPct(e, svg);
        drawing = { x0: x, y0: y, x1: x, y1: y };
        svg.setPointerCapture(e.pointerId);
        redraw();
      });
      svg.addEventListener("pointermove", (e) => {
        if (!drawing) return;
        const [x, y] = this._ptrPct(e, svg);
        drawing.x1 = x;
        drawing.y1 = y;
        redraw();
      });
      svg.addEventListener("pointerup", () => {
        if (!drawing) return;
        if (Math.abs(drawing.x1 - drawing.x0) > 0.8 && Math.abs(drawing.y1 - drawing.y0) > 0.6) {
          pushRdUndo();
          boxes.push({
            page: curPage,
            x0_pct: Math.min(drawing.x0, drawing.x1),
            y0_pct: Math.min(drawing.y0, drawing.y1),
            x1_pct: Math.max(drawing.x0, drawing.x1),
            y1_pct: Math.max(drawing.y0, drawing.y1),
            label: "Manual box",
          });
        }
        drawing = null;
        redraw();
      });

      const addTerm = () => {
        const inp = root.querySelector("#rdTermInput");
        const val = inp.value.trim();
        if (val && !terms.includes(val)) {
          pushRdUndo();
          terms.push(val);
          inp.value = "";
          redraw();
        }
      };
      root.querySelector("#rdAddTerm").addEventListener("click", addTerm);
      root.querySelector("#rdTermInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addTerm();
        }
      });

      root.querySelector("#rdPreviewHits").addEventListener("click", async () => {
        const piis = [...root.querySelectorAll(".rdPii:checked")].map((c) => c.value);
        if (!terms.length && !piis.length) {
          app.toast("Add a search term or tick a PII category first.", "error");
          return;
        }
        const fd = new FormData();
        fd.append("file", file);
        fd.append("terms", JSON.stringify(terms));
        fd.append("auto_pii", JSON.stringify(piis));
        try {
          const res = await window.FolioAPI.postForm("/api/pdf/redact-search", fd);
          res.matches.forEach((m) => {
            boxes.push({
              page: m.page,
              x0_pct: m.rect_pct[0],
              y0_pct: m.rect_pct[1],
              x1_pct: m.rect_pct[2],
              y1_pct: m.rect_pct[3],
              label: m.term.slice(0, 22),
            });
          });
          app.toast(`Found ${res.count} sensitive match(es).`, res.count ? "success" : "info");
          redraw();
        } catch (err) {
          app.toast(err.message, "error");
        }
      });

      root.querySelector("#rdApply").addEventListener("click", async () => {
        const piis = [...root.querySelectorAll(".rdPii:checked")].map((c) => c.value);
        const status = root.querySelector("#rdStatus");
        if (!boxes.length && !terms.length && !piis.length) {
          status.innerHTML = `<div class="error-card">Draw at least one box, add a search term, or select a PII detector.</div>`;
          return;
        }
        status.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill is-working" id="rdProg" style="width:2%"></div></div><div class="progress-meta"><span id="rdProgTxt">Starting redaction…</span><span id="rdPct">2%</span></div></div>`;
        const fd = new FormData();
        fd.append("file", file);
        fd.append("boxes", JSON.stringify(boxes));
        fd.append("terms", JSON.stringify(terms));
        fd.append("auto_pii", JSON.stringify(piis));
        fd.append("fill_color", root.querySelector("#rdColor").value);
        fd.append("remove_images_mode", root.querySelector("#rdImgMode").value);
        fd.append("scrub_metadata", root.querySelector("#rdScrub").checked ? "true" : "false");
        try {
          const res = await window.FolioAPI.postForm("/api/pdf/redact", fd, (pct, msg) => {
            const bar = root.querySelector("#rdProg");
            const txt = root.querySelector("#rdProgTxt");
            const pc = root.querySelector("#rdPct");
            if (bar) {
              bar.style.width = `${pct}%`;
              bar.classList.toggle("is-working", pct > 0 && pct < 100);
            }
            if (txt) txt.textContent = msg;
            if (pc) pc.textContent = `${pct}%`;
          });
          // Clean up inspection session immediately
          window.FolioAPI.deleteJob(session.job_id).catch(() => { });
          app.renderServerResult(status, res, "True Redaction");
          app.addRecent(res.filename, "True Redact", res.size_bytes, res.download_url, res.job_id, false);
        } catch (err) {
          status.innerHTML = `<div class="error-card"><strong>Redaction failed:</strong> ${this._esc(err.message)}</div>`;
        }
      });

      redraw();
    };

    renderShell();
  },

  /* ---------------- 2. MS WORD-STYLE DIRECT PDF EDITOR + SIGN & DRAW ---------------- */
  async mountEdit(root, file, app, initialTab = "direct") {
    if (!file) return;
    root.innerHTML = `<div class="muted">Opening PDF…</div>`;
    let session;
    try {
      session = await this._inspectFile(file);
    } catch (err) {
      root.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      return;
    }

    const total = session.info.page_count;
    let curPage = 1;
    let keepFormat = initialTab !== "sign";
    let activeTab = initialTab === "sign" ? "sign" : "direct";
    let pageCache = {};       // pageNum -> metadata & HTML
    let pageImagesCache = {}; // pageNum -> array of resizable images
    let imagesModified = {};  // pageNum -> bool
    let selectedImgId = null;
    let editedPages = {};     // pageNum -> { html, pad_left_pt, pad_top_pt, pad_right_pt }
    let fullDocHtmlCache = null;

    // Keep-original-format content-stream state
    let kfCache = {};
    let kfEdits = {};
    let kfSelectedId = null;
    let kfUploadedFont = null;
    let kfPendingWarnings = [];
    let kfUndoStack = [];
    let kfRedoStack = [];

    const cloneKfEdits = () => JSON.parse(JSON.stringify(kfEdits));
    const pushKfUndo = () => {
      kfUndoStack.push(cloneKfEdits());
      if (kfUndoStack.length > 40) kfUndoStack.shift();
      kfRedoStack = [];
    };
    const countAllKfEdits = () => Object.values(kfEdits).reduce((sum, pgMap) => sum + Object.keys(pgMap || {}).length, 0);

    // Load all locally bundled + system fonts dynamically for browser preview
    const ensureFontsLoaded = async () => {
      if (window._folioFontsLoaded) return window._folioFontsLoaded;
      try {
        const r = await fetch("/api/fonts");
        const data = await r.json();
        const fontsList = data.fonts || [];
        let styleEl = document.getElementById("folioDynamicFonts");
        if (!styleEl) {
          styleEl = document.createElement("style");
          styleEl.id = "folioDynamicFonts";
          document.head.appendChild(styleEl);
        }
        styleEl.textContent = fontsList
          .flatMap((f) => {
            const faces = [`@font-face { font-family: '${f.name}'; src: url('${f.url}'); font-weight: 400; font-style: normal; font-display: swap; }`];
            if (f.url_bold) faces.push(`@font-face { font-family: '${f.name}'; src: url('${f.url_bold}'); font-weight: 700; font-style: normal; font-display: swap; }`);
            if (f.url_italic) faces.push(`@font-face { font-family: '${f.name}'; src: url('${f.url_italic}'); font-weight: 400; font-style: italic; font-display: swap; }`);
            if (f.url_bold_italic) faces.push(`@font-face { font-family: '${f.name}'; src: url('${f.url_bold_italic}'); font-weight: 700; font-style: italic; font-display: swap; }`);
            return faces;
          })
          .join("\n");
        window._folioFontsLoaded = fontsList;
        return fontsList;
      } catch (_) {
        return [];
      }
    };

    const populateWdFontSelect = async (detectedFonts = []) => {
      const sel = root.querySelector("#wdFont");
      if (!sel) return;
      const fontsList = await ensureFontsLoaded();
      const prevVal = sel.value;
      const groups = [];
      if (detectedFonts && detectedFonts.length) {
        groups.push(
          `<optgroup label="Document Fonts (Detected)">${detectedFonts
            .map((df) => `<option value="${this._esc(df.css)}">${this._esc(df.name)}${df.pdf_font && df.pdf_font !== df.name ? ` (from ${this._esc(df.pdf_font)})` : ""}</option>`)
            .join("")}</optgroup>`
        );
      }
      if (fontsList.length) {
        groups.push(
          `<optgroup label="All Installed Fonts (${fontsList.length})">${fontsList
            .map((f) => `<option value="${this._esc(f.css)}">${this._esc(f.name)} — ${this._esc(f.category)}</option>`)
            .join("")}</optgroup>`
        );
      } else {
        groups.push(`<option value="Inter, Arial, sans-serif">Inter / Sans</option><option value="Georgia, 'Times New Roman', serif">Times / Serif</option><option value="'Courier New', monospace">Courier / Mono</option>`);
      }
      sel.innerHTML = groups.join("");
      if (prevVal && [...sel.options].some((o) => o.value === prevVal)) {
        sel.value = prevVal;
      } else if (detectedFonts && detectedFonts.length) {
        sel.value = detectedFonts[0].css;
      }
    };

    // Sign & Draw state + Zoom & Utility Drawer state
    let drawMode = "signature";
    let ops = [];
    let undone = [];
    let dragState = null;
    let pendingImgDataUrl = null;
    let sejdaZoom = 100;
    let showThumbs = false;
    let showInspector = true;
    let showFindBar = false;

    const updateApplyBadge = () => {
      const kfCnt = countAllKfEdits();
      const opCnt = ops.length;
      const lbl = root.querySelector("#sjChangeSummary");
      if (!lbl) return;
      const parts = [];
      if (kfCnt) parts.push(`${kfCnt} text edit${kfCnt === 1 ? "" : "s"}`);
      if (opCnt) parts.push(`${opCnt} overlay${opCnt === 1 ? "" : "s"}`);
      if (activeTab === "document") parts.push("Word mode");
      lbl.textContent = parts.length ? parts.join(" · ") : "No queued edits yet";
    };

    root.innerHTML = `
      <!-- CENTERED SEGMENTED TOP TOOLBAR -->
      <div class="sejda-bar-wrap">
        <div class="sejda-bar" role="toolbar" aria-label="PDF Editor tools">
          <button type="button" class="sejda-tool active" data-sj="text" title="Edit existing PDF text directly">
            <span class="sj-ico">Iᴀ</span><span>Text</span>
          </button>
          <button type="button" class="sejda-tool" data-sj="addtext" title="Click anywhere on the page to add brand-new text">
            <span class="sj-ico">T+</span><span>Add Text</span>
          </button>
          <button type="button" class="sejda-tool" data-sj="link" title="Add clickable web or page link">
            <span class="sj-ico">🔗</span><span>Links</span>
          </button>
          <div class="sejda-dd-wrap">
            <button type="button" class="sejda-tool sejda-dd-btn" data-sj-menu="forms" title="Quick checkmarks, crosses, dots, or fillable PDF forms">
              <span class="sj-ico">☑</span><span>Forms ▾</span>
            </button>
            <div class="sejda-dd-menu hidden" id="sjMenu-forms">
              <button type="button" class="sejda-dd-item" data-sj="checkmark">✓ Check mark</button>
              <button type="button" class="sejda-dd-item" data-sj="cross">✕ Cross (X)</button>
              <button type="button" class="sejda-dd-item" data-sj="dot">• Dot / Radio mark</button>
              <button type="button" class="sejda-dd-item" data-sj="forms">⊞ Open Fillable Forms Studio…</button>
            </div>
          </div>
          <button type="button" class="sejda-tool" data-sj="image" title="Insert an image onto the page">
            <span class="sj-ico">🖼</span><span>Images</span>
          </button>
          <button type="button" class="sejda-tool" data-sj="signature" title="Sign PDF (draw, type, or upload)">
            <span class="sj-ico">✒</span><span>Sign</span>
          </button>
          <button type="button" class="sejda-tool" data-sj="whiteout" title="Cover content with a whiteout box">
            <span class="sj-ico">▭</span><span>Whiteout</span>
          </button>
          <div class="sejda-dd-wrap">
            <button type="button" class="sejda-tool sejda-dd-btn" data-sj-menu="annotate" title="Highlight, underline, strikethrough, draw freehand, or add note">
              <span class="sj-ico">✎</span><span>Annotate ▾</span>
            </button>
            <div class="sejda-dd-menu hidden" id="sjMenu-annotate">
              <button type="button" class="sejda-dd-item" data-sj="highlight">▬ Highlight text</button>
              <button type="button" class="sejda-dd-item" data-sj="underline">U̲ Underline</button>
              <button type="button" class="sejda-dd-item" data-sj="strike">S̶ Strikethrough</button>
              <button type="button" class="sejda-dd-item" data-sj="ink">✎ Draw freehand</button>
              <button type="button" class="sejda-dd-item" data-sj="note">▣ Sticky note</button>
            </div>
          </div>
          <div class="sejda-dd-wrap">
            <button type="button" class="sejda-tool sejda-dd-btn" data-sj-menu="shapes" title="Add rectangle, circle/ellipse, line, or arrow">
              <span class="sj-ico">◇</span><span>Shapes ▾</span>
            </button>
            <div class="sejda-dd-menu hidden" id="sjMenu-shapes">
              <button type="button" class="sejda-dd-item" data-sj="rect">▭ Rectangle</button>
              <button type="button" class="sejda-dd-item" data-sj="ellipse">◯ Ellipse / Circle</button>
              <button type="button" class="sejda-dd-item" data-sj="line">╱ Line</button>
              <button type="button" class="sejda-dd-item" data-sj="arrow">↗ Arrow</button>
            </div>
          </div>
          <button type="button" class="sejda-tool" data-sj="word" title="Word-like reflow editor (all 46 fonts, lists, tables, DOCX)">
            <span class="sj-ico">W</span><span>Word Mode</span>
          </button>
          <button type="button" class="sejda-tool" id="sjUndoTop" title="Undo (Ctrl+Z)">
            <span class="sj-ico">↶</span><span>Undo</span>
          </button>
          <button type="button" class="sejda-tool" id="sjRedoTop" title="Redo (Ctrl+Y)">
            <span class="sj-ico">↷</span><span>Redo</span>
          </button>
        </div>
        <!-- Kept hidden for compatibility with existing tab handlers -->
        <div class="word-mode-tabs sr-only">
          <button type="button" class="word-tab active" data-tab="direct">Edit PDF</button>
          <button type="button" class="word-tab" data-tab="document">Word-like Mode</button>
          <button type="button" class="word-tab" data-tab="sign">Sign &amp; Draw</button>
        </div>
      </div>

      <!-- COMPACT PER-PAGE ACTION STRIP -->
      <div class="sejda-pagebar">
        <div class="sejda-pg-group sejda-pg-nav">
          <button type="button" class="sejda-mini sejda-nav-btn" id="sjPrevPg" title="Previous page">← Prev Page</button>
          <label class="sejda-pg-jump" title="Type page number and press Enter">
            <span>Page</span>
            <input type="number" id="sjPageInput" min="1" max="${total}" value="${curPage}" aria-label="Current page number" />
            <span>/ ${total}</span>
          </label>
          <button type="button" class="sejda-mini sejda-nav-btn" id="sjNextPg" title="Next page">Next Page →</button>
        </div>
        <button type="button" class="sejda-util-pill" id="sjScrollAllBtn" title="Toggle continuous scroll view across all pages">↕ All Pages (Scroll)</button>
        <div class="sejda-pg-group">
          <button type="button" class="sejda-mini" id="sjZoomOut" title="Zoom out">−</button>
          <span class="sejda-zoom-lbl" id="sjZoomLbl">100%</span>
          <button type="button" class="sejda-mini" id="sjZoomIn" title="Zoom in">+</button>
          <button type="button" class="sejda-mini" id="sjFindBtn" title="Find &amp; Replace on page">⌕ Find</button>
        </div>
        <label class="kf-toggle sejda-keep-toggle" title="Replace text directly inside the PDF content stream without rebuilding pages or changing fonts, images, links, or forms.">
          <input type="checkbox" id="chkKeepFormat" ${keepFormat ? "checked" : ""} />
          <span>Keep original format</span>
        </label>
        <div class="sejda-float-utils">
          <button type="button" class="sejda-util-btn" id="sjToggleThumbs" title="Toggle page thumbnails">▦</button>
          <button type="button" class="sejda-util-btn active" id="sjToggleAnnots" title="Show / hide overlay annotations">👁</button>
          <button type="button" class="sejda-util-btn active" id="sjToggleInsp" title="Toggle inspector &amp; edits queue">≡</button>
          <button type="button" class="sejda-util-btn" id="sjInsertPageQuick" title="Organize / insert blank page">＋</button>
        </div>
      </div>
      <div id="sjAllPagesScroll" class="sj-all-pages hidden" aria-label="All PDF pages continuous scroll"></div>

      <!-- COMPACT FIND & REPLACE BAR -->
      <div id="sjFindBar" class="sejda-findbar hidden">
        <input type="text" id="sjFindInp" placeholder="Find text on this page…" />
        <input type="text" id="sjRepInp" placeholder="Replace with…" />
        <button type="button" class="btn btn-primary btn-sm" id="sjRepApply">Replace All</button>
        <span id="sjFindMsg" class="muted" style="font-size:.78rem;"></span>
        <button type="button" class="sejda-mini" id="sjFindClose" style="margin-left:auto;">✕</button>
      </div>

      <!-- OPTIONAL THUMBNAILS STRIP -->
      <div id="sjThumbsStrip" class="sejda-thumbs hidden"></div>

      <!-- KEEP ORIGINAL FORMAT (TRUE CONTENT-STREAM EDITOR) -->
      <div id="kfPanel">
        <div class="studio-toolbar" style="margin-bottom:10px;flex-wrap:wrap;gap:8px;display:none;">
          <span id="kfSpanCount" class="kf-chip" style="font-size:.78rem;">Loading editable text…</span>
          <label class="kf-toggle" style="padding:3px 9px;font-size:.76rem;">
            <input type="checkbox" id="kfShowGuides" checked />
            <span>Show text outlines</span>
          </label>
          <button type="button" class="tool-btn" id="kfUndoBtn" title="Undo edit (Ctrl+Z)">↶ Undo</button>
          <button type="button" class="tool-btn" id="kfRedoBtn" title="Redo edit (Ctrl+Y)">↷ Redo</button>
          <span style="margin-left:auto;display:flex;gap:6px;align-items:center;">
            <button type="button" class="tool-btn" id="kfPrev">← Prev</button>
            <span id="kfPageLbl" style="font-size:.82rem;font-weight:700;padding:0 6px;">Page ${curPage} / ${total}</span>
            <button type="button" class="tool-btn" id="kfNext">Next →</button>
          </span>
        </div>
        <div id="kfScanBanner" class="error-card hidden" style="margin:0 0 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;"></div>
        <div class="studio-layout sejda-layout" id="kfLayoutGrid">
          <div class="studio-canvas-wrap sejda-canvas-wrap">
            <div class="page-stage" id="kfStage">
              <img id="kfImg" src="/api/pdf/page/${session.job_id}/${curPage}?dpi=150" alt="Page ${curPage}" />
              <div id="kfSpanLayer" class="kf-span-layer show-guides"></div>
            </div>
            <button type="button" class="sejda-insert-here" id="sjInsertHereKf" title="Insert or reorder pages in Organize PDF">＋ Insert page here</button>
          </div>
          <aside class="studio-inspector" id="kfInspectorPane">
            <h4>Edit Selected Text</h4>
            <div id="kfEditorBox" class="muted" style="font-size:.82rem;">Click any text directly on the page to place a blinking cursor and type in place. <kbd>Enter</kbd> = new line, <kbd>Tab</kbd> = next block, <kbd>Ctrl+Z/Y</kbd> = undo/redo, <kbd>Esc</kbd> = revert.</div>
            <div id="kfWarningsBox"></div>
            <h4 style="margin-top:6px;">Queued Edits (Page: <span id="kfEditCount">0</span> · Total: <span id="kfTotalEditCount">0</span>)</h4>
            <div id="kfEditList" class="box-list"></div>
          </aside>
        </div>
      </div>

      <!-- WORD-STYLE EDITOR PANEL -->
      <div id="wdPanel" class="hidden">
        <div class="word-ribbon" role="toolbar" aria-label="Document formatting toolbar">
          <div class="ribbon-group">
            <select id="wdBlock" class="ribbon-select" title="Paragraph style">
              <option value="P">Normal</option>
              <option value="H1">Heading 1</option>
              <option value="H2">Heading 2</option>
              <option value="H3">Heading 3</option>
            </select>
            <select id="wdFont" class="ribbon-select" title="Font family (preserves original PDF font + all 46 installed fonts)" style="max-width:190px;">
              <option value="Inter, Arial, sans-serif">Loading fonts…</option>
            </select>
            <select id="wdSizeSelect" class="ribbon-select" title="Font size (pt)" style="width:72px;">
              ${[6, 7, 8, 9, 10, 10.5, 11, 11.5, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 48, 60, 72].map((pt) => `<option value="${pt}" ${pt === 11 ? "selected" : ""}>${pt} pt</option>`).join("")}
            </select>
            <button type="button" class="ribbon-btn" id="wdSizeDown" title="Smaller text">A-</button>
            <button type="button" class="ribbon-btn" id="wdSizeUp" title="Larger text">A+</button>
          </div>
          <div class="ribbon-group">
            <button type="button" class="ribbon-btn" data-cmd="bold" title="Bold (Ctrl+B)"><strong>B</strong></button>
            <button type="button" class="ribbon-btn" data-cmd="italic" title="Italic (Ctrl+I)"><em>I</em></button>
            <button type="button" class="ribbon-btn" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
            <button type="button" class="ribbon-btn" data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
          </div>
          <div class="ribbon-group">
            <label title="Text color" style="display:inline-flex;align-items:center;gap:2px;font-size:.75rem;color:var(--muted);">A
              <input type="color" id="wdForeColor" class="ribbon-color" value="#17191F" />
            </label>
            <label title="Highlight color" style="display:inline-flex;align-items:center;gap:2px;font-size:.75rem;color:var(--muted);">H
              <input type="color" id="wdBackColor" class="ribbon-color" value="#FEF08A" />
            </label>
          </div>
          <div class="ribbon-group">
            <button type="button" class="ribbon-btn" data-cmd="justifyLeft" title="Align left">⫠</button>
            <button type="button" class="ribbon-btn" data-cmd="justifyCenter" title="Center">≡</button>
            <button type="button" class="ribbon-btn" data-cmd="justifyRight" title="Align right">⫡</button>
            <button type="button" class="ribbon-btn" data-cmd="justifyFull" title="Justify">▤</button>
            <button type="button" class="ribbon-btn" data-cmd="insertUnorderedList" title="Bullet list">• List</button>
            <button type="button" class="ribbon-btn" data-cmd="insertOrderedList" title="Numbered list">1. List</button>
            <select id="wdLineHeight" class="ribbon-select" title="Line spacing" style="width:74px;">
              <option value="1.0">1.0×</option>
              <option value="1.15">1.15×</option>
              <option value="1.38" selected>1.38×</option>
              <option value="1.5">1.5×</option>
              <option value="1.75">1.75×</option>
              <option value="2.0">2.0×</option>
            </select>
          </div>
          <div class="ribbon-group">
            <button type="button" class="ribbon-btn" id="wdInsertTable" title="Insert 3×3 table">Table</button>
            <label class="ribbon-btn" style="cursor:pointer;" title="Insert resizable image">+ Image<input type="file" id="wdInsertImageInp" accept="image/*" class="sr-only" /></label>
            <button type="button" class="ribbon-btn" id="wdPageBreak" title="Insert page break (Word-like Mode)">Page Break</button>
            <button type="button" class="ribbon-btn" data-cmd="undo" title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="ribbon-btn" data-cmd="redo" title="Redo (Ctrl+Y)">↷</button>
          </div>
          <div class="ribbon-group" id="wdPagerGroup" style="margin-left:auto;border-right:none;">
            <button type="button" class="ribbon-btn" id="wdPrev">← Prev</button>
            <span id="wdPageLbl" style="font-size:.82rem;font-weight:700;padding:0 6px;">Page ${curPage} / ${total}</span>
            <button type="button" class="ribbon-btn" id="wdNext">Next →</button>
          </div>
        </div>

        <div class="word-desk">
          <div class="word-page" id="wdPageSheet">
            <div class="word-img-layer" id="wdImgLayer"></div>
            <div class="word-editable" id="wdEditor" contenteditable="true" spellcheck="true" style="position:relative;z-index:8;"></div>
          </div>
          <div class="word-status-bar">
            <span id="wdHint">Click text to edit directly. Click any image to move or drag its corners to resize.</span>
            <span id="wdCounts">0 words · Page ${curPage} of ${total}</span>
          </div>
        </div>
      </div>

      <!-- SIGN & DRAW PANEL -->
      <div id="sgPanel" class="hidden">
        <div class="studio-toolbar" id="sgBar" style="flex-wrap:wrap;gap:5px;">
          <button type="button" class="tool-btn" data-mode="text">Add Text</button>
          <button type="button" class="tool-btn active" data-mode="signature">Sign</button>
          <button type="button" class="tool-btn" data-mode="image">Image</button>
          <button type="button" class="tool-btn" data-mode="link">Link</button>
          <button type="button" class="tool-btn" data-mode="whiteout">Whiteout</button>
          <button type="button" class="tool-btn" data-mode="checkmark">✓ Check</button>
          <button type="button" class="tool-btn" data-mode="cross">✕ Cross</button>
          <button type="button" class="tool-btn" data-mode="dot">• Dot</button>
          <button type="button" class="tool-btn" data-mode="highlight">Highlight</button>
          <button type="button" class="tool-btn" data-mode="underline">Underline</button>
          <button type="button" class="tool-btn" data-mode="strike">Strike</button>
          <button type="button" class="tool-btn" data-mode="ink">Draw</button>
          <button type="button" class="tool-btn" data-mode="rect">Rect</button>
          <button type="button" class="tool-btn" data-mode="ellipse">Circle</button>
          <button type="button" class="tool-btn" data-mode="line">Line</button>
          <button type="button" class="tool-btn" data-mode="arrow">Arrow</button>
          <button type="button" class="tool-btn" data-mode="note">Note</button>
          <span style="margin-left:auto;display:flex;gap:5px;align-items:center;">
            <button type="button" class="tool-btn" id="edUndo">Undo</button>
            <button type="button" class="tool-btn" id="edRedo">Redo</button>
            <button type="button" class="tool-btn" id="edPrev">←</button>
            <span id="edPageLbl" style="font-size:.82rem;font-weight:700;">${curPage}/${total}</span>
            <button type="button" class="tool-btn" id="edNext">→</button>
          </span>
        </div>
        <div class="studio-layout">
          <div class="studio-canvas-wrap">
            <div class="page-stage">
              <img id="edImg" src="/api/pdf/page/${session.job_id}/${curPage}?dpi=130" alt="Page ${curPage}" />
              <svg id="edSvg" class="page-overlay-svg" viewBox="0 0 100 100" preserveAspectRatio="none"></svg>
            </div>
          </div>
          <aside class="studio-inspector">
            <h4>Signature Pad (Draw / Type / Upload)</h4>
            <canvas id="sigCanvas" class="sig-pad" width="270" height="120"></canvas>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <input id="sigTyped" type="text" placeholder="Type name…" style="flex:1;min-width:90px;padding:5px 7px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--ink);" />
              <button type="button" class="tool-btn" id="sigUseTyped">Type</button>
              <button type="button" class="tool-btn" id="sigClear">Clear</button>
              <label class="tool-btn" style="cursor:pointer;">Upload<input type="file" id="sigUpload" accept="image/*" class="sr-only" /></label>
            </div>
            <div class="field"><label>Image Stamp</label><input type="file" id="edImgUpload" accept="image/*" /></div>
            <div class="field"><label>Add New Text (for Add Text tool)</label><input id="edNewTextVal" type="text" placeholder="Type text, then click page…" /></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <div class="field"><label>Font Size (pt)</label><input id="edNewTextSize" type="number" min="6" max="96" value="14" /></div>
              <div class="field"><label>Font</label><select id="edNewTextFont"><option value="helv">Helvetica</option><option value="hebo">Helvetica Bold</option><option value="heit">Helvetica Italic</option><option value="tiro">Times Roman</option><option value="tibo">Times Bold</option><option value="tiit">Times Italic</option><option value="cour">Courier Mono</option></select></div>
            </div>
            <div class="field"><label>Link URL / #page (for Links tool)</label><input id="edLinkUrl" type="text" placeholder="https://example.com or #2" /></div>
            <div class="field"><label>Draw / Highlight / Stamp Color</label><input id="edColor" type="color" value="#C69B45" style="height:34px;padding:2px;" /></div>
            <div class="field"><label>Whiteout Fill Color</label><input id="edWhiteColor" type="color" value="#FFFFFF" style="height:34px;padding:2px;" /></div>
            <div class="field"><label>Sticky Note Text</label><input id="edText" type="text" placeholder="Type note…" /></div>
            <h4>Markups (<span id="edCount">0</span>)</h4>
            <div id="edList" class="box-list"></div>
          </aside>
        </div>
      </div>

      <!-- SEJDA-STYLE STICKY BOTTOM APPLY CHANGES BAR -->
      <div class="sejda-apply-bar">
        <button type="button" class="btn btn-ghost btn-sm" id="sjBotPrev" title="Previous page">← Prev Page</button>
        <span id="sjBotPageLbl" class="muted" style="font-size:.82rem;font-weight:700;">Page ${curPage} / ${total}</span>
        <button type="button" class="btn btn-ghost btn-sm" id="sjBotNext" title="Next page">Next Page →</button>
        <span id="sjChangeSummary" class="muted" style="font-size:.82rem;">No queued edits yet</span>
        <button type="button" class="btn btn-primary btn-md sejda-apply-btn" id="wdSavePdf">Apply changes ›</button>
        <button type="button" class="btn btn-ghost btn-sm" id="wdExportDocx">Export .DOCX</button>
      </div>

      <div id="edStatus"></div>
    `;

    const kfPanel = root.querySelector("#kfPanel");
    const chkKeepFormat = root.querySelector("#chkKeepFormat");
    const wdPanel = root.querySelector("#wdPanel");
    const sgPanel = root.querySelector("#sgPanel");
    const wdSheet = root.querySelector("#wdPageSheet");
    const wdEditor = root.querySelector("#wdEditor");
    const wdImgLayer = root.querySelector("#wdImgLayer");
    const wdCounts = root.querySelector("#wdCounts");
    const wdHint = root.querySelector("#wdHint");
    const wdPagerGroup = root.querySelector("#wdPagerGroup");
    const wdPageLbl = root.querySelector("#wdPageLbl");
    let currentFontPt = 11;

    // Pre-warm fonts cache without clobbering detected document fonts in #wdFont
    ensureFontsLoaded();

    // Activate tabbed ribbon, Outline, Ruler, Track Changes, Comments, TOC & Exports
    if (window.DocEditorUI && typeof window.DocEditorUI.enhance === "function") {
      window.DocEditorUI.enhance(wdPanel, wdEditor, wdSheet, { getFileName: () => (file ? file.name : "document") });
    }

    const renderImageLayer = () => {
      wdImgLayer.innerHTML = "";
      if (activeTab !== "direct") return;
      const imgs = pageImagesCache[curPage] || [];
      const meta = pageCache[curPage] || { page_width: 595, page_height: 842 };

      imgs.forEach((im) => {
        const box = document.createElement("div");
        box.className = "word-img-box" + (selectedImgId === im.id ? " selected" : "");
        box.style.left = `${im.x0}%`;
        box.style.top = `${im.y0}%`;
        box.style.width = `${Math.max(2, im.x1 - im.x0)}%`;
        box.style.height = `${Math.max(2, im.y1 - im.y0)}%`;

        const wPt = Math.round(((im.x1 - im.x0) / 100) * meta.page_width);
        const hPt = Math.round(((im.y1 - im.y0) / 100) * meta.page_height);

        box.innerHTML = `
          <img src="${im.dataUrl}" alt="PDF Image" draggable="false" />
          <div class="img-toolbar-pop">
            <span>${wPt}×${hPt}pt</span>
            <button type="button" data-img-act="replace">Replace</button>
            <button type="button" class="danger" data-img-act="delete">Delete</button>
          </div>
          <div class="img-handle nw" data-h="nw"></div>
          <div class="img-handle ne" data-h="ne"></div>
          <div class="img-handle sw" data-h="sw"></div>
          <div class="img-handle se" data-h="se"></div>
        `;

        box.addEventListener("pointerdown", (ev) => {
          if (ev.target.dataset.imgAct) return;
          ev.stopPropagation();
          selectedImgId = im.id;
          const handle = ev.target.dataset.h || null;
          const sheetRect = wdSheet.getBoundingClientRect();
          const startX = ev.clientX, startY = ev.clientY;
          const orig = { x0: im.x0, y0: im.y0, x1: im.x1, y1: im.y1 };
          const aspect = (orig.x1 - orig.x0) / Math.max(0.1, orig.y1 - orig.y0);

          const onMove = (me) => {
            const dx = ((me.clientX - startX) / Math.max(1, sheetRect.width)) * 100;
            const dy = ((me.clientY - startY) / Math.max(1, sheetRect.height)) * 100;
            if (!handle) {
              const w = orig.x1 - orig.x0, h = orig.y1 - orig.y0;
              im.x0 = Math.max(0, Math.min(100 - w, orig.x0 + dx));
              im.y0 = Math.max(0, Math.min(100 - h, orig.y0 + dy));
              im.x1 = im.x0 + w;
              im.y1 = im.y0 + h;
            } else {
              if (handle.includes("e")) im.x1 = Math.max(orig.x0 + 3, Math.min(100, orig.x1 + dx));
              if (handle.includes("w")) im.x0 = Math.max(0, Math.min(orig.x1 - 3, orig.x0 + dx));
              if (handle.includes("s")) im.y1 = Math.max(orig.y0 + 3, Math.min(100, orig.y1 + dy));
              if (handle.includes("n")) im.y0 = Math.max(0, Math.min(orig.y1 - 3, orig.y0 + dy));
              if (me.shiftKey) {
                const nw = im.x1 - im.x0;
                im.y1 = Math.min(100, im.y0 + nw / aspect);
              }
            }
            box.style.left = `${im.x0}%`;
            box.style.top = `${im.y0}%`;
            box.style.width = `${im.x1 - im.x0}%`;
            box.style.height = `${im.y1 - im.y0}%`;
            const popSpan = box.querySelector(".img-toolbar-pop span");
            if (popSpan) {
              popSpan.textContent = `${Math.round(((im.x1 - im.x0) / 100) * meta.page_width)}×${Math.round(((im.y1 - im.y0) / 100) * meta.page_height)}pt`;
            }
            imagesModified[curPage] = true;
          };

          const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            renderImageLayer();
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          renderImageLayer();
        });

        box.querySelector('[data-img-act="delete"]').addEventListener("click", (ev) => {
          ev.stopPropagation();
          pageImagesCache[curPage] = (pageImagesCache[curPage] || []).filter((x) => x.id !== im.id);
          imagesModified[curPage] = true;
          selectedImgId = null;
          renderImageLayer();
        });

        box.querySelector('[data-img-act="replace"]').addEventListener("click", (ev) => {
          ev.stopPropagation();
          const fi = document.createElement("input");
          fi.type = "file"; fi.accept = "image/*";
          fi.onchange = () => {
            const f = fi.files[0]; if (!f) return;
            const rd = new FileReader();
            rd.onload = () => {
              im.dataUrl = rd.result;
              imagesModified[curPage] = true;
              renderImageLayer();
            };
            rd.readAsDataURL(f);
          };
          fi.click();
        });

        wdImgLayer.appendChild(box);
      });
    };

    wdEditor.addEventListener("pointerdown", () => {
      if (selectedImgId) { selectedImgId = null; renderImageLayer(); }
    });

    root.querySelector("#wdInsertImageInp").addEventListener("change", (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        const probe = new Image();
        probe.onload = () => {
          const meta = pageCache[curPage] || { page_width: 595, page_height: 842 };
          const wPct = Math.min(48, Math.max(18, (probe.width / Math.max(1, meta.page_width)) * 30));
          const hPct = Math.min(48, (wPct * (meta.page_width / meta.page_height)) * (probe.height / Math.max(1, probe.width)));
          const id = `new_${Date.now()}`;
          pageImagesCache[curPage] = pageImagesCache[curPage] || [];
          pageImagesCache[curPage].push({ id, x0: 12, y0: 20, x1: 12 + wPct, y1: 20 + hPct, dataUrl: rd.result, keepAspect: false });
          imagesModified[curPage] = true;
          selectedImgId = id;
          renderImageLayer();
          app.toast("Image added — drag to move or pull corners to resize.", "success");
        };
        probe.src = rd.result;
      };
      rd.readAsDataURL(f);
      ev.target.value = "";
    });

    const updateCounts = () => {
      const txt = (wdEditor.innerText || "").trim();
      const words = txt ? txt.split(/\s+/).length : 0;
      wdCounts.textContent = activeTab === "document"
        ? `${words} words · Continuous document (${total} source page${total === 1 ? "" : "s"})`
        : `${words} words · Page ${curPage} of ${total}`;
    };

    const stashCurrentDirectEdit = () => {
      if (activeTab !== "direct") return;
      const meta = pageCache[curPage];
      if (!meta) return;
      editedPages[curPage] = {
        page: curPage,
        html: wdEditor.innerHTML,
        pad_left_pt: meta.pad_left_pt,
        pad_top_pt: meta.pad_top_pt,
        pad_right_pt: meta.pad_right_pt,
        replace_images: Boolean(imagesModified[curPage]),
        images: imagesModified[curPage] ? (pageImagesCache[curPage] || []) : undefined,
      };
    };

    const loadDirectPage = async (pg) => {
      curPage = Math.max(1, Math.min(total, pg));
      wdPageLbl.textContent = `Page ${curPage} / ${total}`;
      wdPagerGroup.classList.remove("hidden");
      wdSheet.classList.remove("is-flow");
      wdHint.textContent = "Click text to edit directly. Click any image to move or drag its corners to resize.";
      wdEditor.innerHTML = `<p style="color:#475569;">Loading editable text &amp; images…</p>`;

      if (!pageCache[curPage]) {
        const res = await fetch(`/api/pdf/page-html/${session.job_id}/${curPage}`);
        if (!res.ok) throw new Error("Failed to extract page text.");
        pageCache[curPage] = await res.json();
      }
      if (!pageImagesCache[curPage]) {
        try {
          const ir = await fetch(`/api/pdf/page-images/${session.job_id}/${curPage}`);
          const idata = await ir.json();
          pageImagesCache[curPage] = idata.images || [];
        } catch (_) {
          pageImagesCache[curPage] = [];
        }
      }
      const meta = pageCache[curPage];
      // Strip text AND embedded images from background PNG so images are live resizable elements with zero ghosts!
      wdSheet.style.backgroundImage = `url('/api/pdf/page-bg/${session.job_id}/${curPage}?dpi=150&strip_images=true')`;
      const aspect = meta.page_height / Math.max(1, meta.page_width);
      wdSheet.style.minHeight = `${Math.round(794 * aspect)}px`;
      wdEditor.style.padding = `${meta.pad_top_pct}% ${meta.pad_right_pct}% 6% ${meta.pad_left_pct}%`;

      if (editedPages[curPage]) {
        wdEditor.innerHTML = editedPages[curPage].html;
      } else if (meta.has_text) {
        wdEditor.innerHTML = meta.html;
      } else {
        wdEditor.innerHTML = `<p><br></p>`;
        wdHint.textContent = "No selectable text found — run OCR PDF first or start typing.";
      }
      renderImageLayer();
      await populateWdFontSelect(meta.detected_fonts || []);
      updateCounts();
    };

    const loadFullWordDoc = async () => {
      wdPagerGroup.classList.add("hidden");
      wdSheet.classList.add("is-flow");
      wdSheet.style.backgroundImage = "none";
      wdSheet.style.minHeight = "920px";
      wdEditor.style.padding = "0";
      wdImgLayer.innerHTML = "";
      wdHint.textContent = "Word-like mode — click anywhere to edit with automatic wrapping, reflow, lists, tables & original fonts.";
      if (fullDocHtmlCache === null) {
        wdEditor.innerHTML = `<p style="color:#475569;">Building Word-like document with original fonts…</p>`;
        const res = await fetch(`/api/pdf/doc-html/${session.job_id}`);
        if (!res.ok) throw new Error("Failed to extract full document.");
        const data = await res.json();
        fullDocHtmlCache = data.html || "<p></p>";
        await populateWdFontSelect(data.detected_fonts || []);
      } else {
        await populateWdFontSelect([]);
      }
      wdEditor.innerHTML = fullDocHtmlCache;
      updateCounts();
    };

    wdEditor.addEventListener("input", () => {
      updateCounts();
      if (activeTab === "direct") stashCurrentDirectEdit();
      if (activeTab === "document") fullDocHtmlCache = wdEditor.innerHTML;
    });

    // MS Word Ribbon commands
    const exec = (cmd, val = null) => {
      wdEditor.focus();
      document.execCommand(cmd, false, val);
      wdEditor.dispatchEvent(new Event("input"));
    };
    root.querySelectorAll("[data-cmd]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault()); // keep text selection alive!
      btn.addEventListener("click", () => exec(btn.dataset.cmd));
    });
    root.querySelector("#wdBlock").addEventListener("change", (e) => exec("formatBlock", e.target.value));
    root.querySelector("#wdFont").addEventListener("change", (e) => {
      const fam = e.target.value;
      wdEditor.focus();
      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        const span = document.createElement("span");
        span.style.fontFamily = fam;
        try {
          range.surroundContents(span);
        } catch (_) {
          const frag = range.extractContents();
          span.appendChild(frag);
          range.insertNode(span);
        }
        wdEditor.dispatchEvent(new Event("input"));
      } else {
        exec("fontName", fam.split(",")[0].replace(/['"]/g, "").trim());
      }
    });
    root.querySelector("#wdForeColor").addEventListener("input", (e) => exec("foreColor", e.target.value));
    root.querySelector("#wdBackColor").addEventListener("input", (e) => exec("hiliteColor", e.target.value));

    const applyExactPtSize = (pt) => {
      currentFontPt = Math.max(7, Math.min(72, Math.round(pt)));
      const sizeSel = root.querySelector("#wdSizeSelect");
      if (sizeSel && [...sizeSel.options].some((o) => Number(o.value) === currentFontPt)) {
        sizeSel.value = String(currentFontPt);
      }
      wdEditor.focus();
      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        const span = document.createElement("span");
        span.style.fontSize = `${currentFontPt}pt`;
        try {
          range.surroundContents(span);
        } catch (_) {
          const frag = range.extractContents();
          span.appendChild(frag);
          range.insertNode(span);
        }
        wdEditor.dispatchEvent(new Event("input"));
      } else {
        wdEditor.style.fontSize = `${currentFontPt}pt`;
      }
    };
    const applyPtSize = (delta) => applyExactPtSize(currentFontPt + delta);
    root.querySelector("#wdSizeSelect")?.addEventListener("change", (e) => applyExactPtSize(Number(e.target.value)));
    root.querySelector("#wdLineHeight")?.addEventListener("change", (e) => {
      const lh = e.target.value;
      wdEditor.focus();
      const sel = window.getSelection();
      let block = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      while (block && block !== wdEditor && !/^(P|H1|H2|H3|DIV|LI)$/.test(block.tagName)) block = block.parentElement;
      if (block && block !== wdEditor) {
        block.style.lineHeight = lh;
      } else {
        wdEditor.style.lineHeight = lh;
      }
      wdEditor.dispatchEvent(new Event("input"));
    });

    // Live toolbar sync: show the actual font, size, bold, italic, underline & alignment at cursor!
    const syncToolbarToSelection = () => {
      if (wdPanel.classList.contains("hidden")) return;
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode || !wdEditor.contains(sel.anchorNode)) return;
      const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
      if (!el) return;
      const cs = window.getComputedStyle(el);
      const px = parseFloat(cs.fontSize);
      if (px > 0) {
        const pt = Math.round(px * 0.75 * 10) / 10;
        currentFontPt = pt;
        const sizeSel = root.querySelector("#wdSizeSelect");
        if (sizeSel) {
          let exact = [...sizeSel.options].find((o) => Math.abs(Number(o.value) - pt) < 0.15);
          if (!exact) {
            exact = document.createElement("option");
            exact.value = String(pt);
            exact.textContent = `${pt} pt`;
            sizeSel.appendChild(exact);
          }
          sizeSel.value = exact.value;
        }
      }
      const famClean = (cs.fontFamily || "").split(",")[0].replace(/['"]/g, "").trim().toLowerCase();
      const fontSel = root.querySelector("#wdFont");
      if (fontSel && famClean) {
        for (const opt of fontSel.options) {
          if (opt.value.toLowerCase().includes(famClean) || opt.textContent.toLowerCase().startsWith(famClean)) {
            fontSel.value = opt.value;
            break;
          }
        }
      }
      ["bold", "italic", "underline", "strikeThrough", "justifyLeft", "justifyCenter", "justifyRight", "justifyFull"].forEach((cmd) => {
        const btn = root.querySelector(`[data-cmd="${cmd}"]`);
        if (btn) {
          try { btn.classList.toggle("is-active", document.queryCommandState(cmd)); } catch (_) {}
        }
      });
    };
    document.addEventListener("selectionchange", syncToolbarToSelection);
    root.querySelector("#wdSizeDown").addEventListener("mousedown", (e) => e.preventDefault());
    root.querySelector("#wdSizeUp").addEventListener("mousedown", (e) => e.preventDefault());
    root.querySelector("#wdSizeDown").addEventListener("click", () => applyPtSize(-1));
    root.querySelector("#wdSizeUp").addEventListener("click", () => applyPtSize(1));

    root.querySelector("#wdInsertTable").addEventListener("mousedown", (e) => e.preventDefault());
    root.querySelector("#wdInsertTable").addEventListener("click", () => {
      const tbl = `<table style="border-collapse:collapse;width:100%;margin:8pt 0;"><tr><th>Header 1</th><th>Header 2</th><th>Header 3</th></tr><tr><td>Cell 1</td><td>Cell 2</td><td>Cell 3</td></tr><tr><td>Cell 4</td><td>Cell 5</td><td>Cell 6</td></tr></table><p><br></p>`;
      exec("insertHTML", tbl);
    });
    root.querySelector("#wdPageBreak").addEventListener("mousedown", (e) => e.preventDefault());
    root.querySelector("#wdPageBreak").addEventListener("click", () => {
      exec("insertHTML", `<hr data-page-break="true" style="border:none;border-top:1px dashed #CBD5E1;margin:18pt 0;"><p><br></p>`);
    });

    root.querySelector("#wdPrev").addEventListener("click", async () => { stashCurrentDirectEdit(); await loadDirectPage(curPage - 1); });
    root.querySelector("#wdNext").addEventListener("click", async () => { stashCurrentDirectEdit(); await loadDirectPage(curPage + 1); });

    const renderKfWarnings = async (warnings) => {
      const box = root.querySelector("#kfWarningsBox");
      if (!warnings || !warnings.length) { box.innerHTML = ""; return; }
      const fontsList = await ensureFontsLoaded();
      box.innerHTML = warnings.map((w, wi) => {
        if (w.status === "missing_glyphs") {
          const opts = fontsList.map((f) => `<option value="${this._esc(f.key)}">${this._esc(f.name)} (${f.category})</option>`).join("");
          return `<div class="kf-warn-card" data-wi="${wi}">
            <strong>Missing glyph(s) in embedded font</strong>
            <div>${this._esc(w.message)}</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              <label class="tool-btn" style="cursor:pointer;text-align:center;">Upload full .ttf / .otf font<input type="file" accept=".ttf,.otf" class="sr-only kf-upload-font" data-span="${this._esc(w.span_id)}" /></label>
              <div style="display:flex;gap:6px;">
                <select class="ribbon-select kf-fb-select" data-span="${this._esc(w.span_id)}" style="flex:1;">
                  <option value="">Choose closest font…</option>${opts}
                </select>
                <button type="button" class="tool-btn kf-fb-apply" data-span="${this._esc(w.span_id)}">Use</button>
              </div>
            </div>
          </div>`;
        }
        if (w.status === "overflow") {
          return `<div class="kf-warn-card" data-wi="${wi}">
            <strong>New text is wider than original space</strong>
            <div>${this._esc(w.message)}</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button type="button" class="tool-btn kf-ov-btn" data-span="${this._esc(w.span_id)}" data-act="reduce_spacing">Reduce spacing</button>
              <button type="button" class="tool-btn kf-ov-btn" data-span="${this._esc(w.span_id)}" data-act="reduce_size">Reduce size</button>
              <button type="button" class="tool-btn kf-ov-btn" data-span="${this._esc(w.span_id)}" data-act="allow_overflow">Allow overflow</button>
            </div>
          </div>`;
        }
        return `<div class="kf-warn-card"><strong>${this._esc(w.status.replace(/_/g, " "))}</strong><div>${this._esc(w.message)}</div></div>`;
      }).join("");

      box.querySelectorAll(".kf-ov-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sid = btn.dataset.span;
          if (kfEdits[curPage]?.[sid]) {
            kfEdits[curPage][sid].overflow_action = btn.dataset.act;
            kfPendingWarnings = kfPendingWarnings.filter((w) => w.span_id !== sid);
            renderKfWarnings(kfPendingWarnings);
            renderKfInspector();
            app.toast("Overflow option applied — click Save as PDF.", "success");
          }
        });
      });
      box.querySelectorAll(".kf-fb-apply").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sid = btn.dataset.span;
          const sel = box.querySelector(`.kf-fb-select[data-span="${sid}"]`);
          if (!sel || !sel.value) { app.toast("Select a replacement font first.", "error"); return; }
          if (kfEdits[curPage]?.[sid]) {
            kfEdits[curPage][sid].fallback_font_key = sel.value;
            kfPendingWarnings = kfPendingWarnings.filter((w) => w.span_id !== sid);
            renderKfWarnings(kfPendingWarnings);
            renderKfInspector();
            app.toast("Replacement font selected — click Save as PDF.", "success");
          }
        });
      });
      box.querySelectorAll(".kf-upload-font").forEach((inp) => {
        inp.addEventListener("change", () => {
          const f = inp.files[0];
          if (!f) return;
          kfUploadedFont = f;
          const sid = inp.dataset.span;
          if (kfEdits[curPage]?.[sid]) {
            kfEdits[curPage][sid].fallback_font_key = "upload:custom";
            kfPendingWarnings = kfPendingWarnings.filter((w) => w.span_id !== sid);
            renderKfWarnings(kfPendingWarnings);
            renderKfInspector();
            app.toast(`Font '${f.name}' ready — click Save as PDF.`, "success");
          }
        });
      });
    };

    const renderKfEditList = () => {
      const items = Object.values(kfEdits[curPage] || {});
      root.querySelector("#kfEditCount").textContent = String(items.length);
      const totEl = root.querySelector("#kfTotalEditCount");
      if (totEl) totEl.textContent = String(countAllKfEdits());
      const list = root.querySelector("#kfEditList");
      if (!items.length) {
        list.innerHTML = `<div class="muted" style="font-size:.78rem;">No edits queued on this page yet.</div>`;
        return;
      }
      list.innerHTML = items.map((ed) => `
        <div class="box-item">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${this._esc(ed.old_text)} → <strong>${this._esc(ed.new_text)}</strong></span>
          <button type="button" class="tool-btn" data-kf-del="${this._esc(ed.span_id)}" style="padding:2px 6px;">✕</button>
        </div>`).join("");
      list.querySelectorAll("[data-kf-del]").forEach((b) => {
        b.addEventListener("click", () => {
          pushKfUndo();
          delete kfEdits[curPage][b.dataset.kfDel];
          kfPendingWarnings = kfPendingWarnings.filter((w) => w.span_id !== b.dataset.kfDel);
          renderKfWarnings(kfPendingWarnings);
          renderKfOverlay();
          renderKfInspector();
          renderKfEditList();
          scheduleLiveCheck();
        });
      });
    };

    // Debounced live background check (surfaces missing glyphs / overflow automatically while typing or deleting)
    let _kfLiveTimer = null;
    const scheduleLiveCheck = () => {
      if (_kfLiveTimer) clearTimeout(_kfLiveTimer);
      const badge = root.querySelector("#sjChangeSummary");
      const list = Object.values(kfEdits[curPage] || {});
      if (!list.length) {
        kfPendingWarnings = [];
        renderKfWarnings([]);
        updateApplyBadge();
        return;
      }
      if (badge) badge.textContent = `Checking ${countAllKfEdits()} edit${countAllKfEdits() === 1 ? "" : "s"}…`;
      _kfLiveTimer = setTimeout(async () => {
        try {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("page_num", String(curPage));
          fd.append("edits", JSON.stringify(Object.values(kfEdits[curPage] || {})));
          fd.append("dry_run", "true");
          const resp = await fetch("/api/pdf/stream-edit", { method: "POST", body: fd });
          if (!resp.ok) { updateApplyBadge(); return; }
          const data = await resp.json();
          kfPendingWarnings = data.warnings || [];
          renderKfWarnings(kfPendingWarnings);
          if (badge) {
            const cnt = countAllKfEdits();
            badge.textContent = kfPendingWarnings.length
              ? `${cnt} edit${cnt === 1 ? "" : "s"} · ${kfPendingWarnings.length} warning${kfPendingWarnings.length === 1 ? "" : "s"}`
              : `${cnt} edit${cnt === 1 ? "" : "s"} · Live synced ✓`;
          }
        } catch (_) {
          updateApplyBadge();
        }
      }, 650);
    };

    // Helper: carry queued Text-mode edits automatically into Word-mode HTML when switching tabs
    const applyKfEditsToHtml = (html, pageFilter = null) => {
      let out = String(html || "");
      const pages = pageFilter ? [pageFilter] : Object.keys(kfEdits);
      for (const pg of pages) {
        const map = kfEdits[pg] || {};
        for (const ed of Object.values(map)) {
          if (!ed || ed.old_text === ed.new_text || !ed.old_text) continue;
          const escOld = this._esc(ed.old_text);
          const escNew = this._esc(ed.new_text).replace(/\n/g, "<br>");
          if (out.includes(escOld)) out = out.replace(escOld, escNew);
          else if (out.includes(ed.old_text)) out = out.replace(ed.old_text, escNew);
        }
      }
      return out;
    };

    const renderKfInspector = () => {
      const box = root.querySelector("#kfEditorBox");
      const meta = kfCache[curPage];
      if (!meta || meta.is_scanned) {
        box.innerHTML = `<div class="muted">No selectable text spans on this page.</div>`;
        return;
      }
      const sp = (meta.spans || []).find((s) => s.span_id === kfSelectedId);
      if (!sp) {
        box.innerHTML = `<div class="muted">Click any text on the page to edit it while keeping its exact embedded font, size, color, spacing &amp; rotation.</div>`;
        return;
      }
      const queued = kfEdits[curPage]?.[sp.span_id];
      const val = queued ? queued.new_text : sp.text;
      const curFs = queued?.font_size ?? sp.font_size;
      const curCol = queued?.color_hex || sp.color_hex || "#000000";
      const curDx = Number(queued?.dx_pt || 0);
      const curDy = Number(queued?.dy_pt || 0);
      const curFb = queued?.fallback_font_key || "";
      const allFonts = window._folioFontsLoaded || [];
      const fontOpts = `<option value="">Keep original (${this._esc(sp.font_name)})</option>` + allFonts.map((f) => `<option value="${this._esc(f.key)}" ${curFb === f.key ? "selected" : ""}>${this._esc(f.name)} (${this._esc(f.category)})</option>`).join("");
      box.innerHTML = `
        <div class="kf-meta-row" style="margin-bottom:8px;">
          <span class="kf-chip">${this._esc(sp.font_name)}${sp.is_subset ? " (subset)" : ""}</span>
          ${sp.matched_font_name && sp.matched_font_name !== sp.font_name ? `<span class="kf-chip" title="Preview typeface matched locally">→ ${this._esc(sp.matched_font_name)}${sp.font_matched === false ? " (approx)" : ""}</span>` : ""}
          <span class="kf-chip">${sp.effective_size || sp.font_size} pt</span>
          <span class="kf-chip"><span class="kf-swatch" style="background:${this._esc(sp.color_hex)};"></span>${this._esc(sp.color_hex)}</span>
          ${sp.is_bold ? `<span class="kf-chip">Bold</span>` : ""}
          ${sp.is_italic ? `<span class="kf-chip">Italic</span>` : ""}
          ${sp.script ? `<span class="kf-chip" title="Auto-detected script">🌐 ${this._esc(sp.script)}</span>` : ""}
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label>Original</label>
          <div style="font-size:.8rem;padding:5px 8px;background:var(--surface);border:1px solid var(--border);border-radius:7px;color:var(--muted);">${this._esc(sp.text)}</div>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label for="kfNewText">New text <small class="muted" style="font-weight:400;">(edits directly on page; Enter = newline)</small></label>
          <textarea id="kfNewText" rows="2" style="resize:vertical;font-family:inherit;line-height:1.3;">${this._esc(val)}</textarea>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label for="kfFontOverride">Font family</label>
          <select id="kfFontOverride" class="ribbon-select" style="width:100%;">${fontOpts}</select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
          <div class="field"><label for="kfSizeOverride">Size (pt)</label><input id="kfSizeOverride" type="number" min="4" max="144" step="0.5" value="${curFs}" /></div>
          <div class="field"><label for="kfColorOverride">Color</label><input id="kfColorOverride" type="color" value="${/^#[0-9a-f]{6}$/i.test(curCol) ? curCol : "#000000"}" style="height:34px;padding:2px;" /></div>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label>Move text position (pt)</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:center;">
            <input id="kfDxOverride" type="number" step="1" value="${curDx}" title="Horizontal shift (+ right, - left)" />
            <input id="kfDyOverride" type="number" step="1" value="${curDy}" title="Vertical shift (+ down, - up)" />
          </div>
          <div style="display:flex;gap:4px;margin-top:4px;">
            <button type="button" class="tool-btn" data-kf-nudge="-4,0" title="Left 4pt">←</button>
            <button type="button" class="tool-btn" data-kf-nudge="0,-4" title="Up 4pt">↑</button>
            <button type="button" class="tool-btn" data-kf-nudge="0,4" title="Down 4pt">↓</button>
            <button type="button" class="tool-btn" data-kf-nudge="4,0" title="Right 4pt">→</button>
            <button type="button" class="tool-btn" data-kf-nudge="reset" style="margin-left:auto;">Reset pos</button>
          </div>
        </div>
        ${queued?.overflow_action ? `<div class="muted" style="font-size:.76rem;margin-bottom:6px;">Overflow mode: <strong>${this._esc(queued.overflow_action.replace(/_/g, " "))}</strong></div>` : ""}
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="kfStageBtn">Done</button>
          <button type="button" class="btn btn-ghost btn-sm" id="kfDeleteBtn" style="color:var(--redact);">Delete Text</button>
          <button type="button" class="btn btn-ghost btn-sm" id="kfRevertBtn">Revert</button>
        </div>
      `;
      const ensureQueued = () => {
        kfEdits[curPage] = kfEdits[curPage] || {};
        if (!kfEdits[curPage][sp.span_id]) {
          kfEdits[curPage][sp.span_id] = { span_id: sp.span_id, old_text: sp.text, new_text: inp.value };
        }
        return kfEdits[curPage][sp.span_id];
      };
      const syncInlineStyle = () => {
        const inlineInp = root.querySelector(`.kf-inline-input[data-sid="${CSS.escape(sp.span_id)}"]`);
        const q = kfEdits[curPage]?.[sp.span_id];
        if (inlineInp && q) {
          if (q.color_hex) inlineInp.style.color = q.color_hex;
          if (q.font_size && kfCache[curPage]?.page_height) {
            const imgEl = root.querySelector("#kfImg");
            const sc = imgEl?.clientHeight ? imgEl.clientHeight / kfCache[curPage].page_height : 1;
            inlineInp.style.fontSize = `${Math.max(6, q.font_size * sc)}px`;
          }
          if (typeof inlineInp._autoSize === "function") inlineInp._autoSize();
        }
      };
      const inp = box.querySelector("#kfNewText");
      let sideSnap = false;
      const commitFromSide = () => {
        if (!sideSnap) { pushKfUndo(); sideSnap = true; }
        const nt = inp.value;
        kfEdits[curPage] = kfEdits[curPage] || {};
        const prev = kfEdits[curPage][sp.span_id] || {};
        const hasStyle = prev.fallback_font_key || prev.font_size !== undefined || prev.color_hex || prev.dx_pt || prev.dy_pt;
        if (nt === sp.text && !hasStyle) {
          delete kfEdits[curPage][sp.span_id];
        } else {
          kfEdits[curPage][sp.span_id] = { ...prev, span_id: sp.span_id, old_text: sp.text, new_text: nt };
        }
        const inlineInp = root.querySelector(`.kf-inline-input[data-sid="${CSS.escape(sp.span_id)}"]`);
        if (inlineInp) {
          if (inlineInp.value !== nt) inlineInp.value = nt;
          inlineInp.style.fontFamily = guessCssFont(sp.font_name, nt, sp.auto_css_family || "");
          if (typeof inlineInp._autoSize === "function") inlineInp._autoSize();
        }
        renderKfEditList();
        scheduleLiveCheck();
      };
      inp.addEventListener("input", commitFromSide);
      box.querySelector("#kfFontOverride")?.addEventListener("change", (e) => {
        pushKfUndo();
        const q = ensureQueued();
        q.fallback_font_key = e.target.value || undefined;
        renderKfEditList();
        scheduleLiveCheck();
      });
      box.querySelector("#kfSizeOverride")?.addEventListener("change", (e) => {
        pushKfUndo();
        const q = ensureQueued();
        const v = parseFloat(e.target.value);
        if (v >= 4 && v <= 144) q.font_size = v;
        syncInlineStyle();
        renderKfEditList();
        scheduleLiveCheck();
      });
      box.querySelector("#kfColorOverride")?.addEventListener("input", (e) => {
        const q = ensureQueued();
        q.color_hex = e.target.value;
        syncInlineStyle();
        renderKfEditList();
      });
      box.querySelector("#kfDxOverride")?.addEventListener("change", (e) => {
        pushKfUndo(); ensureQueued().dx_pt = parseFloat(e.target.value) || 0; renderKfEditList();
      });
      box.querySelector("#kfDyOverride")?.addEventListener("change", (e) => {
        pushKfUndo(); ensureQueued().dy_pt = parseFloat(e.target.value) || 0; renderKfEditList();
      });
      box.querySelectorAll("[data-kf-nudge]").forEach((nb) => nb.addEventListener("click", () => {
        pushKfUndo();
        const q = ensureQueued();
        if (nb.dataset.kfNudge === "reset") { q.dx_pt = 0; q.dy_pt = 0; }
        else {
          const [ndx, ndy] = nb.dataset.kfNudge.split(",").map(Number);
          q.dx_pt = Math.round(((q.dx_pt || 0) + ndx) * 10) / 10;
          q.dy_pt = Math.round(((q.dy_pt || 0) + ndy) * 10) / 10;
        }
        renderKfInspector();
        renderKfEditList();
      }));
      box.querySelector("#kfDeleteBtn")?.addEventListener("click", () => {
        pushKfUndo();
        const q = ensureQueued();
        q.new_text = "";
        kfSelectedId = null;
        renderKfOverlay(false);
        renderKfEditList();
        renderKfInspector();
        scheduleLiveCheck();
        app.toast("Text marked for deletion — click Apply changes › to save.", "info");
      });
      inp.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
          e.preventDefault(); kfUndo(); return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
          e.preventDefault(); kfRedo(); return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          pushKfUndo();
          if (kfEdits[curPage]) delete kfEdits[curPage][sp.span_id];
          kfSelectedId = null;
          renderKfOverlay(false);
          renderKfEditList();
          renderKfInspector();
          scheduleLiveCheck();
        }
        // Enter creates a natural newline in the multiline textarea
      });
      box.querySelector("#kfStageBtn").addEventListener("click", () => {
        kfSelectedId = null;
        renderKfOverlay();
        renderKfInspector();
      });
      box.querySelector("#kfRevertBtn").addEventListener("click", () => {
        pushKfUndo();
        if (kfEdits[curPage]) delete kfEdits[curPage][sp.span_id];
        kfPendingWarnings = kfPendingWarnings.filter((w) => w.span_id !== sp.span_id);
        renderKfWarnings(kfPendingWarnings);
        renderKfOverlay();
        renderKfEditList();
        renderKfInspector();
        scheduleLiveCheck();
      });
    };

    // Sample rendered page pixel color at (xPct, yPct) so inline edits blend seamlessly into table headers & tinted regions
    let _bgCanvas = null, _bgCanvasSrc = "";
    const samplePageBg = (xPct, yPct) => {
      const img = root.querySelector("#kfImg");
      if (!img || !img.complete || !img.naturalWidth) return "#FFFFFF";
      try {
        if (!_bgCanvas || _bgCanvasSrc !== img.src) {
          _bgCanvas = document.createElement("canvas");
          _bgCanvas.width = img.naturalWidth;
          _bgCanvas.height = img.naturalHeight;
          _bgCanvas.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0);
          _bgCanvasSrc = img.src;
        }
        const cx = Math.max(0, Math.min(_bgCanvas.width - 1, Math.round((xPct / 100) * _bgCanvas.width)));
        const cy = Math.max(0, Math.min(_bgCanvas.height - 1, Math.round((yPct / 100) * _bgCanvas.height)));
        const px = _bgCanvas.getContext("2d", { willReadFrequently: true }).getImageData(cx, cy, 1, 1).data;
        return `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
      } catch (_) {
        return "#FFFFFF";
      }
    };

    const guessCssFont = (fontName, textSample = "", autoCss = "") => {
      const t = String(textSample || "");
      // Auto-recognize Indian, CJK, Thai, RTL, Cyrillic & Greek scripts immediately while typing
      if (/[\u0900-\u0DFF]/.test(t)) return "'Nirmala UI', 'Noto Sans', sans-serif";
      if (/[\u0E00-\u0E7F]/.test(t)) return "'Leelawadee UI', sans-serif";
      if (/[\uAC00-\uD7AF]/.test(t)) return "'Malgun Gothic', sans-serif";
      if (/[\u3040-\u30FF]/.test(t)) return "'Yu Gothic', 'MS Gothic', sans-serif";
      if (/[\u4E00-\u9FFF]/.test(t)) return "'Microsoft YaHei', 'Yu Gothic', sans-serif";
      if (/[\u0590-\u06FF]/.test(t)) return "'Segoe UI', Arial, sans-serif";
      if (/[\u0370-\u04FF]/.test(t)) return "Arial, 'Segoe UI', sans-serif";
      if (autoCss) return autoCss;

      // Match exact subset-stripped PDF font name against ALL 46 locally loaded fonts!
      const loaded = window._folioFontsLoaded || [];
      const cleaned = String(fontName || "").replace(/^[A-Z]{6}\+/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (cleaned && loaded.length) {
        for (const f of loaded) {
          const fl = f.name.toLowerCase().replace(/[^a-z0-9]/g, "");
          if (fl && (cleaned.includes(fl) || (cleaned.length >= 4 && fl.includes(cleaned)))) {
            return f.css;
          }
        }
      }
      const low = String(fontName || "").toLowerCase();
      if (low.includes("courier") || low.includes("mono") || low.includes("sftt") || low.includes("consol")) {
        return "'Courier New', Courier, monospace";
      }
      if (low.includes("times") || low.includes("rom") || low.includes("serif") || low.includes("georgia") || low.includes("lora") || low.includes("merri") || low.includes("garamond") || low.includes("palat") || low.includes("cambria")) {
        return "Georgia, 'Times New Roman', serif";
      }
      return "Inter, Arial, Helvetica, sans-serif";
    };

    const kfUndo = () => {
      if (!kfUndoStack.length) return;
      kfRedoStack.push(cloneKfEdits());
      kfEdits = kfUndoStack.pop();
      renderKfOverlay(false);
      renderKfEditList();
      renderKfInspector();
    };
    const kfRedo = () => {
      if (!kfRedoStack.length) return;
      kfUndoStack.push(cloneKfEdits());
      kfEdits = kfRedoStack.pop();
      renderKfOverlay(false);
      renderKfEditList();
      renderKfInspector();
    };
    root.querySelector("#kfUndoBtn")?.addEventListener("click", kfUndo);
    root.querySelector("#kfRedoBtn")?.addEventListener("click", kfRedo);

    const activateSpan = (sid, focusInline = true) => {
      kfSelectedId = sid;
      renderKfOverlay(focusInline);
      renderKfInspector();
    };

    const renderKfOverlay = (focusInline = false) => {
      const layer = root.querySelector("#kfSpanLayer");
      const img = root.querySelector("#kfImg");
      const meta = kfCache[curPage];
      const showGuides = root.querySelector("#kfShowGuides")?.checked !== false;
      layer.classList.toggle("show-guides", showGuides);
      if (!meta || meta.is_scanned) { layer.innerHTML = ""; return; }
      const pageEd = kfEdits[curPage] || {};
      const stageW = img.clientWidth || img.parentElement?.clientWidth || 0;
      const stageH = img.clientHeight || 0;
      const pxScale = meta.page_height > 0 && stageH > 0
        ? stageH / meta.page_height
        : (meta.page_width > 0 && stageW > 0 ? stageW / meta.page_width : 1.0);
      const spans = meta.spans || [];

      layer.innerHTML = "";
      spans.forEach((sp, idx) => {
        const b = sp.bbox_pct;
        const ed = pageEd[sp.span_id];
        const wPct = Math.max(1.4, b.x1 - b.x0);
        const hPct = Math.max(1.4, b.y1 - b.y0);
        const effPt = (ed && ed.font_size) ? Number(ed.font_size) : (sp.effective_size || sp.font_size);
        const fsPx = Math.max(6, effPt * pxScale);
        const ff = guessCssFont(sp.font_name, ed ? ed.new_text : sp.text, sp.auto_css_family || "");
        const dispColor = (ed && ed.color_hex) ? ed.color_hex : (sp.color_hex || "#000000");
        const fw = String(sp.font_weight || (sp.is_bold ? 700 : 400));
        const fst = sp.is_italic ? "italic" : "normal";
        const lsPx = sp.tc ? `${(sp.tc * pxScale).toFixed(2)}px` : "normal";
        const wsPx = sp.tw ? `${(sp.tw * pxScale).toFixed(2)}px` : "normal";
        const tzScale = sp.tz && Math.abs(sp.tz - 100) > 1 ? sp.tz / 100 : 1;
        const transforms = [];
        if (ed && (ed.dx_pt || ed.dy_pt)) transforms.push(`translate(${((ed.dx_pt || 0) * pxScale).toFixed(1)}px, ${((ed.dy_pt || 0) * pxScale).toFixed(1)}px)`);
        if (sp.rotation_deg) transforms.push(`rotate(${-sp.rotation_deg}deg)`);
        if (tzScale !== 1) transforms.push(`scaleX(${tzScale.toFixed(3)})`);

        // Active block -> TRUE DIRECT MULTI-LINE <textarea> RIGHT ON THE PAGE (like MS Word!)
        if (kfSelectedId === sp.span_id) {
          const bgCol = samplePageBg(Math.max(0.2, b.x0 - 0.3), b.y0 + hPct * 0.5);
          const inp = document.createElement("textarea");
          inp.rows = 1;
          inp.className = "kf-inline-input";
          inp.dataset.sid = sp.span_id;
          const curVal = ed ? ed.new_text : sp.text;
          inp.value = curVal;
          inp.spellcheck = true;
          inp.style.left = `${b.x0}%`;
          inp.style.top = `${b.y0}%`;
          inp.style.minWidth = `${wPct}%`;
          inp.style.width = `${Math.max(wPct, Math.min(96 - b.x0, wPct * (Math.max(1, curVal.length) / Math.max(1, sp.text.length)) + 1.5))}%`;
          inp.style.minHeight = `${Math.max(hPct, 1.8)}%`;
          inp.style.fontSize = `${fsPx}px`;
          inp.style.fontFamily = ff;
          inp.style.fontWeight = fw;
          inp.style.fontStyle = fst;
          inp.style.letterSpacing = lsPx;
          inp.style.wordSpacing = wsPx;
          inp.style.lineHeight = "1.02";
          inp.style.color = dispColor;
          inp.style.background = bgCol;
          if (transforms.length) {
            inp.style.transformOrigin = "left bottom";
            inp.style.transform = transforms.join(" ");
          }

          let snapshotPushed = false;
          const autoSizeTextarea = () => {
            const longest = Math.max(1, ...inp.value.split("\n").map((ln) => ln.length));
            const ratio = Math.max(1, longest + 0.5) / Math.max(1, sp.text.length);
            inp.style.width = `${Math.max(wPct, Math.min(96 - b.x0, wPct * ratio))}%`;
            inp.style.height = "auto";
            inp.style.height = `${Math.max(inp.scrollHeight, Math.round(fsPx * 1.15))}px`;
          };
          inp._autoSize = autoSizeTextarea;

          inp.addEventListener("input", () => {
            if (!snapshotPushed) { pushKfUndo(); snapshotPushed = true; }
            const nt = inp.value;
            kfEdits[curPage] = kfEdits[curPage] || {};
            if (nt === sp.text) {
              delete kfEdits[curPage][sp.span_id];
            } else {
              const prev = kfEdits[curPage][sp.span_id] || {};
              kfEdits[curPage][sp.span_id] = { ...prev, span_id: sp.span_id, old_text: sp.text, new_text: nt };
            }
            autoSizeTextarea();
            inp.style.fontFamily = guessCssFont(sp.font_name, nt, sp.auto_css_family || "");
            const sideInp = root.querySelector("#kfNewText");
            if (sideInp && sideInp.value !== nt) sideInp.value = nt;
            renderKfEditList();
            scheduleLiveCheck();
          });

          inp.addEventListener("keydown", (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
              e.preventDefault();
              kfUndo();
              return;
            }
            if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
              e.preventDefault();
              kfRedo();
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              pushKfUndo();
              if (kfEdits[curPage]) delete kfEdits[curPage][sp.span_id];
              kfSelectedId = null;
              renderKfOverlay(false);
              renderKfEditList();
              renderKfInspector();
              scheduleLiveCheck();
            } else if (e.key === "Tab") {
              e.preventDefault();
              const nextIdx = (idx + (e.shiftKey ? -1 : 1) + spans.length) % spans.length;
              activateSpan(spans[nextIdx].span_id, true);
            }
            // Enter creates a natural newline inside the textarea (Word-like!)
          });

          inp.addEventListener("click", (e) => e.stopPropagation());
          layer.appendChild(inp);
          autoSizeTextarea();
          if (focusInline) {
            requestAnimationFrame(() => {
              inp.focus();
              inp.setSelectionRange(inp.value.length, inp.value.length);
            });
          }
          return;
        }

        // Delete confirmation visually: show subtle strikethrough slot instead of invisible div
        if (ed && ed.new_text === "") {
          const bgCol = samplePageBg(Math.max(0.2, b.x0 - 0.3), b.y0 + hPct * 0.5);
          const delDiv = document.createElement("div");
          delDiv.className = "kf-inline-edited";
          delDiv.dataset.sid = sp.span_id;
          delDiv.textContent = " ";
          delDiv.title = `Deleted: "${sp.text}" (click to restore/edit)`;
          delDiv.style.left = `${b.x0}%`;
          delDiv.style.top = `${b.y0}%`;
          delDiv.style.width = `${wPct}%`;
          delDiv.style.height = `${hPct}%`;
          delDiv.style.background = bgCol;
          delDiv.style.outline = "1px dashed rgba(220,38,38,0.65)";
          delDiv.addEventListener("click", (e) => { e.stopPropagation(); activateSpan(sp.span_id, true); });
          layer.appendChild(delDiv);
          return;
        }
        // Edited (inactive) line -> render the new wording SEAMLESSLY right on the page!
        if (ed) {
          const bgCol = samplePageBg(Math.max(0.2, b.x0 - 0.3), b.y0 + hPct * 0.5);
          const div = document.createElement("div");
          div.className = "kf-inline-edited";
          div.dataset.sid = sp.span_id;
          div.textContent = ed.new_text;
          div.title = `${sp.text} → ${ed.new_text} (click to edit again)`;
          div.style.left = `${b.x0}%`;
          div.style.top = `${b.y0}%`;
          div.style.minWidth = `${wPct}%`;
          div.style.minHeight = `${hPct}%`;
          div.style.fontSize = `${fsPx}px`;
          div.style.fontFamily = ff;
          div.style.fontWeight = fw;
          div.style.fontStyle = fst;
          div.style.letterSpacing = lsPx;
          div.style.wordSpacing = wsPx;
          div.style.color = dispColor;
          div.style.background = bgCol;
          div.style.display = "block";
          div.style.whiteSpace = "pre-wrap";
          div.style.lineHeight = "1.02";
          if (transforms.length) {
            div.style.transformOrigin = "left bottom";
            div.style.transform = transforms.join(" ");
          }
          div.addEventListener("click", (e) => { e.stopPropagation(); activateSpan(sp.span_id, true); });
          layer.appendChild(div);
          return;
        }

        // Unedited line -> clean clickable hotspot
        const boxEl = document.createElement("div");
        boxEl.className = "kf-span-box";
        boxEl.dataset.sid = sp.span_id;
        boxEl.title = `${sp.text} (${sp.font_name}, ${sp.font_size}pt) — click to edit directly`;
        boxEl.style.left = `${b.x0}%`;
        boxEl.style.top = `${b.y0}%`;
        boxEl.style.width = `${wPct}%`;
        boxEl.style.height = `${hPct}%`;
        boxEl.addEventListener("click", (e) => { e.stopPropagation(); activateSpan(sp.span_id, true); });
        layer.appendChild(boxEl);
      });
    };

    // Clicking blank area of the page commits the active inline edit smoothly
    root.querySelector("#kfStage").addEventListener("click", () => {
      if (kfSelectedId) {
        kfSelectedId = null;
        renderKfOverlay(false);
        renderKfInspector();
      }
    });
    root.querySelector("#kfImg").addEventListener("load", () => {
      _bgCanvas = null;
      if (kfCache[curPage]) renderKfOverlay(false);
    });
    let kfResizeTimer = null;
    window.addEventListener("resize", () => {
      if (!document.body.contains(root)) return;
      clearTimeout(kfResizeTimer);
      kfResizeTimer = setTimeout(() => {
        if (activeTab === "direct" && keepFormat && kfCache[curPage]) renderKfOverlay(false);
      }, 120);
    });

    root.querySelector("#kfShowGuides")?.addEventListener("change", () => renderKfOverlay());

    const loadKfPage = async (pg) => {
      await ensureFontsLoaded();
      curPage = Math.max(1, Math.min(total, pg));
      root.querySelector("#kfPageLbl").textContent = `Page ${curPage} / ${total}`;
      root.querySelector("#kfImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=150`;
      const cntEl = root.querySelector("#kfSpanCount");
      if (cntEl) cntEl.textContent = "Reading page text…";
      if (!kfCache[curPage]) {
        const r = await fetch(`/api/pdf/stream-spans/${session.job_id}/${curPage}`);
        if (!r.ok) throw new Error("Failed to inspect PDF content stream.");
        kfCache[curPage] = await r.json();
      }
      const meta = kfCache[curPage];
      const banner = root.querySelector("#kfScanBanner");
      if (meta.is_scanned) {
        if (cntEl) cntEl.textContent = "Scanned page (0 editable lines)";
        banner.innerHTML = `<span>${this._esc(meta.scan_message || "This page appears to be scanned (no selectable text layer). Run OCR PDF first.")}</span><button type="button" class="btn btn-primary btn-sm" id="kfOpenOcrBtn">Run OCR PDF</button>`;
        banner.classList.remove("hidden");
        banner.querySelector("#kfOpenOcrBtn")?.addEventListener("click", () => app.openTool("ocr", [file]));
      } else {
        if (cntEl) cntEl.textContent = `${(meta.spans || []).length} editable text line${(meta.spans || []).length === 1 ? "" : "s"} — click any box to edit`;
        banner.classList.add("hidden");
      }
      kfSelectedId = null;
      kfPendingWarnings = [];
      renderKfWarnings([]);
      renderKfOverlay();
      renderKfInspector();
      renderKfEditList();
    };

    root.querySelector("#kfPrev").addEventListener("click", () => loadKfPage(curPage - 1));
    root.querySelector("#kfNext").addEventListener("click", () => loadKfPage(curPage + 1));

    const syncVisibleEditor = async () => {
      if (activeTab === "sign") {
        kfPanel.classList.add("hidden");
        wdPanel.classList.add("hidden");
        sgPanel.classList.remove("hidden");
        root.querySelector("#edPageLbl").textContent = `${curPage}/${total}`;
        root.querySelector("#edImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=130`;
        redrawSvg();
      } else if (activeTab === "direct" && keepFormat) {
        wdPanel.classList.add("hidden");
        sgPanel.classList.add("hidden");
        kfPanel.classList.remove("hidden");
        await loadKfPage(curPage);
      } else {
        kfPanel.classList.add("hidden");
        sgPanel.classList.add("hidden");
        wdPanel.classList.remove("hidden");
        if (activeTab === "document") {
          await loadFullWordDoc();
          if (countAllKfEdits() > 0) {
            wdEditor.innerHTML = applyKfEditsToHtml(wdEditor.innerHTML);
            fullDocHtmlCache = wdEditor.innerHTML;
          }
        } else {
          await loadDirectPage(curPage);
          if (kfEdits[curPage] && Object.keys(kfEdits[curPage]).length > 0) {
            wdEditor.innerHTML = applyKfEditsToHtml(wdEditor.innerHTML, curPage);
            stashCurrentDirectEdit();
          }
        }
      }
    };

    chkKeepFormat.addEventListener("change", async () => {
      keepFormat = chkKeepFormat.checked;
      if (keepFormat && activeTab === "document") {
        activeTab = "direct";
        root.querySelectorAll(".word-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === "direct"));
      }
      await syncVisibleEditor();
    });

    // Tab switching
    root.querySelectorAll(".word-tab").forEach((tab) => {
      tab.addEventListener("click", async () => {
        if (activeTab === "direct" && !keepFormat) stashCurrentDirectEdit();
        if (activeTab === "document") fullDocHtmlCache = wdEditor.innerHTML;
        activeTab = tab.dataset.tab;
        if (activeTab === "document") {
          keepFormat = false;
          chkKeepFormat.checked = false;
        }
        root.querySelectorAll(".word-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === activeTab));
        await syncVisibleEditor();
      });
    });

    // Unified Apply changes › (chains multi-page stream edits + overlay ops into ONE genuine PDF!)
    const savePdfBtn = root.querySelector("#wdSavePdf");
    let saveBusy = false;
    savePdfBtn.addEventListener("click", async () => {
      if (saveBusy) return;
      saveBusy = true;
      savePdfBtn.disabled = true;
      const origSaveLbl = savePdfBtn.textContent;
      savePdfBtn.textContent = "Saving…";
      const status = root.querySelector("#edStatus");
      status.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill is-working" id="edSaveBar" style="width:8%"></div></div><div class="progress-meta"><span id="edSaveMsg">Applying edits to PDF…</span><span id="edSavePct">8%</span></div></div>`;
      const setSaveProg = (pct, msg) => {
        const b = root.querySelector("#edSaveBar"), m = root.querySelector("#edSaveMsg"), p = root.querySelector("#edSavePct");
        if (b) { b.style.width = `${pct}%`; b.classList.toggle("is-working", pct > 0 && pct < 100); }
        if (m) m.textContent = msg;
        if (p) p.textContent = `${pct}%`;
      };
      try {
        let res;
        if (activeTab === "document") {
          fullDocHtmlCache = wdEditor.innerHTML;
          const fd = new FormData();
          fd.append("file", file);
          fd.append("mode", "document");
          fd.append("full_html", fullDocHtmlCache);
          res = await window.FolioAPI.postForm("/api/pdf/save-word-edit", fd, setSaveProg);
        } else if (activeTab === "direct" && !keepFormat) {
          stashCurrentDirectEdit();
          const edits = Object.values(editedPages);
          if (!edits.length) {
            const meta = pageCache[curPage] || { pad_left_pt: 36, pad_top_pt: 36, pad_right_pt: 36 };
            edits.push({
              page: curPage,
              html: wdEditor.innerHTML,
              pad_left_pt: meta.pad_left_pt,
              pad_top_pt: meta.pad_top_pt,
              pad_right_pt: meta.pad_right_pt,
              replace_images: Boolean(imagesModified[curPage]),
              images: imagesModified[curPage] ? (pageImagesCache[curPage] || []) : undefined,
            });
          }
          const fd = new FormData();
          fd.append("file", file);
          fd.append("mode", "direct");
          fd.append("page_edits", JSON.stringify(edits));
          res = await window.FolioAPI.postForm("/api/pdf/save-word-edit", fd, setSaveProg);
        } else {
          // Collect queued in-place text edits across ALL pages + all Sejda overlay ops
          const byPage = {};
          for (const [pgKey, pgMap] of Object.entries(kfEdits)) {
            const arr = Object.values(pgMap || {});
            if (arr.length) byPage[pgKey] = arr;
          }
          const hasStream = Object.keys(byPage).length > 0;
          const hasOps = ops.length > 0;

          if (!hasStream && !hasOps) {
            const meta = kfCache[curPage];
            if (meta?.is_scanned) {
              status.innerHTML = `<div class="error-card">${this._esc(meta.scan_message)}</div>`;
              return;
            }
            status.innerHTML = `<div class="error-card">Make at least one change first (edit text, add a link, whiteout, image, signature, or shape).</div>`;
            return;
          }

          let workingFile = file;
          if (hasStream) {
            const fd = new FormData();
            fd.append("file", file);
            fd.append("page_num", String(curPage));
            fd.append("edits", JSON.stringify(Object.values(kfEdits[curPage] || {})));
            fd.append("all_page_edits", JSON.stringify(byPage));
            if (kfUploadedFont) {
              fd.append("font_file", kfUploadedFont);
              fd.append("font_upload_key", "upload:custom");
            }
            const resp = await fetch("/api/pdf/stream-edit", { method: "POST", body: fd });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.detail || "Failed to save content-stream edits.");
            if (data.status === "needs_confirmation" || data.status === "scanned_page") {
              kfPendingWarnings = data.warnings || [];
              await renderKfWarnings(kfPendingWarnings);
              if (!showInspector) root.querySelector("#sjToggleInsp")?.click();
              status.innerHTML = `<div class="error-card"><strong>Action needed before saving:</strong> ${this._esc(data.message || "Please resolve the warning(s) in the inspector panel.")}</div>`;
              return;
            }
            if (!hasOps) {
              res = data;
            } else {
              // Chain intermediate PDF blob into overlay pass!
              const dl = await fetch(data.download_url);
              const blob = await dl.blob();
              workingFile = new File([blob], file.name, { type: "application/pdf" });
            }
          }

          if (hasOps) {
            const fd2 = new FormData();
            fd2.append("file", workingFile);
            fd2.append("operations", JSON.stringify(ops));
            res = await window.FolioAPI.postForm("/api/pdf/edit", fd2, setSaveProg);
          }

          app.renderServerResult(status, res, "Edited PDF");
          if (res.job_id) {
            const pv = document.createElement("div");
            pv.style.cssText = "margin-top:14px;border:1px solid var(--border);border-radius:10px;padding:10px;background:var(--surface-2);text-align:center;";
            pv.innerHTML = `<div class="muted" style="font-size:.8rem;font-weight:600;margin-bottom:8px;">Preview of Saved Page ${curPage} (actual output PDF)</div><img src="/api/pdf/page/${res.job_id}/${curPage}?dpi=130" style="max-width:100%;box-shadow:var(--shadow-md);background:#fff;border-radius:4px;" alt="Saved PDF preview" />`;
            status.appendChild(pv);
          }
          status.scrollIntoView({ behavior: "smooth", block: "nearest" });
          app.addRecent(res.filename, "Edit PDF", res.size_bytes, res.download_url, res.job_id, false);
          return;
        }
        app.renderServerResult(status, res, "Edited PDF");
        status.scrollIntoView({ behavior: "smooth", block: "nearest" });
        app.addRecent(res.filename, "Edit PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        status.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      } finally {
        saveBusy = false;
        savePdfBtn.disabled = false;
        savePdfBtn.textContent = origSaveLbl;
      }
    });

    // Export current edited document straight to real MS Word (.DOCX)
    root.querySelector("#wdExportDocx").addEventListener("click", async () => {
      const status = root.querySelector("#edStatus");
      try {
        let html = wdEditor.innerHTML;
        if (activeTab === "direct") {
          stashCurrentDirectEdit();
          html = editedPages[curPage] ? editedPages[curPage].html : wdEditor.innerHTML;
        } else if (activeTab === "sign" && fullDocHtmlCache) {
          html = fullDocHtmlCache;
        }
        const fd = new FormData();
        fd.append("html_content", html);
        fd.append("filename", file.name.replace(/\.pdf$/i, "") + "_edited.docx");
        const res = await window.FolioAPI.postForm("/api/pdf/html-to-docx", fd);
        app.renderServerResult(status, res, "Export .DOCX");
        app.addRecent(res.filename, "PDF → DOCX", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        status.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      }
    });

    // ---- Sign & Draw panel wiring ----
    const sigCanvas = root.querySelector("#sigCanvas");
    const sctx = sigCanvas.getContext("2d");
    sctx.lineWidth = 2.6; sctx.lineCap = "round"; sctx.strokeStyle = "#0F172A";
    let sigDraw = false;
    sigCanvas.addEventListener("pointerdown", (e) => {
      sigDraw = true;
      const r = sigCanvas.getBoundingClientRect();
      sctx.beginPath();
      sctx.moveTo(((e.clientX - r.left) / r.width) * sigCanvas.width, ((e.clientY - r.top) / r.height) * sigCanvas.height);
    });
    sigCanvas.addEventListener("pointermove", (e) => {
      if (!sigDraw) return;
      const r = sigCanvas.getBoundingClientRect();
      sctx.lineTo(((e.clientX - r.left) / r.width) * sigCanvas.width, ((e.clientY - r.top) / r.height) * sigCanvas.height);
      sctx.stroke();
    });
    window.addEventListener("pointerup", () => { sigDraw = false; });
    root.querySelector("#sigClear").addEventListener("click", () => sctx.clearRect(0, 0, sigCanvas.width, sigCanvas.height));
    root.querySelector("#sigUseTyped").addEventListener("click", () => {
      const name = root.querySelector("#sigTyped").value.trim() || "Signature";
      sctx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
      sctx.font = "italic 34px Georgia, serif"; sctx.fillStyle = "#0F172A";
      sctx.fillText(name, 14, 72);
    });
    root.querySelector("#sigUpload").addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        const im = new Image();
        im.onload = () => {
          sctx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
          const sc = Math.min(sigCanvas.width / im.width, sigCanvas.height / im.height);
          sctx.drawImage(im, 0, 0, im.width * sc, im.height * sc);
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
    root.querySelector("#edImgUpload").addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        pendingImgDataUrl = rd.result;
        drawMode = "image";
        root.querySelectorAll("#sgBar [data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === drawMode));
        app.toast("Image loaded — drag on the page to place it.", "success");
      };
      rd.readAsDataURL(f);
    });
    root.querySelectorAll("#sgBar [data-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        drawMode = b.dataset.mode;
        root.querySelectorAll("#sgBar [data-mode]").forEach((x) => x.classList.toggle("active", x.dataset.mode === drawMode));
      });
    });

    const svg = root.querySelector("#edSvg");
    const drawSvgOp = (op) => {
      const NS = "http://www.w3.org/2000/svg";
      if (op.type === "rect" || op.type === "highlight" || op.type === "whiteout" || op.type === "link") {
        const r = document.createElementNS(NS, "rect");
        r.setAttribute("x", Math.min(op.x0, op.x1)); r.setAttribute("y", Math.min(op.y0, op.y1));
        r.setAttribute("width", Math.abs(op.x1 - op.x0)); r.setAttribute("height", Math.abs(op.y1 - op.y0));
        if (op.type === "whiteout") {
          r.setAttribute("fill", "#FFFFFF");
          r.setAttribute("fill-opacity", "0.96");
          r.setAttribute("stroke", "#94A3B8");
          r.setAttribute("stroke-dasharray", "1.2 1");
        } else if (op.type === "link") {
          r.setAttribute("fill", "rgba(198,155,69,0.22)");
          r.setAttribute("stroke", "#C69B45");
          r.setAttribute("stroke-dasharray", "1.5 1");
        } else {
          r.setAttribute("fill", op.type === "highlight" ? op.color : "none");
          r.setAttribute("fill-opacity", op.type === "highlight" ? "0.35" : "0");
          r.setAttribute("stroke", op.type === "highlight" ? "none" : op.color);
        }
        r.setAttribute("stroke-width", "0.5"); r.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(r);
      } else if (op.type === "ellipse") {
        const e = document.createElementNS(NS, "ellipse");
        e.setAttribute("cx", (op.x0 + op.x1) / 2); e.setAttribute("cy", (op.y0 + op.y1) / 2);
        e.setAttribute("rx", Math.abs(op.x1 - op.x0) / 2); e.setAttribute("ry", Math.abs(op.y1 - op.y0) / 2);
        e.setAttribute("fill", "none"); e.setAttribute("stroke", op.color); e.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(e);
      } else if (op.type === "line" || op.type === "arrow") {
        const l = document.createElementNS(NS, "line");
        l.setAttribute("x1", op.x0); l.setAttribute("y1", op.y0); l.setAttribute("x2", op.x1); l.setAttribute("y2", op.y1);
        l.setAttribute("stroke", op.color); l.setAttribute("stroke-width", "0.6"); l.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(l);
        if (op.type === "arrow") {
          const ang = Math.atan2(op.y1 - op.y0, op.x1 - op.x0);
          const hl = 2.4;
          const ax = op.x1 - hl * Math.cos(ang - 0.45), ay = op.y1 - hl * Math.sin(ang - 0.45);
          const bx = op.x1 - hl * Math.cos(ang + 0.45), by = op.y1 - hl * Math.sin(ang + 0.45);
          const tri = document.createElementNS(NS, "polygon");
          tri.setAttribute("points", `${op.x1},${op.y1} ${ax},${ay} ${bx},${by}`);
          tri.setAttribute("fill", op.color);
          svg.appendChild(tri);
        }
      } else if (op.type === "underline" || op.type === "strike") {
        const l = document.createElementNS(NS, "line");
        const ly = op.type === "underline" ? Math.max(op.y0, op.y1) : (op.y0 + op.y1) / 2;
        l.setAttribute("x1", Math.min(op.x0, op.x1)); l.setAttribute("y1", ly);
        l.setAttribute("x2", Math.max(op.x0, op.x1)); l.setAttribute("y2", ly);
        l.setAttribute("stroke", op.color); l.setAttribute("stroke-width", "0.65"); l.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(l);
      } else if (op.type === "checkmark") {
        const p = document.createElementNS(NS, "polyline");
        p.setAttribute("points", `${op.x - 1.1},${op.y + 0.1} ${op.x - 0.3},${op.y + 0.9} ${op.x + 1.2},${op.y - 0.9}`);
        p.setAttribute("fill", "none"); p.setAttribute("stroke", op.color); p.setAttribute("stroke-width", "0.7"); p.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(p);
      } else if (op.type === "cross") {
        const g = document.createElementNS(NS, "g");
        [[op.x - 0.9, op.y - 0.9, op.x + 0.9, op.y + 0.9], [op.x + 0.9, op.y - 0.9, op.x - 0.9, op.y + 0.9]].forEach(([a, b, c, d]) => {
          const l = document.createElementNS(NS, "line");
          l.setAttribute("x1", a); l.setAttribute("y1", b); l.setAttribute("x2", c); l.setAttribute("y2", d);
          l.setAttribute("stroke", op.color); l.setAttribute("stroke-width", "0.7"); l.setAttribute("vector-effect", "non-scaling-stroke");
          g.appendChild(l);
        });
        svg.appendChild(g);
      } else if (op.type === "dot") {
        const c = document.createElementNS(NS, "circle");
        c.setAttribute("cx", op.x); c.setAttribute("cy", op.y); c.setAttribute("r", "0.85");
        c.setAttribute("fill", op.color);
        svg.appendChild(c);
      } else if (op.type === "text") {
        const t = document.createElementNS(NS, "text");
        t.setAttribute("x", op.x); t.setAttribute("y", op.y);
        t.setAttribute("fill", op.color || "#111827");
        t.setAttribute("font-size", String(Math.max(1.6, (op.fontSize || 14) * 0.145)));
        t.setAttribute("font-family", (op.font || "").startsWith("ti") ? "Georgia, serif" : (op.font || "").startsWith("cour") ? "monospace" : "Arial, sans-serif");
        if (op.font === "hebo" || op.font === "tibo") t.setAttribute("font-weight", "700");
        if (op.font === "heit" || op.font === "tiit") t.setAttribute("font-style", "italic");
        t.textContent = op.text || "";
        svg.appendChild(t);
      } else if (op.type === "ink" && op.points.length >= 2) {
        const p = document.createElementNS(NS, "polyline");
        p.setAttribute("points", op.points.map((pt) => pt.join(",")).join(" "));
        p.setAttribute("fill", "none"); p.setAttribute("stroke", op.color); p.setAttribute("stroke-width", "0.6"); p.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(p);
      } else if (op.type === "note") {
        const c = document.createElementNS(NS, "circle");
        c.setAttribute("cx", op.x); c.setAttribute("cy", op.y); c.setAttribute("r", "1.6");
        c.setAttribute("fill", "#F59E0B"); c.setAttribute("stroke", "#0F172A"); c.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(c);
      } else if (op.type === "image" || op.type === "signature") {
        const im = document.createElementNS(NS, "image");
        im.setAttribute("x", Math.min(op.x0, op.x1)); im.setAttribute("y", Math.min(op.y0, op.y1));
        im.setAttribute("width", Math.abs(op.x1 - op.x0)); im.setAttribute("height", Math.abs(op.y1 - op.y0));
        im.setAttribute("href", op.dataUrl);
        svg.appendChild(im);
      }
    };
    const redrawSvg = () => {
      svg.innerHTML = "";
      ops.filter((o) => o.page === curPage).forEach(drawSvgOp);
      if (dragState && dragState.preview) drawSvgOp(dragState.preview);
      root.querySelector("#edCount").textContent = String(ops.length);
      const list = root.querySelector("#edList");
      list.innerHTML = ops.map((o, i) => `<div class="box-item"><span>P${o.page} · ${o.type}${o.uri ? ` (${this._esc(o.uri.slice(0, 18))})` : ""}</span><button type="button" class="tool-btn" data-del-op="${i}" style="padding:2px 6px;">✕</button></div>`).join("");
      list.querySelectorAll("[data-del-op]").forEach((btn) => btn.addEventListener("click", () => { ops.splice(Number(btn.dataset.delOp), 1); redrawSvg(); updateApplyBadge(); }));
      updateApplyBadge();
    };
    svg.addEventListener("pointerdown", (e) => {
      const [x, y] = this._ptrPct(e, svg);
      const color = root.querySelector("#edColor").value;
      if (drawMode === "note") {
        ops.push({ type: "note", page: curPage, x, y, text: root.querySelector("#edText").value.trim() || "Note", color });
        undone = []; redrawSvg(); return;
      }
      if (drawMode === "checkmark" || drawMode === "cross" || drawMode === "dot") {
        ops.push({ type: drawMode, page: curPage, x, y, size: drawMode === "dot" ? 11 : 14, color });
        undone = []; redrawSvg(); return;
      }
      if (drawMode === "text") {
        let txt = root.querySelector("#edNewTextVal")?.value.trim() || "";
        if (!txt) {
          const pTxt = window.prompt("Enter text to place on page:", "");
          if (!pTxt || !pTxt.trim()) return;
          txt = pTxt.trim();
          const inp = root.querySelector("#edNewTextVal");
          if (inp) inp.value = txt;
        }
        const fs = Number(root.querySelector("#edNewTextSize")?.value || 14);
        const font = root.querySelector("#edNewTextFont")?.value || "helv";
        ops.push({ type: "text", page: curPage, x, y, text: txt, fontSize: fs, font, color });
        undone = []; redrawSvg(); return;
      }
      if (drawMode === "ink") dragState = { type: "ink", preview: { type: "ink", page: curPage, points: [[x, y]], color, strokeWidth: 2.2 } };
      else if (drawMode === "whiteout") {
        const wc = root.querySelector("#edWhiteColor")?.value || "#FFFFFF";
        dragState = { type: "whiteout", preview: { type: "whiteout", page: curPage, x0: x, y0: y, x1: x, y1: y, color: wc, fill: wc, strokeWidth: 0.5 } };
      }
      else if (drawMode === "link") {
        const uriVal = root.querySelector("#edLinkUrl")?.value.trim() || "";
        dragState = { type: "link", preview: { type: "link", page: curPage, x0: x, y0: y, x1: x, y1: y, uri: uriVal, color: "#C69B45" } };
      }
      else dragState = { type: drawMode, preview: { type: drawMode, page: curPage, x0: x, y0: y, x1: x, y1: y, color, dataUrl: drawMode === "signature" ? sigCanvas.toDataURL("image/png") : pendingImgDataUrl } };
      svg.setPointerCapture(e.pointerId); redrawSvg();
    });
    svg.addEventListener("pointermove", (e) => {
      if (!dragState) return;
      const [x, y] = this._ptrPct(e, svg);
      if (dragState.type === "ink") dragState.preview.points.push([x, y]);
      else { dragState.preview.x1 = x; dragState.preview.y1 = y; }
      redrawSvg();
    });
    svg.addEventListener("pointerup", () => {
      if (!dragState) return;
      const op = dragState.preview; dragState = null;
      if (op.type === "image" && !op.dataUrl) { app.toast("Upload an image stamp first.", "error"); redrawSvg(); return; }
      if (op.type === "ink" || Math.abs(op.x1 - op.x0) > 1 || Math.abs(op.y1 - op.y0) > 1) { ops.push(op); undone = []; }
      redrawSvg();
    });
    root.querySelector("#edUndo").addEventListener("click", () => { if (ops.length) { undone.push(ops.pop()); redrawSvg(); } });
    root.querySelector("#edRedo").addEventListener("click", () => { if (undone.length) { ops.push(undone.pop()); redrawSvg(); } });
    root.querySelector("#edPrev").addEventListener("click", () => { curPage = Math.max(1, curPage - 1); root.querySelector("#edPageLbl").textContent = `${curPage}/${total}`; root.querySelector("#edImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=130`; redrawSvg(); syncSejdaPageBadge(); });
    root.querySelector("#edNext").addEventListener("click", () => { curPage = Math.min(total, curPage + 1); root.querySelector("#edPageLbl").textContent = `${curPage}/${total}`; root.querySelector("#edImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=130`; redrawSvg(); syncSejdaPageBadge(); });

    if (activeTab === "sign") {
      root.querySelectorAll(".word-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === "sign"));
    }

    // ---- Sejda-style Top Toolbar, Zoom, Prev/Next, Continuous All-Pages Scroll, Thumbnails & Find/Replace ----
    let scrollAllMode = false;
    let scrollObs = null;

    const syncSejdaPageBadge = () => {
      const inp = root.querySelector("#sjPageInput");
      if (inp && Number(inp.value) !== curPage) inp.value = String(curPage);
      const botLbl = root.querySelector("#sjBotPageLbl");
      if (botLbl) botLbl.textContent = `Page ${curPage} / ${total}`;
      const disablePrev = curPage <= 1;
      const disableNext = curPage >= total;
      ["#sjPrevPg", "#sjBotPrev"].forEach((s) => { const b = root.querySelector(s); if (b) b.disabled = disablePrev; });
      ["#sjNextPg", "#sjBotNext"].forEach((s) => { const b = root.querySelector(s); if (b) b.disabled = disableNext; });
      root.querySelectorAll(".sejda-thumb-card").forEach((c) => c.classList.toggle("active", Number(c.dataset.pg) === curPage));
    };

    const renderAllPagesScroll = () => {
      const box = root.querySelector("#sjAllPagesScroll");
      if (!box) return;
      if (scrollObs) { scrollObs.disconnect(); scrollObs = null; }
      box.innerHTML = Array.from({ length: total }, (_, i) => {
        const pg = i + 1;
        return `
          <div class="sj-scroll-card" data-scroll-pg="${pg}">
            <div class="sj-scroll-card-head">
              <strong>Page ${pg} / ${total}</strong>
              <button type="button" class="btn btn-primary btn-sm" data-edit-pg="${pg}">Edit Page ${pg}</button>
            </div>
            <img src="/api/pdf/page/${session.job_id}/${pg}?dpi=120" loading="lazy" alt="PDF Page ${pg}" />
          </div>`;
      }).join("");
      box.querySelectorAll("[data-edit-pg]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const target = Number(btn.dataset.editPg);
          scrollAllMode = false;
          root.querySelector("#sjScrollAllBtn")?.classList.remove("active");
          box.classList.add("hidden");
          await goToPageAll(target);
          root.querySelector("#kfPanel, #wdPanel, #sgPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      });
      if (window.IntersectionObserver) {
        scrollObs = new IntersectionObserver(
          (entries) => {
            const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
            if (visible.length) {
              const pg = Number(visible[0].target.dataset.scrollPg);
              if (pg && pg !== curPage) {
                curPage = pg;
                syncSejdaPageBadge();
              }
            }
          },
          { root: box, threshold: [0.35, 0.6] }
        );
        box.querySelectorAll(".sj-scroll-card").forEach((c) => scrollObs.observe(c));
      }
    };

    const applySejdaZoom = () => {
      sejdaZoom = Math.max(60, Math.min(200, sejdaZoom));
      const lbl = root.querySelector("#sjZoomLbl");
      if (lbl) lbl.textContent = `${sejdaZoom}%`;
      const scale = sejdaZoom / 100;
      ["#kfStage", "#sgPanel .page-stage", "#wdPageSheet"].forEach((sel) => {
        const el = root.querySelector(sel);
        if (el) {
          el.style.transformOrigin = "top center";
          el.style.transform = scale === 1 ? "" : `scale(${scale})`;
          el.style.marginBottom = scale > 1 ? `${Math.round((scale - 1) * el.offsetHeight)}px` : "";
        }
      });
    };
    const goToPageAll = async (pg) => {
      const target = Math.max(1, Math.min(total, pg));
      curPage = target;
      syncSejdaPageBadge();
      if (scrollAllMode) {
        const card = root.querySelector(`#sjAllPagesScroll [data-scroll-pg="${target}"]`);
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (activeTab === "sign") {
        root.querySelector("#edPageLbl").textContent = `${curPage}/${total}`;
        root.querySelector("#edImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=130`;
        redrawSvg();
      } else if (activeTab === "document") {
        // Auto-scroll smoothly inside Word Mode full document to matching page break!
        const hrs = [...wdEditor.querySelectorAll('hr[data-page-break="true"]')];
        if (target <= 1) wdEditor.scrollIntoView({ behavior: "smooth", block: "start" });
        else if (hrs[target - 2]) hrs[target - 2].scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (activeTab === "direct" && keepFormat) {
        await loadKfPage(curPage);
      } else if (activeTab === "direct") {
        stashCurrentDirectEdit();
        await loadDirectPage(curPage);
      }
    };
    const renderThumbsStrip = () => {
      const strip = root.querySelector("#sjThumbsStrip");
      if (!strip) return;
      strip.innerHTML = Array.from({ length: total }, (_, i) => {
        const pg = i + 1;
        return `<button type="button" class="sejda-thumb-card ${pg === curPage ? "active" : ""}" data-pg="${pg}"><img src="/api/pdf/page/${session.job_id}/${pg}?dpi=45" alt="Page ${pg}" /><span>${pg}</span></button>`;
      }).join("");
      strip.querySelectorAll("[data-pg]").forEach((btn) => btn.addEventListener("click", () => goToPageAll(Number(btn.dataset.pg))));
    };

    root.querySelector("#sjScrollAllBtn")?.addEventListener("click", (e) => {
      scrollAllMode = !scrollAllMode;
      e.currentTarget.classList.toggle("active", scrollAllMode);
      const box = root.querySelector("#sjAllPagesScroll");
      if (scrollAllMode) {
        renderAllPagesScroll();
        box.classList.remove("hidden");
        const curCard = box.querySelector(`[data-scroll-pg="${curPage}"]`);
        if (curCard) curCard.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        box.classList.add("hidden");
      }
    });
    root.querySelector("#sjPageInput")?.addEventListener("change", (e) => goToPageAll(parseInt(e.target.value, 10) || 1));
    root.querySelector("#sjPageInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); goToPageAll(parseInt(e.target.value, 10) || 1); }
    });
    root.querySelector("#sjBotPrev")?.addEventListener("click", () => goToPageAll(curPage - 1));
    root.querySelector("#sjBotNext")?.addEventListener("click", () => goToPageAll(curPage + 1));

    const closeSjMenus = () => root.querySelectorAll(".sejda-dd-menu").forEach((m) => m.classList.add("hidden"));
    root.querySelectorAll("[data-sj-menu]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = root.querySelector(`#sjMenu-${btn.dataset.sjMenu}`);
        const wasHidden = target?.classList.contains("hidden");
        closeSjMenus();
        if (target && wasHidden) target.classList.remove("hidden");
      });
    });
    document.addEventListener("click", () => { if (document.body.contains(root)) closeSjMenus(); });

    root.querySelectorAll("[data-sj]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        closeSjMenus();
        const key = btn.dataset.sj;
        if (key === "forms") { app.openTool("forms", [file]); return; }
        root.querySelectorAll(".sejda-bar .sejda-tool").forEach((b) => b.classList.remove("active"));
        btn.closest(".sejda-dd-wrap")?.querySelector(".sejda-dd-btn")?.classList.add("active");
        if (btn.classList.contains("sejda-tool")) btn.classList.add("active");
        if (key === "text") {
          activeTab = "direct";
          keepFormat = true;
          chkKeepFormat.checked = true;
          await syncVisibleEditor();
        } else if (key === "word") {
          activeTab = "document";
          keepFormat = false;
          chkKeepFormat.checked = false;
          await syncVisibleEditor();
        } else {
          // Overlay tools: addtext, link, image, signature, whiteout, highlight, underline, strike, ink, note, rect, ellipse, line, arrow, checkmark, cross, dot
          activeTab = "sign";
          drawMode = key === "addtext" ? "text" : key;
          root.querySelectorAll("#sgBar [data-mode]").forEach((x) => x.classList.toggle("active", x.dataset.mode === drawMode));
          await syncVisibleEditor();
          if (key === "addtext") {
            root.querySelector("#edNewTextVal")?.focus();
            app.toast("Type your text on the right (or click page to be prompted).", "info");
          } else if (key === "link" && !root.querySelector("#edLinkUrl")?.value.trim()) {
            const url = window.prompt("Enter destination URL (e.g. https://example.com) or page jump (#2):", "https://");
            if (url !== null && root.querySelector("#edLinkUrl")) root.querySelector("#edLinkUrl").value = url.trim();
            app.toast("Drag on the PDF page to place your clickable link.", "success");
          } else if (key === "whiteout") {
            app.toast("Drag a box over text/content to cover with whiteout (use Redact PDF for permanent removal).", "info");
          } else if (key === "checkmark" || key === "cross" || key === "dot") {
            app.toast(`Click anywhere on the page to stamp a ${key}.`, "info");
          } else if (key === "image") {
            root.querySelector("#edImgUpload")?.click();
          }
        }
        syncSejdaPageBadge();
        updateApplyBadge();
      });
    });
    root.querySelector("#sjToggleAnnots")?.addEventListener("click", (e) => {
      const hidden = svg.style.opacity === "0";
      svg.style.opacity = hidden ? "1" : "0";
      e.currentTarget.classList.toggle("active", hidden);
      app.toast(hidden ? "Annotations shown." : "Annotations hidden.", "info");
    });
    root.querySelector("#sjInsertHereKf")?.addEventListener("click", () => app.openTool("organize", [file]));

    root.querySelector("#sjUndoTop")?.addEventListener("click", () => {
      if (activeTab === "sign") { if (ops.length) { undone.push(ops.pop()); redrawSvg(); } }
      else if (activeTab === "direct" && keepFormat) kfUndo();
      else { wdEditor.focus(); document.execCommand("undo"); }
      updateApplyBadge();
    });
    root.querySelector("#sjRedoTop")?.addEventListener("click", () => {
      if (activeTab === "sign") { if (undone.length) { ops.push(undone.pop()); redrawSvg(); } }
      else if (activeTab === "direct" && keepFormat) kfRedo();
      else { wdEditor.focus(); document.execCommand("redo"); }
      updateApplyBadge();
    });
    root.querySelector("#sjPrevPg")?.addEventListener("click", () => goToPageAll(curPage - 1));
    root.querySelector("#sjNextPg")?.addEventListener("click", () => goToPageAll(curPage + 1));
    root.querySelector("#sjZoomOut")?.addEventListener("click", () => { sejdaZoom -= 15; applySejdaZoom(); });
    root.querySelector("#sjZoomIn")?.addEventListener("click", () => { sejdaZoom += 15; applySejdaZoom(); });
    root.querySelector("#sjToggleThumbs")?.addEventListener("click", (e) => {
      showThumbs = !showThumbs;
      e.currentTarget.classList.toggle("active", showThumbs);
      const strip = root.querySelector("#sjThumbsStrip");
      strip.classList.toggle("hidden", !showThumbs);
      if (showThumbs && !strip.children.length) renderThumbsStrip();
    });
    root.querySelector("#sjToggleInsp")?.addEventListener("click", (e) => {
      showInspector = !showInspector;
      e.currentTarget.classList.toggle("active", showInspector);
      const pane = root.querySelector("#kfInspectorPane");
      const grid = root.querySelector("#kfLayoutGrid");
      if (pane) pane.classList.toggle("hidden", !showInspector);
      if (grid) grid.classList.toggle("is-full-canvas", !showInspector);
    });
    root.querySelector("#sjInsertPageQuick")?.addEventListener("click", () => app.openTool("organize", [file]));

    // Find & Replace across current page's real content-stream spans
    root.querySelector("#sjFindBtn")?.addEventListener("click", () => {
      showFindBar = !showFindBar;
      root.querySelector("#sjFindBar").classList.toggle("hidden", !showFindBar);
      if (showFindBar) root.querySelector("#sjFindInp")?.focus();
    });
    root.querySelector("#sjFindClose")?.addEventListener("click", () => {
      showFindBar = false;
      root.querySelector("#sjFindBar").classList.add("hidden");
    });
    root.querySelector("#sjRepApply")?.addEventListener("click", async () => {
      const needle = root.querySelector("#sjFindInp").value;
      const rep = root.querySelector("#sjRepInp").value;
      const msg = root.querySelector("#sjFindMsg");
      if (!needle) { msg.textContent = "Enter text to find."; return; }
      if (!kfCache[curPage]) await loadKfPage(curPage);
      const meta = kfCache[curPage];
      if (!meta || meta.is_scanned) { msg.textContent = "No searchable text on this page."; return; }
      pushKfUndo();
      let count = 0;
      kfEdits[curPage] = kfEdits[curPage] || {};
      for (const sp of meta.spans || []) {
        const base = kfEdits[curPage][sp.span_id]?.new_text ?? sp.text;
        if (base.includes(needle)) {
          const updated = base.split(needle).join(rep);
          kfEdits[curPage][sp.span_id] = { span_id: sp.span_id, old_text: sp.text, new_text: updated };
          count++;
        }
      }
      renderKfOverlay(false);
      renderKfEditList();
      renderKfInspector();
      scheduleLiveCheck();
      msg.textContent = count ? `Replaced in ${count} line(s) — auto-checked & synced` : `No match for "${needle}" on page ${curPage}.`;
    });

    // Update Apply badge whenever edit list updates
    const _origRenderKfList = renderKfEditList;
    // Wrap edit list badge sync via mutation observer on #kfTotalEditCount
    const totCountEl = root.querySelector("#kfTotalEditCount");
    if (totCountEl && window.MutationObserver) {
      new MutationObserver(updateApplyBadge).observe(totCountEl, { childList: true, characterData: true, subtree: true });
    }
    syncSejdaPageBadge();
    await syncVisibleEditor();
    updateApplyBadge();
  },

  /* ---------------- 3. ORGANIZE PAGES STUDIO ---------------- */
  async mountOrganize(root, file, app) {
    if (!file) return;
    root.innerHTML = `<div class="muted">Generating page thumbnails…</div>`;
    let session;
    try {
      session = await this._inspectFile(file);
    } catch (err) {
      root.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      return;
    }

    let items = Array.from({ length: session.info.page_count }, (_, i) => ({
      source_page: i + 1,
      rotation: 0,
      blank: false,
    }));
    let dragIdx = null;
    let orgUndo = [];
    let orgRedo = [];
    const pushOrgUndo = () => {
      orgUndo.push(JSON.parse(JSON.stringify(items)));
      if (orgUndo.length > 40) orgUndo.shift();
      orgRedo = [];
    };

    root.innerHTML = `
      <div class="studio-toolbar">
        <button type="button" class="btn btn-ghost btn-sm" id="orgAddBlank">+ Insert Blank Page</button>
        <button type="button" class="btn btn-ghost btn-sm" id="orgReverse">Reverse Order</button>
        <button type="button" class="btn btn-ghost btn-sm" id="orgRotateAll">Rotate All +90°</button>
        <button type="button" class="tool-btn" id="orgUndo" title="Undo">↶ Undo</button>
        <button type="button" class="tool-btn" id="orgRedo" title="Redo">↷ Redo</button>
        <button type="button" class="btn btn-primary btn-sm" id="orgApply" style="margin-left:auto;">Save Organized PDF</button>
      </div>
      <p class="muted" style="font-size:.83rem;margin:0;">Drag page cards to reorder. Click controls to rotate, duplicate, or delete.</p>
      <div id="orgGrid" class="thumb-grid"></div>
      <div id="orgStatus"></div>
    `;

    const grid = root.querySelector("#orgGrid");
    const render = () => {
      grid.innerHTML = items
        .map(
          (it, idx) => `
        <div class="thumb-card" draggable="true" data-idx="${idx}">
          ${it.blank ? `<div style="height:170px;background:#fff;border:1px dashed var(--border);border-radius:6px;display:grid;place-items:center;color:#999;font-size:.8rem;">Blank Page</div>` : `<img src="/api/pdf/page/${session.job_id}/${it.source_page}?dpi=70" style="transform:rotate(${it.rotation}deg);" alt="Page ${it.source_page}" />`}
          <strong style="font-size:.8rem;">#${idx + 1} ${it.blank ? "(Blank)" : `(Orig p.${it.source_page})`}</strong>
          <div class="thumb-btns">
            <button type="button" data-act="rot" data-idx="${idx}" title="Rotate +90°">↻</button>
            <button type="button" data-act="dup" data-idx="${idx}" title="Duplicate">⧉</button>
            <button type="button" data-act="left" data-idx="${idx}" title="Move left">←</button>
            <button type="button" data-act="right" data-idx="${idx}" title="Move right">→</button>
            <button type="button" data-act="del" data-idx="${idx}" title="Delete" style="color:var(--redact);">✕</button>
          </div>
        </div>`
        )
        .join("");

      grid.querySelectorAll(".thumb-card").forEach((card) => {
        card.addEventListener("dragstart", () => { dragIdx = Number(card.dataset.idx); card.classList.add("dragging"); });
        card.addEventListener("dragend", () => card.classList.remove("dragging"));
        card.addEventListener("dragover", (e) => e.preventDefault());
        card.addEventListener("drop", () => {
          const dropIdx = Number(card.dataset.idx);
          if (dragIdx === null || dragIdx === dropIdx) return;
          pushOrgUndo();
          const [moved] = items.splice(dragIdx, 1);
          items.splice(dropIdx, 0, moved);
          dragIdx = null;
          render();
        });
      });

      grid.querySelectorAll("[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.idx);
          const act = btn.dataset.act;
          if (act === "del" && items.length <= 1) return app.toast("Keep at least one page.", "error");
          if ((act === "left" && i === 0) || (act === "right" && i >= items.length - 1)) return;
          pushOrgUndo();
          if (act === "rot") items[i].rotation = (items[i].rotation + 90) % 360;
          if (act === "dup") items.splice(i + 1, 0, { ...items[i] });
          if (act === "left" && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
          if (act === "right" && i < items.length - 1) [items[i], items[i + 1]] = [items[i + 1], items[i]];
          if (act === "del") {
            items.splice(i, 1);
          }
          render();
        });
      });
    };

    root.querySelector("#orgAddBlank").addEventListener("click", () => { pushOrgUndo(); items.push({ source_page: null, rotation: 0, blank: true }); render(); });
    root.querySelector("#orgReverse").addEventListener("click", () => { pushOrgUndo(); items.reverse(); render(); });
    root.querySelector("#orgRotateAll").addEventListener("click", () => { pushOrgUndo(); items.forEach((it) => (it.rotation = (it.rotation + 90) % 360)); render(); });
    root.querySelector("#orgUndo")?.addEventListener("click", () => {
      if (!orgUndo.length) return;
      orgRedo.push(JSON.parse(JSON.stringify(items)));
      items = orgUndo.pop();
      render();
    });
    root.querySelector("#orgRedo")?.addEventListener("click", () => {
      if (!orgRedo.length) return;
      orgUndo.push(JSON.parse(JSON.stringify(items)));
      items = orgRedo.pop();
      render();
    });
    root.querySelector("#orgApply").addEventListener("click", async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("actions", JSON.stringify(items));
      const status = root.querySelector("#orgStatus");
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/organize", fd);
        window.FolioAPI.deleteJob(session.job_id).catch(() => { });
        app.renderServerResult(status, res, "Organize Pages");
        app.addRecent(res.filename, "Organize PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        status.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      }
    });

    render();
  },

  /* ---------------- 4. CROP STUDIO ---------------- */
  async mountCrop(root, file, app) {
    if (!file) return;
    const session = await this._inspectFile(file);
    root.innerHTML = `
      <div class="studio-layout">
        <div class="studio-canvas-wrap">
          <div class="page-stage">
            <img src="/api/pdf/page/${session.job_id}/1?dpi=120" alt="Page 1 Preview" />
            <div id="cropFrame" style="position:absolute;inset:0;border:2px solid var(--accent);background:rgba(79,70,229,.08);pointer-events:none;box-shadow:0 0 0 9999px rgba(15,23,42,.38);"></div>
          </div>
        </div>
        <aside class="studio-inspector">
          <h4>Crop Margins (%)</h4>
          <div class="field"><label>Top: <span id="cpTv">5</span>%</label><input id="cpT" type="range" min="0" max="40" value="5" /></div>
          <div class="field"><label>Bottom: <span id="cpBv">5</span>%</label><input id="cpB" type="range" min="0" max="40" value="5" /></div>
          <div class="field"><label>Left: <span id="cpLv">5</span>%</label><input id="cpL" type="range" min="0" max="40" value="5" /></div>
          <div class="field"><label>Right: <span id="cpRv">5</span>%</label><input id="cpR" type="range" min="0" max="40" value="5" /></div>
          <div class="field"><label>Pages (all or e.g. 1-3, 5)</label><input id="cpPages" type="text" value="all" /></div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="tool-btn" id="cpUndo" style="flex:1;">↶ Undo</button>
            <button type="button" class="tool-btn" id="cpRedo" style="flex:1;">↷ Redo</button>
            <button type="button" class="tool-btn" id="cpReset" style="flex:1;">Reset</button>
          </div>
          <button type="button" class="btn btn-primary btn-md" id="cpApply">Apply Crop</button>
          <div id="cpStatus"></div>
        </aside>
      </div>
    `;
    let cpUndo = [], cpRedo = [];
    const getCp = () => ({ t: root.querySelector("#cpT").value, b: root.querySelector("#cpB").value, l: root.querySelector("#cpL").value, r: root.querySelector("#cpR").value });
    const setCp = (s) => {
      root.querySelector("#cpT").value = s.t; root.querySelector("#cpB").value = s.b;
      root.querySelector("#cpL").value = s.l; root.querySelector("#cpR").value = s.r;
      sync();
    };
    let lastCp = getCp();
    const sync = () => {
      const t = root.querySelector("#cpT").value, b = root.querySelector("#cpB").value;
      const l = root.querySelector("#cpL").value, r = root.querySelector("#cpR").value;
      root.querySelector("#cpTv").textContent = t; root.querySelector("#cpBv").textContent = b;
      root.querySelector("#cpLv").textContent = l; root.querySelector("#cpRv").textContent = r;
      const f = root.querySelector("#cropFrame");
      f.style.top = `${t}%`; f.style.bottom = `${b}%`; f.style.left = `${l}%`; f.style.right = `${r}%`;
    };
    ["#cpT", "#cpB", "#cpL", "#cpR"].forEach((s) => {
      root.querySelector(s).addEventListener("pointerdown", () => { lastCp = getCp(); });
      root.querySelector(s).addEventListener("change", () => { cpUndo.push(lastCp); if (cpUndo.length > 30) cpUndo.shift(); cpRedo = []; lastCp = getCp(); });
      root.querySelector(s).addEventListener("input", sync);
    });
    root.querySelector("#cpUndo")?.addEventListener("click", () => { if (!cpUndo.length) return; cpRedo.push(getCp()); setCp(cpUndo.pop()); });
    root.querySelector("#cpRedo")?.addEventListener("click", () => { if (!cpRedo.length) return; cpUndo.push(getCp()); setCp(cpRedo.pop()); });
    root.querySelector("#cpReset")?.addEventListener("click", () => { cpUndo.push(getCp()); cpRedo = []; setCp({ t: "0", b: "0", l: "0", r: "0" }); });
    sync();
    root.querySelector("#cpApply").addEventListener("click", async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("top_pct", root.querySelector("#cpT").value);
      fd.append("bottom_pct", root.querySelector("#cpB").value);
      fd.append("left_pct", root.querySelector("#cpL").value);
      fd.append("right_pct", root.querySelector("#cpR").value);
      fd.append("pages", root.querySelector("#cpPages").value);
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/crop", fd);
        window.FolioAPI.deleteJob(session.job_id).catch(() => { });
        app.renderServerResult(root.querySelector("#cpStatus"), res, "Crop PDF");
        app.addRecent(res.filename, "Crop PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        root.querySelector("#cpStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      }
    });
  },

  /* ---------------- 5. PDF FORMS STUDIO ---------------- */
  async mountForms(root, file, app) {
    if (!file) return;
    const session = await this._inspectFile(file);
    const existing = session.form_fields || [];
    let newFields = [];
    let curPage = 1;
    const total = session.info.page_count;

    root.innerHTML = `
      <div class="studio-toolbar">
        <button type="button" class="tool-btn" id="fmPrev">←</button>
        <span id="fmPageLbl" style="font-size:.83rem;font-weight:700;">Page ${curPage}/${total}</span>
        <button type="button" class="tool-btn" id="fmNext">→</button>
        <button type="button" class="tool-btn" id="fmUndo" title="Undo field">↶ Undo</button>
        <button type="button" class="tool-btn" id="fmRedo" title="Redo field">↷ Redo</button>
        <span class="muted" style="font-size:.8rem;margin-left:8px;">Drag on the page to create a new fillable field</span>
        <select id="fmNewType" style="margin-left:auto;padding:5px 8px;border-radius:7px;border:1px solid var(--border);background:var(--surface);color:var(--ink);">
          <option value="text">Add Text Field</option>
          <option value="checkbox">Add Checkbox</option>
          <option value="dropdown">Add Dropdown</option>
        </select>
      </div>
      <div class="studio-layout">
        <div class="studio-canvas-wrap">
          <div class="page-stage">
            <img id="fmImg" src="/api/pdf/page/${session.job_id}/${curPage}?dpi=125" alt="Page ${curPage}" />
            <svg id="fmSvg" class="page-overlay-svg" viewBox="0 0 100 100" preserveAspectRatio="none"></svg>
          </div>
        </div>
        <aside class="studio-inspector">
          <h4>Detected Fields (${existing.length})</h4>
          <div id="fmExisting" style="display:grid;gap:8px;max-height:220px;overflow:auto;">
            ${existing.length ? existing.map((f, i) => `
              <div class="field"><label>${this._esc(f.name)} <small class="muted">(${f.type})</small></label>
              ${f.type === "CheckBox" ? `<input type="checkbox" data-ef="${this._esc(f.name)}" ${f.value ? "checked" : ""} />` : `<input type="text" data-ef="${this._esc(f.name)}" value="${this._esc(f.value || "")}" />`}
              </div>`).join("") : `<div class="muted" style="font-size:.82rem;">No existing AcroForm fields found — drag on the page to add new fillable fields!</div>`}
          </div>
          <h4>New Fields (<span id="fmNewCnt">0</span>)</h4>
          <div id="fmNewList" class="box-list"></div>
          <label style="font-size:.8rem;"><input type="checkbox" id="fmFlatten" /> Flatten form after saving (make static)</label>
          <button type="button" class="btn btn-primary btn-md" id="fmSave">Save Form PDF</button>
          <div id="fmStatus"></div>
        </aside>
      </div>
    `;

    const svg = root.querySelector("#fmSvg");
    let drag = null;
    let fmUndo = [], fmRedo = [];
    const pushFmUndo = () => { fmUndo.push(JSON.parse(JSON.stringify(newFields))); if (fmUndo.length > 40) fmUndo.shift(); fmRedo = []; };
    const redraw = () => {
      const NS = "http://www.w3.org/2000/svg";
      svg.innerHTML = "";
      newFields.filter((f) => f.page === curPage).forEach((f) => {
        const r = document.createElementNS(NS, "rect");
        r.setAttribute("x", f.x0); r.setAttribute("y", f.y0); r.setAttribute("width", f.x1 - f.x0); r.setAttribute("height", f.y1 - f.y0);
        r.setAttribute("fill", "rgba(79,70,229,0.16)"); r.setAttribute("stroke", "#4F46E5"); r.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(r);
      });
      if (drag) {
        const r = document.createElementNS(NS, "rect");
        r.setAttribute("x", Math.min(drag.x0, drag.x1)); r.setAttribute("y", Math.min(drag.y0, drag.y1));
        r.setAttribute("width", Math.abs(drag.x1 - drag.x0)); r.setAttribute("height", Math.abs(drag.y1 - drag.y0));
        r.setAttribute("fill", "rgba(79,70,229,0.22)"); r.setAttribute("stroke", "#4F46E5"); r.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(r);
      }
      root.querySelector("#fmNewCnt").textContent = String(newFields.length);
      root.querySelector("#fmNewList").innerHTML = newFields.map((f, i) => `<div class="box-item"><span>P${f.page} · ${f.name} (${f.type})</span><button type="button" class="tool-btn" data-d="${i}" style="padding:2px 6px;">✕</button></div>`).join("");
      root.querySelectorAll("#fmNewList [data-d]").forEach((b) => b.addEventListener("click", () => { pushFmUndo(); newFields.splice(Number(b.dataset.d), 1); redraw(); }));
    };

    svg.addEventListener("pointerdown", (e) => { const [x, y] = this._ptrPct(e, svg); drag = { x0: x, y0: y, x1: x, y1: y }; svg.setPointerCapture(e.pointerId); });
    svg.addEventListener("pointermove", (e) => { if (!drag) return;[drag.x1, drag.y1] = this._ptrPct(e, svg); redraw(); });
    svg.addEventListener("pointerup", () => {
      if (!drag) return;
      const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
      if (w > 2 && h > 1.5) {
        pushFmUndo();
        const type = root.querySelector("#fmNewType").value;
        newFields.push({ page: curPage, name: `${type}_${newFields.length + 1}`, type, x0: Math.min(drag.x0, drag.x1), y0: Math.min(drag.y0, drag.y1), x1: Math.max(drag.x0, drag.x1), y1: Math.max(drag.y0, drag.y1), options: ["Option A", "Option B", "Option C"] });
      }
      drag = null;
      redraw();
    });
    root.querySelector("#fmUndo")?.addEventListener("click", () => { if (!fmUndo.length) return; fmRedo.push(JSON.parse(JSON.stringify(newFields))); newFields = fmUndo.pop(); redraw(); });
    root.querySelector("#fmRedo")?.addEventListener("click", () => { if (!fmRedo.length) return; fmUndo.push(JSON.parse(JSON.stringify(newFields))); newFields = fmRedo.pop(); redraw(); });

    root.querySelector("#fmPrev").addEventListener("click", () => { curPage = Math.max(1, curPage - 1); root.querySelector("#fmPageLbl").textContent = `Page ${curPage}/${total}`; root.querySelector("#fmImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=125`; redraw(); });
    root.querySelector("#fmNext").addEventListener("click", () => { curPage = Math.min(total, curPage + 1); root.querySelector("#fmPageLbl").textContent = `Page ${curPage}/${total}`; root.querySelector("#fmImg").src = `/api/pdf/page/${session.job_id}/${curPage}?dpi=125`; redraw(); });

    root.querySelector("#fmSave").addEventListener("click", async () => {
      const vals = {};
      root.querySelectorAll("[data-ef]").forEach((el) => { vals[el.dataset.ef] = el.type === "checkbox" ? el.checked : el.value; });
      const fd = new FormData();
      fd.append("file", file);
      fd.append("values", JSON.stringify(vals));
      fd.append("new_fields", JSON.stringify(newFields));
      fd.append("flatten", root.querySelector("#fmFlatten").checked ? "true" : "false");
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/forms", fd);
        window.FolioAPI.deleteJob(session.job_id).catch(() => { });
        app.renderServerResult(root.querySelector("#fmStatus"), res, "PDF Forms");
        app.addRecent(res.filename, "PDF Forms", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        root.querySelector("#fmStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      }
    });
  },

  /* ---------------- 6. COMPARE PDF STUDIO ---------------- */
  mountCompare(root, initialFiles, app) {
    let fileA = (initialFiles && initialFiles[0]) || null;
    let fileB = (initialFiles && initialFiles[1]) || null;

    root.innerHTML = `
      <div class="controls-grid">
        <div class="dropzone dropzone-sm" id="cmpDropA">
          <input type="file" id="cmpFileA" accept=".pdf" class="sr-only" />
          <strong>Document A (Original)</strong>
          <small id="cmpNameA">${fileA ? this._esc(fileA.name) : "Click or drop PDF A"}</small>
        </div>
        <div class="dropzone dropzone-sm" id="cmpDropB">
          <input type="file" id="cmpFileB" accept=".pdf" class="sr-only" />
          <strong>Document B (Revised)</strong>
          <small id="cmpNameB">${fileB ? this._esc(fileB.name) : "Click or drop PDF B"}</small>
        </div>
      </div>
      <div class="action-bar">
        <button type="button" class="btn btn-primary btn-md" id="cmpRun">Compare Both PDFs</button>
      </div>
      <div id="cmpStatus"></div>
    `;

    const bind = (dzId, inpId, nameId, setter) => {
      const dz = root.querySelector(dzId), inp = root.querySelector(inpId);
      dz.addEventListener("click", () => inp.click());
      inp.addEventListener("change", () => { if (inp.files[0]) { setter(inp.files[0]); root.querySelector(nameId).textContent = inp.files[0].name; } });
      dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag-over"); });
      dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
      dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("drag-over"); if (e.dataTransfer.files[0]) { setter(e.dataTransfer.files[0]); root.querySelector(nameId).textContent = e.dataTransfer.files[0].name; } });
    };
    bind("#cmpDropA", "#cmpFileA", "#cmpNameA", (f) => (fileA = f));
    bind("#cmpDropB", "#cmpFileB", "#cmpNameB", (f) => (fileB = f));

    root.querySelector("#cmpRun").addEventListener("click", async () => {
      const st = root.querySelector("#cmpStatus");
      if (!fileA || !fileB) { st.innerHTML = `<div class="error-card">Please select both Document A and Document B.</div>`; return; }
      st.innerHTML = `<div class="muted" style="margin-top:12px;">Computing text &amp; pixel-level visual diff…</div>`;
      const fd = new FormData();
      fd.append("file_a", fileA);
      fd.append("file_b", fileB);
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/compare", fd);
        const s = res.summary;
        const diffHtml = (s.unified_diff || "No text differences detected.").split("\n").map((line) => {
          const esc = this._esc(line);
          if (line.startsWith("+") && !line.startsWith("+++")) return `<span class="diff-add">${esc}</span>`;
          if (line.startsWith("-") && !line.startsWith("---")) return `<span class="diff-del">${esc}</span>`;
          if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) return `<span class="diff-hdr">${esc}</span>`;
          return `<div>${esc}</div>`;
        }).join("");
        app.renderServerResult(st, res, "Compare PDFs");
        st.insertAdjacentHTML("beforeend", `<h4 style="margin:16px 0 8px;">Unified Text Diff</h4><div class="diff-box">${diffHtml}</div>`);
        app.addRecent(res.filename, "Compare PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        st.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      }
    });
  },

  /* ---------------- 7. WORKFLOW CHAINER STUDIO ---------------- */
  mountWorkflow(root, initialFiles, app) {
    let file = (initialFiles && initialFiles[0]) || null;
    let dragSrcIdx = null;
    let steps = [
      { op: "compress", params: { level: "balanced" } },
      { op: "clean_metadata", params: {} },
      { op: "page_numbers", params: { position: "bottom-center", fmt: "{n} / {total}", font_size: 10 } },
    ];

    const opLabels = {
      compress: "Compress PDF",
      watermark: "Add Watermark",
      page_numbers: "Add Page Numbers",
      clean_metadata: "Clean Metadata & JS",
      rotate: "Rotate Pages",
      crop: "Trim Margins (Crop)",
      grayscale: "Convert to Grayscale",
      flatten: "Flatten Forms/Annots",
      rasterize: "Rasterize Pages",
      pdfa: "PDF/A-2b Archival Tag",
      protect: "Protect with Password",
    };

    const defaultParams = (op) => {
      switch (op) {
        case "compress": return { level: "balanced" };
        case "watermark": return { text: "CONFIDENTIAL", opacity: 0.25, font_size: 42, angle: 45, color: "#781F27", position: "center" };
        case "page_numbers": return { position: "bottom-center", fmt: "{n} / {total}", font_size: 10 };
        case "rotate": return { angle: 90, pages: "all" };
        case "crop": return { top_pct: 5, right_pct: 5, bottom_pct: 5, left_pct: 5 };
        case "grayscale": return { dpi: 150 };
        case "rasterize": return { dpi: 150 };
        case "protect": return { password: "" };
        default: return {};
      }
    };

    const renderParamsHtml = (s, idx) => {
      const p = s.params || {};
      if (s.op === "compress") {
        return `<div class="wf-params">
          <label class="wf-field"><span>Level</span>
            <select data-wf-p="level" data-idx="${idx}">
              <option value="light" ${p.level === "light" ? "selected" : ""}>Light (best quality)</option>
              <option value="balanced" ${!p.level || p.level === "balanced" ? "selected" : ""}>Balanced</option>
              <option value="extreme" ${p.level === "extreme" ? "selected" : ""}>Extreme (smallest)</option>
            </select>
          </label>
        </div>`;
      }
      if (s.op === "watermark") {
        return `<div class="wf-params">
          <label class="wf-field wf-field-grow"><span>Text</span>
            <input type="text" data-wf-p="text" data-idx="${idx}" value="${this._esc(p.text ?? "CONFIDENTIAL")}" placeholder="Watermark text" />
          </label>
          <label class="wf-field"><span>Position</span>
            <select data-wf-p="position" data-idx="${idx}">
              <option value="center" ${!p.position || p.position === "center" ? "selected" : ""}>Center</option>
              <option value="top-left" ${p.position === "top-left" ? "selected" : ""}>Top Left</option>
              <option value="top-right" ${p.position === "top-right" ? "selected" : ""}>Top Right</option>
              <option value="bottom-left" ${p.position === "bottom-left" ? "selected" : ""}>Bottom Left</option>
              <option value="bottom-right" ${p.position === "bottom-right" ? "selected" : ""}>Bottom Right</option>
            </select>
          </label>
          <label class="wf-field"><span>Opacity</span>
            <input type="number" min="0.05" max="1" step="0.05" data-wf-p="opacity" data-type="num" data-idx="${idx}" value="${p.opacity ?? 0.25}" />
          </label>
          <label class="wf-field"><span>Size</span>
            <input type="number" min="8" max="140" step="1" data-wf-p="font_size" data-type="num" data-idx="${idx}" value="${p.font_size ?? 42}" />
          </label>
          <label class="wf-field"><span>Angle°</span>
            <input type="number" min="-180" max="180" step="5" data-wf-p="angle" data-type="int" data-idx="${idx}" value="${p.angle ?? 45}" />
          </label>
          <label class="wf-field"><span>Color</span>
            <input type="color" data-wf-p="color" data-idx="${idx}" value="${this._esc(p.color || "#781F27")}" />
          </label>
        </div>`;
      }
      if (s.op === "page_numbers") {
        return `<div class="wf-params">
          <label class="wf-field"><span>Position</span>
            <select data-wf-p="position" data-idx="${idx}">
              <option value="bottom-center" ${!p.position || p.position === "bottom-center" ? "selected" : ""}>Bottom Center</option>
              <option value="bottom-right" ${p.position === "bottom-right" ? "selected" : ""}>Bottom Right</option>
              <option value="bottom-left" ${p.position === "bottom-left" ? "selected" : ""}>Bottom Left</option>
              <option value="top-center" ${p.position === "top-center" ? "selected" : ""}>Top Center</option>
              <option value="top-right" ${p.position === "top-right" ? "selected" : ""}>Top Right</option>
              <option value="top-left" ${p.position === "top-left" ? "selected" : ""}>Top Left</option>
            </select>
          </label>
          <label class="wf-field"><span>Format</span>
            <input type="text" data-wf-p="fmt" data-idx="${idx}" value="${this._esc(p.fmt || "{n} / {total}")}" placeholder="{n} / {total}" />
          </label>
          <label class="wf-field"><span>Size</span>
            <input type="number" min="6" max="36" step="1" data-wf-p="font_size" data-type="num" data-idx="${idx}" value="${p.font_size ?? 10}" />
          </label>
        </div>`;
      }
      if (s.op === "rotate") {
        return `<div class="wf-params">
          <label class="wf-field"><span>Angle</span>
            <select data-wf-p="angle" data-type="int" data-idx="${idx}">
              <option value="90" ${Number(p.angle ?? 90) === 90 ? "selected" : ""}>90° Clockwise</option>
              <option value="180" ${Number(p.angle) === 180 ? "selected" : ""}>180° Flip</option>
              <option value="270" ${Number(p.angle) === 270 ? "selected" : ""}>270° (90° CCW)</option>
            </select>
          </label>
          <label class="wf-field"><span>Pages</span>
            <input type="text" data-wf-p="pages" data-idx="${idx}" value="${this._esc(p.pages || "all")}" placeholder="all or 1,3-5" />
          </label>
        </div>`;
      }
      if (s.op === "crop") {
        return `<div class="wf-params">
          <label class="wf-field"><span>Top %</span><input type="number" min="0" max="40" step="1" data-wf-p="top_pct" data-type="num" data-idx="${idx}" value="${p.top_pct ?? 5}" /></label>
          <label class="wf-field"><span>Right %</span><input type="number" min="0" max="40" step="1" data-wf-p="right_pct" data-type="num" data-idx="${idx}" value="${p.right_pct ?? 5}" /></label>
          <label class="wf-field"><span>Bottom %</span><input type="number" min="0" max="40" step="1" data-wf-p="bottom_pct" data-type="num" data-idx="${idx}" value="${p.bottom_pct ?? 5}" /></label>
          <label class="wf-field"><span>Left %</span><input type="number" min="0" max="40" step="1" data-wf-p="left_pct" data-type="num" data-idx="${idx}" value="${p.left_pct ?? 5}" /></label>
        </div>`;
      }
      if (s.op === "grayscale" || s.op === "rasterize") {
        return `<div class="wf-params">
          <label class="wf-field"><span>DPI</span>
            <select data-wf-p="dpi" data-type="int" data-idx="${idx}">
              <option value="100" ${Number(p.dpi) === 100 ? "selected" : ""}>100 DPI (fast/small)</option>
              <option value="150" ${Number(p.dpi ?? 150) === 150 ? "selected" : ""}>150 DPI (balanced)</option>
              <option value="200" ${Number(p.dpi) === 200 ? "selected" : ""}>200 DPI (sharp)</option>
              <option value="300" ${Number(p.dpi) === 300 ? "selected" : ""}>300 DPI (print)</option>
            </select>
          </label>
        </div>`;
      }
      if (s.op === "protect") {
        return `<div class="wf-params">
          <label class="wf-field wf-field-grow"><span>Password</span>
            <input type="password" data-wf-p="password" data-idx="${idx}" value="${this._esc(p.password || "")}" placeholder="Enter PDF password" />
          </label>
        </div>`;
      }
      const notes = {
        clean_metadata: "Strips author/title metadata, embedded files, and JavaScript.",
        flatten: "Bakes interactive form fields and annotations permanently onto the page.",
        pdfa: "Tags and packages the PDF for PDF/A-2b archival compliance.",
      };
      return `<div class="wf-params"><span class="wf-param-note">${notes[s.op] || "Runs automatically with default settings."}</span></div>`;
    };

    root.innerHTML = `
      <div class="dropzone dropzone-sm" id="wfDrop">
        <input type="file" id="wfFile" accept=".pdf" class="sr-only" />
        <strong>Drop a PDF to run through your pipeline</strong>
        <small id="wfFileName">${file ? this._esc(file.name) : "Click or drop PDF"}</small>
      </div>
      <div class="wf-toolbar">
        <select id="wfAddSelect" class="wf-select">
          ${Object.entries(opLabels).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}
        </select>
        <button type="button" class="btn btn-ghost btn-sm" id="wfAddBtn">+ Add Step</button>
        <button type="button" class="tool-btn" id="wfUndo" title="Undo workflow change">↶ Undo</button>
        <button type="button" class="tool-btn" id="wfRedo" title="Redo workflow change">↷ Redo</button>
        <span class="wf-hint">Drag <strong>⋮⋮</strong> to reorder any step (e.g. 1 → 3, 3 → 2) or edit its action &amp; options below.</span>
      </div>
      <div id="wfSteps" class="wf-steps"></div>
      <div class="wf-step wf-final-step" style="margin-top:12px;">
        <div class="wf-step-head">
          <span class="wf-num" title="Final step">→</span>
          <strong>Final Step: Convert Output Format</strong>
        </div>
        <div class="wf-params">
          <label class="wf-field wf-field-grow">
            <span>Convert resulting PDF to</span>
            <select id="wfOutputFormat" class="wf-select">
              <option value="pdf" selected>Keep as PDF (.pdf)</option>
              <option value="docx">Word Document (.docx)</option>
              <option value="xlsx">Excel Spreadsheet (.xlsx)</option>
              <option value="pptx">PowerPoint Slides (.pptx)</option>
              <option value="md">Markdown (.md)</option>
              <option value="html">HTML Web Page (.html)</option>
              <option value="txt">Plain Text (.txt)</option>
              <option value="csv">CSV Data (.csv)</option>
              <option value="json">JSON Data (.json)</option>
              <option value="png">PNG Images (.zip)</option>
              <option value="jpg">JPG Images (.zip)</option>
              <option value="webp">WEBP Images (.zip)</option>
              <option value="tiff">TIFF Images (.zip)</option>
              <option value="epub">E-Book (.epub)</option>
              <option value="cbz">Comic Archive (.cbz)</option>
              <option value="pdfa">PDF/A-2b Archival (.pdf)</option>
            </select>
          </label>
        </div>
      </div>
      <div class="action-bar">
        <button type="button" class="btn btn-primary btn-md" id="wfRun">Run Workflow Pipeline</button>
      </div>
      <div id="wfStatus"></div>
    `;

    const dz = root.querySelector("#wfDrop"), inp = root.querySelector("#wfFile");
    dz.addEventListener("click", () => inp.click());
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("is-over"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("is-over"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("is-over");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { file = f; root.querySelector("#wfFileName").textContent = f.name; }
    });
    inp.addEventListener("change", () => { if (inp.files[0]) { file = inp.files[0]; root.querySelector("#wfFileName").textContent = file.name; } });

    let wfUndo = [], wfRedo = [];
    const pushWfUndo = () => { wfUndo.push(JSON.parse(JSON.stringify(steps))); if (wfUndo.length > 40) wfUndo.shift(); wfRedo = []; };

    const moveStep = (fromIdx, toIdx) => {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= steps.length || toIdx >= steps.length) return;
      pushWfUndo();
      const [moved] = steps.splice(fromIdx, 1);
      steps.splice(toIdx, 0, moved);
      renderSteps();
    };
    root.querySelector("#wfUndo")?.addEventListener("click", () => { if (!wfUndo.length) return; wfRedo.push(JSON.parse(JSON.stringify(steps))); steps = wfUndo.pop(); renderSteps(); });
    root.querySelector("#wfRedo")?.addEventListener("click", () => { if (!wfRedo.length) return; wfUndo.push(JSON.parse(JSON.stringify(steps))); steps = wfRedo.pop(); renderSteps(); });

    const renderSteps = () => {
      const box = root.querySelector("#wfSteps");
      box.innerHTML = steps.map((s, idx) => `
        <div class="wf-step" draggable="true" data-wf-idx="${idx}">
          <div class="wf-step-head">
            <span class="wf-handle" title="Drag to reorder step">⋮⋮</span>
            <span class="wf-num">${idx + 1}</span>
            <select class="wf-op-select" data-wf-op="${idx}" title="Change what this step does">
              ${Object.entries(opLabels).map(([k, v]) => `<option value="${k}" ${s.op === k ? "selected" : ""}>${v}</option>`).join("")}
            </select>
            <div class="wf-step-actions">
              <button type="button" class="wf-mini-btn" data-wf-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Move step up">↑</button>
              <button type="button" class="wf-mini-btn" data-wf-down="${idx}" ${idx === steps.length - 1 ? "disabled" : ""} title="Move step down">↓</button>
              <button type="button" class="wf-mini-btn" data-wf-dup="${idx}" ${steps.length >= 10 ? "disabled" : ""} title="Duplicate step">⧉</button>
              <button type="button" class="wf-mini-btn wf-mini-del" data-wf-del="${idx}" title="Remove step">Remove</button>
            </div>
          </div>
          ${renderParamsHtml(s, idx)}
        </div>`).join("");

      const clearDragMarks = () => {
        box.querySelectorAll(".wf-step").forEach((el) => {
          el.classList.remove("is-dragging", "drag-over");
        });
      };

      box.querySelectorAll(".wf-step").forEach((card) => {
        const idx = Number(card.dataset.wfIdx);

        card.addEventListener("dragstart", (e) => {
          if (e.target.closest("input, select, textarea, button")) {
            e.preventDefault();
            return;
          }
          dragSrcIdx = idx;
          card.classList.add("is-dragging");
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", String(idx));
          }
        });

        card.addEventListener("dragover", (e) => {
          if (dragSrcIdx === null || dragSrcIdx === idx) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          box.querySelectorAll(".wf-step.drag-over").forEach((el) => {
            if (el !== card) el.classList.remove("drag-over");
          });
          card.classList.add("drag-over");
        });

        card.addEventListener("dragleave", (e) => {
          if (!card.contains(e.relatedTarget)) card.classList.remove("drag-over");
        });

        card.addEventListener("drop", (e) => {
          if (dragSrcIdx === null) return;
          e.preventDefault();
          const from = dragSrcIdx;
          const to = idx;
          dragSrcIdx = null;
          clearDragMarks();
          moveStep(from, to);
        });

        card.addEventListener("dragend", () => {
          dragSrcIdx = null;
          clearDragMarks();
        });
      });

      box.querySelectorAll("[data-wf-op]").forEach((sel) => {
        sel.addEventListener("change", () => {
          pushWfUndo();
          const i = Number(sel.dataset.wfOp);
          const newOp = sel.value;
          steps[i] = { op: newOp, params: defaultParams(newOp) };
          renderSteps();
        });
      });

      box.querySelectorAll("[data-wf-p]").forEach((el) => {
        const update = () => {
          const i = Number(el.dataset.idx);
          const key = el.dataset.wfP;
          const dtype = el.dataset.type;
          let val = el.value;
          if (dtype === "int") val = parseInt(val, 10) || 0;
          else if (dtype === "num") val = parseFloat(val) || 0;
          if (!steps[i].params) steps[i].params = {};
          steps[i].params[key] = val;
        };
        el.addEventListener("input", update);
        el.addEventListener("change", update);
      });

      box.querySelectorAll("[data-wf-up]").forEach((b) => b.addEventListener("click", () => {
        const i = Number(b.dataset.wfUp);
        moveStep(i, i - 1);
      }));
      box.querySelectorAll("[data-wf-down]").forEach((b) => b.addEventListener("click", () => {
        const i = Number(b.dataset.wfDown);
        moveStep(i, i + 1);
      }));
      box.querySelectorAll("[data-wf-dup]").forEach((b) => b.addEventListener("click", () => {
        if (steps.length >= 10) return;
        pushWfUndo();
        const i = Number(b.dataset.wfDup);
        const clone = { op: steps[i].op, params: { ...(steps[i].params || {}) } };
        steps.splice(i + 1, 0, clone);
        renderSteps();
      }));
      box.querySelectorAll("[data-wf-del]").forEach((b) => b.addEventListener("click", () => {
        pushWfUndo();
        steps.splice(Number(b.dataset.wfDel), 1);
        renderSteps();
      }));
    };

    root.querySelector("#wfAddBtn").addEventListener("click", () => {
      if (steps.length >= 10) {
        if (typeof window.showToast === "function") window.showToast("Maximum 10 steps per workflow.", "error");
        return;
      }
      pushWfUndo();
      const op = root.querySelector("#wfAddSelect").value;
      steps.push({ op, params: defaultParams(op) });
      renderSteps();
    });

    const wfRunBtn = root.querySelector("#wfRun");
    let wfBusy = false;
    wfRunBtn.addEventListener("click", async () => {
      if (wfBusy) return;
      const st = root.querySelector("#wfStatus");
      const outFmt = (root.querySelector("#wfOutputFormat")?.value || "pdf").toLowerCase();
      if (!file) { st.innerHTML = `<div class="error-card">Please upload a PDF first.</div>`; return; }
      if (!steps.length && outFmt === "pdf") { st.innerHTML = `<div class="error-card">Add at least one step or pick a final conversion format.</div>`; return; }
      const missingPw = steps.find((s) => s.op === "protect" && !(s.params && String(s.params.password || "").trim()));
      if (missingPw) { st.innerHTML = `<div class="error-card">Please enter a password for the Protect step.</div>`; return; }
      if (steps.some((s) => s.op === "protect") && outFmt !== "pdf" && outFmt !== "pdfa") {
        st.innerHTML = `<div class="error-card">Cannot convert a password-protected PDF to .${this._esc(outFmt)}. Remove the Protect step or keep the final output as PDF.</div>`;
        return;
      }
      const fd = new FormData();
      fd.append("file", file);
      fd.append("steps", JSON.stringify(steps));
      fd.append("output_format", outFmt);
      wfBusy = true;
      wfRunBtn.disabled = true;
      const origLbl = wfRunBtn.textContent;
      wfRunBtn.textContent = "Running…";
      st.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill is-working" id="wfBar" style="width:4%"></div></div><div class="progress-meta"><span id="wfMsg">Running ${steps.length} step(s)${outFmt !== "pdf" ? ` → .${outFmt}` : ""}…</span><span id="wfPct">4%</span></div></div>`;
      try {
        const res = await window.FolioAPI.postForm("/api/workflow", fd, (pct, msg) => {
          const b = root.querySelector("#wfBar"), m = root.querySelector("#wfMsg"), p = root.querySelector("#wfPct");
          if (b) { b.style.width = `${pct}%`; b.classList.toggle("is-working", pct > 0 && pct < 100); }
          if (m) m.textContent = msg;
          if (p) p.textContent = `${pct}%`;
        });
        app.renderServerResult(st, res, "Workflow");
        app.addRecent(res.filename, "Workflow", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        st.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
      } finally {
        wfBusy = false;
        wfRunBtn.disabled = false;
        wfRunBtn.textContent = origLbl;
      }
    });

    renderSteps();
  },
};
