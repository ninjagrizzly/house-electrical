// Проверка состава, высоты и фактической компактности стопок.
// node tools/check-stacks.mjs [html | git:<ревизия>]
import assert from 'node:assert/strict';
import { upperCeiling } from './ceiling.mjs';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';
import { floor2Width } from './floor2-width.mjs';
import { floor1Contacts } from './check-floor1.mjs';
import { cableById, controlCable, legacyCable } from './check-cables.mjs';

// Фактические горизонтальные колонки, включая настенные отводы без записи в STACKS.
// Близкие ярусы с шагом до 20 мм считаются одним пучком; короткие вводы <50 мм не являются ходом.
export function physicalStackSections(M, spacing) {
  const lines = new Map(), sections = [];
  for (const c of M.CAB) {
    const P = M.offsetPts(c, spacing);
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i];
      if (Math.abs(a[2] - b[2]) > .01 || a[2] < 2400) continue;
      const axis = Math.abs(a[0] - b[0]) > .01 ? 0 : 1;
      if (Math.abs(a[axis] - b[axis]) < 50) continue;
      const key = `${a[2] >= M.F2 ? 2 : 1}|${axis}|${Math.round(a[1 - axis] * 1000)}`;
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push({ c, z: a[2], lo: Math.min(a[axis], b[axis]), hi: Math.max(a[axis], b[axis]) });
    }
  }
  for (const [key, segments] of lines) {
    const cuts = [...new Set(segments.flatMap(s => [s.lo, s.hi]))].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      if (cuts[i] - cuts[i - 1] < .01) continue;
      const at = (cuts[i] + cuts[i - 1]) / 2;
      const active = segments.filter(s => s.lo < at && s.hi > at).sort((a, b) => a.z - b.z), clusters = [];
      for (const s of active) {
        const last = clusters.at(-1);
        if (last && s.z - last.at(-1).z <= 20.01) last.push(s);
        else clusters.push([s]);
      }
      for (const cluster of clusters) {
        const cabs = [...new Map(cluster.map(s => [s.c.id, s.c])).values()];
        sections.push({ key, at, cabs });
      }
    }
  }
  return sections;
}

export function checkStacks(M) {
  const lines = [];
  const cable = (...args) => controlCable(M, ...args);
  // Проектное ограничение (docs/areas/stacks.md); эта проверка не заменяет расчёт допустимого тока.
  const lowLoad = new Set(['QF4', 'QF7', 'QF22', 'QF26']);
  const assigned = new Set();
  for (const [index, S] of M.STACKS.entries()) {
    const members = S.ids === undefined
      ? S.cabs.map(spec => legacyCable(M, ...spec))
      : S.ids.map(id => cableById(M, id));
    assert.ok(members.length <= 4, `${S.n}: ${members.length} кабелей в стопке вместо не более четырёх`);
    const groups = new Set();
    const kinds = new Set();
    for (const c of members) {
      assert.ok(!assigned.has(c.id), `Кабель ${cabKey(c)} включён в две стопки`);
      assigned.add(c.id);
      kinds.add(M.GROUPS[c.g].k);
      assert.notEqual(c.g, 'QFD3', 'Варочная должна идти отдельно');
      if (M.GROUPS[c.g].k !== 'light' && !lowLoad.has(c.g)) groups.add(c.g);
    }
    assert.ok(kinds.size <= 1 || S.mixedReason, `${S.n}: смешанная стопка требует причины для удобства монтажа`);
    assert.ok(groups.size <= 3, `${S.n}: больше трёх нагруженных групп (${[...groups]})`);
    assert.ok((S.minZ ?? 2690) >= 2400, `${S.n}: стопка не должна включать пол и низкие отводы по стенам`);
    // Одного назначения в STACKS мало: каждый кабель должен действительно идти с соседом.
    for (const c of members) {
      const st = M.STK.get(c.id);
      assert.ok(st?.s === index && M.RUNS.some(R => R.ax !== 2 && R.stk?.has(c.id) && [...R.stk].some(id => {
        if (id === c.id || M.STK.get(id)?.s !== st.s) return false;
        const a = R.iv.get(c.id), b = R.iv.get(id);
        return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) >= 20;
      })), `${cabKey(c)}: в стопке нет совместного горизонтального хода`);
      // Сохраняем контроль проектных ярусов. Реальные горизонтали с учётом
      // поворотов и сдвигов ниже проверяем по всем пересекаемым потолкам.
      if (M.F2 && S.lift != null) for (const spacing of [0, 10, 20, 40]) for (const q of c.segs) {
        if (q.ax === 2 || q.a[2] < M.F2 + 2880 || q.a[2] >= M.F2 + 3000) continue;
        const clearance = q.a[2] + M.laneOff(c, q, spacing)[2] + S.lift - Math.max(M.OD[c.type] / 2, 5.5) - M.F2 - 2850;
        assert.ok(clearance >= 10, `${cabKey(c)}: монтажный зазор над потолком ${clearance.toFixed(1)} мм вместо не менее 10`);
      }
      if (M.F2) for (let spacing = 0; spacing <= 40; spacing += 2) {
        const points = M.offsetPts(c, spacing);
        for (let i = 1; i < points.length; i++) {
          const a = points[i-1], b = points[i];
          if (a[2] !== b[2] || a[2] < M.F2 + 2800 || a[2] >= M.F2 + 3000) continue;
          const top = upperCeiling(M, a, b);
          const gap = a[2] - Math.max(M.OD[c.type] / 2, 5.5) - top;
          assert.ok(gap >= 10, c.id + ' · ' + cabKey(c) + ': монтажный зазор над потолком ' +
            gap.toFixed(1) + ' мм вместо не менее 10, отметка ' + top + ', разнос ' + spacing);
        }
      }
    }
  }

  assert.equal(assigned.size, M.STK.size, 'Состав стопок расходится с фактическим назначением кабелей');

  for (let spacing = 2; spacing <= 40; spacing += 2) {
    const sections = physicalStackSections(M, spacing);
    const describe = section => `${section.key} при ${section.at}, разнос ${spacing}`;
    for (const section of sections) assert.ok(section.cabs.length <= 4,
      `Фактическая колонка ${describe(section)}: ${section.cabs.length} кабелей вместо четырёх: ${section.cabs.map(cabKey).join(', ')}`);
    for (const section of sections) if (new Set(section.cabs.map(c => M.GROUPS[c.g].k)).size > 1) {
      const ids = new Set(section.cabs.map(c => M.STK.get(c.id)?.s)), S = ids.size === 1 && M.STACKS[[...ids][0]];
      assert.ok(S?.mixedReason, `Фактическая смешанная колонка ${describe(section)} без обоснования: ${section.cabs.map(cabKey).join(', ')}`);
    }
  }

  // Разделение колонок изменяет веер у КР. Защищаем новые боковые вводы,
  // включая вертикали за пределами локального аудита K1 (x > 3800).
  const entryPairs = [
    [cable('c27', 'QF21', 'b21_Pa', 'LS5'), cable('c86', 'QF34', 'PANEL', 'b34_k')],
    [cable('c32', 'QF21', 'b21_Pa', 'LN1'), cable('c86', 'QF34', 'PANEL', 'b34_k')],
    [cable('c27', 'QF21', 'b21_Pa', 'LS5'), cable('c32', 'QF21', 'b21_Pa', 'LN1')],
    [cable('c39', 'QF21', 'b21_hs', 'b21_D'), cable('c108', 'QF11', 'b11', 'SW_WC')],
    [cable('c10', 'QF20', 'b20_hs', 'b20_k'), cable('c51', 'QF21', 'HS5', 'HS6')],
    [cable('c81', 'QF7', 'PANEL', 'K_R'), cable('c51', 'QF21', 'HS5', 'HS6')],
  ];
  for (let spacing = 2; spacing <= 40; spacing += 2) for (const pair of entryPairs) {
    const contacts = floor1Contacts({ ...M, CAB: pair }, spacing, { targets: new Set(pair.map(c => c.to)) });
    assert.equal(contacts.length, 0, `Вводы разделённых стопок, разнос ${spacing}:\n${contacts.join('\n')}`);
  }

  // lateral — поперечная координата хода: нужна, когда кабель проходит ту же координату ещё и на другой трассе.
  function pointAt(c, axis, coordinate, spacing, lateral) {
    const points = M.offsetPts(c, spacing);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a[2] < 2400 || [0, 1, 2].some(k => k !== axis && a[k] !== b[k])) continue;
      if (lateral != null && Math.abs(a[1 - axis] - lateral) > 60) continue;
      if (coordinate > Math.min(a[axis], b[axis]) && coordinate < Math.max(a[axis], b[axis])) return a;
    }
    assert.fail(`Нет участка ${cabKey(c)} на оси ${axis} при ${coordinate}`);
  }

  function sameColumn(cabs, axis, coordinate, spacing, lateral) {
    const points = cabs.map(c => pointAt(c, axis, coordinate, spacing, lateral));
    assert.equal(new Set(points.map(p => p[1 - axis])).size, 1,
      `Кабели ${cabs.map(cabKey).join(', ')} должны идти одной полосой`);
    for (let i = 1; i < points.length; i++) assert.ok(points[i - 1][2] > points[i][2],
      `${cabKey(cabs[i - 1])} должен идти выше ${cabKey(cabs[i])}`);
  }

  const kitchen = [cable('c100', 'QF35', 'b35_p', 'b35_s'), cable('c97', 'QF35', 'b35_p', 'IP1'), cable('c94', 'QF35', 'b35_p', 'KS1')];
  const bath = [cable('c109', 'QF11', 'b11', 'WCS2'), cable('c111', 'QF11', 'b11', 'ML')];
  const hallBeam = [cable('c123', 'QF23', 'b23', 'STL'), cable('c25', 'QF21', 'b21_Pa', 'SW_P1'),
    cable('c26', 'QF21', 'b21_P', 'SW_P2'), cable('c124', 'QF23', 'b23', 'SW_P2')];
  // Питание и межэтажный проходной каждой КР холла — одна колонка: проходной сверху, у плиты, питание ниже.
  const feedP = [cable('c38', 'QF21', 'b21_P', M.F2 ? 'U_Hs' : 'RISER'), cable('c23', 'QF21', 'b21_h', 'b21_P')];
  const feed23 = [cable('c125', 'QF23', 'b23', M.F2 ? 'U_Hs' : 'RISER'), cable('c122', 'QF23', 'PANEL', 'b23')];
  const bath2 = M.F2 ? [cable('c161', 'QF10', 'U_V10', 'U_V1'), cable('c162', 'QF10', 'U_V10', 'U_V2')] : [];
  const upstairs = [cable('c129', 'QF28', 'PANEL', M.F2?'U_O28':'RISER'), cable('c131', 'QF30', 'PANEL', M.F2?'U_G30':'RISER'), cable('c115', 'QF12', 'PANEL', 'WM')];
  const ceilAt = (x, y) => M.CEILS.find(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)?.[4];
  for (const spacing of [0, 10, 20, 40]) {
    // Три отвода света от КР b35_p: на её отводе к магистрали (x2650) все три идут одной колонкой; дальше на запад
    // по магистрали — транзит к КР полки и подвес, а споты уходят к себе поперёк магистрали.
    sameColumn(kitchen, 1, 6300, spacing, 2650);
    sameColumn(kitchen.slice(0, 2), 0, 2000, spacing);
    sameColumn(bath, 0, 6000, spacing);
    // Четыре линии идут одной колонкой от КР холла до раннего отвода выключателей.
    for (const at of [5600, 5000, 4500]) sameColumn(hallBeam, 1, at, spacing);
    // Во второй полосе колонка отходит от грани балки к ходу x3800.
    assert.equal(pointAt(hallBeam[0], 1, 5000, spacing, 3780)[0], 3780, 'Колонка вдоль балки должна идти в первой полосе, у грани балки');
    // Колонки питания КР холла идут со стороны холла: от H1 по y5440 и по ходу x4060 к коробкам, мимо угла спуска K1.
    // Вдоль y5440 колонка b23 ближе к оси, чем колонка b21_P: на ходе к коробкам она уходит раньше, к западу.
    // Первый участок вдоль x у этих кабелей — ход y5440 первого этажа; полосы 2–3 дальше допуска lateral от оси.
    for (const [axis, at, lateral] of [[0, 5000], [0, 4500], [1, 5650, 4060]]) {
      sameColumn(feedP, axis, at, spacing, lateral);
      sameColumn(feed23, axis, at, spacing, lateral);
    }
    if (spacing) assert.ok(pointAt(feed23[0], 0, 5000, spacing)[1] < pointAt(feedP[0], 0, 5000, spacing)[1],
      'Колонка питания b23 должна лежать на y5440 ближе к оси, чем колонка b21_P');
    // У H1 кабели к K1 сворачивают на север, а колонки питания идут дальше на запад: кабели к K1 лежат севернее колонок,
    // иначе на повороте они проходят под ними. Пример дефекта — питание розеток кухни, закреплённое южнее колонок.
    if (spacing) assert.ok(pointAt(feedP[0], 0, 5550, spacing)[1] < pointAt(cable('c81', 'QF7', 'PANEL', 'K_R'), 0, 5550, spacing)[1],
      'Колонки питания КР холла должны лежать на y5440 южнее кабелей к K1: у H1 те сворачивают на север');
    if (bath2.length) {
      // До подъёма, над стеной, после спуска и после поворота у северной стены.
      for (const [axis, at] of [[1, 5600], [0, 3600], [1, 5000], [0, 2000]]) sameColumn(bath2, axis, at, spacing);
      // Длинные комнатные ходы и вводы в выключатели/драйверы, а не только счётчик STACKS.
      const pair = (g, from, specs, axis, at) =>
        sameColumn(specs.map(([id, to, label]) => cable(id, g, from, to, label)), axis, at, spacing);
      pair('QF27', 'U_C27', [['c145', 'U_C2'], ['c146', 'U_C3']], 0, 1500);
      pair('QF27', 'U_C27s', [['c144', 'U_C1'], ['c147', 'U_C4'], ['c148', 'U_C5']], 1, 2900);
      pair('QF28', 'U_O28w', [['c149', 'U_O1'], ['c151', 'U_O3']], 1, 1700);
      pair('QF28', 'U_O28e', [['c150', 'U_O2'], ['c167', 'U_Obra']], 1, 1700);
      pair('QF30', 'U_B30n', [['c156', 'U_B4'], ['c155', 'U_B3']], 1, 8900);
      pair('QF31', 'U_B31', [['c178', 'U_Bl'], ['c177', 'U_Bb', 'проходной, ряд 1'],
        ['c184', 'U_Bb', 'проходной, ряд 2'], ['c210', 'U_BL3']], 0, 1500);
      pair('QF31', 'U_B31', [['c176', 'U_Bs', 'проходной, ряд 1'], ['c183', 'U_Bs', 'проходной, ряд 2']], 0, 4000);
      pair('QF31', 'U_B31', [['c234', 'U_Be1DRV'], ['c235', 'U_Be2DRV'], ['c236', 'U_Be3DRV']], 1, 6300);
      pair('QF30', 'U_G30', [['c157', 'U_B5'], ['c158', 'U_G1']], 1, 8300);
      pair('QF31', 'U_G31', [['c164', 'U_G31d'], ['c179', 'U_Gs']], 0, 4200);
      pair('QF11', 'U_V11', [['c181', 'U_Vs'], ['c204', 'U_VL1']], 1, 5600);
      pair('QF11', 'U_V11d', [['c232', 'U_Ve2DRV'], ['c233', 'U_Ve3DRV'], ['c140', 'U_M11']], 0, 4900);
      pair('QF29', 'U_C29d', [['c229', 'U_Ce3DRV'], ['c228', 'U_Ce2DRV']], 0, 2600);
      pair('QF29', 'U_C29t', [['c223', 'U_CT1'], ['c174', 'U_Cb']], 1, 800);
      pair('QF29', 'U_O29', [['c230', 'U_OeDRV'], ['c189', 'U_OL1']], 0, 4900);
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
    assert.ok(width.widthLength <= 1.30, `2 этаж: ширина × длина ${width.widthLength.toFixed(3)} м² вместо не более 1,30`);
    lines.push(`2 этаж: ширина × длина ${width.widthLength.toFixed(3)} м², одной колонкой ${width.stackedLength.toFixed(1)} кабель·м`);
  }

  // range — участок трассы вдоль её оси: предел относится только к нему.
  function peakColumns(R, range) {
    const cuts = [...new Set([...R.iv.values()].flat())].sort((a, b) => a - b);
    let peak = 0;
    for (let i = 1; i < cuts.length; i++) {
      const t = (cuts[i - 1] + cuts[i]) / 2;
      if (range && (t < range[0] || t > range[1])) continue;
      const lanes = [...R.iv].filter(([, v]) => v[0] < t && t < v[1]).map(([id]) => R.lane.get(id));
      peak = Math.max(peak, new Set(lanes).size);
    }
    return peak;
  }

  const limits = [
    // Пределы обновлены для колонок до четырёх кабелей вместо прежних широких стопок по высоте.
    // Холл: кабели прихожей ушли на свою трассу вдоль стены котельной (2026-11-30), пучок — не шире восьми полос.
    ['холл', 1, 5450, 3260, 8],
    ['к кухне от холла', 0, 6420, 3260, 8],
    ['кухонная антресоль', 1, 3455, 3260, 6],
    ['южная магистраль', 1, 4650, 3260, 3],
    ['западная стена', 1, 450, 3260, 4],
    // Трасса в прихожую южнее узла HW: силовые, дальние отводы света, управление с местным светом.
    ['трасса в прихожую', 1, 5680, 3260, 3, [5700, 7826]],
  ];
  for (const [label, axis, lateral, height, limit, range] of limits) {
    const runs = M.RUNS.filter(R => R.ax === axis && R.segs[0].q.a[1 - axis] === lateral && R.segs[0].q.a[2] === height);
    assert.ok(runs.length, `Не найдена трасса: ${label}`);
    const peak = Math.max(...runs.map(R => peakColumns(R, range)));
    assert.ok(peak <= limit, `${label}: ${peak} полос вместо не более ${limit}`);
    lines.push(`${label}: ${peak} полос`);
  }
  lines.push('Не более четырёх кабелей в явных стопках и фактических колонках, смешанные — только с обоснованием; разнос 2–40 мм — OK');
  lines.push(`${M.STACKS.length} стопок: состав, нагрузки по правилу проекта, порядок и зазоры над потолком — OK`);
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkStacks(loadModel(process.argv[2])).lines.join('\n'));
