/* Filee-inspired cursor-centered Radial Quick-Action Donut Menu.
 * Supports Tab / mouse wheel / button flip between Ring 1 (Primary) and Ring 2 (Secondary). */

window.DonutMenu = {
  isOpen: false,
  rings: [[], []],
  ringIndex: 0,
  files: [],
  onSelect: null,

  init() {
    this.backdrop = document.getElementById("donutBackdrop");
    this.container = document.getElementById("donutContainer");
    this.svg = document.getElementById("donutSvg");
    this.fileLabel = document.getElementById("donutFileLabel");
    this.ringLabel = document.getElementById("donutRingLabel");

    document.getElementById("btnDonutFlip").addEventListener("click", (e) => {
      e.stopPropagation();
      this.flip();
    });
    document.getElementById("btnDonutClose").addEventListener("click", () => this.close());
    this.backdrop.addEventListener("click", (e) => {
      if (e.target === this.backdrop) this.close();
    });

    window.addEventListener("keydown", (e) => {
      if (!this.isOpen) return;
      if (e.key === "Escape") this.close();
      if (e.key === "Tab") {
        e.preventDefault();
        this.flip();
      }
    });

    this.backdrop.addEventListener(
      "wheel",
      (e) => {
        if (!this.isOpen) return;
        e.preventDefault();
        this.flip();
      },
      { passive: false }
    );
  },

  open(files, clientX, clientY, onSelect) {
    if (!files || !files.length) return;
    this.files = files;
    this.onSelect = onSelect;
    this.rings = window.getDonutRingsForFiles(files);
    this.ringIndex = 0;
    this.isOpen = true;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 195;
    const x = Math.max(pad, Math.min(vw - pad, clientX || vw / 2));
    const y = Math.max(pad, Math.min(vh - pad, clientY || vh / 2));
    this.container.style.left = `${x}px`;
    this.container.style.top = `${y}px`;

    this.fileLabel.textContent = files.length === 1 ? files[0].name : `${files.length} files`;
    this.render();
    this.backdrop.classList.remove("hidden");
  },

  flip() {
    if (this.rings.length < 2) return;
    this.ringIndex = (this.ringIndex + 1) % this.rings.length;
    this.render();
  },

  close() {
    this.isOpen = false;
    this.backdrop.classList.add("hidden");
  },

  _arcPath(cx, cy, rOuter, rInner, startDeg, endDeg) {
    const rad = Math.PI / 180;
    const a1 = (startDeg - 90) * rad;
    const a2 = (endDeg - 90) * rad;
    const large = endDeg - startDeg > 180 ? 1 : 0;
    const x1o = cx + rOuter * Math.cos(a1);
    const y1o = cy + rOuter * Math.sin(a1);
    const x2o = cx + rOuter * Math.cos(a2);
    const y2o = cy + rOuter * Math.sin(a2);
    const x1i = cx + rInner * Math.cos(a2);
    const y1i = cy + rInner * Math.sin(a2);
    const x2i = cx + rInner * Math.cos(a1);
    const y2i = cy + rInner * Math.sin(a1);
    return `M ${x1o} ${y1o} A ${rOuter} ${rOuter} 0 ${large} 1 ${x2o} ${y2o} L ${x1i} ${y1i} A ${rInner} ${rInner} 0 ${large} 0 ${x2i} ${y2i} Z`;
  },

  render() {
    const items = this.rings[this.ringIndex] || [];
    this.ringLabel.textContent = `Ring ${this.ringIndex + 1} / ${this.rings.length}`;
    this.svg.innerHTML = "";
    const NS = "http://www.w3.org/2000/svg";
    const cx = 180, cy = 180, rOuter = 166, rInner = 68;
    const n = Math.max(1, items.length);
    const gap = n > 1 ? 2.2 : 0;
    const sliceDeg = 360 / n;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const fillNormal = isDark ? "#0F172A" : "#FFFFFF";
    const strokeCol = isDark ? "#334155" : "#E2E8F0";
    const textMain = isDark ? "#F8FAFC" : "#0F172A";
    const textSub = isDark ? "#94A3B8" : "#475569";

    items.forEach((item, idx) => {
      const start = idx * sliceDeg + gap / 2;
      const end = (idx + 1) * sliceDeg - gap / 2;
      const mid = ((start + end) / 2 - 90) * (Math.PI / 180);
      const tx = cx + ((rOuter + rInner) / 2) * Math.cos(mid);
      const ty = cy + ((rOuter + rInner) / 2) * Math.sin(mid);

      const g = document.createElementNS(NS, "g");
      g.classList.add("donut-slice");
      if (item.isRedact) g.classList.add("is-redact");

      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", this._arcPath(cx, cy, rOuter, rInner, start, end));
      path.setAttribute("fill", fillNormal);
      path.setAttribute("stroke", strokeCol);
      path.setAttribute("stroke-width", "1.5");
      g.appendChild(path);

      const label = document.createElementNS(NS, "text");
      label.setAttribute("x", tx);
      label.setAttribute("y", ty - 4);
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("font-size", "12");
      label.setAttribute("font-weight", "700");
      label.setAttribute("fill", item.isRedact ? "#DC2626" : textMain);
      label.textContent = item.label;
      g.appendChild(label);

      const sub = document.createElementNS(NS, "text");
      sub.setAttribute("x", tx);
      sub.setAttribute("y", ty + 11);
      sub.setAttribute("text-anchor", "middle");
      sub.setAttribute("font-size", "9.5");
      sub.setAttribute("fill", textSub);
      sub.textContent = item.sub || "";
      g.appendChild(sub);

      g.addEventListener("click", () => {
        const chosenFiles = this.files;
        this.close();
        if (this.onSelect) this.onSelect(item, chosenFiles);
      });

      this.svg.appendChild(g);
    });
  },
};
