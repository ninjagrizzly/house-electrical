// Кабели, проходящие через область: фактические нарисованные линии offsetPts со смещениями полос и ярусами стопок.
// tools/routes.mjs показывает ось маршрута; здесь видно, где кабель лежит на самом деле и что рядом с ним.
//   node tools/region.mjs x0 y0 x1 y1 [z0 z1]     — прямоугольник плана в мм, по высоте по умолчанию 2600…3400
//   последним аргументом можно дать html или git:<ревизия>; разнос — переменная SP (по умолчанию 20)
import { loadModel, cabKey } from './model.mjs';
import { parseSpacing } from './check-cli.mjs';

const args = process.argv.slice(2);
const source = /^git:|\.html$/i.test(args.at(-1) ?? '') ? args.pop() : undefined;
const [x0, y0, x1, y1, z0 = 2600, z1 = 3400] = args.map(Number);
if ([x0, y0, x1, y1, z0, z1].some(v => !Number.isFinite(v))) {
  console.error('Нужны границы области: node tools/region.mjs x0 y0 x1 y1 [z0 z1] [html | git:<ревизия>]');
  process.exit(2);
}
const spacing = parseSpacing(process.env.SP || '20');
const M = loadModel(source);
const box = [[Math.min(x0, x1), Math.max(x0, x1)], [Math.min(y0, y1), Math.max(y0, y1)], [Math.min(z0, z1), Math.max(z0, z1)]];
const inside = (a, b) => box.every(([lo, hi], k) => Math.max(a[k], b[k]) >= lo - 0.5 && Math.min(a[k], b[k]) <= hi + 0.5);
const point = p => p.map(Math.round).join(',');

let count = 0;
for (const c of M.CAB) {
  const P = M.offsetPts(c, spacing), hit = [];
  for (let i = 0; i + 1 < P.length; i++) if (inside(P[i], P[i + 1])) hit.push(i);
  if (!hit.length) continue;
  count++;
  // Показываем участок в области и по одной точке до и после него: откуда кабель пришёл и куда уходит.
  const from = Math.max(0, hit[0] - 1), to = Math.min(P.length - 1, hit.at(-1) + 2), st = M.STK.get(c.id);
  console.log(`${c.id} ${cabKey(c)} [${c.type}]${st ? `  · «${M.STACKS[st.s].n}», ярус ${st.lvl}` : ''}`);
  console.log(`   ${from > 0 ? '… ' : ''}${P.slice(from, to + 1).map(point).join(' → ')}${to < P.length - 1 ? ' …' : ''}`);
}
console.log(`Кабелей в области: ${count}, разнос ${spacing} мм`);
