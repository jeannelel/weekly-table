// Reading a recipe from a link. Tries, in order of trust:
//   1. a few sites with their own ways in (Substack posts and Notes, YouTube, TikTok),
//   2. the recipe card a website publishes for search engines (JSON-LD, microdata),
//      improved with the groups shown in common recipe plugins (WP Recipe Maker, Tasty, Mediavine),
//   3. the recipe written out in the page itself (headings and lists, in many languages),
//   4. when the website refuses us: a public page reader (r.jina.ai) and the Internet Archive.
// The result is one recipe in the shape of RecipeText.parse(), plus where it came from and any warning.
"use strict";
const RT = require("../public/recipe-text.js");
const H = require("./html.js");
const { fetchPage, fetchJson, FetchError } = require("./fetch.js");

const { plain, lines: htmlLines, niceDuration, niceYield, itemCount } = RT;

// ---------- JSON-LD ----------
// Many sites publish JSON-LD that isn't quite JSON: raw line breaks inside strings, trailing commas, comments.
function lenientJson(s) {
  s = String(s || "").trim().replace(/^<!--|-->$/g, "").replace(/^\s*\/\*\s*<!\[CDATA\[\s*\*\/|\/\*\s*\]\]>\s*\*\/\s*$/g, "").trim();
  try { return JSON.parse(s); } catch {}
  // Escape control characters inside strings (a raw line break becomes \n), drop trailing commas.
  let out = "", inStr = false, esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === "\\") { esc = true; out += ch; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      const c = ch.charCodeAt(0);
      out += c < 0x20 ? (ch === "\n" ? "\\n" : ch === "\t" ? "\\t" : ch === "\r" ? "" : " ") : ch;
    } else { if (ch === '"') inStr = true; out += ch; }
  }
  try { return JSON.parse(out.replace(/,\s*([}\]])/g, "$1")); } catch {}
  return null;
}
function jsonLdBlocks(html) {
  const out = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m; while ((m = re.exec(html))) { const d = lenientJson(m[1]); if (d) out.push(d); }
  return out;
}
const typesOf = (n) => [].concat(n?.["@type"] || []).map((t) => String(t).replace(/^.*[/#]/, "").toLowerCase());
function collectNodes(data) {
  const all = [], ids = new Map();
  const visit = (n, depth) => {
    if (!n || depth > 10) return;
    if (Array.isArray(n)) { n.forEach((x) => visit(x, depth + 1)); return; }
    if (typeof n !== "object") return;
    all.push(n);
    if (n["@id"] && Object.keys(n).length > 1) ids.set(n["@id"], n);
    for (const v of Object.values(n)) if (v && typeof v === "object") visit(v, depth + 1);
  };
  visit(data, 0);
  return { all, ids };
}
const resolve = (v, ids) => (v && typeof v === "object" && !Array.isArray(v) && v["@id"] && Object.keys(v).length === 1 && ids.has(v["@id"]) ? ids.get(v["@id"]) : v);

function imageOf(v, ids, depth = 0) {
  if (!v || depth > 4) return "";
  v = resolve(v, ids);
  if (typeof v === "string") return /^https?:\/\//.test(v.trim()) ? v.trim() : /^\/\//.test(v.trim()) ? "https:" + v.trim() : "";
  if (Array.isArray(v)) {
    // Prefer the largest picture the card names.
    const objs = v.map((x) => resolve(x, ids)).filter((x) => x && typeof x === "object" && Number(x.width));
    if (objs.length) { objs.sort((a, b) => Number(b.width) - Number(a.width)); const u = imageOf(objs[0], ids, depth + 1); if (u) return u; }
    for (const x of v) { const u = imageOf(x, ids, depth + 1); if (u) return u; }
    return "";
  }
  if (typeof v === "object") return imageOf(v.url || v.contentUrl || v.thumbnailUrl || v["@id"], ids, depth + 1);
  return "";
}

// recipeInstructions in all the shapes found in the wild → [{ name, items }].
function stepsOf(ins, ids) {
  const groups = [{ name: "", items: [] }];
  const add = (t) => { for (const s of RT.splitInlineSteps(t)) if (s) groups[groups.length - 1].items.push(s); };
  const walk = (x, depth = 0) => {
    if (!x || depth > 6) return;
    x = resolve(x, ids);
    if (typeof x === "string") { for (const l of htmlLines(x)) add(l.replace(/^-\s+/, "")); return; }
    if (Array.isArray(x)) { x.forEach((y) => walk(y, depth + 1)); return; }
    if (typeof x !== "object") return;
    const t = typesOf(x);
    if (t.includes("howtosection") || (x.itemListElement && (x.name || t.includes("itemlist")))) {
      const name = plain(x.name || "");
      if (name && depth > 0) groups.push({ name, items: [] });
      walk(x.itemListElement || x.steps, depth + 1);
      if (name && depth > 0) groups.push({ name: "", items: [] });
      return;
    }
    if (t.includes("howtotip")) return; // tips go to notes
    const text = x.text || x.description || "";
    if (x.itemListElement && !text) { walk(x.itemListElement, depth + 1); return; }
    const name = plain(x.name || "");
    let body = text ? htmlLines(text).join(" ") : name;
    // Some cards give each step a title as well: "Make the sauce" + "Warm the oil...".
    if (name && text && !plain(text).toLowerCase().startsWith(name.toLowerCase().replace(/[.…]+$/, "").slice(0, 30)) && name.length < 60 && !/^(step|étape|schritt|paso|passo)\s*\d+$/i.test(name)) body = `${name.replace(/[.:]$/, "")}: ${body}`;
    if (body) add(body);
  };
  walk(ins);
  return groups.filter((g) => g.items.length);
}
function tipsOf(ins, ids) {
  const out = [];
  const walk = (x, depth = 0) => {
    if (!x || depth > 6) return; x = resolve(x, ids);
    if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
    if (typeof x !== "object") return;
    if (typesOf(x).includes("howtotip")) { const t = plain(x.text || x.name); if (t) out.push(t); }
    walk(x.itemListElement, depth + 1);
  };
  walk(ins); return out;
}
// A flat ingredient list may hide group labels ("For the sauce:"): turn those into groups.
function groupIngredients(items) {
  const groups = [{ name: "", items: [] }];
  for (let t of items) {
    t = t.replace(/^[-–—*•·▪▢□☐◦‣]\s*/, "").trim();
    if (!t) continue;
    const label = /^(?:[-=*_#\s]*)(.{2,60}?)\s*[:：]\s*(?:[-=*_#\s]*)$/.exec(t) || /^[-=*_]{2,}\s*(.{2,50}?)\s*[-=*_]{2,}$/.exec(t) || (/^[A-ZÀ-Ý][A-ZÀ-Ý\s&'-]{2,40}$/.test(t) && !/\d/.test(t) ? [t, t] : null);
    if (label && !/\d/.test(label[1]) && RT.parseIngredient(label[1]).qty == null) {
      const name = label[1] === label[1].toUpperCase() ? label[1].charAt(0) + label[1].slice(1).toLowerCase() : label[1];
      if (groups[groups.length - 1].items.length) groups.push({ name, items: [] }); else groups[groups.length - 1].name = name;
      continue;
    }
    groups[groups.length - 1].items.push(t);
  }
  return groups.filter((g) => g.items.length);
}
function ingredientsOf(v) {
  let items = [];
  for (const x of [].concat(v || [])) {
    if (typeof x === "string") items.push(...htmlLines(x));
    else if (x && typeof x === "object") items.push(plain([x.value, x.unitText || x.unitCode, x.name || x.text].filter(Boolean).join(" ")));
  }
  return groupIngredients(items.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean));
}
function recipeFromLd(node, ids) {
  const r = RT.emptyRecipe();
  r.title = plain(node.name || node.headline || "");
  r.description = plain(node.description || "").slice(0, 700);
  const y = [].concat(node.recipeYield ?? node.yield ?? []).map((v) => plain(v)).filter(Boolean);
  r.yield = niceYield(y.find((s) => /\d/.test(s) && /[a-z]/i.test(s)) || y[0] || "");
  for (const [k, f] of [["prep", "prepTime"], ["cook", "cookTime"], ["total", "totalTime"]]) { const d = niceDuration(plain(node[f])); if (d) r.times[k] = d; }
  if (!r.times.cook && node.performTime) r.times.cook = niceDuration(plain(node.performTime));
  r.ingredients = ingredientsOf(node.recipeIngredient || node.ingredients);
  r.steps = stepsOf(node.recipeInstructions || node.instructions || node.step, ids);
  r.notes = tipsOf(node.recipeInstructions, ids);
  r.image = imageOf(node.image || node.thumbnailUrl, ids);
  const a = resolve([].concat(node.author || [])[0], ids); r.author = plain(typeof a === "string" ? a : a?.name || "");
  r.lang = String(node.inLanguage || "").slice(0, 10);
  return RT.tidy(r);
}
// A complete recipe always beats a partial one; among equals, more found is better (lists capped, so a page of links can't win).
const score = (r) => (!r || r.blockedPage || r.notFound ? 0 : (good(r) ? 1000 : 0) + Math.min(itemCount(r.ingredients), 40) * 2 + Math.min(itemCount(r.steps), 30) * 2 + (r.title ? 1 : 0));
function fromJsonLd(blocks) {
  let best = null, paywalled = false, article = null;
  for (const data of blocks) {
    const { all, ids } = collectNodes(data);
    for (const n of all) {
      const t = typesOf(n);
      if (n.isAccessibleForFree === false || String(n.isAccessibleForFree).toLowerCase() === "false") paywalled = true;
      if (!article && t.some((x) => /article|blogposting|webpage/.test(x)) && (n.headline || n.name)) article = n;
      if (t.includes("recipe")) { const r = recipeFromLd(n, ids); if (!best || score(r) > score(best)) best = r; }
    }
  }
  return { recipe: best, paywalled, article };
}

// ---------- microdata ----------
function fromMicrodata(doc) {
  const scope = H.find(doc, (n) => /schema\.org\/Recipe/i.test(n.attrs.itemtype || ""));
  if (!scope) return null;
  const r = RT.emptyRecipe();
  const props = (p) => H.findAll(scope, H.byProp(p));
  const val = (n) => n.attrs.content || n.attrs.datetime || n.attrs.value || H.line(n);
  r.title = props("name").map((n) => val(n))[0] || "";
  r.description = (props("description").map(val)[0] || "").slice(0, 700);
  r.yield = niceYield(props("recipeYield").map(val)[0] || "");
  for (const [k, p] of [["prep", "prepTime"], ["cook", "cookTime"], ["total", "totalTime"]]) { const d = niceDuration(props(p).map(val)[0]); if (d) r.times[k] = d; }
  r.ingredients = groupIngredients([...props("recipeIngredient"), ...props("ingredients")].map((n) => H.line(n)));
  const ins = props("recipeInstructions");
  const steps = [];
  for (const n of ins) {
    const lis = H.findAll(n, H.byTag("li"));
    if (lis.length) steps.push(...lis.map((li) => H.line(li)));
    else steps.push(...H.textOf(n).split("\n"));
  }
  r.steps = [{ name: "", items: steps.map((s) => s.trim()).filter(Boolean) }];
  const img = props("image")[0]; r.image = img ? (img.attrs.src || img.attrs.content || img.attrs.href || "") : "";
  return RT.tidy(r);
}

// ---------- recipe plugins (their HTML keeps ingredient groups that the JSON-LD flattens) ----------
const PLUGINS = [
  { // WP Recipe Maker
    card: (d) => H.find(d, H.byClass("wprm-recipe")) || H.find(d, H.byClassRe(/\bwprm-recipe-container\b/)),
    ingGroups: (c) => H.findAll(c, H.byClass("wprm-recipe-ingredient-group")).map((g) => ({ name: nameIn(g, "wprm-recipe-group-name"), items: H.findAll(g, H.byClass("wprm-recipe-ingredient")).map(ingLine) })),
    stepGroups: (c) => H.findAll(c, H.byClass("wprm-recipe-instruction-group")).map((g) => ({ name: nameIn(g, "wprm-recipe-group-name"), items: H.findAll(g, H.byClass("wprm-recipe-instruction")).map((li) => H.line(H.find(li, H.byClass("wprm-recipe-instruction-text")) || li)) })),
    notes: (c) => blockLines(H.find(c, H.byClass("wprm-recipe-notes"))),
    yield: (c) => { const s = H.find(c, H.byClass("wprm-recipe-servings")); if (!s) return ""; const u = H.find(c, H.byClass("wprm-recipe-servings-unit")); return `${H.line(s)} ${u ? H.line(u) : "servings"}`; },
  },
  { // Tasty Recipes
    card: (d) => H.find(d, H.byClass("tasty-recipes")) || H.find(d, H.byClassRe(/\btasty-recipes-entry-content\b/)),
    ingGroups: (c) => groupsUnderHeadings(H.find(c, H.byClassRe(/\btasty-recipes?-ingredients(-body)?\b/))),
    stepGroups: (c) => groupsUnderHeadings(H.find(c, H.byClassRe(/\btasty-recipes?-instructions(-body)?\b/))),
    notes: (c) => blockLines(H.find(c, H.byClassRe(/\btasty-recipes?-notes(-body)?\b/))),
  },
  { // Mediavine Create
    card: (d) => H.find(d, H.byClassRe(/\bmv-create-card\b/)),
    ingGroups: (c) => groupsUnderHeadings(H.find(c, H.byClassRe(/\bmv-create-ingredients\b/))),
    stepGroups: (c) => groupsUnderHeadings(H.find(c, H.byClassRe(/\bmv-create-instructions\b/))),
    notes: (c) => blockLines(H.find(c, H.byClassRe(/\bmv-create-notes(-content)?\b/))),
  },
  { // Older and smaller plugins: Easy Recipe, ZipList, Cooked, WP Ultimate Recipe, Yummly, Create
    card: (d) => H.find(d, H.byClassRe(/\b(easyrecipe|zlrecipe-container|cooked-recipe|wpurp-container|recipe-card|recipe-callout|recipe-summary|structured-ingredients)\b/)),
    ingGroups: (c) => groupsUnderHeadings(H.find(c, H.byClassRe(/\b(ingredients?|ingredient-list|recipe-ingredients|zlrecipe-ingredients-list|wpurp-recipe-ingredients|cooked-recipe-ingredients|structured-ingredients__list)\b/))),
    stepGroups: (c) => groupsUnderHeadings(H.find(c, H.byClassRe(/\b(instructions?|directions?|method|recipe-instructions|recipe-directions|zlrecipe-instructions-list|wpurp-recipe-instructions|cooked-recipe-directions)\b/))),
    notes: (c) => blockLines(H.find(c, H.byClassRe(/\b(recipe-notes|notes)\b/))),
  },
];
const nameIn = (g, c) => { const n = H.find(g, H.byClass(c)); return n ? H.line(n).replace(/[:：]\s*$/, "") : ""; };
const ingLine = (li) => H.line(li, { skip: (x) => H.hasClass(x, "wprm-checkbox-container") || x.tag === "input" }).replace(/^▢\s*/, "");
function blockLines(n) {
  if (!n) return [];
  return H.toLines(n).map((l) => l.replace(/^##\s+|^-\s+|^\d+\.\s+/, "")).filter((l) => l && !/^(notes?|recipe notes|tips)\s*:?$/i.test(l));
}
// A list section where headings (h3/h4/strong/p) name groups and <li>s are the items.
function groupsUnderHeadings(n) {
  if (!n) return [];
  const groups = [{ name: "", items: [] }];
  const go = (x) => {
    if (!H.isEl(x)) return;
    if (/^h[2-6]$/.test(x.tag) || (x.tag === "p" && H.find(x, H.byTag("strong", "b")) && H.line(x).length < 60 && !H.find(x, H.byTag("li")))) {
      const name = H.line(x).replace(/[:：]\s*$/, "");
      if (name) { if (groups[groups.length - 1].items.length) groups.push({ name, items: [] }); else groups[groups.length - 1].name = name; }
      return;
    }
    if (x.tag === "li") { const t = H.line(x); if (t) groups[groups.length - 1].items.push(t); return; }
    for (const c of x.children) go(c);
  };
  go(n);
  return groups.filter((g) => g.items.length);
}
function fromPlugins(doc) {
  for (const p of PLUGINS) {
    const card = p.card(doc); if (!card) continue;
    const r = RT.emptyRecipe();
    r.ingredients = p.ingGroups(card).filter((g) => g.items.length);
    r.steps = p.stepGroups(card).filter((g) => g.items.length);
    r.notes = p.notes ? p.notes(card) : [];
    r.yield = p.yield ? niceYield(p.yield(card)) : "";
    if (itemCount(r.ingredients) || itemCount(r.steps)) return RT.tidy(r);
  }
  return null;
}
// The card's flat JSON-LD list and the plugin's grouped list hold the same items: keep the groups.
function mergeGroups(base, extra, key) {
  const a = itemCount(base[key]), b = itemCount(extra[key]);
  if (!b) return;
  if (!a || (extra[key].length > base[key].length && Math.abs(a - b) <= Math.max(1, a * 0.15))) base[key] = extra[key];
}

// ---------- the page itself ----------
const NOISE = /(^|[\s_-])(comments?|comment-list|respond|share|sharing|social|related|newsletter|subscribe|signup|sidebar|widget|advert\w*|ads?|ad-?slot|adthrive|mediavine-ad|promo|breadcrumbs?|menu|navbar|nav|site-header|site-footer|footer|cookie|consent|popup|modal|jump-to|print-button|rating|reviews?|author-bio|post-meta|tags|pagination|toc|table-of-contents|wprm-recipe-jump|skip-link|visually-hidden|sr-only|screen-reader)([\s_-]|$)/i;
function mainOf(doc) {
  const pick = (pred) => { const all = H.findAll(doc, pred); return all.sort((a, b) => H.textOf(b).length - H.textOf(a).length)[0] || null; };
  return H.find(doc, H.byProp("articleBody")) || H.find(doc, H.byClassRe(/\b(available-content|body markup)\b/))
    || pick(H.byTag("article")) || H.find(doc, H.byTag("main"))
    || H.find(doc, H.byClassRe(/\b(entry-content|post-content|article-content|article-body|post-body|recipe-content|content-body|single-content)\b/))
    || H.find(doc, H.byTag("body")) || doc;
}
const skipNoise = (x) => ["nav", "header", "footer", "aside", "form", "button", "figure", "picture", "video", "audio", "dialog", "select"].includes(x.tag) && x.tag !== "header"
  || x.tag === "header" && !H.find(x, H.byTag("h1"))
  || NOISE.test(H.cls(x)) || NOISE.test(x.attrs.id || "") || x.attrs["aria-hidden"] === "true" || x.attrs.hidden !== undefined || /display\s*:\s*none/i.test(x.attrs.style || "");
// Only trusted with a real "Ingredients" heading and a believable number of items, so a menu,
// a list of links or a page of search results never turns into a recipe.
function believable(r) {
  if (!r) return null;
  const n = itemCount(r.ingredients);
  if (n < 2 || n > 60 || itemCount(r.steps) > 40) { r.ingredients = []; if (!n || n > 60) r.steps = []; }
  return r;
}
function fromPageText(doc) {
  const lines = H.toLines(mainOf(doc), { skip: skipNoise });
  return believable(RT.parse(lines.join("\n"), { intro: false, guess: false }));
}

// ---------- page facts ----------
function pageMeta(doc, html) {
  const m = H.meta(doc);
  const t = H.find(doc, H.byTag("title"));
  const h1 = H.find(doc, H.byTag("h1"));
  const canon = H.find(doc, (n) => n.tag === "link" && /(^|\s)canonical(\s|$)/i.test(n.attrs.rel || ""));
  const htmlEl = H.find(doc, H.byTag("html"));
  return {
    title: plain(m["og:title"] || m["twitter:title"] || (h1 && H.line(h1)) || (t && t.raw) || ""),
    image: m["og:image:secure_url"] || m["og:image"] || m["og:image:url"] || m["twitter:image"] || m["twitter:image:src"] || "",
    description: plain(m["og:description"] || m.description || m["twitter:description"] || ""),
    site: plain(m["og:site_name"] || m["application-name"] || ""),
    canonical: canon?.attrs.href || m["og:url"] || "",
    lang: (htmlEl?.attrs.lang || m["og:locale"] || "").slice(0, 10),
    substack: /substackcdn\.com|substack\.com\/(?:api|static)/.test(html.slice(0, 200000)),
  };
}
// Pages that stand in for the real one: a bot check, an "access denied", a "page not found".
const BLOCK_TITLE = /^(?:just a moment|attention required|access denied|are you a robot|security check|please verify|verify you are human|one more step|pardon our interruption|request blocked|forbidden|403 forbidden|captcha|toegang geblokkeerd|acc[eè]s (?:refus[eé]|bloqu[eé])|zugriff verweigert|accesso negato|acceso denegado|adgang n[æa]gtet|[aå]tkomst nekad)/i;
const GONE_TITLE = /(?:^|\b)(?:404|page not found|not found|page introuvable|page non trouv[eé]e|seite nicht gefunden|nicht gefunden|pagina non trovata|p[aá]gina no encontrada|pagina niet gevonden|siden (?:blev )?ikke fundet|sidan hittades inte|siden finnes ikke|teller leider leer)(?:\b|$)/i;
function cleanTitle(t, site) {
  t = plain(t);
  if (site) t = t.replace(new RegExp(`\\s*[|–—·:-]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
  return t.replace(/\s*[|–—]\s*[^|–—]{2,40}$/, (m) => (t.length - m.length > 8 ? "" : m)).replace(/^(recipe|recette|rezept|ricetta|receta|recept|opskrift)\s*[:：]\s*/i, "").trim();
}

// Everything we can learn from one HTML page.
function fromHtml(html, url) {
  const doc = H.parse(html);
  const meta = pageMeta(doc, html);
  const ld = fromJsonLd(jsonLdBlocks(html));
  const plugin = fromPlugins(doc);
  let r = ld.recipe, source = "recipe-card";
  if (r && plugin) { mergeGroups(r, plugin, "ingredients"); mergeGroups(r, plugin, "steps"); if (!r.notes.length) r.notes = plugin.notes; if (!r.yield) r.yield = plugin.yield; }
  if (!r || score(r) < 4) {
    const md = fromMicrodata(doc);
    if (score(md) > score(r)) r = md;
    if (plugin && score(plugin) > score(r)) r = plugin;
  }
  if (!r || (!itemCount(r.ingredients) && !itemCount(r.steps))) {
    const page = fromPageText(doc);
    if (score(page) > score(r)) { r = page; source = "page"; }
  }
  if (!r) r = RT.emptyRecipe();
  r.title = cleanTitle(r.title || meta.title || ld.article?.headline || "", meta.site);
  r.description = r.description || meta.description.slice(0, 500);
  r.image = r.image || meta.image;
  r.site = meta.site;
  r.lang = r.lang || meta.lang;
  r.canonical = meta.canonical;
  r.paywalled = ld.paywalled;
  r.source = source;
  r.isSubstack = meta.substack;
  const pageTitle = plain((H.find(doc, H.byTag("title")) || {}).raw || meta.title);
  if (!good(r)) { if (BLOCK_TITLE.test(pageTitle) || BLOCK_TITLE.test(meta.title)) r.blockedPage = true; else if (GONE_TITLE.test(pageTitle) || GONE_TITLE.test(meta.title)) r.notFound = true; }
  return r;
}

// ---------- sites with their own way in ----------
async function substackPost(origin, slug) {
  const p = await fetchJson(`${origin}/api/v1/posts/${encodeURIComponent(slug)}`, { timeout: 12000 });
  const doc = H.parse(p.body_html || "");
  const r = RT.parse(H.toLines(doc, { skip: (x) => H.hasClass(x, "subscription-widget-wrap") || H.hasClass(x, "subscribe-widget") || H.hasClass(x, "button-wrapper") || H.hasClass(x, "captioned-button-wrap") }).join("\n"), { intro: false });
  r.title = plain(p.title || "");
  r.description = plain(p.subtitle || p.description || "").slice(0, 500);
  r.image = p.cover_image || "";
  r.lang = p.language || "";
  r.site = plain(p.publishedBylines?.[0]?.name || "");
  const locked = p.audience === "only_paid" || p.audience === "founding";
  r.paywalled = locked && !!(p.truncated_body_text || !p.body_html || /paywall/i.test(p.body_html.slice(-3000)));
  r.canonical = p.canonical_url || "";
  r.source = "substack";
  return r;
}
async function substackNote(id) {
  const j = await fetchJson(`https://substack.com/api/v1/reader/comment/${id}`, { timeout: 12000 });
  const c = j?.item?.comment || j?.comment;
  if (!c) throw new FetchError("No note", "NOT_FOUND");
  const img = (c.attachments || []).find((a) => a.type === "image")?.imageUrl || "";
  const post = (c.attachments || []).find((a) => a.type === "post" && a.post)?.post;
  // A note pointing at a newsletter post: the recipe is in the post.
  if (post?.canonical_url) {
    try {
      const u = new URL(post.canonical_url);
      const r = await substackPost(u.origin, post.slug || u.pathname.split("/p/")[1]);
      r.image = r.image || post.cover_image || img;
      r.canonical = post.canonical_url;
      r.via = "note";
      return r;
    } catch {}
  }
  const r = RT.parse(c.body || "", { title: true });
  r.title = r.title || plain(post?.title || "");
  r.image = img || post?.cover_image || "";
  r.source = "substack";
  return r;
}
async function youtube(videoId) {
  const page = await fetchPage(`https://www.youtube.com/watch?v=${videoId}&hl=en`, { timeout: 12000 });
  const m = /ytInitialPlayerResponse\s*=\s*(\{[\s\S]+?\})\s*;\s*(?:var\s|<\/script>|if\s*\()/.exec(page.text);
  const pr = m ? lenientJson(m[1]) : null;
  const vd = pr?.videoDetails || {};
  const desc = vd.shortDescription || "";
  const r = RT.parse(desc, { intro: true });
  r.title = plain(vd.title || pageMeta(H.parse(page.text.slice(0, 300000)), "").title);
  const thumbs = vd.thumbnail?.thumbnails || [];
  r.image = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` || thumbs[thumbs.length - 1]?.url || "";
  r.description = itemCount(r.ingredients) ? "" : desc.split("\n").filter(Boolean).slice(0, 3).join(" ").slice(0, 400);
  r.source = "youtube";
  r.site = plain(vd.author || "");
  return r;
}
async function oembed(endpoint, url) {
  const j = await fetchJson(`${endpoint}?url=${encodeURIComponent(url)}&format=json`, { timeout: 10000 });
  const r = RT.parse(j.title || "", { title: false });
  r.title = itemCount(r.ingredients) ? "" : plain(j.title || "").split(/\n/)[0].slice(0, 100);
  r.image = j.thumbnail_url || "";
  r.site = plain(j.author_name || j.provider_name || "");
  r.source = "video";
  return r;
}

// ---------- fallbacks when a website refuses us ----------
async function viaReader(url) {
  const page = await fetchPage(`https://r.jina.ai/${url}`, { headers: { "X-Return-Format": "html", "Accept": "text/html", "User-Agent": "WeeklyTable/1.0" }, timeout: 20000, total: 22000 });
  if (page.status !== 200 || page.text.length < 500) return null;
  return fromHtml(page.text, url);
}
async function viaReaderText(url) {
  const page = await fetchPage(`https://r.jina.ai/${url}`, { headers: { "Accept": "text/plain", "User-Agent": "WeeklyTable/1.0" }, timeout: 18000 });
  if (page.status !== 200) return null;
  const head = page.text.slice(0, 1500);
  if (/^Warning: Target URL returned error (?:404|410)/m.test(head)) return { notFound: true };
  if (/^Warning: Target URL returned error [45]\d\d/m.test(head)) return null;
  const title = /^Title:\s*(.+)$/m.exec(page.text)?.[1] || "";
  const body = page.text.split(/^Markdown Content:\s*$/m)[1] || page.text;
  const r = believable(RT.parse(body, { intro: false, guess: false }));
  r.title = plain(title);
  r.source = "reader";
  if (!good(r) && GONE_TITLE.test(r.title)) return { notFound: true };
  if (!good(r) && BLOCK_TITLE.test(r.title)) return null;
  return r;
}
async function viaArchive(url) {
  const j = await fetchJson(`https://archive.org/wayback/available?url=${encodeURIComponent(url)}`, { timeout: 8000 });
  const snap = j?.archived_snapshots?.closest;
  if (!snap?.available || !snap.url) return null;
  const raw = snap.url.replace(/^http:/, "https:").replace(/\/web\/(\d+)\//, "/web/$1id_/");
  const page = await fetchPage(raw, { timeout: 15000 });
  if (page.status !== 200) return null;
  const r = fromHtml(page.text, url);
  r.archived = snap.timestamp ? `${snap.timestamp.slice(0, 4)}-${snap.timestamp.slice(4, 6)}-${snap.timestamp.slice(6, 8)}` : "";
  return r;
}

// ---------- putting it together ----------
const good = (r) => r && itemCount(r.ingredients) >= 2 && itemCount(r.steps) >= 1;
const some = (r) => r && (itemCount(r.ingredients) >= 2 || itemCount(r.steps) >= 2);
const cache = new Map(), inflight = new Map();
const CACHE_MS = 30 * 60e3;

async function readRecipe(input, { fresh = false } = {}) {
  const url = RT.cleanUrl(input);
  const hit = !fresh && cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  if (inflight.has(url)) return inflight.get(url);
  const p = readUncached(url).then((result) => {
    cache.set(url, { at: Date.now(), result });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return result;
  }).finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

async function readUncached(url) {
  let u;
  try { u = new URL(url); } catch { throw new FetchError("That link doesn't look right.", "BAD_URL"); }
  const host = u.hostname.replace(/^www\.|^m\./, "").toLowerCase();
  let r = null, blocked = false, error = null, page = null, goneElsewhere = false;
  try {
    // Sites with their own way in.
    let mm;
    if (host === "substack.com" && (mm = /\/note\/c-(\d+)/.exec(u.pathname))) r = await substackNote(mm[1]);
    else if (/\.substack\.com$/.test(host) && (mm = /^\/p\/([^/?#]+)/.exec(u.pathname))) r = await substackPost(u.origin, mm[1]);
    else if (host === "substack.com" && (mm = /^\/home\/post\/p-(\d+)/.exec(u.pathname))) r = null;
    else if ((host === "youtube.com" || host === "music.youtube.com") && (mm = /^\/(?:watch|shorts\/([\w-]{6,}))/.exec(u.pathname))) r = await youtube(mm[1] || u.searchParams.get("v"));
    else if (host === "tiktok.com" || host === "vm.tiktok.com") r = await oembed("https://www.tiktok.com/oembed", url);
  } catch (e) { error = e; }
  if (!good(r)) {
    try {
      page = await fetchPage(url, { timeout: 12000, total: 16000 });
      if (page.status === 200 && page.text.length > 300) {
        const fromPage = fromHtml(page.text, url);
        // A Substack newsletter on its own domain: its API has the full free text.
        if (fromPage.isSubstack && !good(fromPage) && /^\/p\/[^/]+/.test(new URL(page.url).pathname)) {
          try { const s = await substackPost(new URL(page.url).origin, new URL(page.url).pathname.split("/")[2]); if (score(s) >= score(fromPage)) r = s; } catch {}
        }
        if (fromPage.blockedPage) blocked = true;
        else if (fromPage.notFound) error = new FetchError("That page doesn't exist any more (the website says it's gone).", "GONE", 404);
        else if (score(fromPage) > score(r) || !r) r = fromPage;
      } else if ([401, 402, 403, 406, 429, 451, 503].includes(page.status) || (page.status === 200 && page.text.length <= 300)) blocked = true;
      else if (page.status === 404 || page.status === 410) error = new FetchError("That page doesn't exist any more (the website says it's gone).", "GONE", page.status);
      else blocked = true;
    } catch (e) {
      if (e.code === "PRIVATE" || e.code === "BAD_URL") throw e;
      error = error || e; blocked = true;
    }
  }
  // The website refused us or showed no recipe: ask a page reader and the archive, at the same time.
  if (!good(r) && !(error && error.code === "GONE") && !r?.paywalled) {
    const tries = await Promise.allSettled([viaReader(url), viaArchive(url)]);
    // A page reader that sees "Page not found" means the recipe was taken down, not that we were refused.
    if (tries[0].status === "fulfilled" && tries[0].value?.notFound) goneElsewhere = true;
    for (const t of tries) if (t.status === "fulfilled" && t.value && !t.value.blockedPage && !t.value.notFound && score(t.value) > score(r)) { const keep = r; r = t.value; if (keep) { r.title = r.title || keep.title; r.image = r.image || keep.image; } }
    if (!some(r)) { try { const t = await viaReaderText(url); if (t?.notFound) goneElsewhere = true; else if (t && score(t) > score(r)) { t.image = t.image || r?.image || ""; t.title = t.title || r?.title || ""; r = t; } } catch {} }
  }
  if (!r) {
    if ((error && error.code === "GONE") || goneElsewhere) return { url, error: "That page doesn't exist any more (the website says it's gone).", gone: true };
    return { url, error: blocked ? "This website doesn't let other apps read its pages." : "Couldn't reach this website just now." };
  }
  return finish(r, url, { blocked });
}

// What the app and Claude get back.
function finish(r, url, { blocked }) {
  RT.tidy(r);
  const n = RT.summary(r);
  const text = RT.format({ ...r, description: n.ingredients || n.steps ? r.description : r.description });
  let warning = "";
  if (r.paywalled && !good(r)) warning = "This recipe is for paid subscribers, so only the free part could be read. If you subscribe, copy the recipe from the post and paste it in.";
  else if (!n.ingredients && !n.steps) warning = blocked ? "This website doesn't let other apps read its recipes. You can still save the link and paste the recipe in yourself." : "No recipe found on this page. You can still save the link and paste the recipe in yourself.";
  else if (!n.ingredients) warning = "Found the method but no ingredient list. Check the original for the ingredients.";
  else if (!n.steps) warning = "Found the ingredients but no method. Check the original for the steps.";
  let canonical = "";
  try { if (r.canonical) { const c = new URL(r.canonical, url); if (/^https?:$/.test(c.protocol) && c.hostname.replace(/^www\./, "") === new URL(url).hostname.replace(/^www\./, "")) canonical = RT.cleanUrl(c.toString()); } } catch {}
  return {
    url, canonical,
    title: (r.title || "").slice(0, 200),
    text: n.ingredients || n.steps ? text : "",
    image: /^https?:\/\//.test(r.image || "") ? r.image : "",
    description: (r.description || "").slice(0, 700),
    yield: r.yield || "", times: r.times || {},
    ingredients: n.ingredients, steps: n.steps, groups: n.groups,
    structured: r.source === "recipe-card",
    source: r.source || "page", site: r.site || "",
    paywalled: !!r.paywalled, archived: r.archived || "",
    warning,
    recipe: r,
  };
}

module.exports = { readRecipe, fromHtml, fromJsonLd, jsonLdBlocks, lenientJson, groupIngredients, stepsOf, substackPost, substackNote, cache };
