// Что изменилось между двумя версиями модели: итоги проверки, кабели, нарисованные линии и стопки.
//   node tools/compare.mjs                    — последний коммит против рабочего файла
//   node tools/compare.mjs git:HEAD~3         — указанная версия против рабочего файла
//   node tools/compare.mjs старый.html новый.html   (любой из двух может быть git:<ревизия>)
// Разнос пучка для проверки — переменная SP (по умолчанию 20): SP=40 node tools/compare.mjs
import { MODEL, loadModel, cabKey, m } from './model.mjs';
import { checkRoutes } from './check-routes.mjs';
import { parseSpacing } from './check-cli.mjs';

const args = process.argv.slice(2);
const A = args[0] || 'git:HEAD', B = args[1] || MODEL;
const sp = parseSpacing(process.env.SP || '20');
const modelA = loadModel(A), modelB = loadModel(B);

const check = model => {
  return new Map(checkRoutes(model, sp).lines.filter(l => /^[·✗] /.test(l)).map(l => { const i = l.indexOf(': '); return [l.slice(2, i), l]; }));
};

console.log(`Было: ${A}\nСтало: ${B === MODEL ? 'рабочий файл' : B}\n\nИтоги проверки (разнос ${sp} мм), только изменившиеся строки:`);
const ca = check(modelA), cb = check(modelB);
let same = true;
for (const k of new Set([...ca.keys(), ...cb.keys()])) {
  if (ca.get(k) === cb.get(k)) continue;
  same = false;
  console.log(`- ${ca.get(k) || k + ': —'}\n+ ${cb.get(k) || k + ': —'}`);
}
if (same) console.log('  без изменений');

const ma = new Map(modelA.CAB.map(c => [cabKey(c), c]));
const mb = new Map(modelB.CAB.map(c => [cabKey(c), c]));
const rows = [];
for (const [k, a] of ma) {
  const b = mb.get(k);
  if (!b) rows.push(`убран   ${k}  ${m(a.len)} м`);
  else if (Math.abs(a.len - b.len) > 0.5 || a.walls.join() !== b.walls.join())
    rows.push(`изменён ${k}  ${m(a.len)} → ${m(b.len)} м${a.walls.join() !== b.walls.join() ? `, стены: ${a.walls.join('; ') || '—'} → ${b.walls.join('; ') || '—'}` : ''}`);
}
for (const [k, b] of mb) if (!ma.has(k)) rows.push(`новый   ${k}  ${m(b.len)} м`);
console.log(`\nКабели (длина по трассе и проходы через стены): ${rows.length ? '' : 'без изменений'}`);
for (const r of rows) console.log('  ' + r);

// Рисунок: нарисованные линии при всех положениях ползунка разноса. Длины и проходы совпадения рисунка не доказывают:
// кабель может сменить полосу или высоту при той же трассе.
const common = [...mb.keys()].filter(k => ma.has(k));
const redrawn = common.filter(k => {
  for (let s = 0; s <= 40; s += 2) if (JSON.stringify(modelA.offsetPts(ma.get(k), s)) !== JSON.stringify(modelB.offsetPts(mb.get(k), s))) return true;
  return false;
});
const sameLength = redrawn.filter(k => Math.abs(ma.get(k).len - mb.get(k).len) <= 0.5);
console.log(`\nРисунок при разносах 0–40 мм: совпадает у ${common.length - redrawn.length} кабелей из ${common.length}, изменён у ${redrawn.length}`);
if (sameLength.length) console.log(`  при прежней длине (${sameLength.length}): ${sameLength.join('; ')}`);

const stacks = model => `${model.STACKS.length} стопок, ${model.STK.size} кабелей в стопках`;
console.log(`\nСтопки: ${stacks(modelA)}${stacks(modelA) === stacks(modelB) ? ', без изменений' : ' → ' + stacks(modelB)}`);
