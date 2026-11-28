// Коллизии отвода QF21 к HS5 со всеми кабелями в 3D, включая толщину рисунка.
// node tools/check-hall-stack.mjs [html | git:<ревизия>] [базовая версия для проверки неизменности остальных кабелей]
import assert from 'node:assert/strict';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function checkHallStack(M, baseline = null) {
  const lines = [];
  const isSpot = c => c.g === 'QF21' && c.from === 'b21_HE' && c.to === 'HS5';
  const spot = M.CAB.find(isSpot);
  assert.ok(spot, 'Не найден отвод b21_HE → HS5');
  const oldCables = baseline && new Map(baseline.CAB.map(c => [cabKey(c), c]));
  if (baseline) assert.equal(M.CAB.length, baseline.CAB.length, 'Изменилось число кабелей');

  function segments(points) {
    return points.slice(1).map((b, i) => ({ a: points[i], b })).filter(s => {
      const axes = [0, 1, 2].filter(k => Math.abs(s.a[k] - s.b[k]) > 0.01);
      assert.ok(axes.length <= 1, 'Для проверки расстояния нужны осевые участки');
      return axes.length;
    });
  }
  // Для осевых отрезков расстояние между их ограничивающими параллелепипедами равно расстоянию между осями.
  const distance = (s, t) => Math.hypot(...[0, 1, 2].map(k => Math.max(0,
    Math.min(s.a[k], s.b[k]) - Math.max(t.a[k], t.b[k]),
    Math.min(t.a[k], t.b[k]) - Math.max(s.a[k], s.b[k]))));
  // Радиусы рисунка в миллиметрах — как в secR, а не диаметры кабеля из журнала закупки.
  const radius = c => c.s >= 6 ? 8.5 : c.s >= 2.5 ? 6.5 : 5.5;
  const spacings = [20, 10, 40, 0, ...Array.from({ length: 20 }, (_, i) => (i + 1) * 2).filter(x => ![10, 20, 40].includes(x))];
  for (const spacing of spacings) {
    const points = new Map(M.CAB.map(c => [c.id, M.offsetPts(c, spacing)]));
    const target = segments(points.get(spot.id));
    if (spacing > 0) {
      const collisions = [];
      for (const c of M.CAB) {
        if (c === spot) continue;
        const min = Math.min(...target.flatMap(s => segments(points.get(c.id)).map(t => distance(s, t))));
        // Малый разнос намеренно сжимает рисунок; даже при нём оси не должны пересекаться.
        const required = Math.min(spacing, radius(spot) + radius(c));
        if (min < required - 0.01) collisions.push(`${cabKey(c)}: ${min.toFixed(1)} мм, нужно ${required} мм`);
      }
      assert.equal(collisions.length, 0, `HS5, разнос ${spacing}:\n${collisions.join('\n')}`);
    }
    for (const { a, b } of target) {
      if (a[2] !== b[2]) continue;
      const ceiling = M.CEILS.find(([x0, y0, x1, y1]) =>
        (a[0] + b[0]) / 2 >= x0 && (a[0] + b[0]) / 2 <= x1 && (a[1] + b[1]) / 2 >= y0 && (a[1] + b[1]) / 2 <= y1)?.[4];
      assert.ok(ceiling == null || a[2] - radius(spot) >= ceiling, 'Отвод к HS5 проходит под потолком');
      assert.ok(a[2] + radius(spot) <= 3350, 'Отвод к HS5 заходит в плиту');
    }
    if (!baseline) continue;
    for (const c of M.CAB) {
      const old = oldCables.get(cabKey(c));
      assert.ok(old, `Новый кабель: ${cabKey(c)}`);
      if (isSpot(c)) continue;
      assert.equal(JSON.stringify(points.get(c.id)), JSON.stringify(baseline.offsetPts(old, spacing)),
        `Изменена геометрия соседнего кабеля ${cabKey(c)}, разнос ${spacing}`);
      assert.equal(JSON.stringify([c.type, c.len, c.buy, c.walls]), JSON.stringify([old.type, old.len, old.buy, old.walls]),
        `Изменён расчёт соседнего кабеля ${cabKey(c)}`);
    }
  }
  lines.push('Отвод QF21 к HS5: коллизий в 3D нет, зазор над потолком и до плиты соблюдён; все положения разноса 0–40 мм — OK');
  if (baseline) lines.push(`Остальные ${M.CAB.length - 1} кабелей: геометрия, длины, закупка и проходы без изменений`);
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkHallStack(loadModel(process.argv[2]), process.argv[3] ? loadModel(process.argv[3]) : null).lines.join('\n'));
