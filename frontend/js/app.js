/* Bahubali main application controller — connects catalog, Donut Menu, In-Browser engines, and FastAPI backend. */

const App = {
  activeCategory: "all",
  searchQuery: "",
  stagedFiles: [],
  recentItems: [],
  activeTool: null,

  init() {
    window.DonutMenu.init();
    this.initTheme();
    this.renderMegaMenu();
    this.renderSpotlight();
    this.renderCategories();
    this.renderGrid();
    this.bindGlobalEvents();
  },

  renderSpotlight() {
    const el = document.getElementById("bentoSpotlight");
    if (!el) return;
    const featured = ["edit", "redact", "ocr", "universal-convert"];
    el.innerHTML = featured.map((id) => {
      const t = window.FOLIOLAB_TOOLS.find((x) => x.id === id);
      if (!t) return "";
      const pal = window.TOOL_LOGOS.palette(t);
      return `
        <button type="button" class="bento-card" data-spot="${t.id}">
          <span class="tool-icon" style="background:${pal.bg};color:${pal.fg};">${window.TOOL_LOGOS.svg(t.id, 20)}</span>
          <span><h3>${this.esc(t.title)}</h3><p>${this.esc(t.desc)}</p></span>
        </button>`;
    }).join("");
    el.querySelectorAll("[data-spot]").forEach((b) => {
      b.addEventListener("click", () => this.openTool(b.dataset.spot, this.stagedFiles));
    });
    const ragBtn = document.getElementById("btnOpenRagAssistant");
    if (ragBtn && !ragBtn._bound) {
      ragBtn._bound = true;
      ragBtn.addEventListener("click", () => this.openTool("rag-doc-assistant", this.stagedFiles));
    }
  },

  renderMegaMenu() {
    const inner = document.getElementById("megaMenuInner");
    if (!inner || !window.FOLIOLAB_MEGAMENU) return;
    inner.innerHTML = window.FOLIOLAB_MEGAMENU.map((col) => {
      const links = col.ids.map((id) => {
        const t = window.FOLIOLAB_TOOLS.find((x) => x.id === id);
        if (!t) return "";
        const pal = window.TOOL_LOGOS.palette(t);
        const iconSvg = window.TOOL_LOGOS.svg(t.id, 16);
        return `<button type="button" class="mega-link" data-mega-tool="${t.id}"><span class="mega-icon" style="background:${pal.bg};color:${pal.fg};">${iconSvg}</span><span>${this.esc(t.title)}</span></button>`;
      }).join("");
      return `<div class="mega-col"><h4>${this.esc(col.heading)}</h4>${links}</div>`;
    }).join("");
    inner.querySelectorAll("[data-mega-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("megaMenu").classList.add("hidden");
        document.getElementById("btnAllToolsMenu").setAttribute("aria-expanded", "false");
        this.openTool(btn.dataset.megaTool, this.stagedFiles);
      });
    });
  },

  esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  toast(message, kind = "info") {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  },

  initTheme() {
    const saved = localStorage.getItem("bahubali_theme") || "dark";
    document.documentElement.setAttribute("data-theme", saved);
    this.syncThemeIcons(saved);
    document.getElementById("btnTheme").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("bahubali_theme", next);
      this.syncThemeIcons(next);
    });
  },

  syncThemeIcons(theme) {
    document.getElementById("themeIconMoon").classList.toggle("hidden", theme === "dark");
    document.getElementById("themeIconSun").classList.toggle("hidden", theme !== "dark");
  },

  bindGlobalEvents() {
    document.getElementById("btnHome").addEventListener("click", () => this.showHome());
    document.getElementById("btnBackHome").addEventListener("click", () => this.showHome());
    document.getElementById("btnOpenWorkflowQuick").addEventListener("click", (e) => {
      e.stopPropagation();
      this.openTool("workflow", this.stagedFiles);
    });

    const megaBtn = document.getElementById("btnAllToolsMenu");
    const megaMenu = document.getElementById("megaMenu");
    megaBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = megaMenu.classList.contains("hidden");
      megaMenu.classList.toggle("hidden", !willOpen);
      megaBtn.setAttribute("aria-expanded", String(willOpen));
    });
    document.addEventListener("click", (e) => {
      if (!megaMenu.classList.contains("hidden") && !e.target.closest("#megaMenu") && !e.target.closest("#btnAllToolsMenu")) {
        megaMenu.classList.add("hidden");
        megaBtn.setAttribute("aria-expanded", "false");
      }
    });

    const search = document.getElementById("toolSearch");
    search.addEventListener("input", () => {
      this.searchQuery = search.value.trim().toLowerCase();
      if (!document.getElementById("viewTool").classList.contains("hidden")) this.showHome();
      this.renderGrid();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
        e.preventDefault();
        search.focus();
      }
    });

    // Universal Drop Box
    const udrop = document.getElementById("universalDrop");
    const uinp = document.getElementById("universalFileInput");
    const heroStart = document.getElementById("btnHeroStart");
    if (heroStart) heroStart.addEventListener("click", () => uinp.click());
    document.getElementById("btnPickUniversal").addEventListener("click", (e) => {
      e.stopPropagation();
      uinp.click();
    });
    udrop.addEventListener("click", () => uinp.click());
    uinp.addEventListener("change", () => {
      if (uinp.files.length) {
        const files = [...uinp.files];
        this.stageFiles(files);
        const r = udrop.getBoundingClientRect();
        this.openDonut(files, r.left + r.width / 2, r.top + r.height / 2);
        uinp.value = "";
      }
    });

    // Global Drag & Drop anywhere in window -> Radial Donut Menu!
    let dragDepth = 0;
    const overlay = document.getElementById("globalDragOverlay");
    window.addEventListener("dragenter", (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) {
        dragDepth++;
        overlay.classList.remove("hidden");
      }
    });
    window.addEventListener("dragover", (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault();
    });
    window.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) overlay.classList.add("hidden");
    });
    window.addEventListener("drop", (e) => {
      if (e.target.closest(".dropzone") || e.target.closest(".thumb-card")) {
        dragDepth = 0;
        overlay.classList.add("hidden");
        return;
      }
      e.preventDefault();
      dragDepth = 0;
      overlay.classList.add("hidden");
      if (e.dataTransfer && e.dataTransfer.files.length) {
        const files = [...e.dataTransfer.files];
        this.stageFiles(files);
        this.openDonut(files, e.clientX, e.clientY);
      }
    });

    document.getElementById("btnDonutFromStaged").addEventListener("click", () => {
      this.openDonut(this.stagedFiles, window.innerWidth / 2, window.innerHeight / 2);
    });
    document.getElementById("btnClearStaged").addEventListener("click", () => {
      this.stagedFiles = [];
      this.renderStaged();
    });
    document.getElementById("btnToolDonut").addEventListener("click", () => {
      if (this.stagedFiles.length) this.openDonut(this.stagedFiles, window.innerWidth / 2, window.innerHeight / 2);
      else this.toast("Drop or pick a file first to switch formats with the Radial Menu.", "info");
    });
    document.getElementById("btnClearRecent").addEventListener("click", () => {
      for (const it of this.recentItems) {
        if (it.isLocal && it.url && it.url.startsWith("blob:")) {
          try { URL.revokeObjectURL(it.url); } catch (_) {}
        }
      }
      this.recentItems = [];
      this.renderRecent();
    });
  },

  stageFiles(files) {
    try {
      window.FolioAPI.validateClientFiles(files);
    } catch (err) {
      this.toast(err.message, "error");
      return;
    }
    this.stagedFiles = files;
    this.renderStaged();
  },

  renderStaged() {
    const bar = document.getElementById("stagedBar");
    if (!this.stagedFiles.length) {
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    const totalBytes = this.stagedFiles.reduce((a, f) => a + f.size, 0);
    document.getElementById("stagedCount").textContent = ` · ${this.stagedFiles.length} file(s), ${window.FolioAPI.formatBytes(totalBytes)}`;
    const list = document.getElementById("stagedList");
    list.innerHTML = this.stagedFiles
      .map((f, i) => `<span class="staged-chip">${this.esc(f.name)} <small class="muted">(${window.FolioAPI.formatBytes(f.size)})</small><button type="button" data-rm="${i}">✕</button></span>`)
      .join("");
    list.querySelectorAll("[data-rm]").forEach((b) => {
      b.addEventListener("click", () => {
        this.stagedFiles.splice(Number(b.dataset.rm), 1);
        this.renderStaged();
      });
    });
  },

  openDonut(files, x, y) {
    window.DonutMenu.open(files, x, y, (slice, chosenFiles) => {
      if (slice.action === "tool") {
        this.openTool(slice.toolId, chosenFiles);
      } else if (slice.action === "convert") {
        this.openTool("universal-convert", chosenFiles, { preselectedTarget: slice.target });
      }
    });
  },

  renderCategories() {
    const wrap = document.getElementById("catTabs");
    wrap.innerHTML = window.FOLIOLAB_CATEGORIES.map(
      (c) => `<button type="button" class="cat-pill ${this.activeCategory === c.id ? "active" : ""}" data-cat="${c.id}">${c.label}</button>`
    ).join("");
    wrap.querySelectorAll(".cat-pill").forEach((b) => {
      b.addEventListener("click", () => {
        this.activeCategory = b.dataset.cat;
        this.renderCategories();
        this.renderGrid();
      });
    });
  },

  renderGrid() {
    const grid = document.getElementById("toolsGrid");
    const spot = document.getElementById("bentoSpotlight");
    if (spot) spot.classList.toggle("hidden", Boolean(this.searchQuery) || this.activeCategory !== "all");
    const ragSpot = document.getElementById("ragDocFeatureCard");
    if (ragSpot) ragSpot.classList.toggle("hidden", Boolean(this.searchQuery) || this.activeCategory !== "all");
    const q = this.searchQuery;
    const filtered = window.FOLIOLAB_TOOLS.filter((t) => {
      const catOk = this.activeCategory === "all" || t.category === this.activeCategory;
      const qOk = !q || `${t.title} ${t.desc} ${t.keywords} ${t.category}`.toLowerCase().includes(q);
      return catOk && qOk;
    });
    if (!filtered.length) {
      grid.innerHTML = `<div class="muted" style="padding:20px;">No tools match "${this.esc(q)}".</div>`;
      return;
    }
    grid.innerHTML = filtered
      .map((t) => {
        const pal = window.TOOL_LOGOS.palette(t);
        const iconSvg = window.TOOL_LOGOS.svg(t.id, 22);
        return `
          <button type="button" class="tool-card ${t.isRedact ? "is-redact" : ""}" data-tool="${t.id}">
            <div class="tool-card-top">
              <span class="tool-icon" style="background:${pal.bg};color:${pal.fg};" aria-hidden="true">${iconSvg}</span>
            </div>
            <h3>${this.esc(t.title)}</h3>
            <p>${this.esc(t.desc)}</p>
            ${t.cta ? `<span class="tool-card-cta">${this.esc(t.cta)}</span>` : ""}
          </button>`;
      })
      .join("");
    grid.querySelectorAll(".tool-card").forEach((c) => {
      c.addEventListener("click", () => this.openTool(c.dataset.tool, this.stagedFiles));
    });
  },

  showHome() {
    this.activeTool = null;
    document.body.classList.remove("rds-studio-open");
    document.getElementById("viewTool").classList.add("hidden");
    document.getElementById("viewHome").classList.remove("hidden");
    this.refreshPrivacyBadge();
  },

  openTool(toolId, initialFiles = [], extra = {}) {
    const tool = window.FOLIOLAB_TOOLS.find((t) => t.id === toolId);
    if (!tool) return;
    this.activeTool = tool;
    document.body.classList.toggle("rds-studio-open", toolId === "rag-doc-assistant");
    document.getElementById("viewHome").classList.add("hidden");
    document.getElementById("viewTool").classList.remove("hidden");
    const pal = window.TOOL_LOGOS.palette(tool);
    document.getElementById("activeToolTitle").innerHTML = `<span class="tool-icon tool-icon-sm" style="background:${pal.bg};color:${pal.fg};vertical-align:middle;margin-right:8px;">${window.TOOL_LOGOS.svg(tool.id, 18)}</span>${this.esc(tool.title)}`;
    document.getElementById("activeToolDesc").textContent = tool.desc;

    const badge = document.getElementById("activeToolBadge");
    badge.className = "badge hidden";
    badge.textContent = "";

    const ws = document.getElementById("toolWorkspace");
    ws.innerHTML = "";
    window.scrollTo({ top: 0, behavior: "smooth" });

    // Route dedicated Studios
    if (toolId === "compare") return window.Studios.mountCompare(ws, initialFiles, this);
    if (toolId === "workflow") return window.Studios.mountWorkflow(ws, initialFiles, this);
    if (toolId === "alternate-mix") return window.ExtrasUI.mountAlternateMix(ws, initialFiles, this);
    if (toolId === "create-pdf") return window.ExtrasUI.mountCreatePdf(ws, this);
    if (toolId === "book-maker") return window.BookMaker.mountBookMaker(ws, this);
    if (toolId === "invoice-maker") return window.ExtrasUI.mountInvoice(ws, this);
    if (toolId === "html-to-pdf") return this.mountHtmlRaw(ws);
    if (toolId === "image-studio") return window.UtilitySuite.mountImageStudio(ws);
    if (toolId === "text-lab") return window.UtilitySuite.mountTextLab(ws);
    if (toolId === "dev-lab") return window.UtilitySuite.mountDevLab(ws);
    if (toolId === "security-lab") return window.UtilitySuite.mountSecurityLab(ws);
    if (toolId === "design-lab") return window.UtilitySuite.mountDesignLab(ws);
    if (toolId === "utilities-lab") return window.UtilitySuite.mountUtilitiesLab(ws);
    if (toolId === "resume-builder") return window.ResumeStudio.mountResumeStudio(ws, this);
    if (toolId === "rag-doc-assistant") return window.RagDocStudio.mount(ws, this, initialFiles);

    // Filter compatible pre-staged files
    const compatible = initialFiles.filter((f) => this._isCompatible(f, tool.accept));

    if (["redact", "edit", "sign", "organize", "crop", "forms", "privacy-scanner", "pdf-chat", "pdf-viewer", "edit-metadata"].includes(toolId)) {
      this._mountSingleFileLauncher(ws, tool, compatible, (file, mountArea) => {
        if (toolId === "redact") window.Studios.mountRedact(mountArea, file, this);
        if (toolId === "edit") window.Studios.mountEdit(mountArea, file, this, "direct");
        if (toolId === "sign") window.Studios.mountEdit(mountArea, file, this, "sign");
        if (toolId === "organize") window.Studios.mountOrganize(mountArea, file, this);
        if (toolId === "crop") window.Studios.mountCrop(mountArea, file, this);
        if (toolId === "forms") window.Studios.mountForms(mountArea, file, this);
        if (toolId === "privacy-scanner") window.ExtrasUI.mountPrivacyScanner(mountArea, file);
        if (toolId === "pdf-chat") window.ExtrasUI.mountChat(mountArea, file);
        if (toolId === "pdf-viewer") window.ExtrasUI.mountViewer(mountArea, file);
        if (toolId === "edit-metadata") window.ExtrasUI.mountEditMetadata(mountArea, file, this);
      });
      return;
    }

    // Standard / Batch tool workspace
    this.mountStandardTool(ws, tool, compatible, extra);
  },

  _isCompatible(file, accept) {
    if (!accept) return true;
    const ext = `.${(file.name.split(".").pop() || "").toLowerCase()}`;
    return accept.split(",").map((s) => s.trim().toLowerCase()).includes(ext);
  },

  _mountSingleFileLauncher(ws, tool, preFiles, onLaunch) {
    ws.innerHTML = `
      <div class="dropzone" id="stDrop">
        <input type="file" id="stFile" accept="${tool.accept}" class="sr-only" />
        <strong>Drop a PDF here or click to choose</strong>
        <small>Max 50 MB</small>
      </div>
      <div id="stMount" style="margin-top:16px;"></div>
    `;
    const dz = ws.querySelector("#stDrop"), inp = ws.querySelector("#stFile"), mount = ws.querySelector("#stMount");
    const launch = (f) => {
      try { window.FolioAPI.validateClientFiles([f]); } catch (e) { this.toast(e.message, "error"); return; }
      this.stagedFiles = [f];
      dz.classList.add("dropzone-sm");
      dz.querySelector("strong").textContent = `Loaded: ${f.name} (${window.FolioAPI.formatBytes(f.size)}) — click to swap file`;
      onLaunch(f, mount);
    };
    dz.addEventListener("click", () => inp.click());
    inp.addEventListener("change", () => { if (inp.files[0]) launch(inp.files[0]); });
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag-over"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("drag-over"); if (e.dataTransfer.files[0]) launch(e.dataTransfer.files[0]); });
    if (preFiles && preFiles[0]) launch(preFiles[0]);
  },

  mountHtmlRaw(ws) {
    ws.innerHTML = `
      <div class="dropzone dropzone-sm" id="htmlFileDrop" style="margin-bottom:14px;">
        <input type="file" id="htmlFileInp" accept=".html,.htm" class="sr-only" />
        <strong>Drop an .html file or paste HTML below</strong>
        <small>Scripts and unsafe tags are stripped automatically</small>
      </div>
      <div class="field">
        <label>HTML Code</label>
        <textarea id="htmlRawText" rows="9" style="font-family:monospace;"><h1>Quarterly Report</h1><p>Generated with <strong>Bahubali</strong>.</p><table><tr><th>Item</th><th>Value</th></tr><tr><td>Revenue</td><td>$42,000</td></tr><tr><td>Growth</td><td>+18%</td></tr></table></textarea>
      </div>
      <div class="controls-grid">
        <div class="field"><label>Output filename</label><input id="htmlRawName" type="text" value="report.pdf" /></div>
        <div class="field field-check"><input id="htmlRawLand" type="checkbox" /><label for="htmlRawLand">Landscape orientation</label></div>
      </div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-md" id="htmlRawRun">Convert to PDF</button></div>
      <div id="htmlRawStatus"></div>
    `;
    const hdz = ws.querySelector("#htmlFileDrop"), hinp = ws.querySelector("#htmlFileInp");
    const loadHtmlFile = (f) => {
      const r = new FileReader();
      r.onload = () => {
        ws.querySelector("#htmlRawText").value = String(r.result || "");
        ws.querySelector("#htmlRawName").value = f.name.replace(/\.[^.]+$/, "") + ".pdf";
      };
      r.readAsText(f);
    };
    hdz.addEventListener("click", () => hinp.click());
    hinp.addEventListener("change", () => { if (hinp.files[0]) loadHtmlFile(hinp.files[0]); });
    hdz.addEventListener("dragover", (e) => { e.preventDefault(); hdz.classList.add("drag-over"); });
    hdz.addEventListener("dragleave", () => hdz.classList.remove("drag-over"));
    hdz.addEventListener("drop", (e) => { e.preventDefault(); hdz.classList.remove("drag-over"); if (e.dataTransfer.files[0]) loadHtmlFile(e.dataTransfer.files[0]); });

    ws.querySelector("#htmlRawRun").addEventListener("click", async () => {
      const fd = new FormData();
      fd.append("html_content", ws.querySelector("#htmlRawText").value);
      fd.append("filename", ws.querySelector("#htmlRawName").value || "document.pdf");
      fd.append("landscape", ws.querySelector("#htmlRawLand").checked ? "true" : "false");
      try {
        const res = await window.FolioAPI.postForm("/api/convert/html-raw", fd);
        this.renderServerResult(ws.querySelector("#htmlRawStatus"), res, "HTML to PDF");
        this.addRecent(res.filename, "HTML → PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        ws.querySelector("#htmlRawStatus").innerHTML = `<div class="error-card">${this.esc(err.message)}</div>`;
      }
    });
  },

  mountStandardTool(ws, tool, preFiles, extra = {}) {
    let files = [...preFiles];
    if (!tool.multiple && files.length > 1) files = [files[0]];

    ws.innerHTML = `
      <div class="dropzone" id="tlDrop">
        <input type="file" id="tlFile" accept="${tool.accept}" ${tool.multiple ? "multiple" : ""} class="sr-only" />
        <strong>Drop ${tool.multiple ? "files" : "a file"} here or click to choose</strong>
        <small>Max 50 MB / file</small>
      </div>
      <div id="tlQueue" class="file-queue"></div>
      <div id="tlOptions" class="controls-grid"></div>
      <div id="tlLivePreview" class="tl-preview hidden"></div>
      <div class="action-bar">
        <button type="button" class="btn btn-primary btn-md" id="tlRun">${tool.mode === "browser" ? "Process Locally (No Upload)" : "Run &amp; Process"}</button>
        <button type="button" class="btn btn-ghost btn-sm" id="tlClear">Clear Files</button>
      </div>
      <div id="tlStatus"></div>
    `;

    const dz = ws.querySelector("#tlDrop"), inp = ws.querySelector("#tlFile");
    const renderQueue = () => {
      const q = ws.querySelector("#tlQueue");
      q.innerHTML = files.map((f, i) => `
        <div class="queue-row">
          <span class="queue-name">${this.esc(f.name)}</span>
          <span class="queue-size">${window.FolioAPI.formatBytes(f.size)}</span>
          <span class="queue-actions">
            ${tool.multiple && i > 0 ? `<button type="button" class="tool-btn" data-up="${i}">↑</button>` : ""}
            ${tool.multiple && i < files.length - 1 ? `<button type="button" class="tool-btn" data-dn="${i}">↓</button>` : ""}
            <button type="button" class="tool-btn" data-rm="${i}" style="color:var(--redact);">✕</button>
          </span>
        </div>`).join("");
      q.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => { files.splice(Number(b.dataset.rm), 1); renderQueue(); renderOpts(); }));
      q.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.up); [files[i-1], files[i]] = [files[i], files[i-1]]; renderQueue(); }));
      q.querySelectorAll("[data-dn]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.dn); [files[i], files[i+1]] = [files[i+1], files[i]]; renderQueue(); }));
    };

    const renderOpts = () => {
      const box = ws.querySelector("#tlOptions");
      const id = tool.id;
      if (id === "remove-pages") {
        box.innerHTML = `<div class="field"><label>Pages to remove (e.g. 2, 4-6, odd, even)</label><input id="optRemPages" type="text" value="2" /></div>`;
      } else if (id === "extract-pages") {
        box.innerHTML = `<div class="field"><label>Pages to extract (e.g. 1-3, 5, odd, even, reverse)</label><input id="optExtPages" type="text" value="1" /></div>`;
      } else if (id === "translate") {
        box.innerHTML = `
          <div class="field"><label>Source language</label><select id="optTrSrc"><option value="en" selected>English</option><option value="es">Spanish</option><option value="fr">French</option><option value="de">German</option><option value="it">Italian</option><option value="pt">Portuguese</option><option value="hi">Hindi</option><option value="ta">Tamil</option><option value="ar">Arabic</option><option value="zh">Chinese</option><option value="ja">Japanese</option><option value="ko">Korean</option><option value="ru">Russian</option></select></div>
          <div class="field"><label>Translate to</label><select id="optTrTgt"><option value="es" selected>Spanish</option><option value="fr">French</option><option value="de">German</option><option value="it">Italian</option><option value="pt">Portuguese</option><option value="nl">Dutch</option><option value="pl">Polish</option><option value="tr">Turkish</option><option value="ru">Russian</option><option value="hi">Hindi</option><option value="ta">Tamil</option><option value="ar">Arabic</option><option value="zh">Chinese (Simplified)</option><option value="ja">Japanese</option><option value="ko">Korean</option><option value="en">English</option></select></div>
          <div class="muted" style="grid-column:1/-1;font-size:.8rem;">Note: Text is sent to the MyMemory public translation API during translation (not offline).</div>`;
      } else if (id === "pdf-target-size") {
        box.innerHTML = `<div class="field"><label>Target Max Size (KB)</label><select id="optTargetKb"><option value="200">200 KB</option><option value="500" selected>500 KB</option><option value="1024">1 MB (1024 KB)</option><option value="2048">2 MB (2048 KB)</option><option value="5120">5 MB (5120 KB)</option></select></div>`;
      } else if (id === "pdf-long-image") {
        box.innerHTML = `<div class="field"><label>Output Format</label><select id="optLongFmt"><option value="png" selected>PNG</option><option value="jpg">JPG</option><option value="webp">WEBP</option></select></div><div class="field"><label>DPI</label><select id="optLongDpi"><option value="100">100</option><option value="120" selected>120</option><option value="160">160</option></select></div>`;
      } else if (id === "split-half") {
        box.innerHTML = `<div class="field"><label>Cut direction</label><select id="optHalfDir"><option value="vertical">Vertical (Left / Right pages)</option><option value="horizontal">Horizontal (Top / Bottom)</option></select></div>`;
      } else if (id === "split-size") {
        box.innerHTML = `<div class="field"><label>Max chunk size (MB)</label><input id="optMaxMb" type="number" min="0.1" step="0.1" value="1.0" /></div>`;
      } else if (id === "split-text") {
        box.innerHTML = `<div class="field"><label>Keyword / Heading to split on</label><input id="optSplitKw" type="text" placeholder="e.g. Chapter or Invoice" /></div>`;
      } else if (id === "flip") {
        box.innerHTML = `<div class="field"><label>Mirror direction</label><select id="optFlipDir"><option value="horizontal">Horizontal (Left ↔ Right)</option><option value="vertical">Vertical (Top ↕ Bottom)</option></select></div>`;
      } else if (id === "reverse-dup") {
        box.innerHTML = `<div class="field"><label>Action</label><select id="optRevDup"><option value="reverse">Reverse page order</option><option value="duplicate">Duplicate every page</option></select></div><div class="field"><label>Copies (for Duplicate)</label><input id="optDupTimes" type="number" min="2" max="5" value="2" /></div>`;
      } else if (id === "n-up") {
        box.innerHTML = `<div class="field"><label>Pages per sheet</label><select id="optNup"><option value="2">2-up</option><option value="4" selected>4-up</option><option value="6">6-up</option><option value="9">9-up</option></select></div><div class="field field-check"><input id="optNupBorder" type="checkbox" checked /><label for="optNupBorder">Draw page borders</label></div>`;
      } else if (id === "resize-pages") {
        box.innerHTML = `<div class="field"><label>Target paper size</label><select id="optResSz"><option value="a4">A4</option><option value="letter">US Letter</option><option value="legal">Legal</option><option value="a3">A3</option><option value="a5">A5</option><option value="keep">Keep size (add margin only)</option></select></div><div class="field"><label>Added margin (pt)</label><input id="optResM" type="number" min="0" max="120" value="18" /></div>`;
      } else if (id === "bates") {
        box.innerHTML = `<div class="field"><label>Prefix</label><input id="optBPrefix" type="text" value="EXH-" /></div><div class="field"><label>Start #</label><input id="optBStart" type="number" min="1" value="1" /></div><div class="field"><label>Digits</label><input id="optBDigits" type="number" min="1" max="8" value="4" /></div><div class="field"><label>Position</label><select id="optBPos"><option value="bottom-right">Bottom Right</option><option value="bottom-left">Bottom Left</option><option value="top-right">Top Right</option><option value="top-left">Top Left</option></select></div>`;
      } else if (id === "headers-footers") {
        box.innerHTML = `<div class="field"><label>Header Left</label><input id="optHL" type="text" placeholder="Company" /></div><div class="field"><label>Header Center</label><input id="optHC" type="text" placeholder="Title" /></div><div class="field"><label>Header Right</label><input id="optHR" type="text" placeholder="{date}" /></div><div class="field"><label>Footer Left</label><input id="optFL" type="text" placeholder="Confidential" /></div><div class="field"><label>Footer Center</label><input id="optFC" type="text" value="Page {page} of {total}" /></div><div class="field"><label>Footer Right</label><input id="optFR" type="text" placeholder="" /></div>`;
      } else if (id === "invert-colors") {
        box.innerHTML = `<div class="field"><label>Color mode</label><select id="optColMode"><option value="dark" selected>Dark Mode (Invert)</option><option value="sepia">Sepia (Warm)</option><option value="contrast">High Contrast</option></select></div>`;
      } else if (id === "pdf-to-epub") {
        box.innerHTML = `<div class="field"><label>Book Title (optional)</label><input id="optEpTitle" type="text" /></div><div class="field"><label>Author (optional)</label><input id="optEpAuthor" type="text" /></div>`;
      } else if (id === "auto-redact-pii") {
        box.innerHTML = `<div class="field field-check"><input id="arEmail" type="checkbox" checked /><label for="arEmail">Emails</label></div><div class="field field-check"><input id="arPhone" type="checkbox" checked /><label for="arPhone">Phone numbers</label></div><div class="field field-check"><input id="arSsn" type="checkbox" checked /><label for="arSsn">SSNs</label></div><div class="field field-check"><input id="arCard" type="checkbox" checked /><label for="arCard">Credit cards</label></div><div class="field field-check"><input id="arIban" type="checkbox" checked /><label for="arIban">IBANs</label></div>`;
      } else if (id === "change-password") {
        box.innerHTML = `<div class="field"><label>Current password (if locked)</label><input id="optOldPw" type="password" /></div><div class="field"><label>New password</label><input id="optNewPw" type="password" /></div><div class="field field-check"><input id="optChPrint" type="checkbox" checked /><label for="optChPrint">Allow printing</label></div>`;
      } else if (id === "split") {
        box.innerHTML = `
          <div class="field"><label>Split Mode</label><select id="optSplitMode"><option value="ranges">Page range / Extract</option><option value="all">Every single page (ZIP)</option><option value="every">Every N pages (ZIP)</option></select></div>
          <div class="field"><label>Page spec (e.g. 1-3, 5 · odd · even · reverse · 1-2; 3-4)</label><input id="optRanges" type="text" value="1-2" /></div>
          <div class="field"><label>N pages per file (for Every N)</label><input id="optEveryN" type="number" min="1" value="2" /></div>`;
      } else if (id === "rotate") {
        box.innerHTML = `
          <div class="field"><label>Angle</label><select id="optAngle"><option value="90">90° Clockwise</option><option value="180">180° Flip</option><option value="270">270° (90° CCW)</option></select></div>
          <div class="field"><label>Pages (all, odd, even, or 1-3)</label><input id="optPages" type="text" value="all" /></div>`;
      } else if (id === "compress") {
        box.innerHTML = `<div class="field"><label>Compression Level</label><select id="optLevel"><option value="light">Light (Lossless dedup &amp; deflate)</option><option value="balanced" selected>Balanced (Recommended)</option><option value="extreme">Extreme (Smallest size, lower image DPI)</option></select></div>`;
      } else if (id === "watermark") {
        box.innerHTML = `
          <div class="field"><label>Watermark Text</label><input id="optWmText" type="text" value="CONFIDENTIAL" /></div>
          <div class="field"><label>Position</label><select id="optWmPos"><option value="center">Center</option><option value="tile">Tiled Grid</option><option value="top-left">Top Left</option><option value="top-right">Top Right</option><option value="bottom-left">Bottom Left</option><option value="bottom-right">Bottom Right</option></select></div>
          <div class="field"><label>Opacity (0.05 – 1.0)</label><input id="optWmOp" type="number" min="0.05" max="1" step="0.05" value="0.28" /></div>
          <div class="field"><label>Color</label><input id="optWmColor" type="color" value="#DC2626" style="height:38px;" /></div>
          <div class="field"><label>Or Logo Image (optional)</label><input id="optWmImg" type="file" accept="image/*" /></div>`;
      } else if (id === "page-numbers") {
        box.innerHTML = `
          <div class="field"><label>Position</label><select id="optPnPos"><option value="bottom-center">Bottom Center</option><option value="bottom-right">Bottom Right</option><option value="bottom-left">Bottom Left</option><option value="top-center">Top Center</option><option value="top-right">Top Right</option></select></div>
          <div class="field"><label>Format ({n}, {total})</label><input id="optPnFmt" type="text" value="{n} / {total}" /></div>
          <div class="field"><label>Start Number</label><input id="optPnStart" type="number" min="1" value="1" /></div>
          <div class="field field-check"><input id="optPnSkip" type="checkbox" /><label for="optPnSkip">Skip cover page (page 1)</label></div>`;
      } else if (id === "protect") {
        box.innerHTML = `
          <div class="field"><label>Password (AES-256)</label><input id="optPw" type="password" placeholder="Strong password" /></div>
          <div class="field field-check"><input id="optAllowPrint" type="checkbox" checked /><label for="optAllowPrint">Allow printing</label></div>
          <div class="field field-check"><input id="optAllowCopy" type="checkbox" /><label for="optAllowCopy">Allow text copying</label></div>`;
      } else if (id === "unlock") {
        box.innerHTML = `<div class="field"><label>Current PDF Password</label><input id="optUnlockPw" type="password" placeholder="Enter valid password" /></div>`;
      } else if (id === "clean-metadata") {
        box.innerHTML = `
          <div class="field field-check"><input id="optClMeta" type="checkbox" checked /><label for="optClMeta">Scrub Author / Title / XMP metadata</label></div>
          <div class="field field-check"><input id="optClFiles" type="checkbox" checked /><label for="optClFiles">Remove embedded attachments</label></div>
          <div class="field field-check"><input id="optClJs" type="checkbox" checked /><label for="optClJs">Remove JavaScript actions</label></div>
          <div class="field field-check"><input id="optClAnnots" type="checkbox" /><label for="optClAnnots">Remove comments/annotations</label></div>`;
      } else if (id === "grayscale" || id === "rasterize") {
        box.innerHTML = `<div class="field"><label>Render DPI</label><select id="optDpi"><option value="120">120 DPI (Compact)</option><option value="150" selected>150 DPI (Balanced)</option><option value="220">220 DPI (Sharp Print)</option></select></div>`;
      } else if (id === "universal-convert" || id === "word-to-pdf" || id === "powerpoint-to-pdf" || id === "excel-to-pdf" || id === "pdf-to-excel" || id === "pdf-to-pptx" || id === "pdf-to-jpg") {
        let targets = ["pdf"];
        if (id === "pdf-to-excel") targets = ["xlsx", "csv", "json"];
        else if (id === "pdf-to-pptx") targets = ["pptx"];
        else if (id === "pdf-to-jpg") targets = ["jpg", "png", "webp", "tiff", "cbz"];
        else if (["word-to-pdf", "powerpoint-to-pdf", "excel-to-pdf"].includes(id)) targets = ["pdf"];
        else if (files.length) {
          const ext = (files[0].name.split(".").pop() || "").toLowerCase();
          targets = window.FORMAT_TARGETS[ext] || ["pdf"];
        } else {
          targets = ["docx", "xlsx", "pptx", "pdf", "md", "html", "txt", "csv", "json", "png", "jpg", "webp", "cbz"];
        }
        const pre = extra.preselectedTarget && targets.includes(extra.preselectedTarget) ? extra.preselectedTarget : targets[0];
        box.innerHTML = `
          <div class="field"><label>Target Format</label><select id="optTarget">${targets.map((t) => `<option value="${t}" ${t===pre?"selected":""}>.${t.toUpperCase()}</option>`).join("")}</select></div>
          ${id === "pdf-to-pptx" ? `<div class="field"><label>Slide Mode</label><select id="optPptxMode"><option value="editable">Editable Text Boxes</option><option value="image">Exact Page Image</option></select></div>` : ""}
          ${id === "pdf-to-jpg" ? `<div class="field"><label>DPI</label><select id="optImgDpi"><option value="120">120</option><option value="160" selected>160</option><option value="240">240</option></select></div><div class="field field-check"><input id="optExtractEmb" type="checkbox" /><label for="optExtractEmb">Extract embedded images</label></div>` : ""}`;
      } else if (id === "ocr") {
        box.innerHTML = `
          <div class="field"><label>OCR Render DPI</label><select id="optOcrDpi"><option value="150">150 DPI (Faster)</option><option value="200" selected>200 DPI (Recommended)</option><option value="260">260 DPI (Tiny text)</option></select></div>
          <div class="field"><label>Page Range (optional)</label><input id="optOcrRange" type="text" placeholder="All pages (or e.g. 1-10)" /></div>
          <div class="field field-check"><input id="optOcrSkip" type="checkbox" checked /><label for="optOcrSkip">Skip pages that already have text (keeps them intact)</label></div>
          <div class="field field-check"><input id="optOcrEnh" type="checkbox" checked /><label for="optOcrEnh">Contrast enhancement (CLAHE)</label></div>
          <div class="field field-check"><input id="optOcrDeskew" type="checkbox" /><label for="optOcrDeskew">Auto-deskew tilted scans</label></div>
          <div class="muted" style="font-size:.8rem;grid-column:1/-1;">All pages are always preserved in the output PDF. Up to 50 image-only pages are OCR’d per run.</div>`;
      } else if (id === "summarize") {
        box.innerHTML = `<div class="field"><label>Summary Sentences</label><input id="optSumLen" type="number" min="2" max="15" value="6" /></div>`;
      } else if (id === "jpg-to-pdf") {
        box.innerHTML = `
          <div class="field"><label>Page Size</label><select id="optPgSz"><option value="a4">A4</option><option value="letter">US Letter</option><option value="fit">Fit to Image</option></select></div>
          <div class="field"><label>Orientation</label><select id="optOrient"><option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
          <div class="field"><label>Margin (pt)</label><input id="optMargin" type="number" min="0" max="80" value="20" /></div>`;
      } else if (id === "scan-to-pdf") {
        box.innerHTML = `
          <div class="field"><label>Scan Enhancement</label><select id="optScanMode"><option value="clean" selected>Clean Shadow Removal</option><option value="bw">Crisp Black &amp; White (Text)</option><option value="grayscale">Enhanced Grayscale</option><option value="none">Original Photo</option></select></div>
          <div class="field field-check"><input id="optScanDeskew" type="checkbox" checked /><label for="optScanDeskew">Auto-deskew page</label></div>`;
      } else if (id === "image-convert") {
        box.innerHTML = `
          <div class="field"><label>Output Format</label><select id="optImgFmt"><option value="webp">WEBP (Best size)</option><option value="png">PNG (Lossless)</option><option value="jpg">JPG (Compatible)</option><option value="bmp">BMP</option></select></div>
          <div class="field"><label>Quality (10 – 100)</label><input id="optImgQ" type="number" min="10" max="100" value="86" /></div>
          <div class="field"><label>Max Width px (0 = keep)</label><input id="optImgW" type="number" min="0" value="0" /></div>
          <div class="field field-check"><input id="optImgGray" type="checkbox" /><label for="optImgGray">Grayscale</label></div>`;
      } else {
        box.innerHTML = "";
      }
    };

    // Live Visual Preview for spatial/visual tools (Watermark, Page Numbers, Headers/Footers, Bates,
    // Rotate, Flip, Invert/Dark/Sepia, Grayscale, Split in Half, N-up, Resize & Margins)
    const PREVIEW_TOOLS = new Set([
      "watermark", "page-numbers", "headers-footers", "bates",
      "rotate", "flip", "invert-colors", "grayscale",
      "split-half", "n-up", "resize-pages",
    ]);
    let pvJobId = null;
    let pvFileKey = "";
    let pvTotalPages = 1;
    let pvPage = 1;
    const pvBox = ws.querySelector("#tlLivePreview");

    const drawLivePreview = () => {
      if (!PREVIEW_TOOLS.has(tool.id) || !pvJobId || !files.length) {
        if (pvBox) pvBox.classList.add("hidden");
        return;
      }
      pvBox.classList.remove("hidden");
      const imgUrl = `/api/pdf/page/${pvJobId}/${pvPage}?dpi=110`;
      const esc = (s) => this.esc(String(s ?? ""));
      let imgStyle = "";
      let overlayHtml = "";

      if (tool.id === "watermark") {
        const txt = ws.querySelector("#optWmText")?.value || "CONFIDENTIAL";
        const pos = ws.querySelector("#optWmPos")?.value || "center";
        const op = Math.max(0.05, Math.min(1, parseFloat(ws.querySelector("#optWmOp")?.value || "0.28")));
        const col = ws.querySelector("#optWmColor")?.value || "#DC2626";
        if (pos === "tile") {
          const cells = Array.from({ length: 6 }, () => `<span style="transform:rotate(-32deg);font-weight:800;font-size:.9rem;color:${esc(col)};opacity:${op};">${esc(txt)}</span>`).join("");
          overlayHtml = `<div class="tl-pv-wm-tile">${cells}</div>`;
        } else {
          const posStyle = pos === "top-left" ? "top:12%;left:10%;transform:none;" : pos === "top-right" ? "top:12%;right:10%;transform:none;" : pos === "bottom-left" ? "bottom:12%;left:10%;transform:none;" : pos === "bottom-right" ? "bottom:12%;right:10%;transform:none;" : "top:50%;left:50%;transform:translate(-50%,-50%) rotate(-38deg);";
          overlayHtml = `<div class="tl-pv-wm" style="${posStyle}color:${esc(col)};opacity:${op};">${esc(txt)}</div>`;
        }
      } else if (tool.id === "page-numbers") {
        const pos = ws.querySelector("#optPnPos")?.value || "bottom-center";
        const fmt = ws.querySelector("#optPnFmt")?.value || "{n} / {total}";
        const start = parseInt(ws.querySelector("#optPnStart")?.value || "1", 10) || 1;
        const skip = !!ws.querySelector("#optPnSkip")?.checked;
        if (!(skip && pvPage === 1)) {
          const label = fmt.replace("{n}", String(start + pvPage - 1)).replace("{total}", String(start + pvTotalPages - 1));
          const pStyle = pos === "bottom-left" ? "bottom:4%;left:6%;" : pos === "bottom-right" ? "bottom:4%;right:6%;" : pos === "top-center" ? "top:4%;left:50%;transform:translateX(-50%);" : pos === "top-right" ? "top:4%;right:6%;" : "bottom:4%;left:50%;transform:translateX(-50%);";
          overlayHtml = `<div class="tl-pv-stamp" style="${pStyle}">${esc(label)}</div>`;
        }
      } else if (tool.id === "headers-footers") {
        const dStr = new Date().toISOString().slice(0, 10);
        const rep = (v) => esc((v || "").replace("{page}", String(pvPage)).replace("{total}", String(pvTotalPages)).replace("{date}", dStr));
        const hl = rep(ws.querySelector("#optHL")?.value), hc = rep(ws.querySelector("#optHC")?.value), hr = rep(ws.querySelector("#optHR")?.value);
        const fl = rep(ws.querySelector("#optFL")?.value), fc = rep(ws.querySelector("#optFC")?.value), fr = rep(ws.querySelector("#optFR")?.value);
        overlayHtml = `
          <div class="tl-pv-hf tl-pv-hf-top"><span>${hl}</span><span>${hc}</span><span>${hr}</span></div>
          <div class="tl-pv-hf tl-pv-hf-bot"><span>${fl}</span><span>${fc}</span><span>${fr}</span></div>`;
      } else if (tool.id === "bates") {
        const pre = ws.querySelector("#optBPrefix")?.value || "EXH-";
        const stNum = parseInt(ws.querySelector("#optBStart")?.value || "1", 10) || 1;
        const digs = Math.max(1, Math.min(8, parseInt(ws.querySelector("#optBDigits")?.value || "4", 10) || 4));
        const pos = ws.querySelector("#optBPos")?.value || "bottom-right";
        const lbl = `${pre}${String(stNum + pvPage - 1).padStart(digs, "0")}`;
        const pStyle = pos === "bottom-left" ? "bottom:4%;left:5%;" : pos === "top-right" ? "top:4%;right:5%;" : pos === "top-left" ? "top:4%;left:5%;" : "bottom:4%;right:5%;";
        overlayHtml = `<div class="tl-pv-stamp" style="${pStyle}">${esc(lbl)}</div>`;
      } else if (tool.id === "rotate") {
        const ang = ws.querySelector("#optAngle")?.value || "90";
        imgStyle = `transform:rotate(${Number(ang)}deg);max-height:240px;`;
      } else if (tool.id === "flip") {
        const dir = ws.querySelector("#optFlipDir")?.value || "horizontal";
        imgStyle = dir === "vertical" ? "transform:scaleY(-1);" : "transform:scaleX(-1);";
      } else if (tool.id === "invert-colors") {
        const cm = ws.querySelector("#optColMode")?.value || "dark";
        imgStyle = cm === "sepia" ? "filter:sepia(0.85) contrast(1.05);" : cm === "contrast" ? "filter:contrast(1.6) grayscale(0.2);" : "filter:invert(1) hue-rotate(180deg);";
      } else if (tool.id === "grayscale") {
        imgStyle = "filter:grayscale(1);";
      } else if (tool.id === "split-half") {
        const dir = ws.querySelector("#optHalfDir")?.value || "vertical";
        overlayHtml = dir === "horizontal"
          ? `<div style="position:absolute;left:0;right:0;top:50%;border-top:2px dashed #C69B45;pointer-events:none;"></div>`
          : `<div style="position:absolute;top:0;bottom:0;left:50%;border-left:2px dashed #C69B45;pointer-events:none;"></div>`;
      } else if (tool.id === "n-up") {
        const n = parseInt(ws.querySelector("#optNup")?.value || "4", 10) || 4;
        const bdr = !!ws.querySelector("#optNupBorder")?.checked;
        const cols = n === 2 ? 2 : n === 4 ? 2 : 3;
        const cells = Array.from({ length: n }, (_, i) => `<div class="tl-pv-nup-cell" style="${bdr ? "border:1px solid #17191F;" : ""}"><img src="/api/pdf/page/${pvJobId}/${Math.min(pvTotalPages, i + 1)}?dpi=50" alt="" /></div>`).join("");
        pvBox.innerHTML = `<div class="tl-pv-head"><strong>Live ${n}-up Sheet Preview</strong><span class="muted">${pvTotalPages} page(s) in PDF</span></div><div class="tl-pv-nup-grid" style="grid-template-columns:repeat(${cols},1fr);">${cells}</div>`;
        return;
      } else if (tool.id === "resize-pages") {
        const m = Math.max(0, Math.min(120, parseFloat(ws.querySelector("#optResM")?.value || "18")));
        const padPct = Math.round((m / 595) * 100);
        overlayHtml = `<div style="position:absolute;inset:${padPct}%;border:1.5px dashed #C69B45;pointer-events:none;box-shadow:0 0 0 9999px rgba(198,155,69,0.12);"></div>`;
      }

      pvBox.innerHTML = `
        <div class="tl-pv-head">
          <strong>Live Preview</strong>
          <div style="display:flex;gap:6px;align-items:center;">
            ${pvTotalPages > 1 ? `<button type="button" class="tool-btn" id="tlPvPrev" style="padding:2px 8px;">←</button><span style="font-size:.76rem;">Page ${pvPage}/${pvTotalPages}</span><button type="button" class="tool-btn" id="tlPvNext" style="padding:2px 8px;">→</button>` : `<span class="muted" style="font-size:.76rem;">Page 1 of 1</span>`}
          </div>
        </div>
        <div class="tl-pv-stage">
          <div class="tl-pv-sheet">
            <img src="${imgUrl}" alt="Preview Page ${pvPage}" style="${imgStyle}" />
            ${overlayHtml}
          </div>
        </div>`;
      pvBox.querySelector("#tlPvPrev")?.addEventListener("click", () => { pvPage = Math.max(1, pvPage - 1); drawLivePreview(); });
      pvBox.querySelector("#tlPvNext")?.addEventListener("click", () => { pvPage = Math.min(pvTotalPages, pvPage + 1); drawLivePreview(); });
    };

    const ensurePreviewSession = async () => {
      if (!PREVIEW_TOOLS.has(tool.id) || !files.length) {
        if (pvBox) pvBox.classList.add("hidden");
        return;
      }
      const f = files[0];
      if (!f.name.toLowerCase().endsWith(".pdf")) return;
      const key = `${f.name}:${f.size}:${f.lastModified}`;
      if (pvJobId && pvFileKey === key) { drawLivePreview(); return; }
      pvBox.classList.remove("hidden");
      pvBox.innerHTML = `<div class="muted" style="font-size:.82rem;">Generating live preview…</div>`;
      try {
        const fd = new FormData();
        fd.append("file", f);
        const sess = await window.FolioAPI.postForm("/api/pdf/inspect", fd);
        pvJobId = sess.job_id;
        pvFileKey = key;
        pvTotalPages = (sess.info && sess.info.page_count) || 1;
        pvPage = 1;
        drawLivePreview();
      } catch {
        pvBox.classList.add("hidden");
      }
    };

    const bindPreviewListeners = () => {
      ws.querySelectorAll("#tlOptions input, #tlOptions select").forEach((el) => {
        el.addEventListener("input", drawLivePreview);
        el.addEventListener("change", drawLivePreview);
      });
    };

    const addFiles = (incoming) => {
      try { window.FolioAPI.validateClientFiles(incoming); } catch (err) { this.toast(err.message, "error"); return; }
      files = tool.multiple ? [...files, ...incoming] : [incoming[0]];
      this.stagedFiles = files;
      renderQueue();
      renderOpts();
      bindPreviewListeners();
      ensurePreviewSession();
    };
    dz.addEventListener("click", () => inp.click());
    inp.addEventListener("change", () => { if (inp.files.length) { addFiles([...inp.files]); inp.value = ""; } });
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag-over"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("drag-over"); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
    ws.querySelector("#tlClear").addEventListener("click", () => { files = []; pvJobId = null; pvFileKey = ""; renderQueue(); renderOpts(); if (pvBox) pvBox.classList.add("hidden"); });

    const runBtn = ws.querySelector("#tlRun");
    let tlBusy = false;
    runBtn.addEventListener("click", async () => {
      if (tlBusy) return;
      const st = ws.querySelector("#tlStatus");
      if (!files.length) { st.innerHTML = `<div class="error-card">Please add at least one compatible file first.</div>`; return; }

      tlBusy = true;
      runBtn.disabled = true;
      const origRunLabel = runBtn.textContent;
      runBtn.textContent = "Processing…";
      st.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill" id="tlBar"></div></div><div class="progress-meta"><span id="tlMsg">Starting…</span><span id="tlPct">0%</span></div></div>`;
      const setProg = (pct, msg) => {
        const b = ws.querySelector("#tlBar"), m = ws.querySelector("#tlMsg"), p = ws.querySelector("#tlPct");
        if (b) {
          b.style.width = `${pct}%`;
          b.classList.toggle("is-working", pct > 0 && pct < 100);
        }
        if (m) m.textContent = msg;
        if (p) p.textContent = `${pct}%`;
      };

      try {
        // ---- 100% IN-BROWSER PATHS ----
        if (tool.id === "merge") {
          const out = await window.BrowserOps.mergePDFs(files, setProg);
          return this.renderLocalResult(st, out, tool.title);
        }
        if (tool.id === "rotate") {
          const out = await window.BrowserOps.rotatePDF(files[0], Number(ws.querySelector("#optAngle").value), ws.querySelector("#optPages").value, setProg);
          return this.renderLocalResult(st, out, tool.title);
        }
        if (tool.id === "split") {
          const out = await window.BrowserOps.splitPDF(files[0], ws.querySelector("#optSplitMode").value, ws.querySelector("#optRanges").value, ws.querySelector("#optEveryN").value, setProg);
          return this.renderLocalResult(st, out, tool.title);
        }
        if (tool.id === "remove-pages") {
          const out = await window.BrowserOps.removePagesPDF(files[0], ws.querySelector("#optRemPages").value, setProg);
          return this.renderLocalResult(st, out, tool.title);
        }
        if (tool.id === "extract-pages") {
          const out = await window.BrowserOps.extractPagesPDF(files[0], ws.querySelector("#optExtPages").value, setProg);
          return this.renderLocalResult(st, out, tool.title);
        }
        if (tool.id === "jpg-to-pdf" || tool.id === "images-to-pdf") {
          const out = await window.BrowserOps.imagesToPDF(files, ws.querySelector("#optPgSz").value, ws.querySelector("#optOrient").value, Number(ws.querySelector("#optMargin").value), setProg);
          return this.renderLocalResult(st, out, tool.title);
        }
        if (tool.id === "image-convert") {
          const out = await window.BrowserOps.convertImagesBatch(files, ws.querySelector("#optImgFmt").value, Number(ws.querySelector("#optImgQ").value) / 100, Number(ws.querySelector("#optImgW").value), ws.querySelector("#optImgGray").checked, setProg);
          return this.renderLocalResult(st, out, tool.title);
        }

        // ---- SERVER PATHS (AUTO-DELETED <= 1 HOUR) ----
        if (tool.id === "scan-to-pdf") {
          const fd = new FormData();
          files.forEach((f) => fd.append("files", f));
          const mode = ws.querySelector("#optScanMode").value;
          if (mode !== "none") fd.append("scan_enhance", mode);
          fd.append("deskew", ws.querySelector("#optScanDeskew").checked ? "true" : "false");
          const res = await window.FolioAPI.postForm("/api/images-to-pdf", fd, setProg);
          this.renderServerResult(st, res, tool.title);
          return this.addRecent(res.filename, tool.title, res.size_bytes, res.download_url, res.job_id, false);
        }

        if (tool.id === "summarize") {
          const fd = new FormData();
          fd.append("file", files[0]);
          fd.append("max_sentences", ws.querySelector("#optSumLen").value);
          const res = await window.FolioAPI.postForm("/api/pdf/summarize", fd, setProg);
          const sd = res.summary_data;
          st.innerHTML = `
            <div class="result-card">
              <div class="result-head"><span class="result-title">Summary Ready</span><span class="badge badge-neutral">${this.esc(sd.mode)}</span></div>
              <div class="result-stats">
                <span class="stat-pill">Pages: ${sd.pages}</span>
                <span class="stat-pill">Words: ${sd.words}</span>
                <span class="stat-pill">Read: ~${sd.reading_minutes} min</span>
                ${Object.entries(sd.pii_counts || {}).map(([k, v]) => `<span class="stat-pill">PII ${k}: ${v}</span>`).join("")}
              </div>
              ${sd.warning ? `<div class="error-card">${this.esc(sd.warning)}</div>` : `<div class="text-preview">${this.esc(sd.summary)}</div>`}
              ${sd.top_keywords.length ? `<div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:6px;">${sd.top_keywords.map((k) => `<span class="badge badge-neutral">${this.esc(k.word)} (${k.count})</span>`).join("")}</div>` : ""}
              <div class="ttl-note">Source PDF was deleted immediately after text extraction.</div>
            </div>`;
          return;
        }

        // Batch-capable single-file server tools (per-file error isolation so one bad file never drops others)
        const results = [];
        const batchErrors = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const prefix = files.length > 1 ? `[${i + 1}/${files.length}] ${f.name}: ` : "";
          try {
            const fd = new FormData();
            fd.append("file", f);
            let endpoint = "";

          if (tool.id === "compress") {
            endpoint = "/api/pdf/compress";
            fd.append("level", ws.querySelector("#optLevel").value);
          } else if (tool.id === "flatten") {
            endpoint = "/api/pdf/flatten";
          } else if (tool.id === "grayscale") {
            endpoint = "/api/pdf/grayscale";
            fd.append("dpi", ws.querySelector("#optDpi").value);
          } else if (tool.id === "rasterize") {
            endpoint = "/api/pdf/rasterize";
            fd.append("dpi", ws.querySelector("#optDpi").value);
          } else if (tool.id === "repair") {
            endpoint = "/api/pdf/repair";
          } else if (tool.id === "pdfa") {
            endpoint = "/api/pdf/pdfa";
          } else if (tool.id === "watermark") {
            endpoint = "/api/pdf/watermark";
            fd.append("text", ws.querySelector("#optWmText").value);
            fd.append("position", ws.querySelector("#optWmPos").value);
            fd.append("opacity", ws.querySelector("#optWmOp").value);
            fd.append("color", ws.querySelector("#optWmColor").value);
            const wi = ws.querySelector("#optWmImg").files[0];
            if (wi) fd.append("watermark_image", wi);
          } else if (tool.id === "page-numbers") {
            endpoint = "/api/pdf/page-numbers";
            fd.append("position", ws.querySelector("#optPnPos").value);
            fd.append("fmt", ws.querySelector("#optPnFmt").value);
            fd.append("start_number", ws.querySelector("#optPnStart").value);
            fd.append("skip_first", ws.querySelector("#optPnSkip").checked ? "true" : "false");
          } else if (tool.id === "protect") {
            endpoint = "/api/pdf/protect";
            fd.append("user_password", ws.querySelector("#optPw").value);
            fd.append("allow_print", ws.querySelector("#optAllowPrint").checked ? "true" : "false");
            fd.append("allow_copy", ws.querySelector("#optAllowCopy").checked ? "true" : "false");
          } else if (tool.id === "unlock") {
            endpoint = "/api/pdf/unlock";
            fd.append("password", ws.querySelector("#optUnlockPw").value);
          } else if (tool.id === "clean-metadata") {
            endpoint = "/api/pdf/clean-metadata";
            fd.append("remove_metadata", ws.querySelector("#optClMeta").checked ? "true" : "false");
            fd.append("remove_embedded_files", ws.querySelector("#optClFiles").checked ? "true" : "false");
            fd.append("remove_javascript", ws.querySelector("#optClJs").checked ? "true" : "false");
            fd.append("remove_annotations", ws.querySelector("#optClAnnots").checked ? "true" : "false");
          } else if (tool.id === "pdf-target-size") {
            endpoint = "/api/pdf/target-compress";
            fd.append("target_kb", ws.querySelector("#optTargetKb").value);
          } else if (tool.id === "pdf-long-image") {
            endpoint = "/api/pdf/long-image";
            fd.append("fmt", ws.querySelector("#optLongFmt").value);
            fd.append("dpi", ws.querySelector("#optLongDpi").value);
          } else if (tool.id === "word-to-excel") {
            endpoint = "/api/convert/word-to-excel";
          } else if (tool.id === "excel-to-word") {
            endpoint = "/api/convert/excel-to-word";
          } else if (tool.id === "office-clean") {
            endpoint = "/api/office/clean-metadata";
          } else if (tool.id === "split-half") {
            endpoint = "/api/pdf/split-half";
            fd.append("orientation", ws.querySelector("#optHalfDir").value);
          } else if (tool.id === "split-size") {
            endpoint = "/api/pdf/split-size";
            fd.append("max_mb", ws.querySelector("#optMaxMb").value);
          } else if (tool.id === "split-text") {
            endpoint = "/api/pdf/split-text";
            fd.append("keyword", ws.querySelector("#optSplitKw").value);
          } else if (tool.id === "split-bookmarks") {
            endpoint = "/api/pdf/split-bookmarks";
          } else if (tool.id === "flip") {
            endpoint = "/api/pdf/flip";
            fd.append("direction", ws.querySelector("#optFlipDir").value);
          } else if (tool.id === "reverse-dup") {
            endpoint = "/api/pdf/reverse-dup";
            fd.append("action", ws.querySelector("#optRevDup").value);
            fd.append("times", ws.querySelector("#optDupTimes").value);
          } else if (tool.id === "n-up") {
            endpoint = "/api/pdf/n-up";
            fd.append("per_sheet", ws.querySelector("#optNup").value);
            fd.append("border", ws.querySelector("#optNupBorder").checked ? "true" : "false");
          } else if (tool.id === "booklet") {
            endpoint = "/api/pdf/booklet";
          } else if (tool.id === "resize-pages") {
            endpoint = "/api/pdf/resize-pages";
            fd.append("page_size", ws.querySelector("#optResSz").value);
            fd.append("margin_pt", ws.querySelector("#optResM").value);
          } else if (tool.id === "bates") {
            endpoint = "/api/pdf/bates";
            fd.append("prefix", ws.querySelector("#optBPrefix").value);
            fd.append("start_number", ws.querySelector("#optBStart").value);
            fd.append("digits", ws.querySelector("#optBDigits").value);
            fd.append("position", ws.querySelector("#optBPos").value);
          } else if (tool.id === "headers-footers") {
            endpoint = "/api/pdf/headers-footers";
            fd.append("header_left", ws.querySelector("#optHL").value);
            fd.append("header_center", ws.querySelector("#optHC").value);
            fd.append("header_right", ws.querySelector("#optHR").value);
            fd.append("footer_left", ws.querySelector("#optFL").value);
            fd.append("footer_center", ws.querySelector("#optFC").value);
            fd.append("footer_right", ws.querySelector("#optFR").value);
          } else if (tool.id === "invert-colors") {
            endpoint = "/api/pdf/color-filter";
            fd.append("mode", ws.querySelector("#optColMode").value);
          } else if (tool.id === "pdf-to-epub") {
            endpoint = "/api/pdf/to-epub";
            fd.append("title", ws.querySelector("#optEpTitle").value);
            fd.append("author", ws.querySelector("#optEpAuthor").value);
          } else if (tool.id === "extract-attachments") {
            endpoint = "/api/pdf/extract-attachments";
          } else if (tool.id === "extract-images") {
            endpoint = "/api/convert";
            fd.append("target_format", "png");
            fd.append("options", JSON.stringify({ extract_embedded: true }));
          } else if (tool.id === "extract-text") {
            endpoint = "/api/convert";
            fd.append("target_format", "txt");
          } else if (tool.id === "auto-redact-pii") {
            endpoint = "/api/pdf/redact";
            const cats = [];
            if (ws.querySelector("#arEmail").checked) cats.push("email");
            if (ws.querySelector("#arPhone").checked) cats.push("phone");
            if (ws.querySelector("#arSsn").checked) cats.push("ssn");
            if (ws.querySelector("#arCard").checked) cats.push("credit_card");
            if (ws.querySelector("#arIban").checked) cats.push("iban");
            fd.append("auto_pii", JSON.stringify(cats));
            fd.append("scrub_metadata", "true");
          } else if (tool.id === "change-password") {
            endpoint = "/api/pdf/change-password";
            fd.append("old_password", ws.querySelector("#optOldPw").value);
            fd.append("new_password", ws.querySelector("#optNewPw").value);
            fd.append("allow_print", ws.querySelector("#optChPrint").checked ? "true" : "false");
          } else if (tool.id === "translate") {
            endpoint = "/api/pdf/translate";
            fd.append("source_lang", ws.querySelector("#optTrSrc").value);
            fd.append("target_lang", ws.querySelector("#optTrTgt").value);
          } else if (tool.id === "ocr") {
            endpoint = "/api/ocr";
            fd.append("dpi", ws.querySelector("#optOcrDpi").value);
            fd.append("enhance", ws.querySelector("#optOcrEnh").checked ? "true" : "false");
            fd.append("deskew", ws.querySelector("#optOcrDeskew").checked ? "true" : "false");
            fd.append("skip_existing_text", ws.querySelector("#optOcrSkip").checked ? "true" : "false");
            fd.append("page_range", (ws.querySelector("#optOcrRange")?.value || "").trim());
          } else if (["universal-convert", "pdf-to-word", "pdf-to-excel", "pdf-to-pptx", "pdf-to-md", "pdf-to-jpg", "word-to-pdf", "powerpoint-to-pdf", "excel-to-pdf"].includes(tool.id)) {
            endpoint = "/api/convert";
            let tf = "docx";
            if (tool.id === "pdf-to-word") tf = "docx";
            else if (tool.id === "pdf-to-md") tf = "md";
            else if (["word-to-pdf", "powerpoint-to-pdf", "excel-to-pdf"].includes(tool.id)) tf = "pdf";
            else tf = ws.querySelector("#optTarget").value;
            fd.append("target_format", tf);
            const opts = {};
            const pm = ws.querySelector("#optPptxMode");
            if (pm) opts.pptx_mode = pm.value;
            const idpi = ws.querySelector("#optImgDpi");
            if (idpi) opts.dpi = Number(idpi.value);
            const ee = ws.querySelector("#optExtractEmb");
            if (ee) opts.extract_embedded = ee.checked;
            fd.append("options", JSON.stringify(opts));
          }

          const res = await window.FolioAPI.postForm(endpoint, fd, (pct, msg) => setProg(pct, prefix + msg));
          results.push(res);
          this.addRecent(res.filename, tool.title, res.size_bytes, res.download_url, res.job_id, false);
          } catch (itemErr) {
            if (files.length === 1) throw itemErr;
            batchErrors.push({ name: f.name, error: itemErr.message || "Failed" });
          }
        }

        if (!results.length && batchErrors.length) {
          throw new Error(batchErrors.map((e) => `${e.name}: ${e.error}`).join(" | "));
        }
        if (results.length === 1 && !batchErrors.length) {
          this.renderServerResult(st, results[0], tool.title);
        } else {
          const errHtml = batchErrors.map((e) => `<div class="error-card" style="margin-top:8px;"><strong>${this.esc(e.name)}:</strong> ${this.esc(e.error)}</div>`).join("");
          st.innerHTML = results.map((r) => `<div class="result-card" style="margin-top:10px;"><div class="result-head"><span class="result-title">${this.esc(r.filename)}</span><div class="result-actions"><a class="btn btn-primary btn-sm" href="${r.download_url}" download="${this.esc(r.filename)}">Download (${window.FolioAPI.formatBytes(r.size_bytes)})</a><button type="button" class="btn btn-ghost btn-sm" data-del-job="${r.job_id}">Delete Now</button></div></div></div>`).join("") + errHtml;
          this._wireDeleteButtons(st);
        }
        this.refreshPrivacyBadge();
      } catch (err) {
        st.innerHTML = `<div class="error-card"><strong>Error:</strong> ${this.esc(err.message)}</div>`;
      } finally {
        tlBusy = false;
        runBtn.disabled = false;
        runBtn.textContent = origRunLabel;
      }
    });

    renderQueue();
    renderOpts();
    bindPreviewListeners();
    ensurePreviewSession();
  },

  renderLocalResult(container, out, label) {
    const url = URL.createObjectURL(out.blob);
    const pills = Object.entries(out.summary || {})
      .filter(([k]) => k !== "processed_locally")
      .map(([k, v]) => `<span class="stat-pill">${this.esc(k.replace(/_/g, " "))}: <strong>${this.esc(v)}</strong></span>`)
      .join("");
    container.innerHTML = `
      <div class="result-card">
        <div class="result-head">
          <span class="result-title">${this.esc(out.filename)}</span>
          <span class="badge badge-local">Processed locally</span>
        </div>
        <div class="result-stats">${pills}<span class="stat-pill">Size: <strong>${window.FolioAPI.formatBytes(out.blob.size)}</strong></span></div>
        <div class="result-actions">
          <a class="btn btn-primary btn-md" href="${url}" download="${this.esc(out.filename)}">Download</a>
        </div>
      </div>`;
    this.addRecent(out.filename, label, out.blob.size, url, null, true);
    this.toast(`${label} complete (in-browser).`, "success");
  },

  renderServerResult(container, res, label) {
    const summary = res.summary || {};
    const extracted = summary.extracted_text;
    const pills = Object.entries(summary)
      .filter(([k, v]) => typeof v !== "object" && k !== "extracted_text" && k !== "unified_diff" && k !== "note" && String(v).length < 60)
      .map(([k, v]) => `<span class="stat-pill">${this.esc(k.replace(/_/g, " "))}: <strong>${this.esc(v)}</strong></span>`)
      .join("");
    const verifiedBanner =
      summary.verified_clean === true
        ? `<div style="margin:8px 0;font-weight:700;color:var(--emerald);">✓ Verification Passed: 0 leaked text matches &amp; 0 raw byte leaks detected.</div>`
        : summary.verified_clean === false
        ? `<div style="margin:8px 0;font-weight:700;color:var(--redact);">⚠ Warning: ${summary.leaked_text_matches} potential remaining match(es) detected — review carefully!</div>`
        : "";

    const minsLeft = Math.max(1, Math.ceil((res.auto_delete_seconds || 3600) / 60));
    container.innerHTML = `
      <div class="result-card ${summary.verified_clean === false ? "is-warn" : ""}">
        <div class="result-head">
          <span class="result-title">${this.esc(res.filename)}</span>
        </div>
        ${verifiedBanner}
        <div class="result-stats">${pills}<span class="stat-pill">Size: <strong>${window.FolioAPI.formatBytes(res.size_bytes)}</strong></span></div>
        ${summary.note ? `<div class="muted" style="font-size:.82rem;margin-bottom:10px;">${this.esc(summary.note)}</div>` : ""}
        ${summary.warning ? `<div class="error-card" style="margin-bottom:10px;">${this.esc(summary.warning)}</div>` : ""}
        <div class="result-actions">
          <a class="btn btn-primary btn-md" href="${res.download_url}" download="${this.esc(res.filename)}">Download</a>
          <button type="button" class="btn btn-ghost btn-sm" data-del-job="${res.job_id}">Delete Now</button>
        </div>
        ${extracted ? `<h4 style="margin:14px 0 6px;">Extracted Text</h4><div class="text-preview">${this.esc(extracted)}</div>` : ""}
      </div>`;
    this._wireDeleteButtons(container);
    this.toast(`${label} complete.`, "success");
    this.refreshPrivacyBadge();
  },

  _wireDeleteButtons(scope) {
    scope.querySelectorAll("[data-del-job]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const jid = btn.dataset.delJob;
        btn.disabled = true;
        btn.textContent = "Deleting…";
        try {
          await window.FolioAPI.deleteJob(jid);
          btn.textContent = "Deleted ✓";
          this.toast("Temporary server files deleted immediately.", "success");
          this.refreshPrivacyBadge();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Delete Now";
          this.toast(err.message, "error");
        }
      });
    });
  },

  addRecent(filename, toolTitle, sizeBytes, url, jobId, isLocal) {
    this.recentItems.unshift({ filename, toolTitle, sizeBytes, url, jobId, isLocal, time: new Date().toLocaleTimeString() });
    this.recentItems = this.recentItems.slice(0, 12);
    this.renderRecent();
  },

  renderRecent() {
    const sec = document.getElementById("recentSection");
    if (!this.recentItems.length) { sec.classList.add("hidden"); return; }
    sec.classList.remove("hidden");
    const list = document.getElementById("recentList");
    list.innerHTML = this.recentItems
      .map((it) => `
        <div class="recent-item">
          <div>
            <strong>${this.esc(it.filename)}</strong>
            <div class="muted" style="font-size:.78rem;">${this.esc(it.toolTitle)} · ${window.FolioAPI.formatBytes(it.sizeBytes)} · ${it.time}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <a class="btn btn-primary btn-sm" href="${it.url}" download="${this.esc(it.filename)}">Download</a>
          </div>
        </div>`)
      .join("");
  },

  refreshPrivacyBadge() {
    // Privacy button removed from topbar; kept as no-op for caller compatibility.
  },
};

document.addEventListener("DOMContentLoaded", () => App.init());
