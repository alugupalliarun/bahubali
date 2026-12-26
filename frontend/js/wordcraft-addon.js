/* Bahubali WordCraft-Inspired Addon for Word Mode
 * Clean-room vanilla JS implementation inspired by the open-source WordCraft (MIT/Apache-2.0)
 * ribbon workflow: Tabbed Ribbon (Home / Insert / Layout / Review / References / View),
 * Navigation Outline Pane, Ruler, Formatting Marks (¶), Track Changes, Comments Drawer,
 * Table of Contents, Footnotes, Citations, Page Layout/Margins/Columns/Watermark/Drop Cap,
 * and native exports (.MD / .HTML / .TXT alongside .DOCX and genuine PDF).
 * Strictly CSP-safe (zero inline event handlers). */

(function () {
  "use strict";

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k === "disabled") node.disabled = !!v;
        else if (k === "title" || k === "type" || k === "id" || k === "placeholder" || k === "value" || k === "min" || k === "max" || k === "role" || k.startsWith("data-") || k.startsWith("aria-")) {
          node.setAttribute(k, String(v));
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

  function downloadBlob(content, mime, filename) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function htmlToMarkdown(rootEl) {
    const lines = [];
    const walk = (node) => {
      if (node.nodeType === 3) return node.nodeValue || "";
      if (node.nodeType !== 1) return "";
      const tag = node.tagName.toLowerCase();
      if (tag === "br") return "\n";
      const inner = [...node.childNodes].map(walk).join("");
      if (tag === "strong" || tag === "b") return `**${inner}**`;
      if (tag === "em" || tag === "i") return `*${inner}*`;
      if (tag === "code") return `\`${inner}\``;
      if (tag === "a") return `[${inner}](${node.getAttribute("href") || "#"})`;
      if (tag === "h1") { lines.push(`# ${inner.trim()}`); return ""; }
      if (tag === "h2") { lines.push(`## ${inner.trim()}`); return ""; }
      if (tag === "h3") { lines.push(`### ${inner.trim()}`); return ""; }
      if (tag === "blockquote") { lines.push(`> ${inner.trim().replace(/\n/g, "\n> ")}`); return ""; }
      if (tag === "hr") { lines.push("\n---\n"); return ""; }
      if (tag === "li") return `- ${inner.trim()}\n`;
      if (tag === "ul" || tag === "ol") { lines.push(inner.trimEnd()); return ""; }
      if (tag === "p" || tag === "div") {
        const t = inner.trim();
        if (t) lines.push(t);
        return "";
      }
      if (tag === "table") {
        const rows = [...node.querySelectorAll("tr")];
        rows.forEach((tr, ri) => {
          const cells = [...tr.querySelectorAll("th,td")].map((c) => c.innerText.trim().replace(/\|/g, "\\|"));
          lines.push(`| ${cells.join(" | ")} |`);
          if (ri === 0) lines.push(`| ${cells.map(() => "---").join(" | ")} |`);
        });
        return "";
      }
      return inner;
    };
    [...rootEl.childNodes].forEach(walk);
    return lines.filter((l) => l !== "").join("\n\n") + "\n";
  }

  function enhance(wdPanel, wdEditor, wdSheet, opts) {
    if (!wdPanel || !wdEditor || !wdSheet || wdPanel.dataset.wcReady === "1") return;
    wdPanel.dataset.wcReady = "1";

    const homeRibbon = wdPanel.querySelector(".word-ribbon");
    const wordDesk = wdPanel.querySelector(".word-desk");
    if (!homeRibbon || !wordDesk) return;

    const getDocBaseName = () => {
      const n = (opts && opts.getFileName && opts.getFileName()) || "document";
      return String(n).replace(/\.pdf$/i, "") || "document";
    };
    const notify = () => wdEditor.dispatchEvent(new Event("input"));
    const exec = (cmd, val) => {
      wdEditor.focus();
      document.execCommand(cmd, false, val ?? null);
      notify();
    };
    const toast = (msg, kind) => {
      if (typeof window.showToast === "function") window.showToast(msg, kind || "info");
    };

    // State
    let trackChanges = false;
    let showMarks = false;
    let showOutline = false;
    let showRuler = false;
    let showComments = false;
    let webWide = false;
    let zoomPct = 100;
    let comments = [];
    let footnoteCount = 0;

    // 1) Ribbon Tab Bar
    const tabBar = el("div", { className: "wc-tabs", role: "tablist", "aria-label": "WordCraft Ribbon Tabs" });
    const tabDefs = [
      { id: "home", label: "Home" },
      { id: "insert", label: "Insert" },
      { id: "layout", label: "Layout" },
      { id: "review", label: "Review" },
      { id: "references", label: "References" },
      { id: "view", label: "View" },
    ];
    const tabBtns = {};
    const panels = { home: homeRibbon };

    // Extra compact Home controls appended cleanly to existing ribbon
    const extraHome = el("div", { className: "ribbon-group wc-extra-home" });
    const mkBtn = (text, title, onClick, cls) => {
      const b = el("button", { type: "button", className: cls || "ribbon-btn", title, text });
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", onClick);
      return b;
    };
    extraHome.appendChild(mkBtn("x₂", "Subscript", () => exec("subscript")));
    extraHome.appendChild(mkBtn("x²", "Superscript", () => exec("superscript")));
    extraHome.appendChild(mkBtn("Aa", "Cycle case (UPPER / lower / Title)", () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return toast("Select text first to change case.", "info");
      const raw = sel.toString();
      const next = raw === raw.toUpperCase()
        ? raw.toLowerCase()
        : raw === raw.toLowerCase()
          ? raw.replace(/\b\w/g, (c) => c.toUpperCase())
          : raw.toUpperCase();
      exec("insertText", next);
    }));
    extraHome.appendChild(mkBtn("⇥", "Increase indent", () => exec("indent")));
    extraHome.appendChild(mkBtn("⇤", "Decrease indent", () => exec("outdent")));
    extraHome.appendChild(mkBtn("Tₓ", "Clear formatting", () => exec("removeFormat")));
    homeRibbon.appendChild(extraHome);

    // 2) INSERT Panel
    const insertPanel = el("div", { className: "word-ribbon wc-subribbon hidden" });
    insertPanel.appendChild(mkBtn("Custom Table", "Insert table with custom rows & cols", () => {
      const rows = Math.max(1, Math.min(20, parseInt(window.prompt("Number of rows:", "3") || "0", 10) || 0));
      const cols = Math.max(1, Math.min(12, parseInt(window.prompt("Number of columns:", "3") || "0", 10) || 0));
      if (!rows || !cols) return;
      const head = `<tr>${Array.from({ length: cols }, (_, c) => `<th>Header ${c + 1}</th>`).join("")}</tr>`;
      const body = Array.from({ length: Math.max(0, rows - 1) }, () => `<tr>${Array.from({ length: cols }, () => `<td>&nbsp;</td>`).join("")}</tr>`).join("");
      exec("insertHTML", `<table style="border-collapse:collapse;width:100%;margin:8pt 0;">${head}${body}</table><p><br></p>`);
    }));
    insertPanel.appendChild(mkBtn("Link", "Insert hyperlink", () => {
      const url = window.prompt("Enter URL (https://...):", "https://");
      if (!url) return;
      const low = url.trim().toLowerCase();
      if (low.startsWith("javascript:") || low.startsWith("vbscript:") || low.startsWith("data:")) {
        return toast("Blocked unsafe link protocol.", "error");
      }
      exec("createLink", url.trim());
    }));
    insertPanel.appendChild(mkBtn("Callout Box", "Insert styled quote / callout box", () => {
      exec("insertHTML", `<blockquote style="border-left:3px solid #C69B45;padding:8px 14px;margin:10px 0;background:rgba(198,155,69,0.08);font-style:italic;">Important note or quote here…</blockquote><p><br></p>`);
    }));
    insertPanel.appendChild(mkBtn("Code Block", "Insert monospace code block", () => {
      exec("insertHTML", `<pre style="font-family:'Courier New',monospace;background:#F1F5F9;color:#0F172A;padding:10px 12px;border-radius:6px;font-size:9.5pt;white-space:pre-wrap;">// code here</pre><p><br></p>`);
    }));
    insertPanel.appendChild(mkBtn("Divider", "Insert horizontal rule", () => exec("insertHorizontalRule")));
    insertPanel.appendChild(mkBtn("Date/Time", "Insert current date & time", () => {
      exec("insertText", new Date().toLocaleString());
    }));
    const symGrp = el("div", { className: "ribbon-group" });
    ["©", "®", "™", "§", "¶", "—", "₹", "€", "£", "±", "×", "÷", "≠", "≤", "≥", "→", "★", "✓"].forEach((sym) => {
      symGrp.appendChild(mkBtn(sym, `Insert ${sym}`, () => exec("insertText", sym)));
    });
    insertPanel.appendChild(symGrp);
    panels.insert = insertPanel;

    // 3) LAYOUT Panel
    const layoutPanel = el("div", { className: "word-ribbon wc-subribbon hidden" });
    const mSel = el("select", { className: "ribbon-select", title: "Page margins" }, [
      el("option", { value: "54", text: "Margins: Normal (0.75\")" }),
      el("option", { value: "28", text: "Margins: Narrow (0.4\")" }),
      el("option", { value: "84", text: "Margins: Wide (1.15\")" }),
    ]);
    mSel.addEventListener("change", () => {
      wdEditor.style.padding = `${mSel.value}px`;
      notify();
    });
    const bgSel = el("select", { className: "ribbon-select", title: "Page paper color" }, [
      el("option", { value: "#FFFFFF", text: "Page: White" }),
      el("option", { value: "#E8DFC9", text: "Page: Ancient Parchment" }),
      el("option", { value: "#FAF6EE", text: "Page: Soft Ivory" }),
      el("option", { value: "#F1F5F9", text: "Page: Cool Slate" }),
    ]);
    bgSel.addEventListener("change", () => { wdSheet.style.backgroundColor = bgSel.value; });
    const colSel = el("select", { className: "ribbon-select", title: "Text columns" }, [
      el("option", { value: "1", text: "1 Column" }),
      el("option", { value: "2", text: "2 Columns" }),
    ]);
    colSel.addEventListener("change", () => {
      wdEditor.style.columnCount = colSel.value;
      wdEditor.style.columnGap = colSel.value === "2" ? "28px" : "";
    });
    const borderBtn = mkBtn("Page Border", "Toggle decorative page border", () => {
      const on = wdSheet.classList.toggle("wc-page-border");
      borderBtn.classList.toggle("is-active", on);
    });
    const dropCapBtn = mkBtn("Drop Cap", "Toggle drop cap on current paragraph", () => {
      const sel = window.getSelection();
      let node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      while (node && node !== wdEditor && node.tagName !== "P") node = node.parentElement;
      if (node && node !== wdEditor) {
        node.classList.toggle("wc-dropcap");
        notify();
      } else {
        toast("Click inside a paragraph first to toggle Drop Cap.", "info");
      }
    });
    const wmBtn = mkBtn("Watermark", "Toggle pale DRAFT / custom watermark", () => {
      let wm = wdSheet.querySelector(".wc-wm");
      if (wm) {
        wm.remove();
        wmBtn.classList.remove("is-active");
        return;
      }
      const txt = window.prompt("Watermark text:", "DRAFT");
      if (!txt) return;
      wm = el("div", { className: "wc-wm", text: txt.trim(), "aria-hidden": "true" });
      wdSheet.appendChild(wm);
      wmBtn.classList.add("is-active");
    });
    layoutPanel.appendChild(mSel);
    layoutPanel.appendChild(bgSel);
    layoutPanel.appendChild(colSel);
    layoutPanel.appendChild(borderBtn);
    layoutPanel.appendChild(dropCapBtn);
    layoutPanel.appendChild(wmBtn);
    panels.layout = layoutPanel;

    // 4) REVIEW Panel (Track Changes, Comments, Find & Replace, Stats)
    const reviewPanel = el("div", { className: "word-ribbon wc-subribbon hidden" });
    const trackBtn = mkBtn("Track Changes: OFF", "Highlight newly inserted text as tracked markup", () => {
      trackChanges = !trackChanges;
      trackBtn.textContent = trackChanges ? "Track Changes: ON" : "Track Changes: OFF";
      trackBtn.classList.toggle("is-active", trackChanges);
      toast(trackChanges ? "Track Changes enabled — edits highlight in crimson." : "Track Changes turned off.", "info");
    });
    const acceptBtn = mkBtn("Accept All", "Accept all tracked insertions/deletions", () => {
      wdEditor.querySelectorAll("ins.wc-ins").forEach((n) => n.replaceWith(...n.childNodes));
      wdEditor.querySelectorAll("del.wc-del").forEach((n) => n.remove());
      notify();
      toast("All tracked changes accepted.", "success");
    });
    const rejectBtn = mkBtn("Reject All", "Reject all tracked insertions/deletions", () => {
      wdEditor.querySelectorAll("ins.wc-ins").forEach((n) => n.remove());
      wdEditor.querySelectorAll("del.wc-del").forEach((n) => n.replaceWith(...n.childNodes));
      notify();
      toast("All tracked changes rejected.", "info");
    });
    const strikeDelBtn = mkBtn("Mark Deleted", "Strikethrough selected text as tracked deletion", () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return toast("Select text to mark as deleted.", "info");
      const txt = sel.toString();
      exec("insertHTML", `<del class="wc-del">${txt.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]))}</del>`);
    });
    const commentBtn = mkBtn("+ Comment", "Attach a margin comment to the selected text", () => {
      const sel = window.getSelection();
      const quote = sel && !sel.isCollapsed ? sel.toString().slice(0, 60) : "(Document note)";
      const note = window.prompt(`Comment for "${quote}":`, "");
      if (!note || !note.trim()) return;
      comments.push({ id: `c_${Date.now()}`, quote, note: note.trim(), time: new Date().toLocaleTimeString() });
      showComments = true;
      commentsPane.classList.remove("hidden");
      renderComments();
      toast("Comment added to margin pane.", "success");
    });
    const toggleCommentsBtn = mkBtn("Comments (0)", "Show/hide comments drawer", () => {
      showComments = !showComments;
      commentsPane.classList.toggle("hidden", !showComments);
      toggleCommentsBtn.classList.toggle("is-active", showComments);
    });
    const spellBtn = mkBtn("Spellcheck: ON", "Toggle browser spellcheck", () => {
      const next = wdEditor.getAttribute("spellcheck") !== "true";
      wdEditor.setAttribute("spellcheck", String(next));
      spellBtn.textContent = next ? "Spellcheck: ON" : "Spellcheck: OFF";
      spellBtn.classList.toggle("is-active", next);
    });
    const statsLbl = el("span", { className: "wc-stats-pill", text: "0 words · 0 min read" });
    reviewPanel.appendChild(trackBtn);
    reviewPanel.appendChild(strikeDelBtn);
    reviewPanel.appendChild(acceptBtn);
    reviewPanel.appendChild(rejectBtn);
    reviewPanel.appendChild(commentBtn);
    reviewPanel.appendChild(toggleCommentsBtn);
    reviewPanel.appendChild(spellBtn);
    reviewPanel.appendChild(statsLbl);
    panels.review = reviewPanel;

    // 5) REFERENCES Panel (Auto TOC, Footnote, Citations)
    const refPanel = el("div", { className: "word-ribbon wc-subribbon hidden" });
    refPanel.appendChild(mkBtn("Insert Table of Contents", "Generate clickable TOC from H1/H2/H3 headings", () => {
      const heads = [...wdEditor.querySelectorAll("h1,h2,h3")];
      if (!heads.length) return toast("Add Heading 1/2/3 lines first to build a TOC.", "info");
      const items = heads.map((h, i) => {
        const hid = h.id || `wc_sec_${i + 1}`;
        h.id = hid;
        const pad = h.tagName === "H3" ? "24px" : h.tagName === "H2" ? "12px" : "0px";
        return `<li style="margin-left:${pad};list-style:none;"><a href="#${hid}" style="color:#4F46E5;text-decoration:none;">${(h.textContent || "").trim()}</a></li>`;
      }).join("");
      const tocHtml = `<div class="wc-toc" style="border:1px solid #CBD5E1;border-radius:8px;padding:12px 16px;margin:0 0 14pt 0;background:#F8FAFC;"><strong>Table of Contents</strong><ul style="margin:6pt 0 0 0;padding:0;">${items}</ul></div>`;
      wdEditor.insertAdjacentHTML("afterbegin", tocHtml);
      notify();
      toast(`TOC inserted with ${heads.length} heading(s).`, "success");
    }));
    refPanel.appendChild(mkBtn("Insert Footnote", "Insert numbered footnote at bottom", () => {
      const note = window.prompt("Footnote text:", "");
      if (!note || !note.trim()) return;
      footnoteCount += 1;
      const n = footnoteCount;
      exec("insertHTML", `<sup style="color:#781F27;font-weight:700;">[${n}]</sup>`);
      let fbox = wdEditor.querySelector(".wc-footnotes");
      if (!fbox) {
        fbox = el("div", { className: "wc-footnotes" });
        fbox.appendChild(el("hr"));
        wdEditor.appendChild(fbox);
      }
      fbox.appendChild(el("p", { className: "wc-fn-line", text: `[${n}] ${note.trim()}` }));
      notify();
    }));
    refPanel.appendChild(mkBtn("Insert Citation", "Insert APA / MLA / IEEE citation", () => {
      const style = (window.prompt("Style (APA, MLA, or IEEE):", "APA") || "APA").toUpperCase();
      const author = (window.prompt("Author (e.g. Nair, P.):", "") || "Author").trim();
      const year = (window.prompt("Year:", "2026") || "2026").trim();
      const title = (window.prompt("Title:", "") || "Untitled").trim();
      const cite = style === "MLA"
        ? `${author}. "${title}." ${year}.`
        : style === "IEEE"
          ? `${author}, "${title}," ${year}.`
          : `${author} (${year}). ${title}.`;
      exec("insertText", cite);
    }));
    panels.references = refPanel;

    // 6) VIEW Panel (Outline Pane, Ruler, ¶ Marks, Web Wide, Focus, Zoom, Multi-Format Export)
    const viewPanel = el("div", { className: "word-ribbon wc-subribbon hidden" });
    const outlineBtn = mkBtn("Navigation Pane", "Show/hide live Heading outline sidebar", () => {
      showOutline = !showOutline;
      outlinePane.classList.toggle("hidden", !showOutline);
      outlineBtn.classList.toggle("is-active", showOutline);
      if (showOutline) renderOutline();
    });
    const rulerBtn = mkBtn("Ruler", "Show/hide top inch ruler", () => {
      showRuler = !showRuler;
      rulerBar.classList.toggle("hidden", !showRuler);
      rulerBtn.classList.toggle("is-active", showRuler);
    });
    const marksBtn = mkBtn("¶ Marks", "Toggle paragraph formatting marks", () => {
      showMarks = !showMarks;
      wdEditor.classList.toggle("wc-show-marks", showMarks);
      marksBtn.classList.toggle("is-active", showMarks);
    });
    const webBtn = mkBtn("Web Wide", "Toggle Print Page vs wide Web Layout", () => {
      webWide = !webWide;
      wdSheet.classList.toggle("wc-web-wide", webWide);
      webBtn.classList.toggle("is-active", webWide);
    });
    const focusBtn = mkBtn("Focus Mode", "Expand editor distraction-free", () => {
      const on = wdPanel.classList.toggle("wc-focus");
      focusBtn.classList.toggle("is-active", on);
    });
    const zoomLbl = el("span", { className: "wc-stats-pill", text: "100%" });
    const applyZoom = () => {
      zoomPct = Math.max(70, Math.min(150, zoomPct));
      zoomLbl.textContent = `${zoomPct}%`;
      wdSheet.style.transformOrigin = "top center";
      wdSheet.style.transform = zoomPct === 100 ? "" : `scale(${zoomPct / 100})`;
    };
    viewPanel.appendChild(outlineBtn);
    viewPanel.appendChild(rulerBtn);
    viewPanel.appendChild(marksBtn);
    viewPanel.appendChild(webBtn);
    viewPanel.appendChild(focusBtn);
    viewPanel.appendChild(mkBtn("−", "Zoom out", () => { zoomPct -= 10; applyZoom(); }));
    viewPanel.appendChild(zoomLbl);
    viewPanel.appendChild(mkBtn("+", "Zoom in", () => { zoomPct += 10; applyZoom(); }));
    viewPanel.appendChild(mkBtn("Export .MD", "Download as Markdown", () => {
      downloadBlob(htmlToMarkdown(wdEditor), "text/markdown;charset=utf-8", `${getDocBaseName()}.md`);
    }));
    viewPanel.appendChild(mkBtn("Export .HTML", "Download as clean HTML", () => {
      const doc = `<!doctype html><html><head><meta charset="utf-8"><title>${getDocBaseName()}</title></head><body style="max-width:780px;margin:32px auto;font-family:system-ui,sans-serif;line-height:1.5;">${wdEditor.innerHTML}</body></html>`;
      downloadBlob(doc, "text/html;charset=utf-8", `${getDocBaseName()}.html`);
    }));
    viewPanel.appendChild(mkBtn("Export .TXT", "Download as plain text", () => {
      downloadBlob(wdEditor.innerText || "", "text/plain;charset=utf-8", `${getDocBaseName()}.txt`);
    }));
    panels.view = viewPanel;

    // Tab switching
    const switchTab = (id) => {
      tabDefs.forEach((td) => {
        tabBtns[td.id].classList.toggle("active", td.id === id);
        tabBtns[td.id].setAttribute("aria-selected", String(td.id === id));
        panels[td.id].classList.toggle("hidden", td.id !== id);
      });
    };
    tabDefs.forEach((td) => {
      const b = el("button", { type: "button", className: td.id === "home" ? "wc-tab active" : "wc-tab", role: "tab", "aria-selected": String(td.id === "home"), text: td.label });
      b.addEventListener("click", () => switchTab(td.id));
      tabBtns[td.id] = b;
      tabBar.appendChild(b);
    });

    // Assemble Ribbon Tabs + Sub-Ribbons above .word-desk
    wdPanel.insertBefore(tabBar, homeRibbon);
    [insertPanel, layoutPanel, reviewPanel, refPanel, viewPanel].forEach((p) => wdPanel.insertBefore(p, wordDesk));

    // Top Ruler inside page sheet
    const rulerBar = el("div", { className: "wc-ruler hidden", "aria-hidden": "true" });
    for (let i = 0; i <= 8; i++) {
      rulerBar.appendChild(el("span", { className: "wc-ruler-tick", text: String(i) }));
    }
    wdSheet.insertBefore(rulerBar, wdSheet.firstChild);

    // Sidebars wrapper (Outline Left | Desk | Comments Right)
    const shell = el("div", { className: "wc-shell" });
    const outlinePane = el("aside", { className: "wc-side wc-outline hidden" }, [
      el("div", { className: "wc-side-title", text: "Outline (Headings)" }),
      el("div", { className: "wc-outline-list" }),
    ]);
    const commentsPane = el("aside", { className: "wc-side wc-comments hidden" }, [
      el("div", { className: "wc-side-title", text: "Comments" }),
      el("div", { className: "wc-comments-list" }),
    ]);
    wordDesk.parentNode.insertBefore(shell, wordDesk);
    shell.appendChild(outlinePane);
    shell.appendChild(wordDesk);
    shell.appendChild(commentsPane);

    const renderOutline = () => {
      const list = outlinePane.querySelector(".wc-outline-list");
      list.textContent = "";
      const heads = [...wdEditor.querySelectorAll("h1,h2,h3")];
      if (!heads.length) {
        list.appendChild(el("div", { className: "muted", text: "No headings yet. Use Heading 1/2/3 to build navigation." }));
        return;
      }
      heads.forEach((h) => {
        const lvl = h.tagName.toLowerCase();
        const item = el("button", { type: "button", className: `wc-out-item wc-out-${lvl}`, text: (h.textContent || "").trim() || "(Empty heading)" });
        item.addEventListener("click", () => h.scrollIntoView({ behavior: "smooth", block: "center" }));
        list.appendChild(item);
      });
    };

    const renderComments = () => {
      toggleCommentsBtn.textContent = `Comments (${comments.length})`;
      const list = commentsPane.querySelector(".wc-comments-list");
      list.textContent = "";
      if (!comments.length) {
        list.appendChild(el("div", { className: "muted", text: "No comments yet." }));
        return;
      }
      comments.forEach((c) => {
        const card = el("div", { className: "wc-comment-card" }, [
          el("div", { className: "wc-comment-quote", text: `"${c.quote}"` }),
          el("div", { className: "wc-comment-body", text: c.note }),
          el("div", { className: "wc-comment-meta" }, [
            el("span", { text: c.time }),
            (() => {
              const del = el("button", { type: "button", className: "wc-mini-del", text: "Delete" });
              del.addEventListener("click", () => {
                comments = comments.filter((x) => x.id !== c.id);
                renderComments();
              });
              return del;
            })(),
          ]),
        ]);
        list.appendChild(card);
      });
    };

    // Track Changes live insertion wrapper
    wdEditor.addEventListener("beforeinput", (e) => {
      if (!trackChanges || e.inputType !== "insertText" || !e.data) return;
      e.preventDefault();
      const safe = e.data.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
      document.execCommand("insertHTML", false, `<ins class="wc-ins">${safe}</ins>`);
      notify();
    });

    const syncStats = () => {
      const txt = (wdEditor.innerText || "").trim();
      const words = txt ? txt.split(/\s+/).length : 0;
      const mins = Math.max(1, Math.ceil(words / 220));
      statsLbl.textContent = `${words} word${words === 1 ? "" : "s"} · ${txt.length} chars · ~${words ? mins : 0} min read`;
      if (showOutline) renderOutline();
    };
    wdEditor.addEventListener("input", syncStats);
    syncStats();
    renderComments();
  }

  window.WordCraftUI = { enhance };
})();
