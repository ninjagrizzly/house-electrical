// Что изменилось между двумя версиями модели: итоги проверки и кабели.
//   node tools/compare.mjs                    — последний коммит против рабочего файла
//   node tools/compare.mjs git:HEAD~3         — указанная версия против рабочего файла
//   node tools/compare.mjs старый.html новый.html   (любой из двух может быть git:<ревизия>)
// Разнос пучка для проверки — переменная SP (по умолчанию 20): SP=40 node tools/compare.mjs
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, MODEL, loadModel, modelFile, cabKey, m } from './model.mjs';

const args = process.argv.slice(2);
const A = args[0] || 'git:HEAD', B = args[1] || MODEL;
const sp = process.env.SP || '20';

const check = src => {
  let out;
  try { out = execFileSync('node', [path.join(ROOT, 'проверка-трасс.mjs'), modelFile(src), sp], { encoding: 'utf8' }); }
  catch (e) { out = e.stdout; }
  return new Map(out.split('\n').filter(l => /^[·✗] /.test(l)).map(l => { const i = l.indexOf(': '); return [l.slice(2, i), l]; }));
};

console.log(`Было: ${A}\nСтало: ${B === MODEL ? 'рабочий файл' : B}\n\nИтоги проверки (разнос ${sp} мм), только изменившиеся строки:`);
const ca = check(A), cb = check(B);
let same = true;
for (const k of new Set([...ca.keys(), ...cb.keys()])) {
  if (ca.get(k) === cb.get(k)) continue;
  same = false;
  console.log(`- ${ca.get(k) || k + ': —'}\n+ ${cb.get(k) || k + ': —'}`);
}
if (same) console.log('  без изменений');

const ma = new Map(loadModel(A).CAB.map(c => [cabKey(c), c]));
const mb = new Map(loadModel(B).CAB.map(c => [cabKey(c), c]));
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
