// The app's own words in each person's language: English, French, Swedish, German or Spanish.
//
// The English text is the key, so the code stays readable:
//   tr("Add a meal")                          → "Ajouter un repas"
//   tr("Added to {day}", { day })            → "Ajouté à lundi"
//   tn(3, "{n} recipe", "{n} recipes")        → "3 recettes"   (key: "{n} recipe|{n} recipes")
// Dictionaries are /lang/<code>.json: { "Add a meal": "Ajouter un repas", "{n} recipe|{n} recipes": { "one": "...", "other": "..." } }.
// A missing entry falls back to the English, never to a blank.
// Used in the browser (window.WTi18n) and on the server (require), which makes one translator per language.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.WTi18n = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const LANGS = [
    { code: "en", name: "English", locale: "en-GB" },
    { code: "fr", name: "Français", locale: "fr-FR" },
    { code: "sv", name: "Svenska", locale: "sv-SE" },
    { code: "de", name: "Deutsch", locale: "de-DE" },
    { code: "es", name: "Español", locale: "es-ES" },
  ];
  const CODES = LANGS.map((l) => l.code);
  const known = (c) => CODES.includes(c);

  // The first supported language in a list like navigator.languages or an Accept-Language header.
  function pick(list) {
    const items = Array.isArray(list) ? list : String(list || "").split(",").map((s) => s.split(";")[0]);
    for (const l of items) { const c = String(l || "").trim().toLowerCase().slice(0, 2); if (known(c)) return c; }
    return "en";
  }

  const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)) : String(s));

  // One translator for one language.
  function make(code, dict) {
    code = known(code) ? code : "en";
    dict = dict || {};
    const info = LANGS.find((l) => l.code === code);
    const plural = new Intl.PluralRules(info.locale);
    const tr = (en, vars) => { const v = dict[en]; return fill(typeof v === "string" && v ? v : en, vars); };
    const tn = (n, one, other, vars) => {
      const all = Object.assign({ n }, vars);
      const v = dict[one + "|" + other];
      if (v && typeof v === "object") { const f = v[plural.select(n)] || v.other || v.one; if (f) return fill(f, all); }
      return fill(n === 1 ? one : other, all);
    };
    return {
      lang: code, tr, tn,
      locale: code === "en" && typeof navigator !== "undefined" && /^en\b/i.test(navigator.language || "") ? navigator.language : info.locale,
      // "1.5" or "1,5" as people write it in that language.
      num: (s) => (code === "en" ? String(s) : String(s).replace(".", ",")),
      comma: code !== "en",
    };
  }

  const api = { LANGS, CODES, pick, make, fill };

  // ---------- browser ----------
  if (typeof document !== "undefined" && typeof window !== "undefined") {
    const KEY = "wt-lang";
    const choose = () => {
      const forced = document.documentElement.getAttribute("data-lang"); // set by the server on the shared page
      if (known(forced)) return forced;
      try { const s = localStorage.getItem(KEY); if (known(s)) return s; } catch {}
      return pick(navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]);
    };
    let cur = make("en", {});
    const use = (t) => {
      cur = t;
      Object.assign(api, { lang: t.lang, tr: t.tr, tn: t.tn, locale: t.locale, num: t.num, comma: t.comma });
      document.documentElement.lang = t.lang;
    };
    use(cur);
    const load = (code) => code === "en" ? Promise.resolve({})
      : fetch(`/lang/${code}.json`, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    api.ready = load(choose()).then((d) => { use(make(choose(), d)); return api; });

    // Save a choice on this device. The app reloads afterwards, so every screen is redrawn in the new language.
    api.remember = (code) => { try { if (known(code)) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY); } catch {} };
    api.stored = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };

    // Translate the fixed words already in the page (text, placeholders, titles, labels).
    // Anything inside translate="no" is left alone: names, recipe text and other things people typed.
    const ATTRS = ["placeholder", "title", "aria-label", "alt", "content"];
    api.apply = (rootEl) => {
      if (cur.lang === "en") return;
      const base = rootEl || document.body;
      const skip = (el) => !!(el && el.closest && el.closest('[translate="no"],script,style,textarea'));
      const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const n of nodes) {
        const raw = n.nodeValue, key = raw.replace(/\s+/g, " ").trim();
        if (!key || !/[A-Za-z]/.test(key) || skip(n.parentElement)) continue;
        const t = cur.tr(key);
        if (t !== key) n.nodeValue = raw.replace(raw.trim(), t);
      }
      const els = base.querySelectorAll ? base.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(",")) : [];
      for (const el of els) {
        if (skip(el)) continue;
        for (const a of ATTRS) {
          if (a === "content" && el.tagName !== "META") continue;
          const v = el.getAttribute(a); if (!v || !/[A-Za-z]/.test(v)) continue;
          const t = cur.tr(v.trim()); if (t !== v.trim()) el.setAttribute(a, t);
        }
      }
      if (base === document.body || base === document.documentElement) { const t = cur.tr(document.title); if (t) document.title = t; }
    };
  }
  return api;
});
