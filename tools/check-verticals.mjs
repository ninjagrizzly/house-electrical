// Подъёмы и спуски идут вдоль стен: в помещении нет вертикалей, висящих в воздухе.
// node tools/check-verticals.mjs [html | git:<ревизия>]
//
// Проверяются исходные оси трасс (без разноса полос): от оси у стены пучок раскладывается в сторону комнаты.
// Видимая часть вертикали — между полом этажа и потолком; над потолком и в полу кабель скрыт.
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';

const NEAR = 60;          // ось не дальше 60 мм от грани стены: подрозетник, накладной канал, отступ от балки
const PANEL_DEPTH = 150;  // вводы щита выходят сверху из его корпуса глубиной 150 мм
const OPEN_SLAB = 200;    // без чистового потолка последние 200 мм под плитой — кабельный слой, а не комната

import { KNOWN_VERTICALS as KNOWN, verticalException } from './exceptions.mjs';
export { KNOWN };
export const knownVertical = (M, c) => KNOWN.get(verticalException(M, c));

export function verticalsOffWalls(M, { ids = false } = {}) {
  const F2 = M.F2;
  // Стеклянные перила и перегородки кабель не несут.
  const walls = [...M.WALLS, ...M.U_WALLS].filter(w => w[0] !== 'glass').map(w => ({ lo: [w[1], w[2], w[5]], hi: [w[3], w[4], w[6]] }));
  const furniture = M.FURN.map(f => ({ lo: [f[0], f[1], f[4]], hi: [f[2], f[3], f[5]] }));
  // Выводы из пола (f:'U'): только они вправе подниматься внутри мебели, а не по стене.
  const floorOutlets = new Set(M.ITEMS.filter(it => it.f === 'U').map(it => `${it.p[0]},${it.p[1]}`));
  const planDist = (x, y, B) => Math.hypot(Math.max(B.lo[0] - x, 0, x - B.hi[0]), Math.max(B.lo[1] - y, 0, y - B.hi[1]));
  const ceiling = (x, y, upper) => {
    const zones = (upper ? M.U_CEILS : M.CEILS).filter(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1).map(c => c[4]);
    return zones.length ? Math.min(...zones) : upper ? F2 + 2850 : 3350 - OPEN_SLAB;
  };
  const found = [];
  for (const c of M.CAB) {
    // Соседние вертикальные отрезки одной оси — один подъём.
    const risers = [];
    for (const q of c.segs) {
      if (q.ax !== 2) continue;
      const lo = Math.min(q.a[2], q.b[2]), hi = Math.max(q.a[2], q.b[2]), last = risers.at(-1), panel = q.e?.o.link === 'PANEL';
      if (last && last.x === q.a[0] && last.y === q.a[1] && lo <= last.hi + .5 && hi >= last.lo - .5) {
        last.lo = Math.min(last.lo, lo); last.hi = Math.max(last.hi, hi); last.panel ||= panel;
      } else risers.push({ x: q.a[0], y: q.a[1], lo, hi, panel });
    }
    for (const v of risers) for (const upper of [false, true]) {
      const floor = upper ? F2 : 0;
      const from = Math.max(v.lo, floor), to = Math.min(v.hi, ceiling(v.x, v.y, upper), upper ? Infinity : F2);
      if (to - from < 1) continue;
      const reach = v.panel ? PANEL_DEPTH : NEAR;
      const cover = walls.filter(w => planDist(v.x, v.y, w) <= reach)
        .map(w => [Math.max(from, w.lo[2]), Math.min(to, w.hi[2])]).filter(s => s[1] > s[0]).sort((a, b) => a[0] - b[0]);
      const gaps = []; let z = from;
      for (const [a, b] of cover) { if (a > z + .5) gaps.push([z, a]); z = Math.max(z, b); }
      if (z < to - .5) gaps.push([z, to]);
      // Вывод из пола внутри мебели (остров): кабель выходит из пола сразу в корпус.
      const open = gaps.filter(([a, b]) => !(floorOutlets.has(`${v.x},${v.y}`) && furniture.some(f =>
        v.x >= f.lo[0] && v.x <= f.hi[0] && v.y >= f.lo[1] && v.y <= f.hi[1] && a >= f.lo[2] - 1 && b <= f.hi[2] + 1)));
      if (!open.length) continue;
      const near = Math.min(...walls.filter(w => w.lo[2] < to && w.hi[2] > from).map(w => planDist(v.x, v.y, w)));
      found.push({ ...(ids ? { id: c.id } : {}), key: cabKey(c), x: v.x, y: v.y, floor: upper ? 2 : 1,
        gaps: open.map(g => g.map(t => Math.round(t - floor))), near: Math.round(near) });
    }
  }
  return found;
}

export function checkVerticals(M) {
  const known = [], bad = [], pending = new Set(KNOWN.keys());
  const byId = new Map(M.CAB.map(c => [c.id, c]));
  for (const f of verticalsOffWalls(M, { ids: true })) {
    const key = verticalException(M, byId.get(f.id));
    if (KNOWN.has(key)) {
      known.push({ ...f, reason: KNOWN.get(key) });
      pending.delete(key);
    } else bad.push(f);
  }
  const stale = [...pending];
  const lines = [
    ...bad.map(f => `✗ Вертикаль не у стены: ${f.key} — этаж ${f.floor}, x${f.x} y${f.y}, h ${f.gaps.map(g => g.join('–')).join(', ')} мм; до ближайшей стены ${f.near} мм`),
    ...stale.map(key => `✗ Устаревшее исключение: ${key} уже стоит у стены, убрать из списка`),
    ...known.map(f => `· известное расхождение геометрии: ${f.key} — ${f.reason}`),
  ];
  const failed = bad.length > 0 || stale.length > 0;
  if (!failed) lines.unshift(`Все подъёмы и спуски обоих этажей идут вдоль стен: ось не дальше ${NEAR} мм от стены или балки; выводы острова — из пола в мебель — OK`);
  return { failed, lines };
}

if (isMain(import.meta.url)) {
  const result = checkVerticals(loadModel(process.argv[2]));
  console.log(result.lines.join('\n'));
  process.exitCode = result.failed ? 1 : 0;
}
