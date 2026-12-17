// КР нужна в точке разветвления: два конца одного кабеля не требуют соединения.
// КР первого этажа переносятся на потолок (решение Никиты 2026-10-25, уточнение 2026-11-29: без люков, соединения
// неразъёмные). Перенесённые коробки не должны вернуться на стены, а их отводы — задеть соседей.
// Потолочная КР стоит в стороне от общей трассы: в корпус заходят только её кабели (решение Никиты 2026-11-30).
// В коробке не больше кабелей, чем в ней можно аккуратно опрессовать (замечание Никиты 2026-12-11).
import assert from 'node:assert/strict';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';
import { floor1Contacts } from './check-floor1.mjs';

import summary from '../engine/summary.js';
import { WALL_BOXES_PENDING, TRANSIT_BOXES_PENDING, CAPACITY_BOXES_PENDING, LEGACY_CONTACTS, contactException } from './exceptions.mjs';
export { WALL_BOXES_PENDING, TRANSIT_BOXES_PENDING, CAPACITY_BOXES_PENDING, LEGACY_CONTACTS };

export const { boxCapacity } = summary;
export const boxTransit = (model, { ids = false } = {}) => summary.boxTransits(model, ids ? undefined : cabKey);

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
  for (let spacing = 2; spacing <= 40; spacing += 2) for (const h of floor1Contacts(M, spacing, { targets, detail: true })) {
    if (!LEGACY_CONTACTS.has(contactException(M, h.a, h.b))) bad.add(`разнос ${spacing}: ${h.text} (${h.a.id} / ${h.b.id})`);
  }
  assert.equal(bad.size, 0, 'Отводы потолочных КР задевают соседей:\n' + [...bad].slice(0, 12).join('\n'));
  return { ceiling: ceiling.length, pending: WALL_BOXES_PENDING.length, offshoots: targets.size };
}

export function checkBoxTransit(M) {
  const found = boxTransit(M, { ids: true }), pending = new Set(TRANSIT_BOXES_PENDING);
  const labels = new Map(M.CAB.map(c => [c.id, `${cabKey(c)} (${c.id})`]));
  const unknown = TRANSIT_BOXES_PENDING.filter(id => !found.has(id));
  assert.equal(unknown.length, 0, 'В списке КР с транзитом нет такой потолочной коробки: ' + unknown.join(', '));
  const bad = [...found].filter(([id, cabs]) => cabs.size && !pending.has(id));
  assert.equal(bad.length, 0, 'Сквозь корпус КР проходят чужие кабели — вынести коробку в сторону от трассы:\n'
    + bad.map(([id, cabs]) => `${id} (${M.IT.get(id).lbl}): ${[...cabs].slice(0, 6).map(cid => labels.get(cid)).join('; ')}${cabs.size > 6 ? `; … всего ${cabs.size}` : ''}`).join('\n'));
  const clean = TRANSIT_BOXES_PENDING.filter(id => !found.get(id).size);
  assert.equal(clean.length, 0, 'Сквозь корпус КР чужие кабели больше не идут: убрать из TRANSIT_BOXES_PENDING — ' + clean.join(', '));
  return { clear: found.size - pending.size, pending: pending.size };
}

export function checkBoxCapacity(M) {
  const boxes = M.ITEMS.filter(i => i.k === 'box'), pending = new Set(CAPACITY_BOXES_PENDING);
  const unknown = CAPACITY_BOXES_PENDING.filter(id => !boxes.some(b => b.id === id));
  assert.equal(unknown.length, 0, 'В списке переполненных КР нет такой коробки: ' + unknown.join(', '));
  const load = new Map([...summary.boxLoads(M)].map(([id, cabs]) => [id, { n: cabs.length, max: boxCapacity(cabs) }]));
  const over = boxes.filter(b => load.get(b.id).n > load.get(b.id).max);
  const bad = over.filter(b => !pending.has(b.id));
  assert.equal(bad.length, 0, 'В КР больше кабелей, чем в ней можно опрессовать, — разделить коробку:\n'
    + bad.map(b => `${b.id} (${b.lbl}): ${load.get(b.id).n} кабелей при вместимости ${load.get(b.id).max}`).join('\n'));
  const clean = CAPACITY_BOXES_PENDING.filter(id => !over.some(b => b.id === id));
  assert.equal(clean.length, 0, 'КР уже в пределах вместимости: убрать из CAPACITY_BOXES_PENDING — ' + clean.join(', '));
  return { ok: boxes.length - over.length, pending: over.length };
}

export function checkBoxes(M) {
  const boxes = M.ITEMS.filter(i => i.k === 'box');
  const redundant = boxes.filter(b => M.CAB.filter(c => c.from === b.id || c.to === b.id).length < 3);
  assert.equal(redundant.length, 0, 'КР без разветвления: ' + redundant.map(b => `${b.id} (${b.lbl})`).join(', '));
  const lines = [`Все ${boxes.length} КР на обоих этажах имеют не меньше трёх кабелей — OK`];
  // Состав коробок проверяется до геометрии: лишний кабель обычно ещё и задевает соседей, а причина — в составе.
  // Версии до разделения КР света кухни (b35_p) этим правилом не проверяются.
  const capacity = M.IT.get('b35_p') ? checkBoxCapacity(M) : null;
  // Старые версии без потолочных КР (git:<ревизия> до переноса) этим правилом не проверяются.
  if (M.IT.get('b20_h')?.f === 'D') {
    const r = checkCeilingBoxes(M);
    lines.push(`1 этаж: ${r.ceiling} КР на потолке, ${r.pending} ещё на стенах; ${r.offshoots} отводов потолочных КР без контактов с соседями при 2–40 мм — OK`);
  }
  // Версии до общего расчёта корпуса (boxHulls) этим правилом не проверяются.
  if (M.boxHulls) {
    const t = checkBoxTransit(M);
    lines.push(`Потолочные КР в стороне от трассы: ${t.clear} без чужих кабелей в корпусе при 0–40 мм; ${t.pending} ещё на оси магистрали с транзитом — OK`);
  }
  if (capacity) lines.push(`Вместимость КР: ${capacity.ok} в пределах (свет 1,5 мм² — до 5 кабелей, с жилами 2,5 мм² и толще — до 4); ${capacity.pending} ещё переполнены — OK`);
  return { lines };
}

if (isMain(import.meta.url)) console.log(checkBoxes(loadModel(process.argv[2])).lines.join('\n'));
