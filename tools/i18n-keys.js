#!/usr/bin/env node
// Lists every English phrase the app shows, so each language file can be checked or completed.
//   node tools/i18n-keys.js            → all keys as JSON
//   node tools/i18n-keys.js --missing fr → keys public/lang/fr.json lacks, as JSON (for translating)
//   node tools/i18n-keys.js --check    → exit 1 if any language misses a key or breaks a {placeholder}
// Keys come from tr("...") and tn(n, "...", "...") calls in the code, strings marked /*i18n*/ "...",
// and the fixed words in public/index.html (outside translate="no").
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const JS = ["public/app.js", "public/share.js", "lib/share-page.js", "lib/reader.js", "lib/fetch.js", "server.js"];
const HTML = ["public/index.html"];
const LANG_DIR = path.join(ROOT, "public/lang");

const STR = `("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\$]|\\\\.)*\`)`;
function unquote(lit) {
  const q = lit[0], body = lit.slice(1, -1);
  if (q === '"') return JSON.parse(lit);
  return JSON.parse('"' + body.replace(/\\'/g, "'").replace(/\\`/g, "`").replace(/"/g, '\\"').replace(/\n/g, "\\n") + '"');
}

function fromJs(src, add, file) {
  // Messages the server sends back as { error: "..." } are translated on the way out (server.js json()).
  // Messages the server sends back as { error } or { warning } are translated on the way out (server.js json()):
  // every sentence-like string on a line that mentions error, warning or FetchError.
  if (/^(server\.js|lib\/(reader|fetch)\.js)$/.test(file)) {
    for (const line of src.split("\n")) {
      if (!/\b(error|warning|FetchError)\b/.test(line) || /console\./.test(line)) continue;
      for (const m of line.matchAll(new RegExp(STR, "g"))) { const v = m[1][0] === '"' ? unquote(m[1]) : ""; if (/^[A-Z][^{}<>]*[.!?]$/.test(v) && v.includes(" ") && !/^(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|WITH|PRAGMA)\b/.test(v)) add(v); }
    }
  }
  for (const m of src.matchAll(new RegExp(`\\btr\\(\\s*${STR}`, "g"))) add(unquote(m[1]));
  for (const m of src.matchAll(new RegExp(`\\btn\\([^,()]*(?:\\([^()]*\\))?[^,()]*,\\s*${STR}\\s*,\\s*${STR}`, "g"))) add(unquote(m[1]) + "|" + unquote(m[2]), true);
  for (const m of src.matchAll(new RegExp(`/\\*i18n\\*/\\s*${STR}`, "g"))) add(unquote(m[1]));
}

const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&rsquo;/g, "’");
function fromHtml(src, add) {
  // Drop scripts, styles and anything marked translate="no" (one level of nesting is enough for this page).
  src = src.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  src = src.replace(/<(\w+)[^>]*\btranslate="no"[^>]*>[\s\S]*?<\/\1>/g, "");
  for (const m of src.matchAll(/>([^<>]+)</g)) {
    const t = decode(m[1]).replace(/\s+/g, " ").trim();
    if (t && /[A-Za-z]/.test(t)) add(t);
  }
  for (const m of src.matchAll(/\s(?:placeholder|title|aria-label|alt)="([^"]*)"/g)) { const t = decode(m[1]).trim(); if (/[A-Za-z]/.test(t)) add(t); }
  for (const m of src.matchAll(/<meta name="description" content="([^"]*)"/g)) add(decode(m[1]));
  const title = /<title>([^<]*)<\/title>/.exec(src); if (title) add(decode(title[1]).trim());
}

function keys() {
  const out = new Map();
  const add = (k, plural) => { if (k && /[A-Za-z]/.test(k) && !out.has(k)) out.set(k, !!plural); };
  for (const f of JS) { const p = path.join(ROOT, f); if (fs.existsSync(p)) fromJs(fs.readFileSync(p, "utf8"), add, f); }
  for (const f of HTML) fromHtml(fs.readFileSync(path.join(ROOT, f), "utf8"), add);
  return out;
}

const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
function problems(code, all = keys()) {
  const file = path.join(LANG_DIR, code + ".json");
  const dict = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const missing = [], broken = [];
  for (const [k, plural] of all) {
    const v = dict[k];
    if (plural) {
      const other = k.split("|")[1];
      if (!v || typeof v !== "object" || !v.other) { missing.push(k); continue; }
      // Each form keeps the other placeholders; {n} itself may be left out ("une recette").
      const noN = (x) => holes(x).split(",").filter((h) => h && h !== "n").join(",");
      if (Object.values(v).some((f) => typeof f !== "string" || noN(f) !== noN(other))) broken.push(k);
    } else {
      if (typeof v !== "string" || !v) { missing.push(k); continue; }
      if (holes(v) !== holes(k)) broken.push(k);
    }
  }
  return { missing, broken };
}

module.exports = { keys, problems };

if (require.main === module) {
  const arg = process.argv[2];
  if (arg === "--missing") {
    const code = process.argv[3]; const all = keys();
    const { missing } = problems(code, all);
    const o = {}; for (const k of missing) o[k] = all.get(k) ? { plural: true } : "";
    process.stdout.write(JSON.stringify(o, null, 2) + "\n");
  } else if (arg === "--check") {
    let bad = 0;
    for (const f of fs.readdirSync(LANG_DIR).filter((f) => /^[a-z]{2}\.json$/.test(f))) {
      const { missing, broken } = problems(f.slice(0, 2));
      if (missing.length || broken.length) { bad++; console.log(`${f}: ${missing.length} missing, ${broken.length} with different {placeholders}`, broken.slice(0, 10)); }
    }
    process.exit(bad ? 1 : 0);
  } else {
    process.stdout.write(JSON.stringify([...keys().keys()], null, 2) + "\n");
  }
}
