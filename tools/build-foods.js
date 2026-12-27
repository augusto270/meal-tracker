/*
 * Builds data/foods.json from USDA FoodData Central (public domain).
 * Usage: node tools/build-foods.js <surveyDownload.json> <sr_legacy.json> data/foods.json
 * Downloads: https://fdc.nal.usda.gov/download-datasets  (Survey FNDDS 2021-2023, SR Legacy 2018)
 *
 * Output: { cats: [...], foods: [[name, catIndex, kcal, protein, carbs, fat (all per 100 g), [label, grams, label, grams, ...]], ...] }
 * The first portion of each food is its default.
 */
const fs = require('fs');
const [, , surveyFile, srFile, outFile] = process.argv;
const CATS = ['Protein', 'Dairy', 'Grains & Starches', 'Fruits', 'Vegetables', 'Beans & Nuts',
  'Fats & Sauces', 'Drinks', 'Meals & Fast Food', 'Snacks & Sweets'];
const [PRO, DAI, GRA, FRU, VEG, BEA, FAT, DRI, MEA, SNA] = CATS.map((_, i) => i);

// First match wins
const SURVEY_MAP = [
  [/^baby|^human milk|^formula|^vegetables on a sandwich/i, -1],
  [/sandwich|burger|burrito|pizza|mixed dish|^soups|ramen|stir-fry|fried rice|nachos|egg rolls|macaroni and cheese|bean, pea, legume dishes|vegetable dishes|coleslaw/i, MEA],
  [/plant-based milk|milk shakes|smoothies|juice|fruit drinks|coffee|^tea|drinks|water|beer|wine|liquor|nutritional beverages/i, DRI],
  [/protein and nutritional powders/i, PRO],
  [/ice cream|pudding|cakes|cookies|doughnuts|candy|gelatins|cereal bars|nutrition bars|chips|popcorn|pretzels|crackers/i, SNA],
  [/^butter|margarine|mayonnaise|dressings|sauces|dips|condiments|jams|sugar|honey/i, FAT],
  [/milk|yogurt|cheese|cream/i, DAI],
  [/beans, peas|nuts and seeds/i, BEA],
  [/beef|pork|lamb|turkey|chicken|liver|frankfurters|sausages|fish|bacon|cold cuts|eggs|soy and meat/i, PRO],
  [/bread|rolls|bagels|tortillas|pancakes|biscuits|turnovers|pasta|grits|oatmeal|^rice|cereal/i, GRA],
  [/potato/i, GRA],
  [/fruit|apples|bananas|melons|grapes|mango|peaches|pears|pineapple|berries|strawberries/i, FRU],
  [/vegetable|broccoli|lettuce|spinach|carrots|tomatoes|olives|string beans|cabbage|corn|onions/i, VEG]
];
const SR_MAP = {
  'Baked Products': GRA, Snacks: SNA, Sweets: SNA, 'Vegetables and Vegetable Products': VEG, 'Restaurant Foods': MEA,
  Beverages: DRI, 'Fats and Oils': FAT, 'Sausages and Luncheon Meats': PRO, 'Dairy and Egg Products': DAI,
  'Poultry Products': PRO, 'Pork Products': PRO, 'Breakfast Cereals': GRA, 'Legumes and Legume Products': BEA,
  'Finfish and Shellfish Products': PRO, 'Fruits and Fruit Juices': FRU, 'Cereal Grains and Pasta': GRA,
  'Nut and Seed Products': BEA, 'Beef Products': PRO, 'Meals, Entrees, and Side Dishes': MEA, 'Fast Foods': MEA,
  'Spices and Herbs': FAT, 'Soups, Sauces, and Gravies': MEA, 'Lamb, Veal, and Game Products': PRO
};
const MEAT = new Set(['Poultry Products', 'Pork Products', 'Beef Products', 'Lamb, Veal, and Game Products']);

const r1 = (n) => Math.round(n * 10) / 10;
function nutrients(x) {
  const g = {};
  for (const n of x.foodNutrients) if (n.nutrient && n.amount != null) g[n.nutrient.number] = n.amount;
  if (g['208'] == null) return null;
  return [Math.round(g['208']), r1(g['203'] || 0), r1(Math.max(0, g['205'] || 0)), r1(g['204'] || 0)];
}

function cleanName(s) {
  s = s.replace(/\s+/g, ' ').trim()
    .replace(/^(Snacks|Beverages|Cereals ready-to-eat|Cereals|Candies|Formulated bar|Alcoholic beverage|Spices), (?=\S)/i, '')
    .replace(/,? drained,? without salt/gi, '')
    .replace(/, NS as to (skin|fat) eaten/gi, '')
    .replace(/,? ?\(?(includes|include) foods for USDA'?s? food distribution program\)?/gi, '')
    .replace(/, (NS|not specified) as to [^,]*(, (?=[a-z]))?/gi, (m, _a, tail) => (tail ? ', ' : ''))
    .replace(/, NFS\b/g, '').replace(/\bNFS\b/g, '')
    .replace(/, without (added )?salt( added)?/gi, '')
    .replace(/, unsalted$/i, ', unsalted')
    .replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/[, ]+$/, '').trim();
  // "MCDONALD'S, Big Mac" -> "McDonald's, Big Mac"
  s = s.replace(/\b[A-Z][A-Z'&.]{2,}\b/g, (w) => (/^(BBQ|USDA|PLUS|RTE|UHT|DHA|XL)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase()))
    .replace(/\bMcDONALD/g, 'McDonald').replace(/McDonald'S/g, "McDonald's").replace(/McFLURRY/g, 'McFlurry').replace(/\bMcdonald/g, 'McDonald').replace(/\bKfc\b/g, 'KFC').replace(/\bM&m/g, 'M&M').replace(/\bT\.g\.i\./gi, 'T.G.I.');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

function cleanLabel(s) {
  s = s.replace(/\s+/g, ' ').trim().replace(/, NFS\b|\bNFS\b/g, '').replace(/, ?NS as to [^,)]*/gi, '')
    .replace(/^1 (?=\S)/, '').replace(/^\(|\)$/g, (m, i, all) => (all.includes('(') && all.includes(')') && m === ')' ? m : ''))
    .replace(/tablespoon/gi, 'tbsp').replace(/teaspoon/gi, 'tsp').replace(/[, ]+$/, '').trim();
  return s.replace(/ ?\(\s*\)/g, '').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
}
const gtxt = (g) => (g >= 10 ? Math.round(g) : r1(g));

function buildPortions(list, typical) {
  const seen = new Set(), out = [];
  for (const { label, g } of list) {
    if (!label || !(g > 0) || label.length > 60) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, g: r1(g) });
  }
  if (!out.length) return null;
  // default portion = the one closest to the amount people typically eat
  if (typical) {
    let best = 0;
    out.forEach((p, i) => { if (Math.abs(p.g - typical) < Math.abs(out[best].g - typical)) best = i; });
    out.unshift(out.splice(best, 1)[0]);
  }
  return out.slice(0, 6).flatMap((p) => [/\d\s?g\b/.test(p.label) ? p.label : `${p.label} (${gtxt(p.g)} g)`, p.g]);
}

const foods = [], names = new Map();
let skipped = 0;
function add(name, cat, nut, portions) {
  if (!name || !nut || !portions || name.length > 90) { skipped++; return; }
  const key = name.toLowerCase();
  if (names.has(key)) { skipped++; return; }
  names.set(key, true);
  foods.push([name, cat, ...nut, portions]);
}

// ---------- FNDDS: foods as eaten ----------
for (const x of JSON.parse(fs.readFileSync(surveyFile)).SurveyFoods) {
  const wc = (x.wweiaFoodCategory && x.wweiaFoodCategory.wweiaFoodCategoryDescription) || '';
  const hit = SURVEY_MAP.find(([re]) => re.test(wc));
  if (!hit || hit[1] < 0 || /infant|baby food|toddler/i.test(x.description)) { skipped++; continue; }
  const ps = x.foodPortions.slice().sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const typical = ps.find((p) => /quantity not specified/i.test(p.portionDescription));
  const usable = ps.filter((p) => p.portionDescription && !/quantity not specified|guideline amount/i.test(p.portionDescription))
    .map((p) => ({ label: cleanLabel(p.portionDescription), g: p.gramWeight }));
  add(cleanName(x.description), hit[1], nutrients(x), buildPortions(usable, typical && typical.gramWeight));
}
const nSurvey = foods.length;

// ---------- SR Legacy: ingredients, brands, restaurants ----------
for (const x of JSON.parse(fs.readFileSync(srFile)).SRLegacyFoods) {
  const c = x.foodCategory && x.foodCategory.description, d = x.description;
  if (!(c in SR_MAP)) { skipped++; continue; }
  if (/with salt|industrial|commodity|infant|baby|unprepared|for institutional|foodservice|low sodium|dehydrated|not fortified|without added vitamin|mechanically|added solution|enhanced/i.test(d)) { skipped++; continue; }
  // meats: hundreds of near-identical trim/grade variants; keep simple cooked ones
  if (MEAT.has(c) && (/\braw\b|trimmed to|select|choice|prime|imported|new zealand|australian|separable fat|skin only|giblets|bone and connective/i.test(d) || d.length > 75)) { skipped++; continue; }
  const list = (x.foodPortions || []).slice().sort((a, b) => a.sequenceNumber - b.sequenceNumber).map((p) => {
    const mod = (p.modifier || '').trim(), amt = p.amount || 1;
    return { label: cleanLabel(amt === 1 ? mod : `${+amt.toFixed(2)} ${mod}`), g: p.gramWeight };
  });
  add(cleanName(d), SR_MAP[c], nutrients(x), buildPortions(list, null));
}

fs.writeFileSync(outFile, JSON.stringify({ source: 'USDA FoodData Central: FNDDS 2021-2023 and SR Legacy (public domain)', cats: CATS, foods }));
console.log({ total: foods.length, survey: nSurvey, sr: foods.length - nSurvey, skipped, bytes: fs.statSync(outFile).size });
