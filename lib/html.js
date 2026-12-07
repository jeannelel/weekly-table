// A small, forgiving HTML reader: enough of a document tree to find a recipe card, a list under a
// heading, or the main text of a blog post. No dependencies.
"use strict";
const { decodeEntities } = require("../public/recipe-text.js");

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr", "keygen", "command"]);
const RAW = new Set(["script", "style", "textarea", "title", "noscript", "template", "xmp", "iframe", "noembed", "noframes", "svg", "math"]);
const BLOCK = new Set(["address", "article", "aside", "blockquote", "details", "dialog", "dd", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table", "tr", "td", "th", "ul", "br", "summary", "caption", "tbody", "thead", "tfoot", "center"]);
// Opening one of these closes an open <p>.
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"]);

function parseAttrs(s) {
  const attrs = {};
  const re = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(s))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return attrs;
}

function parse(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  const stack = [root];
  const cur = () => stack[stack.length - 1];
  const add = (n) => { n.parent = cur(); cur().children.push(n); };
  const closeTo = (tag) => { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; return true; } return false; };
  const inScope = (tag, stops) => { for (let i = stack.length - 1; i > 0; i--) { if (stack[i].tag === tag) return true; if (stops.has(stack[i].tag)) return false; } return false; };
  const LIST_STOP = new Set(["ul", "ol", "table", "div", "section", "article"]);
  const TABLE_STOP = new Set(["table"]);
  const re = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>|<\?[^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let last = 0, m;
  const text = (t) => { if (t) add({ tag: "#text", text: t, parent: null }); };
  while ((m = re.exec(html))) {
    if (m.index > last) text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) { // end tag
      const tag = m[1].toLowerCase();
      if (tag === "p" && !inScope("p", LIST_STOP)) { add({ tag: "p", attrs: {}, children: [] }); continue; }
      closeTo(tag);
      continue;
    }
    if (!m[2]) continue; // comment, doctype
    const tag = m[2].toLowerCase();
    const node = { tag, attrs: parseAttrs(m[3] || ""), children: [], parent: null };
    if (CLOSES_P.has(tag) && inScope("p", LIST_STOP)) closeTo("p");
    if (tag === "li" && inScope("li", new Set(["ul", "ol"]))) closeTo("li");
    if ((tag === "dt" || tag === "dd") && (inScope("dt", LIST_STOP) || inScope("dd", LIST_STOP))) { closeTo("dd") || closeTo("dt"); }
    if (tag === "tr" && inScope("tr", TABLE_STOP)) closeTo("tr");
    if ((tag === "td" || tag === "th") && (inScope("td", new Set(["tr", "table"])) || inScope("th", new Set(["tr", "table"])))) { closeTo("td") || closeTo("th"); }
    if (tag === "option" && inScope("option", new Set(["select"]))) closeTo("option");
    add(node);
    if (RAW.has(tag)) {
      const end = new RegExp(`</${tag}\\s*>`, "ig"); end.lastIndex = last;
      const e = end.exec(html);
      const inner = html.slice(last, e ? e.index : html.length);
      node.raw = inner;
      last = re.lastIndex = e ? end.lastIndex : html.length;
      continue;
    }
    if (!VOID.has(tag) && !m[4]) stack.push(node);
  }
  if (last < html.length) text(html.slice(last));
  return root;
}

// ---------- looking around ----------
function* walk(n) { for (const c of n.children || []) { yield c; if (c.children) yield* walk(c); } }
const isEl = (n) => n && n.tag && n.tag[0] !== "#";
const cls = (n) => (n.attrs && n.attrs.class) || "";
const hasClass = (n, c) => isEl(n) && (" " + cls(n) + " ").replace(/\s+/g, " ").includes(" " + c + " ");
function find(root, pred) { for (const n of walk(root)) if (isEl(n) && pred(n)) return n; return null; }
function findAll(root, pred) { const out = []; for (const n of walk(root)) if (isEl(n) && pred(n)) out.push(n); return out; }
const byTag = (...tags) => (n) => tags.includes(n.tag);
const byClass = (c) => (n) => hasClass(n, c);
const byClassRe = (re) => (n) => re.test(cls(n));
const byProp = (p) => (n) => (n.attrs.itemprop || "").split(/\s+/).includes(p);
function closest(n, pred) { for (let p = n.parent; p; p = p.parent) if (isEl(p) && pred(p)) return p; return null; }
function contains(a, b) { for (let p = b; p; p = p.parent) if (p === a) return true; return false; }

// Visible text of a node, with line breaks between blocks and <br>.
function textOf(n, opts = {}) {
  const parts = [];
  const go = (x) => {
    if (x.tag === "#text") { parts.push(x.text); return; }
    if (!isEl(x) || RAW.has(x.tag) || x.tag === "button" || x.tag === "select" || x.tag === "input") return;
    if (opts.skip && opts.skip(x)) return;
    if (x.tag === "br") { parts.push("\n"); return; }
    if (x.tag === "img" && opts.alt) { if (x.attrs.alt) parts.push(x.attrs.alt); return; }
    const block = BLOCK.has(x.tag);
    if (block) parts.push("\n");
    if (x.tag === "td" || x.tag === "th") parts.push(" ");
    for (const c of x.children) go(c);
    if (block) parts.push("\n");
  };
  if (n.tag === "#text") return decodeEntities(n.text).trim();
  for (const c of n.children || []) go(c);
  return decodeEntities(parts.join(""))
    .replace(/[​-‍﻿­]/g, "").replace(/[ \t\r\f\v ]+/g, " ")
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
}
const line = (n, opts) => textOf(n, opts).replace(/\s*\n\s*/g, " ").trim();

// The page turned into simple markdown-like lines: "## heading", "- item", "1. step", paragraphs.
function toLines(root, opts = {}) {
  const out = [];
  const skip = opts.skip || (() => false);
  const go = (x, listType, depth) => {
    if (x.tag === "#text") { const t = decodeEntities(x.text).replace(/\s+/g, " "); if (t.trim()) out.push({ inline: t }); return; }
    if (!isEl(x) || RAW.has(x.tag) || skip(x)) return;
    const t = x.tag;
    if (/^h[1-6]$/.test(t)) { const s = line(x); if (s) out.push({ block: `## ${s}` }); return; }
    if (t === "ul" || t === "ol") { out.push({ br: 1 }); let i = 0; for (const c of x.children) { if (c.tag === "li") go(c, t === "ol" ? ++i : "-", depth + 1); else go(c, null, depth); } out.push({ br: 1 }); return; }
    if (t === "li") {
      // A list item: its own text, without nested lists, then the nested lists.
      const nested = x.children.filter((c) => c.tag === "ul" || c.tag === "ol");
      const s = line({ children: x.children.filter((c) => !nested.includes(c)) }, { skip });
      if (s) out.push({ block: `${typeof listType === "number" ? listType + "." : "-"} ${s}` });
      for (const c of nested) go(c, null, depth);
      return;
    }
    if (t === "tr") { const s = x.children.filter((c) => c.tag === "td" || c.tag === "th").map((c) => line(c)).filter(Boolean).join(" "); if (s) out.push({ block: s }); return; }
    if (t === "br") { out.push({ br: 1 }); return; }
    if (t === "strong" || t === "b") {
      // A bold paragraph on its own is a heading in many blogs.
      const s = line(x);
      const parent = x.parent; const alone = parent && /^(p|div)$/.test(parent.tag) && line(parent) === s;
      if (alone && s.length < 70) { out.push({ block: `## ${s}` }); return; }
    }
    const block = BLOCK.has(t);
    if (block) out.push({ br: 1 });
    for (const c of x.children) go(c, listType, depth);
    if (block) out.push({ br: 1 });
  };
  go(root, null, 0);
  // Join inline runs into lines.
  const lines = []; let buf = "";
  const flush = () => { const s = buf.replace(/\s+/g, " ").trim(); if (s) lines.push(s); buf = ""; };
  for (const p of out) {
    if (p.inline !== undefined) buf += p.inline;
    else if (p.block) { flush(); lines.push(p.block); }
    else flush();
  }
  flush();
  return lines;
}

function meta(root) {
  const out = {};
  for (const m of findAll(root, byTag("meta"))) {
    const k = (m.attrs.property || m.attrs.name || m.attrs.itemprop || "").toLowerCase(); const v = m.attrs.content;
    if (k && v && !(k in out)) out[k] = v;
  }
  return out;
}

module.exports = { parse, walk, find, findAll, closest, contains, byTag, byClass, byClassRe, byProp, hasClass, cls, isEl, textOf, line, toLines, meta, BLOCK };
