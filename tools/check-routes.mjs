// Общая геометрия маршрутов и прежняя статистика модели; используется единым запуском и compare.mjs.
// node tools/check-routes.mjs [html | git:<ревизия>] [разнос, мм]
import {constraints} from '../commands/constraints.mjs';
import { loadModel } from './model.mjs';
import { isMain, parseSpacing } from './check-cli.mjs';

export function checkRoutes(M, sp = 20) {
  const policy = constraints(M.data).filter(r => !r.ok && r.level === 'hard');
  const warns = [...M.warns,...policy.map(r => r.id+' '+r.target+' '+r.reason)];
  const { CAB, RUNS } = M, IT = new Map(M.ITEMS.map(i => [i.id, i]));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const P = new Map(CAB.map(c => [c.id, M.offsetPts(c, sp)]));
  const out = [];
  const line = (k, v, bad) => out.push(`${bad ? '✗' : '·'} ${k}: ${v}`);

  const unrouted = CAB.filter(c => !c.segs.length).map(c => c.id);
  line('кабелей с маршрутом', `${CAB.length - unrouted.length} из ${CAB.length}`, unrouted.length);
  line('предупреждения расчёта', warns.length ? warns.slice(0, 5).join(' | ') : 'нет', warns.length);

  // косые участки: в трассе и в нарисованной линии со смещением в пучке
  let skewBase = 0, skewDrawn = 0;
  for (const c of CAB) for (const q of c.segs) if ([0, 1, 2].filter(i => Math.abs(q.b[i] - q.a[i]) > 0.5).length > 1) skewBase++;
  for (const c of CAB) { const p = P.get(c.id); for (let i = 0; i < p.length - 1; i++) if ([0, 1, 2].filter(k => Math.abs(p[i + 1][k] - p[i][k]) > 0.01).length > 1) skewDrawn++; }
  line('косые участки (трасса / рисунок)', `${skewBase} / ${skewDrawn}`, skewBase || skewDrawn);

  // развороты назад и короткие крюки (по горизонтали: туда, вбок < 500 мм, обратно)
  let back = 0; const hooks = [];
  for (const c of CAB) {
    const p = P.get(c.id), D = [];
    for (let i = 0; i < p.length - 1; i++) { const k = [0, 1, 2].find(k => Math.abs(p[i + 1][k] - p[i][k]) > 0.01); D.push({ k, s: Math.sign(p[i + 1][k] - p[i][k]), L: Math.abs(p[i + 1][k] - p[i][k]) }); }
    for (let i = 0; i + 1 < D.length; i++) if (D[i].k === D[i + 1].k && D[i].s !== D[i + 1].s) back++;
    for (let i = 0; i + 2 < D.length; i++) if (D[i].k !== 2 && D[i].k === D[i + 2].k && D[i].s !== D[i + 2].s && D[i + 1].k !== D[i].k && D[i + 1].L < 500) hooks.push(`${c.id} ${c.g} (${Math.round(D[i + 1].L)} мм)`);
  }
  line('развороты назад', back, back);

  // развороты по самой трассе: на рисунке соседние отрезки одной оси сливаются и разворот не виден, а в длину он идёт;
  // вертикальные крюки: подъём и спуск, между которыми сдвиг по горизонтали меньше 500 мм (у K1 это норма — обход балки)
  const segBack = [], vHooks = [];
  for (const c of CAB) {
    const D = [];
    for (const q of c.segs) { const s = Math.sign(q.b[q.ax] - q.a[q.ax]), L = Math.abs(q.b[q.ax] - q.a[q.ax]), l = D[D.length - 1]; if (l && l.k === q.ax && l.s === s) l.L += L; else D.push({ k: q.ax, s, L }); }
    for (let i = 0; i + 1 < D.length; i++) if (D[i].k === D[i + 1].k) segBack.push({ c, L: Math.min(D[i].L, D[i + 1].L) });
    for (let i = 0; i < D.length; i++) { if (D[i].k !== 2) continue; let h = 0, j = i + 1; while (j < D.length && D[j].k !== 2) h += D[j++].L; if (j < D.length && D[j].s !== D[i].s && h < 500) vHooks.push(`${c.id} ${c.g} (${Math.round(Math.min(D[i].L, D[j].L))} мм)`); }
  }
  const segBackBad = segBack.filter(x => x.L >= 100);
  line('развороты в трассе (≥ 100 мм / все)', `${segBackBad.length} / ${segBack.length}` + (segBack.length ? ': ' + segBack.slice(0, 6).map(x => `${x.c.id} ${x.c.g} (${Math.round(x.L)} мм)`).join(', ') : ''), segBackBad.length);
  line('вверх-вниз со сдвигом < 500 мм', vHooks.length ? `${vHooks.length}: ${vHooks.slice(0, 8).join(', ')}${vHooks.length > 8 ? ', …' : ''}` : 0);
  // ступеньки по высоте на повороте: кабель между двумя горизонталями меняет высоту (переходит в другую полосу пучка);
  // спускаться по стене надо один раз — там, где кабель уходит вниз к точке
  const zHops = [];
  for (const c of CAB) { const p = P.get(c.id); const hz = (a, b) => Math.abs(a[2] - b[2]) < 0.01 && (Math.abs(a[0] - b[0]) > 0.01 || Math.abs(a[1] - b[1]) > 0.01);
    for (let i = 1; i + 2 < p.length; i++) { const dz = p[i + 1][2] - p[i][2];
      const portal = M.U_TRANSITIONS?.some(t=>p[i][2]>=M.F2+2850&&p[i+1][2]>=M.F2+2850&&Math.max(p[i][2],p[i+1][2])===M.F2+3040&&p[i][0]>=t.x[0]&&p[i][0]<=t.x[1]&&p[i][1]>=t.y[0]&&p[i][1]<=t.y[1]);
      // Переход от короткого выхода внутри КР к целому настенному ходу — начало отвода,
      // а не смена полосы между двумя магистралями. Исключение ограничено первым выходом ≤50 мм.
      const source = IT.get(c.from), lead = c.o.sourceLead;
      const prefix = p.slice(0, i + 1);
      const boxLead = i <= 3 && source?.k === 'box' && lead && Math.hypot(...lead) <= 50
        && prefix.every(q => Math.abs(q[2] - p[0][2]) < .01 && q.every((v, k) => Math.abs(v - source.p[k]) <= 35 + sp))
        && prefix.slice(1).reduce((sum, q, j) => sum + Math.hypot(...q.map((v, k) => v - prefix[j][k])), 0) <= 50 + sp;
      if (!portal && !boxLead && Math.abs(dz) > 0.01 && Math.abs(dz) < 100 && Math.abs(p[i + 1][0] - p[i][0]) < 0.01 && Math.abs(p[i + 1][1] - p[i][1]) < 0.01 && hz(p[i - 1], p[i]) && hz(p[i + 1], p[i + 2])) zHops.push(`${c.id} ${c.g} (${Math.round(dz)} мм)`); } }
  line('ступеньки по высоте между горизонталями', zHops.length ? `${zHops.length}: ${zHops.slice(0, 6).join(', ')}` : 0, zHops.length);
  // лишний поворот у конца: перед спуском к точке (или после подъёма от неё) кабель идёт по одной оси, сворачивает
  // и снова идёт по той же оси в ту же сторону — можно было сначала пройти по этой оси до конца и обойтись без поворота
  const endJogs = [];
  for (const c of CAB) { const D = [];
    for (const q of c.segs) { const s = Math.sign(q.b[q.ax] - q.a[q.ax]), L = Math.abs(q.b[q.ax] - q.a[q.ax]), l = D[D.length - 1]; if (l && l.k === q.ax && l.s === s) l.L += L; else D.push({ k: q.ax, s, L }); }
    const chk = (A, B, C, id) => { if (A.k !== 2 && B.k !== 2 && C.k !== 2 && A.k === C.k && A.s === C.s && B.k !== A.k && Math.min(B.L, C.L) < 500) endJogs.push({ s: `${c.id} ${c.g} → ${id}`, box: IT.get(id)?.k === 'box' }); };
    const n = D.length; if (n >= 4 && D[n - 1].k === 2) chk(D[n - 4], D[n - 3], D[n - 2], c.to); if (n >= 4 && D[0].k === 2) chk(D[1], D[2], D[3], c.from); }
  const jogOther = endJogs.filter(x => !x.box);
  line('лишний поворот у конца (зигзаг перед спуском)', endJogs.length ? `${endJogs.length}, из них у коробок на стенах ${endJogs.length - jogOther.length}; у точек: ${jogOther.map(x => x.s).join(', ') || 'нет'}` : 0);
  line('крюки < 500 мм', hooks.length ? `${hooks.length}: ${hooks.slice(0, 6).join(', ')}` : 0);

  // перехлёсты: разные кабели на одной линии на длине больше 45 мм
  const segs = [];
  for (const c of CAB) { const p = P.get(c.id); for (let i = 0; i < p.length - 1; i++) { const d = [0, 1, 2].filter(k => Math.abs(p[i + 1][k] - p[i][k]) > 0.01); if (d.length === 1) segs.push({ c: c.id, ax: d[0], a: p[i], b: p[i + 1] }); } }
  const byLine = new Map();
  for (const s of segs) { const o = [0, 1, 2].filter(k => k !== s.ax), key = s.ax + '|' + o.map(k => Math.round(s.a[k])).join('|'); if (!byLine.has(key)) byLine.set(key, []); byLine.get(key).push(s); }
  const lap = [];
  for (const arr of byLine.values()) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
    const A = arr[i], B = arr[j]; if (A.c === B.c) continue;
    const o = Math.min(Math.max(A.a[A.ax], A.b[A.ax]), Math.max(B.a[B.ax], B.b[B.ax])) - Math.max(Math.min(A.a[A.ax], A.b[A.ax]), Math.min(B.a[B.ax], B.b[B.ax]));
    if (o > 45) lap.push(`${A.c}/${B.c} ${Math.round(o)} мм`);
  }
  line('перехлёсты > 45 мм', lap.length ? `${lap.length}: ${lap.slice(0, 4).join(', ')}` : 0);

  // пересечения в плоскости (x-отрезок одного кабеля через y-отрезок другого)
  const X = segs.filter(s => s.ax === 0), Y = segs.filter(s => s.ax === 1);
  const cross = [];
  for (const s of X) for (const t of Y) {
    if (s.c === t.c || Math.abs(s.a[2] - t.a[2]) > 0.5) continue;
    const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), y0 = Math.min(t.a[1], t.b[1]), y1 = Math.max(t.a[1], t.b[1]);
    if (t.a[0] > x0 + 0.5 && t.a[0] < x1 - 0.5 && s.a[1] > y0 + 0.5 && s.a[1] < y1 - 0.5) cross.push(`${s.c}/${t.c} у ${[t.a[0], s.a[1], s.a[2]].map(Math.round)}`);
  }
  line('пересечения X/Y в горизонтальной плоскости', cross.length ? `${cross.length}: ${cross.slice(0, 4).join('; ')}${cross.length > 4 ? '; …' : ''}` : 0);

  // пересечения на общих поворотах: пара поворачивает вместе, а порядок полос не перенесён как лента
  const turns = new Map();
  for (const c of CAB) { const S = c.segs; for (let i = 0; i < S.length - 1; i++) { const p = S[i], q = S[i + 1]; if (p.ax === 2 || q.ax === 2 || p.ax === q.ax || !p.run || !q.run) continue;
    const d1 = Math.sign(p.b[p.ax] - p.a[p.ax]), d2 = Math.sign(q.b[q.ax] - q.a[q.ax]), key = RUNS.indexOf(p.run) + '>' + RUNS.indexOf(q.run) + '@' + p.b.map(Math.round) + '|' + d1 + d2;
    if (!turns.has(key)) turns.set(key, { X: p.run, Y: q.run, d1, d2, a1: p.ax, a2: q.ax, at: p.b.map(Math.round), c: [] }); turns.get(key).c.push(c.id); } }
  const cornerBad = [];
  for (const T of turns.values()) { const u = [0, 0, 0], v = [0, 0, 0]; u[T.a1] = -T.d1; v[T.a2] = T.d2; const sg = dot(T.Y.side, u) === dot(T.X.side, v) ? 1 : -1;
    for (let i = 0; i < T.c.length; i++) for (let j = i + 1; j < T.c.length; j++) { const ox = Math.sign(T.X.lane.get(T.c[i]) - T.X.lane.get(T.c[j])), oy = Math.sign(T.Y.lane.get(T.c[i]) - T.Y.lane.get(T.c[j])); if (ox && oy && oy !== sg * ox) cornerBad.push(`${T.c[i]}/${T.c[j]} у ${T.at}`); } }
  line('пересечения на общих поворотах (пары)', cornerBad.length ? `${cornerBad.length}: ${cornerBad.slice(0, 4).join('; ')}${cornerBad.length > 4 ? '; …' : ''}` : 0);

  line('узел K1', `${M.k1Cabs.length} каб., гильз Ø50 минимум ${M.k1Sleeves}`);
  const buy = Object.entries(M.byType).sort((a, b) => b[1] - a[1]);
  line('к закупке', buy.map(([k, v]) => `${k} ${v.toFixed(1)} м`).join('; ') + ` · всего ${buy.reduce((s, [, v]) => s + v, 0).toFixed(1)} м · гофра в полу ${M.floorTotal.toFixed(1)} м по трассе, ${(M.floorTotal*1.1).toFixed(1)} м с запасом`);

  return { lines: out, failed: Boolean(warns.length || unrouted.length || skewBase || skewDrawn || back || segBackBad.length || zHops.length) };
}

if (isMain(import.meta.url)) {
  const spacing = parseSpacing(process.argv[3] ?? '20');
  const result = checkRoutes(loadModel(process.argv[2]), spacing);
  console.log(`Проверка трасс, разнос ${spacing} мм\n` + result.lines.join('\n'));
  process.exitCode = result.failed ? 1 : 0;
}
