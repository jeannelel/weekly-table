// node --test test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../public/i18n.js");
const { keys, problems } = require("../tools/i18n-keys.js");

test("a translator fills in names and counts, and falls back to English", () => {
  const fr = I.make("fr", { "Hi {name}": "Bonjour {name}", "{n} recipe|{n} recipes": { one: "{n} recette", other: "{n} recettes" } });
  assert.equal(fr.tr("Hi {name}", { name: "Jeanne" }), "Bonjour Jeanne");
  assert.equal(fr.tr("Not translated yet"), "Not translated yet");
  assert.equal(fr.tn(1, "{n} recipe", "{n} recipes"), "1 recette");
  assert.equal(fr.tn(0, "{n} recipe", "{n} recipes"), "0 recette"); // French counts 0 as one
  assert.equal(fr.tn(5, "{n} recipe", "{n} recipes"), "5 recettes");
  assert.equal(I.make("en").tn(2, "{n} recipe", "{n} recipes"), "2 recipes");
  assert.equal(I.make("xx").lang, "en");
});

test("the language a browser asks for", () => {
  assert.equal(I.pick("sv-SE,sv;q=0.9,en;q=0.8"), "sv");
  assert.equal(I.pick(["nb-NO", "de-AT"]), "de");
  assert.equal(I.pick("ja-JP"), "en");
});

test("every language has every phrase, with the same {placeholders}", () => {
  const all = keys();
  assert.ok(all.size > 100, "the key list looks too short: " + all.size);
  for (const code of ["fr", "sv", "de", "es"]) {
    const { missing, broken } = problems(code, all);
    assert.deepEqual(missing, [], `${code}: missing translations`);
    assert.deepEqual(broken, [], `${code}: placeholders differ`);
  }
});
