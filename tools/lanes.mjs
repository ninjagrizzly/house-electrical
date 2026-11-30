// Полосы горизонтальной трассы: какой кабель в какой полосе, на каком участке и из какой стопки.
// Первое, что смотреть, когда кабель лёг не туда или пучок стал шире: порядок полос задаёт всю раскладку.
//   node tools/lanes.mjs H2 H3              — трасса по двум узлам магистрали из NODES
//   node tools/lanes.mjs 0 6420 [3260]      — ось (0 — вдоль x, 1 — вдоль y), поперечная координата, отметка
//   последним аргументом можно дать html или git:<ревизия>
// Полоса 0 лежит на оси трассы, следующие — в сторону «сторона» с шагом разноса. Стопка занимает одну полосу.
import { loadModel, cabKey } from './model.mjs';

const args = process.argv.slice(2);
const source = /^git:|\.html$/i.test(args.at(-1) ?? '') ? args.pop() : undefined;
const M = loadModel(source);
let ax, lat, z;
if (M.NODES[args[0]] && M.NODES[args[1]]) {
  const a = M.NODES[args[0]], b = M.NODES[args[1]];
  ax = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1; lat = a[1 - ax]; z = a[2];
} else [ax, lat, z] = [Number(args[0]), Number(args[1]), Number(args[2] ?? 3260)];
if (![0, 1].includes(ax) || !Number.isFinite(lat) || !Number.isFinite(z)) {
  console.error('Нужны два узла из NODES или «ось поперечная_координата [отметка]»: node tools/lanes.mjs H2 H3 | node tools/lanes.mjs 0 6420 3260');
  process.exit(2);
}

const runs = M.RUNS.filter(R => R.ax === ax && Math.abs(R.segs[0].q.a[1 - ax] - lat) < 0.5 && Math.abs(R.segs[0].q.a[2] - z) < 0.5 && R.lane);
if (!runs.length) console.log(`Трасса не найдена: ось ${ax}, ${ax ? 'x' : 'y'}${lat}, отметка ${z}`);
for (const R of runs) {
  const rows = [...R.iv].map(([id, iv]) => ({ c: M.CAB.find(c => c.id === id), iv, lane: R.lane.get(id), st: M.STK.get(id) }))
    .sort((a, b) => a.lane - b.lane || a.iv[0] - b.iv[0]);
  const from = Math.min(...rows.map(r => r.iv[0])), to = Math.max(...rows.map(r => r.iv[1]));
  console.log(`Трасса вдоль ${ax ? 'y' : 'x'} по ${ax ? 'x' : 'y'}${lat}, отметка ${z}, участок ${Math.round(from)}…${Math.round(to)}: кабелей ${rows.length}, полос ${new Set(rows.map(r => r.lane)).size}, сторона [${R.side}]`);
  for (const r of rows) {
    const stack = r.st ? `  · «${M.STACKS[r.st.s].n}», ярус ${r.st.lvl}${R.stk?.has(r.c.id) ? '' : ' (здесь не в стопке)'}` : '';
    console.log(`  полоса ${String(r.lane).padStart(2)}  ${`${Math.round(r.iv[0])}…${Math.round(r.iv[1])}`.padEnd(11)}  ${r.c.id} ${cabKey(r.c)}${stack}`);
  }
}
