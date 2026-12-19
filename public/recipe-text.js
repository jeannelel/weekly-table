// The Weekly Table: reading recipe text. Shared by the server (require) and the browser (window.RecipeText),
// so a recipe is understood the same way wherever it comes from: a recipe card on a website, a blog post,
// a newsletter, a video caption, or text pasted in by hand.
//
// The saved copy of a recipe is plain text in this shape, which people can also edit by hand:
//
//   A short description.
//
//   Serves: 4  ·  Prep: 15 min  ·  Cook: 30 min
//
//   INGREDIENTS
//   For the sauce:
//   - 2 tbsp olive oil
//
//   METHOD
//   For the sauce:
//   1. Warm the oil.
//
//   NOTES
//   - Keeps for 3 days.
//
// parse() reads that shape back, and also reads messy text from anywhere, in English, French, German,
// Italian, Spanish, Dutch, Danish, Swedish and Norwegian. format() writes the shape above.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RecipeText = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------- small text helpers ----------
  const ENT = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", shy: "",
    rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", sbquo: "‚", bdquo: "„", laquo: "«", raquo: "»", prime: "′", Prime: "″",
    ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", deg: "°", times: "×", divide: "÷", minus: "−", plusmn: "±",
    frac12: "½", frac14: "¼", frac34: "¾", frac13: "⅓", frac23: "⅔", frac15: "⅕", frac16: "⅙", frac18: "⅛", frac38: "⅜", frac58: "⅝", frac78: "⅞",
    copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", cent: "¢", yen: "¥", sect: "§", para: "¶", iexcl: "¡", iquest: "¿", ordm: "º", ordf: "ª",
    sup1: "¹", sup2: "²", sup3: "³", micro: "µ", szlig: "ß", oelig: "œ", OElig: "Œ", aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø", aring: "å", Aring: "Å",
    eth: "ð", thorn: "þ", ccedil: "ç", Ccedil: "Ç", ntilde: "ñ", Ntilde: "Ñ", yuml: "ÿ", check: "✓", star: "☆", starf: "★",
  };
  for (const [v, chars] of [["acute", "aeiouyAEIOUY"], ["grave", "aeiouAEIOU"], ["circ", "aeiouAEIOU"], ["uml", "aeiouAEIOU"], ["tilde", "aoAO"]]) {
    for (const c of chars) ENT[c + v] = (c + { acute: "́", grave: "̀", circ: "̂", uml: "̈", tilde: "̃" }[v]).normalize("NFC");
  }
  function decodeOnce(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
      if (e[0] === "#") {
        const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
      }
      return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
    });
  }
  // Some sites encode twice ("&amp;#39;"), so decode until nothing changes (at most three times).
  function decodeEntities(s) {
    s = String(s ?? "");
    for (let i = 0; i < 3 && /&[#a-z0-9]+;/i.test(s); i++) { const n = decodeOnce(s); if (n === s) break; s = n; }
    return s;
  }
  // HTML or text to one clean line.
  function plain(v) {
    return decodeEntities(String(v ?? "").replace(/<(br|\/p|\/li|\/div|\/h\d)\b[^>]*>/gi, " ").replace(/<[^>]+>/g, ""))
      .replace(/[​-‍﻿]/g, "").replace(/\s+/g, " ").trim();
  }
  // HTML to text with its line breaks kept.
  function lines(v) {
    return decodeEntities(String(v ?? "")
      .replace(/<(br|hr)\b[^>]*>/gi, "\n").replace(/<\/(p|li|div|h\d|tr|ul|ol|section|blockquote)>/gi, "\n").replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, ""))
      .replace(/[​-‍﻿]/g, "").replace(/[ \t ]+/g, " ").split(/\n/).map((l) => l.trim()).filter(Boolean);
  }
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’']/g, "'");
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const words = (s) => (String(s).match(/\S+/g) || []).length;

  // ---------- headings ----------
  // Matched on lower case text without accents. Each may be followed by more words ("Ingredients for 4").
  const ING_RE = /^(?:the |les |des |mes |nos |liste des |list of |die |le |gli |los |las |de )?(?:ingredients?|ingredientes|ingredienti|ingredienten|ingredienser|ingredienslista|zutaten|zutatenliste|what you(?:'ll| will)? need|you(?:'ll| will)? need|il (?:vous|te) faut|ce qu'il (?:vous|te) faut|ce dont (?:vous avez|tu as) besoin|shopping list|einkaufsliste|du skal bruge|det skal du bruge|du behover|occorrente|necesitas|benodigdheden|boodschappen(?:lijst)?)\b/;
  const METHOD_RE = /^(?:the |la |les |die |de |el |il )?(?:method|methods|instructions?|directions?|steps?|preparation|prep(?:aration)? method|how to (?:make|cook|prepare)(?: it| this)?|how it'?s made|cooking(?: instructions| method)?|recipe steps|let'?s (?:cook|make it)|etapes?|deroulement|realisation|marche a suivre|preparation de la recette|zubereitung|anleitung|so geht'?s|zubereitungsschritte|arbeitsschritte|procedimento|preparazione|metodo|preparacion|elaboracion|pasos|instrucciones|modo de preparacion|bereiding|bereidingswijze|werkwijze|fremgangsmade|fremgangsmaade|sadan gor du|tilberedning|gor sa har|sa gor du|instruktioner|tillagning|framgangsmate|slik gjor du)\b/;
  const NOTES_RE = /^(?:recipe |cook'?s |chef'?s |my |our |a few |some |les |mes |nos |le |notre |mon |unsere |meine |i |mis |el |de )?(?:notes?|tips?|tips (?:and|&) tricks|tricks|hints?|astuces?|conseils?|remarques?|bon a savoir|le petit plus|tipps?|hinweise?|notizen|anmerkungen|consigli?|notas?|consejos?|trucos?|opmerkingen|noter|anteckningar|tips og tricks|variations?|substitutions?|swaps?|storage|storing|to store|make ahead|freezing|serving suggestions?|to serve|faq|conservation|variantes?|aufbewahrung|varianten|conservazione|varianti|conservacion|bewaren|opbevaring|forvaring|oppbevaring)\b/;
  const OTHER_RE = /^(?:equipment|tools|utensils|you'?ll also need|nutrition(?: facts| information| info)?|nutritional information|materiel(?: necessaire)?|ustensiles?|valeurs nutritionnelles|ausstattung|utensilien|kuchengerate|nahrwerte|nahrwertangaben|attrezzatura|utensili|valori nutrizionali|utensilios|valor nutricional|informacion nutricional|benodigd(?:heden)? keukengerei|voedingswaarde|udstyr|naeringsindhold|utrustning|naringsvarde|utstyr|naeringsinnhold|allergens?|allergenes?|allergene)\b/;
  // A sub-heading inside a list: "For the sauce", "Pour la pâte", "Für den Teig".
  const GROUP_RE = /^(?:for (?:the|a|an|your|serving)\b|to (?:serve|finish|garnish|decorate)\b|pour (?:la|le|les|l'|un|une|servir|la finition|le dressage)|für (?:den|die|das|eine?n?)\b|zum (?:servieren|garnieren)|per (?:il|la|lo|le|i|gli|l'|servire)|para (?:el|la|los|las|servir|decorar)|voor (?:de|het|een)\b|til (?:den|det|de|servering|pynt)|till (?:den|det|servering)|garnish|topping|toppings|filling|frosting|glaze|dressing|marinade|sauce|garniture|farce|glacage|nappage|pate|creme|decoration|dressage|fullung|teig|belag|glasur|ripieno|impasto|guarnizione|relleno|masa|cobertura|vulling|beslag|deeg|fyld|dej|fyllning|deg)\b/;

  function stripMd(l) {
    return l.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
      .replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|\s)[*_]([^*_\s][^*_]*?)[*_](?=\s|$|[.,:;!?])/g, "$1$2").replace(/`+/g, "");
  }
  // Is this line a heading? Returns { kind: "ings"|"method"|"notes"|"other"|"group", text } or null.
  function headingOf(raw, sec) {
    let l = raw.trim(), marked = false;
    const md = /^#{1,6}\s+(.+?)\s*#*$/.exec(l); if (md) { l = md[1]; marked = true; }
    const bold = /^(\*\*|__)(.+)\1:?$/.exec(l); if (bold) { l = bold[2]; marked = true; }
    l = stripMd(l).replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}️‍\s]+/u, "").replace(/[\p{Extended_Pictographic}️‍]+\s*$/u, "").trim();
    if (!l || l.length > 70) return null;
    const colon = /[:：]\s*$/.test(l);
    const text = l.replace(/\s*[:：]\s*$/, "").replace(/^[-–—=*•\s]+|[-–—=*\s]+$/g, "").trim();
    if (!text) return null;
    const f = fold(text).replace(/^\d+[.)]\s*/, "");
    const caps = /^[^a-z]*[A-ZÀ-Ý][^a-z]*$/.test(text) && /[A-ZÀ-Ý]{3}/.test(text) && words(text) <= 6;
    // Short lines only, and never "Prep: 30 min" style facts.
    const short = words(text) <= 8 && !/[.!?]$/.test(text);
    if (!short) return null;
    if (STEPWORD_RE.test(f)) return null;
    const isFact = factsOf(l).found;
    if (ING_RE.test(f)) return { kind: "ings", text, facts: factsOf(text) };
    if ((sec === "ings" || sec === "method") && (colon || marked) && GROUP_RE.test(f) && words(text) <= 6 && !/\d/.test(text)) return { kind: "group", text };
    if (METHOD_RE.test(f) && !isFact && !(words(text) > 3 && !marked && !caps && !colon)) return { kind: "method", text };
    if (NOTES_RE.test(f) && (marked || caps || colon || words(text) <= 3)) return { kind: "notes", text };
    if (OTHER_RE.test(f) && (marked || caps || colon || words(text) <= 4)) return { kind: "other", text };
    if (isFact) return null;
    // Inside the ingredients or the method, a short label becomes a group ("For the sauce:").
    if (sec === "ings" || sec === "method") {
      if ((colon || marked || caps) && words(text) <= 7 && !/^\d/.test(text) && !(colon && looksLikeIngredient(text) && /\d/.test(text))) return { kind: "group", text: caps ? cap(text.toLowerCase()) : text };
      if (GROUP_RE.test(f) && words(text) <= 6 && !/\d/.test(text) && (marked || colon || /^(for|pour|fur|per|para|voor|til|till|to)\b/.test(f))) return { kind: "group", text };
      return null;
    }
    if (marked || caps) return { kind: "other", text: caps ? cap(text.toLowerCase()) : text };
    return null;
  }

  // ---------- servings and times ----------
  const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six_: 6, huit: 8, dix: 10, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, acht: 8 };
  const SERV_LABEL = "serves|servings?|portions?|yields?|makes|pour|for|personnes?|parts?|rendement|portionen|personen|fur|porzioni|persone|dosi(?: per)?|raciones|porciones|personas|para|antal|portioner|personer|til|voor|persoon|personen";
  const SERV_A = new RegExp(`(?:^|[\\s(,·|])(?:${SERV_LABEL})\\s*[:：]?\\s*(?:about |approx\\.? |environ |ca\\.? )?(\\d+(?:\\s*(?:-|–|to|à|a|bis)\\s*\\d+)?)(\\s*(?:people|persons?|personnes?|pers\\.?|servings?|portions?|parts?|portionen|personen|porzioni|persone|raciones|porciones|personas|portioner|personer|persoon|pieces?|pièces?|stuck|cookies?|muffins?|loaf|loaves|slices?|biscuits?|cupcakes?|bars?|squares?|pancakes?|crepes?|crêpes?|tranches?|parts?)\\b)?`, "i");
  const SERV_B = /(?:^|[\s(,·|])(\d+(?:\s*(?:-|–|to|à|bis)\s*\d+)?)\s*(people|persons|personnes|pers\.?|servings|portions|portionen|personen|porzioni|persone|raciones|porciones|personas|portioner|personer)\b/i;
  const T_PREP = "prep(?:aration)?(?: time)?|active(?: time)?|hands[- ]on(?: time)?|temps de pr[ée]paration|pr[ée]paration|pr[ée]p\\.?|vorbereitung(?:szeit)?|zubereitungszeit|arbeitszeit|preparazione|tempo di preparazione|preparaci[óo]n|tiempo de preparaci[óo]n|bereidingstijd|voorbereidingstijd|voorbereiding|forberedelse(?:stid)?|arbejdstid|f[öo]rberedelsetid|arbetstid|forberedelsestid";
  const T_COOK = "cook(?:ing)?(?: time)?|bak(?:e|ing)(?: time)?|temps de cuisson|cuisson|backzeit|kochzeit|garzeit|backen|cottura|tempo di cottura|cocci[óo]n|tiempo de cocci[óo]n|horneado|kooktijd|baktijd|oventijd|ovntid|tilberedningstid|tillagningstid|steketid|koketid";
  const T_TOTAL = "total(?: time)?|temps total|ready in|time|gesamtzeit|gesamt|tempo totale|tiempo total|totale tijd|totaltid|tid i alt|i alt|tid|temps|zeit|tempo|tiempo|tijd";
  const T_REST = "rest(?:ing)?(?: time)?|chill(?:ing)?(?: time)?|proof(?:ing)?(?: time)?|ris(?:e|ing)(?: time)?|marinat(?:e|ing)(?: time)?|temps de repos|repos|pousse|ruhezeit|ruhen|gehzeit|riposo|lievitazione|reposo|rusttijd|hviletid|vilotid|hevetid";
  const DUR = "(\\d+(?:[.,]\\d+)?\\s*(?:h|hr|hrs|hours?|heures?|std\\.?|stunden?|ore|ora|horas?|uur|timer?|tim|t)\\b\\.?(?:\\s*(?:and|et|und|e|y|en|og|och)?\\s*\\d+\\s*(?:min|mins|minutes?|mn|minuten|minuti|minutos|minutter|minuter|m)?\\b)?|\\d+(?:[.,]\\d+)?\\s*(?:min|mins|minutes?|mn|minuten|minuti|minutos|minutter|minuter)\\b\\.?|\\d+h\\d+)";
  const timeRe = (labels) => new RegExp(`(?:^|[\\s(,·|•])(?:${labels})\\s*(?:[:：]|-|–)?\\s*(?:about |approx\\.? |environ |ca\\.? )?${DUR}`, "i");
  const TIMES = [["prep", timeRe(T_PREP)], ["cook", timeRe(T_COOK)], ["rest", timeRe(T_REST)], ["total", timeRe(T_TOTAL)]];
  // "1 hr 30 min" from "1h30", "90 min", "1 heure 30" or "PT1H30M".
  function niceDuration(v) {
    if (!v) return "";
    let s = String(v).trim();
    const iso = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(s);
    let mins;
    if (iso && s.length > 1 && !/^PT?$/i.test(s)) mins = Number(iso[1] || 0) * 1440 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0) + Number(iso[4] || 0) / 60;
    else {
      s = fold(s);
      const hm = /^(\d+)\s*h\s*(\d+)$/.exec(s.replace(/\s+/g, ""));
      const h = /(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hours?|heures?|std|stunden?|ore|ora|horas?|uur|timer?|tim|t)\b/.exec(s);
      const m = /(\d+)\s*(?:min|mins|minutes?|mn|minuten|minuti|minutos|minutter|minuter|m)\b/.exec(s);
      if (hm) mins = Number(hm[1]) * 60 + Number(hm[2]);
      else if (h || m) {
        mins = (h ? Number(h[1].replace(",", ".")) * 60 : 0) + (m ? Number(m[1]) : 0);
        if (h && !m) { const after = /(?:h|heures?|hours?|hrs?|std|stunden?)\s*(\d{1,2})\b(?!\s*(?:h|°))/.exec(s); if (after) mins += Number(after[1]); }
      } else return String(v).trim().slice(0, 40);
    }
    mins = Math.round(mins);
    if (!mins || mins < 0) return "";
    const d = Math.floor(mins / 1440), hh = Math.floor((mins % 1440) / 60), mm = mins % 60;
    return [d ? `${d} day${d > 1 ? "s" : ""}` : "", hh ? `${hh} hr` : "", mm ? `${mm} min` : ""].filter(Boolean).join(" ");
  }
  // Yields are kept as "4 servings", "Makes 12" or as written ("1 loaf", "4-6 as a starter").
  const BARE_NUM = /^\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+)?$/;
  function niceYield(v) {
    const s = plain(Array.isArray(v) ? v.join(" ") : v).replace(/\s+/g, " ").trim();
    if (!s) return "";
    if (BARE_NUM.test(s)) return `${s} servings`;
    let m = /^(?:serves|servings?|portions?|personnes?|pour)\s*[:：]?\s*(.+)$/i.exec(s);
    if (m) return (BARE_NUM.test(m[1]) ? `${m[1]} servings` : m[1]).slice(0, 60);
    m = /^(?:makes|yields?|rendement|donne)\s*[:：]?\s*(.+)$/i.exec(s);
    if (m) return (BARE_NUM.test(m[1]) ? `Makes ${m[1]}` : m[1]).slice(0, 60);
    m = /^(\d+(?:\s*[-–]\s*\d+)?)\s*(?:people|persons?|portions?|servings?|personnes?|pers\.?|personen|persone|personas|personer|porzioni|porciones|raciones|portioner|portionen)\.?$/i.exec(s);
    if (m) return `${m[1]} servings`;
    return s.slice(0, 60);
  }
  // How a yield is labelled: { k: "Serves" | "Makes", v }. "1 loaf" and "24 cookies" are made; "4-6 as a starter" is served.
  function yieldFact(y) {
    const s = String(y || "").trim();
    if (!s) return null;
    let m = /^(.+?)\s*servings?$/i.exec(s);
    if (m) return { k: "Serves", v: m[1] };
    m = /^makes\s+(.+)$/i.exec(s);
    if (m) return { k: "Makes", v: m[1] };
    if (/^\d[\d\s.,½¼¾⅓⅔–-]*\s*[a-zà-ÿ]/i.test(s) && !/^\d[\d\s.,½¼¾⅓⅔–-]*\s*(?:as|to|for|people|persons?|adults?|kids|children|hungry|generously)\b/i.test(s)) return { k: "Makes", v: s };
    return { k: "Serves", v: s };
  }
  // "Makes: 4 small pizzas  ·  Prep: 20 min  ·  Rise: 1 hr": a line of labelled facts, as written by format()
  // and by many sites. Known labels are read; others ("Rise", "Difficulty") are kept as they are.
  const YIELD_LABEL = /^(?:serves|servings?|portions?|personnes?|pour|for|nombre de (?:personnes|parts)|portionen|personen|porzioni|persone|raciones|porciones|personas|portioner|personer|antal|voor)$/;
  const MAKES_LABEL = /^(?:makes|yield|yields|rendement|donne|ergibt|menge|resa|rinde|levert|giver|ger)$/;
  function labelledFacts(line) {
    const segs = String(line || "").split(/\s*[·|•]\s*|\s{2,}/).map((x) => x.trim()).filter(Boolean);
    if (!segs.length || segs.length > 8) return null;
    const out = { found: false, extra: [] };
    let known = 0;
    for (const sg of segs) {
      const m = /^([^:：]{2,32}?)\s*[:：]\s*(\S.{0,60})$/.exec(sg);
      if (!m) return null;
      const label = m[1].trim(), value = m[2].trim(), f = fold(label);
      if (YIELD_LABEL.test(f)) { out.yield = /^\d+(?:\s*[-–]\s*\d+)?$/.test(value) ? `${value} servings` : niceYield(value); known++; continue; }
      if (MAKES_LABEL.test(f)) { const ny = niceYield(value); out.yield = yieldFact(ny).k === "Makes" ? ny : `Makes ${value}`; known++; continue; }
      let hit = false;
      for (const [k, labels] of [["prep", T_PREP], ["cook", T_COOK], ["rest", T_REST], ["total", T_TOTAL]]) {
        if (new RegExp(`^(?:${labels})$`, "i").test(f) || new RegExp(`^(?:${labels})$`, "i").test(label)) { const d = niceDuration(value); if (d) { out[k] = d; known++; hit = true; } break; }
      }
      if (!hit) out.extra.push({ k: cap(label), v: value });
    }
    if (!known) return null;
    out.found = true;
    return out;
  }
  // Facts in a line: servings and times. Returns { found, yield, prep, cook, rest, total, extra }.
  function factsOf(line) {
    const lab = labelledFacts(line);
    if (lab) return lab;
    const out = { found: false };
    const l = String(line || "");
    if (!/\d/.test(l) || l.length > 220) return out;
    for (const [k, re] of TIMES) { const m = re.exec(l); if (m) { const d = niceDuration(m[1]); if (d) { out[k] = d; out.found = true; } } }
    const s = SERV_A.exec(l) || SERV_B.exec(l);
    if (s) {
      const n = s[1].replace(/\s+/g, " "), unit = (s[2] || "").trim();
      const pre = fold(s[0]);
      // "for 20 minutes" is a time, not servings.
      if (!/\b(min|minutes?|hours?|h|heures?|mn|°|degrees?|cm|in|inch|g|kg|ml|cl|l)\b/.test(fold(l.slice(s.index + s[0].length, s.index + s[0].length + 12))) || unit) {
        if (!/^\s*[(,·|]?\s*(for|pour|fur|para|til|voor)\b/.test(pre) || unit || /^\s*(for|pour|fur|para|til|voor)\s*[:：]/.test(pre)) {
          out.yield = unit && !/^(servings?|portions?|portionen|porzioni|porciones|raciones|portioner)$/i.test(unit) ? `${n} ${unit}` : `${n} servings`;
          if (/^(people|persons?|personnes?|pers\.?|personen|persone|personas|personer|persoon)$/i.test(unit)) out.yield = `${n} servings`;
          out.found = true;
        }
      }
    }
    return out;
  }
  // Is a whole line just facts (so it should not show up as an ingredient or a step)?
  function isFactLine(l) {
    if (labelledFacts(l)) return true;
    const f = factsOf(l); if (!f.found) return false;
    const rest = fold(l).replace(new RegExp(`(?:${SERV_LABEL}|${T_PREP}|${T_COOK}|${T_TOTAL}|${T_REST}|difficult[ey]|difficulte|niveau|level|cost|cout|budget|schwierigkeit|difficolta|dificultad|moeilijkheid|easy|facile|einfach|facile|facil|makkelijk|medium|moyen|hard|difficile)`, "gi"), "")
      .replace(/\d+(?:[.,]\d+)?/g, "").replace(/\b(h|hr|hrs|hours?|heures?|min|mins|minutes?|mn|people|persons?|personnes?|servings?|portions?|parts?|std|stunden?|minuten|personen|porzioni|persone|ore|minuti|personas|minutos|horas|about|approx|environ|ca|and|et|und|plus|puis|then|to|a|bis)\b/g, "")
      .replace(/[\s:：·|•,()\-–/+.~]+/g, "");
    return rest.length <= 4;
  }

  // ---------- one ingredient line ----------
  const VULGAR = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5, "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8 };
  const VF = "½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞";
  const NUM = `(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[${VF}]|\\d+\\s*[/⁄]\\s*\\d+|\\d+(?:[.,]\\d+)?|[${VF}])`;
  const QTY_RE = new RegExp(`^(${NUM})(?:\\s*(?:-|–|—|to|à|a|bis|o|til|tot|till)\\s*(${NUM}))?`, "i");
  function numOf(s) {
    s = String(s).trim();
    let m = /^(\d+)\s+(\d+)\s*[/⁄]\s*(\d+)$/.exec(s); if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
    m = new RegExp(`^(\\d+)\\s*([${VF}])$`).exec(s); if (m) return Number(m[1]) + VULGAR[m[2]];
    m = /^(\d+)\s*[/⁄]\s*(\d+)$/.exec(s); if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
    if (VULGAR[s] !== undefined) return VULGAR[s];
    const n = Number(s.replace(",", ".")); return Number.isFinite(n) ? n : null;
  }
  // Units, longest first, each with its kind: metric amounts round to whole numbers when scaled,
  // spoons, cups and pieces round to friendly fractions.
  const UNITS = [
    ["c. à soupe|c.à.s|c. a soupe|c à soupe|cuillères? à soupe|cuilleres? a soupe|càs|cas|c\\.s\\.|cs|tbsps?\\.?|tablespoons?|tbl\\.?|tbs\\.?|el|essl[öo]ffel|cucchiai[o]?|cucharadas?|eetlepels?|el\\.|spsk\\.?|spiseskefulde?|matskedar?|msk\\.?|ss\\.?", "tbsp", "spoon"],
    ["c. à café|c.à.c|c. a cafe|c à café|cuillères? à café|cuilleres? a cafe|c. à thé|cuillères? à thé|càc|cac|c\\.c\\.|cc|tsps?\\.?|teaspoons?|tl|teel[öo]ffel|cucchiain[oi]|cucharaditas?|theelepels?|tl\\.|tsk\\.?|teskefulde?|teskedar?|ts\\.?|krm|kryddm[åa]tt", "tsp", "spoon"],
    ["cups?|c\\.|tassen|tasses?|bols?|tazz[ae]|tazas?|kopjes?|koppar|kopper|kopp|kop", "cup", "cup"],
    ["kilogrammes?|kilograms?|kilos?|kg\\.?", "kg", "metric"],
    ["grammes?|grams?|gr\\.?|g\\.?|gramm|grammi|gramos?", "g", "metric"],
    ["milligrams?|mg", "mg", "metric"],
    ["millilitres?|milliliters?|ml\\.?|mls", "ml", "metric"],
    ["centilitres?|centiliters?|cl\\.?", "cl", "metric"],
    ["décilitres?|decilitres?|deciliters?|dl\\.?", "dl", "metric"],
    ["litres?|liters?|l\\.?|lt\\.?|litri|litros?", "l", "metric"],
    ["ounces?|oz\\.?", "oz", "imperial"],
    ["fl\\.? ?oz\\.?|fluid ounces?", "fl oz", "imperial"],
    ["pounds?|lbs?\\.?", "lb", "imperial"],
    ["pints?|pt\\.?", "pint", "imperial"],
    ["quarts?|qt\\.?", "quart", "imperial"],
    ["gallons?|gal\\.?", "gallon", "imperial"],
    ["pinch(?:es)?|pincées?|pincees?|prisen?|pizzichi|pizzico|pizcas?|snufjes?|knivspidse?r?|nypa", "pinch", "count"],
    ["dash(?:es)?|trait|splash(?:es)?|spritzer|schuss|goccio|chorrito|scheutje|st[æa]nk", "dash", "count"],
    ["cloves?|gousses?|zehen?|spicchi|spicchio|dientes?|teentjes?|teen|fed|klyftor|klyfta", "clove", "count"],
    ["cans?|tins?|boîtes?|boites?|dosen?|lattin[ae]|latas?|blikjes?|blik|d[åa]ser?|burkar?", "can", "count"],
    ["jars?|pots?|bocaux|bocal|gl[äa]ser|glas|vasett[oi]|tarros?|potjes?|glass?", "jar", "count"],
    ["packets?|packages?|pkgs?\\.?|packs?|sachets?|paquets?|p[äa]ckchen|packungen?|bustin[ae]|confezion[ei]|sobres?|paquetes?|zakjes?|pakjes?|pakker?|breve|p[åa]sar?|paket|pk\\.?", "packet", "count"],
    ["bunch(?:es)?|bottes?|bouquets?|bund|b[üu]ndel|mazz[oi]|manojos?|bosjes?|bos|bundter?|knippe", "bunch", "count"],
    ["handfuls?|poignées?|poignees?|handvoll|manciat[ae]|pu[ñn]ados?|handjes?|h[åa]ndfulde?|n[äa]vear?", "handful", "count"],
    ["slices?|tranches?|scheiben?|fette|fetta|rebanadas?|lonchas?|plakjes?|sneetjes?|skiver?|skivor|skiva", "slice", "count"],
    ["sprigs?|brins?|zweige?|rametti|rametto|ramitas?|takjes?|kviste?|kvistar?", "sprig", "count"],
    ["sticks?|b[âa]tons?|stangen?|stange", "stick", "count"],
    ["pieces?|pièces?|pieces|stück|stuck|stk\\.?|pezzi|pezzo|piezas?|stuks?|stykker?|stk|st\\.?", "piece", "count"],
    ["heads?|têtes?|tetes?|köpfe?|kopf|cesp[oi]|cabezas?|kroppen?|krop|hoveder?|huvud(?:en)?", "head", "count"],
    ["leaves|leaf|feuilles?|bl[äa]tter|blatt|foglie|foglia|hojas?|blaadjes?|blade?|blad", "leaf", "count"],
    ["sheets?|rouleaux|rouleau|rollen?|rotol[oi]", "sheet", "count"],
    ["drops?|gouttes?|tropfen|gocce|goccia|gotas?|druppels?|dr[åa]ber?|droppar", "drop", "count"],
    ["knobs?|noix|noisettes?|nocett[oi]|nuez|klontjes?|klump(?:er)?", "knob", "count"],
    ["stalks?|ribs?|branches?|côtes?|cotes?|tiges?|stangen?|gambi|tallos?|stengels?|stilke?|stjälkar?", "stalk", "count"],
  ].map(([re, canon, kind]) => ({ re: new RegExp(`^(?:${re})(?=$|[\\s,.;:()/\\-]|d'|de\\b|of\\b)`, "i"), canon, kind }));
  // Parse "1 1/2 cups (360 ml) whole milk, warmed" into its parts.
  function parseIngredient(line) {
    const raw = String(line || "").trim();
    const out = { raw, qty: null, qty2: null, unit: "", kind: "", item: raw, note: "", start: -1, end: -1 };
    let s = raw.replace(/^[-–—*•·▪▢□☐◦‣]\s*/, "");
    const lead = raw.length - s.length;
    const m = QTY_RE.exec(s);
    if (!m) {
      const a = /^(an?|one)\s+(?!(?:few|little|bit|couple|lot|lots|good|generous|small amount)\b)(?=\S)/i.exec(s);
      if (a) { out.qty = 1; out.start = lead; out.end = lead + a[1].length; out.word = true; s = s.slice(a[0].length); }
      else { splitNote(out, s); return out; }
    } else {
      out.qty = numOf(m[1]); out.qty2 = m[2] ? numOf(m[2]) : null;
      out.start = lead; out.end = lead + m[0].length;
      s = s.slice(m[0].length);
    }
    const sp = /^\s*(?:x\s+|×\s*)?/i.exec(s)[0]; let rest = s.slice(sp.length);
    for (const u of UNITS) {
      const um = u.re.exec(rest);
      if (um && um[0]) {
        // "g" or "l" glued to nothing ("2 large") is not a unit: require the match to end the word.
        out.unit = u.canon; out.kind = u.kind; out.unitText = um[0];
        rest = rest.slice(um[0].length);
        break;
      }
    }
    rest = rest.replace(/^\s*\.?\s*(?:of\s+|de\s+|d'|d’|di\s+|du\s+|des\s+|von\s+)?/i, "");
    splitNote(out, rest);
    return out;
  }
  function splitNote(out, s) {
    s = s.trim();
    let note = "";
    const c = /^(.*?)(?:,\s+|\s+[–—-]\s+|;\s*)(.+)$/.exec(s);
    if (c && c[1].length >= 2) { s = c[1]; note = c[2]; }
    const p = /^(.*?)\s*\(([^)]*)\)\s*(.*)$/.exec(s);
    if (p && (p[1] || p[3])) { s = (p[1] + " " + p[3]).trim(); note = [p[2], note].filter(Boolean).join(", "); }
    out.item = s.replace(/\s+/g, " ").trim(); out.note = note.trim();
  }
  function looksLikeIngredient(l) {
    const s = String(l).trim();
    if (!s || s.length > 120) return false;
    if (QTY_RE.test(s.replace(/^[-–—*•·▪▢□☐◦‣]\s*/, ""))) return !/[.!?]$/.test(s) || words(s) <= 10;
    return /^(?:a |an |one |some |few |pinch |handful |salt|pepper|sel|poivre|salz|pfeffer|sale|pepe|sal |pimienta|zout|peper|olive oil|huile|olivenol|olio)/i.test(fold(s)) && words(s) <= 10 && !/[.!?]$/.test(s);
  }

  // ---------- scaling ----------
  const NICE = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""]];
  function fmtNumber(v, kind, decimalComma) {
    if (v == null || !Number.isFinite(v)) return "";
    if (kind === "metric") {
      let r;
      if (v >= 1000) r = Math.round(v / 10) * 10; else if (v >= 100) r = Math.round(v / 5) * 5; else if (v >= 10) r = Math.round(v); else r = Math.round(v * 10) / 10;
      const t = String(r); return decimalComma ? t.replace(".", ",") : t;
    }
    // Things counted whole (eggs, onions, tins) go to the nearest half: nobody uses a sixth of an egg.
    if (kind === "count") v = v >= 1 ? Math.round(v * 2) / 2 : Math.max(0.25, Math.round(v * 4) / 4);
    if (v >= 10) return String(Math.round(v));
    const whole = Math.floor(v), frac = v - whole;
    let best = NICE[0], d = 9;
    for (const n of NICE) { const dd = Math.abs(frac - n[0]); if (dd < d) { d = dd; best = n; } }
    const w = whole + (best[0] === 1 ? 1 : 0), f = best[0] === 1 ? "" : best[1];
    if (!w && !f) return v > 0 ? "⅛" : "0";
    return `${w || ""}${f}`;
  }
  const CONV_RE = new RegExp(`(${NUM})(\\s*)(g|kg|mg|ml|cl|dl|l|oz|fl\\.? ?oz|lbs?|cups?|tbsps?|tsps?|grams?|grammes?|pounds?|ounces?|litres?|liters?)(?![a-z])`, "gi");
  // The same line with its amounts multiplied by factor; the author's own words are kept.
  function scaleIngredient(line, factor) {
    const raw = String(line || "");
    if (!factor || Math.abs(factor - 1) < 1e-9) return raw;
    const p = parseIngredient(raw);
    if (p.qty == null || p.start < 0) return raw;
    if (p.word && p.unit) return raw; // "a pinch of salt" stays a pinch
    const comma = /\d,\d/.test(raw.slice(p.start, p.end));
    const kind = p.kind === "metric" ? "metric" : p.unit ? "other" : "count";
    const qtext = p.word ? fmtNumber(factor, kind)
      : fmtNumber(p.qty * factor, kind, comma) + (p.qty2 != null ? "–" + fmtNumber(p.qty2 * factor, kind, comma) : "");
    let rest = raw.slice(p.end);
    // A conversion after a measured amount scales too ("1 cup (240 ml)", "200 g/7 oz"); a pack size after a count does not ("1 (400 g) tin").
    if (p.unit) rest = rest.replace(CONV_RE, (m, n, sp, u) => { const v = numOf(n); return v == null ? m : fmtNumber(v * factor, /^(g|kg|mg|ml|cl|dl|l|gram|litre|liter)/i.test(u) ? "metric" : "other", n.includes(",")) + sp + u; });
    if (p.word && factor > 1) rest = pluralGuess(rest);
    return raw.slice(0, p.start) + qtext + rest;
  }
  const pluralGuess = (s) => s.replace(/^(\s*)([a-z]+)(?=$|[\s,;.(])/i, (m, sp, w) => (/s$/i.test(w) || w.length < 3 ? m : sp + w + (/(ch|sh|x|o)$/i.test(w) ? "es" : "s")));
  // The first number in a yield: "4 servings" → 4, "Makes 12 cookies" → 12.
  function servingsOf(y) { const m = /(\d+(?:[.,]\d+)?)/.exec(String(y || "")); return m ? Number(m[1].replace(",", ".")) : null; }

  // ---------- links ----------
  const TRACKING = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|igsh|yclid|_hsenc|_hsmi|mkt_tok|vero_conv|vero_id|oly_anon_id|oly_enc_id|rb_clickid|s_cid|ncid|cmpid|campaign_id|ref_src|ref_url|share_id|sharesource|shared|share|social|smid|smtyp|cid|_ga|_gl|trk|trkCampaign|sc_cid|ICID|icid|tt_medium|tt_content|wt_mc|at_medium|at_campaign|at_custom\d|epik|pp|from|source|src|via|feature|si|triedRedirect|ref|recipe_ref)$/i;
  // A link without tracking bits, so the same recipe shared twice is recognised as the same.
  function cleanUrl(input) {
    let u;
    try { u = new URL(String(input || "").trim()); } catch { return String(input || "").trim(); }
    if (!/^https?:$/.test(u.protocol)) return u.toString();
    u.hash = "";
    const host = u.hostname.toLowerCase();
    const keep = host.endsWith("youtube.com") ? /^(v|list|t)$/ : null;
    for (const k of [...u.searchParams.keys()]) {
      if (keep ? !keep.test(k) : TRACKING.test(k) || (/substack\.com$/.test(host) && /^(r|s|showWelcome|isFreemail|publication_id|post_id|play_audio|comments|token)$/.test(k))) u.searchParams.delete(k);
    }
    if (host === "youtu.be") { const id = u.pathname.slice(1).split("/")[0]; if (id) return `https://www.youtube.com/watch?v=${id}`; }
    let s = u.toString();
    if (!u.search) s = s.replace(/\?$/, "");
    return s;
  }
  // The key two links share when they are the same page: no protocol, no www, no trailing slash.
  function urlKey(input) {
    const c = cleanUrl(input);
    try { const u = new URL(c); return (u.hostname.replace(/^www\.|^m\.|^mobile\./, "") + u.pathname.replace(/\/(amp\/?)?$/, "") + u.search).toLowerCase(); } catch { return c.toLowerCase(); }
  }
  // The first web link in some text ("Look at this! https://...").
  function findUrl(text) {
    const m = /(https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+\.[^\s<>"'`]+)/i.exec(String(text || ""));
    if (!m) return "";
    let u = m[1].replace(/[)\]}>.,;:!?»”’"']+$/, "");
    if (/^www\./i.test(u)) u = "https://" + u;
    return u;
  }

  // ---------- reading text ----------
  const BULLET_RE = /^(?:[-–—*•·▪▫◦‣⁃○●■□▢☐☑✓✔➤➢►▶→⇒+]|[\u{1F300}-\u{1FAFF}☀-➿]️?)\s*(?:\[[ xX]?\]\s*)?(.*)$/u;
  const NUMBERED_RE = /^(?:(?:step|stap|etape|étape|schritt|passo|paso|trin|steg|vaihe)\s*)?(\d{1,2})\s*(?:[.)\]:]|\/|-(?!\d)|\s*[–—])\s*(?=\D)(.*)$/i;
  const STEPWORD_RE = /^(?:step|stap|etape|étape|schritt|passo|paso|trin|steg)\s*(\d{1,2})\s*[:.)–—-]?\s*(.*)$/i;
  const JUNK_RE = /^(?:advertisement|advertisements?|ad|sponsored|publicit[eé]|anzeige|werbung|pubblicit[aà]|publicidad|advertentie|annonce|reklame|annons|jump to (?:recipe|video)|print(?: recipe)?|pin(?: it| recipe)?|save(?: recipe)?|(?:share|partager|teilen|condividi|compartir|compartilhar|delen|del|dela|[eé]pingler|pin|tweet|envoyer)(?: (?:it|this|this recipe|la recette|on|sur|auf|su|en|em|op|på|via|par|by|per) ?(?:facebook|pinterest|twitter|x|whatsapp|instagram|messenger|threads|bluesky|e-?mail|mail|sms)?)?|rate(?: this recipe)?|print this|imprimer(?: la recette)?|ajouter (?:à|a) mes favoris|drucken|rezept drucken|stampa(?: ricetta)?|imprimir(?: receta)?|recept printen|print opskrift|skriv ut|watch(?: the)? video|video|vidéo|click here.*|subscribe.*|sign up.*|abonnez-vous.*|newsletter|read more|lire la suite|weiterlesen|leggi anche.*|related(?: posts| recipes)?|you may also like.*|vous aimerez aussi.*|cook mode|prevent (?:your )?screen from going dark|keep screen on|scale|us customary|metric|1x|2x|3x|servings?|\d+(?:\.\d+)? ?(?:stars?|étoiles?)|\(\d+ (?:reviews?|ratings?|votes?|avis)\)|from \d+ (?:reviews?|votes?)|\d+ (?:reviews?|comments?|avis|commentaires)|pinterest|facebook|twitter|instagram|whatsapp|email|e-mail|copy link|tiktok|yummly|flipboard|follow (?:me|us)\b.*|link in (?:my |the )?bio.*|(?:#[\w\u00c0-\u024f]+\s*)+)$/i;
  function cleanLine(l) {
    return stripMd(decodeEntities(String(l)))
      .replace(/[​-‍﻿­]/g, "").replace(/ /g, " ").replace(/\s+/g, " ")
      .replace(/^\s*(?:▢|□|☐|☑|\[ ?\]|\[x\])\s*/i, "").trim();
  }
  // Split one big paragraph of steps written as "1. Do this. 2. Do that." into separate steps.
  function splitInlineSteps(t) {
    const parts = t.split(/\s+(?=(?:step\s*|étape\s*|etape\s*)?\d{1,2}[.)]\s+[A-ZÀ-Ý])/i);
    if (parts.length >= 3 && parts.every((p, i) => i === 0 || /^(?:step\s*|étape\s*|etape\s*)?\d{1,2}[.)]/i.test(p))) return parts.map((p) => p.replace(/^(?:step\s*|étape\s*|etape\s*)?\d{1,2}[.)]\s*/i, "").trim()).filter(Boolean);
    return [t];
  }

  function emptyRecipe() {
    return { title: "", description: "", yield: "", times: {}, facts: [], ingredients: [], steps: [], notes: [], extras: [] };
  }
  const lastGroup = (arr) => { if (!arr.length) arr.push({ name: "", items: [] }); return arr[arr.length - 1]; };
  const itemCount = (groups) => groups.reduce((n, g) => n + g.items.length, 0);

  // Text in any of the shapes above → { title, description, yield, times, ingredients: [{name, items}],
  // steps: [{name, items}], notes: [], extras: [{name, lines}] }.
  const TIP_LINE = /^(?:tips?|notes?|n\.\s?b\.?|astuces?|conseils?|remarques?|tipps?|hinweise?|notizen|anmerkungen|nota|notas|consejos?|cook'?s note|chef'?s tip)\s*[:：–]\s*(\S.{2,})$/i;
  function parse(text, opts = {}) {
    const r = emptyRecipe();
    const src = String(text || "").replace(/\r\n?/g, "\n").replace(/\u2028|\u2029/g, "\n");
    const rows = src.split("\n");
    let sec = "intro", pendingStep = null, sawHeading = false;
    const intro = [];
    const addFacts = (f) => {
      if (f.yield && !r.yield) r.yield = f.yield;
      for (const k of ["prep", "cook", "rest", "total"]) if (f[k] && !r.times[k]) r.times[k] = f[k];
      for (const x of f.extra || []) if (!r.facts.some((y) => y.k === x.k)) r.facts.push(x);
    };
    const flushStep = () => { if (pendingStep && pendingStep.length) lastGroup(r.steps).items.push(pendingStep.join(" ")); pendingStep = null; };
    for (let i = 0; i < rows.length; i++) {
      const rawLine = rows[i];
      if (!rawLine.trim()) { if (pendingStep && pendingStep.length) flushStep(); continue; }
      const l = cleanLine(rawLine);
      if (!l) continue;
      const lf = fold(l);
      if (JUNK_RE.test(lf.replace(/[.:!]+$/, "")) || /^[-=_*~.·•]{3,}$/.test(l)) continue;
      const bm = BULLET_RE.exec(l), nm = NUMBERED_RE.exec(l);
      // Our own facts line, or any line that is only facts ("Cuisson : 20 min"), but never a step ("Cook 10 min.").
      if (l.length < 200 && !(sec === "method" && (nm || /\.$/.test(l))) && !(/\.$/.test(l) && !/:/.test(l)) && isFactLine(l)) { addFacts(factsOf(l.replace(/\s{2,}/g, " · "))); continue; }
      const h = headingOf(rawLine.replace(/\s+$/, ""), sec);
      if (h) {
        flushStep();
        sawHeading = sawHeading || h.kind !== "group";
        if (h.kind === "ings" || h.kind === "method") {
          if (h.facts?.found) addFacts(h.facts);
          const target = h.kind === "ings" ? r.ingredients : r.steps;
          // "Ingredients for the cake", "Préparation de la pâte": the words after the keyword name a group.
          const sub = /\s((?:for|pour|für|fur|per|para|voor|til|till|de|du|des|of|von|vom|del|della|van)\s+.+)$/i.exec(h.text);
          const named = sub && !/\d/.test(sub[1]) && words(h.text) >= 3 ? (/^(for|pour|für|fur|per|para|voor|til|till)\s/i.test(sub[1]) ? cap(sub[1].trim()) : h.text) : "";
          // A second list after the first one starts a new group rather than running on.
          if (named || (target.length && itemCount(target) && (sec !== h.kind || h.kind === "ings"))) target.push({ name: named, items: [] });
          sec = h.kind;
          continue;
        }
        if (h.kind === "group") {
          const target = sec === "ings" ? r.ingredients : r.steps;
          const g = target.length ? target[target.length - 1] : null;
          if (g && !g.items.length) g.name = h.text; else target.push({ name: h.text, items: [] });
          continue;
        }
        if (h.kind === "notes") { sec = "notes"; continue; }
        sec = "other"; r.extras.push({ name: h.text, lines: [] }); continue;
      }
      // "Step 1" alone on a line: the text follows on the next lines.
      const sw = STEPWORD_RE.exec(l);
      if (sw && !sw[2]) { flushStep(); if (sec !== "method") { sec = "method"; } pendingStep = []; continue; }
      if (pendingStep) {
        const nb = NUMBERED_RE.exec(l);
        if (nb && !looksLikeIngredient(l)) { flushStep(); }
        else { pendingStep.push(l); continue; }
      }
      let item = l, kind = "plain";
      if (bm && bm[1]) { item = bm[1].trim(); kind = "bullet"; }
      else if (nm && nm[2] && nm[2].trim()) { item = nm[2].trim(); kind = "number"; }
      if (!item) continue;
      // "Tip: lovely with custard" among the ingredients or steps is a note, not a step.
      const tip = kind !== "number" && (sec === "ings" || sec === "method") ? TIP_LINE.exec(item) : null;
      if (tip) { r.notes.push(cap(tip[1].trim())); continue; }
      if (sec === "ings") {
        // Ingredients end where long sentences start, when the text has no method heading.
        if (kind !== "bullet" && itemCount(r.ingredients) >= 2 && (words(item) > 14 || (kind === "number" && words(item) > 6 && !looksLikeIngredient(item)))) {
          sec = "method"; lastGroup(r.steps).items.push(...splitInlineSteps(item)); continue;
        }
        lastGroup(r.ingredients).items.push(item); continue;
      }
      if (sec === "method") {
        const g = lastGroup(r.steps);
        if (kind === "plain" && g.items.length && words(item) <= 4 && !/[.!?]$/.test(item) && /[a-z]$/i.test(g.items[g.items.length - 1])) { g.items[g.items.length - 1] += " " + item; continue; }
        g.items.push(...splitInlineSteps(item)); continue;
      }
      if (sec === "notes") { r.notes.push(item); continue; }
      if (sec === "other") { r.extras[r.extras.length - 1].lines.push(item); continue; }
      intro.push({ text: item, kind, raw: l });
    }
    flushStep();
    // Text without headings (a video caption, a short note): find the list of ingredients by its shape.
    if (opts.guess !== false && !itemCount(r.ingredients) && !itemCount(r.steps) && intro.length >= 3) {
      let i0 = -1, run = 0, best = { at: -1, len: 0 };
      intro.forEach((x, i) => { if (looksLikeIngredient(x.text) || (x.kind === "bullet" && words(x.text) <= 8)) { if (run === 0) i0 = i; run++; if (run > best.len) best = { at: i0, len: run }; } else run = 0; });
      if (best.len >= 3) {
        const head = intro.splice(0, best.at), ings = intro.splice(0, best.len), tail = intro.splice(0);
        r.ingredients.push({ name: "", items: ings.map((x) => x.text) });
        const numbered = tail.filter((x) => x.kind === "number");
        const steps = numbered.length >= 2 ? numbered : tail.filter((x) => x.kind === "number" || (words(x.text) >= 6 && /[.!)]$/.test(x.text)));
        r.steps.push({ name: "", items: steps.flatMap((x) => splitInlineSteps(x.text)) });
        intro.push(...head, ...tail.filter((x) => !steps.includes(x) && x.kind !== "bullet"));
      }
    }
    // Title: a first short line on its own, for pasted text.
    if (opts.title && intro.length) {
      const first = intro[0];
      if (first && words(first.text) <= 12 && first.text.length <= 90 && !/[.!?:]$/.test(first.text) && !looksLikeIngredient(first.text) && !isFactLine(first.text)) { r.title = first.text; intro.shift(); }
    }
    if (opts.intro !== false) {
      let d = intro.map((x) => x.text).join(" ").replace(/\s+/g, " ").trim();
      if (d.length > 1200) d = d.slice(0, 1200).replace(/\s+\S*$/, "") + "…";
      r.description = d;
    }
    tidy(r);
    return r;
  }

  // Remove empties, duplicates, numbers people typed themselves, and stray junk.
  function tidy(r) {
    const seen = new Set();
    for (const key of ["ingredients", "steps"]) {
      r[key] = r[key].map((g) => ({ name: g.name || "", items: g.items.map((t) => cleanItem(t, key)).filter(Boolean).filter((t, i, a) => key === "ingredients" || a.indexOf(t) === i) })).filter((g) => g.items.length);
      if (r[key].length === 1 && /^(ingredients?|method|instructions?)$/i.test(r[key][0].name)) r[key][0].name = "";
    }
    r.notes = r.notes.map((t) => cleanItem(t, "notes")).filter((t) => t && !seen.has(t) && seen.add(t));
    r.extras = r.extras.filter((x) => x.lines.length);
    return r;
  }
  function cleanItem(t, key) {
    let s = String(t || "").replace(/\s+/g, " ").trim();
    if (key === "steps") s = s.replace(/^(?:(?:step|stap|etape|étape|schritt|passo|paso|trin|steg)\s*\d{1,2}\s*[:.)–—-]?\s*|\d{1,2}[.)]\s+)/i, "");
    if (key === "ingredients") s = s.replace(/^[-–—*•·▪▢□☐◦‣]\s*/, "");
    if (JUNK_RE.test(fold(s).replace(/[.:!]+$/, ""))) return "";
    return s;
  }

  // ---------- writing the saved copy ----------
  // opts.labels writes the headings and fact names in another language (parse reads them all back):
  // { serves, makes, prep, cook, rest, total, ingredients, method, notes }.
  function format(r, opts = {}) {
    const L = Object.assign({ serves: "Serves", makes: "Makes", prep: "Prep", cook: "Cook", rest: "Rest", total: "Total", ingredients: "INGREDIENTS", method: "METHOD", notes: "NOTES" }, opts.labels || {});
    const out = [];
    const desc = (r.description || "").trim();
    if (desc) out.push(desc);
    const facts = [];
    const yf = yieldFact(r.yield);
    if (yf) facts.push(`${yf.k === "Makes" ? L.makes : L.serves}: ${yf.v}`);
    for (const k of ["prep", "cook", "rest", "total"]) if (r.times?.[k]) facts.push(`${L[k]}: ${r.times[k]}`);
    if (facts.length) for (const x of r.facts || []) facts.push(`${x.k}: ${x.v}`);
    if (facts.length) out.push(facts.join("  ·  "));
    if (itemCount(r.ingredients || [])) {
      out.push(L.ingredients.toUpperCase() + "\n" + r.ingredients.map((g) => (g.name ? `${g.name.replace(/:$/, "")}:\n` : "") + g.items.map((x) => `- ${x}`).join("\n")).join("\n\n"));
    }
    if (itemCount(r.steps || [])) {
      let n = 0;
      out.push(L.method.toUpperCase() + "\n" + r.steps.map((g) => (g.name ? `${g.name.replace(/:$/, "")}:\n` : "") + g.items.map((x) => `${++n}. ${x}`).join("\n")).join("\n\n"));
    }
    if ((r.notes || []).length) out.push(L.notes.toUpperCase() + "\n" + r.notes.map((x) => `- ${x}`).join("\n"));
    for (const x of r.extras || []) if (x.lines.length) out.push(`${x.name.toUpperCase()}\n` + x.lines.map((l) => `- ${l}`).join("\n"));
    return out.join("\n\n").trim();
  }
  // ---------- metric ----------
  // Cups, ounces, pounds, °F and inches shown as grams, ml, °C and cm. Spoons stay spoons: a tablespoon is 15 ml everywhere.
  // A cup of something people weigh (flour, sugar, butter...) becomes grams; anything else becomes ml.
  const CUP_ML = 240;
  const VOL_ML = { cup: CUP_ML, "fl oz": 29.57, pint: 473, quart: 946, gallon: 3785 };
  const WT_G = { oz: 28.35, lb: 453.6 };
  // Grams in one cup. Names in English, French, Swedish, German and Spanish, accents folded away. Order matters.
  const SPOONABLE = /\b(?:greek yogh?urt|yogh?urt|yaourt|joghurt|yogur|sour cream|creme fraiche|graddfil|schmand|nata agria|cream cheese|cottage cheese|fromage frais|farskost|frischkase|queso crema|ricotta|mascarpone)\b/;
  const LIQUID = /\b(?:milk|cream|water|stock|broth|juice|oil|wine|vinegar|buttermilk|beer|lait|creme|eau|bouillon|jus|huile|vin|vinaigre|biere|mjolk|gradde|vatten|buljong|olja|vinager|ol|milch|sahne|wasser|bruhe|saft|wein|essig|bier|leche|nata|agua|caldo|zumo|aceite|vino|vinagre|cerveza)\b/;
  const DENSE = [
    [/\b(?:almond flour|almond meal|ground almonds?|poudre d'amandes?|amandes? en poudre|mandelmjol|gemahlene mandeln|harina de almendras?)\b/, 96],
    [/\b(?:brown sugar|cassonade|sucre (?:roux|brun|complet)|farinsocker|brauner zucker|azucar (?:moreno|morena|rubia))\b/, 220],
    [/\b(?:powdered sugar|icing sugar|confectioners'? sugar|sucre glace|florsocker|puderzucker|azucar glas|azucar impalpable)\b/, 120],
    [/\b(?:sugar|sucre|socker|zucker|azucar)\b/, 200],
    [/\b(?:cornstarch|corn starch|cornflour|maizena|fecule|majsstarkelse|potatismjol|speisestarke|maicena)\b/, 128],
    [/\b(?:cocoa|cacao|kakao)\b/, 85],
    [/\b(?:flour|farine|mjol|vetemjol|mehl|harina)\b/, 125],
    [/\b(?:peanut butter|beurre de cacahuetes?|jordnotssmor|erdnussbutter|mantequilla de (?:cacahuete|mani))\b/, 260],
    [/\b(?:butter|beurre|smor|mantequilla)\b/, 227],
    [/\b(?:rolled oats|oats|oatmeal|flocons d'avoine|havregryn|haferflocken|copos de avena|avena)\b/, 90],
    [/\b(?:rice|riz|ris|reis|arroz)\b/, 185],
    [/\b(?:honey|maple syrup|golden syrup|molasses|miel|sirop d'erable|honung|lonnsirap|sirap|honig|ahornsirup|sirope de arce)\b/, 340],
    [/\b(?:parmesan|parmigiano|pecorino)\b/, 100],
    [/\b(?:cheddar|mozzarella|gruyere|emmental|cheese|fromage|ost|kase|queso)\b/, 113],
    [/\b(?:chocolate chips|pepites de chocolat|chokladknappar|schokotropfen|chispas de chocolate)\b/, 170],
    [/\b(?:raisins|sultanas|dried cranberries|russin|rosinen|pasas)\b/, 150],
    [/\b(?:breadcrumbs|panko|chapelure|strobrod|semmelbrosel|paniermehl|pan rallado)\b/, 100],
    [/\b(?:shredded coconut|desiccated coconut|coconut flakes|noix de coco rapee|kokosflingor|kokosraspel|coco rallado)\b/, 85],
    [/\b(?:walnuts?|pecans?|hazelnuts?|nuts|noix|noisettes|notter|valnotter|nusse|walnusse|nueces|avellanas)\b/, 120],
    [/\b(?:almonds?|amandes?|mandlar|mandeln|almendras?)\b/, 143],
    [/\b(?:chocolate|chocolat|choklad|schokolade)\b/, 170],
  ];
  // Grams per cup for an ingredient name, or 0 when it is measured by volume.
  function gramsPerCup(name) {
    const n = fold(name);
    if (SPOONABLE.test(n)) return 240;
    if (LIQUID.test(n) && !/\b(?:butter|beurre|smor|mantequilla)\b(?!\s*milk)/.test(n.replace(/buttermilk/g, ""))) return 0;
    for (const [re, g] of DENSE) if (re.test(n)) return g;
    return 0;
  }
  // 132.4 g → "130 g", 1180 ml → "1.2 l", with the decimal comma when wanted.
  function metricAmount(v, unit, comma) {
    if (unit === "g" && v >= 1000) { v /= 1000; unit = "kg"; }
    if (unit === "ml" && v >= 1000) { v /= 1000; unit = "l"; }
    let r;
    if (unit === "kg" || unit === "l") r = Math.round(v * 20) / 20;
    else if (unit === "cm") r = v >= 3 ? Math.round(v) : Math.max(0.5, Math.round(v * 2) / 2);
    else if (v >= 100) r = Math.round(v / 5) * 5;
    else if (v >= 3) r = Math.round(v);
    else r = Math.max(0.5, Math.round(v * 2) / 2);
    const t = String(Math.round(r * 100) / 100);
    return (comma ? t.replace(".", ",") : t) + (unit ? " " + unit : "");
  }
  const toC = (f) => { const c = (f - 32) * 5 / 9; return f >= 250 ? Math.round(c / 10) * 10 : Math.round(c); };
  const MNUM = `(?:${NUM})`;
  const IMP_UNIT = "cups?|c\\.|fl\\.? ?oz\\.?|fluid ounces?|ounces?|oz\\.?|pounds?|lbs?\\.?|pints?|quarts?|qt\\.?|gallons?";
  const MET_UNIT = "g|kg|ml|cl|dl|l|grams?|grammes?|kilos?";
  const canonImp = (u) => {
    u = u.toLowerCase().replace(/\.$/, "");
    if (/^(?:cups?|c)$/.test(u)) return "cup";
    if (/^(?:fl ?oz|fluid ounces?)/.test(u.replace(".", ""))) return "fl oz";
    if (/^(?:ounces?|oz)$/.test(u)) return "oz";
    if (/^(?:pounds?|lbs?)$/.test(u)) return "lb";
    if (/^pints?$/.test(u)) return "pint";
    if (/^(?:quarts?|qt)$/.test(u)) return "quart";
    if (/^gallons?$/.test(u)) return "gallon";
    return "";
  };
  // An imperial amount as metric text; name helps a cup become grams.
  function convertAmount(q, q2, unit, name, comma) {
    let per, mu;
    if (unit === "cup") { const g = gramsPerCup(name); per = g || CUP_ML; mu = g ? "g" : "ml"; }
    else if (unit === "oz" && gramsPerCup(name) === 0 && LIQUID.test(fold(name))) { per = VOL_ML["fl oz"]; mu = "ml"; }
    else if (VOL_ML[unit]) { per = VOL_ML[unit]; mu = "ml"; }
    else if (WT_G[unit]) { per = WT_G[unit]; mu = "g"; }
    else if (unit === "stick") { per = 113; mu = "g"; }
    else return null;
    if (q2 != null) {
      const a = metricAmount(q * per, mu, comma), b = metricAmount(q2 * per, mu, comma);
      const ua = a.split(" ")[1], ub = b.split(" ")[1];
      return ua === ub ? `${a.split(" ")[0]}–${b}` : `${a}–${b}`;
    }
    return metricAmount(q * per, mu, comma);
  }
  // Sentences: temperatures, tins, pans and amounts in the middle of a step.
  function metricText(text, opts = {}) {
    const comma = !!opts.comma;
    let s = String(text || "");
    if (!s) return s;
    const F = "(?:\\s?[°º˚]\\s?F\\b|\\s?[Dd]egrees? F(?:ahrenheit)?\\b|\\s?F\\b(?=[\\s,.;:)/]|$))";
    const C = "(?:\\s?[°º˚]\\s?C\\b|\\s?[Dd]egrees? C(?:elsius)?\\b|\\s?C\\b(?=[\\s,.;:)/]|$))";
    // Both given: keep the °C. "350°F (180°C)", "350°F/180°C", "180°C (350°F)", "160C fan/350F"
    s = s.replace(new RegExp(`(\\d{2,3})${F}\\s*(?:\\(\\s*(\\d{2,3}${C}[^)]{0,24}?)\\s*\\)|/\\s*(\\d{2,3}${C}))`, "g"), (m, f, c1, c2) => (c1 || c2).trim());
    s = s.replace(new RegExp(`(\\d{2,3}${C}(?:\\s*fan)?)\\s*(?:\\(\\s*\\d{2,3}${F}\\s*\\)|/\\s*\\d{2,3}${F})`, "g"), (m, c) => c.trim());
    // Only °F left: work it out.
    s = s.replace(new RegExp(`(\\d{2,3})(?:\\s*(?:-|–|to)\\s*(\\d{2,3}))?${F}`, "g"), (m, a, b) => {
      const fa = Number(a); if (fa < 32 || fa > 600) return m;
      return b ? `${toC(fa)}–${toC(Number(b))}°C` : `${toC(fa)}°C`;
    });
    // "1 2-inch piece ginger" → "1 piece ginger (5 cm)"
    s = s.replace(new RegExp(`(^|\\s)(${MNUM})\\s+(${MNUM})(?:\\s*|-)(?:inch(?:es)?|in\\.|″)\\s+((?:piece|pieces|stick|sticks|chunk|chunks|knob|strip|strips)\\s+(?:of\\s+)?[^\\s,.;:()]+)`, "gi"),
      (m, pre, n, len, what) => { const v = numOf(len); return v == null ? m : `${pre}${n} ${what} (${metricAmount(v * 2.54, "cm", comma)})`; });
    // Pans: "9x13-inch", "9 by 13 inch", "8-inch square".
    s = s.replace(/(\d+(?:\.\d+)?)\s*(?:x|×|by|-by-)\s*(\d+(?:\.\d+)?)(?:\s*|-)(?:inch(?:es)?|in\.|″|”)(?![a-z])/gi,
      (m, a, b) => `${metricAmount(a * 2.54, "", comma)}x${metricAmount(b * 2.54, "cm", comma)}`);
    s = s.replace(new RegExp(`(${MNUM})(\\s*|-)(?:inch(?:es)?|in\\.|″)(?![a-z])`, "gi"), (m, n, sep) => {
      const v = numOf(n); if (v == null) return m;
      return metricAmount(v * 2.54, "cm", comma);
    });
    // Both given: keep the metric. "8 oz (225 g)", "1 cup/240 ml".
    s = s.replace(new RegExp(`(${MNUM})(?:\\s*(?:-|–|to)\\s*(${MNUM}))?(?:\\s*|-)(?:${IMP_UNIT})(?![a-z])\\s*(?:\\(\\s*|/\\s*)(${MNUM}\\s*(?:${MET_UNIT}))\\b\\s*\\)?`, "gi"), (m, a, b, met) => met);
    // "14-ounce can", "1 lb beef", "½ cup of the pasta water"
    s = s.replace(new RegExp(`(${MNUM})(?:\\s*(?:-|–|to)\\s*(${MNUM}))?(\\s*|-)(${IMP_UNIT})(?![a-z])(\\s+(?:of\\s+)?(?:the\\s+)?([^\\s,.;:()]+(?:\\s+[^\\s,.;:()]+)?))?`, "gi"),
      (m, a, b, sep, u, tail, name) => {
        const unit = canonImp(u), q = numOf(a), q2 = b ? numOf(b) : null;
        if (!unit || q == null) return m;
        const out = convertAmount(q, q2, unit, name || "", comma);
        if (!out) return m;
        return out + (tail || "");
      });
    return s;
  }
  // One ingredient line in metric: "1 ½ cups flour, sifted" → "190 g flour, sifted".
  function toMetric(line, opts = {}) {
    const raw = String(line || "");
    const comma = !!opts.comma;
    const p = parseIngredient(raw);
    let unit = p.unit;
    if (unit === "stick" && !/\b(?:butter|beurre|smor|mantequilla)\b/.test(fold(p.item))) unit = "";
    const imp = unit && (VOL_ML[unit] || WT_G[unit] || unit === "stick");
    if (p.qty == null || p.start < 0 || !imp) return metricText(raw, opts);
    const at = raw.indexOf(p.unitText, p.end);
    if (at < 0) return metricText(raw, opts);
    let rest = raw.slice(at + p.unitText.length);
    // The author already gave the metric amount: use theirs. "1 cup (240 ml) milk", "8 oz/225 g pasta"
    const given = new RegExp(`^\\s*(?:\\(\\s*|/\\s*)(${MNUM}(?:\\s*(?:-|–)\\s*${MNUM})?\\s*(?:${MET_UNIT}))\\b\\s*\\)?`, "i").exec(rest);
    let amount;
    if (given) { amount = given[1].replace(/\s*(g|kg|ml|cl|dl|l)$/i, " $1"); rest = rest.slice(given[0].length); }
    else amount = convertAmount(p.qty, p.qty2, unit, p.item, comma);
    if (!amount) return metricText(raw, opts);
    rest = rest.replace(/^\s*\.?\s*(?:of\s+)?/i, " ");
    return (raw.slice(0, p.start) + amount + metricText(rest, opts)).replace(/\s{2,}/g, " ");
  }
  // Is there anything to convert? Cups, ounces, pounds, sticks of butter, °F or inches.
  function hasImperial(r) {
    if (!r) return false;
    const ings = (r.ingredients || []).flatMap((g) => g.items || []);
    for (const l of ings) { const u = parseIngredient(l).unit; if (VOL_ML[u] || WT_G[u] || u === "stick") return true; }
    const text = [r.description || "", ...ings, ...(r.steps || []).flatMap((g) => g.items || []), ...(r.notes || [])].join("\n");
    return metricText(text) !== text;
  }

  // ---------- language ----------
  // A best guess at the language a recipe is written in, from its little everyday words. "" when unsure.
  const LANG_WORDS = {
    en: "the and with until into add then of for cup cups tablespoon tablespoons teaspoon teaspoons oven heat stir large chopped or in to is it a over about minutes each",
    fr: "et avec les des du dans jusqu ajouter ajoutez puis cuillere cuilleres four feu faire une pour sur au aux le la un est bien pendant minutes melanger",
    sv: "och med till att pa av minuter tills tillsatt ugnen eller ett som det msk tsk dl hackad stek koka en i blanda lagg ca",
    de: "und mit die der das den dem bis minuten hinzufugen zugeben ofen eine einen auf von fur nicht etwas el tl im ca zum zur geben",
    es: "y con los las del para hasta minutos anadir agregar horno una cucharada cucharadas por al el la en se un que",
    it: "e con il gli le del della per fino minuti aggiungere forno un una cucchiaio cucchiai di in al alla che",
    nl: "en met de het een tot minuten toevoegen oven voor van op eetlepel theelepel in je zo",
    da: "og med til en et af av minutter tilsaet tilsett ovnen i pa spsk ss dl hakket som det eller",
  };
  const LANG_SETS = Object.fromEntries(Object.entries(LANG_WORDS).map(([k, v]) => [k, new Set(v.split(" "))]));
  function detectLang(text) {
    const toks = fold(text).replace(/[^a-z' ]+/g, " ").split(/\s+|'/).filter(Boolean).slice(0, 1500);
    if (toks.length < 6) return "";
    const score = {};
    for (const [k, set] of Object.entries(LANG_SETS)) { let n = 0; for (const t of toks) if (set.has(t)) n++; score[k] = n; }
    const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
    const [best, n1] = ranked[0], n2 = ranked[1][1];
    if (n1 < 4 || n1 < n2 * 1.3) return "";
    return best;
  }

  // Pasted text, tidied into the saved shape. Returns { title, text, recipe }.
  function tidyText(text) {
    const r = parse(text, { title: true });
    return { title: r.title, text: format(r), recipe: r, ingredients: itemCount(r.ingredients), steps: itemCount(r.steps) };
  }
  const summary = (r) => ({ ingredients: itemCount(r.ingredients || []), steps: itemCount(r.steps || []), groups: (r.ingredients || []).filter((g) => g.name).length });

  return {
    toMetric, metricText, hasImperial, detectLang,
    parse, format, tidyText, summary, itemCount, emptyRecipe, tidy,
    parseIngredient, scaleIngredient, servingsOf, looksLikeIngredient, fmtNumber,
    factsOf, isFactLine, niceDuration, niceYield, yieldFact,
    cleanUrl, urlKey, findUrl,
    decodeEntities, plain, lines, fold, splitInlineSteps,
  };
});
