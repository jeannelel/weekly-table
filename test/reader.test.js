"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fromHtml } = require("../lib/reader.js");
const { isPublicIp, checkUrl, safeLookup } = require("../lib/fetch.js");

const items = (groups) => groups.flatMap((g) => g.items);
const page = (head, body = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${typeof obj === "string" ? obj : JSON.stringify(obj)}</script>`;

test("JSON-LD in a @graph, with sections, tips, an image by reference and the biggest picture", () => {
  const html = page(ld({ "@context": "https://schema.org", "@graph": [
    { "@type": "ImageObject", "@id": "#img", url: "https://example.com/big.jpg" },
    { "@type": ["Recipe"], name: "Lemon chicken", image: { "@id": "#img" }, recipeYield: ["4", "4 servings"], prepTime: "PT15M", totalTime: "PT1H",
      recipeIngredient: ["For the marinade:", "2 lemons", "3 garlic cloves", "For the chicken:", "1 kg chicken thighs"],
      recipeInstructions: [
        { "@type": "HowToSection", name: "Marinade", itemListElement: [{ "@type": "HowToStep", name: "Step 1", text: "Zest &amp; juice the lemons." }] },
        { "@type": "HowToSection", name: "Roast", itemListElement: [{ "@type": "HowToStep", text: "Roast for 40 minutes." }, { "@type": "HowToTip", text: "Thighs stay juicier than breasts." }] },
      ] },
  ] }));
  const r = fromHtml(html, "https://example.com/lemon");
  assert.equal(r.title, "Lemon chicken");
  assert.equal(r.image, "https://example.com/big.jpg");
  assert.equal(r.yield, "4 servings");
  assert.deepEqual(r.times, { prep: "15 min", total: "1 hr" });
  assert.deepEqual(r.ingredients.map((g) => g.name), ["For the marinade", "For the chicken"]);
  assert.deepEqual(r.steps.map((g) => g.name), ["Marinade", "Roast"]);
  assert.deepEqual(items(r.steps), ["Zest & juice the lemons.", "Roast for 40 minutes."]);
  assert.deepEqual(r.notes, ["Thighs stay juicier than breasts."]);
  assert.equal(r.source, "recipe-card");
});

test("broken JSON-LD is still read (trailing comma, raw line breaks)", () => {
  const html = page(ld(`{"@type":"Recipe","name":"Soup","recipeIngredient":["1 leek","2 potatoes",],"recipeInstructions":"Chop everything.
Simmer for 20 minutes."}`));
  const r = fromHtml(html, "https://example.com/soup");
  assert.equal(items(r.ingredients).length, 2);
  assert.equal(items(r.steps).length, 2);
});

test("WP Recipe Maker groups replace the flat list in the card", () => {
  const html = page(ld({ "@type": "Recipe", name: "Tacos", recipeIngredient: ["1 lb beef", "1 tsp cumin", "8 tortillas", "1 lime"], recipeInstructions: [{ "@type": "HowToStep", text: "Brown the beef." }] }),
    `<div class="wprm-recipe-container"><div class="wprm-recipe">
      <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">Filling</h4><ul>
        <li class="wprm-recipe-ingredient"><span class="wprm-checkbox-container"><input type="checkbox"></span><span>1</span> <span>lb</span> <span>beef</span></li>
        <li class="wprm-recipe-ingredient"><span>1</span> <span>tsp</span> <span>cumin</span></li></ul></div>
      <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">To serve</h4><ul>
        <li class="wprm-recipe-ingredient">8 tortillas</li><li class="wprm-recipe-ingredient">1 lime</li></ul></div>
      <div class="wprm-recipe-notes"><p>Use pork if you like.</p></div>
    </div></div>`);
  const r = fromHtml(html, "https://example.com/tacos");
  assert.deepEqual(r.ingredients.map((g) => g.name), ["Filling", "To serve"]);
  assert.deepEqual(items(r.ingredients), ["1 lb beef", "1 tsp cumin", "8 tortillas", "1 lime"]);
  assert.deepEqual(r.notes, ["Use pork if you like."]);
});

test("microdata", () => {
  const html = page("<title>Pancakes</title>", `<div itemscope itemtype="https://schema.org/Recipe"><h1 itemprop="name">Pancakes</h1>
    <meta itemprop="totalTime" content="PT20M"><span itemprop="recipeYield">8 pancakes</span>
    <ul><li itemprop="recipeIngredient">200 g flour</li><li itemprop="recipeIngredient">2 eggs</li></ul>
    <ol itemprop="recipeInstructions"><li>Whisk.</li><li>Fry.</li></ol></div>`);
  const r = fromHtml(html, "https://example.com/p");
  assert.equal(r.title, "Pancakes");
  assert.equal(r.times.total, "20 min");
  assert.equal(items(r.ingredients).length, 2);
  assert.equal(items(r.steps).length, 2);
});

test("a French blog post without any recipe card", () => {
  const html = page(`<title>Ma quiche | Le blog de Lou</title><meta property="og:image" content="https://example.com/q.jpg">`,
    `<nav><ul><li><a>Accueil</a></li><li><a>Recettes</a></li></ul></nav>
    <article><h1>Ma quiche</h1><p>Une recette de famille.</p>
    <h2>Ingrédients</h2><ul><li>1 pâte brisée</li><li>200 g de lardons</li><li>3 œufs</li><li>20 cl de crème</li></ul>
    <p><strong>Préparation</strong></p>
    <ol><li>Préchauffez le four à 200°C.</li><li>Faites revenir les lardons.</li><li>Mélangez et enfournez 30 minutes.</li></ol>
    <div class="share-buttons"><ul><li>Facebook</li><li>Pinterest</li></ul></div></article>
    <footer><ul><li>Mentions légales</li></ul></footer>`);
  const r = fromHtml(html, "https://lou.example.fr/quiche");
  assert.equal(r.source, "page");
  assert.equal(r.title, "Ma quiche");
  assert.equal(r.image, "https://example.com/q.jpg");
  assert.equal(items(r.ingredients).length, 4);
  assert.equal(items(r.steps).length, 3);
});

test("a menu or a list of links is not a recipe", () => {
  const links = Array.from({ length: 30 }, (_, i) => `<li><a>Recipe number ${i}</a></li>`).join("");
  const r = fromHtml(page("<title>Recipes</title>", `<main><h1>All recipes</h1><ul>${links}</ul></main>`), "https://example.com/recipes");
  assert.equal(items(r.ingredients).length, 0);
});

test("bot checks and missing pages are recognised", () => {
  assert.equal(fromHtml(page("<title>Just a moment...</title>"), "https://x.com/a").blockedPage, true);
  assert.equal(fromHtml(page("<title>Page Not Found - My Blog</title>", "<h1>Oops</h1>"), "https://x.com/a").notFound, true);
});

test("only public addresses are fetched", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"]) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ["8.8.8.8", "151.101.1.1", "2606:4700::1111"]) assert.equal(isPublicIp(ip), true, ip);
  for (const u of ["http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://weekly-table.weekly-table.svc.cluster.local/", "http://intranet/", "file:///etc/passwd", "http://user:pw@example.com/", "http://example.com:22/"]) {
    assert.throws(() => checkUrl(u), undefined, u);
  }
  assert.ok(checkUrl("https://www.bbcgoodfood.com/recipes/x"));
  await assert.rejects(new Promise((resolve, reject) => safeLookup("localhost", {}, (err, a) => (err ? reject(err) : resolve(a)))), /not a public address/);
});
