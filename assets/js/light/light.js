// light/ivory: ordered (Bayer 8x8) dithering for covers and page-head fields, plus the / search palette.
(() => {
  const NAVY = [0x13, 0x23, 0x5b];
  const IVORY = [0xfb, 0xf8, 0xef];
  const B8 = [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
  ].map((v) => (v + 0.5) / 64);

  // cell size in CSS px: big enough to read as dither on hidpi screens too
  const cell = (el, fallback) => Number(el.dataset.ditherScale) || fallback;

  function sizeCanvas(canvas, w, h, scale) {
    canvas.width = Math.max(1, Math.round(w / scale));
    canvas.height = Math.max(1, Math.round(h / scale));
    return canvas.getContext("2d", { willReadFrequently: true });
  }

  // image -> two-tone navy/ivory via luminance vs Bayer threshold
  function ditherImage(img) {
    const box = img.parentElement;
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h || !img.naturalWidth) return;
    let canvas = box.querySelector(":scope > canvas.dither-canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "dither-canvas";
      canvas.setAttribute("aria-hidden", "true");
      box.appendChild(canvas);
    }
    const ctx = sizeCanvas(canvas, w, h, cell(img, 2));
    const cw = canvas.width, ch = canvas.height;
    // object-fit: cover
    const r = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const dw = img.naturalWidth * r, dh = img.naturalHeight * r;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    let data;
    try { data = ctx.getImageData(0, 0, cw, ch); } catch { canvas.remove(); return; }
    const px = data.data;
    // stretch contrast so flat covers still get a full tonal range
    let lo = 1, hi = 0;
    const lum = new Float32Array(cw * ch);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      const l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      lum[j] = l; if (l < lo) lo = l; if (l > hi) hi = l;
    }
    const span = Math.max(0.15, hi - lo);
    for (let y = 0, j = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++, j++) {
        const l = Math.pow((lum[j] - lo) / span, 0.9);
        const c = l > B8[(y & 7) * 8 + (x & 7)] ? IVORY : NAVY;
        const i = j * 4;
        px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    box.classList.add("is-dithered");
  }

  // procedural navy fields: density falls off from a focus point
  const FIELDS = {
    sweep(x, y, w, h) {
      const t = x / w;
      const band = 0.5 + 0.5 * Math.sin((y / h) * Math.PI * 1.1 + t * 2.4);
      return Math.pow(t, 2.1) * (0.55 + 0.45 * band);
    },
  };

  function drawField(canvas) {
    const fn = FIELDS[canvas.dataset.ditherField];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!fn || !w || !h) return;
    const ctx = sizeCanvas(canvas, w, h, cell(canvas, 4));
    const cw = canvas.width, ch = canvas.height;
    const data = ctx.createImageData(cw, ch);
    const px = data.data;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        if (fn(x, y, cw, ch) > B8[(y & 7) * 8 + (x & 7)]) {
          const i = (y * cw + x) * 4;
          px[i] = NAVY[0]; px[i + 1] = NAVY[1]; px[i + 2] = NAVY[2]; px[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(data, 0, 0);
  }

  function renderAll() {
    document.querySelectorAll("canvas[data-dither-field]").forEach(drawField);
    document.querySelectorAll("img[data-dither]").forEach((img) => {
      if (img.complete) ditherImage(img);
      else img.addEventListener("load", () => ditherImage(img), { once: true });
    });
  }

  let t;
  let lastW = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === lastW) return; // ignore mobile url-bar height jitter
    lastW = window.innerWidth;
    clearTimeout(t); t = setTimeout(renderAll, 150);
  });

  // ---------- / search palette ----------
  function setupSearch() {
    const dlg = document.getElementById("search");
    const q = document.getElementById("search-q");
    const list = document.getElementById("search-results");
    if (!dlg || !q || !list) return;
    let index = null, sel = 0, hits = [];
    // hugo's index.json, trimmed to top-level posts and projects
    const slim = (d) => d
      .filter((e) => (e.type === "posts" || e.type === "projects") && e.permalink.split("/").filter(Boolean).length === 2)
      .map((e) => ({ t: e.title, u: e.permalink, s: e.section || "", d: e.date || "", c: (e.summary || e.content || "").slice(0, 400) }));
    const load = () => index || fetch(dlg.dataset.index).then((r) => r.json()).then((d) => (index = slim(d))).catch(() => (index = []));
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    function render() {
      const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      const src = Array.isArray(index) ? index : [];
      hits = src.filter((e) => {
        const hay = (e.t + " " + e.c + " " + e.s).toLowerCase();
        return terms.every((w) => hay.includes(w));
      }).slice(0, 12);
      sel = 0;
      list.innerHTML = hits.length
        ? hits.map((e, i) => `<li><a href="${esc(e.u)}" aria-selected="${i === sel}"><span class="sr-title">${esc(e.t)}</span><span class="sr-meta">${esc(e.s.toLowerCase())}${e.d ? " / " + esc(e.d) : ""}</span></a></li>`).join("")
        : `<li class="search-empty">no matches for "${esc(q.value)}"</li>`;
    }
    function move(d) {
      const links = list.querySelectorAll("a");
      if (!links.length) return;
      sel = (sel + d + links.length) % links.length;
      links.forEach((a, i) => a.setAttribute("aria-selected", i === sel));
      links[sel].scrollIntoView({ block: "nearest" });
    }
    async function open() {
      if (dlg.open) return;
      dlg.showModal();
      q.value = ""; q.focus();
      await load(); render();
    }
    document.querySelectorAll("[data-search-open]").forEach((b) => b.addEventListener("click", open));
    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
      if (e.key === "/" && !typing && !dlg.open) { e.preventDefault(); open(); }
    });
    q.addEventListener("input", render);
    q.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Enter") { e.preventDefault(); const a = list.querySelectorAll("a")[sel]; if (a) location.href = a.href; }
    });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  }

  // ---------- table of contents: open on desktop, smooth jumps, scroll-spy ----------
  function setupToc() {
    const toc = document.querySelector(".toc");
    if (!toc) return;
    toc.classList.add("js-toc");
    const wide = window.matchMedia("(min-width: 1100px)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { toc.open = wide.matches; };
    sync();
    wide.addEventListener("change", sync);
    const links = [...toc.querySelectorAll("a[href^='#']")];
    const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
    if (!heads.every(Boolean)) return;
    let current = null, lockUntil = 0;

    function activate(a) {
      if (a === current) return;
      current?.classList.remove("is-active");
      current?.removeAttribute("aria-current");
      a.classList.add("is-active");
      a.setAttribute("aria-current", "location");
      // open the h2 branch that holds the active entry, close the others
      const branch = a.closest(".toc-l3")?.parentElement.closest("li") || a.parentElement;
      toc.querySelectorAll("li.is-open").forEach((li) => li !== branch && li.classList.remove("is-open"));
      branch.classList.add("is-open");
      current = a;
      if (wide.matches) a.scrollIntoView({ block: "nearest" });
    }
    // active = last heading scrolled above the reading line
    function spy() {
      if (Date.now() < lockUntil) return;
      let idx = 0;
      heads.forEach((h, i) => { if (h.getBoundingClientRect().top <= 140) idx = i; });
      activate(links[idx]);
    }
    const io = new IntersectionObserver(spy, { rootMargin: "-120px 0px -55% 0px", threshold: [0, 1] });
    heads.forEach((h) => io.observe(h));
    window.addEventListener("scroll", () => { if (window.scrollY < 50 || Date.now() >= lockUntil) spy(); }, { passive: true });
    window.addEventListener("scrollend", () => { lockUntil = 0; spy(); });

    toc.addEventListener("click", (e) => {
      const a = e.target.closest("a[href^='#']");
      if (!a) return;
      e.preventDefault();
      const h = heads[links.indexOf(a)];
      // close the mobile block first so its height is gone before the target is measured
      if (!wide.matches) toc.open = false;
      activate(a);
      // hold the clicked entry while the smooth scroll passes other sections; scrollend releases it
      lockUntil = still.matches ? 0 : Date.now() + 3000;
      h.scrollIntoView({ behavior: still.matches ? "instant" : "smooth", block: "start" });
      history.pushState(null, "", a.hash);
      h.setAttribute("tabindex", "-1");
      h.focus({ preventScroll: true });
    });
    spy();
  }

  const start = () => { renderAll(); setupSearch(); setupToc(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  // webfonts can shift layout after first paint
  document.fonts?.ready.then(renderAll);
})();
