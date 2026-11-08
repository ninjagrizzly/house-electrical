// Проверка состава, высоты и фактической компактности стопок.
// node tools/check-stacks.mjs [html | git:<ревизия>]
import assert from 'node:assert/strict';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function checkStacks(M) {
  const lines = [];
  const cable = (g, from, to) => {
    const found = M.CAB.filter(c => c.g === g && c.from === from && c.to === to);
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
  const bath2 = M.F2 ? [cable('QF10', 'U_V10', 'U_V1'), cable('QF10', 'U_V10', 'U_V2')] : [];
  const upstairs = [cable('QF28', 'PANEL', M.F2?'U_O28':'RISER'), cable('QF30', 'PANEL', M.F2?'U_G30':'RISER'), cable('QF12', 'PANEL', 'WM')];
  const ceilAt = (x, y) => M.CEILS.find(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)?.[4];
  for (const spacing of [0, 10, 20, 40]) {
    sameColumn(kitchen, 0, 3000, spacing);
    sameColumn(kitchen, 1, 6500, spacing);
    sameColumn(bath, 0, 6000, spacing);
    if (bath2.length) {
      // До подъёма, над стеной, после спуска и после поворота у северной стены.
      for (const [axis, at] of [[1, 5600], [0, 3600], [1, 5000], [0, 2000]]) sameColumn(bath2, axis, at, spacing);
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
