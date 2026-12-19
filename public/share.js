// The shared recipe page (/s/<token>): ticking ingredients and steps, servings, keeping the screen on,
// saving the recipe into your own box, and passing the link on. The page itself is drawn by the server.
(async () => {
  "use strict";
  // The page's words in the reader's language (public/i18n.js; the server sets the language on <html data-lang>).
  const I = window.WTi18n;
  const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
  const tr = (en, vars) => (I ? I.tr(en, vars) : fill(en, vars));
  const tn = (n, one, other, vars) => (I ? I.tn(n, one, other, vars) : fill(n === 1 ? one : other, Object.assign({ n }, vars)));
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const haptic = () => { try { navigator.vibrate?.(8); } catch {} };
  const ICON = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/><path d="M9 7.5h6"/>',
  };
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const token = (/^\/s\/([A-Za-z0-9_-]+)/.exec(location.pathname) || [])[1] || "";

  let toastTimer;
  function toast(msg) {
    const t = $("#toast"); if (!t) return;
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
  }

  // ---------- ticking ingredients and steps (for whoever is cooking from this page) ----------
  function syncUntick() { const u = $("[data-untick]"); if (u) u.hidden = !$$("input[data-ing]:checked").length && !$$("[data-step].done").length; }
  document.addEventListener("change", (e) => {
    const b = e.target.closest("input[data-ing]");
    if (b) { b.closest(".tick").classList.toggle("done", b.checked); syncUntick(); }
  });
  document.addEventListener("click", (e) => {
    const step = e.target.closest("[data-step]");
    if (step && !e.target.closest("a")) { step.classList.toggle("done"); haptic(); syncUntick(); return; }
    if (e.target.closest("[data-untick]")) {
      for (const b of $$("input[data-ing]")) { b.checked = false; b.closest(".tick").classList.remove("done"); }
      for (const li of $$("[data-step]")) li.classList.remove("done");
      syncUntick();
    }
  });

  // ---------- add to my recipes (signed in) ----------
  async function save(btn) {
    btn.disabled = true;
    try {
      const res = await fetch(`/api/s/${encodeURIComponent(token)}/save`, { method: "POST", credentials: "same-origin", headers: { "X-Lang": I ? I.lang : "en" } });
      if (res.status === 401) { location.href = `/#save=${token}&signin`; return; }
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || tr("Couldn't save it. Try again."));
      $("#saveBox").innerHTML = `<p class="sstate">${icon("check")}${esc(d.already ? tr("Already in your recipe box") : tr("Saved to your recipe box"))}</p>
        <a class="btn" href="/#recipe=${encodeURIComponent(d.recipe.id)}">${icon("book")}${esc(tr("Open in my Weekly Table"))}</a>`;
      $("#dock")?.remove(); document.body.classList.remove("docked");
      haptic(); toast(d.already ? tr("It's already in your recipe box") : tr("Saved to your recipe box"));
    } catch (e) { btn.disabled = false; toast(e.message); }
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#saveBtn, [data-save]");
    if (b) save(b);
  });

  // ---------- phones: the bottom bar appears once the first "save" button is out of sight ----------
  const dock = $("#dock"), box = $("#saveBox");
  if (dock && box && "IntersectionObserver" in window) {
    new IntersectionObserver(([en]) => {
      const show = !en.isIntersecting && en.boundingClientRect.top < 0; // scrolled past it, not while the photo fills the screen
      dock.classList.toggle("show", show); dock.setAttribute("aria-hidden", String(!show));
      document.body.classList.toggle("docked", show);
    }).observe(box);
  }

  // ---------- pass the link on ----------
  $("#passOn")?.addEventListener("click", async (e) => {
    const title = e.currentTarget.dataset.title || document.title;
    const url = location.origin + location.pathname;
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (ex) { if (ex.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); toast(tr("Link copied")); }
    catch { prompt(tr("Copy this link:"), url); }
  });

  // What follows draws words on the page: first the dictionary for the page's language.
  try { await I?.ready; } catch {}

  // ---------- amounts as shown: scaled first, then in metric if chosen (grams, ml, °C) ----------
  const RT = window.RecipeText, comma = !!(I && I.comma);
  let factorNow = () => 1, metric = false;
  function paintAmounts() {
    if (!RT) return;
    const f = factorNow();
    for (const el of $$("[data-raw]")) { const s = RT.scaleIngredient(el.dataset.raw, f); el.textContent = metric ? RT.toMetric(s, { comma }) : s; }
    for (const el of $$("[data-text]")) el.textContent = metric ? RT.metricText(el.dataset.text, { comma }) : el.dataset.text;
  }

  // ---------- measures: as written or metric (only when there is a cup, ounce, °F or inch to convert) ----------
  const viewSlot = $(".rview-slot");
  if (viewSlot && RT && ($$("[data-raw]").some((el) => RT.toMetric(el.dataset.raw) !== el.dataset.raw)
      || $$("[data-text]").some((el) => RT.metricText(el.dataset.text) !== el.dataset.text))) {
    let saved = null; try { saved = localStorage.getItem("wt-share-units"); } catch {}
    // Metric unless the visitor chose otherwise here before, or their browser is set to US English.
    metric = saved ? saved === "metric" : !/-US$/i.test(navigator.language || "");
    const drawSeg = () => {
      viewSlot.innerHTML = `<div class="rview"><div class="seg" role="group" aria-label="${esc(tr("Measures"))}"><button type="button" data-metric="0" aria-pressed="${!metric}">${esc(tr("As written"))}</button><button type="button" data-metric="1" aria-pressed="${metric}">${esc(tr("Metric"))}</button></div></div>`;
    };
    viewSlot.addEventListener("click", (e) => {
      const b = e.target.closest("[data-metric]"); if (!b) return;
      metric = b.dataset.metric === "1";
      try { localStorage.setItem("wt-share-units", metric ? "metric" : "asis"); } catch {}
      haptic(); drawSeg(); paintAmounts();
    });
    drawSeg(); paintAmounts();
  }

  // ---------- servings: amounts are scaled on screen only ----------
  const rings = $(".rings[data-scale-unit]");
  if (rings && RT) {
    const MULTS = [0.5, 1, 1.5, 2, 3, 4];
    const base = Number(rings.dataset.scaleBase) || null, unit = rings.dataset.scaleUnit || "servings";
    let n = base, mult = 1;
    const factor = () => (base ? n / base : mult);
    factorNow = factor;
    const one = (u) => (u === "loaves" ? "loaf" : u.replace(/([^s])s$/, "$1"));
    const draw = () => {
      const f = factor();
      const label = !base ? tr("{n}× the recipe", { n: RecipeText.fmtNumber(mult, "other") })
        : unit === "servings" ? tn(n, "{n} serving", "{n} servings")
        : unit ? `${n} ${n === 1 ? one(unit) : unit}` : tr("Makes {n}", { n });
      const down = base ? n <= 1 : mult <= MULTS[0], up = base ? n >= 99 : mult >= MULTS[MULTS.length - 1];
      $(".scaler-slot", rings).innerHTML = `<div class="scaler${f !== 1 ? " on" : ""}" role="group" aria-label="${esc(tr("Scale the recipe"))}">
        <button type="button" data-scale="-1" aria-label="${esc(tr("Fewer"))}"${down ? " disabled" : ""}>−</button>
        <span class="sv" aria-live="polite">${esc(label)}</span>
        <button type="button" data-scale="1" aria-label="${esc(tr("More"))}"${up ? " disabled" : ""}>+</button>
        ${f !== 1 ? `<button type="button" class="linkbtn" data-scale="0">${esc(tr("Reset"))}</button>` : ""}</div>`;
      paintAmounts();
    };
    rings.addEventListener("click", (e) => {
      const b = e.target.closest("[data-scale]"); if (!b) return;
      const dir = Number(b.dataset.scale);
      if (!dir) { n = base; mult = 1; }
      else if (base) n = Math.min(99, Math.max(1, n + dir));
      else mult = MULTS[Math.min(MULTS.length - 1, Math.max(0, MULTS.indexOf(mult) + dir))];
      haptic(); draw();
    });
    draw();
  }

  // ---------- keep the screen on while cooking ----------
  const keepSlot = $(".keep-slot");
  if (keepSlot && "wakeLock" in navigator) {
    keepSlot.innerHTML = `<label class="switch"><input type="checkbox" id="wakeT"> ${esc(tr("Keep screen on"))}</label>`;
    let lock = null;
    const setWake = async (on) => {
      try {
        if (on) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); toast(tr("The screen stays on while this page is open")); }
        else { const l = lock; lock = null; await l?.release(); }
      } catch { lock = null; $("#wakeT").checked = false; if (on) toast(tr("Couldn't keep the screen on here")); }
    };
    $("#wakeT").addEventListener("change", (e) => setWake(e.target.checked));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && $("#wakeT").checked && !lock) setWake(true); });
  }
})();
