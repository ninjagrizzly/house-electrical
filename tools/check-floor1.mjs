// На первом этаже пол разрешён только трём кабелям острова.
// Перенесённые с пола линии проверяются целиком против всех соседей, включая вертикали.
import assert from 'node:assert/strict';
import { nearPairs } from './near-pairs.mjs';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';
import { controlCable } from './check-cables.mjs';

const moved = new Set(['s20_TV1a', 's20_TV1b', 'SW_P1', 'SW_P2', 'STL']);
const hall = new Set(['SW_P1', 'SW_P2', 'STL']);
const dining = new Set(['b21_D', 'SW_D', 'DP', 'DS4']);
const segments = P => P.slice(1).map((b, i) => ({ a: P[i], b })).filter(s => s.a.some((v, k) => Math.abs(v - s.b[k]) > .01));
function contact(s, t) {
  const lo = [], hi = [], gap = [];
  for (let k = 0; k < 3; k++) {
    const a = Math.max(Math.min(s.a[k], s.b[k]), Math.min(t.a[k], t.b[k]));
    const b = Math.min(Math.max(s.a[k], s.b[k]), Math.max(t.a[k], t.b[k]));
    lo[k] = Math.min(a, b); hi[k] = Math.max(a, b); gap[k] = Math.max(0, a - b);
  }
  return { lo, hi, d: Math.hypot(...gap) };
}

// detail: вместо строк вернуть объекты { a, b, d, required, lo, hi, text } — для попарного аудита.
export function floor1Contacts(M, spacing, { drawn = false, targets = moved, detail = false } = {}) {
  const points = new Map(M.CAB.map(c => [c.id, M.offsetPts(c, spacing)]));
  const ss = M.CAB.flatMap(c => segments(points.get(c.id)).map(s => ({ ...s, c })));
  const boxes = new Map(M.ITEMS.filter(it => ['box', 'swx'].includes(it.k)).map(it => {
    const ends = M.CAB.flatMap(c => c.from === it.id ? [points.get(c.id)[0]] : c.to === it.id ? [points.get(c.id).at(-1)] : []);
    const P = [it.p, ...ends];
    return [it.id, { lo: [0, 1, 2].map(k => Math.min(...P.map(p => p[k])) - 35), hi: [0, 1, 2].map(k => Math.max(...P.map(p => p[k])) + 35) }];
  }));
  const bad = [];
  for (const [s,t] of nearPairs(ss,spacing)) {
    if (s.c === t.c || !targets.has(s.c.to) && !targets.has(t.c.to)) continue;
    // У новой стопки проверяем также увеличенный радиус рисунка из secR, как в HS5.
    const radius = c => drawn ? c.s >= 6 ? 8.5 : c.s >= 2.5 ? 6.5 : 5.5 : M.OD[c.type] / 2;
    const h = contact(s, t), required = Math.min(spacing, radius(s.c) + radius(t.c));
    if (h.d >= required - .01) continue;
    const common = [s.c.from, s.c.to].filter(id => [t.c.from, t.c.to].includes(id) && boxes.has(id));
    if (common.some(id => { const b = boxes.get(id); return h.lo.every((v, k) => v >= b.lo[k] - .01 && h.hi[k] <= b.hi[k] + .01); })) continue;
    const text = `${cabKey(s.c)} / ${cabKey(t.c)}: ${h.d.toFixed(1)} < ${required} мм у [${h.lo}]`;
    bad.push(detail ? { a: s.c, b: t.c, d: h.d, required, lo: h.lo, hi: h.hi, text } : text);
  }
  return bad;
}

export function checkStairRailing(M) {
  const spans=w=>w[1]<7800&&w[3]>3800&&w[2]<2946&&w[4]>2866;
  assert.ok(!M.WALLS.some(w=>spans(w)&&w[5]<1700&&w[6]>1200),'У столовой осталась снесённая перегородка лестницы');
  assert.ok(M.WALLS.some(w=>w[0]==='glass'&&w[1]===3755&&w[3]===7835&&w[5]===0&&w[6]>=1000&&w[6]<=1200),
    'Между столовой и лестницей должно быть невысокое стеклянное ограждение');
  assert.ok(M.WALLS.some(w=>w[0]==='in'&&w[1]===3455&&w[2]===2866&&w[3]===3755&&w[4]===4380),'Стена с ТВ должна сохраняться');
  const sw=M.IT.get('SW_D'),box=M.IT.get('b21_D');
  assert.deepEqual(Array.from(sw.p),[3605,2866,900],'Выключатель столовой должен стоять на торце стены с ТВ');
  assert.equal(sw.f,'N');
  assert.ok(box.f==='D'&&box.p[2]>=3200,'КР столовой должна быть над потолком, а не на снесённой стене');
  assert.ok(!M.CAB.some(c=>c.walls.includes('Перегородка лестницы')),'Проход через снесённую перегородку не должен оставаться в ведомости');
}

export function checkFloor1(M) {
  checkStairRailing(M);
  const island = new Set([
    controlCable(M, 'c85', 'QFD3', 'PANEL', 'K_V'),
    controlCable(M, 'c87', 'QF34', 'b34_k', 'K_F4'),
    controlCable(M, 'c98', 'QF35', 'b35_k', 'IL'),
  ]);
  const errors = [];
  for (const c of M.CAB) if (!island.has(c) && (c.floorLen > .01 || c.segs.some(s => Math.min(s.a[2], s.b[2]) < -.01))) errors.push(`Пол вне острова: ${cabKey(c)}`);
  assert.equal(errors.length, 0, errors.join('\n'));
  const targets = M.CAB.filter(c => moved.has(c.to));
  assert.equal(targets.length, 6, 'Должны сохраниться все шесть линий ТВ, выключателей и ступеней');
  const changed=M.CAB.filter(c=>dining.has(c.to));
  assert.equal(changed.length,4,'После сноса перегородки должны сохраняться четыре линии КР столовой');
  for (const spacing of [20, 0, ...Array.from({ length: 20 }, (_, i) => (i + 1) * 2).filter(s => s !== 20)]) {
    for (const c of M.CAB) if (!island.has(c)) assert.ok(M.offsetPts(c, spacing).every(p => p[2] >= -.01), `Рисунок в полу вне острова: ${cabKey(c)}`);
    for (const c of [...targets,...changed]) {
      const P = M.offsetPts(c, spacing), ss = segments(P);
      assert.ok(P.some(p => p[2] >= 3000), `${cabKey(c)}: нет подхода с потолка`);
      if(M.IT.get(c.to).k!=='box')assert.ok(ss.filter(s => s.a[2] !== s.b[2]).at(-1)?.a[2] > M.IT.get(c.to).p[2], `${cabKey(c)}: последний подход должен опускаться к точке`);
      const radius = M.OD[c.type] / 2;
      for (const s of ss) {
        assert.ok(Math.max(s.a[2], s.b[2]) + radius <= 3350 + .01, `${cabKey(c)}: оболочка заходит в плиту`);
        for (const w of M.WALLS.filter(w => w[0] === 'beam')) assert.ok(contact(s, { a: [w[1], w[2], w[5]], b: [w[3], w[4], w[6]] }).d >= radius - .01, `${cabKey(c)}: оболочка заходит в балку, разнос ${spacing}`);
      }
    }
    if (spacing) {
      const bad = floor1Contacts(M, spacing);
      assert.equal(bad.length, 0, `Первый этаж, разнос ${spacing}:\n${bad.join('\n')}`);
      const drawn = floor1Contacts(M, spacing, { drawn: true, targets: hall });
      assert.equal(drawn.length, 0, `Стопка у балки, толщина рисунка, разнос ${spacing}:\n${drawn.join('\n')}`);
      const stair=floor1Contacts(M,spacing,{targets:dining});
      assert.equal(stair.length,0,`Перенос КР столовой, разнос ${spacing}:\n${stair.join('\n')}`);
      const switchDrawn=floor1Contacts(M,spacing,{drawn:true,targets:new Set(['SW_D'])});
      assert.equal(switchDrawn.length,0,`Обход к выключателю столовой, толщина рисунка, разнос ${spacing}:\n${switchDrawn.join('\n')}`);
    }
  }
  return { lines: ['В полу только три кабеля острова; потолочные линии и перенос КР столовой не задевают балку/плиту и соседей при 0–40 мм. Вместо перегородки лестницы — стеклянное ограждение, стена с ТВ сохранена.'] };
}

if (isMain(import.meta.url)) console.log(checkFloor1(loadModel(process.argv[2])).lines.join('\n'));
