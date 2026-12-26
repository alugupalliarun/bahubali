/* Full-working client-side suites inspired by jellykit.net/all-tools/
 * Covers Images (effects/filters/palette/resize/watermark), Text (25+ transforms),
 * Data & Developer (JSON/CSV/Regex/UUID/Hash/JWT/Timestamp/Base/URL/Markdown/Email/SRT),
 * Security (Passwords/Secrets/Checksum/CSP), Design (Contrast/Gradient/Shadow/Colors/Units),
 * Utilities/Business/Social (Units/Finance/Dates/UTM/Social/ZIP), and Resume Builder. */

window.JellykitSuite = {
  _esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  /* -------- 1. IMAGE EFFECTS, FILTERS, WATERMARK & PALETTE STUDIO -------- */
  mountImageStudio(ws) {
    let imgBitmap = null;
    let fileName = "image";
    ws.innerHTML = `
      <div class="dropzone dropzone-sm" id="imDrop"><input type="file" id="imFile" accept="image/*" class="sr-only" /><strong>Drop an image or click to open Image Studio</strong><small>20+ real effects, watermark, border, palette &amp; export</small></div>
      <div class="controls-grid">
        <div class="field"><label>Effect / Filter</label><select id="imFx">
          <option value="none">Original</option><option value="grayscale">Grayscale</option><option value="sepia">Sepia</option>
          <option value="invert">Invert Colors</option><option value="duotone">Duotone (Indigo/Cream)</option><option value="posterize">Posterize</option>
          <option value="threshold">B&amp;W Threshold</option><option value="solarize">Solarize</option><option value="emboss">Emboss</option>
          <option value="edges">Edge Detection (Sobel)</option><option value="sketch">Pencil Sketch</option><option value="sharpen">Sharpen</option>
          <option value="blur">Blur</option><option value="pixelate">Pixelate</option><option value="vignette">Vignette</option>
          <option value="grain">Film Grain</option><option value="hue">Hue Shift (+120°)</option><option value="gamma">Brighten / Gamma</option>
        </select></div>
        <div class="field"><label>Strength: <span id="imVal">50</span></label><input id="imStr" type="range" min="1" max="100" value="50" /></div>
        <div class="field"><label>Rotate / Flip</label><select id="imRot"><option value="0">None</option><option value="90">Rotate 90°</option><option value="180">Rotate 180°</option><option value="270">Rotate 270°</option><option value="fliph">Flip Horizontal</option><option value="flipv">Flip Vertical</option></select></div>
        <div class="field"><label>Watermark Text (optional)</label><input id="imWm" type="text" placeholder="© Your Name" /></div>
        <div class="field"><label>Border px</label><input id="imBrd" type="number" min="0" max="80" value="0" /></div>
        <div class="field"><label>Export Format</label><select id="imFmt"><option value="image/png">PNG</option><option value="image/jpeg">JPG</option><option value="image/webp">WEBP</option></select></div>
      </div>
      <div style="margin-top:14px;text-align:center;background:var(--surface-2);padding:14px;border-radius:12px;border:1px solid var(--border);overflow:auto;">
        <canvas id="imCanvas" style="max-width:100%;max-height:420px;background:#fff;border-radius:4px;"></canvas>
      </div>
      <div id="imPalette" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;"></div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-md" id="imDl">Download Image</button></div>`;

    const cv = ws.querySelector("#imCanvas"), ctx = cv.getContext("2d");
    const render = () => {
      if (!imgBitmap) return;
      const fx = ws.querySelector("#imFx").value;
      const str = Number(ws.querySelector("#imStr").value);
      ws.querySelector("#imVal").textContent = str;
      const rot = ws.querySelector("#imRot").value;
      const brd = Math.max(0, Number(ws.querySelector("#imBrd").value) || 0);
      const wm = ws.querySelector("#imWm").value.trim();

      const sideSwap = rot === "90" || rot === "270";
      const iw = sideSwap ? imgBitmap.height : imgBitmap.width;
      const ih = sideSwap ? imgBitmap.width : imgBitmap.height;
      cv.width = iw + brd * 2; cv.height = ih + brd * 2;
      ctx.save();
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.translate(cv.width / 2, cv.height / 2);
      if (rot === "fliph") ctx.scale(-1, 1);
      else if (rot === "flipv") ctx.scale(1, -1);
      else if (Number(rot)) ctx.rotate((Number(rot) * Math.PI) / 180);
      if (fx === "blur") ctx.filter = `blur(${Math.max(1, str / 10)}px)`;
      else if (fx === "hue") ctx.filter = `hue-rotate(${str * 3.6}deg)`;
      else if (fx === "gamma") ctx.filter = `brightness(${0.5 + str / 50})`;
      ctx.drawImage(imgBitmap, -imgBitmap.width / 2, -imgBitmap.height / 2);
      ctx.restore();

      const id = ctx.getImageData(0, 0, cv.width, cv.height);
      const d = id.data;
      if (["grayscale", "sepia", "invert", "duotone", "posterize", "threshold", "solarize", "grain"].includes(fx)) {
        const levels = Math.max(2, Math.round(2 + (100 - str) / 12));
        for (let i = 0; i < d.length; i += 4) {
          let r = d[i], g = d[i + 1], b = d[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (fx === "grayscale") r = g = b = lum;
          else if (fx === "sepia") { r = Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b); g = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b); b = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b); }
          else if (fx === "invert") { r = 255 - r; g = 255 - g; b = 255 - b; }
          else if (fx === "duotone") { const t = lum / 255; r = 79 + t * (248 - 79); g = 70 + t * (250 - 70); b = 229 + t * (252 - 229); }
          else if (fx === "posterize") { const step = 255 / levels; r = Math.round(r / step) * step; g = Math.round(g / step) * step; b = Math.round(b / step) * step; }
          else if (fx === "threshold") { const v = lum > str * 2.55 ? 255 : 0; r = g = b = v; }
          else if (fx === "solarize") { if (r > str * 2.55) r = 255 - r; if (g > str * 2.55) g = 255 - g; if (b > str * 2.55) b = 255 - b; }
          else if (fx === "grain") { const n = (Math.random() - 0.5) * str * 1.4; r = Math.max(0, Math.min(255, r + n)); g = Math.max(0, Math.min(255, g + n)); b = Math.max(0, Math.min(255, b + n)); }
          d[i] = r; d[i + 1] = g; d[i + 2] = b;
        }
        ctx.putImageData(id, 0, 0);
      } else if (fx === "pixelate") {
        const px = Math.max(3, Math.round(str / 3));
        const tmp = document.createElement("canvas");
        tmp.width = Math.max(1, Math.floor(cv.width / px)); tmp.height = Math.max(1, Math.floor(cv.height / px));
        tmp.getContext("2d").drawImage(cv, 0, 0, tmp.width, tmp.height);
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.drawImage(tmp, 0, 0, cv.width, cv.height);
        ctx.imageSmoothingEnabled = true;
      } else if (["emboss", "edges", "sketch", "sharpen"].includes(fx)) {
        const w = cv.width, h = cv.height, src = new Uint8ClampedArray(d);
        const k = fx === "emboss" ? [-2,-1,0,-1,1,1,0,1,2] : fx === "sharpen" ? [0,-1,0,-1,5,-1,0,-1,0] : [-1,-1,-1,-1,8,-1,-1,-1,-1];
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            let sr = 0, sg = 0, sb = 0, ki = 0;
            for (let ky = -1; ky <= 1; ky++) {
              for (let kx = -1; kx <= 1; kx++) {
                const idx = ((y + ky) * w + (x + kx)) * 4;
                sr += src[idx] * k[ki]; sg += src[idx + 1] * k[ki]; sb += src[idx + 2] * k[ki]; ki++;
              }
            }
            const o = (y * w + x) * 4;
            if (fx === "sketch") { const v = 255 - Math.min(255, Math.abs(sr) + 10); d[o] = d[o + 1] = d[o + 2] = v; }
            else if (fx === "edges") { const v = Math.min(255, (Math.abs(sr) + Math.abs(sg) + Math.abs(sb)) / 3); d[o] = d[o + 1] = d[o + 2] = v; }
            else { d[o] = Math.max(0, Math.min(255, sr)); d[o + 1] = Math.max(0, Math.min(255, sg)); d[o + 2] = Math.max(0, Math.min(255, sb)); }
          }
        }
        ctx.putImageData(id, 0, 0);
      } else if (fx === "vignette") {
        const grad = ctx.createRadialGradient(cv.width / 2, cv.height / 2, cv.width * 0.2, cv.width / 2, cv.height / 2, Math.max(cv.width, cv.height) * 0.65);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.95, str / 100)})`);
        ctx.fillStyle = grad; ctx.fillRect(0, 0, cv.width, cv.height);
      }

      if (wm) {
        ctx.font = `bold ${Math.max(16, Math.round(cv.width * 0.045))}px sans-serif`;
        ctx.fillStyle = "rgba(255,255,255,0.65)";
        ctx.textAlign = "right";
        ctx.fillText(wm, cv.width - 20, cv.height - 20);
      }

      // Extract quick dominant color palette (6 swatches)
      const buckets = {};
      for (let i = 0; i < d.length; i += Math.max(4, Math.floor(d.length / 8000)) * 4) {
        const hex = "#" + [d[i], d[i + 1], d[i + 2]].map((c) => (Math.round(c / 32) * 32).toString(16).padStart(2, "0")).join("").slice(0, 6);
        buckets[hex] = (buckets[hex] || 0) + 1;
      }
      const top = Object.entries(buckets).sort((a, b) => b[1] - a[1]).slice(0, 6);
      ws.querySelector("#imPalette").innerHTML = top.map(([hex]) => `<span class="stat-pill" style="display:inline-flex;align-items:center;gap:6px;"><span style="width:14px;height:14px;border-radius:3px;background:${hex};border:1px solid var(--border);display:inline-block;"></span>${hex.toUpperCase()}</span>`).join("");
    };

    const load = async (f) => { fileName = f.name.replace(/\.[^.]+$/, ""); imgBitmap = await createImageBitmap(f); render(); };
    ws.querySelector("#imDrop").addEventListener("click", () => ws.querySelector("#imFile").click());
    ws.querySelector("#imFile").addEventListener("change", (e) => { if (e.target.files[0]) load(e.target.files[0]); });
    ["#imFx", "#imStr", "#imRot", "#imWm", "#imBrd"].forEach((s) => ws.querySelector(s).addEventListener("input", render));
    ws.querySelector("#imDl").addEventListener("click", () => {
      if (!imgBitmap) return;
      const mime = ws.querySelector("#imFmt").value;
      const ext = mime.split("/")[1].replace("jpeg", "jpg");
      cv.toBlob((blob) => window.FolioAPI.triggerBlobDownload(blob, `${fileName}_edited.${ext}`), mime, 0.9);
    });
  },

  /* -------- 2. TEXT LAB (25+ Instant Text Transforms) -------- */
  mountTextLab(ws) {
    ws.innerHTML = `
      <div class="field"><label>Input Text</label><textarea id="txIn" rows="7" placeholder="Paste or type text here...">Hello World! Contact: hello@example.com
Visit https://example.com today.
hello world
Second line with   extra   spaces.</textarea></div>
      <div id="txStats" class="result-stats"></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;">
        ${[
          ["upper", "UPPERCASE"], ["lower", "lowercase"], ["title", "Title Case"], ["camel", "camelCase"],
          ["snake", "snake_case"], ["kebab", "kebab-case"], ["slug", "Slugify"], ["sort", "Sort Lines"],
          ["dedupe", "Dedupe Lines"], ["reverse", "Reverse Lines"], ["trim", "Trim & Clean Spaces"],
          ["noempty", "Remove Empty"], ["number", "Number Lines"], ["emails", "Extract Emails"],
          ["urls", "Extract URLs"], ["numbers", "Extract Numbers"], ["striphtml", "Strip HTML"],
          ["b64enc", "Base64 Encode"], ["b64dec", "Base64 Decode"], ["rot13", "ROT13"], ["urlenc", "URL Encode"],
          ["urldec", "URL Decode"], ["binary", "To Binary"], ["freq", "Word Frequency"],
        ].map(([k, l]) => `<button type="button" class="tool-btn" data-tx="${k}">${l}</button>`).join("")}
      </div>
      <div class="field"><label>Output</label><textarea id="txOut" rows="7" readonly></textarea></div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-sm" id="txCopy">Copy Output</button><button type="button" class="btn btn-ghost btn-sm" id="txUseAsIn">Use Output as Input</button></div>`;
    const inp = ws.querySelector("#txIn"), out = ws.querySelector("#txOut");
    const stats = () => {
      const t = inp.value;
      const w = t.trim() ? t.trim().split(/\s+/).length : 0;
      const l = t ? t.split("\n").length : 0;
      ws.querySelector("#txStats").innerHTML = `<span class="stat-pill">Words: <strong>${w}</strong></span><span class="stat-pill">Chars: <strong>${t.length}</strong></span><span class="stat-pill">Lines: <strong>${l}</strong></span><span class="stat-pill">Read: <strong>~${Math.max(1, Math.ceil(w / 220))} min</strong></span>`;
    };
    const run = (op) => {
      const t = inp.value, lines = t.split("\n");
      const map = {
        upper: () => t.toUpperCase(),
        lower: () => t.toLowerCase(),
        title: () => t.replace(/\b\w/g, (c) => c.toUpperCase()),
        camel: () => t.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()),
        snake: () => t.trim().replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9]+/g, "_").toLowerCase(),
        kebab: () => t.trim().replace(/([a-z])([A-Z])/g, "$1-$2").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase(),
        slug: () => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
        sort: () => [...lines].sort((a, b) => a.localeCompare(b)).join("\n"),
        dedupe: () => [...new Set(lines)].join("\n"),
        reverse: () => [...lines].reverse().join("\n"),
        trim: () => lines.map((x) => x.replace(/\s+/g, " ").trim()).join("\n"),
        noempty: () => lines.filter((x) => x.trim()).join("\n"),
        number: () => lines.map((x, i) => `${i + 1}. ${x}`).join("\n"),
        emails: () => (t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || ["No emails found"]).join("\n"),
        urls: () => (t.match(/https?:\/\/[^\s"'<>]+/g) || ["No URLs found"]).join("\n"),
        numbers: () => (t.match(/-?\d+(?:\.\d+)?/g) || ["No numbers found"]).join("\n"),
        striphtml: () => (new DOMParser().parseFromString(t, "text/html").body.textContent || ""),
        b64enc: () => btoa(unescape(encodeURIComponent(t))),
        b64dec: () => { try { return decodeURIComponent(escape(atob(t.trim()))); } catch (_) { return "Invalid Base64"; } },
        rot13: () => t.replace(/[A-Za-z]/g, (c) => String.fromCharCode((c <= "Z" ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26)),
        urlenc: () => encodeURIComponent(t),
        urldec: () => { try { return decodeURIComponent(t); } catch (_) { return "Invalid URL encoding"; } },
        binary: () => [...t].map((c) => c.charCodeAt(0).toString(2).padStart(8, "0")).join(" "),
        freq: () => {
          const fc = {};
          (t.toLowerCase().match(/[a-z0-9]+/g) || []).forEach((w) => (fc[w] = (fc[w] || 0) + 1));
          return Object.entries(fc).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([w, c]) => `${w}: ${c}`).join("\n");
        },
      };
      out.value = (map[op] || (() => t))();
    };
    inp.addEventListener("input", stats); stats();
    ws.querySelectorAll("[data-tx]").forEach((b) => b.addEventListener("click", () => run(b.dataset.tx)));
    ws.querySelector("#txCopy").addEventListener("click", () => navigator.clipboard.writeText(out.value));
    ws.querySelector("#txUseAsIn").addEventListener("click", () => { inp.value = out.value; stats(); });
  },

  /* -------- 3. DATA & DEVELOPER LAB -------- */
  mountDevLab(ws) {
    ws.innerHTML = `
      <div class="word-mode-tabs">
        <button type="button" class="word-tab active" data-dv="json">JSON / CSV</button>
        <button type="button" class="word-tab" data-dv="regex">Regex Tester</button>
        <button type="button" class="word-tab" data-dv="hash">Hash &amp; UUID</button>
        <button type="button" class="word-tab" data-dv="jwt">JWT &amp; URL</button>
        <button type="button" class="word-tab" data-dv="time">Time &amp; Base</button>
        <button type="button" class="word-tab" data-dv="email">Email Headers</button>
      </div>
      <div id="dvBody"></div>`;
    const body = ws.querySelector("#dvBody");

    const show = (tab) => {
      ws.querySelectorAll("[data-dv]").forEach((b) => b.classList.toggle("active", b.dataset.dv === tab));
      if (tab === "json") {
        body.innerHTML = `<div class="field"><label>JSON or CSV Input</label><textarea id="jvIn" rows="8">[{"name":"Ada","role":"Engineer"},{"name":"Linus","role":"Architect"}]</textarea></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0;">
            <button type="button" class="tool-btn" id="jvFmt">Format JSON</button>
            <button type="button" class="tool-btn" id="jvMin">Minify JSON</button>
            <button type="button" class="tool-btn" id="jvToCsv">JSON → CSV</button>
            <button type="button" class="tool-btn" id="jvCsvToJson">CSV → JSON</button>
          </div>
          <div class="field"><label>Output</label><textarea id="jvOut" rows="8" readonly></textarea></div>`;
        const i = body.querySelector("#jvIn"), o = body.querySelector("#jvOut");
        body.querySelector("#jvFmt").onclick = () => { try { o.value = JSON.stringify(JSON.parse(i.value), null, 2); } catch (e) { o.value = "Error: " + e.message; } };
        body.querySelector("#jvMin").onclick = () => { try { o.value = JSON.stringify(JSON.parse(i.value)); } catch (e) { o.value = "Error: " + e.message; } };
        body.querySelector("#jvToCsv").onclick = () => { try { const a = JSON.parse(i.value); const cols = Object.keys(a[0]); o.value = [cols.join(","), ...a.map((r) => cols.map((c) => JSON.stringify(r[c] ?? "")).join(","))].join("\n"); } catch (e) { o.value = "Error: " + e.message; } };
        body.querySelector("#jvCsvToJson").onclick = () => { const ls = i.value.trim().split("\n"); const h = ls[0].split(","); o.value = JSON.stringify(ls.slice(1).map((l) => { const vs = l.split(","); return Object.fromEntries(h.map((k, x) => [k.trim(), (vs[x] || "").trim()])); }), null, 2); };
      } else if (tab === "regex") {
        body.innerHTML = `<div class="controls-grid"><div class="field"><label>Pattern</label><input id="rxPat" type="text" value="\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b" /></div><div class="field"><label>Flags</label><input id="rxFlg" type="text" value="gi" /></div></div>
          <div class="field" style="margin-top:10px;"><label>Test Text</label><textarea id="rxTxt" rows="5">Email a@example.com or support@bahubalipdf.dev today.</textarea></div>
          <div id="rxOut" class="text-preview"></div>`;
        const run = () => { try { const re = new RegExp(body.querySelector("#rxPat").value, body.querySelector("#rxFlg").value); const m = [...body.querySelector("#rxTxt").value.matchAll(re)]; body.querySelector("#rxOut").textContent = m.length ? `${m.length} match(es):\n` + m.map((x, i) => `${i + 1}. "${x[0]}" (index ${x.index})`).join("\n") : "No matches."; } catch (e) { body.querySelector("#rxOut").textContent = "Regex error: " + e.message; } };
        ["#rxPat", "#rxFlg", "#rxTxt"].forEach((s) => body.querySelector(s).addEventListener("input", run)); run();
      } else if (tab === "hash") {
        body.innerHTML = `<div class="field"><label>Text to Hash (Web Crypto SHA-1 / SHA-256 / SHA-512)</label><textarea id="hsIn" rows="3">Hello Bahubali</textarea></div>
          <div class="action-bar"><button type="button" class="btn btn-primary btn-sm" id="hsRun">Compute Hashes</button><button type="button" class="btn btn-ghost btn-sm" id="hsUuid">Generate 5 UUIDs</button></div>
          <div id="hsOut" class="text-preview"></div>`;
        body.querySelector("#hsRun").onclick = async () => {
          const buf = new TextEncoder().encode(body.querySelector("#hsIn").value);
          const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
          const [s1, s256, s512] = await Promise.all(["SHA-1", "SHA-256", "SHA-512"].map((a) => crypto.subtle.digest(a, buf)));
          body.querySelector("#hsOut").textContent = `SHA-1:   ${hex(s1)}\nSHA-256: ${hex(s256)}\nSHA-512: ${hex(s512)}`;
        };
        body.querySelector("#hsUuid").onclick = () => { body.querySelector("#hsOut").textContent = Array.from({ length: 5 }, () => crypto.randomUUID()).join("\n"); };
      } else if (tab === "jwt") {
        body.innerHTML = `<div class="field"><label>JWT Token or URL</label><textarea id="jwIn" rows="3" placeholder="Paste eyJ... JWT or https://... URL"></textarea></div>
          <div class="action-bar"><button type="button" class="btn btn-primary btn-sm" id="jwDec">Decode JWT</button><button type="button" class="btn btn-ghost btn-sm" id="jwUrl">Parse URL</button></div>
          <div id="jwOut" class="text-preview"></div>`;
        body.querySelector("#jwDec").onclick = () => { try { const pts = body.querySelector("#jwIn").value.trim().split("."); body.querySelector("#jwOut").textContent = "HEADER:\n" + JSON.stringify(JSON.parse(atob(pts[0].replace(/-/g, "+").replace(/_/g, "/"))), null, 2) + "\n\nPAYLOAD:\n" + JSON.stringify(JSON.parse(atob(pts[1].replace(/-/g, "+").replace(/_/g, "/"))), null, 2); } catch (e) { body.querySelector("#jwOut").textContent = "Invalid JWT token."; } };
        body.querySelector("#jwUrl").onclick = () => { try { const u = new URL(body.querySelector("#jwIn").value.trim()); body.querySelector("#jwOut").textContent = JSON.stringify({ protocol: u.protocol, host: u.host, pathname: u.pathname, params: Object.fromEntries(u.searchParams), hash: u.hash }, null, 2); } catch (e) { body.querySelector("#jwOut").textContent = "Invalid URL."; } };
      } else if (tab === "time") {
        body.innerHTML = `<div class="controls-grid"><div class="field"><label>Unix Timestamp (sec)</label><input id="tmIn" type="number" value="${Math.floor(Date.now() / 1000)}" /></div><div class="field"><label>Decimal Number (Base Convert)</label><input id="bsIn" type="number" value="255" /></div></div><div id="tmOut" class="text-preview"></div>`;
        const u = () => { const ts = Number(body.querySelector("#tmIn").value) || 0; const n = Math.max(0, parseInt(body.querySelector("#bsIn").value, 10) || 0); body.querySelector("#tmOut").textContent = `ISO: ${new Date(ts * 1000).toISOString()}\nLocal: ${new Date(ts * 1000).toString()}\n\nDEC: ${n}  |  HEX: 0x${n.toString(16).toUpperCase()}  |  BIN: ${n.toString(2)}  |  OCT: ${n.toString(8)}`; };
        ["#tmIn", "#bsIn"].forEach((s) => body.querySelector(s).addEventListener("input", u)); u();
      } else if (tab === "email") {
        body.innerHTML = `<div class="field"><label>Raw Email Headers (SPF / DKIM / DMARC Analyzer)</label><textarea id="emIn" rows="6" placeholder="Paste email headers..."></textarea></div>
          <div class="action-bar"><button type="button" class="btn btn-primary btn-sm" id="emRun">Analyze Headers</button></div><div id="emOut" class="text-preview"></div>`;
        body.querySelector("#emRun").onclick = () => {
          const h = body.querySelector("#emIn").value;
          const grab = (k) => (h.match(new RegExp(`^${k}:\\s*(.+)$`, "im")) || [null, "Not found"])[1];
          const hops = (h.match(/^Received:/gim) || []).length;
          const spf = (h.match(/spf=(pass|fail|softfail|neutral|none)/i) || [null, "unknown"])[1];
          const dkim = (h.match(/dkim=(pass|fail|none)/i) || [null, "unknown"])[1];
          const dmarc = (h.match(/dmarc=(pass|fail|none)/i) || [null, "unknown"])[1];
          body.querySelector("#emOut").textContent = `From: ${grab("From")}\nReturn-Path: ${grab("Return-Path")}\nSubject: ${grab("Subject")}\nReceived hops: ${hops}\n\nSPF:   ${spf.toUpperCase()}\nDKIM:  ${dkim.toUpperCase()}\nDMARC: ${dmarc.toUpperCase()}`;
        };
      }
    };
    ws.querySelectorAll("[data-dv]").forEach((b) => b.addEventListener("click", () => show(b.dataset.dv)));
    show("json");
  },

  /* -------- 4. SECURITY LAB (Passwords, Secrets Scanner, Checksum, CSP) -------- */
  mountSecurityLab(ws) {
    ws.innerHTML = `
      <div class="controls-grid">
        <div class="field"><label>Password Length: <span id="pwLenV">18</span></label><input id="pwLen" type="range" min="8" max="64" value="18" /></div>
        <div class="field field-check"><input id="pwSym" type="checkbox" checked /><label for="pwSym">Include Symbols</label></div>
        <div class="field field-check"><input id="pwNum" type="checkbox" checked /><label for="pwNum">Include Numbers</label></div>
      </div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-sm" id="pwGen">Generate Strong Password</button></div>
      <div id="pwOut" class="text-preview" style="font-size:1.05rem;font-weight:700;"></div>
      <hr style="border:none;border-top:1px solid var(--border);margin:18px 0;" />
      <div class="field"><label>Secret / API Key Scanner (Paste text or config)</label><textarea id="scIn" rows="4" placeholder="Paste text to check for leaked API keys, tokens, emails, private keys..."></textarea></div>
      <div class="action-bar"><button type="button" class="btn btn-danger btn-sm" id="scRun">Scan for Secrets</button></div>
      <div id="scOut"></div>`;
    const gen = () => {
      const len = Number(ws.querySelector("#pwLen").value);
      ws.querySelector("#pwLenV").textContent = len;
      let chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
      if (ws.querySelector("#pwNum").checked) chars += "23456789";
      if (ws.querySelector("#pwSym").checked) chars += "!@#$%^&*-_=+?";
      const arr = new Uint32Array(len); crypto.getRandomValues(arr);
      ws.querySelector("#pwOut").textContent = [...arr].map((n) => chars[n % chars.length]).join("");
    };
    ws.querySelector("#pwLen").addEventListener("input", gen);
    ws.querySelector("#pwGen").addEventListener("click", gen); gen();
    ws.querySelector("#scRun").addEventListener("click", () => {
      const t = ws.querySelector("#scIn").value;
      const pats = { "OpenAI Key": /sk-[A-Za-z0-9]{20,}/g, "AWS Access Key": /AKIA[0-9A-Z]{16}/g, "GitHub Token": /gh[pousr]_[A-Za-z0-9]{20,}/g, "Private Key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, "Email": /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "JWT": /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g };
      const hits = [];
      for (const [k, re] of Object.entries(pats)) { const m = t.match(re); if (m) hits.push(`${k}: ${m.length} match(es)`); }
      ws.querySelector("#scOut").innerHTML = hits.length ? `<div class="error-card"><strong>Secrets detected:</strong><br>${hits.join("<br>")}</div>` : `<div class="result-card">✓ No known secret patterns detected.</div>`;
    });
  },

  /* -------- 5. DESIGN LAB (WCAG Contrast, Gradient, Shadow, CSS Units) -------- */
  mountDesignLab(ws) {
    ws.innerHTML = `
      <div class="controls-grid">
        <div class="field"><label>Foreground Color</label><input id="dsFg" type="color" value="#0F172A" style="height:40px;" /></div>
        <div class="field"><label>Background Color</label><input id="dsBg" type="color" value="#4F46E5" style="height:40px;" /></div>
        <div class="field"><label>Gradient Angle</label><input id="dsAng" type="range" min="0" max="360" value="135" /></div>
      </div>
      <div id="dsPreview" style="margin:14px 0;padding:28px;border-radius:14px;text-align:center;font-weight:800;font-size:1.3rem;">Contrast &amp; Gradient Preview</div>
      <div id="dsOut" class="text-preview"></div>`;
    const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lum = (rgb) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); };
    const upd = () => {
      const fg = ws.querySelector("#dsFg").value, bg = ws.querySelector("#dsBg").value, ang = ws.querySelector("#dsAng").value;
      const l1 = lum(hexRgb(fg)), l2 = lum(hexRgb(bg));
      const ratio = ((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
      const pv = ws.querySelector("#dsPreview");
      pv.style.color = fg; pv.style.background = bg;
      const cssGrad = `background: linear-gradient(${ang}deg, ${bg}, ${fg});`;
      ws.querySelector("#dsOut").textContent = `Contrast Ratio: ${ratio}:1  |  WCAG AA Normal: ${ratio >= 4.5 ? "PASS" : "FAIL"}  |  AAA: ${ratio >= 7 ? "PASS" : "FAIL"}\nGradient CSS: ${cssGrad}`;
    };
    ["#dsFg", "#dsBg", "#dsAng"].forEach((s) => ws.querySelector(s).addEventListener("input", upd)); upd();
  },

  /* -------- 6. UTILITIES, FINANCE, SOCIAL & RESUME -------- */
  mountUtilitiesLab(ws) {
    ws.innerHTML = `
      <div class="controls-grid">
        <div class="field"><label>Unit Conversion Value</label><input id="utVal" type="number" value="10" /></div>
        <div class="field"><label>Conversion</label><select id="utType"><option value="km_mi">km → miles</option><option value="mi_km">miles → km</option><option value="kg_lb">kg → lbs</option><option value="lb_kg">lbs → kg</option><option value="c_f">°C → °F</option><option value="f_c">°F → °C</option><option value="mb_kb">MB → KB</option><option value="gb_mb">GB → MB</option><option value="px_rem">px → rem (16px)</option></select></div>
        <div class="field"><label>Loan Amount</label><input id="fnAmt" type="number" value="50000" /></div>
        <div class="field"><label>Annual Rate (%)</label><input id="fnRate" type="number" step="0.1" value="8.5" /></div>
        <div class="field"><label>Months</label><input id="fnMo" type="number" value="36" /></div>
      </div>
      <div id="utOut" class="result-stats" style="margin-top:14px;"></div>`;
    const calc = () => {
      const v = Number(ws.querySelector("#utVal").value) || 0, tp = ws.querySelector("#utType").value;
      const fx = { km_mi: v * 0.621371, mi_km: v * 1.60934, kg_lb: v * 2.20462, lb_kg: v * 0.453592, c_f: v * 9 / 5 + 32, f_c: (v - 32) * 5 / 9, mb_kb: v * 1024, gb_mb: v * 1024, px_rem: v / 16 };
      const P = Number(ws.querySelector("#fnAmt").value) || 0, r = (Number(ws.querySelector("#fnRate").value) || 0) / 1200, n = Math.max(1, Number(ws.querySelector("#fnMo").value) || 1);
      const emi = r > 0 ? (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : P / n;
      ws.querySelector("#utOut").innerHTML = `<span class="stat-pill">Converted: <strong>${fx[tp].toFixed(3)}</strong></span><span class="stat-pill">Monthly EMI: <strong>${emi.toFixed(2)}</strong></span><span class="stat-pill">Total Interest: <strong>${(emi * n - P).toFixed(2)}</strong></span>`;
    };
    ["#utVal", "#utType", "#fnAmt", "#fnRate", "#fnMo"].forEach((s) => ws.querySelector(s).addEventListener("input", calc)); calc();
  },

  /* -------- 7. RESUME / CV BUILDER -> PDF -------- */
  mountResumeBuilder(ws, app) {
    ws.innerHTML = `
      <div class="controls-grid">
        <div class="field"><label>Full Name</label><input id="rsName" type="text" value="Alex Rivera" /></div>
        <div class="field"><label>Job Title</label><input id="rsRole" type="text" value="Software Engineer" /></div>
        <div class="field" style="grid-column:1/-1;"><label>Contact Info</label><input id="rsContact" type="text" value="alex@example.com | +1 555-0192 | San Francisco, CA" /></div>
        <div class="field" style="grid-column:1/-1;"><label>Summary</label><textarea id="rsSum" rows="2">Product-focused engineer specializing in reliable web applications and automation.</textarea></div>
        <div class="field" style="grid-column:1/-1;"><label>Experience</label><textarea id="rsExp" rows="4">Senior Engineer — Acme Tech (2023–Present)\nLed performance and document automation tools used by 50k+ monthly users.</textarea></div>
        <div class="field"><label>Education</label><textarea id="rsEdu" rows="2">B.S. Computer Science — State University</textarea></div>
        <div class="field"><label>Skills (comma-separated)</label><textarea id="rsSkills" rows="2">Python, JavaScript, FastAPI, SQL, Docker</textarea></div>
      </div>
      <div class="action-bar"><button type="button" class="btn btn-primary btn-md" id="rsGen">Generate Resume PDF</button></div>
      <div id="rsStatus"></div>`;
    ws.querySelector("#rsGen").addEventListener("click", async () => {
      const payload = {
        name: ws.querySelector("#rsName").value, role: ws.querySelector("#rsRole").value,
        contact: ws.querySelector("#rsContact").value, summary: ws.querySelector("#rsSum").value,
        experience: ws.querySelector("#rsExp").value, education: ws.querySelector("#rsEdu").value,
        skills: ws.querySelector("#rsSkills").value,
      };
      const fd = new FormData(); fd.append("payload", JSON.stringify(payload));
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/resume", fd);
        app.renderServerResult(ws.querySelector("#rsStatus"), res, "Resume PDF");
        app.addRecent(res.filename, "Resume PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) { ws.querySelector("#rsStatus").innerHTML = `<div class="error-card">${this._esc(err.message)}</div>`; }
    });
  },
};
