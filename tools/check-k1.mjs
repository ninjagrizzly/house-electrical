// Узел после гильз K1, вводы коробок и соседние трассы над колонной — в 3D.
// node tools/check-k1.mjs [html | git:<ревизия>] [база для проверки остальной модели]
import assert from 'node:assert/strict';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function checkK1(M, baseline = null) {
  const lines = [];
  // Область включает веер после гильз, все пять потолочных КР узла с отводами к выключателям и антресоль до северной стены.
  const region = { lo: [2600, 5850, 2550], hi: [3800, 9200, 3350] };
  // Наружные диаметры из расчёта заполнения гильз в HTML. Радиус рисунка намеренно увеличен:
  // например, две силовые линии в стопке с шагом 11 мм слегка накладываются визуально.
  const diameter = M.OD;
  const inside = (p, B) => p.every((v, k) => v >= B.lo[k] - 0.01 && v <= B.hi[k] + 0.01);
  const segments = P => P.slice(1).map((b, i) => ({ a: P[i], b })).filter(s => s.a.some((v, k) => v !== s.b[k]));
  // Для осевых отрезков расстояние между ограничивающими параллелепипедами равно расстоянию между осями.
  function contact(s, t) {
    const lo = [], hi = [], gap = [];
    for (let k = 0; k < 3; k++) {
      const a = Math.max(Math.min(s.a[k], s.b[k]), Math.min(t.a[k], t.b[k]));
      const b = Math.min(Math.max(s.a[k], s.b[k]), Math.max(t.a[k], t.b[k]));
      lo[k] = Math.min(a, b); hi[k] = Math.max(a, b); gap[k] = Math.max(0, a - b);
    }
    return { lo, hi, d: Math.hypot(...gap) };
  }
  // Те же границы корпусов, что в sizeBoxes: контакты общей коробки допустимы только внутри неё.
  function boxBounds(points) {
    return new Map(M.ITEMS.filter(it => it.k === 'box').map(it => {
      const ends = M.CAB.flatMap(c => c.from === it.id ? [points.get(c.id)[0]] : c.to === it.id ? [points.get(c.id).at(-1)] : []);
      const P = [it.p, ...ends];
      const lo = [0, 1, 2].map(k => Math.min(...P.map(p => p[k])) - 30);
      const hi = [0, 1, 2].map(k => Math.max(...P.map(p => p[k])) + 30);
      const [axis, sign] = ({ E: [0, 1], W: [0, -1], N: [1, -1], S: [1, 1] })[it.f] || [2, 1];
      if (sign > 0) { lo[axis] += 30; hi[axis] = Math.max(hi[axis], lo[axis] + 60); }
      else { hi[axis] -= 30; lo[axis] = Math.min(lo[axis], hi[axis] - 60); }
      for (let k = 0; k < 3; k++) if (k !== axis && hi[k] - lo[k] < 100) {
        const mid = (lo[k] + hi[k]) / 2; lo[k] = mid - 50; hi[k] = mid + 50;
      }
      return [it.id, { lo, hi }];
    }));
  }
  // Разрезать осевые отрезки границами области и сравнить всё снаружи, включая части изменённых кабелей.
  function outside(P) {
    const out = [];
    const push = (a, b) => {
      if (a.every((v, k) => v === b[k])) return;
      const axis = [0, 1, 2].find(k => a[k] !== b[k]), last = out.at(-1);
      if (last && last.b.every((v, k) => v === a[k]) && [0, 1, 2].every(k => k === axis || last.a[k] === b[k])) last.b = b;
      else out.push({ a, b });
    };
    for (const { a, b } of segments(P)) {
      let enter = 0, leave = 1;
      for (let k = 0; k < 3; k++) {
        const d = b[k] - a[k];
        if (!d) { if (a[k] < region.lo[k] || a[k] > region.hi[k]) leave = -1; continue; }
        const t = [(region.lo[k] - a[k]) / d, (region.hi[k] - a[k]) / d].sort((x, y) => x - y);
        enter = Math.max(enter, t[0]); leave = Math.min(leave, t[1]);
      }
      const at = t => a.map((v, k) => Math.round((v + (b[k] - v) * t) * 1e6) / 1e6);
      if (enter >= leave) push(a, b);
      else { if (enter > 0) push(a, at(enter)); if (leave < 1) push(at(leave), b); }
    }
    return JSON.stringify(out);
  }

  const oldCables = baseline && new Map(baseline.CAB.map(c => [cabKey(c), c]));
  if (baseline) {
    assert.equal(M.CAB.length, baseline.CAB.length, 'Изменилось число электрических связей');
    for (const [id, p] of Object.entries(baseline.NODES)) assert.equal(JSON.stringify(M.NODES[id]), JSON.stringify(p), `Перенесён узел ${id}`);
    const sources = model => model.ITEMS.map(({ id, p, k, g, f }) => ({ id, p, k, g, f }));
    assert.equal(JSON.stringify(sources(M)), JSON.stringify(sources(baseline)), 'Перенесены точки или коробки');
    for (const c of M.CAB) {
      const old = oldCables.get(cabKey(c));
      assert.ok(old, `Новая электрическая связь ${cabKey(c)}`);
      assert.equal(JSON.stringify([c.type, c.walls, c.k1, c.floorLen]), JSON.stringify([old.type, old.walls, old.k1, old.floorLen]),
        `Изменены марка, проходы или трасса в полу: ${cabKey(c)}`);
      const raisedWallLead = c.g === 'QF35' && c.from === 'b35_k' && c.mode === 'w' && c.o.z != null;
      if (!raisedWallLead) assert.equal(JSON.stringify([c.len, c.buy]), JSON.stringify([old.len, old.buy]),
        `Изменён расчёт кабеля вне поднятых настенных отводов: ${cabKey(c)}`);
    }
  }
  for (const spacing of [20, 10, 40, 0, ...Array.from({ length: 20 }, (_, i) => (i + 1) * 2).filter(n => ![10, 20, 40].includes(n))]) {
    const points = new Map(M.CAB.map(c => [c.id, M.offsetPts(c, spacing)]));
    const all = M.CAB.flatMap(c => segments(points.get(c.id)).map(s => ({ ...s, c })));
    const near = all.filter(s => s.a.every((v, k) => Math.max(v, s.b[k]) >= region.lo[k] && Math.min(v, s.b[k]) <= region.hi[k]));
    for (const s of near) assert.ok([0, 1, 2].filter(k => s.a[k] !== s.b[k]).length === 1, 'Косой участок в K1');
    if (spacing > 0) {
      // Угол спуска K1 свободен (замечание Никиты 2026-12-01): над рядом спуска со стороны холла и между ним и гранью
      // балки по потолку идут только кабели самого спуска. Кабель, свернувший здесь вдоль балки, оказывается под
      // опускаемым пучком: при монтаже пучок пришлось бы спускать поверх него, а сам он — заводить за веер.
      // Проверяется до коллизий: кабель, заведённый в угол, обычно ещё и касается веера, а причина — именно угол.
      const beamFace = Math.max(...M.WALLS.filter(w => w[0] === 'beam').map(w => w[3]));
      const fan = all.filter(s => s.c.k1 && s.a[0] === s.b[0] && s.a[1] === s.b[1] && s.a[0] > beamFace && s.a[0] < beamFace + 300
        && s.a[1] > 6145 && s.a[1] < 6446 && Math.min(s.a[2], s.b[2]) <= 2750 && Math.max(s.a[2], s.b[2]) >= 3150);
      assert.ok(fan.length >= 10, `Не найден ряд спуска K1 со стороны холла, разнос ${spacing}`);
      const corner = { lo: [beamFace, Math.min(...fan.map(s => s.a[1]))], hi: [Math.max(...fan.map(s => s.a[0])), Math.max(...fan.map(s => s.a[1]))] };
      const overCorner = all.filter(s => !s.c.k1 && s.a[2] === s.b[2] && s.a[2] >= 3170 && s.a[2] <= 3350 && [0, 1].every(k =>
        Math.min(Math.max(s.a[k], s.b[k]), corner.hi[k]) - Math.max(Math.min(s.a[k], s.b[k]), corner.lo[k]) > 0.5
        // Постоянная координата: по x — восточнее грани балки и не дальше ряда, по y — в пределах ряда включительно.
        || (s.a[k] === s.b[k] && (k === 0 ? s.a[k] > corner.lo[k] + 0.5 : s.a[k] >= corner.lo[k] - 0.5) && s.a[k] <= corner.hi[k] + 0.5)));
      assert.equal(overCorner.length, 0, `Над спуском K1 вдоль балки идут чужие кабели, разнос ${spacing}:\n`
        + [...new Set(overCorner.map(s => cabKey(s.c)))].join('\n'));
      const boxes = boxBounds(points), collisions = [];
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
        const s = near[i], t = near[j]; if (s.c === t.c) continue;
        const h = contact(s, t), required = Math.min(spacing, (diameter[s.c.type] + diameter[t.c.type]) / 2);
        assert.ok(Number.isFinite(required), 'Неизвестен наружный диаметр кабеля');
        if (h.d >= required - 0.01 || !h.lo.every((v, k) => v <= region.hi[k] && h.hi[k] >= region.lo[k])) continue;
        const common = [s.c.from, s.c.to].filter(id => [t.c.from, t.c.to].includes(id) && boxes.has(id));
        if (common.some(id => inside(h.lo, boxes.get(id)) && inside(h.hi, boxes.get(id)))) continue;
        collisions.push(`${cabKey(s.c)} / ${cabKey(t.c)}: ${h.d.toFixed(1)} < ${required} мм у [${h.lo}]`);
      }
      assert.equal(collisions.length, 0, `K1, разнос ${spacing}:\n${collisions.join('\n')}`);
      // Подъёмы за гранью балки; разрешён только существующий проход ПОД ней.
      for (const s of near) for (const w of M.WALLS.filter(w => w[0] === 'beam')) {
        // В WALLS координаты сгруппированы как x0,y0,x1,y1,z0,z1.
        const B = { lo: [w[1], w[2], w[5]], hi: [w[3], w[4], w[6]] };
        assert.ok(!s.a.every((v, k) => Math.max(v, s.b[k]) > B.lo[k] + 0.01 && Math.min(v, s.b[k]) < B.hi[k] - 0.01),
          `Кабель в теле балки: ${cabKey(s.c)}, разнос ${spacing}`);
        // Оболочка новых подъёмов со стороны кухни. Старые линии на восточной грани балки вне этой правки.
        if (spacing >= 10 && Math.max(s.a[0], s.b[0]) < B.lo[0]) assert.ok(contact(s, { a: B.lo, b: B.hi }).d >= diameter[s.c.type] / 2 - 0.01,
          `Оболочка кабеля задевает балку: ${cabKey(s.c)}, разнос ${spacing}`);
      }
    }
    if (baseline) for (const c of M.CAB) {
      const P = points.get(c.id), Q = baseline.offsetPts(oldCables.get(cabKey(c)), spacing);
      assert.equal(outside(P), outside(Q), `Изменена геометрия за пределами кухни/K1: ${cabKey(c)}, разнос ${spacing}`);
      if (M.IT.get(c.from)?.k !== 'box') assert.equal(JSON.stringify(P[0]), JSON.stringify(Q[0]), `Перенесён начальный конец ${cabKey(c)}`);
      if (M.IT.get(c.to)?.k !== 'box') assert.equal(JSON.stringify(P.at(-1)), JSON.stringify(Q.at(-1)), `Перенесён конечный конец ${cabKey(c)}`);
    }
  }
  lines.push('K1 и антресоль кухни: коллизий по наружным диаметрам вне общих коробок и заходов в балку нет; разнос 0–40 мм — OK');
  lines.push('Угол спуска K1 свободен: над рядом спуска и между ним и гранью балки по потолку идут только кабели спуска — OK');
  if (baseline) lines.push('За пределами области правки все кабели совпадают с базой; точки, электрические связи, марки, проходы и пол сохранены');
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkK1(loadModel(process.argv[2]), process.argv[3] ? loadModel(process.argv[3]) : null).lines.join('\n'));
