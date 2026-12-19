// The page a share link opens (/s/<token>): one recipe, full screen, for anyone who has the link.
// Drawn on the server, so chat apps show the title and photo in their link preview and the page reads
// well before any script runs. public/share.js adds ticking, servings, "keep screen on" and saving.
"use strict";
const RT = require("../public/recipe-text.js");
const I18N = require("../public/i18n.js");
const ENGLISH = I18N.make("en", {});

// The page's fixed words in the reader's language: opts.i18n = { tr, tn, lang } from i18n.js make(); English if absent.
const words = (i18n) => (i18n && typeof i18n.tr === "function" ? { tr: i18n.tr, tn: i18n.tn || ENGLISH.tn, lang: I18N.CODES.includes(i18n.lang) ? i18n.lang : "en" } : { tr: ENGLISH.tr, tn: ENGLISH.tn, lang: "en" });
// A translated sentence with markup in its {placeholders}: the sentence is escaped, the markup is already safe.
const htmlFill = (text, html) => I18N.fill(esc(text), html);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const HUES = [340, 200, 24, 268, 150, 300, 45, 182];
const hueOf = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
const siteOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const webUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };

const ICONS = {
  share: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/><path d="M9 7.5h6"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  cart: '<path d="M3 4h2l2.4 10.2a1.5 1.5 0 0 0 1.5 1.1h7.7a1.5 1.5 0 0 0 1.4-1l2-6.3H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;
const PLATE = `<svg class="plate" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="50" r="27" fill="#FFF" stroke="#D2E4D8" stroke-width="2"/><circle cx="48" cy="50" r="18.5" fill="#EEF6F1"/><path d="M40.5 47.5q7.5 7.5 15 0" stroke="#8BD99B" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M8 26v12a4 4 0 0 0 8 0V26M12 26v50" stroke="#E2245E" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M88 76V26c-5 3.5-7 9.5-7 15.5 0 4 2.5 6.5 7 6.5" stroke="#E2245E" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const SMILE = `<svg class="face" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#8BD99B"/><circle cx="8.6" cy="18.4" r="2.1" fill="#FF7FA3" opacity=".45"/><circle cx="23.4" cy="18.4" r="2.1" fill="#FF7FA3" opacity=".45"/><path d="M9.6 14.4q1.7-2.4 3.4 0M19 14.4q1.7-2.4 3.4 0" stroke="#231A2B" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M10.4 18.2Q16 26 21.6 18.2z" fill="#231A2B"/><ellipse cx="16" cy="20.9" rx="2.7" ry="1.3" fill="#FF7A9A"/></svg>`;

function head({ title, ogTitle = title, desc, canonical, image, lang = "en" }) {
  return `<!doctype html>
<html lang="${esc(lang)}" data-lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#EDF6F0">
<meta property="og:type" content="article">
<meta property="og:site_name" content="The Weekly Table">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(desc)}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ""}
${image ? `<meta property="og:image" content="${esc(image)}">\n<meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`}
<link rel="icon" href="/icons/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT@0,9..144,300..700,0..100;1,9..144,300..700,0..100&family=Nunito:wght@400..800&display=swap">
<link rel="stylesheet" href="/app.css">
<link rel="stylesheet" href="/share.css">
<script src="/recipe-text.js" defer></script>
<script src="/i18n.js" defer></script>
<script src="/share.js" defer></script>
</head>`;
}

// The "save it" box, in three versions: signed out (sign up to save), signed in (one tap), already saved.
function saveBox({ token, recipe, viewer, inBox, own }, tr) {
  const open = `<a class="btn" href="/#recipe=${encodeURIComponent(recipe.id)}">${icon("book")}${esc(tr("Open in my Weekly Table"))}</a>`;
  if (own) return `<p class="sstate">${icon("check")}${esc(tr("This is your recipe. Anyone with the link sees this page."))}</p>${open}`;
  if (inBox) return `<p class="sstate">${icon("check")}${esc(tr("In your recipe box"))}</p>${open}`;
  if (viewer) return `<button type="button" class="btn primary lg" id="saveBtn" data-token="${esc(token)}">${icon("plus")}${esc(tr("Add to my recipes"))}</button>`;
  return `<a class="btn primary lg" href="/#save=${esc(token)}">${icon("plus")}${esc(tr("Sign up free to save it"))}</a>
    <p class="shint">${htmlFill(tr("Have an account? {link} and it's saved for you."), { link: `<a href="/#save=${esc(token)}&amp;signin">${esc(tr("Sign in"))}</a>` })}</p>`;
}

// Fact names and times ("Prep", "1 hr 20 min") are saved in English: shown in the reader's language.
function factLabel(k, tr) {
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
function durText(v, tr, tn) {
  const s = String(v || "").trim(), m = /^(?:(\d+) days?)?\s*(?:(\d+) hr)?\s*(?:(\d+) min)?$/.exec(s);
  if (!m || !(m[1] || m[2] || m[3])) return s;
  return [m[1] ? tn(Number(m[1]), "{n} day", "{n} days") : "", m[2] ? tr("{n} hr", { n: m[2] }) : "", m[3] ? tr("{n} min", { n: m[3] }) : ""].filter(Boolean).join(" ");
}

function render({ token, recipe, by, viewer, inBox, own, site, i18n }) {
  const { tr, tn, lang } = words(i18n);
  const title = recipe.title || tr("A recipe");
  const url = webUrl(recipe.url), from = url ? siteOf(url) : "";
  const hasImage = !!recipe.image_file;
  const imgPath = `/s/${token}/image?v=${encodeURIComponent(String(recipe.image_url || "").slice(-24))}`;
  const r = RT.parse(recipe.copy_text || "");
  const ings = r.ingredients.flatMap((g) => g.items), steps = r.steps.flatMap((g) => g.items);
  const intro = r.description || "";

  const facts = [];
  const yf = RT.yieldFact(r.yield);
  if (yf) facts.push(yf);
  for (const [k, label] of [["prep", "Prep"], ["cook", "Cook"], ["rest", "Rest"], ["total", "Total"]]) if (r.times[k]) facts.push({ k: label, v: r.times[k] });
  facts.push(...r.facts);

  // Servings: scaled by people when the recipe says how many it serves, otherwise by batches (×½, ×2...).
  const base = RT.servingsOf(r.yield), okBase = base && base >= 1 && base <= 99;
  const unit = !yf || yf.k === "Serves" ? "servings" : yf.v.replace(/^[\d\s.,½¼¾⅓⅔–-]+/, "").trim();
  const canScale = ings.some((t) => RT.parseIngredient(t).qty != null);

  const eyebrow = by ? tr("{name} shared a recipe with you", { name: by }) : tr("A recipe shared with you");
  const desc = intro ? clip(intro, 190)
    : by ? (from ? tr("{name} shared this recipe from The Weekly Table. Originally from {site}.", { name: by, site: from }) : tr("{name} shared this recipe from The Weekly Table.", { name: by }))
    : from ? tr("Shared from The Weekly Table. Originally from {site}.", { site: from }) : tr("Shared from The Weekly Table.");

  let i = 0, n = 0;
  const ingHtml = r.ingredients.map((g) => `${g.name ? `<p class="grp">${esc(g.name)}</p>` : ""}<ul class="ings">${g.items.map((t) =>
    `<li><label class="tick"><input type="checkbox" data-ing="${i++}"><span data-raw="${esc(t)}">${esc(t)}</span></label></li>`).join("")}</ul>`).join("");
  const stepHtml = r.steps.map((g) => `${g.name ? `<p class="grp">${esc(g.name)}</p>` : ""}<ol class="method">${g.items.map((t) =>
    `<li data-step="${n++}"><span data-text="${esc(t)}">${esc(t)}</span></li>`).join("")}</ol>`).join("");
  const notes = r.notes.length ? `<section class="extra rnotes"><h2 class="sh2">${esc(tr("Notes"))}</h2>${r.notes.map((l) => `<p>${esc(l)}</p>`).join("")}</section>` : "";
  const extras = r.extras.map((x) => `<section class="extra"><h2 class="sh2">${esc(x.name)}</h2>${x.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</section>`).join("");

  let recipeHtml;
  if (ings.length || steps.length) {
    recipeHtml = `<div class="rview-slot"></div><div class="srecipe${ings.length && steps.length ? "" : " one"}">
      ${ings.length ? `<section class="rings" aria-labelledby="hIngs"${canScale ? ` data-scale-base="${okBase ? Math.round(base) : ""}" data-scale-unit="${esc(unit)}"` : ""}>
        <div class="shd"><h2 class="sh2" id="hIngs">${esc(tr("Ingredients"))} <span class="n">${ings.length}</span></h2><button type="button" class="linkbtn" data-untick hidden>${esc(tr("Untick all"))}</button></div>
        <div class="scaler-slot"></div>${ingHtml}</section>` : ""}
      ${steps.length ? `<section class="rmethod" aria-labelledby="hMethod">
        <div class="shd"><h2 class="sh2" id="hMethod">${esc(tr("Method"))} <span class="n">${steps.length}</span></h2><span class="keep-slot"></span></div>
        ${stepHtml}</section>` : ""}
    </div>`;
  } else {
    recipeHtml = url
      ? `<div class="sorig"><p>${htmlFill(tr("The full recipe is on {site}."), { site: `<b>${esc(from)}</b>` })}</p><a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener nofollow">${icon("external")}${esc(tr("Open the recipe on {site}", { site: from }))}</a></div>`
      : `<div class="sorig"><p>${esc(tr("No recipe written down for this one yet."))}</p></div>`;
  }

  const promo = viewer ? "" : `
<section class="spromo" aria-labelledby="promoTitle">
  <div class="spin">
    <div>
      <span class="logo" translate="no">The Weekly <em>Table</em></span>
      <h2 id="promoTitle">${esc(tr("Dinner, planned."))} <em>${esc(tr("And the kids actually eat it."))}</em></h2>
      <ul class="perks">
        <li><span class="pi">${icon("book")}</span>${esc(tr("Keep every recipe you love, from any website, in one box"))}</li>
        <li><span class="pi">${icon("calendar")}</span>${esc(tr("Plan the week in minutes and get the shopping list"))}</li>
        <li><span class="pi">${SMILE}</span>${esc(tr("Remember which dishes each child enjoys"))}</li>
      </ul>
    </div>
    <div class="pcta">
      <p class="pbig">${htmlFill(tr("Save {title} to your own recipe box."), { title: `<b translate="no">${esc(clip(title, 60))}</b>` })}</p>
      <a class="btn primary lg block" href="/#save=${esc(token)}">${esc(tr("Create a free account"))}</a>
      <p class="shint">${htmlFill(tr("Already have one? {link} and it's saved for you."), { link: `<a href="/#save=${esc(token)}&amp;signin">${esc(tr("Sign in"))}</a>` })}</p>
    </div>
  </div>
</section>`;

  const dock = own || inBox ? "" : viewer
    ? `<div class="sdock" id="dock" aria-hidden="true"><p>${esc(tr("Like it? Keep it in your recipe box."))}</p><button type="button" class="btn primary" data-save>${icon("plus")}${esc(tr("Add"))}</button></div>`
    : `<div class="sdock" id="dock" aria-hidden="true"><p>${esc(tr("Like it? Save it to your own recipe box."))}</p><a class="btn primary" href="/#save=${esc(token)}" tabindex="-1">${esc(tr("Sign up free"))}</a></div>`;

  return `${head({ title: `${title} · The Weekly Table`, ogTitle: title, desc, canonical: site ? `${site}/s/${token}` : "", image: hasImage && site ? `${site}${imgPath}` : "", lang })}
<body class="sharepage">
<header class="stop">
  <a class="logo" href="/" translate="no">The Weekly <em>Table</em></a>
  <button type="button" class="iconbtn glass" id="passOn" aria-label="${esc(tr("Share this recipe"))}" data-title="${esc(title)}">${icon("share")}</button>
</header>
<section class="shero${hasImage ? "" : " nopic"}" style="--h:${hueOf(title)}">
  ${hasImage ? `<img src="${esc(imgPath)}" alt="" fetchpriority="high" decoding="async">` : `<span class="sdeco">${PLATE}</span>`}
  <div class="shhead">
    <p class="eyebrow">${esc(eyebrow)}</p>
    <h1 class="stitle" translate="no">${esc(title)}</h1>
    ${url ? `<a class="ssite" href="${esc(url)}" target="_blank" rel="noopener nofollow">${esc(tr("From {site}", { site: from }))}${icon("external")}</a>` : ""}
  </div>
</section>
<main class="sbody">
  <article class="scard">
    <div class="sbar">
      ${facts.length ? `<div class="facts">${facts.map((f) => `<div class="fact"><small>${esc(factLabel(f.k, tr))}</small><b>${esc(["Prep", "Cook", "Rest", "Total"].includes(f.k) ? durText(f.v, tr, tn) : f.v)}</b></div>`).join("")}</div>` : ""}
      <div class="savebox" id="saveBox">${saveBox({ token, recipe, viewer, inBox, own }, tr)}</div>
    </div>
    ${intro ? `<p class="sintro">${esc(intro)}</p>` : ""}
    ${recipeHtml}
    ${notes}${extras}
  </article>
</main>${promo}
<footer class="sfoot"><a href="/">${esc(viewer ? tr("Back to my Weekly Table") : tr("Made with The Weekly Table"))}${icon("right")}</a></footer>
${dock}
<div class="toast" id="toast" role="status" aria-live="polite"></div>
</body>
</html>`;
}

// The link was turned off, or the recipe deleted.
function gone({ viewer, i18n } = {}) {
  const { tr, lang } = words(i18n);
  return `${head({ title: `${tr("This recipe isn't shared any more")} · The Weekly Table`, desc: tr("The person who shared it may have turned the link off."), lang })}
<body class="sharepage">
<main class="sgone">
  <a class="logo" href="/" translate="no">The Weekly <em>Table</em></a>
  ${PLATE}
  <h1>${esc(tr("This recipe isn't shared any more"))}</h1>
  <p>${esc(tr("The person who shared it may have turned the link off, or taken the recipe out of their box. Ask them for a new link."))}</p>
  <a class="btn primary lg" href="/">${esc(viewer ? tr("Open my Weekly Table") : tr("See what The Weekly Table is"))}</a>
</main>
</body>
</html>`;
}

module.exports = { render, gone, esc };
