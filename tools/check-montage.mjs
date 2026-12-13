// План монтажа (engine/montage.js): строится из готовой схемы и её не меняет.
// node tools/check-montage.mjs [html | git:<ревизия>] [--list]
//
// Проверяется: каждый кабель в плане ровно один раз, шаги и этапы идут подряд, работа начинается у щита,
// в стопке кабель выше укладывается раньше нижнего; два построения дают один и тот же порядок; после построения
// маршруты, длины, закупка, полосы, нарисованные линии и корпуса КР те же, что до него.
// --list печатает весь порядок по шагам.
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';

// Слепок схемы: всё, что видит и считает страница. План не должен изменить в нём ни символа.
function schema(M) {
  const runs = new Map(M.RUNS.map((R, i) => [R, i]));
  const cabs = M.CAB.map(c => JSON.stringify([c.id, c.g, c.from, c.to, c.len, c.buy, c.walls, c.floorLen,
    c.segs.map(q => [q.a, q.b, q.ax, q.key, runs.get(q.run) ?? -1, q.run && q.run.lane ? q.run.lane.get(c.id) ?? null : null]),
    [0, 20, 40].map(sp => M.offsetPts(c, sp))]));
  const hulls = [0, 20, 40].map(sp => JSON.stringify([...M.boxHulls(sp)]));
  const lanes = M.RUNS.map(R => JSON.stringify([R.ax, R.side, R.lane ? [...R.lane] : null, [...R.off]]));
  return [...cabs, ...hulls, ...lanes].join('\n');
}

export function checkMontage(M, { list = false } = {}) {
  if (typeof M.buildMontage !== 'function') return { failed: false, lines: ['В этой версии модели плана монтажа нет (engine/montage.js) — этап пропущен'] };
  const before = schema(M), t0 = Date.now();
  const P = M.buildMontage(M), ms = Date.now() - t0;
  const after = schema(M), again = M.buildMontage(M);
  const errors = [], CB = new Map(M.CAB.map(c => [c.id, c]));
  if (after !== before) {
    const a = before.split('\n'), b = after.split('\n'), i = a.findIndex((x, k) => x !== b[k]);
    errors.push(`Построение плана изменило схему: первое отличие в записи ${i} (${i < M.CAB.length ? cabKey(M.CAB[i]) : 'корпуса КР или полосы трасс'})`);
  }
  const ids = P.steps.map(s => s.cab), seen = new Set(ids);
  if (ids.length !== M.CAB.length || seen.size !== M.CAB.length) errors.push(`В плане ${ids.length} шагов и ${seen.size} разных кабелей, в схеме ${M.CAB.length}`);
  for (const c of M.CAB) if (!seen.has(c.id)) errors.push(`Кабель не попал в план: ${cabKey(c)}`);
  P.steps.forEach((s, i) => { if (s.n !== i + 1) errors.push(`Шаг ${i + 1} записан с номером ${s.n}`); });
  let next = 1;
  for (const S of P.stages) {
    if (S.first !== next || S.last < S.first) errors.push(`Этап ${S.n}: шаги ${S.first}–${S.last} не продолжают предыдущий`);
    for (let k = S.first; k <= S.last; k++) if (P.steps[k - 1]?.front !== S.front || P.steps[k - 1]?.stage !== S.n) errors.push(`Шаг ${k} не относится к этапу ${S.n}`);
    next = S.last + 1;
  }
  if (next !== P.steps.length + 1) errors.push('Этапы не покрывают все шаги');
  if (P.steps[0] && P.steps[0].front !== 'PANEL') errors.push(`Работа начинается не у щита: первый шаг от ${P.steps[0].front}`);
  for (const s of P.steps) for (const u of s.under) if (u.stack)
    errors.push(`Порядок в стопке нарушен: шаг ${s.n} ${cabKey(CB.get(s.cab))} лежит выше уже уложенных: ${u.cabs.map(x => `шаг ${x.step} ${cabKey(CB.get(x.cab))}`).join(', ')}`);
  if (P.stats.hardBroken) errors.push(`Нарушений порядка в стопках: ${P.stats.hardBroken}`);
  if (again.steps.map(s => s.cab).join() !== ids.join()) errors.push('Два построения плана дали разный порядок: план должен быть детерминированным');

  const S = P.stats, m = mm => (mm / 1000).toFixed(1);
  const lines = errors.map(e => '✗ ' + e);
  if (!errors.length) lines.push(`План монтажа: ${S.cables} шагов, ${S.stages} этапов (возвратов на участок ${S.returns}), смен бухты ${S.coilChanges}, переходов ${S.frontChanges} (${m(S.walk)} м по плану); схема не изменилась; ${ms} мс`);
  lines.push(`  · заводов под уложенные ${m(S.slide)} м на ${S.slideSteps} шагах; попарно ${m(S.inner)} м, из них неизбежных на углах ${m(S.unavoidable)} м; питание позже отвода — ${S.feedLater} шагов`);
  if (list) for (const s of P.steps) lines.push(`${String(s.n).padStart(3)} этап ${String(s.stage).padStart(2)} ${s.front.padEnd(8)} ${cabKey(CB.get(s.cab))} ${CB.get(s.cab).type}`);
  return { failed: errors.length > 0, lines };
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2), src = args.find(a => !a.startsWith('--'));
  const result = checkMontage(loadModel(src), { list: args.includes('--list') });
  console.log(result.lines.join('\n'));
  process.exitCode = result.failed ? 1 : 0;
}
