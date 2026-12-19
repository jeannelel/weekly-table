// The server's side of the app's languages: one translator per language, from public/lang/<code>.json
// (the same files the browser uses), and the right one for each request.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const I = require("../public/i18n.js");

const DIR = path.join(__dirname, "..", "public", "lang");
const cache = new Map();

function forLang(code) {
  code = I.CODES.includes(code) ? code : "en";
  if (!cache.has(code)) {
    let dict = {};
    if (code !== "en") try { dict = JSON.parse(fs.readFileSync(path.join(DIR, code + ".json"), "utf8")); } catch {}
    cache.set(code, I.make(code, dict));
  }
  return cache.get(code);
}

// The language for a request: the one the app says it is showing (X-Lang), then the person's saved choice,
// then what their browser asks for.
function forReq(req, user) {
  const h = String(req.headers["x-lang"] || "").trim().toLowerCase();
  if (I.CODES.includes(h)) return forLang(h);
  if (user && I.CODES.includes(user.lang)) return forLang(user.lang);
  return forLang(I.pick(req.headers["accept-language"] || ""));
}

module.exports = { forLang, forReq, CODES: I.CODES, LANGS: I.LANGS };
