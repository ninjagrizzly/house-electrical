// Проверка нарисованной кухонной стопки, включая порядок кабелей после поворота.
// node tools/check-kitchen-stack.mjs [html | git:<ревизия>]
import assert from 'node:assert/strict';
import { loadModel } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function checkKitchenStack(M) {
  const lines = [];
  const cables = [
    ['QF13', 'PANEL', 'K_P'],
    ['QF34', 'b34_k', 'K_F3'],
    ['QF4', 'PANEL', 'K_H'],
  ].map(([g, from, to]) => {
    const c = M.CAB.find(c => c.g === g && c.from === from && c.to === to);
    assert.ok(c, `Не найден кабель ${g} ${from}→${to}`);
    return c;
  });

  function section(c, axis, coordinate, spacing) {
    const points = M.offsetPts(c, spacing);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a[2] < 2690 || [0, 1, 2].some(k => k !== axis && a[k] !== b[k])) continue;
      if (coordinate > Math.min(a[axis], b[axis]) && coordinate < Math.max(a[axis], b[axis])) return a;
    }
    assert.fail(`Нет потолочного участка ${c.g} ${c.from}→${c.to} на оси ${axis} при ${coordinate}`);
  }

  function checkSection(cabs, axis, coordinate, spacing) {
    const points = cabs.map(c => section(c, axis, coordinate, spacing));
    const lateral = 1 - axis;
    assert.equal(new Set(points.map(p => p[lateral])).size, 1,
      `Кухонные кабели должны занимать одну полосу: разнос ${spacing}, сечение ${coordinate}`);
    for (let i = 1; i < points.length; i++) {
      const fixedPitch = M.STACKS[M.STK.get(cabs[i].id).s].dz != null;
      assert.ok(spacing === 0 && !fixedPitch ? points[i - 1][2] === points[i][2] : points[i - 1][2] > points[i][2],
        `Сверху должен идти более дальний кабель: ${cabs[i - 1].g} перед ${cabs[i].g}`);
    }
    assert.ok(points.every(p => p[2] >= 2870 && p[2] <= 3050), 'Стопка должна оставаться над потолком колонны');
  }

  for (const spacing of [0, 10, 20, 40]) {
    // До и после возврата веера K1 к стене (сам угол при y=7000 не является прямым сечением),
    // затем до и после отвода к СВЧ/духовке, к северной стене и после поворота вдоль неё.
    for (const y of [6800, 7200, 8000, 8170]) checkSection(cables, 1, y, spacing);
    checkSection(cables.slice(0, 2), 1, 8600, spacing);
    checkSection(cables.slice(0, 2), 0, 3100, spacing);
  }
  lines.push('Кухонная стопка: одна полоса, порядок QF13 → QF34 → QF4; разносы 0, 10, 20, 40 мм — OK');
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkKitchenStack(loadModel(process.argv[2])).lines.join('\n'));
