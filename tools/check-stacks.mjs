// Проверка состава, высоты и фактической компактности стопок.
// node tools/check-stacks.mjs [html | git:<ревизия>]
import assert from 'node:assert/strict';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';
import { floor2Width } from './floor2-width.mjs';

export function checkStacks(M) {
  const lines = [];
  const cable = (g, from, to, label) => {
    const found = M.CAB.filter(c => c.g === g && c.from === from && c.to === to && (label == null || c.o.lbl === label));
    assert.equal(found.length, 1, `Неоднозначный кабель ${g} ${from}→${to}`);
    return found[0];
  };
  // Проектное ограничение из журнала решений; эта проверка не заменяет расчёт допустимого тока.
  const lowLoad = new Set(['QF4', 'QF7', 'QF22', 'QF26']);
  const assigned = new Set();
  for (const S of M.STACKS) {
    const groups = new Set();
    for (const spec of S.cabs) {
      const c = cable(...spec);
      assert.ok(!assigned.has(c.id), `Кабель ${cabKey(c)} включён в две стопки`);
      assigned.add(c.id);
      assert.notEqual(c.g, 'QFD3', 'Варочная должна идти отдельно');
      if (M.GROUPS[c.g].k !== 'light' && !lowLoad.has(c.g)) groups.add(c.g);
    }
    assert.ok(groups.size <= 3, `${S.n}: больше трёх нагруженных групп (${[...groups]})`);
    assert.ok((S.minZ ?? 2690) >= 2400, `${S.n}: стопка не должна включать пол и низкие отводы по стенам`);
    // Одного назначения в STACKS мало: каждый кабель должен действительно идти с соседом.
    for (const spec of S.cabs) {
      const c = cable(...spec), st = M.STK.get(c.id);
      assert.ok(st && M.RUNS.some(R => R.ax !== 2 && R.stk?.has(c.id) && [...R.stk].some(id => {
        if (id === c.id || M.STK.get(id)?.s !== st.s) return false;
        const a = R.iv.get(c.id), b = R.iv.get(id);
        return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) >= 20;
      })), `${cabKey(c)}: в стопке нет совместного горизонтального хода`);
      if (M.F2 && S.lift != null) for (const spacing of [0, 10, 20, 40]) for (const q of c.segs) {
        if (q.ax === 2 || q.a[2] < M.F2 + 2880 || q.a[2] >= M.F2 + 3000) continue;
        const clearance = q.a[2] + M.laneOff(c, q, spacing)[2] + S.lift - Math.max(M.OD[c.type] / 2, 5.5) - M.F2 - 2850;
        assert.ok(clearance >= 10, `${cabKey(c)}: монтажный зазор над потолком ${clearance.toFixed(1)} мм вместо не менее 10`);
      }
    }
  }

  function pointAt(c, axis, coordinate, spacing) {
    const points = M.offsetPts(c, spacing);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a[2] < 2400 || [0, 1, 2].some(k => k !== axis && a[k] !== b[k])) continue;
      if (coordinate > Math.min(a[axis], b[axis]) && coordinate < Math.max(a[axis], b[axis])) return a;
    }
    assert.fail(`Нет участка ${cabKey(c)} на оси ${axis} при ${coordinate}`);
  }

  function sameColumn(cabs, axis, coordinate, spacing) {
    const points = cabs.map(c => pointAt(c, axis, coordinate, spacing));
    assert.equal(new Set(points.map(p => p[1 - axis])).size, 1,
      `Кабели ${cabs.map(cabKey).join(', ')} должны идти одной полосой`);
    for (let i = 1; i < points.length; i++) assert.ok(points[i - 1][2] > points[i][2],
      `${cabKey(cabs[i - 1])} должен идти выше ${cabKey(cabs[i])}`);
  }

  const kitchen = [cable('QF35', 'b35_k', 'b35_s'), cable('QF35', 'b35_k', 'IP1'), cable('QF35', 'b35_k', 'KS1')];
  const bath = [cable('QF11', 'b11', 'WCS2'), cable('QF11', 'b11', 'ML')];
  const hallBeam = [cable('QF23', 'b23', 'STL'), cable('QF21', 'b21_P', 'SW_P1'),
    cable('QF21', 'b21_P', 'SW_P2'), cable('QF23', 'b23', 'SW_P2')];
  const bath2 = M.F2 ? [cable('QF10', 'U_V10', 'U_V1'), cable('QF10', 'U_V10', 'U_V2')] : [];
  const upstairs = [cable('QF28', 'PANEL', M.F2?'U_O28':'RISER'), cable('QF30', 'PANEL', M.F2?'U_G30':'RISER'), cable('QF12', 'PANEL', 'WM')];
  const ceilAt = (x, y) => M.CEILS.find(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)?.[4];
  for (const spacing of [0, 10, 20, 40]) {
    sameColumn(kitchen, 0, 3000, spacing);
    sameColumn(kitchen, 1, 6500, spacing);
    sameColumn(bath, 0, 6000, spacing);
    // Четыре линии идут одной колонкой мимо поперечного пучка и до раннего отвода выключателей.
    for (const at of [6400, 6000, 5000, 4500]) sameColumn(hallBeam, 1, at, spacing);
    if (bath2.length) {
      // До подъёма, над стеной, после спуска и после поворота у северной стены.
      for (const [axis, at] of [[1, 5600], [0, 3600], [1, 5000], [0, 2000]]) sameColumn(bath2, axis, at, spacing);
      // Длинные комнатные ходы и вводы в выключатели/драйверы, а не только счётчик STACKS.
      const pair = (g, from, tos, axis, at) => sameColumn(tos.map(to => cable(g, from, ...(Array.isArray(to) ? to : [to]))), axis, at, spacing);
      pair('QF27', 'U_C27', ['U_C2', 'U_C3'], 0, 1500);
      pair('QF27', 'U_C27', ['U_C1', 'U_C4', 'U_C5'], 1, 3000);
      pair('QF28', 'U_O28', ['U_O1', 'U_O3'], 1, 1700);
      pair('QF28', 'U_O28', ['U_O2', 'U_Obra'], 0, 6000);
      pair('QF30', 'U_B30', ['U_B3', 'U_B4'], 1, 8000);
      pair('QF31', 'U_B31', ['U_Bl', ['U_Bb', 'проходной, ряд 1'], ['U_Bb', 'проходной, ряд 2'], 'U_BL3'], 0, 1500);
      pair('QF31', 'U_B31', [['U_Bs', 'проходной, ряд 1'], ['U_Bs', 'проходной, ряд 2']], 0, 4000);
      pair('QF31', 'U_B31', ['U_Be1DRV', 'U_Be2DRV', 'U_Be3DRV'], 1, 6300);
      pair('QF30', 'U_G30', ['U_B5', 'U_G1'], 1, 8300);
      pair('QF31', 'U_G31', ['U_Ge1DRV', 'U_Ge2DRV', 'U_Gs'], 0, 4200);
      pair('QF11', 'U_V11', ['U_Vs', 'U_VL1'], 1, 5600);
      pair('QF11', 'U_V11', ['U_Ve2DRV', 'U_Ve3DRV', 'U_M11'], 0, 4900);
      pair('QF29', 'U_C29', ['U_Cb', 'U_Cs'], 0, 3300);
      pair('QF29', 'U_C29', ['U_Ce2DRV', 'U_Ce3DRV'], 1, 3400);
      pair('QF29', 'U_O29', ['U_OeDRV', 'U_OL1'], 0, 4900);
    }
    // Ранние отводы вверх в стояк должны лежать над продолжающимся кабелем стиральной.
    sameColumn(upstairs, 0, M.F2 ? 7000 : 6500, spacing);
    for (const c of M.CAB) for (const q of c.segs) {
      if (q.ax === 2) continue;
      const offset = M.laneOff(c, q, spacing);
      if (offset[2] >= 0) continue;
      for (const t of [0.1, 0.5, 0.9]) {
        const p = q.a.map((v, k) => v + (q.b[k] - v) * t + offset[k]);
        const ceiling = ceilAt(p[0], p[1]);
        // Проверяем участки, исходная ось которых над потолком; отводы к коробкам на стенах ниже него намеренно.
        if (ceiling == null || q.a[2] < ceiling + 5.5) continue;
        assert.ok(p[2] - 5.5 >= ceiling,
          `${cabKey(c)}: кабель опущен под потолок ${ceiling}, разнос ${spacing}`);
      }
    }
  }

  if (M.F2) {
    const width = floor2Width(M);
    assert.ok(width.widthLength <= 1.20, `2 этаж: ширина × длина ${width.widthLength.toFixed(3)} м² вместо не более 1,20`);
    lines.push(`2 этаж: ширина × длина ${width.widthLength.toFixed(3)} м², одной колонкой ${width.stackedLength.toFixed(1)} кабель·м`);
  }

  function peakColumns(R) {
    const cuts = [...new Set([...R.iv.values()].flat())].sort((a, b) => a - b);
    let peak = 0;
    for (let i = 1; i < cuts.length; i++) {
      const t = (cuts[i - 1] + cuts[i]) / 2;
      const lanes = [...R.iv].filter(([, v]) => v[0] < t && t < v[1]).map(([id]) => R.lane.get(id));
      peak = Math.max(peak, new Set(lanes).size);
    }
    return peak;
  }

  const limits = [
    ['холл', 1, 5450, 3260, 8],
    ['к кухне от холла', 0, 6420, 3260, 6],
    ['кухонная антресоль', 1, 3455, 3050, 3],
    ['южная магистраль', 1, 4650, 3260, 1],
    ['западная стена', 1, 450, 3260, 2],
    ['свет прихожей', 0, 6446, 3260, 1],
  ];
  for (const [label, axis, lateral, height, limit] of limits) {
    const runs = M.RUNS.filter(R => R.ax === axis && R.segs[0].q.a[1 - axis] === lateral && R.segs[0].q.a[2] === height);
    assert.ok(runs.length, `Не найдена трасса: ${label}`);
    const peak = Math.max(...runs.map(peakColumns));
    assert.ok(peak <= limit, `${label}: ${peak} полос вместо не более ${limit}`);
    lines.push(`${label}: ${peak} полос`);
  }
  lines.push(`${M.STACKS.length} стопок: состав, нагрузки по правилу проекта, порядок и зазоры над потолком — OK`);
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkStacks(loadModel(process.argv[2])).lines.join('\n'));
