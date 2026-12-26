/* DesignCraft-inspired Book Maker Studio for Bahubali.
 * Features: facing 2-page spreads, single & all-pages scroll preview, master/parent page headers & folios,
 * mirrored inside/outside margins (gutter), baseline grid overlay, bleed & crop marks preview,
 * threaded chapters with auto-pagination, auto Table of Contents with page numbers, drop caps,
 * 1/2 columns, paragraph styles, color swatches, cover image upload, PDF/MD/TXT import,
 * JSON project save/load, Undo/Redo, Print-Ready PDF export, and EPUB 3 export.
 * Zero inline scripts or on*= attributes (strict CSP compliant). */

window.BookMaker = {
  _esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  _defaultState() {
    return {
      title: "Chronicles of Mahishmati",
      subtitle: "An Illustrated Tale of Courage & Honor",
      author: "Your Name",
      publisher: "Bahubali Press",
      year: String(new Date().getFullYear()),
      edition: "First Edition",
      isbn: "",
      copyright_note: "All rights reserved. No part of this publication may be reproduced without written permission.",
      cover_image: null,
      trim_size: "6x9",
      margins: { top: 54, bottom: 54, inside: 64, outside: 46 },
      font_key: "georgia",
      font_size: 10.5,
      line_height: 1.48,
      columns: 1,
      align: "justify",
      drop_cap: true,
      indent_first: true,
      odd_chapter_start: true,
      include_cover: true,
      include_copyright: true,
      include_toc: true,
      running_headers: true,
      page_numbers: true,
      folio_pos: "bottom-outside",
      opener_style: "royal",
      paper_color: "#FFFDF8",
      ink_color: "#1A1C22",
      accent_color: "#781F27",
      bleed_marks: false,
      booklet_impose: false,
      show_guides: true,
      show_baseline: false,
      chapters: [
        {
          title: "The Dawn Over the Kingdom",
          subtitle: "Where legends begin",
          body:
            "Sunlight swept across the carved granite towers of the citadel as the morning drums echoed through the valley below. Merchants unrolled bolts of crimson silk beside the canal while scholars carried fresh manuscripts toward the grand hall.\n\n" +
            "> \"A kingdom stands not upon its walls of stone, but upon the strength of its promise.\"\n\n" +
            "By noon, the royal scribes had gathered every chronicle into a single bound volume. Each page bore wide inner margins, crisp running headers, and balanced lines of type meant to endure for generations.\n\n" +
            "---\n\n" +
            "## Crafting Your Book\n\n" +
            "Use the **Chapters** panel on the left to add, reorder, or import chapters from `.txt`, `.md`, or `.pdf` files. Switch to **Layout & Style** to tune trim sizes (`6\"×9\"`, `A5`, `5\"×8\"`, `8\"×8\"`), mirrored margins, fonts, drop caps, columns, color swatches, and print-ready **0.125\" bleed & crop marks**.",
        },
        {
          title: "The Art of the Spread",
          subtitle: "Typography, grids, and facing pages",
          body:
            "Every great printed book is designed as a pair of facing pages: the left-hand **verso** and the right-hand **recto**. Together they form a spread anchored by a generous inner gutter so text never disappears into the binding.\n\n" +
            "- Toggle **Spread / Single / All Pages** in the top bar to inspect facing layouts or scroll continuously.\n" +
            "- Turn on the **Baseline Grid** overlay to visualize rhythmic vertical spacing.\n" +
            "- Enable **Start chapters on odd page** for classic right-hand chapter openers.\n" +
            "- Click **Export Print PDF** for embedded fonts, automatic Table of Contents page numbers, real PDF bookmarks, and optional saddle-stitch booklet imposition.\n" +
            "- Click **Export .EPUB** to generate a standards-compliant EPUB 3 e-book ready for readers.",
        },
      ],
    };
  },

  _trimDimsPt(key) {
    const map = {
      "6x9": [432, 648],
      "5.5x8.5": [396, 612],
      "5x8": [360, 576],
      "a5": [419.53, 595.28],
      "a4": [595.28, 841.89],
      "letter": [612, 792],
      "8x8": [576, 576],
    };
    return map[key] || map["6x9"];
  },

  _inlineMd(text) {
    let esc = this._esc(text);
    esc = esc.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    esc = esc.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "<em>$1</em>");
    return esc;
  },

  _bodyToHtml(body, dropCap, indentFirst, accent) {
    const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let pBuf = [];
    let lBuf = [];
    let lTag = "ul";
    let firstDone = false;

    const flushP = () => {
      if (!pBuf.length) return;
      const j = pBuf.join(" ").trim();
      pBuf = [];
      if (!j) return;
      if (!firstDone) {
        firstDone = true;
        if (dropCap && j.length >= 2 && /[A-Za-z0-9]/.test(j[0])) {
          out.push(`<p class="bk-p-no"><span class="bk-dropcap" style="color:${this._esc(accent)};">${this._esc(j[0])}</span>${this._inlineMd(j.slice(1))}</p>`);
          return;
        }
        out.push(`<p class="bk-p-no">${this._inlineMd(j)}</p>`);
        return;
      }
      out.push(`<p class="${indentFirst ? "bk-p-indent" : "bk-p-spaced"}">${this._inlineMd(j)}</p>`);
    };
    const flushL = () => {
      if (!lBuf.length) return;
      out.push(`<${lTag}>${lBuf.map((x) => `<li>${this._inlineMd(x)}</li>`).join("")}</${lTag}>`);
      lBuf = [];
    };

    for (const raw of lines) {
      const s = raw.trim();
      if (!s) { flushP(); flushL(); continue; }
      if (s === "---" || s === "***" || s === "___") {
        flushP(); flushL();
        out.push(`<div class="bk-scene" style="color:${this._esc(accent)};">✦ &nbsp; ✦ &nbsp; ✦</div>`);
        continue;
      }
      if (s.startsWith("## ")) { flushP(); flushL(); out.push(`<h3>${this._inlineMd(s.slice(3))}</h3>`); continue; }
      if (s.startsWith("# ")) { flushP(); flushL(); out.push(`<h2>${this._inlineMd(s.slice(2))}</h2>`); continue; }
      if (s.startsWith("> ")) { flushP(); flushL(); out.push(`<blockquote style="border-left-color:${this._esc(accent)};">${this._inlineMd(s.slice(2))}</blockquote>`); continue; }
      if (/^[-*•]\s+/.test(s)) { flushP(); if (lBuf.length && lTag !== "ul") flushL(); lTag = "ul"; lBuf.push(s.replace(/^[-*•]\s+/, "")); continue; }
      if (/^\d+[.)]\s+/.test(s)) { flushP(); if (lBuf.length && lTag !== "ol") flushL(); lTag = "ol"; lBuf.push(s.replace(/^\d+[.)]\s+/, "")); continue; }
      flushL();
      pBuf.push(s);
    }
    flushP();
    flushL();
    return out.join("\n");
  },

  _toRoman(n) {
    if (n <= 0) return "";
    const map = [[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
    let s = "";
    for (const [v, sym] of map) { while (n >= v) { s += sym; n -= v; } }
    return s;
  },

  _estimateChapterPages(ch, st) {
    const [tw, th] = this._trimDimsPt(st.trim_size);
    const contentW = Math.max(120, tw - st.margins.inside - st.margins.outside);
    const contentH = Math.max(160, th - st.margins.top - st.margins.bottom);
    const charsPerLine = Math.max(18, Math.floor((contentW / (st.font_size * 0.52)) * (st.columns === 2 ? 0.92 : 1)));
    const linesPerPage = Math.max(8, Math.floor(contentH / (st.font_size * st.line_height)));
    const paras = String(ch.body || "").split(/\n+/).filter((p) => p.trim());
    let lines = 7; // chapter opener block
    for (const p of paras) {
      lines += Math.max(1, Math.ceil(p.trim().length / charsPerLine)) + 0.6;
    }
    return Math.max(1, Math.ceil(lines / linesPerPage));
  },

  _buildPreviewPages(st, fontCss) {
    const pages = [];
    const esc = (x) => this._esc(x);
    let front = 1;

    if (st.include_cover) {
      const bgStyle = st.cover_image
        ? `background-image:url('${st.cover_image}');background-size:cover;background-position:center;`
        : `background:${esc(st.paper_color)};`;
      const innerHtml = st.cover_image
        ? `<div class="bk-cover-scrim">
             <div class="bk-cov-ed">${esc(st.edition)}</div>
             <div class="bk-cov-title">${esc(st.title)}</div>
             ${st.subtitle ? `<div class="bk-cov-sub">${esc(st.subtitle)}</div>` : ""}
             <div class="bk-cov-rule"></div>
             ${st.author ? `<div class="bk-cov-author">${esc(st.author)}</div>` : ""}
           </div>`
        : `<div class="bk-cover-frame" style="border-color:${esc(st.accent_color)};">
             <div class="bk-cover-inner" style="border-color:${esc(st.accent_color)};">
               <div class="bk-cov-ed" style="color:${esc(st.accent_color)};">${esc(st.edition)}</div>
               <div class="bk-cov-title" style="color:${esc(st.ink_color)};">${esc(st.title)}</div>
               ${st.subtitle ? `<div class="bk-cov-sub" style="color:${esc(st.accent_color)};">${esc(st.subtitle)}</div>` : ""}
               <div class="bk-cov-rule" style="border-color:${esc(st.accent_color)};"></div>
               ${st.author ? `<div class="bk-cov-author" style="color:${esc(st.ink_color)};">${esc(st.author)}</div>` : ""}
             </div>
           </div>`;
      pages.push({ kind: "cover", folio: "", isOdd: true, bgStyle, html: innerHtml, label: "Cover" });
      front++;
    }

    if (st.include_copyright) {
      const html = `<div class="bk-copyright" style="color:${esc(st.ink_color)};">
        <strong>${esc(st.title)}</strong><br>${esc(st.edition)}<br><br>
        Copyright © ${esc(st.year)} ${esc(st.author || st.publisher || "Author")}<br>
        ${st.publisher ? `Published by ${esc(st.publisher)}<br>` : ""}
        ${st.isbn ? `ISBN: ${esc(st.isbn)}<br>` : ""}
        <br>${esc(st.copyright_note)}
      </div>`;
      pages.push({ kind: "copyright", folio: "", isOdd: false, html, label: "Copyright" });
      front++;
    }

    // Compute approximate chapter starting page numbers for live TOC preview
    let bodyNum = 1;
    const tocItems = [];
    const chChunks = [];
    st.chapters.forEach((ch, idx) => {
      if (st.odd_chapter_start && bodyNum % 2 === 0) {
        chChunks.push({ blank: true, pageNum: bodyNum });
        bodyNum++;
      }
      tocItems.push({ idx: idx + 1, title: ch.title, page: bodyNum });
      const estPages = this._estimateChapterPages(ch, st);
      const rawParas = String(ch.body || "").split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
      const perPage = Math.max(1, Math.ceil(rawParas.length / estPages));
      for (let p = 0; p < estPages; p++) {
        const slice = rawParas.slice(p * perPage, (p + 1) * perPage).join("\n\n");
        chChunks.push({
          blank: false,
          chIdx: idx + 1,
          title: ch.title,
          subtitle: ch.subtitle,
          isOpener: p === 0,
          pageNum: bodyNum,
          body: slice,
        });
        bodyNum++;
      }
    });

    if (st.include_toc) {
      const rows = tocItems
        .map((t) => `<div class="bk-toc-row"><span><strong style="color:${esc(st.accent_color)};">${t.idx}.</strong> ${esc(t.title)}</span><span class="bk-toc-dots"></span><strong>${t.page}</strong></div>`)
        .join("");
      pages.push({
        kind: "toc",
        folio: this._toRoman(front),
        isOdd: front % 2 === 1,
        label: "Contents",
        html: `<div class="bk-opener"><div class="bk-kicker" style="color:${esc(st.accent_color)};">Contents</div><div class="bk-op-title">Table of Contents</div><div class="bk-op-rule" style="border-color:${esc(st.accent_color)};"></div></div><div class="bk-toc">${rows}</div>`,
      });
      front++;
    }

    for (const c of chChunks) {
      if (c.blank) {
        pages.push({ kind: "blank", folio: "", isOdd: c.pageNum % 2 === 1, html: `<div class="bk-blank-note">Intentionally blank (verso before odd-page chapter start)</div>`, label: "Blank" });
        continue;
      }
      const isOdd = c.pageNum % 2 === 1;
      const kicker = st.opener_style === "royal" ? `✦ &nbsp; Chapter ${c.chIdx} &nbsp; ✦` : `Chapter ${c.chIdx}`;
      const opener = c.isOpener
        ? `<div class="bk-opener bk-op-${esc(st.opener_style)}">
             <div class="bk-kicker" style="color:${esc(st.accent_color)};">${kicker}</div>
             <div class="bk-op-title">${esc(c.title)}</div>
             ${c.subtitle ? `<div class="bk-op-sub">${esc(c.subtitle)}</div>` : ""}
             ${st.opener_style !== "minimal" ? `<div class="bk-op-rule" style="border-color:${esc(st.accent_color)};"></div>` : ""}
           </div>`
        : "";
      const bodyHtml = this._bodyToHtml(c.body, st.drop_cap && c.isOpener, st.indent_first, st.accent_color);
      pages.push({
        kind: "body",
        folio: String(c.pageNum),
        isOdd,
        isOpener: c.isOpener,
        chapterTitle: c.title,
        chIdx: c.chIdx - 1,
        label: `Ch. ${c.chIdx} · p.${c.pageNum}`,
        html: `${opener}<div class="bk-ch-body ${st.columns === 2 ? "is-2col" : ""}" style="text-align:${st.align};font-family:${fontCss};">${bodyHtml}</div>`,
      });
    }
    return pages;
  },

  async mountBookMaker(root, app) {
    let state = this._defaultState();
    let activeChapter = 0;
    let activeSideTab = "chapters";
    let viewMode = "spread"; // spread | single | all
    let curSpread = 0;
    let curSingle = 0;
    let zoom = 100;
    let undoStack = [];
    let redoStack = [];
    let availableFonts = [];

    const clone = () => JSON.parse(JSON.stringify(state));
    const pushUndo = () => {
      undoStack.push(clone());
      if (undoStack.length > 40) undoStack.shift();
      redoStack = [];
    };

    try {
      const fr = await fetch("/api/fonts");
      const fd = await fr.json();
      availableFonts = fd.fonts || [];
      let styleEl = document.getElementById("folioDynamicFonts");
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "folioDynamicFonts";
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = availableFonts
        .flatMap((f) => {
          const faces = [`@font-face { font-family: '${f.name}'; src: url('${f.url}'); font-weight: 400; font-style: normal; font-display: swap; }`];
          if (f.url_bold) faces.push(`@font-face { font-family: '${f.name}'; src: url('${f.url_bold}'); font-weight: 700; font-style: normal; font-display: swap; }`);
          if (f.url_italic) faces.push(`@font-face { font-family: '${f.name}'; src: url('${f.url_italic}'); font-weight: 400; font-style: italic; font-display: swap; }`);
          if (f.url_bold_italic) faces.push(`@font-face { font-family: '${f.name}'; src: url('${f.url_bold_italic}'); font-weight: 700; font-style: italic; font-display: swap; }`);
          return faces;
        })
        .join("\n");
    } catch (_) {}

    const fontCssForKey = (k) => {
      const found = availableFonts.find((f) => f.key === k);
      return found ? found.css : "Georgia, 'Times New Roman', serif";
    };

    const totalWords = () =>
      state.chapters.reduce((sum, ch) => sum + (String(ch.body || "").trim().split(/\s+/).filter(Boolean).length), 0);

    root.innerHTML = `
      <div class="bk-studio">
        <div class="bk-topbar">
          <div class="bk-top-left">
            <span class="bk-badge">DesignCraft Book Studio</span>
            <button type="button" class="btn btn-ghost btn-sm" id="bkUndo" title="Undo">↩ Undo</button>
            <button type="button" class="btn btn-ghost btn-sm" id="bkRedo" title="Redo">↪ Redo</button>
            <button type="button" class="btn btn-ghost btn-sm" id="bkSaveJson" title="Save editable book project">Save .book.json</button>
            <label class="btn btn-ghost btn-sm" style="cursor:pointer;" title="Load saved .book.json project">Load Project<input type="file" id="bkLoadJson" accept=".json" class="sr-only" /></label>
          </div>
          <div class="bk-top-right">
            <div class="bk-seg" role="group" aria-label="Preview view mode">
              <button type="button" class="bk-seg-btn active" data-bk-view="spread">Spread</button>
              <button type="button" class="bk-seg-btn" data-bk-view="single">Single</button>
              <button type="button" class="bk-seg-btn" data-bk-view="all">All Pages</button>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="bkExportPdf">Export Print PDF</button>
            <button type="button" class="btn btn-ghost btn-sm" id="bkExportEpub">Export .EPUB</button>
          </div>
        </div>

        <div class="bk-workspace">
          <!-- LEFT INSPECTOR -->
          <aside class="bk-sidebar">
            <div class="bk-tabs">
              <button type="button" class="bk-tab active" data-bk-tab="chapters">Chapters</button>
              <button type="button" class="bk-tab" data-bk-tab="layout">Layout &amp; Style</button>
              <button type="button" class="bk-tab" data-bk-tab="front">Front Matter</button>
            </div>
            <div id="bkSideBody" class="bk-side-body"></div>
          </aside>

          <!-- CENTER: CHAPTER EDITOR + LIVE SPREAD PREVIEW -->
          <div class="bk-main">
            <div class="bk-editor-card">
              <div class="bk-ed-head">
                <input type="text" id="bkChTitle" class="bk-ch-title-inp" placeholder="Chapter title" aria-label="Chapter title" />
                <input type="text" id="bkChSub" class="bk-ch-sub-inp" placeholder="Optional subtitle…" aria-label="Chapter subtitle" />
              </div>
              <div class="bk-md-bar">
                <button type="button" class="bk-mini-btn" data-bk-ins="bold"><strong>B</strong></button>
                <button type="button" class="bk-mini-btn" data-bk-ins="italic"><em>I</em></button>
                <button type="button" class="bk-mini-btn" data-bk-ins="h1">H1</button>
                <button type="button" class="bk-mini-btn" data-bk-ins="h2">H2</button>
                <button type="button" class="bk-mini-btn" data-bk-ins="quote">“ Quote</button>
                <button type="button" class="bk-mini-btn" data-bk-ins="bullet">• List</button>
                <button type="button" class="bk-mini-btn" data-bk-ins="break">✦ Break</button>
                <span id="bkStats" class="muted" style="margin-left:auto;font-size:.76rem;"></span>
              </div>
              <textarea id="bkChBody" class="bk-textarea" placeholder="Write or paste your chapter text here… Use blank lines between paragraphs, **bold**, *italic*, # Heading, > Quote, --- Scene break."></textarea>
            </div>

            <div class="bk-preview-shell">
              <div class="bk-pv-bar">
                <button type="button" class="btn btn-ghost btn-sm" id="bkPrev">← Prev</button>
                <span id="bkPgInfo" style="font-size:.82rem;font-weight:700;">Spread 1 / 1</span>
                <button type="button" class="btn btn-ghost btn-sm" id="bkNext">Next →</button>
                <span class="muted" style="font-size:.76rem;margin-left:8px;">|</span>
                <button type="button" class="bk-mini-btn" id="bkZoomOut">−</button>
                <span id="bkZoomLbl" style="font-size:.78rem;font-weight:700;min-width:38px;text-align:center;">100%</span>
                <button type="button" class="bk-mini-btn" id="bkZoomIn">+</button>
                <label class="bk-inline-chk"><input type="checkbox" id="bkGuides" checked /> Margins</label>
                <label class="bk-inline-chk"><input type="checkbox" id="bkBaseline" /> Baseline Grid</label>
              </div>
              <div id="bkCanvas" class="bk-canvas"></div>
            </div>
            <div id="bkStatus"></div>
          </div>
        </div>
      </div>
    `;

    const chTitle = root.querySelector("#bkChTitle");
    const chSub = root.querySelector("#bkChSub");
    const chBody = root.querySelector("#bkChBody");
    const sideBody = root.querySelector("#bkSideBody");
    const canvas = root.querySelector("#bkCanvas");
    const statusBox = root.querySelector("#bkStatus");

    const syncEditorFromState = () => {
      activeChapter = Math.max(0, Math.min(state.chapters.length - 1, activeChapter));
      const ch = state.chapters[activeChapter];
      chTitle.value = ch.title;
      chSub.value = ch.subtitle;
      chBody.value = ch.body;
      root.querySelector("#bkStats").textContent = `${totalWords().toLocaleString()} words · ~${Math.max(1, Math.round(totalWords() / 250))} min read`;
    };

    const renderPageCard = (p, fontCss) => {
      const [tw, th] = this._trimDimsPt(state.trim_size);
      const scale = 0.66 * (zoom / 100);
      const wPx = Math.round(tw * scale);
      const hPx = Math.round(th * scale);
      const ml = (p.isOdd ? state.margins.inside : state.margins.outside) * scale;
      const mr = (p.isOdd ? state.margins.outside : state.margins.inside) * scale;
      const mt = state.margins.top * scale;
      const mb = state.margins.bottom * scale;
      const fsPx = Math.max(6, state.font_size * scale);
      const leadPx = Math.max(8, state.font_size * state.line_height * scale);

      const headerHtml =
        state.running_headers && p.kind === "body" && !p.isOpener
          ? `<div class="bk-running-hdr" style="top:${Math.max(6, mt * 0.42)}px;left:${ml}px;right:${mr}px;text-align:${p.isOdd ? "right" : "left"};font-size:${Math.max(6, fsPx * 0.78)}px;">${this._esc(p.isOdd ? p.chapterTitle : state.title)}</div>`
          : "";
      let folioHtml = "";
      if (state.page_numbers && p.folio) {
        const align = state.folio_pos === "bottom-center" ? "center" : p.isOdd ? "right" : "left";
        const posCss = state.folio_pos === "top-outside" ? `top:${Math.max(6, mt * 0.42)}px;` : `bottom:${Math.max(6, mb * 0.35)}px;`;
        folioHtml = `<div class="bk-folio" style="${posCss}left:${ml}px;right:${mr}px;text-align:${align};font-size:${Math.max(6, fsPx * 0.8)}px;">${this._esc(p.folio)}</div>`;
      }
      const gridStyle = state.show_baseline && p.kind !== "cover"
        ? `background-image:repeating-linear-gradient(to bottom, transparent 0, transparent ${leadPx - 1}px, rgba(79,70,229,0.16) ${leadPx - 1}px, rgba(79,70,229,0.16) ${leadPx}px);background-position:0 ${mt}px;`
        : "";
      const marginBox = state.show_guides && p.kind !== "cover"
        ? `<div class="bk-margin-guide" style="top:${mt}px;right:${mr}px;bottom:${mb}px;left:${ml}px;"></div>`
        : "";
      const cropHtml = state.bleed_marks
        ? `<span class="bk-crop tl"></span><span class="bk-crop tr"></span><span class="bk-crop bl"></span><span class="bk-crop br"></span>`
        : "";
      const padCss = p.kind === "cover" ? "0" : `${mt}px ${mr}px ${mb}px ${ml}px`;

      return `
        <div class="bk-page ${p.isOdd ? "is-recto" : "is-verso"} ${state.bleed_marks ? "has-bleed" : ""}" style="width:${wPx}px;height:${hPx}px;background-color:${this._esc(state.paper_color)};color:${this._esc(state.ink_color)};font-family:${fontCss};font-size:${fsPx}px;line-height:${state.line_height};${p.bgStyle || ""}${gridStyle}" data-bk-pg-ch="${p.chIdx ?? ""}">
          ${cropHtml}${marginBox}${headerHtml}
          <div class="bk-page-inner" style="padding:${padCss};">${p.html}</div>
          ${folioHtml}
        </div>`;
    };

    const renderPreview = () => {
      const fontCss = fontCssForKey(state.font_key);
      const pages = this._buildPreviewPages(state, fontCss);
      const info = root.querySelector("#bkPgInfo");

      if (viewMode === "spread") {
        // Classic book spreads: [Cover alone], [p2 | p3], [p4 | p5], ...
        const spreads = [];
        let i = 0;
        if (pages.length && pages[0].isOdd) {
          spreads.push([null, pages[0]]);
          i = 1;
        }
        while (i < pages.length) {
          spreads.push([pages[i] || null, pages[i + 1] || null]);
          i += 2;
        }
        curSpread = Math.max(0, Math.min(spreads.length - 1, curSpread));
        const pair = spreads[curSpread] || [null, null];
        info.textContent = `Spread ${curSpread + 1} / ${spreads.length} (${pages.length} pgs)`;
        root.querySelector("#bkPrev").disabled = curSpread <= 0;
        root.querySelector("#bkNext").disabled = curSpread >= spreads.length - 1;
        canvas.innerHTML = `<div class="bk-spread">${pair.map((p) => (p ? renderPageCard(p, fontCss) : `<div class="bk-page-spacer"></div>`)).join("")}</div>`;
      } else if (viewMode === "single") {
        curSingle = Math.max(0, Math.min(pages.length - 1, curSingle));
        info.textContent = `Page ${curSingle + 1} / ${pages.length}`;
        root.querySelector("#bkPrev").disabled = curSingle <= 0;
        root.querySelector("#bkNext").disabled = curSingle >= pages.length - 1;
        canvas.innerHTML = `<div class="bk-spread">${renderPageCard(pages[curSingle], fontCss)}</div>`;
      } else {
        info.textContent = `All ${pages.length} pages (scroll)`;
        root.querySelector("#bkPrev").disabled = true;
        root.querySelector("#bkNext").disabled = true;
        canvas.innerHTML = `<div class="bk-all-grid">${pages.map((p) => `<div class="bk-all-item"><span class="bk-all-lbl">${this._esc(p.label)}</span>${renderPageCard(p, fontCss)}</div>`).join("")}</div>`;
      }

      canvas.querySelectorAll("[data-bk-pg-ch]").forEach((el) => {
        el.addEventListener("click", () => {
          const ci = el.dataset.bkPgCh;
          if (ci !== "" && Number(ci) !== activeChapter) {
            activeChapter = Number(ci);
            syncEditorFromState();
            renderSidebar();
          }
        });
      });
    };

    const renderSidebar = () => {
      root.querySelectorAll("[data-bk-tab]").forEach((b) => b.classList.toggle("active", b.dataset.bkTab === activeSideTab));
      if (activeSideTab === "chapters") {
        const listHtml = state.chapters
          .map(
            (ch, idx) => `
            <div class="bk-ch-item ${idx === activeChapter ? "active" : ""}" draggable="true" data-ch-idx="${idx}">
              <span class="bk-drag" title="Drag to reorder">⋮⋮</span>
              <button type="button" class="bk-ch-sel" data-ch-sel="${idx}">
                <strong>${idx + 1}. ${this._esc(ch.title || "Untitled")}</strong>
                <small>${(String(ch.body || "").trim().split(/\s+/).filter(Boolean).length)} words</small>
              </button>
              <div class="bk-ch-acts">
                <button type="button" class="bk-mini-btn" data-ch-up="${idx}" title="Move up" ${idx === 0 ? "disabled" : ""}>↑</button>
                <button type="button" class="bk-mini-btn" data-ch-dn="${idx}" title="Move down" ${idx === state.chapters.length - 1 ? "disabled" : ""}>↓</button>
                <button type="button" class="bk-mini-btn" data-ch-del="${idx}" title="Delete chapter" ${state.chapters.length <= 1 ? "disabled" : ""}>✕</button>
              </div>
            </div>`
          )
          .join("");
        sideBody.innerHTML = `
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
            <button type="button" class="btn btn-primary btn-sm" id="bkAddCh">+ Chapter</button>
            <label class="btn btn-ghost btn-sm" style="cursor:pointer;">Import .txt/.md/.pdf<input type="file" id="bkImportFile" accept=".txt,.md,.pdf" class="sr-only" /></label>
          </div>
          <div class="bk-ch-list">${listHtml}</div>
          <hr class="bk-hr" />
          <div class="bk-sec-title">Book Details</div>
          <div class="field"><label>Title</label><input type="text" id="bkMetaTitle" value="${this._esc(state.title)}" /></div>
          <div class="field"><label>Subtitle</label><input type="text" id="bkMetaSub" value="${this._esc(state.subtitle)}" /></div>
          <div class="field"><label>Author</label><input type="text" id="bkMetaAuthor" value="${this._esc(state.author)}" /></div>
          <div class="field"><label>Cover Image</label>
            <div style="display:flex;gap:6px;align-items:center;">
              <label class="btn btn-ghost btn-sm" style="cursor:pointer;">Upload Cover<input type="file" id="bkCoverFile" accept=".png,.jpg,.jpeg,.webp" class="sr-only" /></label>
              ${state.cover_image ? `<button type="button" class="btn btn-ghost btn-sm" id="bkClearCover">Remove</button>` : `<span class="muted" style="font-size:.75rem;">Typographic cover</span>`}
            </div>
          </div>
        `;
        sideBody.querySelector("#bkAddCh").addEventListener("click", () => {
          pushUndo();
          state.chapters.push({ title: `Chapter ${state.chapters.length + 1}`, subtitle: "", body: "Start writing your new chapter here…" });
          activeChapter = state.chapters.length - 1;
          syncEditorFromState(); renderSidebar(); renderPreview();
        });
        sideBody.querySelectorAll("[data-ch-sel]").forEach((b) => b.addEventListener("click", () => {
          activeChapter = Number(b.dataset.chSel);
          syncEditorFromState(); renderSidebar();
        }));
        sideBody.querySelectorAll("[data-ch-up]").forEach((b) => b.addEventListener("click", () => {
          const i = Number(b.dataset.chUp);
          if (i <= 0) return;
          pushUndo();
          [state.chapters[i - 1], state.chapters[i]] = [state.chapters[i], state.chapters[i - 1]];
          activeChapter = i - 1;
          syncEditorFromState(); renderSidebar(); renderPreview();
        }));
        sideBody.querySelectorAll("[data-ch-dn]").forEach((b) => b.addEventListener("click", () => {
          const i = Number(b.dataset.chDn);
          if (i >= state.chapters.length - 1) return;
          pushUndo();
          [state.chapters[i + 1], state.chapters[i]] = [state.chapters[i], state.chapters[i + 1]];
          activeChapter = i + 1;
          syncEditorFromState(); renderSidebar(); renderPreview();
        }));
        sideBody.querySelectorAll("[data-ch-del]").forEach((b) => b.addEventListener("click", () => {
          if (state.chapters.length <= 1) return;
          pushUndo();
          state.chapters.splice(Number(b.dataset.chDel), 1);
          activeChapter = Math.max(0, Math.min(state.chapters.length - 1, activeChapter));
          syncEditorFromState(); renderSidebar(); renderPreview();
        }));
        // Drag-and-drop reorder chapters
        let dragIdx = null;
        sideBody.querySelectorAll(".bk-ch-item").forEach((el) => {
          el.addEventListener("dragstart", () => { dragIdx = Number(el.dataset.chIdx); el.classList.add("is-dragging"); });
          el.addEventListener("dragend", () => { el.classList.remove("is-dragging"); dragIdx = null; });
          el.addEventListener("dragover", (e) => e.preventDefault());
          el.addEventListener("drop", (e) => {
            e.preventDefault();
            const to = Number(el.dataset.chIdx);
            if (dragIdx === null || dragIdx === to) return;
            pushUndo();
            const [moved] = state.chapters.splice(dragIdx, 1);
            state.chapters.splice(to, 0, moved);
            activeChapter = to;
            syncEditorFromState(); renderSidebar(); renderPreview();
          });
        });
        sideBody.querySelector("#bkImportFile").addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            if (f.name.toLowerCase().endsWith(".pdf")) {
              const fd = new FormData();
              fd.append("file", f);
              const r = await fetch("/api/book/import-pdf", { method: "POST", body: fd });
              const data = await r.json();
              if (!r.ok) throw new Error(data.detail || "PDF import failed.");
              pushUndo();
              if (data.title) state.title = data.title;
              if (data.author) state.author = data.author;
              state.chapters = data.chapters;
              activeChapter = 0;
              app.toast(`Imported ${data.chapters.length} chapter(s) from PDF.`, "success");
            } else {
              const txt = await f.text();
              pushUndo();
              state.chapters.push({ title: f.name.replace(/\.[^.]+$/, ""), subtitle: "", body: txt });
              activeChapter = state.chapters.length - 1;
              app.toast(`Added "${f.name}" as a new chapter.`, "success");
            }
            syncEditorFromState(); renderSidebar(); renderPreview();
          } catch (err) {
            app.toast(err.message, "error");
          }
          e.target.value = "";
        });
        sideBody.querySelector("#bkCoverFile").addEventListener("change", (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (f.size > 5 * 1024 * 1024) { app.toast("Cover image must be under 5 MB.", "error"); return; }
          const reader = new FileReader();
          reader.onload = () => { pushUndo(); state.cover_image = reader.result; renderSidebar(); renderPreview(); };
          reader.readAsDataURL(f);
        });
        sideBody.querySelector("#bkClearCover")?.addEventListener("click", () => {
          pushUndo(); state.cover_image = null; renderSidebar(); renderPreview();
        });
        ["bkMetaTitle", "bkMetaSub", "bkMetaAuthor"].forEach((id, i) => {
          const k = ["title", "subtitle", "author"][i];
          sideBody.querySelector(`#${id}`).addEventListener("input", (e) => { state[k] = e.target.value; renderPreview(); });
        });
      } else if (activeSideTab === "layout") {
        const fontOpts = availableFonts.length
          ? availableFonts.map((f) => `<option value="${this._esc(f.key)}" ${f.key === state.font_key ? "selected" : ""}>${this._esc(f.name)} (${this._esc(f.category)})</option>`).join("")
          : `<option value="georgia">Georgia (Serif)</option><option value="times">Times New Roman</option><option value="arial">Arial</option>`;
        sideBody.innerHTML = `
          <div class="field"><label>Trim Size (Book Dimensions)</label>
            <select id="bkTrim">
              <option value="6x9" ${state.trim_size === "6x9" ? "selected" : ""}>6" × 9" US Trade Book</option>
              <option value="5.5x8.5" ${state.trim_size === "5.5x8.5" ? "selected" : ""}>5.5" × 8.5" Digest</option>
              <option value="5x8" ${state.trim_size === "5x8" ? "selected" : ""}>5" × 8" Novel / Pocket</option>
              <option value="a5" ${state.trim_size === "a5" ? "selected" : ""}>A5 (148 × 210 mm)</option>
              <option value="a4" ${state.trim_size === "a4" ? "selected" : ""}>A4 (210 × 297 mm)</option>
              <option value="letter" ${state.trim_size === "letter" ? "selected" : ""}>8.5" × 11" US Letter</option>
              <option value="8x8" ${state.trim_size === "8x8" ? "selected" : ""}>8" × 8" Square Book</option>
            </select>
          </div>
          <div class="bk-grid2">
            <div class="field"><label>Top (pt)</label><input type="number" id="bkMTop" min="24" max="120" value="${state.margins.top}" /></div>
            <div class="field"><label>Bottom (pt)</label><input type="number" id="bkMBot" min="24" max="120" value="${state.margins.bottom}" /></div>
            <div class="field"><label>Gutter Inside</label><input type="number" id="bkMIn" min="24" max="130" value="${state.margins.inside}" /></div>
            <div class="field"><label>Outside (pt)</label><input type="number" id="bkMOut" min="24" max="120" value="${state.margins.outside}" /></div>
          </div>
          <div class="field"><label>Book Font (Embedded in PDF)</label><select id="bkFont">${fontOpts}</select></div>
          <div class="bk-grid2">
            <div class="field"><label>Font Size (pt)</label><input type="number" id="bkFSize" min="7.5" max="22" step="0.5" value="${state.font_size}" /></div>
            <div class="field"><label>Line Height</label><input type="number" id="bkLH" min="1.1" max="2.2" step="0.05" value="${state.line_height}" /></div>
          </div>
          <div class="bk-grid2">
            <div class="field"><label>Columns</label>
              <select id="bkCols"><option value="1" ${state.columns === 1 ? "selected" : ""}>1 Column</option><option value="2" ${state.columns === 2 ? "selected" : ""}>2 Columns</option></select>
            </div>
            <div class="field"><label>Alignment</label>
              <select id="bkAlign"><option value="justify" ${state.align === "justify" ? "selected" : ""}>Justified</option><option value="left" ${state.align === "left" ? "selected" : ""}>Ragged Left</option></select>
            </div>
          </div>
          <div class="bk-grid3">
            <div class="field"><label>Paper</label><input type="color" id="bkPaperCol" value="${state.paper_color}" /></div>
            <div class="field"><label>Ink</label><input type="color" id="bkInkCol" value="${state.ink_color}" /></div>
            <div class="field"><label>Accent</label><input type="color" id="bkAccCol" value="${state.accent_color}" /></div>
          </div>
          <div class="bk-swatches">
            <button type="button" class="bk-swatch-btn" data-sw="#FFFFFF,#1A1C22,#781F27">Classic</button>
            <button type="button" class="bk-swatch-btn" data-sw="#F8F3E6,#2B2620,#781F27">Parchment</button>
            <button type="button" class="bk-swatch-btn" data-sw="#FFFDF8,#17191F,#C69B45">Royal Gold</button>
          </div>
          <label class="bk-chk"><input type="checkbox" id="bkDropCap" ${state.drop_cap ? "checked" : ""} /> Drop cap on chapter opening</label>
          <label class="bk-chk"><input type="checkbox" id="bkIndent" ${state.indent_first ? "checked" : ""} /> First-line paragraph indent</label>
          <label class="bk-chk"><input type="checkbox" id="bkOddStart" ${state.odd_chapter_start ? "checked" : ""} /> Start chapters on odd (recto) page</label>
          <label class="bk-chk"><input type="checkbox" id="bkBleed" ${state.bleed_marks ? "checked" : ""} /> Print bleed (0.125") &amp; crop marks</label>
          <label class="bk-chk"><input type="checkbox" id="bkBooklet" ${state.booklet_impose ? "checked" : ""} /> Saddle-stitch booklet imposition</label>
        `;
        const bind = (sel, fn) => sideBody.querySelector(sel)?.addEventListener("change", (e) => { fn(e.target); renderPreview(); });
        bind("#bkTrim", (t) => { state.trim_size = t.value; });
        bind("#bkMTop", (t) => { state.margins.top = Number(t.value) || 54; });
        bind("#bkMBot", (t) => { state.margins.bottom = Number(t.value) || 54; });
        bind("#bkMIn", (t) => { state.margins.inside = Number(t.value) || 64; });
        bind("#bkMOut", (t) => { state.margins.outside = Number(t.value) || 46; });
        bind("#bkFont", (t) => { state.font_key = t.value; });
        bind("#bkFSize", (t) => { state.font_size = Number(t.value) || 10.5; });
        bind("#bkLH", (t) => { state.line_height = Number(t.value) || 1.48; });
        bind("#bkCols", (t) => { state.columns = Number(t.value) || 1; });
        bind("#bkAlign", (t) => { state.align = t.value; });
        sideBody.querySelector("#bkPaperCol").addEventListener("input", (e) => { state.paper_color = e.target.value; renderPreview(); });
        sideBody.querySelector("#bkInkCol").addEventListener("input", (e) => { state.ink_color = e.target.value; renderPreview(); });
        sideBody.querySelector("#bkAccCol").addEventListener("input", (e) => { state.accent_color = e.target.value; renderPreview(); });
        sideBody.querySelectorAll("[data-sw]").forEach((b) => b.addEventListener("click", () => {
          const [p, i, a] = b.dataset.sw.split(",");
          state.paper_color = p; state.ink_color = i; state.accent_color = a;
          renderSidebar(); renderPreview();
        }));
        bind("#bkDropCap", (t) => { state.drop_cap = t.checked; });
        bind("#bkIndent", (t) => { state.indent_first = t.checked; });
        bind("#bkOddStart", (t) => { state.odd_chapter_start = t.checked; });
        bind("#bkBleed", (t) => { state.bleed_marks = t.checked; });
        bind("#bkBooklet", (t) => { state.booklet_impose = t.checked; });
      } else {
        sideBody.innerHTML = `
          <div class="bk-sec-title">Master / Parent Page</div>
          <label class="bk-chk"><input type="checkbox" id="bkHdr" ${state.running_headers ? "checked" : ""} /> Alternating running headers</label>
          <label class="bk-chk"><input type="checkbox" id="bkPNums" ${state.page_numbers ? "checked" : ""} /> Page numbers (folios)</label>
          <div class="field" style="margin-top:8px;"><label>Folio Position</label>
            <select id="bkFolioPos">
              <option value="bottom-outside" ${state.folio_pos === "bottom-outside" ? "selected" : ""}>Bottom Outside (Mirrored)</option>
              <option value="bottom-center" ${state.folio_pos === "bottom-center" ? "selected" : ""}>Bottom Center</option>
              <option value="top-outside" ${state.folio_pos === "top-outside" ? "selected" : ""}>Top Outside (Mirrored)</option>
            </select>
          </div>
          <div class="field"><label>Chapter Opener Style</label>
            <select id="bkOpStyle">
              <option value="royal" ${state.opener_style === "royal" ? "selected" : ""}>Royal Ornamental</option>
              <option value="classic" ${state.opener_style === "classic" ? "selected" : ""}>Classic Centered</option>
              <option value="minimal" ${state.opener_style === "minimal" ? "selected" : ""}>Minimal Left</option>
            </select>
          </div>
          <hr class="bk-hr" />
          <div class="bk-sec-title">Front Matter</div>
          <label class="bk-chk"><input type="checkbox" id="bkIncCov" ${state.include_cover ? "checked" : ""} /> Cover / Title Page</label>
          <label class="bk-chk"><input type="checkbox" id="bkIncCp" ${state.include_copyright ? "checked" : ""} /> Copyright Page</label>
          <label class="bk-chk"><input type="checkbox" id="bkIncToc" ${state.include_toc ? "checked" : ""} /> Auto Table of Contents</label>
          <div class="field"><label>Publisher</label><input type="text" id="bkPub" value="${this._esc(state.publisher)}" /></div>
          <div class="bk-grid2">
            <div class="field"><label>Year</label><input type="text" id="bkYear" value="${this._esc(state.year)}" /></div>
            <div class="field"><label>Edition</label><input type="text" id="bkEd" value="${this._esc(state.edition)}" /></div>
          </div>
          <div class="field"><label>ISBN (optional)</label><input type="text" id="bkIsbn" value="${this._esc(state.isbn)}" /></div>
          <div class="field"><label>Copyright Notice</label><textarea id="bkCpNote" rows="3">${this._esc(state.copyright_note)}</textarea></div>
        `;
        const bind = (sel, fn) => sideBody.querySelector(sel)?.addEventListener("change", (e) => { fn(e.target); renderPreview(); });
        bind("#bkHdr", (t) => { state.running_headers = t.checked; });
        bind("#bkPNums", (t) => { state.page_numbers = t.checked; });
        bind("#bkFolioPos", (t) => { state.folio_pos = t.value; });
        bind("#bkOpStyle", (t) => { state.opener_style = t.value; });
        bind("#bkIncCov", (t) => { state.include_cover = t.checked; });
        bind("#bkIncCp", (t) => { state.include_copyright = t.checked; });
        bind("#bkIncToc", (t) => { state.include_toc = t.checked; });
        [["bkPub", "publisher"], ["bkYear", "year"], ["bkEd", "edition"], ["bkIsbn", "isbn"], ["bkCpNote", "copyright_note"]].forEach(([id, k]) => {
          sideBody.querySelector(`#${id}`).addEventListener("input", (e) => { state[k] = e.target.value; renderPreview(); });
        });
      }
    };

    // Wire tabs, editor, view switches, formatting helpers, Undo/Redo, Save/Load, Exports
    root.querySelectorAll("[data-bk-tab]").forEach((b) => b.addEventListener("click", () => { activeSideTab = b.dataset.bkTab; renderSidebar(); }));
    root.querySelectorAll("[data-bk-view]").forEach((b) => b.addEventListener("click", () => {
      viewMode = b.dataset.bkView;
      root.querySelectorAll("[data-bk-view]").forEach((x) => x.classList.toggle("active", x === b));
      renderPreview();
    }));

    let pvTimer = null;
    const schedulePv = () => { clearTimeout(pvTimer); pvTimer = setTimeout(renderPreview, 160); };
    chTitle.addEventListener("input", () => { state.chapters[activeChapter].title = chTitle.value; if (activeSideTab === "chapters") renderSidebar(); schedulePv(); });
    chSub.addEventListener("input", () => { state.chapters[activeChapter].subtitle = chSub.value; schedulePv(); });
    chBody.addEventListener("input", () => {
      state.chapters[activeChapter].body = chBody.value;
      root.querySelector("#bkStats").textContent = `${totalWords().toLocaleString()} words · ~${Math.max(1, Math.round(totalWords() / 250))} min read`;
      schedulePv();
    });

    root.querySelectorAll("[data-bk-ins]").forEach((btn) => btn.addEventListener("click", () => {
      const s = chBody.selectionStart, e = chBody.selectionEnd;
      const sel = chBody.value.slice(s, e);
      const map = {
        bold: `**${sel || "bold text"}**`,
        italic: `*${sel || "italic text"}*`,
        h1: `\n# ${sel || "Section Heading"}\n`,
        h2: `\n## ${sel || "Subheading"}\n`,
        quote: `\n> ${sel || "Memorable quote here."}\n`,
        bullet: `\n- ${sel || "List item"}\n`,
        break: `\n\n---\n\n`,
      };
      pushUndo();
      chBody.setRangeText(map[btn.dataset.bkIns] || "", s, e, "end");
      state.chapters[activeChapter].body = chBody.value;
      chBody.focus();
      renderPreview();
    }));

    root.querySelector("#bkUndo").addEventListener("click", () => {
      if (!undoStack.length) return;
      redoStack.push(clone());
      state = undoStack.pop();
      syncEditorFromState(); renderSidebar(); renderPreview();
    });
    root.querySelector("#bkRedo").addEventListener("click", () => {
      if (!redoStack.length) return;
      undoStack.push(clone());
      state = redoStack.pop();
      syncEditorFromState(); renderSidebar(); renderPreview();
    });

    root.querySelector("#bkPrev").addEventListener("click", () => {
      if (viewMode === "spread") curSpread = Math.max(0, curSpread - 1);
      else curSingle = Math.max(0, curSingle - 1);
      renderPreview();
    });
    root.querySelector("#bkNext").addEventListener("click", () => {
      if (viewMode === "spread") curSpread++;
      else curSingle++;
      renderPreview();
    });
    root.querySelector("#bkZoomOut").addEventListener("click", () => { zoom = Math.max(60, zoom - 15); root.querySelector("#bkZoomLbl").textContent = `${zoom}%`; renderPreview(); });
    root.querySelector("#bkZoomIn").addEventListener("click", () => { zoom = Math.min(180, zoom + 15); root.querySelector("#bkZoomLbl").textContent = `${zoom}%`; renderPreview(); });
    root.querySelector("#bkGuides").addEventListener("change", (e) => { state.show_guides = e.target.checked; renderPreview(); });
    root.querySelector("#bkBaseline").addEventListener("change", (e) => { state.show_baseline = e.target.checked; renderPreview(); });

    root.querySelector("#bkSaveJson").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(state.title || "book").replace(/[^a-z0-9_-]+/gi, "_")}.book.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      app.toast("Saved editable book project.", "success");
    });
    root.querySelector("#bkLoadJson").addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (!Array.isArray(parsed.chapters) || !parsed.chapters.length) throw new Error("Invalid .book.json file.");
        pushUndo();
        state = { ...this._defaultState(), ...parsed };
        activeChapter = 0;
        syncEditorFromState(); renderSidebar(); renderPreview();
        app.toast("Book project loaded.", "success");
      } catch (err) {
        app.toast(err.message, "error");
      }
      e.target.value = "";
    });

    const runExport = async (endpoint, label) => {
      statusBox.innerHTML = `<div class="muted" style="padding:10px;">Generating ${label}…</div>`;
      try {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || `Failed to generate ${label}.`);
        const a = document.createElement("a");
        a.href = data.download_url;
        a.download = data.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        const sm = data.summary || data;
        const details = sm.pages
          ? `${sm.pages} pages · ${this._esc(sm.trim_label || "")} · font: ${this._esc(sm.font_name || "")}${sm.bleed_marks ? " · bleed & crop marks" : ""}${sm.booklet_impose ? " · booklet imposed" : ""}`
          : `${sm.chapters || 0} chapter(s) · EPUB 3`;
        statusBox.innerHTML = `<div class="result-card success"><strong>${this._esc(label)} ready!</strong> — ${details} · <a href="${this._esc(data.download_url)}" download="${this._esc(data.filename)}">Download again</a></div>`;
        app.toast(`${label} exported cleanly!`, "success");
      } catch (err) {
        statusBox.innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`;
        app.toast(err.message, "error");
      }
    };
    root.querySelector("#bkExportPdf").addEventListener("click", () => runExport("/api/book/export-pdf", "Print-Ready Book PDF"));
    root.querySelector("#bkExportEpub").addEventListener("click", () => runExport("/api/book/export-epub", "EPUB 3 eBook"));

    syncEditorFromState();
    renderSidebar();
    renderPreview();
  },
};
