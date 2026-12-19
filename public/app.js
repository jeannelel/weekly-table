(() => {
  "use strict";

  // ---------- helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
  // The app's words in the chosen language (public/i18n.js). The English text is the key.
  const tr = (en, vars) => WTi18n.tr(en, vars);
  const tn = (n, one, other, vars) => WTi18n.tn(n, one, other, vars);
  const upFirst = (s) => (s ? s.charAt(0).toLocaleUpperCase(WTi18n.locale) + s.slice(1) : "");
  // Dates in the chosen language. Formatters are kept, and made again once the language is loaded (boot).
  const dtfCache = new Map();
  const dateFmt = (opts) => { const k = JSON.stringify(opts); if (!dtfCache.has(k)) dtfCache.set(k, new Intl.DateTimeFormat(WTi18n.locale, opts)); return dtfCache.get(k); };
  // Weekday names, Monday first: as in a sentence ("lundi"), and short for the little day buttons ("Lun").
  let DAY_NAMES = [], DAY_SHORT = [];
  function setupDates() {
    dtfCache.clear();
    const mon = new Date(2024, 0, 1); // a Monday
    DAY_NAMES = []; DAY_SHORT = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(mon, i);
      DAY_NAMES.push(dateFmt({ weekday: "long" }).format(d));
      DAY_SHORT.push(upFirst(dateFmt({ weekday: "short" }).format(d).replace(/\.$/, "")));
    }
  }
  const SLOTS = ["breakfast", "lunch", "dinner", "snack"];
  const SLOT_ORDER = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
  const SLOT_LABEL = { breakfast: /*i18n*/ "Breakfast", lunch: /*i18n*/ "Lunch", dinner: /*i18n*/ "Dinner", snack: /*i18n*/ "Snack" };
  const slotName = (s) => tr(SLOT_LABEL[s] || SLOT_LABEL.dinner);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const phoneMQ = matchMedia("(max-width: 759px)");
  const hoverMQ = matchMedia("(hover: hover)");
  const haptic = () => { try { navigator.vibrate?.(8); } catch {} };

  function mondayOf(date) { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  setupDates();
  const shortDate = (d) => dateFmt({ day: "numeric", month: "short" }).format(d);
  // "Monday 15 Dec", as the language writes it.
  const longDay = (d) => dateFmt({ weekday: "long", day: "numeric", month: "short" }).format(d);
  function weekRangeText(monday) {
    const sunday = addDays(monday, 6), same = monday.getMonth() === sunday.getMonth();
    const f = dateFmt(same ? { day: "numeric", month: "long" } : { day: "numeric", month: "short" });
    if (f.formatRange) return f.formatRange(monday, sunday);
    return same ? `${monday.getDate()}–${f.format(sunday)}` : `${shortDate(monday)} – ${shortDate(sunday)}`;
  }
  function siteOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } }
  function titleFromUrl(url) {
    try {
      const u = new URL(url);
      const parts = u.pathname.split("/").filter(Boolean).filter((p) => !/^\d+$/.test(p) && !/^(recipes?|recipe|en|uk|us)$/i.test(p));
      let slug = parts.pop() || "";
      slug = slug.replace(/\.(html?|php|aspx?)$/i, "").replace(/[-_+]+/g, " ").replace(/\b\d{4,}\b/g, "").trim();
      if (!slug || /^\d+$/.test(slug)) return "";
      return slug.charAt(0).toUpperCase() + slug.slice(1);
    } catch { return ""; }
  }
  function recipeId(url) { let h = 5381; const s = url.trim().toLowerCase(); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return "r" + h.toString(16) + s.length.toString(16); }
  // A link as people paste it ("Look at this! https://...?utm_source=..."): the link alone, without tracking bits.
  function normalizeUrl(v) {
    v = (v || "").trim(); if (!v) return "";
    v = RecipeText.findUrl(v) || v;
    if (!/^https?:\/\//i.test(v)) v = "https://" + v;
    try { const u = new URL(v); return u.hostname.includes(".") && !/\s/.test(v) ? RecipeText.cleanUrl(u.toString()) : null; } catch { return null; }
  }
  const looksLikeUrl = (v) => !!RecipeText.findUrl(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(v.trim());
  // The recipe already in the box for a link, even if it was saved with a slightly different link.
  function findRecipe(url) {
    if (!url) return null;
    const id = recipeId(url), key = RecipeText.urlKey(url);
    return recipes.find((r) => r.id === id) || recipes.find((r) => r.url && RecipeText.urlKey(r.url) === key) || null;
  }
  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  // A translated sentence with bits of markup in it: htmlFill(tr("Signed in as {name}"), { name: "<strong>…</strong>" }).
  // The sentence is escaped, the {placeholders} are filled with markup that is already safe.
  const htmlFill = (text, html) => WTi18n.fill(esc(text), html);
  function newId() { return "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  // Same as dishKeyOf in server.js: a rating belongs to the dish, so it follows it from week to week.
  const normTitle = (t) => String(t || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 120);
  const dishKey = (x) => (x.url ? recipeId(x.url) : "t:" + normTitle(x.title));
  const initial = (s) => (String(s || "").trim()[0] || "?").toUpperCase();
  const HUES = [340, 200, 24, 268, 150, 300, 45, 182];
  const hueOf = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
  const store = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  // Only touch the page when something really changed, so nothing flickers or re-animates.
  const setHTML = (el, html) => { if (el._html !== html) { el.innerHTML = html; el._html = html; } };

  // ---------- icons ----------
  const ICONS = {
    grip: '<circle cx="9" cy="6.5" r=".9"/><circle cx="15" cy="6.5" r=".9"/><circle cx="9" cy="12" r=".9"/><circle cx="15" cy="12" r=".9"/><circle cx="9" cy="17.5" r=".9"/><circle cx="15" cy="17.5" r=".9"/>',
    camera: '<path d="M4 8.6A2.6 2.6 0 0 1 6.6 6h1.6l1.5-2.2h4.6L15.8 6h1.6A2.6 2.6 0 0 1 20 8.6v8.2a2.6 2.6 0 0 1-2.6 2.6H6.6A2.6 2.6 0 0 1 4 16.8z"/><circle cx="12" cy="12.6" r="3.4"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    calplus: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
    book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/><path d="M9 7.5h6"/>',
    cart: '<path d="M3 4h2l2.4 10.2a1.5 1.5 0 0 0 1.5 1.1h7.7a1.5 1.5 0 0 0 1.4-1l2-6.3H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15.8 14.6c2.3.1 4 1.6 4.6 4.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    right: '<path d="M9 6l6 6-6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
    fork: '<path d="M7 3v7a2 2 0 0 0 4 0V3M9 3v18"/><path d="M17 21V3c-2 1.5-3 4-3 7 0 2 1 3.5 3 3.5"/>',
    share: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
    logout: '<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
    key: '<circle cx="7.5" cy="15.5" r="4"/><path d="M10.4 12.6L20 3M16.5 6.5l3 3M13.8 9.2l2 2"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
    open: '<path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z"/><path d="M12 6v13.5"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5s1.2-6.1 3.5-8.5z"/>',
  };
  const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  const INK = "#231A2B";
  function face(v) {
    const fill = v === 1 ? "#8BD99B" : v === 0 ? "#FFD465" : "#FF9FBA";
    let feat;
    if (v === 1) {
      feat = `<circle cx="8.6" cy="18.4" r="2.1" fill="#FF7FA3" opacity=".45"/><circle cx="23.4" cy="18.4" r="2.1" fill="#FF7FA3" opacity=".45"/>`
        + `<path d="M9.6 14.4q1.7-2.4 3.4 0M19 14.4q1.7-2.4 3.4 0" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>`
        + `<path d="M10.4 18.2Q16 26 21.6 18.2z" fill="${INK}"/><ellipse cx="16" cy="20.9" rx="2.7" ry="1.3" fill="#FF7A9A"/>`;
    } else if (v === 0) {
      feat = `<circle cx="11.4" cy="13.6" r="1.8" fill="${INK}"/><circle cx="20.6" cy="13.6" r="1.8" fill="${INK}"/>`
        + `<path d="M11.6 20.6h8.8" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`;
    } else {
      feat = `<path d="M9.6 12l3.4 1.8-3.4 1.8M22.4 12L19 13.8l3.4 1.8" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="M10.2 21.6q1.45-1.7 2.9 0t2.9 0 2.9 0 2.9 0" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    return `<svg class="face" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="${fill}"/>${feat}</svg>`;
  }
  const PLATE = `<svg class="plate" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="50" r="27" fill="#FFF" stroke="#D2E4D8" stroke-width="2"/><circle cx="48" cy="50" r="18.5" fill="#EEF6F1"/><path d="M40.5 47.5q7.5 7.5 15 0" stroke="#8BD99B" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M8 26v12a4 4 0 0 0 8 0V26M12 26v50" stroke="#E2245E" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M88 76V26c-5 3.5-7 9.5-7 15.5 0 4 2.5 6.5 7 6.5" stroke="#E2245E" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function hydrate(root = document) {
    for (const el of $$("[data-icon]", root)) el.outerHTML = icon(el.dataset.icon);
    for (const el of $$("span[data-face]", root)) el.outerHTML = face(Number(el.dataset.face));
  }

  // Pictures fade in once, and never again when a list is redrawn.
  const loadedImgs = new Set();
  document.addEventListener("load", (e) => {
    const t = e.target;
    if (t.tagName === "IMG" && t.classList.contains("fade")) { t.classList.add("loaded"); loadedImgs.add(t.getAttribute("src")); }
  }, true);
  document.addEventListener("error", (e) => { const t = e.target; if (t.tagName === "IMG" && t.classList.contains("fade")) t.style.visibility = "hidden"; }, true);
  const imgTag = (src, lazy = true) => `<img class="fade${loadedImgs.has(src) ? " loaded" : ""}" src="${esc(src)}" alt="" ${lazy ? 'loading="lazy" ' : ""}decoding="async" draggable="false">`;
  const ph = (seed) => `<div class="ph" style="--h:${hueOf(seed)}">${icon("fork")}</div>`;

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, action) {
    const t = $("#toast");
    const host = $$("dialog[open]").at(-1) || document.body;
    if (t.parentNode !== host) host.appendChild(t);
    t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button">${esc(action.label)}</button>` : "");
    if (action) t.querySelector("button").onclick = () => { hideToast(); action.run(); };
    t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, action ? 6500 : 2600);
  }
  const hideToast = () => $("#toast").classList.remove("show");

  // ---------- talking to the server ----------
  let writing = 0;
  async function call(method, path, body) {
    if (method !== "GET") writing++;
    let res;
    // X-Lang: the server writes its messages in the same language.
    const headers = { "X-Lang": WTi18n.lang, ...(body ? { "Content-Type": "application/json" } : {}) };
    try { res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" }); }
    finally { if (method !== "GET") setTimeout(() => writing--, 400); }
    let data = {}; try { data = await res.json(); } catch {}
    if (res.status === 401 && user) { user = null; showSignedOut(); }
    if (!res.ok) { const e = new Error(data.error || tr("Something went wrong. Please try again.")); e.status = res.status; throw e; }
    return data;
  }

  // ---------- state ----------
  let user = null, kids = [];
  let weekStart = mondayOf(new Date());
  let meals = [], recipes = [], shared = [], ratings = {};
  let loadingWeek = true, loadedRecipes = false;
  let view = "week", scope = "mine", boxFilter = "all";
  const weekCache = new Map();
  const curIso = () => isoDate(weekStart);
  const isThisWeek = () => curIso() === isoDate(mondayOf(new Date()));
  const todayIndex = () => (isThisWeek() ? (new Date().getDay() + 6) % 7 : -1);
  const bySlot = (a, b) => (SLOT_ORDER[a.slot] ?? 9) - (SLOT_ORDER[b.slot] ?? 9) || (a.createdAt || 0) - (b.createdAt || 0);
  const mealsOn = (i) => meals.filter((m) => m.dayIndex === i).sort(bySlot);
  const mealBody = (m) => ({ title: m.title, url: m.url || "", site: m.site || "", week: m.week, dayIndex: m.dayIndex, slot: m.slot, notes: m.notes || "", cooked: !!m.cooked, createdAt: m.createdAt || Date.now() });

  async function loadWeek() {
    const wk = curIso();
    try {
      const d = await call("GET", `/api/meals?week=${wk}`);
      weekCache.set(wk, d.meals);
      if (curIso() !== wk) return;
      meals = d.meals; loadingWeek = false;
    } catch (e) {
      console.error(e);
      if (curIso() !== wk) return;
      loadingWeek = false; toast(tr("Couldn't load this week. Check your connection."));
    }
    renderWeek(); if (view === "shop") renderShop();
    prefetch(addDays(weekStart, 7)); prefetch(addDays(weekStart, -7));
  }
  async function prefetch(d) {
    const wk = isoDate(d); if (weekCache.has(wk)) return;
    try { weekCache.set(wk, (await call("GET", `/api/meals?week=${wk}`)).meals); } catch {}
  }
  async function loadRecipes() {
    try { recipes = (await call("GET", "/api/recipes")).recipes; loadedRecipes = true; } catch (e) { console.error(e); }
    renderRecipes(); renderWeek(); if (view === "shop") renderShop();
    openPending();
  }
  async function loadShared() {
    try { shared = (await call("GET", "/api/shared")).recipes.filter((r) => !r.mine); } catch (e) { console.error(e); }
    renderRecipes();
  }
  async function loadRatings() {
    try {
      const next = {};
      for (const r of (await call("GET", "/api/ratings")).ratings) (next[r.dishKey] ||= {})[r.kidId] = r.rating;
      ratings = next;
    } catch (e) { console.error(e); }
    refreshAll();
  }
  function refreshAll() { renderWeek(); renderRecipes(); if (detail.open) renderDetailKids(); }

  // ---------- kids & ratings ----------
  const FACES = [
    { v: 1, cls: "love", label: /*i18n*/ "Loves it" },
    { v: 0, cls: "ok", label: /*i18n*/ "It's OK" },
    { v: -1, cls: "no", label: /*i18n*/ "Not a fan" },
  ];
  const faceOf = (v) => FACES.find((f) => f.v === v);
  const raters = () => (kids.length ? kids : [{ id: "_", name: tr("The kids") }]);
  function ratingsFor(key) { const r = ratings[key] || {}; return raters().filter((k) => k.id in r).map((k) => ({ kid: k, v: r[k.id] })); }
  const allRated = (key) => ratingsFor(key).length === raters().length;
  function verdict(key) {
    const rs = ratingsFor(key);
    if (!rs.length) return "new";
    if (rs.some((x) => x.v === -1)) return "nope";
    return rs.some((x) => x.v === 1) ? "fav" : "ok";
  }
  const favScore = (key) => ratingsFor(key).reduce((s, x) => s + (x.v === 1 ? 2 : x.v === 0 ? 0.5 : -3), 0);
  function facesMini(key) {
    const rs = ratingsFor(key); if (!rs.length) return "";
    return `<span class="fms">${rs.map(({ kid, v }) => `<span class="fm" title="${esc(tr("{name}: {rating}", { name: kid.name, rating: tr(faceOf(v).label) }))}">${face(v)}${kids.length > 1 ? `<b>${esc(initial(kid.name))}</b>` : ""}</span>`).join("")}</span>`;
  }
  function faceButtons(key, kid, cur) {
    return `<div class="faces${cur !== undefined ? " rated" : ""}" role="group" aria-label="${esc(kid.name)}">${FACES.map((f) =>
      `<button type="button" class="face-btn ${f.cls}" aria-pressed="${cur === f.v}" data-face="${f.v}" data-kid="${esc(kid.id)}" data-key="${esc(key)}">${face(f.v)}<span>${esc(tr(f.label))}</span></button>`).join("")}</div>`;
  }
  function kidRows(key) {
    const r = ratings[key] || {};
    return raters().map((k) => `<div class="kid">${k.id === "_" ? "" : `<span class="who2"><span class="kav" style="--h:${hueOf(k.id)}" aria-hidden="true">${esc(initial(k.name))}</span>${esc(k.name)}</span>`}${faceButtons(key, k, r[k.id])}</div>`).join("");
  }
  async function setRating(key, kidId, v, title) {
    const cur = ratings[key]?.[kidId];
    const next = cur === v ? null : v; // tapping the chosen face again clears it
    ratings[key] = { ...(ratings[key] || {}) };
    if (next === null) delete ratings[key][kidId]; else ratings[key][kidId] = next;
    haptic();
    refreshAll();
    if (next !== null) for (const b of $$(`.face-btn[data-key="${CSS.escape(key)}"][data-kid="${CSS.escape(kidId)}"][data-face="${v}"]`)) b.classList.add("bounce");
    try { await call("PUT", "/api/ratings", { dishKey: key, kidId, rating: next, title }); }
    catch (e) { console.error(e); toast(e.message || tr("Couldn't save that. Try again.")); loadRatings(); }
  }

  // ---------- views ----------
  const VIEWS = ["week", "recipes", "shop", "family"];
  function route() {
    let h = location.hash.slice(1);
    if (h === "shared" || h === "everyone") { scope = "everyone"; h = "recipes"; }
    // #recipe=<id> (from a shared recipe page): the recipe box, with that recipe open.
    const rm = /^recipe=([A-Za-z0-9_-]{1,64})$/.exec(h);
    if (rm) { openWhenLoaded = rm[1]; h = "recipes"; history.replaceState(null, "", location.pathname + "#recipes"); }
    setView(VIEWS.includes(h) ? h : "week");
    openPending();
  }
  let openWhenLoaded = "";
  function openPending() {
    if (!openWhenLoaded || !user || !loadedRecipes) return;
    const id = openWhenLoaded;
    if (!recipes.some((r) => r.id === id)) { if (recipes.length) openWhenLoaded = ""; return; }
    openWhenLoaded = "";
    openDetail({ kind: "mine", id });
  }
  function setView(v) {
    const apply = () => {
      const changed = view !== v;
      view = v;
      for (const s of $$("[data-view]")) s.hidden = s.dataset.view !== v;
      for (const a of $$("[data-nav]")) { if (a.dataset.nav === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
      if (v === "recipes") renderRecipes(true);
      if (v === "shop") renderShop(true);
      if (v === "family") renderFamily();
      if (v === "week") renderWeek();
      if (changed) window.scrollTo(0, 0);
    };
    if (user && view !== v && document.startViewTransition && !reduced.matches && document.visibilityState === "visible") document.startViewTransition(apply).ready.catch(() => {});
    else apply();
  }
  window.addEventListener("hashchange", route);

  // ---------- week ----------
  function boxFor(m) {
    if (m.url) return findRecipe(m.url);
    const t = normTitle(m.title);
    return recipes.find((r) => !r.url && normTitle(r.title) === t) || null;
  }
  const imgSrc = (r) => (r.ownerId ? `/api/shared/${encodeURIComponent(r.ownerId)}/${encodeURIComponent(r.id)}/image` : `/api/recipes/${encodeURIComponent(r.id)}/image`) + `?v=${encodeURIComponent((r.imageUrl || "").slice(-24))}`;
  const picFor = (r, seed, lazy = true) => (r?.hasImage ? imgTag(imgSrc(r), lazy) : ph(seed));

  function renderWeek() {
    if (!user) return;
    renderWeekHead(); renderStrip(); renderTonight(); renderTip(); renderEmptyWeek(); renderDays();
  }
  function renderWeekHead() {
    const diff = Math.round((weekStart - mondayOf(new Date())) / 864e5 / 7);
    $("#weekLabel").textContent = diff === 0 ? tr("This week") : diff === 1 ? tr("Next week") : diff === -1 ? tr("Last week") : tr("Week of");
    $("#weekRange").textContent = weekRangeText(weekStart);
    $("#todayBtn").hidden = diff === 0;
    const n = meals.length, cooked = meals.filter((m) => m.cooked).length;
    $("#weekMeta").hidden = loadingWeek || n === 0;
    $("#weekCount").textContent = `${tn(n, "{n} meal planned", "{n} meals planned")} · ${tn(cooked, "{n} cooked", "{n} cooked")}`;
    $("#weekProg").style.width = n ? `${Math.round((cooked / n) * 100)}%` : "0";
  }
  function renderStrip() {
    const ti = todayIndex();
    let html = "";
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i), ms = mealsOn(i);
      const dots = ms.slice(0, 3).map((m) => `<i class="${m.cooked ? "on" : "planned"}"></i>`).join("");
      html += `<button type="button" data-jump="${i}" class="${i === ti ? "today" : ""}${i === activeDay ? " active" : ""}" aria-label="${esc(`${longDay(d)}, ${tn(ms.length, "{n} meal", "{n} meals")}`)}"><span class="dn">${esc(DAY_SHORT[i])}</span><span class="dd">${d.getDate()}</span><span class="dots">${dots}</span></button>`;
    }
    setHTML($("#strip"), html);
  }
  let tonightKey = "";
  // The card keeps asking until every kid has a face, and stays a moment after the last tap so it can be seen.
  let tonightHold = { id: "", until: 0 };
  function renderTonight() {
    const el = $("#tonight");
    const ti = todayIndex();
    if (ti < 0 || loadingWeek || !meals.length) { setHTML(el, ""); tonightKey = ""; return; }
    const todays = mealsOn(ti);
    const held = tonightHold.until > Date.now() ? todays.find((m) => m.id === tonightHold.id && m.cooked) : null;
    let pick = held || todays.find((m) => !m.cooked) || todays.find((m) => m.cooked && !allRated(dishKey(m)));
    let label = "", tomorrow = false;
    if (pick) label = pick.slot === "dinner" ? tr("Tonight") : tr("Today · {meal}", { meal: slotName(pick.slot) });
    else if (todays.length && ti < 6 && mealsOn(ti + 1).length) { pick = mealsOn(ti + 1)[0]; tomorrow = true; label = tr("Tomorrow · {meal}", { meal: slotName(pick.slot) }); }
    const key = pick ? `${pick.id}|${pick.cooked}` : todays.length ? "done" : "empty";
    const enter = key !== tonightKey; tonightKey = key;
    if (pick) {
      const r = boxFor(pick), k = dishKey(pick);
      const facts = r?.copyText ? parseCopy(r.copyText).facts : [];
      const time = facts.find((f) => /total/i.test(f.k)) || facts.find((f) => /cook/i.test(f.k));
      const meta = [pick.url ? esc(pick.site || siteOf(pick.url)) : esc(tr("Your own recipe")), time ? `${esc(factLabel(time.k))} ${esc(durText(time.v))}` : ""].filter(Boolean).join(" · ");
      const askKids = pick.cooked && (held || !allRated(k)) && !tomorrow;
      setHTML(el, `<article class="tonight${r?.hasImage ? "" : " nopic"}${enter ? " enter" : ""}">
        ${r?.hasImage ? `<div class="tpic" data-open-meal="${esc(pick.id)}">${imgTag(imgSrc(r), false)}</div>` : `<span class="deco" aria-hidden="true">${PLATE}</span>`}
        <div class="tbody">
          <p class="eyebrow">${esc(label)}</p>
          <h2 class="ttitle" data-open-meal="${esc(pick.id)}">${esc(pick.title)}</h2>
          <div class="tmeta">${meta}</div>
          ${askKids
            ? `<div class="tkids" data-tmeal="${esc(pick.id)}"><span class="q">${esc(tr("How did it go? Tap a face."))}</span>${kidRows(k)}</div>`
            : `<div class="tacts">
                <button type="button" class="btn primary" data-open-meal="${esc(pick.id)}">${icon("open")}${esc(r?.copyText ? tr("Open recipe") : tr("Open"))}</button>
                ${tomorrow ? "" : `<button type="button" class="btn${pick.cooked ? " herb" : ""}" data-cook="${esc(pick.id)}" aria-pressed="${!!pick.cooked}">${icon("check")}${esc(pick.cooked ? tr("Cooked") : tr("Mark as cooked"))}</button>`}
              </div>`}
        </div>
      </article>`);
      return;
    }
    if (todays.length) { setHTML(el, ""); return; }
    const sugs = suggestions(8);
    setHTML(el, `<article class="tonight empty${enter ? " enter" : ""}"><div class="tbody">
      <p class="eyebrow">${esc(tr("Tonight"))}</p>
      <h2 class="ttitle">${esc(tr("Nothing planned for tonight yet"))}</h2>
      <p class="tmeta">${esc(sugs.length ? tr("Tap a favourite to put it on tonight's table, or plan something new.") : tr("Plan something new, or paste a link from any recipe site."))}</p>
      ${sugs.length ? `<div class="sugs">${sugs.map((r) => sugCard(r, ti)).join("")}</div>` : ""}
      <div class="tacts"><button type="button" class="btn primary sm" data-add="${ti}" data-slot="dinner">${icon("plus")}${esc(tr("Plan tonight"))}</button></div>
    </div></article>`);
  }
  function suggestions(n) {
    const weekKeys = new Set(meals.map(dishKey));
    return recipes.filter((r) => verdict(dishKey(r)) !== "nope" && !weekKeys.has(dishKey(r)))
      .sort((a, b) => favScore(dishKey(b)) - favScore(dishKey(a)) || (a.lastPlanned || 0) - (b.lastPlanned || 0))
      .slice(0, n);
  }
  function sugCard(r, dayIndex) {
    const fav = verdict(dishKey(r)) === "fav";
    return `<button type="button" class="sug" data-quick="${esc(r.id)}" data-day="${dayIndex}" aria-label="${esc(tr("Plan {title} for {day}", { title: r.title, day: DAY_NAMES[dayIndex] }))}"><span class="sp">${picFor(r, r.title)}</span><span class="st">${esc(r.title)}${fav ? `<small>${esc(tr("Kid favourite"))}</small>` : ""}</span></button>`;
  }
  function renderTip() { $("#kidsTip").hidden = !!kids.length || recall("wt-kids-tip") === "hidden" || !meals.length; }
  $("#tipX").addEventListener("click", () => { store("wt-kids-tip", "hidden"); renderTip(); });
  function renderEmptyWeek() {
    const el = $("#emptyWeek");
    if (loadingWeek || meals.length) { setHTML(el, ""); return; }
    const target = Math.max(0, todayIndex());
    const sugs = suggestions(8);
    setHTML(el, `<div class="emptyweek">${PLATE}
      <h2>${esc(isThisWeek() ? tr("Plan this week") : tr("Plan the week"))}</h2>
      <p>${esc(sugs.length ? tr("Tap a favourite to put it on the table, or add something new.") : tr("Paste a link from any recipe site, or type the name of a meal you know by heart."))}</p>
      ${sugs.length ? `<div class="sugs" style="justify-content:${sugs.length < 4 ? "center" : "flex-start"};margin-bottom:18px">${sugs.map((r) => sugCard(r, target)).join("")}</div>` : ""}
      <button type="button" class="btn primary lg" data-act="add">${icon("plus")}${esc(tr("Add a meal"))}</button>
    </div>`);
  }
  function renderDays() {
    const ti = todayIndex();
    let html = "";
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i), ms = mealsOn(i);
      const empty = !ms.length && !loadingWeek;
      const sub = i === ti ? tr("Today") : i === ti + 1 && ti >= 0 ? tr("Tomorrow") : shortDate(d);
      html += `<section class="day${i === ti ? " today" : ""}${empty ? " empty" : ""}" data-day="${i}" id="day-${i}" aria-label="${esc(upFirst(DAY_NAMES[i]))}">
        <header class="dhead"><span class="dnum">${d.getDate()}</span><span class="dname">${esc(upFirst(DAY_NAMES[i]))}<small>${esc(sub)}</small></span></header>
        <div class="dmeals">${loadingWeek && !ms.length ? `<div class="meal sk skel"></div>` : ms.map(mealCard).join("")}</div>
        <button type="button" class="dadd" data-add="${i}" aria-label="${esc(tr("Add a meal on {day}", { day: DAY_NAMES[i] }))}">${icon("plus")}<span>${esc(empty ? tr("Plan something") : tr("Add"))}</span></button>
      </section>`;
    }
    setHTML($("#days"), html);
    observeDays();
  }
  function mealCard(m) {
    const r = boxFor(m), key = dishKey(m), rated = ratingsFor(key).length, slot = SLOTS.includes(m.slot) ? m.slot : "dinner";
    const done = esc(m.cooked ? tr("Cooked") : tr("Mark as cooked"));
    return `<article class="meal${m.cooked ? " cooked" : ""}" data-meal="${esc(m.id)}" tabindex="0" aria-label="${esc(m.cooked ? tr("{title}, {meal}, cooked", { title: m.title, meal: slotName(slot) }) : tr("{title}, {meal}", { title: m.title, meal: slotName(slot) }))}">
      <div class="mimg">${picFor(r, m.title)}</div>
      <div class="mbody">
        <span class="mslot ${slot}">${esc(slotName(slot))}</span>
        <h3 class="mtitle">${esc(m.title)}</h3>
        ${rated ? `<div class="mfoot">${facesMini(key)}</div>` : m.cooked ? `<div class="mfoot"><span class="ask">${esc(tr("How did the kids like it?"))}</span></div>` : ""}
      </div>
      <button type="button" class="check${m.cooked ? " on" : ""}" data-cook="${esc(m.id)}" aria-pressed="${!!m.cooked}" aria-label="${done}" title="${done}">${icon("check")}</button>
    </article>`;
  }

  // Which day is in view (phones): highlight it in the strip.
  let activeDay = -1, dayObserver = null;
  function observeDays() {
    dayObserver?.disconnect();
    if (!("IntersectionObserver" in window)) return;
    dayObserver = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { activeDay = Number(e.target.dataset.day); for (const b of $$("#strip button")) b.classList.toggle("active", Number(b.dataset.jump) === activeDay); }
    }, { rootMargin: "-40% 0px -55% 0px" });
    for (const d of $$("#days .day")) dayObserver.observe(d);
  }

  async function toggleCooked(id) {
    const m = meals.find((x) => x.id === id); if (!m) return;
    const next = !m.cooked;
    m.cooked = next; haptic();
    renderWeek(); if (detail.open) renderDetail();
    if (next) for (const b of $$(`.check[data-cook="${CSS.escape(id)}"]`)) b.classList.add("pop");
    try { await call("PATCH", `/api/meals/${id}`, { cooked: next }); }
    catch (e) { console.error(e); m.cooked = !next; renderWeek(); if (detail.open) renderDetail(); toast(tr("Couldn't update. Try again.")); return; }
    if (next && !ratingsFor(dishKey(m)).length) {
      if (detail.open && sheetCtx?.mealId === id) flashKids();
      else if (!$(`#tonight [data-key="${CSS.escape(dishKey(m))}"]`)) toast(tr("Cooked! Did the kids like it?"), { label: tr("Rate it"), run: () => openDetail({ kind: "meal", mealId: id }, true) });
    }
  }
  async function moveMeal(id, dayIndex, from, undoing = false) {
    const m = meals.find((x) => x.id === id); if (!m || m.dayIndex === dayIndex) return;
    const prev = m.dayIndex; m.dayIndex = dayIndex;
    renderWeek(); flipFrom(id, from);
    if (detail.open) renderDetail();
    try {
      await call("PATCH", `/api/meals/${id}`, { dayIndex });
      if (undoing) toast(tr("Back on {day}", { day: DAY_NAMES[dayIndex] }));
      else toast(tr("Moved to {day}", { day: DAY_NAMES[dayIndex] }), { label: tr("Undo"), run: () => moveMeal(id, prev, null, true) });
    } catch (e) { console.error(e); m.dayIndex = prev; renderWeek(); toast(tr("Couldn't move it. Try again.")); }
  }
  function flipFrom(id, from) {
    if (!from || reduced.matches) return;
    const el = $(`#days .meal[data-meal="${CSS.escape(id)}"]`); if (!el) return;
    const to = el.getBoundingClientRect();
    const dx = from.left - to.left, dy = from.top - to.top, s = from.width / to.width;
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, boxShadow: "0 30px 70px -20px rgba(35,26,43,.38)" }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
  async function deleteMeal(m) {
    const i = meals.indexOf(m); if (i < 0) return;
    meals.splice(i, 1); renderWeek(); if (view === "shop") renderShop();
    try {
      await call("DELETE", `/api/meals/${m.id}`);
      toast(tr("Removed from {day}", { day: DAY_NAMES[m.dayIndex] }), { label: tr("Undo"), run: async () => {
        try { await call("PUT", `/api/meals/${m.id}`, mealBody(m)); if (m.week === curIso()) meals.push(m); renderWeek(); if (view === "shop") renderShop(); } catch (e) { toast(e.message); }
      } });
    } catch (e) { console.error(e); meals.splice(i, 0, m); renderWeek(); toast(tr("Couldn't remove it. Try again.")); }
  }
  async function quickPlan(r, dayIndex, slot = "dinner") {
    const m = { id: newId(), title: r.title, url: r.url || "", site: r.url ? (r.site || siteOf(r.url)) : "", week: curIso(), dayIndex, slot, notes: "", cooked: false, createdAt: Date.now() };
    meals.push(m); haptic(); renderWeek();
    try {
      await call("PUT", `/api/meals/${m.id}`, mealBody(m));
      await call("PUT", `/api/recipes/${r.id}`, { ...r, lastPlanned: Date.now(), timesPlanned: (r.timesPlanned || 0) + 1 });
      r.lastPlanned = Date.now(); r.timesPlanned = (r.timesPlanned || 0) + 1;
      const msg = dayIndex === todayIndex() && slot === "dinner" ? tr("Added to tonight") : tr("Added to {day}", { day: DAY_NAMES[dayIndex] });
      toast(msg, { label: tr("Undo"), run: () => deleteMeal(m) });
    } catch (e) { console.error(e); meals.splice(meals.indexOf(m), 1); renderWeek(); toast(e.message); }
  }

  const goWeek = (d, dir) => {
    const apply = () => {
      weekStart = d;
      const c = weekCache.get(curIso());
      meals = c || []; loadingWeek = !c; activeDay = -1;
      renderWeek(); if (view === "shop") renderShop(true);
    };
    if (document.startViewTransition && !reduced.matches && view === "week" && document.visibilityState === "visible") {
      document.documentElement.dataset.dir = dir < 0 ? "prev" : "next";
      const vt = document.startViewTransition(apply); vt.ready.catch(() => {}); vt.finished.catch(() => {}).finally(() => { delete document.documentElement.dataset.dir; });
    } else apply();
    loadWeek();
  };
  $("#prevWeek").addEventListener("click", () => goWeek(addDays(weekStart, -7), -1));
  $("#nextWeek").addEventListener("click", () => goWeek(addDays(weekStart, 7), 1));
  $("#todayBtn").addEventListener("click", () => { const t = mondayOf(new Date()); goWeek(t, t < weekStart ? -1 : 1); });

  // ---------- drag a meal to another day (mouse: drag; touch: press and hold) ----------
  const drag = { card: null, id: null, sx: 0, sy: 0, x: 0, y: 0, pid: null, type: "", active: false, timer: 0, armTimer: 0, clone: null, offX: 0, offY: 0, over: null, raf: 0 };
  const daysEl = $("#days");
  daysEl.addEventListener("pointerdown", (e) => {
    const card = e.target.closest(".meal:not(.sk)");
    if (!card || e.button > 0 || e.target.closest(".check") || drag.card) return;
    Object.assign(drag, { card, id: card.dataset.meal, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, pid: e.pointerId, type: e.pointerType, active: false });
    if (e.pointerType !== "mouse") {
      drag.armTimer = setTimeout(() => card.classList.add("arming"), 140);
      drag.timer = setTimeout(startDrag, 380);
    }
    window.addEventListener("pointermove", onDragMove, { passive: false });
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragCancel);
  });
  document.addEventListener("touchmove", (e) => { if (drag.active) e.preventDefault(); }, { passive: false });
  daysEl.addEventListener("contextmenu", (e) => { if (drag.card && drag.type !== "mouse") e.preventDefault(); });
  function onDragMove(e) {
    if (e.pointerId !== drag.pid) return;
    drag.x = e.clientX; drag.y = e.clientY;
    const dist = Math.hypot(drag.x - drag.sx, drag.y - drag.sy);
    if (!drag.active) {
      if (drag.type === "mouse") { if (dist > 6) startDrag(); else return; }
      else { if (dist > 10) resetDrag(); return; }
    }
    e.preventDefault();
    placeClone(); hitTest();
  }
  function startDrag() {
    if (!drag.card) return;
    clearTimeout(drag.timer); clearTimeout(drag.armTimer);
    drag.card.classList.remove("arming");
    drag.active = true; haptic();
    const r = drag.card.getBoundingClientRect();
    drag.offX = drag.sx - r.left; drag.offY = drag.sy - r.top;
    const c = drag.card.cloneNode(true);
    c.classList.add("dragclone"); c.removeAttribute("id");
    c.style.width = `${r.width}px`; c.style.height = `${r.height}px`;
    document.body.appendChild(c); drag.clone = c;
    drag.card.classList.add("ghosted");
    document.body.classList.add("dragging");
    placeClone(true);
    autoScroll();
  }
  function placeClone(first) {
    if (!drag.clone) return;
    const t = `translate(${drag.x - drag.offX}px, ${drag.y - drag.offY}px) rotate(${first ? 0 : 2}deg) scale(${first ? 1 : 1.04})`;
    if (first && !reduced.matches) {
      drag.clone.style.transform = `translate(${drag.x - drag.offX}px, ${drag.y - drag.offY}px)`;
      drag.clone.animate([{ transform: drag.clone.style.transform }, { transform: `translate(${drag.x - drag.offX}px, ${drag.y - drag.offY}px) rotate(2deg) scale(1.04)` }], { duration: 160, easing: "ease-out" });
    }
    drag.clone.style.transform = t.replace(/rotate\(0deg\) scale\(1\)/, "rotate(2deg) scale(1.04)");
  }
  function hitTest() {
    const el = document.elementFromPoint(drag.x, drag.y);
    const day = el?.closest?.("#days .day") || null;
    if (day !== drag.over) { drag.over?.classList.remove("drop"); day?.classList.add("drop"); drag.over = day; }
  }
  function autoScroll() {
    cancelAnimationFrame(drag.raf);
    const step = () => {
      if (!drag.active) return;
      const edge = 90, bottomEdge = innerHeight - (phoneMQ.matches || innerWidth < 900 ? 150 : 90);
      let v = 0;
      if (drag.y < edge) v = -Math.ceil((edge - drag.y) / 6);
      else if (drag.y > bottomEdge) v = Math.ceil((drag.y - bottomEdge) / 6);
      if (v) { window.scrollBy(0, v); hitTest(); }
      drag.raf = requestAnimationFrame(step);
    };
    drag.raf = requestAnimationFrame(step);
  }
  function onDragEnd(e) {
    if (e.pointerId !== drag.pid) return;
    if (!drag.active) return resetDrag();
    const day = drag.over, id = drag.id, card = drag.card, clone = drag.clone;
    const from = clone.getBoundingClientRect();
    swallowClick();
    const target = day ? Number(day.dataset.day) : null;
    const m = meals.find((x) => x.id === id);
    if (m && target !== null && target !== m.dayIndex) {
      clone.remove(); drag.clone = null;
      resetDrag();
      moveMeal(id, target, from);
    } else {
      const to = card.getBoundingClientRect();
      if (reduced.matches) { clone.remove(); drag.clone = null; resetDrag(); return; }
      clone.animate([{ transform: clone.style.transform }, { transform: `translate(${to.left}px, ${to.top}px)` }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.finally(() => { clone.remove(); });
      drag.clone = null;
      setTimeout(() => card.classList.remove("ghosted"), 200);
      resetDrag(true);
    }
  }
  function onDragCancel(e) { if (e.pointerId === drag.pid) { drag.clone?.remove(); drag.clone = null; resetDrag(); } }
  function resetDrag(keepGhost) {
    clearTimeout(drag.timer); clearTimeout(drag.armTimer); cancelAnimationFrame(drag.raf);
    drag.card?.classList.remove("arming");
    if (!keepGhost) drag.card?.classList.remove("ghosted");
    drag.over?.classList.remove("drop");
    document.body.classList.remove("dragging");
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragCancel);
    Object.assign(drag, { card: null, id: null, active: false, over: null, pid: null });
  }
  function swallowClick() {
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener("click", stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 60);
  }

  // ---------- sheets ----------
  let openSheets = 0;
  function openSheet(d) {
    if (d.open && d.dataset.state !== "closing") return;
    if (!d.open) { d.showModal(); openSheets++; document.documentElement.style.overflow = "hidden"; }
    d.dataset.state = "";
    const panel = $(".panel", d); panel.style.transform = "";
    requestAnimationFrame(() => requestAnimationFrame(() => { d.dataset.state = "open"; }));
  }
  // A sheet can ask before it closes (d.beforeClose, e.g. "leave without saving?"); force skips that.
  async function closeSheet(d, force = false) {
    if (!force && d.beforeClose && d.open && d.dataset.state !== "closing" && !(await d.beforeClose())) { $(".panel", d).style.transform = ""; return false; }
    return new Promise((resolve) => {
      if (!d.open || d.dataset.state === "closing") return resolve();
      d.dataset.state = "closing";
      const panel = $(".panel", d); panel.style.transform = "";
      let done = false;
      const fin = () => {
        if (done) return; done = true;
        if (d.dataset.state === "closing") { d.close(); d.dataset.state = ""; }
        openSheets = Math.max(0, $$("dialog.sheet[open]").length);
        if (!openSheets) document.documentElement.style.overflow = "";
        resolve();
      };
      if (reduced.matches) return fin();
      panel.addEventListener("transitionend", (e) => { if (e.target === panel && e.propertyName === "transform") fin(); });
      setTimeout(fin, 460);
    });
  }
  for (const d of $$("dialog.sheet")) {
    d.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(d); });
    d.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheet(d); });
    // Pull the sheet down by its handle to close it (phones).
    const panel = $(".panel", d), grab = $(".grab", d);
    let sy = 0, dy = 0, t0 = 0, on = false;
    grab.addEventListener("pointerdown", (e) => { if (!phoneMQ.matches) return; on = true; sy = e.clientY; dy = 0; t0 = performance.now(); grab.setPointerCapture(e.pointerId); panel.style.transition = "none"; });
    grab.addEventListener("pointermove", (e) => { if (!on) return; dy = Math.max(0, e.clientY - sy); panel.style.transform = `translateY(${dy}px)`; });
    const end = () => {
      if (!on) return; on = false; panel.style.transition = "";
      const v = dy / Math.max(1, performance.now() - t0);
      if (dy > 110 || (dy > 30 && v > 0.6)) closeSheet(d); else panel.style.transform = "";
    };
    grab.addEventListener("pointerup", end); grab.addEventListener("pointercancel", end);
  }
  // onYes runs inside the tap itself, for things the browser only allows straight from a tap (like Face ID).
  function confirmSheet(title, text, ok = tr("Remove"), onYes, cancel = tr("Cancel")) {
    return new Promise((resolve) => {
      const d = $("#confirm"); let yes = false;
      $("#cTitle").textContent = title; $("#cText").textContent = text; $("#cOk").textContent = ok;
      d.querySelector(".pft [data-close]").textContent = cancel;
      $("#cOk").onclick = () => { yes = true; onYes?.(); closeSheet(d); };
      d.addEventListener("close", () => resolve(yes), { once: true });
      openSheet(d);
    });
  }

  // ---------- recipe text: facts, ingredients, method ----------
  // The saved copy is read by recipe-text.js, the same reader the server uses.
  const copyCache = new Map();
  function parseCopy(text) {
    text = String(text || "");
    if (copyCache.has(text)) return copyCache.get(text);
    const r = RecipeText.parse(text);
    const facts = [];
    const yf = RecipeText.yieldFact(r.yield);
    if (yf) facts.push(yf);
    for (const [k, label] of [["prep", "Prep"], ["cook", "Cook"], ["rest", "Rest"], ["total", "Total"]]) if (r.times[k]) facts.push({ k: label, v: r.times[k] });
    facts.push(...r.facts);
    const out = { r, facts, intro: r.description ? [r.description] : [], ings: r.ingredients.flatMap((g) => g.items), steps: r.steps.flatMap((g) => g.items) };
    if (copyCache.size > 300) copyCache.clear();
    copyCache.set(text, out);
    return out;
  }
  // The saved copy keeps its English fact names and units ("Prep", "1 hr 20 min"): they are put in the chosen language on screen only.
  function factLabel(k) {
    switch (k) {
      case "Serves": return tr("Serves");
      case "Makes": return tr("Makes");
      case "Prep": return tr("Prep");
      case "Cook": return tr("Cook");
      case "Rest": return tr("Rest");
      case "Total": return tr("Total");
      default: return k;
    }
  }
  // "1 hr 20 min" (as recipe-text.js writes a time) in the chosen language; anything else stays as written.
  function durText(v) {
    const s = String(v || "").trim(), m = /^(?:(\d+) days?)?\s*(?:(\d+) hr)?\s*(?:(\d+) min)?$/.exec(s);
    if (!m || !(m[1] || m[2] || m[3])) return s;
    return [m[1] ? tn(Number(m[1]), "{n} day", "{n} days") : "", m[2] ? tr("{n} hr", { n: m[2] }) : "", m[3] ? tr("{n} min", { n: m[3] }) : ""].filter(Boolean).join(" ");
  }
  // A recipe written as one text, with its headings and fact names in the chosen language (parse reads them all back).
  const fmtLabels = () => ({ serves: tr("Serves"), makes: tr("Makes"), prep: tr("Prep"), cook: tr("Cook"), rest: tr("Rest"), total: tr("Total"),
    ingredients: tr("INGREDIENTS"), method: tr("METHOD"), notes: tr("NOTES") });
  const fmtRecipe = (r) => RecipeText.format(r, { labels: fmtLabels() });
  // "9 ingredients", "6 steps" for a tidied text ({ ingredients, steps } counts).
  const countsOf = (t) => ({ ingredients: tn(t.ingredients, "{n} ingredient", "{n} ingredients"), steps: tn(t.steps, "{n} step", "{n} steps") });

  // ---------- how one recipe is shown: in metric, or translated (remembered per recipe while the app is open) ----------
  const recipeView = new Map(); // "owner:id" → { metric: true|false (chosen), tr: { lang, title, text, src }, showTr, busy }
  const viewKey = (recipe) => `${recipe.ownerId || "me"}:${recipe.id}`;
  const viewOf = (recipe) => { const k = viewKey(recipe); if (!recipeView.has(k)) recipeView.set(k, {}); return recipeView.get(k); };
  let serverTranslate = false; // GET /api/me says whether this server can translate recipes
  const langCache = new Map();
  function recipeLang(text) {
    if (!langCache.has(text)) { if (langCache.size > 100) langCache.clear(); langCache.set(text, RecipeText.detectLang(text) || ""); }
    return langCache.get(text);
  }
  // A language's name as it is written mid-sentence in the app's language ("español", "Deutsch", "English").
  const langName = (code) => {
    try { const n = new Intl.DisplayNames([WTi18n.locale], { type: "language" }).of(code); if (n && n !== code) return n; } catch {}
    return (WTi18n.LANGS.find((l) => l.code === code) || {}).name || code;
  };
  // The translation on show for a recipe, if any (and still of the recipe as it is now).
  function shownTranslation(recipe) {
    const v = recipe?.id ? recipeView.get(viewKey(recipe)) : null;
    return v?.showTr && v.tr && v.tr.lang === WTi18n.lang && v.tr.src === recipe.copyText ? v.tr : null;
  }
  function canTranslate(recipe) {
    if (!serverTranslate || !recipe?.id || recipe.ownerId || !recipe.copyText) return false;
    const l = recipeLang(recipe.copyText);
    return !!l && l !== WTi18n.lang;
  }
  // Metric: as chosen for this recipe, else as chosen in Family & settings. Only when there is something to convert.
  let shownMetric = false;
  function metricOn(recipe, r) {
    if (!RecipeText.hasImperial(r)) return false;
    const v = recipeView.get(viewKey(recipe));
    return v && typeof v.metric === "boolean" ? v.metric : user?.units === "metric";
  }
  // One ingredient as shown: scaled first, then in metric.
  const shownIng = (raw, f) => { const s = RecipeText.scaleIngredient(raw, f); return shownMetric ? RecipeText.toMetric(s, { comma: WTi18n.comma }) : s; };
  const shownText = (s) => (shownMetric ? RecipeText.metricText(s, { comma: WTi18n.comma }) : s);
  async function translateRecipe(recipe) {
    const v = viewOf(recipe), key = viewKey(recipe), src = recipe.copyText;
    const redraw = () => { const d = detail.open && sheetData(); if (d?.recipe && viewKey(d.recipe) === key) renderDetail(); };
    if (v.tr && v.tr.lang === WTi18n.lang && v.tr.src === src) { v.showTr = true; redraw(); return; }
    if (v.busy) return;
    v.busy = true; redraw();
    try {
      const d = await call("POST", `/api/recipes/${encodeURIComponent(recipe.id)}/translate`, { lang: WTi18n.lang });
      if (d.error || !d.text) throw new Error(d.error || tr("Couldn't translate this recipe. Try again."));
      v.tr = { lang: WTi18n.lang, title: d.title || "", text: d.text, src };
      v.showTr = true;
    } catch (e) { console.error(e); toast(e.message); }
    finally { v.busy = false; redraw(); }
  }
  function viewTools(recipe, r) {
    const v = recipeView.get(viewKey(recipe)) || {}, bits = [];
    if (RecipeText.hasImperial(r)) {
      bits.push(`<div class="seg" role="group" aria-label="${esc(tr("Measures"))}"><button type="button" data-metric="0" aria-pressed="${!shownMetric}">${esc(tr("As written"))}</button><button type="button" data-metric="1" aria-pressed="${shownMetric}">${esc(tr("Metric"))}</button></div>`);
    }
    if (shownTranslation(recipe)) bits.push(`<span class="trnote">${icon("globe")}${esc(tr("Translated automatically"))}</span><button type="button" class="linkbtn" data-original>${esc(tr("Show original"))}</button>`);
    else if (v.busy) bits.push(`<span class="status busy">${esc(tr("Translating…"))}</span>`);
    else if (canTranslate(recipe)) bits.push(`<button type="button" class="btn sm soft" data-translate>${icon("globe")}${esc(tr("Translate to {language}", { language: langName(WTi18n.lang) }))}</button>`);
    return bits.length ? `<div class="rview">${bits.join("")}</div>` : "";
  }

  // ---------- the detail sheet: one meal or recipe, opened ----------
  const detail = $("#detail");
  let sheetCtx = null; // { kind: "meal", mealId } | { kind: "mine", id } | { kind: "shared", sid }
  function findShared(sid) { const [o, id] = String(sid).split("/"); return shared.find((r) => r.ownerId === o && r.id === id); }
  function sheetData() {
    if (!sheetCtx) return null;
    if (sheetCtx.kind === "meal") { const m = meals.find((x) => x.id === sheetCtx.mealId); return m ? { meal: m, recipe: boxFor(m), title: m.title, url: m.url } : null; }
    const r = sheetCtx.kind === "mine" ? recipes.find((x) => x.id === sheetCtx.id) : findShared(sheetCtx.sid);
    return r ? { recipe: r, title: r.title, url: r.url } : null;
  }
  let tickKey = "", stepKey = "";
  const loadSet = (k) => { try { return new Set(JSON.parse(recall(k) || "[]")); } catch { return new Set(); } };
  const saveSet = (k, s) => store(k, s.size ? JSON.stringify([...s]) : undefined);
  function renderDetail() {
    const d = sheetData(); if (!d) { closeSheet(detail); return; }
    const { meal, recipe, title, url } = d;
    const hero = $("#dHero");
    hero.classList.toggle("nopic", !recipe?.hasImage);
    hero.innerHTML = recipe?.hasImage ? imgTag(imgSrc(recipe), false) : ph(title);
    $(".grab", detail).classList.toggle("onhero", !!recipe?.hasImage);
    let eyebrow;
    if (meal) eyebrow = [longDay(addDays(parseIso(meal.week), meal.dayIndex)), slotName(meal.slot), addedByText(meal.addedBy)];
    else if (sheetCtx.kind === "shared") eyebrow = [tr("Shared by {name}", { name: recipe.ownerName })];
    else eyebrow = [tr("Recipe box"), recipe.timesPlanned ? tn(recipe.timesPlanned, "planned once", "planned {n} times") : "", addedByText(recipe.addedBy)];
    $("#dEyebrow").textContent = eyebrow.filter(Boolean).join(" · ");
    $("#dTitle").textContent = shownTranslation(recipe)?.title || title;
    const site = $("#dSite"); site.hidden = !url;
    if (url) { site.href = url; site.innerHTML = `${esc(siteOf(url))}${icon("external")}`; }
    const ext = url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${icon("external")}${esc(tr("Original"))}</a>` : "";
    // Only a recipe in the family's own box can be shared with a link.
    const shareBtn = recipe && !recipe.ownerId ? `<button type="button" class="btn" data-dshare>${icon("share")}${esc(tr("Share"))}</button>` : "";
    const editBtn = `<button type="button" class="btn ghost" data-dedit>${icon("edit")}${esc(tr("Edit"))}</button>`;
    const planBtn = `<button type="button" class="btn primary" data-dplan>${icon("calplus")}${esc(tr("Plan it"))}</button>`;
    $("#dActs").innerHTML = meal
      ? `<button type="button" class="btn ${meal.cooked ? "herb" : "primary"}" data-dcook aria-pressed="${!!meal.cooked}">${icon("check")}${esc(meal.cooked ? tr("Cooked") : tr("Mark as cooked"))}</button>${ext}${shareBtn}${editBtn}`
      : sheetCtx.kind === "mine"
        ? `${planBtn}${ext}${shareBtn}${editBtn}`
        : `${planBtn}<button type="button" class="btn" data-dcopy>${icon("plus")}${esc(tr("Add to my box"))}</button>${ext}`;
    $("#dMove").hidden = !meal;
    if (meal) {
      const ti = parseIso(meal.week).getTime() === mondayOf(new Date()).getTime() ? (new Date().getDay() + 6) % 7 : -1;
      $("#dMoveChips").innerHTML = DAY_NAMES.map((n, i) => `<button type="button" class="mc${i === ti ? " today" : ""}" data-move="${i}" aria-pressed="${meal.dayIndex === i}" aria-label="${esc(upFirst(n))}"><small>${esc(DAY_SHORT[i])}</small><b>${addDays(parseIso(meal.week), i).getDate()}</b></button>`).join("");
    }
    renderDetailKids();
    const notes = [meal?.notes, recipe?.notes].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join("\n\n");
    $("#dNotes").hidden = !notes; $("#dNotes").textContent = notes;
    const owner = recipe ? (recipe.ownerId || "me") : "";
    const sameRecipe = tickKey === (recipe ? `wt-ticks:${owner}:${recipe.id}` : "");
    const tab = sameRecipe ? $("#dRecipe .recipe")?.dataset.tab : ""; // stay on Ingredients or Method when the same recipe is redrawn
    tickKey = recipe ? `wt-ticks:${owner}:${recipe.id}` : ""; stepKey = recipe ? `wt-steps:${owner}:${recipe.id}` : "";
    $("#dRecipe").innerHTML = recipeHtml(recipe, url, !!meal || sheetCtx.kind === "mine");
    const rc = $("#dRecipe .recipe");
    if (tab && rc) { rc.dataset.tab = tab; for (const b of $$("[data-rtab]", rc)) b.setAttribute("aria-pressed", String(b.dataset.rtab === tab)); }
    applyTicks();
  }
  // Servings chosen on the open recipe; amounts are scaled for display only, the saved copy stays as written.
  let scale = { key: "", base: null, n: null, mult: 1, unit: "servings" };
  const MULTS = [0.5, 1, 1.5, 2, 3, 4];
  const scaleFactor = () => (scale.base ? scale.n / scale.base : scale.mult);
  function scalerHtml() {
    const f = scaleFactor();
    const one = (u) => (u === "loaves" ? "loaf" : u.replace(/([^s])s$/, "$1"));
    const label = !scale.base ? tr("{n}× the recipe", { n: RecipeText.fmtNumber(scale.mult, "other") })
      : scale.unit === "servings" ? tn(scale.n, "{n} serving", "{n} servings")
      : scale.unit ? `${scale.n} ${scale.n === 1 ? one(scale.unit) : scale.unit}` : tr("Makes {n}", { n: scale.n });
    const down = scale.base ? scale.n <= 1 : scale.mult <= MULTS[0], up = scale.base ? scale.n >= 99 : scale.mult >= MULTS[MULTS.length - 1];
    return `<div class="scaler${f !== 1 ? " on" : ""}" role="group" aria-label="${esc(tr("Scale the recipe"))}">
      <button type="button" data-scale="-1" aria-label="${esc(tr("Fewer"))}"${down ? " disabled" : ""}>−</button>
      <span class="sv" aria-live="polite">${esc(label)}</span>
      <button type="button" data-scale="1" aria-label="${esc(tr("More"))}"${up ? " disabled" : ""}>+</button>
      ${f !== 1 ? `<button type="button" class="linkbtn" data-scale="0">${esc(tr("Reset"))}</button>` : ""}
    </div>`;
  }
  function applyScale() {
    const f = scaleFactor();
    for (const el of $$("#dRecipe [data-raw]")) el.textContent = shownIng(el.dataset.raw, f);
    const sc = $("#dRecipe .scaler"); if (sc) sc.outerHTML = scalerHtml();
  }
  // The recipe as shown: the saved copy (or its translation) → servings → metric.
  function recipeHtml(recipe, url, editable = false) {
    const editBtn = editable ? `<button type="button" class="btn sm ghost" data-redit>${icon("edit")}${esc(tr("Edit recipe"))}</button>` : "";
    const head = `<h3>${esc(tr("Recipe"))}</h3>`;
    shownMetric = false;
    if (!recipe?.copyText) {
      const msg = url ? tr("No copy of this recipe saved yet.") : tr("No recipe written down yet.");
      return editable
        ? `<div class="dsec"><div class="sechead">${head}</div><div class="rempty"><p class="hint">${esc(msg)} ${esc(url ? tr("It can be read from the link, or written in.") : tr("Write it in, or paste it from anywhere."))}</p><button type="button" class="btn soft" data-redit>${icon("edit")}${esc(tr("Add the recipe"))}</button></div></div>`
        : `<p class="hint">${esc(msg)} ${esc(tr("Open the original."))}</p>`;
    }
    const trv = shownTranslation(recipe);
    const p = parseCopy(trv ? trv.text : recipe.copyText), r = p.r;
    shownMetric = metricOn(recipe, r);
    const tools = viewTools(recipe, r);
    const factValue = (f) => (["Prep", "Cook", "Rest", "Total"].includes(f.k) ? durText(f.v) : shownText(f.v));
    const facts = p.facts.length ? `<div class="facts">${p.facts.map((f) => `<div class="fact"><small>${esc(factLabel(f.k))}</small><b>${esc(factValue(f))}</b></div>`).join("")}</div>` : "";
    const intro = p.intro.length ? `<p class="intro">${esc(shownText(p.intro.join(" ")))}</p>` : "";
    const wake = "wakeLock" in navigator ? `<label class="switch"><input type="checkbox" id="wakeT"${wakeLock ? " checked" : ""}> ${esc(tr("Keep screen on"))}</label>` : "";
    const notes = r.notes.length ? `<div class="extra rnotes"><p class="colhead"><span class="ct">${esc(tr("Notes"))}</span></p>${r.notes.map((l) => `<p>${esc(shownText(l))}</p>`).join("")}</div>` : "";
    const extra = r.extras.map((x) => `<div class="extra"><p class="colhead"><span class="ct">${esc(x.name)}</span></p>${x.lines.map((l) => `<p>${esc(shownText(l))}</p>`).join("")}</div>`).join("");
    if (!p.ings.length && !p.steps.length) return `<div class="dsec"><div class="sechead">${head}<div class="sechacts">${wake}${editBtn}</div></div>${tools}<div style="display:flex;flex-direction:column;gap:12px">${facts}${intro}${notes}${extra}</div></div>`;
    // Scaling: by servings when the recipe says how many it serves, otherwise by batches (×½, ×2…).
    // The servings chosen stay the same when switching to the translation and back.
    const key = `${recipe.ownerId || "me"}:${recipe.id}:${recipe.copyText.length}`;
    const yf = RecipeText.yieldFact(r.yield);
    const unit = !yf || yf.k === "Serves" ? "servings" : yf.v.replace(/^[\d\s.,½¼¾⅓⅔–-]+/, "").trim();
    if (scale.key !== key) {
      const base = RecipeText.servingsOf(r.yield);
      const ok = base && base >= 1 && base <= 99;
      scale = { key, base: ok ? Math.round(base) : null, n: ok ? Math.round(base) : null, mult: 1, unit };
    } else scale.unit = unit;
    const canScale = p.ings.some((t) => RecipeText.parseIngredient(t).qty != null);
    let i = 0, n = 0;
    const f = scaleFactor();
    const ings = r.ingredients.map((g) => `${g.name ? `<p class="grp">${esc(g.name)}</p>` : ""}<ul class="ings">${g.items.map((t) => `<li><label class="tick"><input type="checkbox" data-ing="${i++}"><span data-raw="${esc(t)}">${esc(shownIng(t, f))}</span></label></li>`).join("")}</ul>`).join("");
    const steps = r.steps.map((g) => `${g.name ? `<p class="grp">${esc(g.name)}</p>` : ""}<ol class="method">${g.items.map((t) => `<li data-step="${n++}"><span>${esc(shownText(t))}</span></li>`).join("")}</ol>`).join("");
    const ingsWord = esc(tr("Ingredients")), methodWord = esc(tr("Method"));
    return `<div class="dsec">
      <div class="sechead">${head}<div class="sechacts">${wake}${editBtn}</div></div>
      ${tools}
      <div style="display:flex;flex-direction:column;gap:14px;margin-bottom:${facts || intro ? 18 : 0}px">${facts}${intro}</div>
      <div class="recipe" data-tab="ings">
        ${p.ings.length && p.steps.length ? `<div class="seg rtabs" role="group" aria-label="${esc(tr("Recipe part"))}"><button type="button" data-rtab="ings" aria-pressed="true">${ingsWord}<span class="n">${p.ings.length}</span></button><button type="button" data-rtab="method" aria-pressed="false">${methodWord}<span class="n">${p.steps.length}</span></button></div>` : ""}
        ${p.ings.length ? `<div class="rings"><p class="colhead"><span class="ct">${ingsWord}</span><button type="button" class="linkbtn" data-untick hidden>${esc(tr("Untick all"))}</button></p>${canScale ? scalerHtml() : ""}${ings}</div>` : ""}
        ${p.steps.length ? `<div class="rmethod"><p class="colhead"><span class="ct">${methodWord}</span></p>${steps}</div>` : ""}
      </div>
      ${notes}${extra}
    </div>`;
  }
  function applyTicks() {
    const ticked = loadSet(tickKey), done = loadSet(stepKey);
    for (const b of $$("#dRecipe input[data-ing]")) { b.checked = ticked.has(Number(b.dataset.ing)); b.closest(".tick").classList.toggle("done", b.checked); }
    for (const li of $$("#dRecipe [data-step]")) li.classList.toggle("done", done.has(Number(li.dataset.step)));
    const u = $("#dRecipe [data-untick]"); if (u) u.hidden = ticked.size === 0 && done.size === 0;
  }
  function renderDetailKids() {
    const d = sheetData(); if (!d) return;
    $("#dKidsTitle").textContent = d.meal?.cooked ? tr("Did the kids like it?") : tr("What do the kids think?");
    $("#dKidsSetup").textContent = kids.length ? tr("Edit kids") : tr("Add their names");
    $("#dKidRows").innerHTML = kidRows(dishKey(d));
  }
  function flashKids() {
    const b = $("#dKids"); b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash");
    b.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "center" });
  }
  function openDetail(ctx, focusKids = false) {
    sheetCtx = ctx; $("#dRecipe").innerHTML = ""; renderDetail();
    if (!sheetData()) return;
    $("#dScroll").scrollTop = 0;
    openSheet(detail);
    if (focusKids) setTimeout(flashKids, 380);
  }
  detail.addEventListener("close", () => { sheetCtx = null; if (wakeLock) setWake(false); });
  detail.addEventListener("change", async (e) => {
    const b = e.target.closest("input[data-ing]");
    if (b) { const t = loadSet(tickKey); b.checked ? t.add(Number(b.dataset.ing)) : t.delete(Number(b.dataset.ing)); saveSet(tickKey, t); applyTicks(); return; }
    if (e.target.id === "wakeT") setWake(e.target.checked);
  });
  detail.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-face],[data-dcook],[data-dedit],[data-redit],[data-dplan],[data-dcopy],[data-dshare],[data-move],[data-rtab],[data-untick],[data-step],[data-scale],[data-metric],[data-translate],[data-original],#dKidsSetup"); if (!t) return;
    const d = sheetData(); if (!d) return;
    const ds = t.dataset;
    if (ds.face !== undefined) return setRating(ds.key, ds.kid, Number(ds.face), d.title);
    if (ds.dshare !== undefined) return openShare(d.recipe);
    if (ds.metric !== undefined && d.recipe) { viewOf(d.recipe).metric = ds.metric === "1"; haptic(); renderDetail(); return; }
    if (ds.translate !== undefined && d.recipe) return translateRecipe(d.recipe);
    if (ds.original !== undefined && d.recipe) { viewOf(d.recipe).showTr = false; renderDetail(); return; }
    if (ds.scale !== undefined) {
      const dir = Number(ds.scale);
      if (!dir) { scale.n = scale.base; scale.mult = 1; }
      else if (scale.base) scale.n = Math.min(99, Math.max(1, scale.n + dir));
      else scale.mult = MULTS[Math.min(MULTS.length - 1, Math.max(0, MULTS.indexOf(scale.mult) + dir))];
      haptic(); applyScale(); return;
    }
    if (ds.step !== undefined) { const s = loadSet(stepKey), i = Number(ds.step); s.has(i) ? s.delete(i) : s.add(i); saveSet(stepKey, s); applyTicks(); return; }
    if (ds.rtab) { const rc = t.closest(".recipe"); rc.dataset.tab = ds.rtab; for (const b of $$("[data-rtab]", rc)) b.setAttribute("aria-pressed", String(b === t)); return; }
    if (ds.untick !== undefined) { store(tickKey, undefined); store(stepKey, undefined); applyTicks(); return; }
    if (t.id === "dKidsSetup") { await closeSheet(detail); return openKids(); }
    if (ds.dcook !== undefined) return toggleCooked(d.meal.id);
    if (ds.move !== undefined) return moveMeal(d.meal.id, Number(ds.move));
    if (ds.dedit !== undefined) { const back = { ...sheetCtx }; closeSheet(detail); return d.meal ? openAdd({ meal: d.meal }) : openRecipeForm(d.recipe, { back }); }
    if (ds.redit !== undefined) {
      const back = { ...sheetCtx }; closeSheet(detail);
      return d.recipe && !d.recipe.ownerId ? openRecipeForm(d.recipe, { back }) : openRecipeForm(null, { back, title: d.title, url: d.url || "", fromMeal: d.meal && !d.url ? d.meal.title : "" });
    }
    if (ds.dplan !== undefined) {
      closeSheet(detail);
      if (sheetCtx?.kind === "shared" || d.recipe.ownerId) { try { openAdd({ recipe: await copyShared(d.recipe) }); } catch (ex) { toast(ex.message); } }
      else openAdd({ recipe: d.recipe });
      return;
    }
    if (ds.dcopy !== undefined) { try { await copyShared(d.recipe); toast(tr("Added to your recipe box")); } catch (ex) { toast(ex.message); } }
  });
  // Keep the screen awake while cooking.
  let wakeLock = null;
  async function setWake(on) {
    try {
      if (on) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); toast(tr("The screen stays on while this recipe is open")); }
      else { const w = wakeLock; wakeLock = null; await w?.release(); }
    } catch { wakeLock = null; const t = $("#wakeT"); if (t) t.checked = false; if (on) toast(tr("Couldn't keep the screen on here")); }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && detail.open && $("#wakeT")?.checked && !wakeLock) setWake(true); });

  async function copyShared(r) {
    const d = await call("POST", `/api/shared/${encodeURIComponent(r.ownerId)}/${encodeURIComponent(r.id)}/copy`);
    await loadRecipes();
    return d.recipe;
  }

  // ---------- sharing one recipe with a link (/s/<token>) ----------
  // The link opens the recipe full screen for anyone; they can save a copy to their own box.
  const shareSheet = $("#shareSheet");
  let shareFor = null;
  const shareUrl = (token) => `${location.origin}/s/${token}`;
  function drawShare() {
    const r = shareFor, ready = !!r?.shareToken;
    const card = $("#shCard");
    if (ready) card.href = shareUrl(r.shareToken); else card.removeAttribute("href");
    $("#shUrlText").innerHTML = ready ? `<span class="u">${esc(shareUrl(r.shareToken).replace(/^https?:\/\//, ""))}</span>${icon("external")}` : esc(tr("Making a link…"));
    $("#shNative").hidden = !navigator.share;
    $("#shCopy").classList.toggle("primary", !navigator.share);
    for (const b of [$("#shNative"), $("#shCopy")]) b.disabled = !ready;
    $("#shStopRow").hidden = !ready;
  }
  async function openShare(r) {
    if (!r || r.ownerId) return;
    shareFor = r;
    $("#shPic").innerHTML = r.hasImage ? imgTag(imgSrc(r), false) : ph(r.title);
    $("#shName").textContent = r.title;
    $("#shCopy").innerHTML = `${icon("copy")}${esc(tr("Copy link"))}`;
    drawShare();
    openSheet(shareSheet);
    if (r.shareToken) return;
    try {
      const d = await call("POST", `/api/recipes/${encodeURIComponent(r.id)}/share`);
      r.shareToken = d.token;
      const same = recipes.find((x) => x.id === r.id); if (same) same.shareToken = d.token;
    } catch (e) { toast(e.message); closeSheet(shareSheet); return; }
    if (shareFor === r) drawShare();
  }
  $("#shNative").addEventListener("click", async () => {
    const r = shareFor; if (!r?.shareToken) return;
    try { await navigator.share({ title: r.title, url: shareUrl(r.shareToken) }); closeSheet(shareSheet); }
    catch (e) { if (e.name !== "AbortError") toast(tr("Couldn't open sharing here. Copy the link instead.")); }
  });
  $("#shCopy").addEventListener("click", async () => {
    const r = shareFor; if (!r?.shareToken) return;
    const url = shareUrl(r.shareToken);
    try { await navigator.clipboard.writeText(url); }
    catch { const ta = Object.assign(document.createElement("textarea"), { value: url }); shareSheet.append(ta); ta.select(); try { document.execCommand("copy"); } catch {} ta.remove(); }
    haptic();
    $("#shCopy").innerHTML = `${icon("check")}${esc(tr("Copied"))}`;
    toast(tr("Link copied. Paste it in a message."));
    setTimeout(() => { if (shareFor === r) $("#shCopy").innerHTML = `${icon("copy")}${esc(tr("Copy link"))}`; }, 2200);
  });
  $("#shStop").addEventListener("click", async () => {
    const r = shareFor; if (!r?.shareToken) return;
    if (!(await confirmSheet(tr("Stop sharing this recipe?"), tr("The link stops working for everyone who has it. You can share the recipe again later, with a new link."), tr("Stop sharing")))) return;
    try {
      await call("DELETE", `/api/recipes/${encodeURIComponent(r.id)}/share`);
      r.shareToken = "";
      const same = recipes.find((x) => x.id === r.id); if (same) same.shareToken = "";
      closeSheet(shareSheet); toast(tr("The link is turned off"));
    } catch (e) { toast(e.message); }
  });
  shareSheet.addEventListener("close", () => { shareFor = null; });

  // ---------- add or edit a meal ----------
  const addSheet = $("#addSheet");
  let add = {};
  const desktopFocus = (el) => { if (hoverMQ.matches && !phoneMQ.matches) setTimeout(() => el.focus(), 60); };
  function defaultDay() { const ti = todayIndex(); return ti >= 0 ? ti : 0; }
  function openAdd({ meal = null, dayIndex = null, recipe = null, slot = null } = {}) {
    add = { meal, recipe: meal ? boxFor(meal) : recipe, link: null, dayIndex: meal ? meal.dayIndex : (dayIndex ?? defaultDay()), slot: meal?.slot || slot || "dinner" };
    $("#addQ").value = "";
    $("#addTitle").textContent = dayIndex !== null && dayIndex !== undefined ? (dayIndex === todayIndex() ? tr("Plan for today") : tr("Plan for {day}", { day: DAY_NAMES[dayIndex] })) : tr("Add a meal");
    $("#formErr").hidden = true;
    if (meal || recipe) {
      fillStep2({ title: meal?.title || recipe.title, url: meal ? meal.url : recipe.url, copy: add.recipe?.copyText || "", notes: meal?.notes || "" });
      showStep(2, false);
    } else {
      renderAddList();
      showStep(1, false);
      desktopFocus($("#addQ"));
    }
    openSheet(addSheet);
  }
  function showStep(n, animate = true) {
    const s1 = $("#step1"), s2 = $("#step2");
    if (!animate) { s1.style.transition = s2.style.transition = "none"; requestAnimationFrame(() => { s1.style.transition = s2.style.transition = ""; }); }
    s1.setAttribute("aria-hidden", String(n !== 1)); s2.setAttribute("aria-hidden", String(n !== 2));
    s1.inert = n !== 1; s2.inert = n !== 2;
  }
  function pickRow(r) {
    const key = dishKey(r), meta = [r.url ? esc(r.site || siteOf(r.url)) : esc(tr("Your own recipe")), r.timesPlanned ? esc(tr("planned {n}×", { n: r.timesPlanned })) : ""].filter(Boolean).join(" · ");
    return `<button type="button" class="pick" data-pick="${esc(r.id)}"><span class="pt">${picFor(r, r.title)}</span><span class="pn"><b>${esc(r.title)}</b><small>${meta}</small></span>${facesMini(key)}<span class="go">${icon("right")}</span></button>`;
  }
  function renderAddList() {
    const q = $("#addQ").value.trim(), list = $("#addList");
    if (q && looksLikeUrl(q)) return renderLinkCard(normalizeUrl(q));
    add.link = null;
    const ql = q.toLowerCase();
    let html = "";
    if (q) {
      const hits = recipes.filter(matchQ(ql)).sort((a, b) => favScore(dishKey(b)) - favScore(dishKey(a)) || a.title.localeCompare(b.title)).slice(0, 40);
      if (hits.length) html += `<p class="picksec">${esc(tr("From your recipe box"))}</p>` + hits.map(pickRow).join("");
      if (!hits.some((r) => normTitle(r.title) === normTitle(q))) html += `<p class="picksec">${esc(tr("Something new"))}</p><button type="button" class="pick new" data-newname><span class="pt">${icon("plus")}</span><span class="pn"><b>${esc(tr("Add “{name}”", { name: q }))}</b><small>${esc(tr("A meal without a link. You can add one later."))}</small></span><span class="go">${icon("right")}</span></button>`;
    } else if (recipes.length) {
      const favs = recipes.filter((r) => verdict(dishKey(r)) === "fav").sort((a, b) => favScore(dishKey(b)) - favScore(dishKey(a))).slice(0, 6);
      const recent = recipes.filter((r) => !favs.includes(r) && r.lastPlanned).sort((a, b) => b.lastPlanned - a.lastPlanned).slice(0, 6);
      const rest = recipes.filter((r) => !favs.includes(r) && !recent.includes(r)).sort((a, b) => a.title.localeCompare(b.title));
      if (favs.length) html += `<p class="picksec">${face(1)}${esc(tr("Kid favourites"))}</p>` + favs.map(pickRow).join("");
      if (recent.length) html += `<p class="picksec">${esc(tr("Recently planned"))}</p>` + recent.map(pickRow).join("");
      if (rest.length) html += `<p class="picksec">${esc(favs.length || recent.length ? tr("Everything else") : tr("Your recipe box"))}</p>` + rest.map(pickRow).join("");
    } else {
      html = `<div class="nothing" style="padding:28px 12px">${PLATE}<strong>${esc(tr("Your first meal"))}</strong>${esc(tr("Paste a link from any recipe site above, or type the name of a meal you know by heart."))}</div>`;
    }
    list.innerHTML = html;
  }
  // What reading a link found, in a few words: "9 ingredients · 6 steps · 45 min · serves 4".
  function readSummary(r) {
    if (!r) return "";
    const bits = [];
    if (r.ingredients) bits.push(tn(r.ingredients, "{n} ingredient", "{n} ingredients"));
    if (r.steps) bits.push(tn(r.steps, "{n} step", "{n} steps"));
    const time = r.times?.total || r.times?.cook; if (time) bits.push(durText(time));
    const yf = RecipeText.yieldFact(r.yield);
    if (yf) bits.push(yf.k === "Makes" ? tr("makes {n}", { n: yf.v }) : tr("serves {n}", { n: yf.v }));
    return bits.join(" · ");
  }
  // The status line under a link being read, shared by the add sheet and the recipe form.
  function readStatusHtml(L) {
    if (!L || L.status === "busy") return `<span class="status busy">${esc(tr("Reading the recipe…"))}</span>`;
    const r = L.r;
    if (r?.text) {
      const extra = r.archived ? ` <span class="hint">${esc(tr("(from the web archive's copy of {date})", { date: r.archived }))}</span>` : "";
      return `<span class="status ok">${icon("check")}${esc(tr("Got it: {summary}", { summary: readSummary(r) }))}</span>${extra}${r.warning ? `<span class="hint readwarn">${esc(r.warning)}</span>` : ""}`;
    }
    return `<span class="status">${esc(r?.warning || L.err || tr("Couldn't read this website automatically."))}</span>`;
  }
  function renderLinkCard(url) {
    const list = $("#addList");
    if (!url) { list.innerHTML = `<p class="hint err" style="padding:8px">${esc(tr("That link doesn't look right. Copy it again from the address bar."))}</p>`; return; }
    const existing = findRecipe(url) || (add.link?.url === url && add.link.r?.canonical ? findRecipe(add.link.r.canonical) : null);
    if (existing) { list.innerHTML = `<p class="picksec">${esc(tr("Already in your recipe box"))}</p>` + pickRow(existing); return; }
    if (add.link?.url !== url) { add.link = { url, status: "busy", r: null }; fetchLink(url); }
    const L = add.link, r = L.r;
    const name = r?.title || titleFromUrl(url) || siteOf(url);
    const busy = L.status === "busy";
    list.innerHTML = `<div class="linkcard">${r?.image ? `<div class="lpic"><img class="fade" src="${esc(r.image)}" alt="" referrerpolicy="no-referrer"></div>` : ""}<div class="lb"><small class="hint">${esc(r?.site || siteOf(url))}</small><b>${esc(name)}</b>${readStatusHtml(L)}<div class="lacts"><button type="button" class="btn primary" data-linknext>${esc(tr("Choose a day"))}${icon("right")}</button>${busy ? `<span class="hint">${esc(tr("No need to wait: the recipe is saved when it's ready."))}</span>` : ""}</div></div></div>`;
  }
  async function readLink(url) {
    try {
      const d = await call("POST", "/api/fetch-recipe", { url });
      return { r: d.recipe, err: d.error || "" };
    } catch (e) { console.error(e); return { r: null, err: e.message }; }
  }
  async function fetchLink(url) {
    const { r, err } = await readLink(url);
    if (add.link?.url !== url) return;
    add.link.r = r; add.link.err = err; add.link.status = r ? "done" : "fail";
    if (!addSheet.open) return;
    if ($("#step2").getAttribute("aria-hidden") === "true") return renderAddList();
    // Already on to choosing a day: fill in what arrived, unless it was typed over.
    if (normalizeUrl($("#fUrl").value) !== url) return;
    if (r?.text && !$("#fCopy").value.trim()) $("#fCopy").value = r.text;
    const ti = $("#fTitle"); if (r?.title && (!ti.value.trim() || ti.value.trim() === titleFromUrl(url))) ti.value = r.title;
    if (r?.image && !add.recipe) { const pt = $("#chosen .pt"); if (pt) pt.innerHTML = `<img class="fade" src="${esc(r.image)}" alt="" referrerpolicy="no-referrer">`; }
    const st = $("#fStatus"); st.className = ""; st.innerHTML = readStatusHtml(add.link);
  }
  $("#addQ").addEventListener("input", renderAddList);
  $("#addQ").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") || "";
    if (!/\n/.test(text.trim())) return;
    const t = RecipeText.tidyText(text);
    if (!t.ingredients && !t.steps) {
      const u = RecipeText.findUrl(text);
      if (u) { e.preventDefault(); $("#addQ").value = u; renderAddList(); }
      return;
    }
    e.preventDefault();
    const url = normalizeUrl(RecipeText.findUrl(text) || "") || "";
    add.recipe = url ? findRecipe(url) : null; add.link = null;
    fillStep2({ title: t.title || add.recipe?.title || "", url, copy: fmtRecipe(t.recipe), notes: "" });
    const st = $("#fStatus"); st.className = ""; st.innerHTML = `<span class="status ok">${icon("check")}${esc(tr("Tidied your pasted recipe: {ingredients}, {steps}", countsOf(t)))}</span>`;
    $("#fMore").open = true;
    showStep(2);
    if (!t.title) setTimeout(() => $("#fTitle").focus(), 300);
  });
  $("#addQ").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = $("#addList [data-linknext]:not([disabled]), #addList [data-pick], #addList [data-newname]");
    first?.click();
  });
  $("#addList").addEventListener("click", (e) => {
    const t = e.target.closest("[data-pick],[data-newname],[data-linknext]"); if (!t) return;
    if (t.dataset.pick) {
      const r = recipes.find((x) => x.id === t.dataset.pick); if (!r) return;
      add.recipe = r; add.link = null;
      fillStep2({ title: r.title, url: r.url, copy: r.copyText || "", notes: "" });
    } else if (t.dataset.newname !== undefined) {
      add.recipe = null; add.link = null;
      fillStep2({ title: $("#addQ").value.trim(), url: "", copy: "", notes: "" });
    } else {
      const L = add.link; if (!L) return;
      add.recipe = null;
      fillStep2({ title: L.r?.title || titleFromUrl(L.url) || "", url: L.url, copy: L.r?.text || "", notes: "" });
      const st = $("#fStatus"); st.className = ""; st.innerHTML = L.status === "busy" ? `<span class="status busy">${esc(tr("Still reading the recipe. It's saved with the meal when it's ready."))}</span>` : "";
    }
    showStep(2);
  });
  $("#addBack").addEventListener("click", () => { if (add.meal) return closeSheet(addSheet); showStep(1); renderAddList(); });
  function fillStep2({ title, url, copy, notes }) {
    const r = add.recipe, L = add.link;
    const pic = r?.hasImage ? imgTag(imgSrc(r), false) : L?.r?.image ? `<img class="fade" src="${esc(L.r.image)}" alt="" referrerpolicy="no-referrer">` : ph(title || "new");
    const nameWord = esc(tr("Name of the meal"));
    $("#chosen").innerHTML = `<span class="pt">${pic}</span><span class="cn"><input class="input" id="fTitle" value="${esc(title)}" maxlength="120" aria-label="${nameWord}" placeholder="${nameWord}"><small>${url ? esc(siteOf(url)) : esc(tr("Your own recipe"))}</small></span>`;
    $("#fUrl").value = url || "";
    $("#fCopy").value = copy || "";
    $("#fNotes").value = notes || "";
    copySummary("#fCopy", "#fCopyInfo");
    $("#fStatus").textContent = ""; $("#fStatus").className = "status";
    $("#fMore").open = false;
    $("#step2Title").textContent = add.meal ? tr("Edit meal") : tr("When?");
    $("#addBack").hidden = false;
    $("#deleteBtn").hidden = !add.meal;
    $("#formErr").hidden = true;
    renderDayPick(); renderSlotPick();
    if (add.meal) $("#dayLabel").textContent = tr("Day");
  }
  function renderDayPick() {
    const ti = todayIndex(), wk = add.meal ? parseIso(add.meal.week) : weekStart;
    $("#dayPick").innerHTML = DAY_NAMES.map((n, i) => `<button type="button" class="mc${i === ti && !add.meal ? " today" : ""}" data-day="${i}" aria-pressed="${add.dayIndex === i}" aria-label="${esc(upFirst(n))}"><small>${esc(DAY_SHORT[i])}</small><b>${addDays(wk, i).getDate()}</b></button>`).join("");
    $("#saveBtn").textContent = add.meal ? tr("Save") : add.dayIndex === ti ? tr("Add to today") : tr("Add to {day}", { day: DAY_NAMES[add.dayIndex] });
  }
  function renderSlotPick() {
    $("#slotPick").innerHTML = SLOTS.map((s) => `<button type="button" class="chip" style="--c:var(--s-${s})" data-slot="${s}" aria-pressed="${add.slot === s}">${esc(slotName(s))}</button>`).join("");
  }
  $("#dayPick").addEventListener("click", (e) => { const b = e.target.closest("[data-day]"); if (!b) return; add.dayIndex = Number(b.dataset.day); haptic(); renderDayPick(); });
  $("#slotPick").addEventListener("click", (e) => { const b = e.target.closest("[data-slot]"); if (!b) return; add.slot = b.dataset.slot; haptic(); renderSlotPick(); });
  // Changing the link while editing fetches a fresh copy of the recipe.
  $("#fUrl").addEventListener("change", async () => {
    const url = normalizeUrl($("#fUrl").value), st = $("#fStatus");
    if (!url) { st.textContent = ""; return; }
    $("#fUrl").value = url;
    st.className = ""; st.innerHTML = readStatusHtml(null);
    const { r, err } = await readLink(url);
    if (normalizeUrl($("#fUrl").value) !== url) return;
    add.link = { url, status: r ? "done" : "fail", r, err };
    if (r?.text) $("#fCopy").value = r.text;
    st.innerHTML = readStatusHtml(add.link);
    const ti = $("#fTitle"); if (r?.title && (!ti.value.trim() || ti.value.trim() === titleFromUrl(url))) ti.value = r.title;
  });
  $("#addForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#formErr"); err.hidden = true;
    const url = normalizeUrl($("#fUrl").value);
    if (url === null) { err.textContent = tr("That link doesn't look right. Copy it again from the address bar."); err.hidden = false; $("#fMore").open = true; return; }
    const title = $("#fTitle").value.trim();
    if (!title) { err.textContent = tr("Give the meal a name."); err.hidden = false; $("#fTitle").focus(); return; }
    const editing = add.meal;
    const m = editing || { id: newId(), cooked: false, createdAt: Date.now(), week: curIso() };
    const data = { ...mealBody({ ...m, title, url: url || "", site: url ? siteOf(url) : "", dayIndex: add.dayIndex, slot: add.slot, notes: $("#fNotes").value.trim() }) };
    const copy = $("#fCopy").value.trim();
    $("#saveBtn").disabled = true;
    try {
      if (url) {
        const prev = findRecipe(url), rid = prev ? prev.id : recipeId(url), link = prev ? prev.url : url;
        data.url = link; data.site = siteOf(link);
        const saved = await call("PUT", `/api/recipes/${rid}`, { title: prev?.title || title, url: link, site: data.site, notes: prev?.notes || "", copyText: copy || prev?.copyText || "", imageUrl: add.link?.url === url ? (add.link.r?.image || "") : "", shared: prev ? prev.shared : true, addedAt: prev?.addedAt || Date.now(), lastPlanned: Date.now(), timesPlanned: (prev?.timesPlanned || 0) + (editing ? 0 : 1) });
        if (saved.reading) checkBackSoon();
      } else {
        // No link: the recipe lives in the box under the meal's name. Pasted text makes a new one there.
        const prev = (!editing && add.recipe) || boxFor({ title, url: "" });
        if (prev && (!editing || (copy && copy !== prev.copyText))) {
          await call("PUT", `/api/recipes/${prev.id}`, { ...prev, copyText: copy || prev.copyText || "", ...(editing ? {} : { lastPlanned: Date.now(), timesPlanned: (prev.timesPlanned || 0) + 1 }) });
        } else if (!prev && copy) {
          await call("PUT", `/api/recipes/n${newId()}`, { title, url: "", site: "", notes: "", copyText: copy, shared: true, addedAt: Date.now(), lastPlanned: Date.now(), timesPlanned: 1 });
        }
      }
      await call("PUT", `/api/meals/${m.id}`, data);
      Object.assign(m, data);
      if (!editing && m.week === curIso()) meals.push(m);
      await closeSheet(addSheet);
      renderWeek();
      if (editing) toast(tr("Saved"));
      else toast(m.dayIndex === todayIndex() ? tr("Added to today") : tr("Added to {day}", { day: DAY_NAMES[m.dayIndex] }), { label: tr("Undo"), run: () => deleteMeal(m) });
      loadRecipes(); loadWeek();
    } catch (ex) { console.error(ex); err.textContent = ex.message; err.hidden = false; }
    finally { $("#saveBtn").disabled = false; }
  });
  $("#deleteBtn").addEventListener("click", async () => { const m = add.meal; if (!m) return; await closeSheet(addSheet); deleteMeal(m); });

  // ---------- the recipe editor ----------
  // A recipe is saved as one text (recipe-text.js reads and writes it). Here it is shown as fields and lists:
  // a photo, the name, a line about it, servings and times, ingredients and steps (with sections), tips, other parts.
  const recipeSheet = $("#recipeSheet");
  let ed = null, rTimer = 0;
  const LISTS = { ing: "#eIngs", step: "#eSteps", tip: "#eTips" };
  const ROW_PH = { ing: /*i18n*/ "e.g. 200 g flour", step: /*i18n*/ "What to do", tip: /*i18n*/ "A tip, a swap, how to keep it", grp: /*i18n*/ "Section, e.g. For the sauce" };
  const ROW_NAME = { ing: /*i18n*/ "Ingredient", step: /*i18n*/ "Step", tip: /*i18n*/ "Tip" };
  const oneLine = (s) => String(s || "").replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim();
  const capsOff = (s) => (s && s === s.toUpperCase() && /[A-Z]/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s || "");
  const fieldSizing = !!window.CSS?.supports?.("field-sizing", "content");
  function growTA(ta) { if (fieldSizing || !ta || ta.offsetParent === null) return; ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; }
  const growAll = () => { for (const ta of $$("textarea", recipeSheet)) if (ta.classList.contains("grow") || ta.closest(".erow")) growTA(ta); };

  function rowEl(kind, text = "", grp = false) {
    const row = document.createElement("div");
    row.className = "erow" + (grp ? " grp" : "");
    row.innerHTML = `<button type="button" class="egrip" aria-label="${esc(tr("Move (drag, or use the arrow keys)"))}" title="${esc(tr("Drag to move"))}">${icon("grip")}</button>`
      + `<textarea rows="1" enterkeyhint="next" placeholder="${esc(tr(grp ? ROW_PH.grp : ROW_PH[kind]))}" aria-label="${esc(grp ? tr("Section name") : tr(ROW_NAME[kind]))}"></textarea>`
      + `<button type="button" class="edel" aria-label="${esc(tr("Remove"))}" title="${esc(tr("Remove"))}">${icon("close")}</button>`;
    $("textarea", row).value = text;
    return row;
  }
  function addRow(kind, text = "", grp = false, after = null, focus = true) {
    const list = $(LISTS[kind]), row = rowEl(kind, text, grp);
    row.classList.add("fresh");
    if (after) after.after(row); else list.appendChild(row);
    const ta = $("textarea", row); growTA(ta);
    if (focus) { ta.focus(); ta.setSelectionRange(0, 0); }
    countRows();
    return row;
  }
  function fillList(kind, groups) {
    const list = $(LISTS[kind]); list.innerHTML = "";
    for (const g of groups) {
      if (g.name) list.appendChild(rowEl(kind, capsOff(g.name.replace(/:$/, "")), true));
      for (const t of g.items) list.appendChild(rowEl(kind, t));
    }
  }
  function readList(kind) {
    const out = [{ name: "", items: [] }];
    for (const row of $$(".erow", $(LISTS[kind]))) {
      const v = oneLine($("textarea", row).value);
      if (row.classList.contains("grp")) { if (v) out.push({ name: v, items: [] }); continue; }
      if (v) out.at(-1).items.push(v);
    }
    return out.filter((g) => g.items.length);
  }
  function countRows() {
    for (const [kind, sel] of [["ing", "#eIngN"], ["step", "#eStepN"], ["tip", "#eTipN"]]) {
      const n = $$(".erow:not(.grp) textarea", $(LISTS[kind])).filter((t) => t.value.trim()).length;
      $(sel).textContent = n ? String(n) : "";
    }
  }
  function extraEl(x = { name: "", lines: [] }) {
    const d = document.createElement("div"); d.className = "eextra";
    d.innerHTML = `<div class="eexhead"><input class="input" maxlength="60" placeholder="${esc(tr("Name, e.g. Equipment"))}" aria-label="${esc(tr("Name of this part"))}"><button type="button" class="iconbtn ghost" data-exdel aria-label="${esc(tr("Remove this part"))}">${icon("trash")}</button></div><textarea class="textarea grow" rows="3" aria-label="${esc(tr("What goes in this part"))}" placeholder="${esc(tr("One thing per line"))}"></textarea>`;
    $("input", d).value = capsOff(x.name); $("textarea", d).value = (x.lines || []).join("\n");
    return d;
  }
  const readExtras = () => $$("#eExtras .eextra").map((d) => ({ name: $("input", d).value.trim(), lines: $("textarea", d).value.split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean) })).filter((x) => x.name && x.lines.length);

  // The form, filled from a recipe read by recipe-text.js, and read back into one.
  function fillForm(r) {
    $("#eDesc").value = r.description || "";
    const yf = RecipeText.yieldFact(r.yield);
    $("#eYieldKind").value = yf?.k || "Serves"; $("#eYield").value = yf?.v || "";
    $("#ePrep").value = r.times?.prep || ""; $("#eCook").value = r.times?.cook || ""; $("#eTotal").value = r.times?.total || "";
    ed.keep = { rest: r.times?.rest || "", facts: r.facts || [] };
    fillList("ing", r.ingredients); fillList("step", r.steps); fillList("tip", r.notes.length ? [{ name: "", items: r.notes }] : []);
    $("#eExtras").innerHTML = ""; for (const x of r.extras) $("#eExtras").appendChild(extraEl(x));
    countRows(); requestAnimationFrame(growAll);
  }
  const niceTime = (v) => { v = String(v || "").trim(); if (!v) return ""; if (/^\d+$/.test(v)) return `${v} min`; return RecipeText.niceDuration(v) || v; };
  function readYield() {
    const v = $("#eYield").value.trim(); if (!v) return "";
    const bare = /^\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+)?$/.test(v);
    if ($("#eYieldKind").value === "Serves") return bare ? `${v} servings` : RecipeText.niceYield(v);
    const m = bare ? `Makes ${v}` : v.replace(/^makes\s+/i, "Makes ");
    return RecipeText.yieldFact(m).k === "Makes" ? m : `Makes ${v}`;
  }
  function readForm() {
    const times = {};
    for (const [k, sel] of [["prep", "#ePrep"], ["cook", "#eCook"], ["total", "#eTotal"]]) { const t = niceTime($(sel).value); if (t) times[k] = t; }
    if (ed.keep?.rest) times.rest = ed.keep.rest;
    return { ...RecipeText.emptyRecipe(), description: oneLine($("#eDesc").value), yield: readYield(), times, facts: ed.keep?.facts || [],
      ingredients: readList("ing"), steps: readList("step"), notes: readList("tip").flatMap((g) => g.items), extras: readExtras() };
  }
  const edText = () => (ed.mode === "text" ? $("#rCopy").value.trim() : fmtRecipe(readForm()).trim());
  const hasContent = () => !!edText();
  function edState() {
    const p = ed.photo;
    return JSON.stringify([$("#rTitle").value.trim(), $("#rNotes").value.trim(), $("#rShared").checked, $("#rUrl").value.trim(), edText(), p.kind, p.url || "", p.preview || ""]);
  }
  const edDirty = () => !!ed && edState() !== ed.snapshot;
  function fillFromText(text) {
    if (ed.mode === "text") { $("#rCopy").value = text; copySummary("#rCopy", "#rCopyInfo"); }
    else fillForm(RecipeText.parse(text));
  }

  // Step by step, or the whole recipe as one text (handy for typing fast or pasting).
  function setEdMode(mode) {
    if (ed.mode !== mode) {
      if (mode === "text") $("#rCopy").value = fmtRecipe(readForm());
      else fillForm(RecipeText.parse($("#rCopy").value));
    }
    ed.mode = mode;
    $("#eForm").hidden = mode !== "form"; $("#eTextBox").hidden = mode !== "text";
    for (const b of $$("[data-emode]", recipeSheet)) b.setAttribute("aria-pressed", String(b.dataset.emode === mode));
    if (mode === "text") copySummary("#rCopy", "#rCopyInfo");
    requestAnimationFrame(growAll);
  }

  // ---- the photo ----
  function showPhoto() {
    const p = ed.photo;
    const src = p.kind === "file" ? p.preview : p.kind === "url" ? p.url : p.kind === "keep" && ed.recipe?.hasImage ? imgSrc(ed.recipe) : "";
    $("#ePhoto").classList.toggle("empty", !src);
    setHTML($("#ePhotoPic"), src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer">` : "");
    $("#ePhotoPickT").textContent = src ? tr("Change photo") : tr("Add a photo");
    $("#ePhotoDel").hidden = !src;
    const web = ed.link?.r?.image;
    $("#ePhotoWeb").hidden = !web || (p.kind === "url" && p.url === web);
  }
  async function shrinkPhoto(file, max = 1600) {
    let bmp = null;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch {}
    if (!bmp) {
      // Some formats can't be drawn here: send them as they are if small enough (the server checks them).
      if (file.size < 11e6 && /^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) return file;
      throw new Error("unreadable");
    }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.86));
    if (!blob) throw new Error("encode");
    return blob;
  }
  async function takePhoto(file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(file.name || "")) { toast(tr("That file isn't a photo.")); return; }
    const box = $("#ePhoto"); box.classList.add("busy");
    try {
      const blob = await shrinkPhoto(file);
      if (ed.photo.preview) URL.revokeObjectURL(ed.photo.preview);
      ed.photo = { kind: "file", blob, preview: URL.createObjectURL(blob) };
      showPhoto();
    } catch { toast(tr("Couldn't open that photo. Try a JPG or PNG.")); }
    finally { box.classList.remove("busy"); }
  }
  async function uploadPhoto(id, blob) {
    const res = await fetch(`/api/recipes/${encodeURIComponent(id)}/image`, { method: "PUT", headers: { "Content-Type": blob.type || "application/octet-stream", "X-Lang": WTi18n.lang }, body: blob });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || tr("The photo didn't save. Try again."));
  }
  $("#ePhotoFile").addEventListener("change", (e) => { const f = e.target.files?.[0]; e.target.value = ""; takePhoto(f); });
  $("#ePhotoDel").addEventListener("click", () => { if (ed.photo.preview) URL.revokeObjectURL(ed.photo.preview); ed.photo = { kind: "remove" }; showPhoto(); });
  $("#ePhotoWeb").addEventListener("click", () => { const web = ed.link?.r?.image; if (!web) return; if (ed.photo.preview) URL.revokeObjectURL(ed.photo.preview); ed.photo = { kind: "url", url: web }; showPhoto(); });
  const ephoto = $("#ePhoto");
  ephoto.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); ephoto.classList.add("drop"); } });
  ephoto.addEventListener("dragleave", () => ephoto.classList.remove("drop"));
  ephoto.addEventListener("drop", (e) => { e.preventDefault(); ephoto.classList.remove("drop"); takePhoto([...(e.dataTransfer?.files || [])].find((f) => /^image\//.test(f.type))); });

  // ---- the link ----
  async function edRead(force = false) {
    const url = normalizeUrl($("#rUrl").value), st = $("#rStatus");
    if (!url) { st.textContent = ""; st.className = "status"; if (ed.link) { ed.link = null; showPhoto(); } $("#eLinkActs").hidden = true; return; }
    if (!force && ed.link?.url === url) return;
    const L = ed.link = { url, r: null, status: "busy" };
    st.className = ""; st.innerHTML = readStatusHtml(L); $("#rFetchBtn").disabled = true;
    try {
      const { r, err } = await readLink(url);
      if (!ed || ed.link !== L) return;
      Object.assign(L, { r, err, status: r ? "done" : "fail" });
      st.innerHTML = readStatusHtml(L);
      $("#eLinkActs").hidden = !ed.recipe?.url;
      if (!r) return;
      const untouched = edState() === ed.snapshot;
      if (r.text && (force || !hasContent())) {
        if (force && hasContent() && !(await confirmSheet(tr("Use the website's version?"), tr("The ingredients, steps and details here are swapped for what the website says now. Your own notes and the photo stay as they are."), tr("Use it")))) return;
        const before = edText();
        fillFromText(r.text);
        if (force && before) toast(tr("Updated from the website"), { label: tr("Undo"), run: () => fillFromText(before) });
      }
      const ti = $("#rTitle"); if (r.title && (!ti.value.trim() || ti.value.trim() === titleFromUrl(url))) ti.value = r.title;
      // The website's photo is used when there is none yet, unless it was removed on purpose (then it is only offered).
      if (r.image && ed.photo.kind === "keep" && !ed.recipe?.hasImage && ed.recipe?.imageUrl !== "none") ed.photo = { kind: "url", url: r.image };
      showPhoto();
      // Filled in by itself when the editor opened: closing without changes needs no "leave without saving?".
      if (untouched && !force && ed.recipe) ed.snapshot = edState();
      if (!ed.recipe) { const dup = findRecipe(url) || (r.canonical ? findRecipe(r.canonical) : null); if (dup) st.insertAdjacentHTML("beforeend", `<span class="hint readwarn">${esc(tr("“{title}” is already in your recipe box with this link. Saving updates it.", { title: dup.title }))}</span>`); }
    } finally { $("#rFetchBtn").disabled = false; }
  }
  $("#rUrl").addEventListener("input", () => {
    const u = normalizeUrl($("#rUrl").value);
    if (u && !$("#rTitle").value.trim()) { const t = titleFromUrl(u); if (t) $("#rTitle").value = t; }
    clearTimeout(rTimer); rTimer = setTimeout(() => edRead(false), 600);
  });
  $("#rFetchBtn").addEventListener("click", () => edRead(true));

  function openRecipeForm(recipe = null, { back = null, title = "", url = "", fromMeal = "" } = {}) {
    if (ed?.photo?.preview) URL.revokeObjectURL(ed.photo.preview);
    ed = { recipe, back, fromMeal, photo: { kind: "keep" }, link: null, mode: "form", keep: null };
    $("#rTitleH").textContent = recipe ? tr("Edit recipe") : tr("New recipe");
    $("#rUrl").value = recipe?.url || url || "";
    $("#rTitle").value = recipe?.title || title || "";
    $("#rNotes").value = recipe?.notes || "";
    $("#rShared").checked = recipe ? !!recipe.shared : true;
    $("#rStatus").textContent = ""; $("#rStatus").className = "status";
    $("#rDeleteBtn").hidden = !recipe;
    $("#rformErr").hidden = true;
    // A new recipe usually starts from a link, so the link goes first; when editing it waits at the bottom.
    const box = $("#eLinkBox"), body = $(".ed", recipeSheet);
    if (recipe) $("#eLinkHome").appendChild(box); else body.insertBefore(box, body.firstChild);
    $("#eLinkActs").hidden = !recipe?.url;
    fillForm(RecipeText.parse(recipe?.copyText || ""));
    setEdMode("form");
    showPhoto();
    ed.snapshot = edState();
    $(".pscroll", recipeSheet).scrollTop = 0;
    openSheet(recipeSheet);
    requestAnimationFrame(growAll);
    if (!recipe) desktopFocus(url || title ? $("#rTitle") : $("#rUrl"));
    if ((recipe?.url || url) && (!recipe?.copyText || !recipe?.hasImage)) edRead(false);
  }
  recipeSheet.beforeClose = async () => !edDirty() || (await confirmSheet(tr("Leave without saving?"), tr("Your changes to this recipe will be lost."), tr("Leave")));

  // ---- typing in the lists ----
  recipeSheet.addEventListener("click", (e) => {
    const t = e.target.closest("[data-emode],[data-eadd],.edel,[data-exdel]"); if (!t || !ed) return;
    if (t.dataset.emode) return setEdMode(t.dataset.emode);
    if (t.dataset.eadd) {
      const k = t.dataset.eadd;
      if (k === "extra") { const d = extraEl(); $("#eExtras").appendChild(d); $("input", d).focus(); return; }
      const [kind, grp] = k.split("-");
      const list = $(LISTS[kind]), last = list.lastElementChild;
      // An empty last row is reused rather than adding another one under it.
      if (!grp && last && !last.classList.contains("grp") && !$("textarea", last).value.trim()) { $("textarea", last).focus(); return; }
      addRow(kind, "", !!grp);
      return;
    }
    if (t.dataset.exdel !== undefined) { t.closest(".eextra").remove(); return; }
    if (t.classList.contains("edel")) removeRow(t.closest(".erow"));
  });
  function removeRow(row, quiet = false) {
    const list = row.parentElement, next = row.nextElementSibling, prev = row.previousElementSibling;
    const text = $("textarea", row).value.trim();
    row.remove(); countRows();
    const focusTo = prev || next;
    if (focusTo) { const ta = $("textarea", focusTo); ta.focus(); const n = ta.value.length; ta.setSelectionRange(n, n); }
    if (!quiet && text) toast(tr("Removed “{text}”", { text: text.length > 28 ? text.slice(0, 26) + "…" : text }), { label: tr("Undo"), run: () => { if (next?.parentElement === list) next.before(row); else list.appendChild(row); countRows(); growTA($("textarea", row)); } });
  }
  function moveRow(row, dir) {
    const sib = dir < 0 ? row.previousElementSibling : row.nextElementSibling; if (!sib) return;
    if (dir < 0) sib.before(row); else sib.after(row);
    row.scrollIntoView({ block: "nearest" });
  }
  recipeSheet.addEventListener("keydown", (e) => {
    if (!ed) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("#rform").requestSubmit(); return; }
    const grip = e.target.closest?.(".egrip");
    if (grip && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); moveRow(grip.closest(".erow"), e.key === "ArrowUp" ? -1 : 1); grip.focus(); return; }
    // Enter in a one-line field goes to the next field instead of saving half-way through.
    if (e.key === "Enter" && e.target.matches?.("#recipeSheet input.input") && !e.isComposing) {
      e.preventDefault();
      const all = $$("input.input:not([type=checkbox]), textarea", recipeSheet).filter((x) => x.offsetParent !== null);
      all[all.indexOf(e.target) + 1]?.focus();
      return;
    }
    const ta = e.target.closest?.(".erow textarea"); if (!ta) return;
    const row = ta.closest(".erow"), kind = row.parentElement.dataset.kind;
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      // Enter on an empty last row ends the list.
      if (!ta.value.trim() && !row.nextElementSibling && !row.classList.contains("grp")) { removeRow(row, true); $(`[data-eadd="${kind}"]`, recipeSheet).focus(); return; }
      const a = ta.value.slice(0, ta.selectionStart), b = ta.value.slice(ta.selectionEnd);
      ta.value = a.trimEnd(); growTA(ta);
      addRow(kind, b.trimStart(), false, row);
      return;
    }
    if (e.key === "Backspace" && ta.selectionStart === 0 && ta.selectionEnd === 0 && !ta.value) { e.preventDefault(); if (row.previousElementSibling || row.nextElementSibling) removeRow(row, true); return; }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); moveRow(row, e.key === "ArrowUp" ? -1 : 1); ta.focus(); return; }
    if (e.key === "ArrowUp" && ta.selectionStart === 0 && ta.selectionEnd === 0 && row.previousElementSibling) { e.preventDefault(); const p = $("textarea", row.previousElementSibling); p.focus(); p.setSelectionRange(p.value.length, p.value.length); return; }
    if (e.key === "ArrowDown" && ta.selectionStart === ta.value.length && row.nextElementSibling) { e.preventDefault(); const n = $("textarea", row.nextElementSibling); n.focus(); n.setSelectionRange(0, 0); }
  });
  recipeSheet.addEventListener("input", (e) => {
    if (e.target.tagName === "TEXTAREA") growTA(e.target);
    if (e.target.closest?.(".erow")) countRows();
  });
  // Pasting: a whole recipe anywhere fills in everything; several lines in a list become several rows; a picture becomes the photo.
  recipeSheet.addEventListener("paste", (e) => {
    if (!ed) return;
    const cd = e.clipboardData, text = cd?.getData("text") || "";
    const pic = [...(cd?.files || [])].find((f) => /^image\//.test(f.type));
    if (pic && !text.trim()) { e.preventDefault(); takePhoto(pic); return; }
    const el = e.target;
    if (ed.mode !== "form" || !el.matches?.("textarea, input") || ["rUrl", "rNotes"].includes(el.id) || el.closest(".eextra") || !/\n/.test(text.trim())) return;
    const t = RecipeText.tidyText(text);
    if (t.ingredients >= 2 && t.steps >= 1) {
      e.preventDefault();
      const before = edText(), title = $("#rTitle").value;
      fillForm(RecipeText.parse(t.text));
      if (t.title && (!title.trim() || el.id === "rTitle")) $("#rTitle").value = t.title;
      toast(tr("Filled in: {ingredients}, {steps}", countsOf(t)), { label: tr("Undo"), run: () => { fillFromText(before); $("#rTitle").value = title; } });
      return;
    }
    const row = el.closest(".erow"); if (!row) return;
    e.preventDefault();
    const kind = row.parentElement.dataset.kind;
    const lines = text.split(/\n+/).map((l) => l.replace(/^\s*(?:[-•*▢□☐]|\d+[.)]|step \d+[:.]?)\s*/i, "").trim()).filter(Boolean);
    const a = el.value.slice(0, el.selectionStart), b = el.value.slice(el.selectionEnd);
    el.value = a + (lines[0] || ""); growTA(el);
    let last = row;
    for (const l of lines.slice(1)) last = addRow(kind, l, false, last, false);
    const lt = $("textarea", last); lt.value += b; growTA(lt); lt.focus(); lt.setSelectionRange(lt.value.length - b.length, lt.value.length - b.length);
    countRows();
  });
  // Dragging a row by its handle (mouse or finger); the sheet scrolls along near its edges.
  recipeSheet.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".egrip"); if (!grip || e.button > 0) return;
    e.preventDefault();
    const row = grip.closest(".erow"), list = row.parentElement, scroller = $(".pscroll", recipeSheet);
    const sy = e.clientY, st0 = scroller.scrollTop, base = row.offsetTop;
    let lastY = e.clientY, raf = 0, moved = false;
    row.classList.add("dragging"); document.body.classList.add("edragging");
    try { grip.setPointerCapture(e.pointerId); } catch {}
    const place = () => {
      const dy = lastY - sy + (scroller.scrollTop - st0);
      const center = base + dy + row.offsetHeight / 2;
      const before = [...list.children].find((s) => s !== row && s.offsetTop + s.offsetHeight / 2 > center) || null;
      // The other rows step around the dragged one: moving the dragged row itself would make the browser let go of the pointer.
      let guard = list.children.length;
      while (row.nextElementSibling !== before && guard--) {
        const goUp = !!before && !!(before.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING);
        if (goUp) row.after(row.previousElementSibling); else row.before(row.nextElementSibling);
        moved = true;
      }
      row.style.transform = `translateY(${base + dy - row.offsetTop}px)`;
    };
    const tick = () => {
      const r = scroller.getBoundingClientRect();
      const v = lastY < r.top + 70 ? -Math.ceil((r.top + 70 - lastY) / 5) : lastY > r.bottom - 100 ? Math.ceil((lastY - (r.bottom - 100)) / 5) : 0;
      if (v) { scroller.scrollTop += v; place(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev) => { if (ev.pointerId !== e.pointerId) return; lastY = ev.clientY; place(); };
    const up = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      row.style.transform = ""; row.classList.remove("dragging"); document.body.classList.remove("edragging");
      if (moved) countRows();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  });
  // Under the recipe text: what the app reads in it, live as it's typed or pasted.
  function copySummary(area, info) {
    const el = $(info); if (!el) return;
    const v = $(area).value.trim();
    if (!v) { el.textContent = ""; el.hidden = true; return; }
    const p = parseCopy(v);
    el.hidden = false;
    const parts = [p.ings.length ? tn(p.ings.length, "{n} ingredient", "{n} ingredients") : "", p.steps.length ? tn(p.steps.length, "{n} step", "{n} steps") : "", p.r.notes.length ? tn(p.r.notes.length, "{n} note", "{n} notes") : ""].filter(Boolean);
    el.textContent = p.ings.length || p.steps.length ? tr("Reads as {parts}.", { parts: parts.join(", ") }) : tr("No ingredients or steps found yet. Put them under the headings Ingredients and Method.");
  }
  // Pasting a recipe from anywhere (an app, a message, a book scan): tidy it into the saved shape.
  function tidyOnPaste(area, info, titleField) {
    $(area).addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text") || "";
      const ta = $(area);
      if (!/\n/.test(text.trim()) || (ta.value.trim() && !(ta.selectionStart === 0 && ta.selectionEnd === ta.value.length))) return;
      const t = RecipeText.tidyText(text);
      if (!t.ingredients && !t.steps) return;
      e.preventDefault();
      ta.value = fmtRecipe(t.recipe);
      const tf = $(titleField); if (t.title && tf && !tf.value.trim()) tf.value = t.title;
      copySummary(area, info);
      toast(tr("Tidied: {ingredients}, {steps}", countsOf(t)));
    });
    $(area).addEventListener("input", () => copySummary(area, info));
  }
  tidyOnPaste("#rCopy", "#rCopyInfo", "#rTitle");
  tidyOnPaste("#fCopy", "#fCopyInfo", "#fTitle");
  // The server reads slow links in the background after saving: look again a little later.
  let checkTimers = [];
  function checkBackSoon() {
    checkTimers.forEach(clearTimeout);
    checkTimers = [12000, 40000].map((ms) => setTimeout(async () => {
      const before = new Map(recipes.map((r) => [r.id, `${r.copyText.length}|${r.hasImage}`]));
      await loadRecipes();
      if (recipes.some((r) => before.get(r.id) !== `${r.copyText.length}|${r.hasImage}`) && detail.open) renderDetail();
    }, ms));
  }
  $("#rform").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!ed) return;
    const err = $("#rformErr"); err.hidden = true;
    const url = normalizeUrl($("#rUrl").value);
    if (url === null) { err.textContent = tr("That link doesn't look right. Copy it again from the address bar."); err.hidden = false; $("#rUrl").focus(); return; }
    const title = $("#rTitle").value.trim();
    if (!title) { err.textContent = tr("Give the recipe a name."); err.hidden = false; $("#rTitle").focus(); return; }
    const editing = ed.recipe;
    const same = url ? findRecipe(url) : null;
    const id = editing && (!url || (editing.url && RecipeText.urlKey(editing.url) === RecipeText.urlKey(url))) ? editing.id : same ? same.id : url ? recipeId(url) : (editing?.id || "n" + newId());
    const prev = recipes.find((r) => r.id === id) || editing;
    const link = url && prev?.url && RecipeText.urlKey(prev.url) === RecipeText.urlKey(url) ? prev.url : url;
    const copyText = edText(), ph = ed.photo;
    // Without a link, meals and the kids' ratings find a recipe by its name: a new name takes them along.
    const renameFrom = link ? "" : (editing && !editing.url ? editing.title : ed.fromMeal || "");
    $("#rSaveBtn").disabled = true;
    try {
      if (editing && editing.id !== id) await call("DELETE", `/api/recipes/${editing.id}`);
      const saved = await call("PUT", `/api/recipes/${id}`, { title, url: link || "", site: link ? siteOf(link) : "", notes: $("#rNotes").value.trim(), copyText, clearCopy: !copyText && !!prev?.copyText,
        imageUrl: ph.kind === "url" ? ph.url : "", noImage: ph.kind === "remove", renameFrom, shared: $("#rShared").checked,
        addedAt: prev?.addedAt || Date.now(), lastPlanned: prev?.lastPlanned || 0, timesPlanned: prev?.timesPlanned || 0 });
      if (ph.kind === "file") await uploadPhoto(id, ph.blob);
      if (saved.reading) checkBackSoon();
      const back = ed.back;
      ed.snapshot = edState();
      await closeSheet(recipeSheet, true);
      toast(editing ? tr("Saved") : tr("Added to your recipe box"));
      await Promise.all([loadRecipes(), renameFrom && normTitle(renameFrom) !== normTitle(title) ? loadWeek() : null]);
      loadShared();
      if (back) openDetail(back.kind === "meal" ? back : { kind: "mine", id });
    } catch (ex) { console.error(ex); err.textContent = ex.message; err.hidden = false; err.scrollIntoView({ block: "nearest" }); }
    finally { $("#rSaveBtn").disabled = false; }
  });
  $("#rDeleteBtn").addEventListener("click", async () => {
    const r = ed?.recipe; if (!r) return;
    if (!(await confirmSheet(tr("Remove “{title}”?", { title: r.title }), tr("It leaves your recipe box. Meals already planned stay where they are.")))) return;
    try { await call("DELETE", `/api/recipes/${r.id}`); await closeSheet(recipeSheet, true); toast(tr("Removed from your recipe box")); await loadRecipes(); loadShared(); }
    catch (ex) { console.error(ex); toast(tr("Couldn't remove it. Try again.")); }
  });
  $("#addRecipeBtn").addEventListener("click", () => openRecipeForm());

  // ---------- recipes view ----------
  const matchQ = (q) => (r) => !q || [r.title, r.site, r.notes, r.copyText, r.ownerName].some((v) => (v || "").toLowerCase().includes(q));
  const SORTS = {
    recent: (a, b) => (b.lastPlanned || b.addedAt || 0) - (a.lastPlanned || a.addedAt || 0),
    fav: (a, b) => favScore(dishKey(b)) - favScore(dishKey(a)) || (b.timesPlanned || 0) - (a.timesPlanned || 0),
    az: (a, b) => a.title.localeCompare(b.title),
    new: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
  };
  function recipeCard(r, isShared) {
    const key = dishKey(r), sid = isShared ? `${r.ownerId}/${r.id}` : r.id;
    const meta = isShared
      ? [esc(tr("From {name}", { name: r.ownerName })), r.url ? esc(r.site || siteOf(r.url)) : ""].filter(Boolean).join(" · ")
      : [r.url ? esc(r.site || siteOf(r.url)) : esc(tr("Your own recipe")), r.timesPlanned ? esc(tr("planned {n}×", { n: r.timesPlanned })) : ""].filter(Boolean).join(" · ");
    return `<article class="rcard" ${isShared ? `data-sopen="${esc(sid)}"` : `data-ropen="${esc(r.id)}"`} tabindex="0" aria-label="${esc(r.title)}">
      <div class="rimg">${picFor(r, r.title)}
        ${verdict(key) === "fav" ? `<span class="fav" title="${esc(tr("Kid favourite"))}">${face(1)}</span>` : ""}
        <span class="plan"><button type="button" class="iconbtn glass" ${isShared ? `data-splan="${esc(sid)}"` : `data-plan="${esc(r.id)}"`} aria-label="${esc(tr("Plan {title}", { title: r.title }))}" title="${esc(tr("Plan it"))}">${icon("calplus")}</button></span>
      </div>
      <div class="rb"><h3 class="rt">${esc(r.title)}</h3><span class="rm">${meta}</span>${ratingsFor(key).length ? `<div class="rk">${facesMini(key)}</div>` : ""}</div>
    </article>`;
  }
  function renderRecipes(animate = false) {
    if (!user) return;
    const q = ($("#search").value || "").trim().toLowerCase();
    $("#nMine").textContent = recipes.length ? ` ${recipes.length}` : "";
    $("#nEveryone").textContent = shared.length ? ` ${shared.length}` : "";
    for (const b of $$("[data-scope]")) b.setAttribute("aria-pressed", String(b.dataset.scope === scope));
    $("#recipesTitle").textContent = scope === "mine" ? tr("Your recipe box") : tr("Everyone's recipes");
    $("#search").placeholder = scope === "mine" ? tr("Search your recipes") : tr("Search everyone's recipes");
    $("#rfilters").hidden = scope !== "mine" || !recipes.length;
    const grid = $("#rgrid");
    grid.classList.toggle("stagger", animate);
    if (scope === "everyone") {
      const list = shared.filter(matchQ(q)).sort((a, b) => a.title.localeCompare(b.title));
      grid.innerHTML = list.length ? list.map((r) => recipeCard(r, true)).join("")
        : `<div class="nothing">${PLATE}<strong>${esc(q ? tr("No matches") : tr("Nothing shared yet"))}</strong>${esc(q ? tr("No shared recipes match that search.") : tr("Recipes the other members share will appear here."))}</div>`;
      stagger(grid, animate);
      return;
    }
    const base = recipes.filter(matchQ(q));
    const counts = { all: base.length, fav: 0, new: 0, nope: 0 };
    for (const r of base) { const v = verdict(dishKey(r)); if (v in counts) counts[v]++; }
    const chip = (k, label) => `<button type="button" class="chip" data-filter="${k}" aria-pressed="${boxFilter === k}">${label}<span class="n">${counts[k]}</span></button>`;
    $("#chips").innerHTML = chip("all", esc(tr("All"))) + chip("fav", `${face(1)}${esc(tr("Kid favourites"))}`) + chip("new", esc(tr("Not rated yet"))) + chip("nope", `${face(-1)}${esc(tr("Not a hit"))}`);
    const list = base.filter((r) => boxFilter === "all" || verdict(dishKey(r)) === boxFilter).sort(SORTS[$("#boxSort").value] || SORTS.recent);
    let empty = "";
    if (!list.length) {
      const say = (head, text) => `<strong>${esc(head)}</strong>${esc(text)}`;
      empty = !recipes.length ? `${say(tr("Your recipe box is empty"), tr("Add a recipe from any website, or plan a meal with a link and it lands here too."))}<div style="margin-top:16px"><button type="button" class="btn primary" data-act="newrecipe">${icon("plus")}${esc(tr("Add a recipe"))}</button></div>`
        : q ? say(tr("No matches"), tr("No recipes match that search."))
        : boxFilter === "fav" ? say(tr("No kid favourites yet"), tr("Open a recipe and tap the happy face when the kids love it."))
        : boxFilter === "nope" ? say(tr("Nothing the kids dislike"), tr("Nice!")) : say(tr("All rated"), tr("Every recipe here has been rated."));
    }
    grid.innerHTML = list.length ? list.map((r) => recipeCard(r, false)).join("") : `<div class="nothing">${PLATE}${empty}</div>`;
    stagger(grid, animate);
  }
  function stagger(grid, animate) {
    if (!animate) return;
    $$(":scope > *", grid).forEach((el, i) => { el.style.animationDelay = `${Math.min(i, 14) * 28}ms`; });
  }
  $("#chips").addEventListener("click", (e) => { const c = e.target.closest("[data-filter]"); if (!c) return; boxFilter = c.dataset.filter; renderRecipes(true); });
  $("#boxSort").addEventListener("change", () => { store("wt-sort", $("#boxSort").value); renderRecipes(true); });
  if (SORTS[recall("wt-sort")]) $("#boxSort").value = recall("wt-sort");
  $("#search").addEventListener("input", () => renderRecipes());
  for (const b of $$("[data-scope]")) b.addEventListener("click", () => { scope = b.dataset.scope; renderRecipes(true); });

  // ---------- shopping list ----------
  function ingredientsOf(text) { return parseCopy(text).ings; }
  let shopGroups = [];
  const shopCache = new Map(), shopLoading = new Set();
  async function loadShop(week) {
    if (shopLoading.has(week)) return;
    shopLoading.add(week);
    try {
      const set = new Set((await call("GET", `/api/shop?week=${week}`)).items);
      // Ticks from before the list was shared were kept on this device only: bring them along once.
      const old = loadSet(`wt-shop:${week}`);
      if (old.size) {
        store(`wt-shop:${week}`, undefined);
        for (const item of old) if (!set.has(item)) { set.add(item); call("PUT", "/api/shop", { week, item, on: true }).catch(() => {}); }
      }
      shopCache.set(week, set);
    } catch (e) { console.error(e); }
    finally { shopLoading.delete(week); }
    if (view === "shop" && curIso() === week) renderShop();
  }
  const shopTicks = () => shopCache.get(curIso()) || new Set();
  function renderShop(animate = false) {
    if (!user) return;
    if (!shopCache.has(curIso())) loadShop(curIso());
    $("#shopLabel").textContent = isThisWeek() ? tr("Shopping list · this week") : tr("Shopping list");
    $("#shopRange").textContent = weekRangeText(weekStart);
    const order = meals.filter((m) => !m.cooked).sort((a, b) => a.dayIndex - b.dayIndex || bySlot(a, b));
    const cookedCount = meals.length - order.length;
    const groups = new Map(), missing = [];
    for (const m of order) {
      const key = dishKey(m);
      if (groups.has(key)) { groups.get(key).days.push(m.dayIndex); continue; }
      const r = boxFor(m), ings = ingredientsOf(r?.copyText);
      if (!ings.length) { if (!missing.includes(m.title)) missing.push(m.title); continue; }
      groups.set(key, { key, title: m.title, r, days: [m.dayIndex], ings });
    }
    shopGroups = [...groups.values()];
    const ticks = shopTicks();
    const total = shopGroups.reduce((s, g) => s + g.ings.length, 0);
    const done = shopGroups.reduce((s, g) => s + g.ings.filter((_, i) => ticks.has(`${g.key}#${i}`)).length, 0);
    const need = cookedCount
      ? tn(order.length, "Everything you need for the {n} meal still to cook ({cooked} already cooked, left out).", "Everything you need for the {n} meals still to cook ({cooked} already cooked, left out).", { cooked: cookedCount })
      : tn(order.length, "Everything you need for the {n} meal still to cook.", "Everything you need for the {n} meals still to cook.");
    $("#shopSub").textContent = loadingWeek ? "" : !meals.length ? tr("Nothing planned for this week yet.")
      : !order.length ? tr("Every meal this week is already cooked.")
      : need + (together() ? " " + tr("Ticks show up for the whole family.") : "");
    $("#shopBar").hidden = !shopGroups.length;
    $("#shopCount").textContent = tr("{done} of {total} ticked off", { done, total });
    $("#shopProg").style.width = total ? `${Math.round((done / total) * 100)}%` : "0";
    $("#shopShare").innerHTML = `${icon(navigator.share ? "share" : "copy")}${esc(navigator.share ? tr("Share") : tr("Copy"))}`;
    const body = $("#shopBody");
    if (loadingWeek) { body.innerHTML = `<div class="sgroup skel" style="height:180px"></div>`; return; }
    if (!meals.length) { body.innerHTML = `<div class="card" style="align-items:center;text-align:center">${PLATE}<h2>${esc(tr("Nothing to buy yet"))}</h2><p>${esc(tr("Plan a few meals and their ingredients gather here."))}</p><button type="button" class="btn primary" data-act="add">${icon("plus")}${esc(tr("Add a meal"))}</button></div>`; return; }
    body.classList.toggle("stagger", animate);
    body.innerHTML = shopGroups.map((g) => `<section class="sgroup">
        <div class="sh"><span class="th">${picFor(g.r, g.title)}</span><h3>${esc(g.title)}<small>${esc(upFirst(g.days.map((i) => DAY_NAMES[i]).join(", ")))}</small></h3></div>
        <div>${g.ings.map((x, i) => { const id = `${g.key}#${i}`, on = ticks.has(id); return `<label class="tick${on ? " done" : ""}"><input type="checkbox" data-shop="${esc(id)}"${on ? " checked" : ""}><span>${esc(x)}</span></label>`; }).join("")}</div>
      </section>`).join("")
      + (missing.length ? `<p class="missing">${esc(tn(missing.length, "No saved ingredients for {names}. Check that recipe yourself.", "No saved ingredients for {names}. Check those recipes yourself.", { names: missing.map((t) => `“${t}”`).join(", ") }))}</p>` : "");
    stagger(body, animate);
  }
  $("#shopBody").addEventListener("change", (e) => {
    const b = e.target.closest("[data-shop]"); if (!b) return;
    const week = curIso(), t = shopTicks(); shopCache.set(week, t);
    b.checked ? t.add(b.dataset.shop) : t.delete(b.dataset.shop);
    call("PUT", "/api/shop", { week, item: b.dataset.shop, on: b.checked }).catch((ex) => toast(ex.message));
    haptic();
    b.closest(".tick").classList.toggle("done", b.checked);
    const total = shopGroups.reduce((s, g) => s + g.ings.length, 0);
    $("#shopCount").textContent = tr("{done} of {total} ticked off", { done: t.size, total });
    $("#shopProg").style.width = total ? `${Math.round((t.size / total) * 100)}%` : "0";
  });
  $("#shopUntick").addEventListener("click", () => {
    const week = curIso(); shopCache.set(week, new Set()); renderShop();
    call("DELETE", `/api/shop?week=${week}`).catch((ex) => toast(ex.message));
  });
  $("#shopShare").addEventListener("click", async () => {
    const t = shopTicks();
    const text = shopGroups.map((g) => { const left = g.ings.filter((_, i) => !t.has(`${g.key}#${i}`)); return left.length ? `${g.title}\n${left.map((x) => `- ${x}`).join("\n")}` : ""; }).filter(Boolean).join("\n\n");
    if (!text) return toast(tr("Everything is ticked off"));
    if (navigator.share) { try { await navigator.share({ title: tr("Shopping list {week}", { week: weekRangeText(weekStart) }), text }); } catch {} return; }
    navigator.clipboard.writeText(text).then(() => toast(tr("Shopping list copied")), () => toast(tr("Couldn't copy. Try again.")));
  });

  // ---------- family & settings ----------
  let kidDraft = [];
  function renderFamily() {
    if (!user) return;
    kidDraft = kids.map((k) => ({ ...k }));
    renderKidEditor();
    renderFamCard(); loadFamily();
    renderAccount(); loadDevices();
    renderPrefs();
    renderInstall();
    loadPasskeys();
    loadKeys();
  }

  // ---------- your family: members, invites ----------
  let fam = null; // { name, owner, kids, members: [{ id, name, email, you, owner }], invites }
  const whenShort = (t) => dateFmt({ day: "numeric", month: "short" }).format(new Date(t));
  const together = () => (fam?.members.length || 1) > 1;
  const myName = () => user?.name || user?.email.split("@")[0] || "";
  const addedByText = (name) => (together() && name ? (name === myName() ? tr("added by you") : tr("added by {name}", { name })) : "");
  async function loadFamily() {
    if (!user) return;
    try {
      fam = await call("GET", "/api/family");
      if (user) user.family = { ...user.family, name: fam.name, owner: fam.owner };
      // Someone else in the family may have changed the kids.
      if (JSON.stringify(fam.kids) !== JSON.stringify(kids)) {
        kids = fam.kids; user.kids = kids;
        if (!$("#kidList").contains(document.activeElement)) { kidDraft = kids.map((k) => ({ ...k })); renderKidEditor(); }
        loadRatings();
      }
    } catch (e) { console.error(e); }
    if (view === "family") renderFamCard();
  }
  function renderFamCard() {
    if (!user) return;
    const f = fam || { name: user.family?.name || "", owner: true, members: [{ id: user.id, name: myName(), email: user.email, you: true, owner: true }], invites: [] };
    $("#famName").textContent = f.name || tr("Your family");
    $("#famRename").hidden = !!user.demo;
    $("#famMembers").innerHTML = f.members.map((m) => `<div class="member">
        <span class="kav" style="--h:${hueOf(m.id)}" aria-hidden="true">${esc(initial(m.name))}</span>
        <span class="mtext"><b>${esc(m.you ? tr("{name} (you)", { name: m.name }) : m.name)}</b><small>${m.owner && f.members.length > 1 ? `${esc(tr("Looks after the family"))} · ` : ""}${esc(m.email)}</small></span>
        ${m.you || user.demo || !f.owner ? "" : `<span class="macts"><button type="button" class="btn sm ghost" data-mlink="${esc(m.id)}">${esc(tr("Sign-in link"))}</button><button type="button" class="iconbtn ghost sm" data-mrm="${esc(m.id)}" aria-label="${esc(tr("Remove {name} from the family", { name: m.name }))}" title="${esc(tr("Remove from the family"))}">${icon("trash")}</button></span>`}
      </div>`).join("");
    const inv = f.invites || [];
    $("#famInvites").hidden = !inv.length;
    const cancelWord = esc(tr("Cancel this invite"));
    $("#famInvites").innerHTML = inv.length ? `<p class="colhead">${esc(tr("Invites not used yet"))}</p>` + inv.map((i) => `<div class="keyrow"><span class="meta">${htmlFill(tr("Made by {name} on {date} · works until {until}"), { name: `<strong>${esc(i.by || tr("someone"))}</strong>`, date: esc(whenShort(i.createdAt)), until: esc(whenShort(i.expiresAt)) })}</span><button type="button" class="iconbtn ghost" data-invrm="${esc(i.id)}" aria-label="${cancelWord}" title="${cancelWord}">${icon("trash")}</button></div>`).join("") : "";
    $("#famActs").hidden = !!user.demo;
    const others = f.members.length > 1;
    $("#famFoot").innerHTML = user.demo ? esc(tr("In your own account, invite the people you cook with here, so you all plan the same week."))
      : others ? htmlFill(tr("Moving out, or set up by mistake? {button}"), { button: `<button type="button" class="linkbtn" id="leaveBtn">${esc(f.name ? tr("Leave {family}", { family: f.name }) : tr("Leave this family"))}</button>` })
      : esc(tr("Invite your partner, a grandparent or the babysitter: they see the week, and can plan, cook and rate too."));
  }
  function showLink({ title, text, note, link, shareText }) {
    $("#lTitle").textContent = title; $("#lText").textContent = text; $("#lNote").textContent = note; $("#lLink").textContent = link;
    $("#lCopy").onclick = () => navigator.clipboard.writeText(link).then(() => toast(tr("Link copied")), () => toast(tr("Couldn't copy. Select the link and copy it.")));
    $("#lShare").hidden = !navigator.share;
    $("#lShare").onclick = () => navigator.share({ title, text: shareText, url: link }).catch(() => {});
    openSheet($("#linkSheet"));
  }
  $("#inviteBtn").addEventListener("click", async () => {
    const b = $("#inviteBtn"); b.disabled = true;
    try {
      const d = await call("POST", "/api/invites");
      const family = fam?.name || "";
      showLink({
        title: family ? tr("Invite someone to {family}", { family }) : tr("Invite someone to your family"),
        text: tr("Send this link to the person you'd like to add. When they open it, they create an account (or sign in) and join your family straight away."),
        note: tr("It works once, until {date}. Lost it? Cancel it below and make a new one.", { date: whenShort(d.expiresAt) }),
        link: `${location.origin}/#join=${d.token}`,
        shareText: family ? tr("Join {family} on The Weekly Table, so we plan our meals together.", { family }) : tr("Join our family on The Weekly Table, so we plan our meals together."),
      });
      loadFamily();
    } catch (e) { toast(e.message); }
    finally { b.disabled = false; }
  });
  $("#famCard").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-mlink],[data-mrm],[data-invrm],#leaveBtn,#famRename"); if (!t) return;
    const ds = t.dataset, m = fam?.members.find((x) => x.id === (ds.mlink || ds.mrm));
    try {
      if (t.id === "famRename") {
        return formSheet({ title: tr("Rename your family"), fields: [{ label: tr("Family name"), value: fam?.name || "", max: 60 }],
          async submit([name]) { const d = await call("PUT", "/api/family", { name }); fam.name = d.name; user.family.name = d.name; renderFamCard(); toast(tr("Saved")); } });
      }
      if (ds.mlink && m) {
        const d = await call("POST", `/api/family/members/${encodeURIComponent(m.id)}/signin-link`);
        return showLink({
          title: tr("A sign-in link for {name}", { name: m.name }),
          text: tr("If {name} can't get in, send them this. It signs them in and asks them to choose a new password.", { name: m.name }),
          note: tr("It works once, within a day. Only send it to {name}: anyone with the link can sign in as them.", { name: m.name }),
          link: `${location.origin}/#signin=${d.token}`,
          shareText: tr("Here's a link to get back into The Weekly Table."),
        });
      }
      if (ds.mrm && m) {
        const stays = fam.name ? tr("{name} keeps their account but starts again with an empty week. Everything planned and saved here stays with {family}.", { name: m.name, family: fam.name })
          : tr("{name} keeps their account but starts again with an empty week. Everything planned and saved here stays with the family.", { name: m.name });
        if (!(await confirmSheet(tr("Remove {name}?", { name: m.name }), stays))) return;
        await call("DELETE", `/api/family/members/${encodeURIComponent(m.id)}`);
        toast(tr("{name} was removed", { name: m.name })); return loadFamily();
      }
      if (ds.invrm) { await call("DELETE", `/api/invites/${encodeURIComponent(ds.invrm)}`); toast(tr("Invite cancelled")); return loadFamily(); }
      if (t.id === "leaveBtn") {
        if (!(await confirmSheet(fam?.name ? tr("Leave {family}?", { family: fam.name }) : tr("Leave this family?"), tr("You'll start again with an empty week and recipe box of your own. Everything planned and saved here stays with the family."), tr("Leave")))) return;
        const d = await call("POST", "/api/family/leave");
        showSignedIn(d.user); location.hash = "#family"; toast(tr("You've left the family"));
      }
    } catch (ex) { toast(ex.message); }
  });

  // A small form in a sheet: rename, change name or email, confirm with a password.
  function formSheet({ title, text = "", fields, ok = tr("Save"), danger = false, submit }) {
    const d = $("#formSheet");
    $("#fTitle").textContent = title; $("#fText").textContent = text; $("#fText").hidden = !text;
    $("#fUser").value = user?.email || "";
    $("#fFields").innerHTML = fields.map((f, i) => `<div class="field"><label class="label" for="ff${i}">${esc(f.label)}</label><input class="input" id="ff${i}" type="${f.type || "text"}" value="${esc(f.value || "")}" autocomplete="${f.autocomplete || "off"}"${f.max ? ` maxlength="${f.max}"` : ""}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""}></div>`).join("");
    $("#fOk").textContent = ok; $("#fOk").classList.toggle("danger", danger);
    $("#fErr").hidden = true;
    $("#fForm").onsubmit = async (e) => {
      e.preventDefault();
      const vals = fields.map((_, i) => $(`#ff${i}`).value);
      $("#fOk").disabled = true; $("#fErr").hidden = true;
      try { await submit(vals); await closeSheet(d); }
      catch (ex) { $("#fErr").textContent = ex.message; $("#fErr").hidden = false; }
      finally { $("#fOk").disabled = false; }
    };
    openSheet(d);
    setTimeout(() => { const i = $("#ff0"); i?.focus(); i?.select?.(); }, 120);
  }

  // ---------- your account ----------
  function renderAccount() {
    $("#setWho").innerHTML = user.demo ? htmlFill(tr("You're trying the {demo}. Change anything you like: this copy is only yours, and it's cleared when you sign out or after a day."), { demo: `<strong>${esc(tr("demo"))}</strong>` })
      : user.name ? htmlFill(tr("Signed in as {name} ({email})"), { name: `<strong>${esc(user.name)}</strong>`, email: esc(user.email) })
      : htmlFill(tr("Signed in as {name}"), { name: `<strong>${esc(user.email)}</strong>` });
    for (const id of ["#accEdit", "#delLine", "#exportBtn"]) $(id).hidden = !!user.demo;
    $("#meBtn").textContent = initial(user.name || user.email);
  }
  async function loadDevices() {
    const line = $("#devLine");
    if (!user || user.demo) { line.hidden = true; return; }
    try {
      const n = (await call("GET", "/api/account/devices")).others;
      line.hidden = !n;
      line.innerHTML = n ? `${esc(tn(n, "You're also signed in on {n} other device. Lost a phone?", "You're also signed in on {n} other devices. Lost a phone?"))} <button type="button" class="linkbtn" id="signOutOthers">${esc(tn(n, "Sign it out", "Sign them out"))}</button>` : "";
    } catch (e) { console.error(e); }
  }
  $("#devLine").addEventListener("click", async (e) => {
    if (e.target.id !== "signOutOthers") return;
    try { const d = await call("POST", "/api/account/signout-others"); toast(d.signedOut ? tn(d.signedOut, "Signed out of {n} other device", "Signed out of {n} other devices") : tr("No other devices")); loadDevices(); }
    catch (ex) { toast(ex.message); }
  });
  const accountSaved = (u) => { user = { ...user, ...u }; kids = user.kids || kids; renderAccount(); loadFamily(); toast(tr("Saved")); };
  $("#nameBtn").addEventListener("click", () => formSheet({ title: tr("Change your name"), text: tr("This is how you show up for the rest of your family."),
    fields: [{ label: tr("Your name"), value: user.name || "", autocomplete: "name", max: 80 }],
    async submit([name]) { accountSaved((await call("PUT", "/api/account", { name })).user); } }));
  $("#emailBtn").addEventListener("click", () => formSheet({ title: tr("Change your email"), text: tr("You sign in with this email. To keep your account safe, type your password too."),
    fields: [{ label: tr("New email"), type: "email", value: user.email, autocomplete: "email" }, { label: tr("Your password"), type: "password", autocomplete: "current-password" }],
    async submit([email, current]) { accountSaved((await call("PUT", "/api/account", { email, current })).user); } }));
  $("#exportBtn").addEventListener("click", () => {
    const a = document.createElement("a"); a.href = "/api/export"; a.download = ""; document.body.appendChild(a); a.click(); a.remove();
    toast(tr("Downloading your recipes, meals and ratings"));
  });
  $("#tellBtn").addEventListener("click", async () => {
    const text = tr("We plan our family meals with The Weekly Table: the week, every recipe we love, and what the kids actually eat. It's free.");
    if (navigator.share) { try { await navigator.share({ title: "The Weekly Table", text, url: location.origin }); } catch {} return; }
    navigator.clipboard.writeText(`${text} ${location.origin}`).then(() => toast(tr("Copied. Paste it in a message to a friend.")), () => toast(tr("Couldn't copy. Try again.")));
  });
  $("#deleteBtn").addEventListener("click", () => {
    const others = together();
    formSheet({
      title: tr("Delete your account?"),
      text: !others ? tr("This deletes your account and everything in it: your week, your recipe box and the kids' ratings. It can't be undone. Download your data first if you'd like a copy.")
        : fam.name ? tr("Your account is deleted and you're signed out everywhere. {family} keeps the week, the recipes and the kids' ratings for everyone else.", { family: fam.name })
        : tr("Your account is deleted and you're signed out everywhere. Your family keeps the week, the recipes and the kids' ratings for everyone else."),
      fields: [{ label: tr("Type your password to confirm"), type: "password", autocomplete: "current-password" }],
      ok: tr("Delete my account"), danger: true,
      async submit([current]) { await call("DELETE", "/api/account", { current }); user = null; showSignedOut(); toast(tr("Your account is deleted")); },
    });
  });
  function renderKidEditor() {
    $("#kidList").innerHTML = kidDraft.length ? kidDraft.map((k, i) => `<div class="kidedit">
      <span class="kav" style="--h:${hueOf(k.id)}" aria-hidden="true">${esc(initial(k.name))}</span>
      <input class="input" type="text" value="${esc(k.name)}" data-kidname="${i}" maxlength="40" placeholder="${esc(tr("Child's name"))}" aria-label="${esc(tr("Child's name"))}" enterkeyhint="done">
      <button type="button" class="iconbtn ghost" data-kidrm="${i}" aria-label="${esc(k.name ? tr("Remove {name}", { name: k.name }) : tr("Remove this child"))}" title="${esc(tr("Remove"))}">${icon("trash")}</button>
    </div>`).join("") : `<p class="hint">${esc(tr("No names yet."))}</p>`;
  }
  async function saveKids() {
    const next = kidDraft.map((k) => ({ id: k.id, name: k.name.trim() })).filter((k) => k.name);
    if (JSON.stringify(next) === JSON.stringify(kids)) return;
    try {
      kids = (await call("PUT", "/api/family", { kids: next })).kids;
      user.kids = kids;
      kidDraft = kids.map((k) => ({ ...k })).concat(kidDraft.filter((k) => !k.name.trim()));
      renderKidEditor(); toast(tr("Saved"));
      await loadRatings();
    } catch (e) { console.error(e); toast(e.message); }
  }
  function openKids() {
    location.hash = "#family";
    setTimeout(() => {
      if (!kidDraft.some((k) => !k.name.trim())) { kidDraft.push({ id: "k" + Math.random().toString(36).slice(2, 10), name: "" }); renderKidEditor(); }
      $$("#kidList input").find((i) => !i.value)?.focus();
    }, 80);
  }
  $("#addKid").addEventListener("click", () => {
    kidDraft.push({ id: "k" + Math.random().toString(36).slice(2, 10), name: "" });
    renderKidEditor(); $$("#kidList input").at(-1)?.focus();
  });
  $("#kidList").addEventListener("input", (e) => {
    const i = e.target.dataset.kidname; if (i === undefined) return;
    kidDraft[i].name = e.target.value;
    e.target.previousElementSibling.textContent = initial(e.target.value);
  });
  $("#kidList").addEventListener("change", (e) => { if (e.target.dataset.kidname !== undefined) saveKids(); });
  $("#kidList").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.kidname !== undefined) { e.preventDefault(); e.target.blur(); } });
  $("#kidList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-kidrm]"); if (!b) return;
    const k = kidDraft[b.dataset.kidrm];
    if (k.name.trim() && kids.some((x) => x.id === k.id) && !(await confirmSheet(tr("Remove {name}?", { name: k.name }), tr("Their meal ratings will be deleted too.")))) return;
    kidDraft.splice(kidDraft.indexOf(k), 1); renderKidEditor(); saveKids();
  });
  // A new password: after a one-time sign-in link (no old password needed), or from Account.
  function openPasswordSheet(viaLink) {
    $("#pwIntro").textContent = viaLink ? tr("You're signed in. Choose a new password so you can sign in again next time. Let your browser save it for you.")
      : tr("Enter your current password, then the new one. Other devices will need to sign in again with the new one.");
    $("#pwCurField").hidden = viaLink;
    $("#pwUser").value = user?.email || "";
    $("#pwCur").value = ""; $("#pwNew").value = ""; $("#pwErr").hidden = true;
    openSheet($("#pwSheet"));
    setTimeout(() => (viaLink ? $("#pwNew") : $("#pwCur")).focus(), 120);
  }
  $("#pwBtn").addEventListener("click", () => openPasswordSheet(false));
  $("#pwForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#pwErr"); err.hidden = true;
    const password = $("#pwNew").value;
    if (password.length < 6) { err.textContent = tr("Choose a password with at least 6 characters."); err.hidden = false; $("#pwNew").focus(); return; }
    $("#pwSave").disabled = true;
    try {
      await call("POST", "/api/password", { password, current: $("#pwCur").value });
      await closeSheet($("#pwSheet"));
      toast(tr("Password saved"));
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    finally { $("#pwSave").disabled = false; }
  });

  $("#signOutBtn").addEventListener("click", async () => { try { await call("POST", "/api/logout"); } catch {} user = null; showSignedOut(); });

  // Install as an app
  let installEvt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (view === "family") renderInstall(); });
  function renderInstall() {
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    $("#installCard").hidden = standalone || (!installEvt && !ios);
    $("#installText").textContent = installEvt ? tr("Install The Weekly Table to open it like an app, full screen, straight from your home screen.")
      : tr("In Safari, tap the Share button, then “Add to Home Screen”. It then opens like an app, full screen.");
    $("#installBtn").hidden = !installEvt;
  }
  $("#installBtn").addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; renderInstall(); });

  // Connection keys for Claude (MCP)
  async function loadKeys() {
    let keys = [];
    try { keys = (await call("GET", "/api/tokens")).tokens; } catch (e) { console.error(e); }
    const when = (t) => (t ? dateFmt({ day: "numeric", month: "short", year: "numeric" }).format(new Date(t)) : tr("never"));
    $("#keys").innerHTML = keys.map((k) => `<div class="keyrow"><span class="meta"><strong>${esc(k.name)}</strong> · ${esc(tr("created {date}", { date: when(k.createdAt) }))} · ${esc(tr("last used {date}", { date: when(k.lastUsed) }))}</span><button type="button" class="iconbtn ghost" data-delkey="${esc(k.id)}" aria-label="${esc(tr("Remove this key"))}" title="${esc(tr("Remove"))}">${icon("trash")}</button></div>`).join("");
  }
  $("#newKeyBtn").addEventListener("click", async () => {
    const name = $("#keyName").value.trim() || "Claude Code";
    try {
      const d = await call("POST", "/api/tokens", { name });
      const cmd = `claude mcp add --transport http weekly-table ${location.origin}/mcp --header "Authorization: Bearer ${d.token}"`;
      $("#kKey").textContent = d.token; $("#kCmd").textContent = cmd;
      $("#kCopyKey").onclick = () => navigator.clipboard.writeText(d.token).then(() => toast(tr("Key copied")));
      $("#kCopyCmd").onclick = () => navigator.clipboard.writeText(cmd).then(() => toast(tr("Command copied")));
      openSheet($("#keySheet")); loadKeys();
    } catch (e) { console.error(e); toast(e.message); }
  });
  $("#keys").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-delkey]"); if (!t) return;
    if (!(await confirmSheet(tr("Remove this key?"), tr("Anything using it, like Claude, stops working until you create a new one.")))) return;
    try { await call("DELETE", `/api/tokens/${t.dataset.delkey}`); loadKeys(); toast(tr("Key removed")); } catch (ex) { console.error(ex); toast(ex.message); }
  });

  // ---------- page-wide taps ----------
  document.addEventListener("click", async (e) => {
    if (e.composedPath().some((n) => n.tagName === "DIALOG")) return; // sheets handle their own taps (even after they redraw)
    const t = e.target.closest("[data-act],[data-add],[data-cook],[data-face],[data-open-meal],[data-quick],[data-plan],[data-splan],[data-ropen],[data-sopen],[data-jump],[data-week]");
    if (!t) { const card = e.target.closest(".meal:not(.sk)"); if (card) openDetail({ kind: "meal", mealId: card.dataset.meal }); return; }
    const ds = t.dataset;
    if (ds.act === "add") return openAdd();
    if (ds.act === "kids") return openKids();
    if (ds.act === "newrecipe") return openRecipeForm();
    if (ds.add !== undefined) return openAdd({ dayIndex: Number(ds.add), slot: ds.slot || null });
    if (ds.cook) return toggleCooked(ds.cook);
    if (ds.face !== undefined) {
      const held = t.closest("[data-tmeal]")?.dataset.tmeal;
      if (held) { tonightHold = { id: held, until: Date.now() + 1400 }; setTimeout(renderTonight, 1500); }
      const m = meals.find((x) => dishKey(x) === ds.key); return setRating(ds.key, ds.kid, Number(ds.face), m?.title || "");
    }
    if (ds.openMeal) return openDetail({ kind: "meal", mealId: ds.openMeal });
    if (ds.quick) { const r = recipes.find((x) => x.id === ds.quick); if (r) quickPlan(r, Number(ds.day)); return; }
    if (ds.plan) return openAdd({ recipe: recipes.find((r) => r.id === ds.plan) });
    if (ds.splan) { const r = findShared(ds.splan); if (!r) return; try { openAdd({ recipe: await copyShared(r) }); } catch (ex) { toast(ex.message); } return; }
    if (ds.ropen) return openDetail({ kind: "mine", id: ds.ropen });
    if (ds.sopen) return openDetail({ kind: "shared", sid: ds.sopen });
    if (ds.jump !== undefined) { $(`#day-${ds.jump}`)?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" }); return; }
    if (ds.week) goWeek(addDays(weekStart, 7 * Number(ds.week)), Number(ds.week));
  });
  document.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".meal, .rcard")) { e.preventDefault(); e.target.click(); }
  });
  // Glass edges once the page scrolls.
  const onScroll = () => {
    $("#topbar").classList.toggle("scrolled", scrollY > 4);
    const s = $("#strip"); if (s.offsetParent) s.classList.toggle("stuck", s.getBoundingClientRect().top <= 1 && scrollY > 40);
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  // ---------- passkeys ----------
  // Sign in with Face ID, a fingerprint or the phone's code. A passkey belongs to one web address, so they're
  // only offered on the app's real address (the server says which).
  let pkOrigin = "";
  const pkReady = () => !!(window.PublicKeyCredential && navigator.credentials?.get) && !!pkOrigin && pkOrigin === location.origin;
  const b64u = (buf) => { let t = ""; for (const x of new Uint8Array(buf)) t += String.fromCharCode(x); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64u = (v) => Uint8Array.from(atob(String(v).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  // Safari only opens Face ID straight from a tap, with nothing to wait for first, so the server's
  // one-time challenge is fetched ahead of the tap.
  const pkPrep = {};
  const pkUrl = (kind) => (kind === "make" ? "/api/passkeys/register-options" : "/api/passkeys/login-options");
  function pkWarm(kind) {
    call("POST", pkUrl(kind)).then((d) => { pkPrep[kind] = { o: d.publicKey, at: Date.now() }; }).catch(() => {});
  }
  // Kept fresh while a passkey button is on screen, so a tap never has to wait for one.
  setInterval(() => {
    if (document.hidden) return;
    if (!user && !$("#pkWay").hidden) pkWarm("use");
    else if (user && $("#pkCard").offsetParent) pkWarm("make");
  }, 3 * 60e3);
  // Some browsers (Dia, for one) take the request and never open their passkey box, so the tap would
  // seem to do nothing. A box that opens takes the focus off the page: no blur means nothing came up.
  const PK_NOBOX_MAKE = /*i18n*/ "Nothing popping up? Some browsers, like Dia, can't make passkeys yet. Open The Weekly Table in Safari or Chrome to add one.";
  const PK_NOBOX_USE = /*i18n*/ "Nothing popping up? Some browsers, like Dia, can't use passkeys yet. Sign in with your password, or open The Weekly Table in Safari or Chrome.";
  function pkWatch(onSilent) {
    let shown = false;
    const onBlur = () => { shown = true; };
    addEventListener("blur", onBlur);
    const timer = setTimeout(() => { if (!shown) onSilent(); }, 4000);
    return () => { clearTimeout(timer); removeEventListener("blur", onBlur); return !shown; }; // true: no box was seen
  }
  function pkTake(kind) {
    const got = pkPrep[kind]; delete pkPrep[kind];
    return got && Date.now() - got.at < 4 * 60e3 ? got.o : null;
  }
  const forgetPasskey = (id) => { try { PublicKeyCredential.signalUnknownCredential?.({ rpId: location.hostname, credentialId: id })?.catch(() => {}); } catch {} };
  function deviceName() {
    const ua = navigator.userAgent;
    const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iPad"
      : /Android/.test(ua) ? tr("Android phone") : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? tr("Windows computer")
      : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? tr("Linux computer") : tr("This device");
    const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
    return br && !/iPhone|iPad/.test(dev) ? `${dev}, ${br}` : dev;
  }

  // Signing in with one: from the button, or picked straight from the email box's suggestions.
  let pkCtl = null;
  const pkStop = () => { const c = pkCtl; pkCtl = null; c?.abort(); };
  async function pkArm() {
    pkStop();
    const on = pkReady() && mode === "signin" && !user;
    $("#pkWay").hidden = !on;
    if (!on) return;
    pkWarm("use");
    let auto = false;
    try { auto = await PublicKeyCredential.isConditionalMediationAvailable?.(); } catch {}
    if (auto && !user && mode === "signin" && !pkCtl) pkSignIn(true);
  }
  async function pkSignIn(fromAutofill) {
    const err = $("#authErr");
    let o = fromAutofill ? null : pkTake("use");
    const late = !fromAutofill && !o; // had to fetch first: Safari then refuses, as the tap is too long ago
    pkStop();
    const ctl = new AbortController(); pkCtl = ctl;
    let cred, stop = () => false;
    try {
      if (!o) o = (await call("POST", pkUrl("use"))).publicKey;
      if (ctl.signal.aborted) return;
      if (!fromAutofill) stop = pkWatch(() => { if (pkCtl === ctl) { err.textContent = tr(PK_NOBOX_USE); err.hidden = false; } });
      cred = await navigator.credentials.get({ publicKey: { ...o, challenge: unb64u(o.challenge) }, signal: ctl.signal, ...(fromAutofill ? { mediation: "conditional" } : {}) });
    } catch (e) {
      const noBox = stop();
      if (ctl.signal.aborted || e.name === "AbortError") return;
      if (!fromAutofill) {
        err.textContent = e.status ? e.message
          : e.name !== "NotAllowedError" ? tr("Passkeys don't work in this browser. Sign in with your password.")
          : !noBox ? tr("No passkey was used. Try again, or sign in with your password.")
          : late ? tr("Ready now. Tap Sign in with a passkey again.") : tr(PK_NOBOX_USE);
        err.hidden = false;
        pkArm();
      }
      return;
    } finally { stop(); if (pkCtl === ctl) pkCtl = null; }
    if (!cred) return;
    const r = cred.response;
    err.hidden = true;
    try {
      const d = await call("POST", "/api/passkeys/login", {
        id: cred.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature),
        userHandle: r.userHandle ? b64u(r.userHandle) : "", remember: $("#aRemember").checked,
      });
      showSignedIn(d.user);
    } catch (ex) {
      if (ex.status === 404) forgetPasskey(cred.id);
      err.textContent = ex.message; err.hidden = false;
      pkArm();
    }
  }
  $("#pkBtn").addEventListener("click", () => pkSignIn(false));

  // Making one: from Family & settings, or when offered once after signing in with a password.
  let pkMakeCtl = null;
  async function addPasskey() {
    const note = $("#pkNote"); note.hidden = true;
    // Said under the button in Family & settings, or as a toast when the offer after signing in asked.
    const say = (msg) => { if ($("#pkCard").offsetParent) { note.textContent = msg; note.hidden = false; } else toast(msg, { label: tr("OK"), run() {} }); };
    pkMakeCtl?.abort(); // a second tap replaces a request the browser never answered
    const ctl = new AbortController(); pkMakeCtl = ctl;
    let o = pkTake("make"), cred, stop = () => false;
    const late = !o;
    try {
      if (!o) o = (await call("POST", pkUrl("make"))).publicKey;
      stop = pkWatch(() => { if (pkMakeCtl === ctl) say(tr(PK_NOBOX_MAKE)); });
      cred = await navigator.credentials.create({ signal: ctl.signal, publicKey: {
        ...o, challenge: unb64u(o.challenge), user: { ...o.user, id: unb64u(o.user.id) },
        excludeCredentials: (o.excludeCredentials || []).map((c) => ({ ...c, id: unb64u(c.id) })),
      } });
    } catch (e) {
      const noBox = stop();
      pkWarm("make");
      if (ctl.signal.aborted) return;
      if (e.name === "InvalidStateError") return toast(tr("This device already has a passkey for you."));
      if (e.name === "NotAllowedError" || e.name === "AbortError") { // cancelled, unless no box ever opened
        if (noBox) say(late ? tr("Ready now. Tap Add a passkey again.") : tr(PK_NOBOX_MAKE));
        return;
      }
      return say(e.status ? e.message : tr("This browser couldn't make a passkey. Try Safari or Chrome."));
    } finally { stop(); if (pkMakeCtl === ctl) pkMakeCtl = null; }
    note.hidden = true;
    pkWarm("make");
    if (!cred) return;
    try {
      const r = cred.response;
      const d = await call("POST", "/api/passkeys/register", {
        clientDataJSON: b64u(r.clientDataJSON), attestationObject: b64u(r.attestationObject),
        transports: r.getTransports?.() || [], name: deviceName(),
      });
      renderPasskeys(d.passkeys);
      toast(tr("Passkey added. Next time, sign in with it."));
    } catch (ex) { toast(ex.message); }
  }
  function renderPasskeys(list) {
    const when = (t) => dateFmt({ day: "numeric", month: "short", year: "numeric" }).format(new Date(t));
    $("#pkList").innerHTML = list.map((k) => `<div class="keyrow"><span class="meta"><strong>${esc(k.name)}</strong> · ${esc(tr("added {date}", { date: when(k.createdAt) }))}${k.lastUsed ? ` · ${esc(tr("last used {date}", { date: when(k.lastUsed) }))}` : ""}</span><button type="button" class="iconbtn ghost" data-delpk="${esc(k.id)}" aria-label="${esc(tr("Remove this passkey"))}" title="${esc(tr("Remove"))}">${icon("trash")}</button></div>`).join("");
  }
  async function loadPasskeys() {
    const card = $("#pkCard");
    card.hidden = !user || !!user.demo || !pkReady();
    if (card.hidden) return;
    pkWarm("make");
    try { renderPasskeys((await call("GET", "/api/passkeys")).passkeys); } catch (e) { console.error(e); }
  }
  $("#pkAdd").addEventListener("click", () => addPasskey());
  $("#pkList").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-delpk]"); if (!t) return;
    const id = t.dataset.delpk;
    if (!(await confirmSheet(tr("Remove this passkey?"), tr("It won't sign you in anymore. You can add a new one any time.")))) return;
    try { renderPasskeys((await call("DELETE", `/api/passkeys/${id}`)).passkeys); forgetPasskey(id); toast(tr("Passkey removed")); }
    catch (ex) { toast(ex.message); }
  });
  // Asked once per device, after signing in with a password, where the device can unlock with Face ID or a fingerprint.
  const PK_ASKED = "wt-pk-asked";
  async function pkOffer() {
    if (!user || user.demo || !pkReady()) return;
    try { if (localStorage.getItem(PK_ASKED)) return; } catch { return; }
    let can = false;
    try { can = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch {}
    if (!can) return;
    try { localStorage.setItem(PK_ASKED, "1"); } catch {}
    pkWarm("make");
    setTimeout(() => {
      if (!user || $$("dialog[open]").length) return;
      confirmSheet(tr("Sign in faster next time?"), tr("Add a passkey and you'll sign in with Face ID, your fingerprint or your phone's code. No password to type."), tr("Add a passkey"), addPasskey, tr("Not now"));
    }, 1400);
  }

  // ---------- sign in / sign up ----------
  let mode = "signin", mailOn = false;
  function setMode(m) {
    mode = m;
    $("#nameField").hidden = m !== "signup";
    $("#authTitle").textContent = m === "signup" ? tr("Create your account") : tr("Welcome back");
    $("#authIntro").textContent = m === "signup" ? tr("Free. Your week stays within your family. Recipes you save are shared with other families unless you say otherwise.") : tr("Sign in to see your week and your recipe box on any device.");
    $("#forgotHint").hidden = m === "signup" || mailOn;
    $("#forgotRow").hidden = m === "signup" || !mailOn;
    $("#authOk").hidden = true;
    $("#authSubmit").textContent = m === "signup" ? tr("Create account") : tr("Sign in");
    $("#switchRow").innerHTML = m === "signup" ? `${esc(tr("Already have an account?"))} <button type="button" class="linkbtn" id="toSignIn">${esc(tr("Sign in"))}</button>` : `${esc(tr("New here?"))} <button type="button" class="linkbtn" id="toSignUp">${esc(tr("Create an account"))}</button>`;
    $("#aPass").autocomplete = m === "signup" ? "new-password" : "current-password";
    $("#aEmail").autocomplete = m === "signup" ? "email" : "username webauthn"; // "webauthn": passkeys show up in its suggestions
    $("#authErr").hidden = true;
    if (saveInfo && !pendingJoin()) $("#joinNote").textContent = saveNoteText();
    pkArm();
  }
  $("#landing").addEventListener("click", (e) => { if (e.target.id === "toSignUp") setMode("signup"); if (e.target.id === "toSignIn") setMode("signin"); });
  // Forgot your password? A link to choose a new one arrives by email (when the app has email set up).
  $("#forgotBtn").addEventListener("click", () => formSheet({
    title: tr("Forgot your password?"),
    text: tr("Type the email you sign in with. We'll send you a link to choose a new password."),
    fields: [{ label: tr("Email"), type: "email", value: $("#aEmail").value.trim(), autocomplete: "email", placeholder: tr("you@example.com") }],
    ok: tr("Send me a link"),
    async submit([email]) {
      await call("POST", "/api/forgot", { email: email.trim() });
      $("#authErr").hidden = true;
      $("#authOk").textContent = tr("Check your email. If {email} has an account, a link to choose a new password is on its way. It works for one hour. No email after a few minutes? Look in your spam folder.", { email: email.trim() });
      $("#authOk").hidden = false;
    },
  }));
  $("#authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#authErr"); err.hidden = true;
    const email = $("#aEmail").value.trim(), password = $("#aPass").value;
    if (!email || !password) { err.textContent = tr("Fill in your email and password."); err.hidden = false; return; }
    $("#authSubmit").disabled = true;
    try {
      const d = await call("POST", mode === "signup" ? "/api/signup" : "/api/login", { email, password, name: $("#aName").value.trim(), today: isoDate(new Date()), remember: $("#aRemember").checked, ...(mode === "signup" ? { lang: WTi18n.lang } : {}) });
      // A brand-new account that came from an invite joins that family straight away.
      const token = pendingJoin();
      if (token && mode === "signup" && !d.user.demo) {
        clearJoin();
        try { const j = await call("POST", "/api/join", { token }); showSignedIn(j.user); toast(j.user.family.name ? tr("Welcome to {family}", { family: j.user.family.name }) : tr("Welcome to the family")); }
        catch (ex) { showSignedIn(d.user); toast(ex.message); }
        pkOffer();
        return;
      }
      showSignedIn(d.user);
      if (d.user.demo) setTimeout(() => toast(tr("Welcome to the demo. Try anything: this copy is all yours."), { label: tr("Got it"), run() {} }), 900);
      else pkOffer();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    finally { $("#authSubmit").disabled = false; }
  });

  // Signed in: shows the app. Returns false when the page reloads first, to show the account's own language.
  function showSignedIn(u) {
    if (langFollow(u)) return false;
    user = u; kids = u.kids || [];
    pkStop();
    $("#landing").hidden = true; $("#app").hidden = false;
    $("#meBtn").textContent = initial(u.name || u.email);
    weekStart = mondayOf(new Date()); meals = []; recipes = []; shared = []; ratings = {}; loadingWeek = true; weekCache.clear();
    fam = null; shopCache.clear(); lastSync = Date.now();
    view = ""; route();
    loadRecipes(); loadWeek(); loadShared(); loadRatings();
    loadFamily().then(offerJoin);
    takeSave();
    return true;
  }
  function showSignedOut() {
    for (const d of $$("dialog[open]")) d.close();
    document.documentElement.style.overflow = "";
    $("#landing").hidden = false; $("#app").hidden = true;
    $("#aPass").value = ""; setMode("signin");
    showJoinNote();
  }

  // ---------- joining a family from an invite link (#join=...) ----------
  const JOIN_KEY = "wt-join";
  const pendingJoin = () => { try { return sessionStorage.getItem(JOIN_KEY) || ""; } catch { return ""; } };
  const clearJoin = () => { try { sessionStorage.removeItem(JOIN_KEY); } catch {} };
  const joinFromLink = /^#join=([A-Za-z0-9_-]{16,})$/.exec(location.hash)?.[1];
  if (joinFromLink) {
    try { sessionStorage.setItem(JOIN_KEY, joinFromLink); } catch {}
    history.replaceState(null, "", location.pathname + "#week");
  }
  // Signed out: say who invited them, and start on "create an account".
  async function showJoinNote() {
    const token = pendingJoin(), note = $("#joinNote");
    if (!token) { note.hidden = true; return showSaveNote(); }
    try {
      const info = await call("POST", "/api/join-info", { token });
      if (user) return;
      note.textContent = info.by ? tr("{name} invited you to join {family}. Create an account, or sign in if you already have one, and you're in.", { name: info.by, family: info.family })
        : tr("Someone invited you to join {family}. Create an account, or sign in if you already have one, and you're in.", { family: info.family });
      note.hidden = false; setMode("signup");
    } catch (e) { clearJoin(); note.textContent = e.message; note.hidden = false; }
  }
  // Signed in: ask first, since joining changes which week they see.
  async function offerJoin() {
    const token = pendingJoin(); if (!token || !user) return;
    clearJoin();
    let info;
    try { info = await call("POST", "/api/join-info", { token }); } catch (e) { toast(e.message); return; }
    if (info.already) { toast(tr("You're already in {family}", { family: info.family })); return; }
    if (user.demo) { toast(tr("To join a family, sign out of the demo and open the invite again.")); return; }
    const alone = !together();
    const text = [info.by ? tr("{name} invited you.", { name: info.by }) : "", tr("You'll share one week, one recipe box, one shopping list and the kids' ratings."),
      alone ? tr("Your recipes, meals and ratings come with you.")
        : fam?.name ? tr("You'll leave {family}, and what's planned there stays with them.", { family: fam.name }) : tr("You'll leave your current family, and what's planned there stays with them.")].filter(Boolean).join(" ");
    if (!(await confirmSheet(tr("Join {family}?", { family: info.family }), text, tr("Join")))) return;
    try { const d = await call("POST", "/api/join", { token }); showSignedIn(d.user); toast(tr("Welcome to {family}", { family: info.family })); }
    catch (e) { toast(e.message); }
  }

  // ---------- saving a recipe someone shared (the page /s/<token> sends people to #save=<token>) ----------
  // Signed out: the sign-up screen says which recipe is waiting. Once signed in (or signed up), it's saved
  // to their box and opened.
  const SAVE_KEY = "wt-save";
  let saveMemo = "", saveInfo = null;
  const pendingSave = () => { try { return sessionStorage.getItem(SAVE_KEY) || saveMemo; } catch { return saveMemo; } };
  const clearSave = () => { saveMemo = ""; saveInfo = null; try { sessionStorage.removeItem(SAVE_KEY); } catch {} };
  const saveFromLink = /^#save=([A-Za-z0-9_-]{10,40})(&signin)?$/.exec(location.hash);
  if (saveFromLink) {
    saveMemo = saveFromLink[1];
    try { sessionStorage.setItem(SAVE_KEY, saveMemo); } catch {}
    history.replaceState(null, "", location.pathname + "#recipes");
  }
  const saveNoteText = () => (mode === "signup" ? tr("Create a free account and “{title}” goes straight into your recipe box.", { title: saveInfo.title })
    : tr("Sign in and “{title}” goes straight into your recipe box.", { title: saveInfo.title }));
  async function showSaveNote() {
    const token = pendingSave(), note = $("#joinNote"); if (!token) return;
    try {
      saveInfo = await call("GET", `/api/s/${encodeURIComponent(token)}`);
      if (user) return;
      setMode(saveFromLink?.[2] ? "signin" : "signup");
      note.textContent = saveNoteText(); note.hidden = false;
      // On a phone the form sits below the welcome text: they came to sign up, so bring it into view.
      if (phoneMQ.matches) setTimeout(() => $(".authcard").scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" }), 250);
    } catch (e) { clearSave(); note.textContent = e.message; note.hidden = false; }
  }
  async function takeSave() {
    const token = pendingSave(); if (!token || !user) return;
    clearSave();
    try {
      const d = await call("POST", `/api/s/${encodeURIComponent(token)}/save`);
      await loadRecipes();
      if (view !== "recipes") location.hash = "#recipes";
      openDetail({ kind: "mine", id: d.recipe.id });
      haptic();
      toast(d.already ? tr("It's already in your recipe box") : tr("Saved to your recipe box"));
    } catch (e) { toast(e.message); }
  }

  // ---------- staying in step with the rest of the family ----------
  let lastSync = 0;
  function syncNow(force = false) {
    if (!user || document.visibilityState !== "visible" || writing > 0) return;
    if (!force && Date.now() - lastSync < 15000) return;
    if ($$("dialog[open]").length || document.activeElement?.matches?.("input, textarea")) return; // never change things under someone's fingers
    lastSync = Date.now();
    loadWeek(); loadRecipes(); loadRatings(); loadFamily();
    if (view === "shop") loadShop(curIso());
    if (view === "family") loadDevices();
  }
  document.addEventListener("visibilitychange", () => syncNow());
  window.addEventListener("focus", () => syncNow());
  setInterval(() => { if (together()) syncNow(true); }, 30000);

  // ---------- the language: chosen on this device or in Family & settings, and kept with the account ----------
  const LANG_TRIED = "wt-lang-tried", NEW_PW = "wt-new-pw";
  const session = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k) || ""; if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch {} return ""; };
  // The account's language wins: switch this device to it (one reload). An account without one takes this device's choice.
  // Returns true when the page is reloading.
  function langFollow(u) {
    const want = u?.lang || "";
    if (want && WTi18n.CODES.includes(want) && want !== WTi18n.lang) {
      WTi18n.remember(want);
      // Only when the reload will really show it, and once per tab, so a blocked storage can never loop.
      if (WTi18n.stored() === want && session(LANG_TRIED) !== want) { session(LANG_TRIED, want); location.reload(); return true; }
      return false;
    }
    session(LANG_TRIED, null);
    const mine = WTi18n.stored();
    if (!want && u && !u.demo && WTi18n.CODES.includes(mine)) {
      call("PUT", "/api/prefs", { lang: mine }).then((d) => { if (user && d.lang) user.lang = d.lang; }).catch((e) => console.error(e));
    }
    return false;
  }
  const langOptions = () => WTi18n.LANGS.map((l) => `<option value="${esc(l.code)}" lang="${esc(l.code)}" translate="no">${esc(l.name)}</option>`).join("");
  // Signed out: the little picker in the corner of the welcome page.
  $("#langPick").addEventListener("change", (e) => {
    const code = e.target.value; if (code === WTi18n.lang) return;
    WTi18n.remember(code); location.reload();
  });
  // Family & settings: language (the page reloads in it) and measures.
  function renderPrefs() {
    const sl = $("#setLang");
    if (!sl.options.length) sl.innerHTML = langOptions();
    sl.value = WTi18n.lang; sl.disabled = false;
    $("#setUnits").value = user?.units === "metric" ? "metric" : "";
  }
  $("#setLang").addEventListener("change", async (e) => {
    const sl = e.target, code = sl.value; if (code === WTi18n.lang) return;
    sl.disabled = true;
    try {
      await call("PUT", "/api/prefs", { lang: code });
      WTi18n.remember(code); location.reload();
    } catch (ex) { toast(ex.message); sl.value = WTi18n.lang; sl.disabled = false; }
  });
  $("#setUnits").addEventListener("change", async (e) => {
    const units = e.target.value === "metric" ? "metric" : "", before = user?.units || "";
    try {
      const d = await call("PUT", "/api/prefs", { units });
      if (user) user.units = typeof d.units === "string" ? d.units : units;
      for (const v of recipeView.values()) delete v.metric; // every recipe follows the new choice again
      toast(tr("Saved"));
    } catch (ex) { toast(ex.message); e.target.value = before; }
  });

  // ---------- start ----------
  // A one-time sign-in link (#signin=...) signs in once, then asks for a new password.
  const linkToken = /^#signin=([A-Za-z0-9_-]{16,})$/.exec(location.hash)?.[1];
  if (linkToken) history.replaceState(null, "", location.pathname + "#week");
  const meFlags = (d) => { mailOn = !!d.mail; pkOrigin = d.passkeys || ""; serverTranslate = !!d.translate; };
  // After a reload for the language: the sign-in link's "choose a new password" still comes up.
  const askNewPassword = () => { if (session(NEW_PW)) { session(NEW_PW, null); setTimeout(() => openPasswordSheet(true), 500); } };
  async function boot() {
    // Who is signed in is asked while the words for the chosen language load; nothing is drawn before both are known.
    const me = linkToken ? null : call("GET", "/api/me");
    me?.catch(() => {});
    try { await WTi18n.ready; } catch (e) { console.error(e); }
    setupDates();
    try { WTi18n.apply(document.body); } catch (e) { console.error(e); }
    hydrate();
    $("#langPick").innerHTML = langOptions(); $("#langPick").value = WTi18n.lang;
    setMode("signin");
    if (linkToken) {
      call("POST", "/api/link-login", { token: linkToken })
        .then((d) => {
          if (!showSignedIn(d.user)) { if (d.choosePassword) session(NEW_PW, "1"); return; }
          if (d.choosePassword) setTimeout(() => openPasswordSheet(true), 500);
          call("GET", "/api/me").then((m) => { serverTranslate = !!m.translate; }).catch(() => {});
        })
        .catch((ex) => {
          showSignedOut(); $("#authErr").textContent = ex.message; $("#authErr").hidden = false;
          call("GET", "/api/me").then((d) => { meFlags(d); $("#forgotHint").hidden = mailOn; $("#forgotRow").hidden = !mailOn; pkArm(); }).catch(() => {});
        });
    } else me.then((d) => { meFlags(d); if (!d.user) showSignedOut(); else if (showSignedIn(d.user)) askNewPassword(); }).catch(showSignedOut);
  }
  boot().catch((e) => console.error(e));
  // Opening a sign-in link in a tab that already shows the app only changes the #, so start fresh.
  window.addEventListener("hashchange", () => { if (/^#(signin|join|save)=/.test(location.hash)) location.reload(); });
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
})();
