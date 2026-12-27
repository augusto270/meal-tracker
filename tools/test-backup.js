/*
 * Guards the backup format: node tools/test-backup.js
 * Loads a backup written by the first published version into the current app,
 * then checks that what the app saves back is identical, and that newly logged
 * food uses exactly the same fields.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');

const OLD_BACKUP = {
  profile: { units: 'kg', sex: 'male', age: 30, heightCm: 178, activity: 1.375, goalRate: -0.5, goalWeightKg: 80, manualTarget: null },
  weights: { '2026-11-13': 88, '2026-11-14': 87.6 },
  days: { '2026-11-13': [
    { id: 'a1', meal: 'breakfast', n: 'Banana', u: 'medium', q: 1, k: 105, p: 1.3, c: 27, f: 0.4 },
    { id: 'a2', meal: 'lunch', n: "Mom's lasagna", u: '1 square', q: 1.5, k: 400, p: 20, c: 35, f: 18 }] },
  customFoods: [{ n: "Mom's lasagna", u: '1 square', k: 400, p: 20, c: 35, f: 18 }],
  recent: ["Mom's lasagna|1 square", 'Banana|medium']
};

const store = {};
const el = () => new Proxy(function () {}, {
  get: (t, k) => (k in t ? t[k] : k === 'classList' ? { toggle() {}, add() {}, remove() {}, contains: () => true } : k === 'style' ? {} : k === Symbol.toPrimitive ? () => '' : el()),
  set: (t, k, v) => { t[k] = v; return true; }, apply: () => el()
});
const els = {};
const ctx = {
  document: { querySelector: (s) => els[s] || (els[s] = el()), querySelectorAll: () => [], addEventListener() {}, createElement: el, body: el(), documentElement: el() },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
  navigator: {}, location: { protocol: 'http:', hostname: 'x' }, confirm: () => true, fetch: () => Promise.reject(new Error('offline')),
  setTimeout: () => 0, clearTimeout() {}, setInterval() {}, getComputedStyle: () => ({ getPropertyValue: () => '' }), console
};
ctx.window = ctx; ctx.scrollTo = () => {}; ctx.addEventListener = () => {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'js/foods.js'), 'utf8'), ctx);
const src = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8').replace(/\}\)\(\);\s*$/, 'window.__t = { applyBackupText, addEntry, unitsFor, saveWeight };\n})();');
vm.runInContext(src, ctx);

const KEY = 'mealtracker.v1';
assert.strictEqual(ctx.__t.applyBackupText(JSON.stringify(OLD_BACKUP)), true, 'old backup is accepted');
assert.deepStrictEqual(JSON.parse(store[KEY]), OLD_BACKUP, 'old backup is stored unchanged');

ctx.__t.addEntry({ n: 'Sushi', u: 'cup (150 g)', k: 200, p: 5, c: 30, f: 4, src: 'usda', per: [1], ports: [] }, 1, 'dinner');
const now = JSON.parse(store[KEY]);
assert.deepStrictEqual(Object.keys(now), Object.keys(OLD_BACKUP), 'same top-level fields');
const added = Object.entries(now.days).find(([d]) => !(d in OLD_BACKUP.days))[1][0];
assert.deepStrictEqual(Object.keys(added), Object.keys(OLD_BACKUP.days['2026-11-13'][0]), 'same food entry fields');
console.log('Backup format OK: old backups restore unchanged, new entries use the same fields.');
