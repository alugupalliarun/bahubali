/* Bahubali Resume Studio.
 * 3 Modes: Write | Design | ATS Check
 * 6 ATS-friendly templates: Onyx, Azurill, Bronzor, Chikorita, Kakuna, Royal
 * Full structured schema: Basics (+ Photo + Profiles), Summary, Experience, Education,
 * Projects, Skills, Languages, Certifications, Awards, Volunteer, References, Custom Sections.
 * Drag-and-drop section ordering, visibility toggles, Undo/Redo, localStorage draft autosave,
 * JSON Import/Export, Markdown Export, and real selectable multi-page PDF export.
 * Zero inline scripts or on*= attributes (strict CSP compliant). */

window.ResumeStudio = {
  STORAGE_KEY: "bahubali_resume_draft_v1",

  _esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  _sectionLabels: {
    summary: "Summary",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    skills: "Skills",
    certifications: "Certifications",
    awards: "Awards & Honors",
    languages: "Languages",
    volunteer: "Volunteer",
    references: "References",
    custom: "Custom Sections",
  },

  _defaultState() {
    return {
      basics: {
        name: "Alex Rivera",
        headline: "Senior Full-Stack Engineer",
        email: "alex.rivera@example.com",
        phone: "+1 (555) 019-2834",
        location: "Bengaluru, India",
        website: "https://alexrivera.dev",
        photo: null,
        profiles: [
          { network: "GitHub", username: "github.com/alexrivera", url: "https://github.com/alexrivera" },
          { network: "LinkedIn", username: "linkedin.com/in/alexrivera", url: "https://linkedin.com/in/alexrivera" },
        ],
      },
      summary:
        "Product-focused software engineer with 6+ years building fast web platforms, document automation engines, and privacy-first developer tools. Shipped products serving 120K+ monthly active users with 99.95% uptime.",
      experience: [
        {
          position: "Senior Software Engineer",
          company: "Acme Cloud Systems",
          location: "Bengaluru, India",
          date: "2023 – Present",
          summary:
            "- Architected a browser-first PDF & document pipeline reducing server costs by 42%.\n- Cut median page-render latency from 1.8s to 340ms across 50K+ daily documents.\n- Mentored 4 junior engineers through design reviews and automated test suites.",
        },
        {
          position: "Software Engineer",
          company: "Nimbus Labs",
          location: "Hyderabad, India",
          date: "2020 – 2023",
          summary:
            "- Built FastAPI & React analytics dashboards handling 2M+ daily events.\n- Automated CI/CD builds and security checks, shrinking release cycles by 60%.",
        },
      ],
      projects: [
        {
          name: "DocFlow Studio",
          role: "Creator & Maintainer",
          date: "2025",
          url: "github.com/alexrivera/docflow",
          summary: "- Open-source PDF editor, OCR search, and book publishing suite built with Python and JavaScript.",
        },
      ],
      education: [
        {
          institution: "National Institute of Technology",
          studyType: "B.Tech",
          area: "Computer Science & Engineering",
          date: "2016 – 2020",
          score: "8.9 / 10 CGPA",
          summary: "",
        },
      ],
      skills: [
        { name: "Languages", level: "Expert", keywords: "Python, TypeScript, JavaScript, SQL, HTML/CSS" },
        { name: "Backend & Data", level: "Advanced", keywords: "FastAPI, Node.js, PostgreSQL, SQLite, PyMuPDF" },
        { name: "Cloud & Tooling", level: "Advanced", keywords: "Docker, Git, Linux, Playwright, REST APIs" },
      ],
      languages: [
        { name: "English", fluency: "Fluent" },
        { name: "Hindi", fluency: "Native" },
      ],
      certifications: [
        { name: "AWS Certified Solutions Architect", issuer: "Amazon Web Services", date: "2024", url: "" },
      ],
      awards: [
        { title: "Engineering Excellence Award", awarder: "Acme Cloud Systems", date: "2024", summary: "Recognized for leading zero-downtime migration." },
      ],
      volunteer: [],
      references: [],
      custom_sections: [],
      section_order: [
        "summary", "experience", "projects", "education", "skills",
        "certifications", "awards", "languages", "volunteer", "references", "custom",
      ],
      section_visibility: {
        summary: true, experience: true, projects: true, education: true, skills: true,
        certifications: true, awards: true, languages: true, volunteer: true, references: true, custom: true,
      },
      design: {
        template: "onyx",
        page_size: "a4",
        font_key: "inter",
        font_size: 9.6,
        line_height: 1.38,
        margin_pt: 34,
        accent_color: "#1D4ED8",
      },
    };
  },

  _loadDraft() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.basics) return { ...this._defaultState(), ...parsed };
      }
    } catch (_) {}
    return this._defaultState();
  },

  _toMarkdown(st) {
    const b = st.basics;
    const out = [`# ${b.name}`];
    if (b.headline) out.push(`**${b.headline}**`);
    const contact = [b.email, b.phone, b.location, b.website, ...(b.profiles || []).map((p) => `${p.network}: ${p.username || p.url}`)].filter(Boolean);
    if (contact.length) out.push(contact.join(" · "));
    out.push("");
    for (const sid of st.section_order) {
      if (!st.section_visibility[sid]) continue;
      if (sid === "summary" && st.summary) out.push("## Summary", st.summary, "");
      if (sid === "experience" && st.experience.length) {
        out.push("## Experience");
        for (const e of st.experience) {
          out.push(`### ${e.position} — ${e.company} (${e.date})`);
          if (e.location) out.push(`*${e.location}*`);
          if (e.summary) out.push(e.summary);
          out.push("");
        }
      }
      if (sid === "projects" && st.projects.length) {
        out.push("## Projects");
        for (const p of st.projects) {
          out.push(`### ${p.name}${p.role ? ` — ${p.role}` : ""} (${p.date})`);
          if (p.summary) out.push(p.summary);
          out.push("");
        }
      }
      if (sid === "education" && st.education.length) {
        out.push("## Education");
        for (const e of st.education) {
          out.push(`- **${e.institution}** — ${e.studyType} ${e.area} (${e.date})${e.score ? ` · ${e.score}` : ""}`);
        }
        out.push("");
      }
      if (sid === "skills" && st.skills.length) {
        out.push("## Skills");
        for (const s of st.skills) out.push(`- **${s.name}**: ${s.keywords || s.level}`);
        out.push("");
      }
      if (sid === "languages" && st.languages.length) {
        out.push("## Languages", st.languages.map((l) => `${l.name} (${l.fluency})`).join(" · "), "");
      }
      if (sid === "certifications" && st.certifications.length) {
        out.push("## Certifications");
        for (const c of st.certifications) out.push(`- **${c.name}** — ${c.issuer} (${c.date})`);
        out.push("");
      }
      if (sid === "awards" && st.awards.length) {
        out.push("## Awards");
        for (const a of st.awards) out.push(`- **${a.title}** — ${a.awarder} (${a.date})`);
        out.push("");
      }
    }
    return out.join("\n");
  },

  _resumePlainText(st) {
    return [
      st.basics.name, st.basics.headline, st.summary,
      ...st.experience.flatMap((e) => [e.position, e.company, e.summary]),
      ...st.projects.flatMap((p) => [p.name, p.role, p.summary]),
      ...st.education.flatMap((e) => [e.institution, e.studyType, e.area, e.summary]),
      ...st.skills.flatMap((s) => [s.name, s.keywords]),
      ...st.certifications.map((c) => `${c.name} ${c.issuer}`),
      ...st.languages.map((l) => l.name),
      ...st.awards.map((a) => `${a.title} ${a.summary}`),
    ].join(" ").toLowerCase();
  },

  async mountResumeStudio(ws, app) {
    let state = this._loadDraft();
    let mode = "write"; // write | design | ats
    let zoom = 92;
    let undoStack = [];
    let redoStack = [];
    let availableFonts = [];
    let atsJd = "";

    const clone = () => JSON.parse(JSON.stringify(state));
    const saveDraft = () => {
      try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
    };
    const pushUndo = () => {
      undoStack.push(clone());
      if (undoStack.length > 35) undoStack.shift();
      redoStack = [];
    };

    try {
      const r = await fetch("/api/fonts");
      const d = await r.json();
      availableFonts = d.fonts || [];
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

    const fontCssFor = (key) => {
      const f = availableFonts.find((x) => x.key === key);
      return f ? f.css : "Inter, Arial, sans-serif";
    };

    ws.innerHTML = `
      <div class="rs-studio">
        <div class="rs-topbar">
          <div class="rs-top-left">
            <span class="rs-badge">Bahubali Resume Studio</span>
            <div class="bk-seg" role="tablist" aria-label="Resume mode">
              <button type="button" class="bk-seg-btn active" data-rs-mode="write">Write</button>
              <button type="button" class="bk-seg-btn" data-rs-mode="design">Design</button>
              <button type="button" class="bk-seg-btn" data-rs-mode="ats">ATS Check</button>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="rsUndo">↶ Undo</button>
            <button type="button" class="btn btn-ghost btn-sm" id="rsRedo">↷ Redo</button>
          </div>
          <div class="rs-top-right">
            <button type="button" class="btn btn-ghost btn-sm" id="rsExpJson">JSON</button>
            <label class="btn btn-ghost btn-sm" style="cursor:pointer;">Import JSON<input type="file" id="rsImpJson" accept=".json" class="sr-only" /></label>
            <button type="button" class="btn btn-ghost btn-sm" id="rsExpMd">.MD</button>
            <button type="button" class="btn btn-primary btn-sm" id="rsExpPdf">Export Resume PDF</button>
          </div>
        </div>

        <div class="rs-ai-bar" role="region" aria-label="Gemini AI ATS optimizer">
          <div class="rs-ai-row">
            <span class="rs-ai-lbl">✨ Gemini AI</span>
            <input type="text" id="rsAiJob" placeholder="What job are you looking for? (e.g. Data Analyst, Python Backend, UI/UX Designer…)" aria-label="Target job title or goal" />
            <button type="button" class="btn btn-ghost btn-sm" id="rsAiBtn">Generate ATS Skills</button>
            <button type="button" class="btn btn-primary btn-sm" id="rsAiFullBtn">✨ Generate ATS-Friendly Resume</button>
          </div>
          <div class="rs-ai-opts">
            <label><input type="checkbox" id="rsAiHead" checked /> Update headline</label>
            <label><input type="checkbox" id="rsAiSum" /> Update summary</label>
            <span id="rsLiveScoreBadge" class="rs-score-chip">ATS Score: —</span>
            <span class="muted" id="rsAiStatus" style="margin-left:auto;font-size:.74rem;">Uses your server-side Gemini API key from .env</span>
          </div>
          <div id="rsAiScoreCard" class="rs-ats-panel hidden"></div>
          <div id="rsAiKeywords" class="rs-ai-kws hidden"></div>
        </div>

        <div class="rs-workspace">
          <div class="rs-editor-pane" id="rsEditorPane"></div>
          <div class="rs-preview-pane">
            <div class="rs-pv-bar">
              <span id="rsTplLbl" style="font-size:.78rem;font-weight:700;">Onyx · A4</span>
              <span class="muted" style="font-size:.72rem;margin-left:8px;">Click any text on the page or edit on the left</span>
              <span style="margin-left:auto;display:flex;align-items:center;gap:5px;">
                <button type="button" class="bk-mini-btn" id="rsZoomFit" title="Fit entire page width">Fit</button>
                <button type="button" class="bk-mini-btn" id="rsZoomOut">−</button>
                <span id="rsZoomLbl" style="font-size:.76rem;font-weight:700;min-width:36px;text-align:center;">${zoom}%</span>
                <button type="button" class="bk-mini-btn" id="rsZoomIn">+</button>
              </span>
            </div>
            <div class="rs-pv-canvas">
              <div id="rsSheet" class="rs-sheet"></div>
            </div>
            <div id="rsStatus"></div>
          </div>
        </div>
      </div>
    `;

    const edPane = ws.querySelector("#rsEditorPane");
    const sheet = ws.querySelector("#rsSheet");
    const statusBox = ws.querySelector("#rsStatus");

    const esc = (x) => this._esc(x);
    const bulletsPv = (txt) => {
      const lines = String(txt || "").split(/\n/).map((s) => s.trim()).filter(Boolean);
      if (!lines.length) return "";
      if (lines.length > 1 || lines.some((l) => /^[-*•]\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${esc(l.replace(/^[-*•]\s+/, ""))}</li>`).join("")}</ul>`;
      }
      return `<p>${esc(lines[0])}</p>`;
    };

    const renderSecPv = (sid, accent) => {
      if (!state.section_visibility[sid]) return "";
      if (sid === "summary" && state.summary) {
        return `<div class="rsp-sec"><div class="rsp-h">Summary</div><p contenteditable="true" class="rsp-ed" data-pv-field="summary" spellcheck="true">${esc(state.summary).replace(/\n/g, "<br>")}</p></div>`;
      }
      if (sid === "experience" && state.experience.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Experience</div>${state.experience.map((e, i) => `
          <div class="rsp-it">
            <div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-arr="experience:${i}:position">${esc(e.position || "Role / Title")}</strong><span contenteditable="true" class="rsp-ed" data-pv-arr="experience:${i}:date">${esc(e.date || "Dates")}</span></div>
            <div class="rsp-it-sub"><span contenteditable="true" class="rsp-ed" data-pv-arr="experience:${i}:company">${esc(e.company || "Company")}</span>${e.location ? ` · <span contenteditable="true" class="rsp-ed" data-pv-arr="experience:${i}:location">${esc(e.location)}</span>` : ""}</div>
            <div contenteditable="true" class="rsp-ed rsp-bullets" data-pv-bullets="experience:${i}:summary">${bulletsPv(e.summary) || "<p>Add impact bullets…</p>"}</div>
          </div>`).join("")}</div>`;
      }
      if (sid === "projects" && state.projects.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Projects</div>${state.projects.map((p, i) => `
          <div class="rsp-it">
            <div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-arr="projects:${i}:name">${esc(p.name || "Project")}</strong><span contenteditable="true" class="rsp-ed" data-pv-arr="projects:${i}:date">${esc(p.date || "Year")}</span></div>
            <div class="rsp-it-sub"><span contenteditable="true" class="rsp-ed" data-pv-arr="projects:${i}:role">${esc(p.role || "")}</span>${p.url ? ` · <span contenteditable="true" class="rsp-ed" data-pv-arr="projects:${i}:url">${esc(p.url)}</span>` : ""}</div>
            <div contenteditable="true" class="rsp-ed rsp-bullets" data-pv-bullets="projects:${i}:summary">${bulletsPv(p.summary) || "<p>Describe project…</p>"}</div>
          </div>`).join("")}</div>`;
      }
      if (sid === "education" && state.education.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Education</div>${state.education.map((e, i) => `
          <div class="rsp-it">
            <div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-arr="education:${i}:institution">${esc(e.institution || "Institution")}</strong><span contenteditable="true" class="rsp-ed" data-pv-arr="education:${i}:date">${esc(e.date || "Dates")}</span></div>
            <div class="rsp-it-sub"><span contenteditable="true" class="rsp-ed" data-pv-arr="education:${i}:studyType">${esc(e.studyType || "")}</span>${e.area ? ` in <span contenteditable="true" class="rsp-ed" data-pv-arr="education:${i}:area">${esc(e.area)}</span>` : ""}${e.score ? ` · Score: <span contenteditable="true" class="rsp-ed" data-pv-arr="education:${i}:score">${esc(e.score)}</span>` : ""}</div>
            ${e.summary ? `<p contenteditable="true" class="rsp-ed" data-pv-arr="education:${i}:summary">${esc(e.summary)}</p>` : ""}
          </div>`).join("")}</div>`;
      }
      if (sid === "skills" && state.skills.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Skills</div>${state.skills.map((s, i) =>
          s.keywords
            ? `<div class="rsp-sk-row"><strong contenteditable="true" class="rsp-ed" data-pv-arr="skills:${i}:name">${esc(s.name)}</strong>${s.level ? ` (<span contenteditable="true" class="rsp-ed" data-pv-arr="skills:${i}:level">${esc(s.level)}</span>)` : ""}: <span contenteditable="true" class="rsp-ed" data-pv-arr="skills:${i}:keywords">${esc(s.keywords)}</span></div>`
            : `<span class="rsp-pill" style="border-color:${esc(accent)};"><span contenteditable="true" class="rsp-ed" data-pv-arr="skills:${i}:name">${esc(s.name)}</span>${s.level ? ` · <span contenteditable="true" class="rsp-ed" data-pv-arr="skills:${i}:level">${esc(s.level)}</span>` : ""}</span>`
        ).join("")}</div>`;
      }
      if (sid === "languages" && state.languages.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Languages</div><p>${state.languages.map((l, i) => l.name ? `<strong contenteditable="true" class="rsp-ed" data-pv-arr="languages:${i}:name">${esc(l.name)}</strong>${l.fluency ? ` (<span contenteditable="true" class="rsp-ed" data-pv-arr="languages:${i}:fluency">${esc(l.fluency)}</span>)` : ""}` : "").filter(Boolean).join(" · ")}</p></div>`;
      }
      if (sid === "certifications" && state.certifications.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Certifications</div>${state.certifications.map((c, i) => `
          <div class="rsp-it"><div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-arr="certifications:${i}:name">${esc(c.name || "Certificate")}</strong><span contenteditable="true" class="rsp-ed" data-pv-arr="certifications:${i}:date">${esc(c.date || "")}</span></div><div class="rsp-it-sub" contenteditable="true" data-pv-arr="certifications:${i}:issuer">${esc(c.issuer || "")}</div></div>`).join("")}</div>`;
      }
      if (sid === "awards" && state.awards.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Awards &amp; Honors</div>${state.awards.map((a, i) => `
          <div class="rsp-it"><div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-arr="awards:${i}:title">${esc(a.title || "Award")}</strong><span contenteditable="true" class="rsp-ed" data-pv-arr="awards:${i}:date">${esc(a.date || "")}</span></div><div class="rsp-it-sub" contenteditable="true" data-pv-arr="awards:${i}:awarder">${esc(a.awarder || "")}</div>${a.summary ? `<p contenteditable="true" class="rsp-ed" data-pv-arr="awards:${i}:summary">${esc(a.summary)}</p>` : ""}</div>`).join("")}</div>`;
      }
      if (sid === "volunteer" && state.volunteer.length) {
        return `<div class="rsp-sec"><div class="rsp-h">Volunteer</div>${state.volunteer.map((v, i) => `
          <div class="rsp-it"><div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-arr="volunteer:${i}:position">${esc(v.position || "Role")}</strong><span contenteditable="true" class="rsp-ed" data-pv-arr="volunteer:${i}:date">${esc(v.date || "")}</span></div><div class="rsp-it-sub" contenteditable="true" data-pv-arr="volunteer:${i}:organization">${esc(v.organization || "")}</div><div contenteditable="true" class="rsp-ed rsp-bullets" data-pv-bullets="volunteer:${i}:summary">${bulletsPv(v.summary)}</div></div>`).join("")}</div>`;
      }
      if (sid === "references" && state.references.length) {
        return `<div class="rsp-sec"><div class="rsp-h">References</div>${state.references.map((r, i) => `
          <div class="rsp-it"><strong contenteditable="true" class="rsp-ed" data-pv-arr="references:${i}:name">${esc(r.name || "Reference")}</strong><p contenteditable="true" class="rsp-ed" data-pv-arr="references:${i}:reference">${esc(r.reference || "")}</p></div>`).join("")}</div>`;
      }
      if (sid === "custom" && state.custom_sections.length) {
        return state.custom_sections.map((cs, ci) => `
          <div class="rsp-sec"><div class="rsp-h" contenteditable="true" data-pv-cust-title="${ci}">${esc(cs.title || "Additional")}</div>${(cs.items || []).map((it, ii) => `
            <div class="rsp-it"><div class="rsp-it-top"><strong contenteditable="true" class="rsp-ed" data-pv-cust="${ci}:${ii}:title">${esc(it.title || "Item")}</strong><span contenteditable="true" class="rsp-ed" data-pv-cust="${ci}:${ii}:date">${esc(it.date || "")}</span></div><div class="rsp-it-sub" contenteditable="true" data-pv-cust="${ci}:${ii}:subtitle">${esc(it.subtitle || "")}</div><div contenteditable="true" class="rsp-ed rsp-bullets" data-pv-cust-b="${ci}:${ii}:summary">${bulletsPv(it.summary)}</div></div>`).join("")}</div>`).join("");
      }
      return "";
    };

    const bindPreviewInlineEdits = () => {
      // Direct inline two-way editing on the resume paper -> syncs to state + left sidebar!
      sheet.querySelectorAll("[data-pv-basic]").forEach((el) => {
        el.addEventListener("input", () => {
          const k = el.dataset.pvBasic;
          const val = el.innerText.replace(/\n+/g, " ").trim();
          state.basics[k] = val;
          const sideInp = edPane.querySelector(`[data-basic="${k}"]`);
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
      sheet.querySelectorAll("[data-pv-field='summary']").forEach((el) => {
        el.addEventListener("input", () => {
          const val = el.innerText.replace(/\r/g, "");
          state.summary = val;
          const sideInp = edPane.querySelector("#rsSummaryInp");
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
      sheet.querySelectorAll("[data-pv-arr]").forEach((el) => {
        el.addEventListener("input", () => {
          const [key, idxStr, fk] = el.dataset.pvArr.split(":");
          const idx = Number(idxStr);
          const val = el.innerText.replace(/\n+/g, " ").trim();
          if (state[key]?.[idx]) state[key][idx][fk] = val;
          const sideInp = edPane.querySelector(`[data-arr="${key}:${idx}:${fk}"]`);
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
      sheet.querySelectorAll("[data-pv-bullets]").forEach((el) => {
        el.addEventListener("input", () => {
          const [key, idxStr, fk] = el.dataset.pvBullets.split(":");
          const idx = Number(idxStr);
          const lis = [...el.querySelectorAll("li")];
          const val = lis.length
            ? lis.map((li) => `- ${li.innerText.trim()}`).filter((x) => x !== "-").join("\n")
            : el.innerText.trim();
          if (state[key]?.[idx]) state[key][idx][fk] = val;
          const sideInp = edPane.querySelector(`[data-arr="${key}:${idx}:${fk}"]`);
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
      sheet.querySelectorAll("[data-pv-cust-title]").forEach((el) => {
        el.addEventListener("input", () => {
          const ci = Number(el.dataset.pvCustTitle);
          const val = el.innerText.trim();
          if (state.custom_sections?.[ci]) state.custom_sections[ci].title = val;
          const sideInp = edPane.querySelector(`[data-cust-title="${ci}"]`);
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
      sheet.querySelectorAll("[data-pv-cust]").forEach((el) => {
        el.addEventListener("input", () => {
          const [ci, ii, fk] = el.dataset.pvCust.split(":");
          const val = el.innerText.replace(/\n+/g, " ").trim();
          if (state.custom_sections?.[Number(ci)]?.items?.[Number(ii)]) state.custom_sections[Number(ci)].items[Number(ii)][fk] = val;
          const sideInp = edPane.querySelector(`[data-cust="${ci}:${ii}:${fk}"]`);
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
      sheet.querySelectorAll("[data-pv-cust-b]").forEach((el) => {
        el.addEventListener("input", () => {
          const [ci, ii, fk] = el.dataset.pvCustB.split(":");
          const lis = [...el.querySelectorAll("li")];
          const val = lis.length ? lis.map((li) => `- ${li.innerText.trim()}`).join("\n") : el.innerText.trim();
          if (state.custom_sections?.[Number(ci)]?.items?.[Number(ii)]) state.custom_sections[Number(ci)].items[Number(ii)][fk] = val;
          const sideInp = edPane.querySelector(`[data-cust="${ci}:${ii}:${fk}"]`);
          if (sideInp && sideInp.value !== val) sideInp.value = val;
          saveDraft();
        });
      });
    };

    const renderPreview = () => {
      const d = state.design;
      const b = state.basics;
      const tpl = d.template;
      const isTwo = tpl === "azurill" || tpl === "chikorita" || tpl === "nosepass" || tpl === "pikachu";
      const isRightSide = tpl === "nosepass";
      const isCenter = tpl === "bronzor" || tpl === "glalie";
      const isRoyal = tpl === "royal";
      const wPt = d.page_size === "letter" ? 612 : 595.28;
      const hPt = d.page_size === "letter" ? 792 : 841.89;
      const s = (zoom / 100) * 1.0;

      const atsSet = new Set(["onyx", "bronzor", "kakuna", "leafish", "ditto", "glalie", "rhyhorn", "royal"]);
      ws.querySelector("#rsTplLbl").textContent = `${tpl.charAt(0).toUpperCase() + tpl.slice(1)} · ${d.page_size.toUpperCase()}${atsSet.has(tpl) ? " · ATS ✓" : ""}`;
      sheet.className = `rs-sheet tpl-${tpl}`;
      sheet.style.setProperty("--rs-accent", d.accent_color);
      sheet.style.width = `${Math.round(wPt * s)}px`;
      sheet.style.minHeight = `${Math.round(hPt * s)}px`;
      sheet.style.padding = `${Math.round(d.margin_pt * s)}px`;
      sheet.style.fontFamily = fontCssFor(d.font_key);
      sheet.style.fontSize = `${(d.font_size * s).toFixed(1)}pt`;
      sheet.style.lineHeight = String(d.line_height);
      sheet.style.background = isRoyal ? "#FFFDF7" : "#FFFFFF";

      const contactParts = [
        b.email ? `<span contenteditable="true" class="rsp-ed" data-pv-basic="email">${esc(b.email)}</span>` : "",
        b.phone ? `<span contenteditable="true" class="rsp-ed" data-pv-basic="phone">${esc(b.phone)}</span>` : "",
        b.location ? `<span contenteditable="true" class="rsp-ed" data-pv-basic="location">${esc(b.location)}</span>` : "",
        b.website ? `<span contenteditable="true" class="rsp-ed" data-pv-basic="website">${esc(b.website)}</span>` : "",
        ...(b.profiles || []).filter((p) => p.network || p.username || p.url).map((p) => esc(`${p.network ? p.network + ": " : ""}${p.username || p.url}`)),
      ].filter(Boolean);
      const photoTag = b.photo ? `<img src="${b.photo}" class="rsp-photo" alt="" />` : "";
      const hdr = `<div class="rsp-hdr ${isCenter ? "is-center" : ""}">
        ${photoTag}
        <div>
          <div class="rsp-name rsp-ed" contenteditable="true" data-pv-basic="name">${esc(b.name || "Your Name")}</div>
          <div class="rsp-role rsp-ed" contenteditable="true" data-pv-basic="headline">${esc(b.headline || "Headline / Role")}</div>
          ${contactParts.length ? `<div class="rsp-contact">${contactParts.join(" · ")}</div>` : ""}
        </div>
      </div>`;

      if (isTwo) {
        const sideSet = new Set(["skills", "languages", "certifications", "awards"]);
        const left = state.section_order.filter((k) => sideSet.has(k)).map((k) => renderSecPv(k, d.accent_color)).join("");
        const right = state.section_order.filter((k) => !sideSet.has(k)).map((k) => renderSecPv(k, d.accent_color)).join("");
        sheet.innerHTML = isRightSide
          ? `${hdr}<div class="rsp-two is-right"><div class="rsp-main">${right}</div><div class="rsp-side">${left}</div></div>`
          : `${hdr}<div class="rsp-two"><div class="rsp-side">${left}</div><div class="rsp-main">${right}</div></div>`;
      } else {
        sheet.innerHTML = `${hdr}${state.section_order.map((k) => renderSecPv(k, d.accent_color)).join("")}`;
      }
      bindPreviewInlineEdits();
      saveDraft();
    };

    const renderListEditor = (key, title, fields, templateObj) => {
      const items = state[key] || [];
      return `
        <details class="rs-card" ${key === "experience" || key === "education" || key === "skills" ? "open" : ""}>
          <summary>${title} <span class="muted">(${items.length})</span></summary>
          <div class="rs-card-body">
            ${items.map((it, idx) => `
              <div class="rs-entry">
                <div class="rs-entry-head">
                  <strong>${esc(it[fields[0][0]] || `${title} #${idx + 1}`)}</strong>
                  <span style="display:flex;gap:3px;">
                    <button type="button" class="bk-mini-btn" data-mv="${key}:${idx}:-1" ${idx === 0 ? "disabled" : ""}>↑</button>
                    <button type="button" class="bk-mini-btn" data-mv="${key}:${idx}:1" ${idx === items.length - 1 ? "disabled" : ""}>↓</button>
                    <button type="button" class="bk-mini-btn" data-del="${key}:${idx}">✕</button>
                  </span>
                </div>
                <div class="rs-fgrid">
                  ${fields.map(([fk, lbl, kind]) =>
                    kind === "textarea"
                      ? `<div class="field rs-full"><label>${lbl}</label><textarea rows="3" data-arr="${key}:${idx}:${fk}">${esc(it[fk] || "")}</textarea></div>`
                      : `<div class="field"><label>${lbl}</label><input type="text" data-arr="${key}:${idx}:${fk}" value="${esc(it[fk] || "")}" /></div>`
                  ).join("")}
                </div>
              </div>`).join("")}
            <button type="button" class="btn btn-ghost btn-sm" data-add="${key}">+ Add ${title.replace(/s$/, "")}</button>
          </div>
        </details>`;
    };

    const renderWritePane = () => {
      const b = state.basics;
      edPane.innerHTML = `
        <details class="rs-card" open>
          <summary>Basics, Contact &amp; Profiles</summary>
          <div class="rs-card-body">
            <div class="rs-fgrid">
              <div class="field"><label>Full Name</label><input type="text" data-basic="name" value="${esc(b.name)}" /></div>
              <div class="field"><label>Headline / Role</label><input type="text" data-basic="headline" value="${esc(b.headline)}" /></div>
              <div class="field"><label>Email</label><input type="email" data-basic="email" value="${esc(b.email)}" /></div>
              <div class="field"><label>Phone</label><input type="text" data-basic="phone" value="${esc(b.phone)}" /></div>
              <div class="field"><label>Location</label><input type="text" data-basic="location" value="${esc(b.location)}" /></div>
              <div class="field"><label>Website / Portfolio</label><input type="text" data-basic="website" value="${esc(b.website)}" /></div>
            </div>
            <div style="margin-top:8px;">
              <div class="bk-sec-title" style="margin-bottom:6px;">Social Profiles (GitHub, LinkedIn…)</div>
              ${(b.profiles || []).map((pr, pi) => `
                <div class="rs-entry" style="margin-bottom:6px;">
                  <div class="rs-entry-head">
                    <strong>${esc(pr.network || `Profile #${pi + 1}`)}</strong>
                    <button type="button" class="bk-mini-btn" data-del-prof="${pi}">✕</button>
                  </div>
                  <div class="rs-fgrid">
                    <div class="field"><label>Network</label><input type="text" data-prof="${pi}:network" value="${esc(pr.network || "")}" placeholder="GitHub" /></div>
                    <div class="field"><label>Handle / Display</label><input type="text" data-prof="${pi}:username" value="${esc(pr.username || "")}" placeholder="github.com/you" /></div>
                    <div class="field rs-full"><label>URL</label><input type="text" data-prof="${pi}:url" value="${esc(pr.url || "")}" placeholder="https://github.com/you" /></div>
                  </div>
                </div>`).join("")}
              <button type="button" class="btn btn-ghost btn-sm" id="rsAddProf">+ Add Profile</button>
            </div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap;">
              <label class="btn btn-ghost btn-sm" style="cursor:pointer;">Upload Photo<input type="file" id="rsPhotoInp" accept=".png,.jpg,.jpeg,.webp" class="sr-only" /></label>
              ${b.photo ? `<button type="button" class="btn btn-ghost btn-sm" id="rsPhotoClear">Remove Photo</button>` : `<span class="muted" style="font-size:.74rem;">Optional headshot</span>`}
            </div>
          </div>
        </details>

        <details class="rs-card" open>
          <summary>Summary</summary>
          <div class="rs-card-body">
            <textarea id="rsSummaryInp" rows="3" placeholder="Write a concise 2–3 sentence professional summary…">${esc(state.summary)}</textarea>
          </div>
        </details>

        ${renderListEditor("experience", "Experience", [
          ["position", "Role / Title"], ["company", "Company"], ["location", "Location"], ["date", "Dates"],
          ["summary", "Impact bullets (one per line)", "textarea"],
        ])}
        ${renderListEditor("projects", "Projects", [
          ["name", "Project Name"], ["role", "Role"], ["date", "Year"], ["url", "Link / Repo"],
          ["summary", "Summary / Bullets", "textarea"],
        ])}
        ${renderListEditor("education", "Education", [
          ["institution", "Institution"], ["studyType", "Degree"], ["area", "Field of Study"], ["date", "Dates"], ["score", "GPA / Score"],
        ])}
        ${renderListEditor("skills", "Skills", [
          ["name", "Group / Skill"], ["level", "Level"], ["keywords", "Tools / Keywords (comma-separated)"],
        ])}
        ${renderListEditor("certifications", "Certifications", [
          ["name", "Certificate"], ["issuer", "Issuer"], ["date", "Date"],
        ])}
        ${renderListEditor("awards", "Awards", [
          ["title", "Award"], ["awarder", "Issuer"], ["date", "Date"], ["summary", "Note", "textarea"],
        ])}
        ${renderListEditor("languages", "Languages", [
          ["name", "Language"], ["fluency", "Fluency"],
        ])}
        ${renderListEditor("volunteer", "Volunteer", [
          ["position", "Role"], ["organization", "Organization"], ["date", "Dates"], ["summary", "Summary", "textarea"],
        ])}
        ${renderListEditor("references", "References", [
          ["name", "Name & Title"], ["reference", "Quote / Contact", "textarea"],
        ])}
        <details class="rs-card">
          <summary>Custom Sections <span class="muted">(${(state.custom_sections || []).length})</span></summary>
          <div class="rs-card-body">
            ${(state.custom_sections || []).map((cs, ci) => `
              <div class="rs-entry">
                <div class="rs-entry-head">
                  <strong>${esc(cs.title || `Custom #${ci + 1}`)}</strong>
                  <button type="button" class="bk-mini-btn" data-del-cust="${ci}">✕</button>
                </div>
                <div class="field" style="margin-bottom:6px;"><label>Section Title</label><input type="text" data-cust-title="${ci}" value="${esc(cs.title || "")}" placeholder="Publications / Hackathons / Interests" /></div>
                ${(cs.items || []).map((it, ii) => `
                  <div class="rs-fgrid" style="margin-bottom:6px;padding:6px;border-top:1px dashed var(--border);">
                    <div class="field"><label>Title</label><input type="text" data-cust="${ci}:${ii}:title" value="${esc(it.title || "")}" /></div>
                    <div class="field"><label>Subtitle</label><input type="text" data-cust="${ci}:${ii}:subtitle" value="${esc(it.subtitle || "")}" /></div>
                    <div class="field"><label>Date</label><input type="text" data-cust="${ci}:${ii}:date" value="${esc(it.date || "")}" /></div>
                    <div class="field" style="align-self:end;"><button type="button" class="bk-mini-btn" data-del-cust-it="${ci}:${ii}">Remove item</button></div>
                    <div class="field rs-full"><label>Summary / Bullets</label><textarea rows="2" data-cust="${ci}:${ii}:summary">${esc(it.summary || "")}</textarea></div>
                  </div>`).join("")}
                <button type="button" class="btn btn-ghost btn-sm" data-add-cust-it="${ci}">+ Add Item</button>
              </div>`).join("")}
            <button type="button" class="btn btn-ghost btn-sm" id="rsAddCust">+ Add Custom Section</button>
          </div>
        </details>
      `;

      edPane.querySelectorAll("[data-basic]").forEach((inp) => {
        inp.addEventListener("input", () => { state.basics[inp.dataset.basic] = inp.value; renderPreview(); });
      });
      edPane.querySelectorAll("[data-prof]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const [pi, fk] = inp.dataset.prof.split(":");
          state.basics.profiles[Number(pi)][fk] = inp.value;
          renderPreview();
        });
      });
      edPane.querySelector("#rsAddProf")?.addEventListener("click", () => {
        pushUndo();
        state.basics.profiles = state.basics.profiles || [];
        state.basics.profiles.push({ network: "", username: "", url: "" });
        renderEditor(); renderPreview();
      });
      edPane.querySelectorAll("[data-del-prof]").forEach((btn) => btn.addEventListener("click", () => {
        pushUndo();
        state.basics.profiles.splice(Number(btn.dataset.delProf), 1);
        renderEditor(); renderPreview();
      }));
      edPane.querySelector("#rsAddCust")?.addEventListener("click", () => {
        pushUndo();
        state.custom_sections = state.custom_sections || [];
        state.custom_sections.push({ title: "Publications", items: [{ title: "", subtitle: "", date: "", summary: "" }] });
        renderEditor(); renderPreview();
      });
      edPane.querySelectorAll("[data-del-cust]").forEach((btn) => btn.addEventListener("click", () => {
        pushUndo(); state.custom_sections.splice(Number(btn.dataset.delCust), 1); renderEditor(); renderPreview();
      }));
      edPane.querySelectorAll("[data-add-cust-it]").forEach((btn) => btn.addEventListener("click", () => {
        pushUndo(); state.custom_sections[Number(btn.dataset.addCustIt)].items.push({ title: "", subtitle: "", date: "", summary: "" }); renderEditor(); renderPreview();
      }));
      edPane.querySelectorAll("[data-del-cust-it]").forEach((btn) => btn.addEventListener("click", () => {
        const [ci, ii] = btn.dataset.delCustIt.split(":");
        pushUndo(); state.custom_sections[Number(ci)].items.splice(Number(ii), 1); renderEditor(); renderPreview();
      }));
      edPane.querySelectorAll("[data-cust-title]").forEach((inp) => inp.addEventListener("input", () => {
        state.custom_sections[Number(inp.dataset.custTitle)].title = inp.value; renderPreview();
      }));
      edPane.querySelectorAll("[data-cust]").forEach((inp) => inp.addEventListener("input", () => {
        const [ci, ii, fk] = inp.dataset.cust.split(":");
        state.custom_sections[Number(ci)].items[Number(ii)][fk] = inp.value; renderPreview();
      }));
      edPane.querySelector("#rsSummaryInp")?.addEventListener("input", (e) => { state.summary = e.target.value; renderPreview(); });
      edPane.querySelector("#rsPhotoInp")?.addEventListener("change", (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        if (f.size > 3 * 1024 * 1024) { app.toast("Photo must be under 3 MB.", "error"); return; }
        const rd = new FileReader();
        rd.onload = () => { pushUndo(); state.basics.photo = rd.result; renderEditor(); renderPreview(); };
        rd.readAsDataURL(f);
      });
      edPane.querySelector("#rsPhotoClear")?.addEventListener("click", () => { pushUndo(); state.basics.photo = null; renderEditor(); renderPreview(); });

      edPane.querySelectorAll("[data-arr]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const [key, idx, fk] = inp.dataset.arr.split(":");
          state[key][Number(idx)][fk] = inp.value;
          const headTitle = inp.closest(".rs-entry")?.querySelector(".rs-entry-head strong");
          if (headTitle && inp === inp.closest(".rs-entry")?.querySelector("input[data-arr]")) {
            headTitle.textContent = inp.value || `#${Number(idx) + 1}`;
          }
          renderPreview();
        });
      });

      const emptyMap = {
        experience: { position: "", company: "", location: "", date: "", summary: "" },
        projects: { name: "", role: "", date: "", url: "", summary: "" },
        education: { institution: "", studyType: "", area: "", date: "", score: "", summary: "" },
        skills: { name: "", level: "", keywords: "" },
        certifications: { name: "", issuer: "", date: "" },
        awards: { title: "", awarder: "", date: "", summary: "" },
        languages: { name: "", fluency: "" },
        volunteer: { position: "", organization: "", date: "", summary: "" },
        references: { name: "", reference: "" },
      };
      edPane.querySelectorAll("[data-add]").forEach((btn) => btn.addEventListener("click", () => {
        pushUndo();
        state[btn.dataset.add].push({ ...emptyMap[btn.dataset.add] });
        renderEditor(); renderPreview();
      }));
      edPane.querySelectorAll("[data-del]").forEach((btn) => btn.addEventListener("click", () => {
        const [key, idx] = btn.dataset.del.split(":");
        pushUndo();
        state[key].splice(Number(idx), 1);
        renderEditor(); renderPreview();
      }));
      edPane.querySelectorAll("[data-mv]").forEach((btn) => btn.addEventListener("click", () => {
        const [key, idxStr, dirStr] = btn.dataset.mv.split(":");
        const i = Number(idxStr), j = i + Number(dirStr);
        if (j < 0 || j >= state[key].length) return;
        pushUndo();
        [state[key][i], state[key][j]] = [state[key][j], state[key][i]];
        renderEditor(); renderPreview();
      }));
    };

    const renderDesignPane = () => {
      const d = state.design;
      const tpls = [
        ["onyx", "Onyx", "Classic 1-col", true],
        ["bronzor", "Bronzor", "Centered executive", true],
        ["kakuna", "Kakuna", "Compact tech dense", true],
        ["leafish", "Leafish", "Top accent bar", true],
        ["ditto", "Ditto", "Left accent rule", true],
        ["glalie", "Glalie", "Academic / CV", true],
        ["rhyhorn", "Rhyhorn", "Bold dark header", true],
        ["royal", "Royal", "Parchment & gold", true],
        ["azurill", "Azurill", "2-col light sidebar", false],
        ["chikorita", "Chikorita", "2-col color sidebar", false],
        ["nosepass", "Nosepass", "2-col right sidebar", false],
        ["pikachu", "Pikachu", "2-col warm header", false],
      ];
      const fOpts = availableFonts.length
        ? availableFonts.map((f) => `<option value="${esc(f.key)}" ${f.key === d.font_key ? "selected" : ""}>${esc(f.name)} (${esc(f.category)})</option>`).join("")
        : `<option value="inter">Inter</option><option value="georgia">Georgia</option><option value="arial">Arial</option>`;

      edPane.innerHTML = `
        <div class="rs-card" style="padding:12px;">
          <div class="bk-sec-title">Templates (12 Professional Styles · 8 ATS ✓)</div>
          <div class="rs-tpl-grid">
            ${tpls.map(([id, name, desc, isAts]) => `
              <button type="button" class="rs-tpl-card ${d.template === id ? "active" : ""}" data-tpl="${id}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;"><strong>${name}</strong>${isAts ? `<span class="rs-ats-pill">ATS ✓</span>` : ""}</div>
                <small>${desc}</small>
              </button>`).join("")}
          </div>
        </div>
        <div class="rs-card" style="padding:12px;">
          <div class="bk-sec-title">Typography &amp; Page</div>
          <div class="field"><label>Font Family (Embedded in PDF)</label><select id="rsFont">${fOpts}</select></div>
          <div class="bk-grid2">
            <div class="field"><label>Paper Size</label><select id="rsPgSz"><option value="a4" ${d.page_size === "a4" ? "selected" : ""}>A4</option><option value="letter" ${d.page_size === "letter" ? "selected" : ""}>US Letter</option></select></div>
            <div class="field"><label>Accent Color</label><input type="color" id="rsAccent" value="${esc(d.accent_color)}" style="height:34px;padding:2px;" /></div>
            <div class="field"><label>Font Size (pt)</label><input type="number" id="rsFSize" min="7.5" max="14" step="0.2" value="${d.font_size}" /></div>
            <div class="field"><label>Line Height</label><input type="number" id="rsLH" min="1.15" max="1.9" step="0.05" value="${d.line_height}" /></div>
            <div class="field"><label>Margin (pt)</label><input type="number" id="rsMarg" min="20" max="68" step="2" value="${d.margin_pt}" /></div>
          </div>
          <div class="bk-swatches" style="margin-top:8px;">
            <button type="button" class="bk-swatch-btn" data-acc="#1D4ED8">Blue</button>
            <button type="button" class="bk-swatch-btn" data-acc="#0F766E">Teal</button>
            <button type="button" class="bk-swatch-btn" data-acc="#781F27">Crimson</button>
            <button type="button" class="bk-swatch-btn" data-acc="#C69B45">Gold</button>
            <button type="button" class="bk-swatch-btn" data-acc="#17191F">Slate</button>
          </div>
        </div>
        <div class="rs-card" style="padding:12px;">
          <div class="bk-sec-title">Section Order &amp; Visibility (Drag to reorder)</div>
          <div class="bk-ch-list" id="rsOrderList">
            ${state.section_order.map((sid) => `
              <div class="bk-ch-item" draggable="true" data-sec-id="${sid}">
                <span class="bk-drag">⋮⋮</span>
                <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;cursor:pointer;">
                  <input type="checkbox" data-sec-vis="${sid}" ${state.section_visibility[sid] !== false ? "checked" : ""} />
                  <span>${this._sectionLabels[sid] || sid}</span>
                </label>
              </div>`).join("")}
          </div>
        </div>
      `;

      edPane.querySelectorAll("[data-tpl]").forEach((b) => b.addEventListener("click", () => {
        pushUndo(); state.design.template = b.dataset.tpl;
        if (b.dataset.tpl === "royal") state.design.accent_color = "#781F27";
        renderEditor(); renderPreview();
      }));
      edPane.querySelector("#rsFont").addEventListener("change", (e) => { state.design.font_key = e.target.value; renderPreview(); });
      edPane.querySelector("#rsPgSz").addEventListener("change", (e) => { state.design.page_size = e.target.value; renderPreview(); });
      edPane.querySelector("#rsAccent").addEventListener("input", (e) => { state.design.accent_color = e.target.value; renderPreview(); });
      edPane.querySelector("#rsFSize").addEventListener("change", (e) => { state.design.font_size = Number(e.target.value) || 9.6; renderPreview(); });
      edPane.querySelector("#rsLH").addEventListener("change", (e) => { state.design.line_height = Number(e.target.value) || 1.38; renderPreview(); });
      edPane.querySelector("#rsMarg").addEventListener("change", (e) => { state.design.margin_pt = Number(e.target.value) || 34; renderPreview(); });
      edPane.querySelectorAll("[data-acc]").forEach((b) => b.addEventListener("click", () => {
        state.design.accent_color = b.dataset.acc;
        edPane.querySelector("#rsAccent").value = b.dataset.acc;
        renderPreview();
      }));
      edPane.querySelectorAll("[data-sec-vis]").forEach((cb) => cb.addEventListener("change", () => {
        state.section_visibility[cb.dataset.secVis] = cb.checked; renderPreview();
      }));

      let dragSec = null;
      edPane.querySelectorAll("[data-sec-id]").forEach((el) => {
        el.addEventListener("dragstart", () => { dragSec = el.dataset.secId; el.classList.add("is-dragging"); });
        el.addEventListener("dragend", () => { el.classList.remove("is-dragging"); dragSec = null; });
        el.addEventListener("dragover", (e) => e.preventDefault());
        el.addEventListener("drop", (e) => {
          e.preventDefault();
          const to = el.dataset.secId;
          if (!dragSec || dragSec === to) return;
          pushUndo();
          const fromI = state.section_order.indexOf(dragSec);
          const toI = state.section_order.indexOf(to);
          const [moved] = state.section_order.splice(fromI, 1);
          state.section_order.splice(toI, 0, moved);
          renderEditor(); renderPreview();
        });
      });
    };

    const renderAtsPane = () => {
      const stop = new Set(["with", "that", "this", "from", "have", "will", "your", "team", "work", "years", "using", "about", "into", "more", "such", "also", "must", "like", "able", "good", "strong", "role", "their", "they", "them", "what", "when", "where", "which", "over", "under"]);
      const fullTxt = this._resumePlainText(state);
      const jdWords = [...new Set((atsJd.toLowerCase().match(/[a-z0-9+#.]{3,}/g) || []).filter((w) => !stop.has(w)))].slice(0, 40);
      const matched = jdWords.filter((w) => fullTxt.includes(w));
      const missing = jdWords.filter((w) => !fullTxt.includes(w));
      const score = jdWords.length ? Math.round((matched.length / jdWords.length) * 100) : null;

      const checks = [
        [Boolean(state.basics.email && state.basics.phone), "Email & phone included"],
        [Boolean(state.summary && state.summary.length >= 60), "Summary is clear & substantive (60+ chars)"],
        [/\d+%|\d+\+|\$\d+/.test(state.experience.map((e) => e.summary).join(" ")), "Experience bullets include measurable numbers/metrics"],
        [state.skills.length >= 2, "Skills organized into clear groups"],
        [state.experience.length >= 1 && state.education.length >= 1, "Experience & Education sections populated"],
      ];

      edPane.innerHTML = `
        <div class="rs-card" style="padding:12px;">
          <div class="bk-sec-title">Offline ATS Keyword Matcher</div>
          <p class="muted" style="font-size:.78rem;margin:0 0 8px;">Paste a job description to check which keywords appear in your resume (100% local — nothing sent to AI).</p>
          <textarea id="rsJdInp" rows="5" placeholder="Paste job description keywords here…">${esc(atsJd)}</textarea>
          <button type="button" class="btn btn-primary btn-sm" id="rsRunAts" style="margin-top:8px;">Check Match Score</button>
          ${score !== null ? `
            <div class="rs-ats-score">
              <strong>ATS Keyword Match: ${score}%</strong>
              <div class="progress-track" style="margin:6px 0;"><div class="progress-fill" style="width:${score}%;"></div></div>
              <div style="font-size:.76rem;margin-top:6px;"><strong>Matched (${matched.length}):</strong> ${matched.map((w) => `<span class="rs-kw ok">${esc(w)}</span>`).join(" ") || "—"}</div>
              <div style="font-size:.76rem;margin-top:6px;"><strong>Missing (${missing.length}):</strong> ${missing.map((w) => `<span class="rs-kw miss">${esc(w)}</span>`).join(" ") || "None!"}</div>
            </div>` : ""}
        </div>
        <div class="rs-card" style="padding:12px;">
          <div class="bk-sec-title">Resume Health Checklist</div>
          ${checks.map(([ok, lbl]) => `<div class="rs-check-row">${ok ? "✅" : "⚠️"} <span>${lbl}</span></div>`).join("")}
        </div>
      `;
      edPane.querySelector("#rsJdInp").addEventListener("input", (e) => { atsJd = e.target.value; });
      edPane.querySelector("#rsRunAts").addEventListener("click", renderAtsPane);
    };

    const renderEditor = () => {
      ws.querySelectorAll("[data-rs-mode]").forEach((b) => b.classList.toggle("active", b.dataset.rsMode === mode));
      if (mode === "write") renderWritePane();
      else if (mode === "design") renderDesignPane();
      else renderAtsPane();
    };

    ws.querySelectorAll("[data-rs-mode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.rsMode; renderEditor(); }));
    ws.querySelector("#rsUndo").addEventListener("click", () => {
      if (!undoStack.length) return;
      redoStack.push(clone()); state = undoStack.pop(); renderEditor(); renderPreview();
    });
    ws.querySelector("#rsRedo").addEventListener("click", () => {
      if (!redoStack.length) return;
      undoStack.push(clone()); state = redoStack.pop(); renderEditor(); renderPreview();
    });
    const fitZoom = () => {
      const box = ws.querySelector(".rs-pv-canvas");
      const wPt = state.design.page_size === "letter" ? 612 : 595.28;
      const avail = Math.max(300, (box?.clientWidth || 640) - 36);
      zoom = Math.max(52, Math.min(115, Math.floor((avail / wPt) * 100)));
      const lbl = ws.querySelector("#rsZoomLbl");
      if (lbl) lbl.textContent = `${zoom}%`;
      renderPreview();
    };
    ws.querySelector("#rsZoomFit")?.addEventListener("click", fitZoom);
    ws.querySelector("#rsZoomOut").addEventListener("click", () => { zoom = Math.max(50, zoom - 10); ws.querySelector("#rsZoomLbl").textContent = `${zoom}%`; renderPreview(); });
    ws.querySelector("#rsZoomIn").addEventListener("click", () => { zoom = Math.min(130, zoom + 10); ws.querySelector("#rsZoomLbl").textContent = `${zoom}%`; renderPreview(); });

    // Gemini AI Job-Target Skills Generator
    const runGeminiSkills = async () => {
      const jobInp = ws.querySelector("#rsAiJob");
      const btn = ws.querySelector("#rsAiBtn");
      const stLbl = ws.querySelector("#rsAiStatus");
      const kwBox = ws.querySelector("#rsAiKeywords");
      const targetJob = jobInp?.value.trim() || "";
      if (targetJob.length < 2) { app.toast("Type the job role you're targeting first.", "error"); jobInp?.focus(); return; }
      btn.disabled = true;
      btn.textContent = "Generating…";
      stLbl.textContent = "Asking Gemini for ATS skills…";
      try {
        const r = await fetch("/api/resume/tailor-skills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target_job: targetJob,
            current_skills: state.skills,
            current_summary: state.summary,
          }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || "Gemini skill generation failed.");
        pushUndo();
        state.skills = data.skills;
        if (ws.querySelector("#rsAiHead")?.checked && data.suggested_headline) {
          state.basics.headline = data.suggested_headline;
        }
        if (ws.querySelector("#rsAiSum")?.checked && data.suggested_summary) {
          state.summary = data.suggested_summary;
        }
        if (data.ats_keywords?.length) {
          kwBox.innerHTML = `<strong>Added ATS keywords for "${esc(data.target_job)}":</strong> ` + data.ats_keywords.map((k) => `<span class="rs-kw ok">${esc(k)}</span>`).join(" ");
          kwBox.classList.remove("hidden");
        }
        stLbl.textContent = `Updated ${data.skills.length} skill groups (${data.model || "Gemini"}) — click Undo to revert`;
        renderEditor();
        renderPreview();
        updateLocalAtsBadge();
        app.toast(`Skills tailored for "${data.target_job}"!`, "success");
      } catch (err) {
        stLbl.textContent = err.message;
        app.toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Generate ATS Skills";
      }
    };
    ws.querySelector("#rsAiBtn")?.addEventListener("click", runGeminiSkills);
    ws.querySelector("#rsAiJob")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runGeminiSkills(); } });

    // Local live ATS readiness badge (0-100)
    const updateLocalAtsBadge = () => {
      const badge = ws.querySelector("#rsLiveScoreBadge");
      if (!badge) return;
      const singleAts = new Set(["onyx", "bronzor", "kakuna", "leafish", "ditto", "glalie", "rhyhorn", "royal"]);
      let fmt = singleAts.has(state.design.template) ? 15 : 7;
      if ((state.summary || "").trim().length >= 30) fmt += 4;
      if (state.experience.length && state.education.length && state.skills.length) fmt += 6;
      let comp = 0;
      if (state.basics.name?.trim()) comp += 4;
      if (state.basics.headline?.trim()) comp += 4;
      if (state.basics.email?.includes("@")) comp += 5;
      if (state.basics.phone?.trim()) comp += 4;
      if (state.basics.location?.trim()) comp += 3;
      comp += state.skills.length >= 3 ? 5 : state.skills.length >= 1 ? 2 : 0;
      const expTxt = state.experience.map((e) => e.summary || "").join("\n");
      const verbs = (expTxt.toLowerCase().match(/\b(led|built|developed|architected|designed|improved|reduced|increased|optimized|launched|delivered|managed|automated|analyzed|created|implemented|streamlined|mentored|drove|scaled)\b/g) || []);
      const uniqVerbs = new Set(verbs).size;
      const metrics = (expTxt.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:%|k\b|m\b|\+|x\b|ms\b|s\b|users|days|hours|months|years)|\$\s*\d+/g) || []).length;
      const bullets = expTxt.split(/\n/).filter((l) => l.trim()).length;
      const imp = Math.min(25, Math.min(10, uniqVerbs * 2) + Math.min(9, metrics * 3) + (bullets >= 4 ? 6 : bullets >= 2 ? 3 : 0));
      const kwCount = state.skills.reduce((s, x) => s + String(x.keywords || "").split(",").filter((k) => k.trim()).length, 0);
      const kw = Math.min(25, Math.round(Math.min(18, kwCount * 1.3)) + (state.skills.length >= 3 ? 7 : 3));
      const total = Math.max(0, Math.min(100, fmt + comp + imp + kw));
      const grade = total >= 85 ? "Excellent" : total >= 70 ? "Good" : total >= 50 ? "Fair" : "Needs Work";
      badge.textContent = `ATS Score: ${total}/100 (${grade})`;
      badge.className = `rs-score-chip ${total >= 80 ? "is-high" : total >= 60 ? "is-mid" : "is-low"}`;
    };

    const runGeminiFullAts = async () => {
      const jobInp = ws.querySelector("#rsAiJob");
      const btn = ws.querySelector("#rsAiFullBtn");
      const stLbl = ws.querySelector("#rsAiStatus");
      const kwBox = ws.querySelector("#rsAiKeywords");
      const card = ws.querySelector("#rsAiScoreCard");
      const targetJob = jobInp?.value.trim() || state.basics.headline || "";
      if (targetJob.length < 2) {
        app.toast("Enter the target job role first.", "error");
        jobInp?.focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = "Optimizing…";
      stLbl.textContent = "Asking Gemini to rewrite & score your ATS-friendly resume…";
      try {
        const r = await fetch("/api/resume/optimize-ats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target_job: targetJob, resume: state }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || "ATS optimization failed.");
        pushUndo();
        if (data.headline) state.basics.headline = data.headline;
        if (data.summary) state.summary = data.summary;
        if (data.experience?.length) state.experience = data.experience;
        if (data.skills?.length) state.skills = data.skills;
        if (data.recommended_template) state.design.template = data.recommended_template;

        const sb = data.score_before || { total: 0, breakdown: {} };
        const sa = data.score_after || { total: 0, grade: "", breakdown: {} };
        const delta = sa.total - sb.total;
        const bd = sa.breakdown || {};
        const row = (lbl, obj) => {
          const sc = obj?.score ?? 0, mx = obj?.max ?? 25;
          return `<div class="rs-bd-row"><span>${lbl}</span><div class="progress-track"><div class="progress-fill" style="width:${Math.round((sc / mx) * 100)}%;"></div></div><strong>${sc}/${mx}</strong></div>`;
        };
        card.innerHTML = `
          <div class="rs-score-head">
            <div class="rs-score-big">
              <span class="rs-score-num">${sa.total}</span><span class="rs-score-den">/100</span>
              <span class="rs-score-grade">${esc(sa.grade)}</span>
            </div>
            <div class="rs-score-delta">
              Before: <strong>${sb.total}/100</strong> → After: <strong>${sa.total}/100</strong>
              <span class="rs-kw ${delta >= 0 ? "ok" : "miss"}">${delta >= 0 ? `+${delta}` : delta} pts</span>
              ${data.switched_template ? `<span class="rs-kw ok">Switched to ${esc(data.recommended_template)} (ATS ✓)</span>` : ""}
            </div>
            <button type="button" class="bk-mini-btn" id="rsCloseScore" title="Hide report">✕</button>
          </div>
          <div class="rs-score-grid">
            ${row("Formatting & ATS Structure", bd.formatting)}
            ${row("Completeness", bd.completeness)}
            ${row("Impact & Action Verbs", bd.impact)}
            ${row("Keywords & Skills", bd.keywords)}
          </div>
          ${(data.improvements || []).length ? `<div class="rs-score-list"><strong>Improvements applied:</strong> ${data.improvements.map((x) => `<span>• ${esc(x)}</span>`).join(" ")}</div>` : ""}
          ${(data.tips || []).length ? `<div class="rs-score-list muted"><strong>Next tips:</strong> ${data.tips.map((x) => `<span>• ${esc(x)}</span>`).join(" ")}</div>` : ""}
        `;
        card.classList.remove("hidden");
        card.querySelector("#rsCloseScore")?.addEventListener("click", () => card.classList.add("hidden"));

        if (data.ats_keywords?.length) {
          kwBox.innerHTML = `<strong>ATS keywords matched for "${esc(data.target_job)}":</strong> ` + data.ats_keywords.map((k) => `<span class="rs-kw ok">${esc(k)}</span>`).join(" ");
          kwBox.classList.remove("hidden");
        }
        stLbl.textContent = `ATS-friendly resume generated (${data.model || "Gemini"}) — click Undo to revert`;
        renderEditor();
        renderPreview();
        updateLocalAtsBadge();
        app.toast(`ATS Resume ready! Score: ${sb.total} → ${sa.total}/100`, "success");
      } catch (err) {
        stLbl.textContent = err.message;
        app.toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "✨ Generate ATS-Friendly Resume";
      }
    };
    ws.querySelector("#rsAiFullBtn")?.addEventListener("click", runGeminiFullAts);
    const _origRenderPvScore = renderPreview;
    sheet.addEventListener("input", () => setTimeout(updateLocalAtsBadge, 80));
    edPane.addEventListener("input", () => setTimeout(updateLocalAtsBadge, 80));
    updateLocalAtsBadge();

    ws.querySelector("#rsExpJson").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      window.FolioAPI.triggerBlobDownload(blob, `resume_${(state.basics.name || "cv").replace(/[^a-z0-9_-]+/gi, "_")}.json`);
      app.toast("Exported portable resume JSON.", "success");
    });
    ws.querySelector("#rsImpJson").addEventListener("change", async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (!parsed.basics) throw new Error("Invalid resume JSON (missing basics).");
        pushUndo(); state = { ...this._defaultState(), ...parsed }; renderEditor(); renderPreview();
        app.toast("Resume JSON imported.", "success");
      } catch (err) { app.toast(err.message, "error"); }
      e.target.value = "";
    });
    ws.querySelector("#rsExpMd").addEventListener("click", () => {
      const blob = new Blob([this._toMarkdown(state)], { type: "text/markdown" });
      window.FolioAPI.triggerBlobDownload(blob, `resume_${(state.basics.name || "cv").replace(/[^a-z0-9_-]+/gi, "_")}.md`);
      app.toast("Exported Markdown resume.", "success");
    });
    ws.querySelector("#rsExpPdf").addEventListener("click", async () => {
      statusBox.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill is-working" id="rsBar" style="width:8%"></div></div><div class="progress-meta"><span id="rsMsg">Generating Resume PDF…</span><span id="rsPct">8%</span></div></div>`;
      const fd = new FormData();
      fd.append("payload", JSON.stringify(state));
      try {
        const res = await window.FolioAPI.postForm("/api/pdf/resume", fd, (pct, msg) => {
          const b = ws.querySelector("#rsBar"), m = ws.querySelector("#rsMsg"), p = ws.querySelector("#rsPct");
          if (b) { b.style.width = `${pct}%`; b.classList.toggle("is-working", pct > 0 && pct < 100); }
          if (m) m.textContent = msg;
          if (p) p.textContent = `${pct}%`;
        });
        app.renderServerResult(statusBox, res, "Resume PDF");
        app.addRecent(res.filename, "Resume PDF", res.size_bytes, res.download_url, res.job_id, false);
      } catch (err) {
        statusBox.innerHTML = `<div class="error-card">${esc(err.message)}</div>`;
      }
    });

    renderEditor();
    fitZoom();
  },
};
