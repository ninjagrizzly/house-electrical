// КР нужна в точке разветвления: два конца одного кабеля не требуют соединения.
// КР первого этажа переносятся на потолок, на ось магистрали (решение Никиты 2026-10-25, уточнение 2026-11-29:
// без люков, соединения неразъёмные). Перенесённые коробки не должны вернуться на стены, а их отводы — задеть соседей.
import assert from 'node:assert/strict';
import { loadModel } from './model.mjs';
import { isMain } from './check-cli.mjs';
import { floor1Contacts } from './check-floor1.mjs';

// Ещё на стенах: перенос требует пересборки стопки у балки и узла K1 (см. журнал за 2026-11-29).
// При переносе коробки убрать её из списка — тогда правило начнёт защищать и её.
export const WALL_BOXES_PENDING = ['b21_P', 'b23', 'b21_HE', 'b20_k', 'b34_k', 'b35_k'];
// Прежний контакт, существовавший до переноса: шаг стопки 11 мм против суммы радиусов 3×2,5 и 3×6 — 11,6 мм.
const LEGACY_CONTACTS = new Set(['QF20 b20_h→s20_pr / QFD3 PANEL→K_V']);

export function checkCeilingBoxes(M) {
  const floor1 = M.ITEMS.filter(i => i.k === 'box' && i.floor !== 2);
  const ceilAt = (x, y) => M.CEILS.find(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)?.[4];
  const pending = new Set(WALL_BOXES_PENDING);
  const unknown = WALL_BOXES_PENDING.filter(id => !floor1.some(b => b.id === id));
  assert.equal(unknown.length, 0, 'В списке непереносённых КР нет такой коробки: ' + unknown.join(', '));
  const ceiling = floor1.filter(b => !pending.has(b.id));
  for (const b of ceiling) {
    const z = ceilAt(b.p[0], b.p[1]);
    assert.ok(b.f === 'D', `КР ${b.id} должна стоять на потолке (f:'D'), а не на стене`);
    assert.ok(b.p[2] <= 3350 && (z == null || b.p[2] >= z + 30), `КР ${b.id}: отметка ${b.p[2]} не между потолком ${z} и плитой`);
  }
  for (const id of WALL_BOXES_PENDING) assert.notEqual(M.IT.get(id).f, 'D', `КР ${id} уже на потолке: убрать её из WALL_BOXES_PENDING`);
  // Отводы от потолочных КР к точкам — целиком против всех соседей по наружным диаметрам, при всех ненулевых разносах.
  const moved = new Set(ceiling.map(b => b.id));
  const targets = new Set(M.CAB.filter(c => moved.has(c.from) && c.floor !== 2 && M.IT.get(c.to).k !== 'box').map(c => c.to));
  const bad = new Set();
  for (let spacing = 2; spacing <= 40; spacing += 2) for (const line of floor1Contacts(M, spacing, { targets })) {
    if (!LEGACY_CONTACTS.has(line.split(': ')[0])) bad.add(`разнос ${spacing}: ${line}`);
  }
  assert.equal(bad.size, 0, 'Отводы потолочных КР задевают соседей:\n' + [...bad].slice(0, 12).join('\n'));
  return { ceiling: ceiling.length, pending: WALL_BOXES_PENDING.length, offshoots: targets.size };
}

export function checkBoxes(M) {
  const boxes = M.ITEMS.filter(i => i.k === 'box');
  const redundant = boxes.filter(b => M.CAB.filter(c => c.from === b.id || c.to === b.id).length < 3);
  assert.equal(redundant.length, 0, 'КР без разветвления: ' + redundant.map(b => `${b.id} (${b.lbl})`).join(', '));
  const lines = [`Все ${boxes.length} КР на обоих этажах имеют не меньше трёх кабелей — OK`];
  // Старые версии без потолочных КР (git:<ревизия> до переноса) этим правилом не проверяются.
  if (M.IT.get('b20_h')?.f === 'D') {
    const r = checkCeilingBoxes(M);
    lines.push(`1 этаж: ${r.ceiling} КР на потолке, ${r.pending} ещё на стенах; ${r.offshoots} отводов потолочных КР без контактов с соседями при 2–40 мм — OK`);
  }
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkBoxes(loadModel(process.argv[2])).lines.join('\n'));
