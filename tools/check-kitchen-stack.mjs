// Проверка нарисованной кухонной стопки, включая порядок кабелей после поворота.
// node tools/check-kitchen-stack.mjs [html | git:<ревизия>]
import assert from 'node:assert/strict';
import { loadModel } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function checkKitchenStack(M) {
  const lines = [];
  const find = ([g, from, to]) => {
    const c = M.CAB.find(c => c.g === g && c.from === from && c.to === to);
    assert.ok(c, `Не найден кабель ${g} ${from}→${to}`);
    return c;
  };
  const cables = [
    ['QF13', 'PANEL', 'K_P'],
    ['QF34', 'b34_k', 'K_F3'],
    ['QF4', 'PANEL', 'K_H'],
  ].map(find);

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
    // По потолку, как остальные магистрали: над ГКЛ кухни +3170 с запасом 10 мм и радиусом рисунка, под плитой +3350.
    assert.ok(points.every(p => p[2] - 5.5 >= 3170 + 10 && p[2] + 5.5 <= 3350), 'Стопка антресоли должна идти по потолку, над ГКЛ кухни и под плитой');
  }

  for (const spacing of [0, 10, 20, 40]) {
    // Сразу за коробками антресоли и дальше по ней, затем до и после отвода к СВЧ/духовке,
    // к северной стене и после поворота вдоль неё.
    for (const y of [6800, 7200, 8000, 8170]) checkSection(cables, 1, y, spacing);
    checkSection(cables.slice(0, 2), 1, 8600, spacing);
    checkSection(cables.slice(0, 2), 0, 3100, spacing);
  }

  // Магистраль антресоли идёт вдоль балки одним прямым ходом: от подъёма после гильз K1 (или от КР)
  // до спуска к технике либо до поворота у северной стены. Прежний местный вынос полос с возвратом
  // к стене давал у каждого кабеля колено при y≈7000. descends — спуск прямо из этого хода.
  const trunk = [
    { key: ['QF4', 'PANEL', 'K_H'], descends: true },
    { key: ['QF32', 'PANEL', 'K_D'], descends: true },
    { key: ['QF33', 'PANEL', 'K_M'], descends: true },
    { key: ['QF13', 'PANEL', 'K_P'] },
    { key: ['QF34', 'b34_k', 'K_F3'] },
  ].map(t => ({ ...t, c: find(t.key) }));
  for (let spacing = 0; spacing <= 40; spacing += 2) for (const { c, descends } of trunk) {
    const name = `${c.g} ${c.from}→${c.to}, разнос ${spacing}`;
    const points = M.offsetPts(c, spacing);
    // Ходы вдоль балки между потолком колонны (+2870) и плитой (+3350), с кухонной стороны грани x3455.
    const runs = points.slice(1).map((b, i) => [points[i], b]).filter(([a, b]) =>
      a[1] !== b[1] && a[0] === b[0] && a[2] === b[2] && a[0] <= 3455 && a[0] >= 3200 && a[2] >= 2870 && a[2] < 3350);
    assert.equal(runs.length, 1, `Колено на антресоли: ${name} — ${runs.length} хода вдоль балки на x ${runs.map(r => r[0][0]).join(' и ')}`);
    // Магистраль лежит по потолку (под плитой, выше ГКЛ кухни +3170), а не на боковой грани балки ниже уровня потолка.
    const z = runs[0][0][2], r = M.OD[c.type] / 2;
    assert.ok(z - r >= 3170 + 10 && z + r <= 3350, `Магистраль антресоли идёт по балке ниже потолка: ${name}, отметка ${z}`);
    if (!descends) continue;
    const [top, end] = points.slice(-2);
    assert.ok(runs[0][1].every((v, k) => v === top[k]) && top[0] === end[0] && top[1] === end[1] && top[2] > end[2],
      `Колено перед спуском к технике: ${name}`);
  }
  lines.push('Кухонная стопка: одна полоса, порядок QF13 → QF34 → QF4; разносы 0, 10, 20, 40 мм — OK');
  lines.push('Магистраль антресоли: по потолку над ГКЛ кухни, один прямой ход вдоль балки до спуска или северной стены, без колена; разнос 0–40 мм — OK');
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkKitchenStack(loadModel(process.argv[2])).lines.join('\n'));
