// node --test test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const RT = require("../public/recipe-text.js");

const items = (groups) => groups.flatMap((g) => g.items);

test("French recipe pasted from anywhere", () => {
  const t = RT.tidyText(`Gratin dauphinois

Pour 6 personnes
Préparation : 20 min
Cuisson : 1h15

Ingrédients
- 1,5 kg de pommes de terre
- 50 cl de crème fraîche
- 2 gousses d'ail
- sel, poivre

Préparation
1. Préchauffez le four à 180°C.
2. Épluchez les pommes de terre et coupez-les en fines rondelles.
3. Frottez le plat avec l'ail, beurrez-le.

Astuce
Ajoutez du gruyère râpé sur le dessus.`);
  assert.equal(t.title, "Gratin dauphinois");
  assert.equal(t.recipe.yield, "6 servings");
  assert.deepEqual(t.recipe.times, { prep: "20 min", cook: "1 hr 15 min" });
  assert.equal(t.ingredients, 4);
  assert.equal(t.steps, 3);
  assert.deepEqual(t.recipe.notes, ["Ajoutez du gruyère râpé sur le dessus."]);
  assert.match(t.text, /^Serves: 6 {2}· {2}Prep: 20 min {2}· {2}Cook: 1 hr 15 min\n\nINGREDIENTS\n- 1,5 kg/);
});

test("groups in ingredients and method survive a round trip", () => {
  const r = RT.parse(`INGREDIENTS
For the sauce:
- 2 tbsp olive oil
- 1 onion
For the pasta:
- 400 g spaghetti

METHOD
Sauce:
1. Warm the oil and soften the onion.
Pasta:
2. Boil the pasta.`);
  assert.deepEqual(r.ingredients.map((g) => g.name), ["For the sauce", "For the pasta"]);
  assert.deepEqual(r.steps.map((g) => g.name), ["Sauce", "Pasta"]);
  const again = RT.parse(RT.format(r));
  assert.deepEqual(again.ingredients, r.ingredients);
  assert.deepEqual(again.steps, r.steps);
});

test("copies saved by the old reader still show their method sections as steps", () => {
  const r = RT.parse(`Serves: 4  ·  Total: 1 hr

INGREDIENTS
- 1 cup rice

METHOD
1. Rinse the rice.

FOR THE TOPPING
2. Toast the seeds.`);
  assert.deepEqual(items(r.steps), ["Rinse the rice.", "Toast the seeds."]);
  assert.equal(r.steps[1].name, "For the topping");
  assert.equal(r.extras.length, 0);
});

test("German headings and servings in the heading", () => {
  const r = RT.parse(`Zutaten für 4 Personen
- 500 g Mehl
- 2 EL Öl
Zubereitung
Das Mehl mit dem Öl verkneten und den Teig eine Stunde ruhen lassen, bis er weich ist.`);
  assert.equal(r.yield, "4 servings");
  assert.equal(items(r.ingredients).length, 2);
  assert.equal(items(r.steps).length, 1);
});

test("a video caption without headings", () => {
  const r = RT.parse(`Creamy mushroom risotto, ready in 30 minutes!
300 g arborio rice
250 g mushrooms
1 litre stock
50 g parmesan
1. Fry the mushrooms until golden and set aside.
2. Toast the rice, then add the stock a ladle at a time while stirring.
Follow me for more easy dinners`);
  assert.equal(items(r.ingredients).length, 4);
  assert.equal(items(r.steps).length, 2);
});

test("'Step 1' on its own line, and junk lines dropped", () => {
  const r = RT.parse(`Ingredients
▢ 2 eggs
Advertisement
- 100 g sugar
Instructions
Step 1
Whisk the eggs
with the sugar.

Step 2
Bake.
Print Recipe`);
  assert.deepEqual(items(r.ingredients), ["2 eggs", "100 g sugar"]);
  assert.deepEqual(items(r.steps), ["Whisk the eggs with the sugar.", "Bake."]);
});

test("a step that mentions a time stays a step", () => {
  const r = RT.parse(`Method
1. Cook 10 min.
2. Bake for 25 minutes.`);
  assert.equal(items(r.steps).length, 2);
  assert.deepEqual(r.times, {});
});

test("facts in many forms", () => {
  assert.equal(RT.factsOf("Pour 4 personnes").yield, "4 servings");
  assert.equal(RT.factsOf("Serves 4-6").yield, "4-6 servings");
  assert.equal(RT.factsOf("Makes 24 cookies").yield, "24 cookies");
  assert.equal(RT.factsOf("Prep time: 15 mins").prep, "15 min");
  assert.equal(RT.factsOf("Temps de cuisson : 45 mn").cook, "45 min");
  assert.equal(RT.factsOf("Pour the batter into 2 tins").found, false);
  assert.equal(RT.niceDuration("PT1H30M"), "1 hr 30 min");
  assert.equal(RT.niceDuration("PT90M"), "1 hr 30 min");
  assert.equal(RT.niceDuration("P0DT0H20M"), "20 min");
  assert.equal(RT.niceDuration("1h15"), "1 hr 15 min");
  assert.equal(RT.niceDuration("PT0M"), "");
});

test("ingredient lines", () => {
  const p = RT.parseIngredient("1 1/2 cups (360 ml) whole milk, warmed");
  assert.equal(p.qty, 1.5); assert.equal(p.unit, "cup"); assert.equal(p.item, "whole milk"); assert.equal(p.note, "360 ml, warmed");
  assert.equal(RT.parseIngredient("2 c. à soupe d'huile d'olive").unit, "tbsp");
  assert.equal(RT.parseIngredient("2 c. à soupe d'huile d'olive").item, "huile d'olive");
  assert.equal(RT.parseIngredient("3 gousses d'ail").unit, "clove");
  assert.equal(RT.parseIngredient("2 garlic cloves").unit, "");
  assert.equal(RT.parseIngredient("2 large eggs").unit, "");
  assert.equal(RT.parseIngredient("a few sprigs of thyme").qty, null);
  assert.equal(RT.parseIngredient("½ tsp cumin").qty, 0.5);
});

test("scaling keeps the author's words", () => {
  const cases = [
    ["1,5 kg de pommes de terre", 2, "3 kg de pommes de terre"],
    ["1 cup (240 ml) whole milk", 2, "2 cup (480 ml) whole milk"],
    ["1 (400 g) tin chopped tomatoes", 2, "2 (400 g) tin chopped tomatoes"],
    ["An onion, chopped", 2, "2 onions, chopped"],
    ["A pinch of salt", 3, "A pinch of salt"],
    ["2-3 tbsp olive oil", 0.5, "1–1½ tbsp olive oil"],
    ["200g/7oz butter", 0.5, "100g/3½oz butter"],
    ["250 g flour", 1.5, "375 g flour"],
    ["Salt and pepper", 2, "Salt and pepper"],
  ];
  for (const [line, f, want] of cases) assert.equal(RT.scaleIngredient(line, f), want, line);
  assert.equal(RT.servingsOf("4 servings"), 4);
});

test("links", () => {
  assert.equal(RT.cleanUrl("https://captainjules.substack.com/p/le-pain?r=9j45rt&utm_medium=ios"), "https://captainjules.substack.com/p/le-pain");
  assert.equal(RT.cleanUrl("https://youtu.be/abc123?si=xyz"), "https://www.youtube.com/watch?v=abc123");
  assert.equal(RT.cleanUrl("https://www.youtube.com/watch?v=abc&si=1&feature=share"), "https://www.youtube.com/watch?v=abc");
  assert.equal(RT.cleanUrl("https://site.com/recipe/?id=7&utm_source=x#comments"), "https://site.com/recipe/?id=7");
  assert.equal(RT.urlKey("https://www.site.com/recipe/"), RT.urlKey("http://site.com/recipe?fbclid=1"));
  assert.equal(RT.findUrl("Look at this! https://www.bbcgoodfood.com/recipes/easy-pancakes."), "https://www.bbcgoodfood.com/recipes/easy-pancakes");
  assert.equal(RT.findUrl("no link here"), "");
});

test("a line of labelled facts, with labels the app doesn't know", () => {
  const r = RT.parse("Friday pizza night.\n\nMakes: 4 small pizzas  ·  Prep: 20 min  ·  Rise: 1 hr  ·  Cook: 12 min  ·  Difficulty: easy\n\nINGREDIENTS\n- 500 g flour\n\nMETHOD\n1. Knead.");
  assert.equal(r.yield, "4 small pizzas");
  assert.deepEqual(r.times, { prep: "20 min", rest: "1 hr", cook: "12 min" });
  assert.deepEqual(r.facts, [{ k: "Difficulty", v: "easy" }]);
  assert.equal(r.description, "Friday pizza night.");
  assert.equal(RT.parse("INGREDIENTS\n- Salt: to taste\n- 1 egg").ingredients[0].items.length, 2);
});

test("serves and makes stay apart, and survive a save", () => {
  assert.equal(RT.niceYield("Makes 12"), "Makes 12");
  assert.equal(RT.niceYield("Servings: 4"), "4 servings");
  assert.equal(RT.niceYield("6 people"), "6 servings");
  assert.deepEqual(RT.yieldFact("Makes 12"), { k: "Makes", v: "12" });
  assert.deepEqual(RT.yieldFact("1 loaf"), { k: "Makes", v: "1 loaf" });
  assert.deepEqual(RT.yieldFact("4-6 as a starter"), { k: "Serves", v: "4-6 as a starter" });
  assert.deepEqual(RT.yieldFact("4 servings"), { k: "Serves", v: "4" });
  for (const y of ["Makes 12", "24 cookies", "4 servings", "4-6 as a starter", "1 loaf"]) {
    const text = RT.format({ ...RT.emptyRecipe(), yield: y, ingredients: [{ name: "", items: ["1 egg"] }] });
    assert.equal(RT.parse(text).yield, y, text);
  }
  assert.match(RT.format({ ...RT.emptyRecipe(), yield: "Makes 12" }), /^Makes: 12$/m);
});

test("whole things scale to halves, not sixths", () => {
  assert.equal(RT.scaleIngredient("2 large eggs", 13 / 12), "2 large eggs");
  assert.equal(RT.scaleIngredient("1 onion, chopped", 1.25), "1½ onion, chopped");
  assert.equal(RT.scaleIngredient("1 egg", 0.5), "½ egg");
  assert.equal(RT.scaleIngredient("100g plain flour", 13 / 12), "110g plain flour");
});

test("share and pin buttons in any language are not steps", () => {
  const r = RT.parse("INGREDIENTS\n- 1 egg\n\nMETHOD\n1. Beat the egg.\nPartager sur Facebook\nTeilen auf WhatsApp\nÉpingler sur Pinterest\nShare this recipe\n2. Cook it.\nShare the love: this one freezes well.");
  assert.deepEqual(r.steps[0].items, ["Beat the egg.", "Cook it.", "Share the love: this one freezes well."]);
});

test("a 'Tip:' line after the method is a note", () => {
  const r = RT.parse("Ingredients\n6 apples\n2 tbsp sugar\n\nMethod\n1. Heat the oven.\n2. Bake for 40 minutes.\n\nTip: lovely with custard.\nNote : se garde 2 jours.");
  assert.deepEqual(r.steps[0].items, ["Heat the oven.", "Bake for 40 minutes."]);
  assert.deepEqual(r.notes, ["Lovely with custard.", "Se garde 2 jours."]);
});

test("metric: cups become grams or ml, the rest of the line stays", () => {
  const m = (l, o) => RT.toMetric(l, o);
  assert.equal(m("1 1/2 cups all-purpose flour, sifted"), "190 g all-purpose flour, sifted");
  assert.equal(m("1/2 cup packed brown sugar"), "110 g packed brown sugar");
  assert.equal(m("2 sticks unsalted butter, softened"), "225 g unsalted butter, softened");
  assert.equal(m("2-3 cups chicken stock"), "480–720 ml chicken stock");
  assert.equal(m("2 cups coconut milk"), "480 ml coconut milk");
  assert.equal(m("1 lb ground beef"), "455 g ground beef");
  assert.equal(m("a cup of rice"), "185 g rice");
  assert.equal(m("1 tasse de farine"), "125 g de farine");
  // The cup words a translated recipe uses, in every app language.
  assert.equal(m("2 koppar mjölk", { comma: true }), "480 ml mjölk");
  assert.equal(m("1 kopp mjöl"), "125 g mjöl");
  assert.equal(m("1 1/2 Tassen Mehl"), "190 g Mehl");
  assert.equal(m("1 taza de harina"), "125 g de harina");
  assert.equal(m("6 cups water"), "1.45 l water");
  assert.equal(m("6 cups water", { comma: true }), "1,45 l water");
  // The author's own metric amount wins.
  assert.equal(m("1 cup (240 ml) whole milk"), "240 ml whole milk");
  assert.equal(m("8 oz/225 g spaghetti"), "225 g spaghetti");
  // Nothing to convert: unchanged.
  for (const l of ["1 tbsp olive oil", "2 large eggs", "200 g butter", "Salt and pepper"]) assert.equal(m(l), l);
  // Pack sizes and pieces.
  assert.equal(m("1 (14-ounce) can diced tomatoes"), "1 (395 g) can diced tomatoes");
  assert.equal(m("1 2-inch piece ginger, grated"), "1 piece ginger (5 cm), grated");
});

test("metric: oven temperatures, pans and amounts inside steps", () => {
  const t = RT.metricText;
  assert.equal(t("Preheat the oven to 350°F (180°C)."), "Preheat the oven to 180°C.");
  assert.equal(t("Bake at 375 degrees F for 25 minutes."), "Bake at 190°C for 25 minutes.");
  assert.equal(t("Heat oven to 425F. Grease a 9x13-inch pan."), "Heat oven to 220°C. Grease a 23x33 cm pan.");
  assert.equal(t("Bake at 325-350°F"), "Bake at 160–180°C");
  assert.equal(t("Cook to 165°F inside."), "Cook to 74°C inside.");
  assert.equal(t("Add ½ cup of the pasta water and 1 lb shrimp."), "Add 120 ml of the pasta water and 455 g shrimp.");
  assert.equal(t("Heat oven to 180C/160C fan/350F/gas 4."), "Heat oven to 180C/160C fan/gas 4.");
  for (const s of ["Bake for 20 minutes.", "Fold in 2 eggs.", "Add 2 tbsp butter.", "Cut into 4 pieces."]) assert.equal(t(s), s);
});

test("metric: knows when a recipe has anything to convert", () => {
  assert.equal(RT.hasImperial(RT.parse("INGREDIENTS\n- 1 cup sugar\n- 2 eggs\n\nMETHOD\n1. Mix.")), true);
  assert.equal(RT.hasImperial(RT.parse("INGREDIENTS\n- 200 g sugar\n- 2 eggs\n\nMETHOD\n1. Bake at 350°F.")), true);
  assert.equal(RT.hasImperial(RT.parse("INGREDIENTS\n- 200 g sugar\n- 2 eggs\n\nMETHOD\n1. Bake at 180°C for 20 minutes.")), false);
});

test("headings and facts in every app language read back the same", () => {
  const src = "Pancakes\n\nServes 4  ·  Prep: 10 min  ·  Cook: 20 min\n\nINGREDIENTS\n- 1 1/2 cups flour\n- 1 cup milk\n\nMETHOD\n1. Mix until smooth.\n2. Fry for 2 minutes each side.\n\nNOTES\n- Keeps for a day.";
  const r = RT.parse(src, { title: true });
  const key = (x) => JSON.stringify([x.yield, x.times, x.ingredients, x.steps, x.notes]);
  const sets = {
    fr: { serves: "Portions", makes: "Donne", prep: "Préparation", cook: "Cuisson", rest: "Repos", total: "Temps total", ingredients: "Ingrédients", method: "Préparation", notes: "Notes" },
    sv: { serves: "Portioner", makes: "Ger", prep: "Förberedelse", cook: "Tillagningstid", rest: "Vilotid", total: "Totaltid", ingredients: "Ingredienser", method: "Gör så här", notes: "Anteckningar" },
    de: { serves: "Portionen", makes: "Ergibt", prep: "Vorbereitung", cook: "Kochzeit", rest: "Ruhezeit", total: "Gesamtzeit", ingredients: "Zutaten", method: "Zubereitung", notes: "Notizen" },
    es: { serves: "Raciones", makes: "Rinde", prep: "Preparación", cook: "Cocción", rest: "Reposo", total: "Tiempo total", ingredients: "Ingredientes", method: "Preparación", notes: "Notas" },
  };
  for (const [code, labels] of Object.entries(sets)) assert.equal(key(RT.parse(RT.format(r, { labels }))), key(r), code);
});

test("guesses the language a recipe is written in", () => {
  assert.equal(RT.detectLang("Mix the flour with the milk until smooth, then add the eggs and cook for 2 minutes in a large pan."), "en");
  assert.equal(RT.detectLang("Faire fondre le beurre dans une casserole. Ajouter la farine et mélanger pendant 2 minutes, puis verser le lait."), "fr");
  assert.equal(RT.detectLang("Smält smöret i en kastrull. Tillsätt mjölet och vispa i 2 minuter, häll sedan i mjölken och låt koka."), "sv");
  assert.equal(RT.detectLang("Die Butter in einem Topf schmelzen. Das Mehl hinzufügen und 2 Minuten rühren, dann die Milch zugeben."), "de");
  assert.equal(RT.detectLang("Derretir la mantequilla en una cazuela. Añadir la harina y mezclar durante 2 minutos, luego agregar la leche."), "es");
  assert.equal(RT.detectLang("Pancakes"), "");
});
