// Маршруты кабелей: длина, закупка, проходы через стены, точки трассы.
//   node tools/routes.mjs                 — все кабели
//   node tools/routes.mjs QF10            — кабели, где в «id группа откуда→куда» есть совпадение с регулярным выражением
//   node tools/routes.mjs 'QF4|K_H' git:HEAD~1   — то же для версии из git
import { loadModel, m } from './model.mjs';

const [re, src] = process.argv.slice(2);
const M = loadModel(src);
const filt = re ? new RegExp(re) : null;
let n = 0;
for (const c of M.CAB) {
  const s = `${c.id} ${c.g} ${c.from}→${c.to}${c.o && c.o.lbl ? ' «' + c.o.lbl + '»' : ''}`;
  if (filt && !filt.test(s)) continue;
  n++;
  if (!c.segs.length) { console.log(`${s}  НЕТ МАРШРУТА`); continue; }
  const pts = [c.segs[0].a, ...c.segs.map(q => q.b)].map(p => p.map(Math.round).join(','));
  console.log(`${s}  ${m(c.len)} м, к закупке ${c.buy} м, ${c.type}${c.walls.length ? ', стены: ' + c.walls.join('; ') : ''}`);
  console.log(`   ${pts.join(' → ')}`);
}
console.log(`кабелей: ${n}${M.warns.length ? `, предупреждения расчёта: ${M.warns.join(' | ')}` : ''}`);
