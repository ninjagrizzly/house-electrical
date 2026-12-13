import test from 'node:test';
import assert from 'node:assert/strict';
import { preview } from '../commands/edit.mjs';
import { cabKey, loadModel } from '../tools/model.mjs';
import { checkStacks } from '../tools/check-stacks.mjs';
import { checkHallStack } from '../tools/check-hall-stack.mjs';
import { checkK1 } from '../tools/check-k1.mjs';
import { checkFloor1 } from '../tools/check-floor1.mjs';
import { checkFloor1Audit, floor1Pairs, knownContact } from '../tools/check-floor1-audit.mjs';
import { boxTransit, checkCeilingBoxes } from '../tools/check-boxes.mjs';
import { checkVerticals, knownVertical, verticalsOffWalls } from '../tools/check-verticals.mjs';

test('одинаковые подписи обоих рядов проходных не меняют маршруты, стопки и коллизии', () => {
  const before = loadModel();
  const rename = (id, source) => ({
    op: 'update', key: 'cables', id,
    set: { o: { ...before.CAB_BY_ID.get(id).o, lbl: before.CAB_BY_ID.get(source).o.lbl } },
  });
  const { after, report } = preview(before, [rename('c183', 'c176'), rename('c184', 'c177')]);
  assert.ok(report.ok, JSON.stringify(report.validation.errors));
  assert.ok(report.validation.checks.includes('stacks'));
  assert.deepEqual(report.diff.routes, []);
  assert.deepEqual(report.diff.conflicts, { added: [], removed: [] });
  assert.equal(report.diff.buyM.delta, 0);
  assert.equal(report.diff.lengthMm.delta, 0);
  for (const [a, b] of [['c176', 'c183'], ['c177', 'c184']]) {
    assert.equal(cabKey(after.CAB_BY_ID.get(a)), cabKey(after.CAB_BY_ID.get(b)));
    assert.deepEqual(after.STK.get(a), before.STK.get(a));
    assert.deepEqual(after.STK.get(b), before.STK.get(b));
  }
  checkHallStack(after, before);
  checkK1(after, before);
});

test('проверка стопки не подставляет кабель по подписи вместо отсутствующего или повторного ID', () => {
  const model = loadModel();
  const stack = model.STACKS.find(s => s.id === 'st36');
  const row = stack.ids.indexOf('c183');
  assert.ok(row >= 0);
  stack.ids[row] = 'missing';
  assert.throws(() => checkStacks(model), /Не найден кабель с ID missing/);
  stack.ids[row] = 'c176';
  assert.throws(() => checkStacks(model), /включён в две стопки/);
  stack.ids.splice(row, 1);
  assert.throws(() => checkStacks(model), /Состав стопок расходится/);
});

// Сохраняем геометрию и подпись, добавляем второй кабель с собственным ID.
// Так совпадение в отчёте не зависит от выбора новых полос при перерасчёте.
function duplicate(model, id) {
  const source = model.CAB_BY_ID.get(id);
  const copy = { ...source, id: id + 'copy' };
  model.CAB.push(copy);
  model.CAB_BY_ID.set(copy.id, copy);
  const points = model.offsetPts;
  model.offsetPts = (c, spacing) => points(c === copy ? source : c, spacing);
  return copy;
}

test('контакт у HW и транзит учитывают обе линии, исключение остаётся только у исходной', () => {
  const model = loadModel();
  const entry = model.CAB_BY_ID.get('c2'), hob = model.CAB_BY_ID.get('c85');
  const copy = duplicate(model, entry.id);
  assert.equal(cabKey(copy), cabKey(entry));
  assert.ok(knownContact(model, hob, entry));
  assert.equal(knownContact(model, hob, copy), undefined);
  assert.equal(knownContact(model, { ...entry, to: 'b20_pr' }, hob), undefined);
  const { pairs } = floor1Pairs(model, { ids: true });
  assert.ok(pairs.has('c2 / c85'));
  assert.ok(pairs.has('c2copy / c85'));
  const transit = boxTransit(model, { ids: true }).get('b21_HE');
  assert.ok(transit.has(entry.id) && transit.has(copy.id));
  assert.throws(() => checkFloor1Audit(model), /c2copy \/ c85/);
  // Исключаем наложение копии на сам оригинал. Проверка отводов покажет
  // именно встречу с варочной, даже при ограничении вывода первыми 12 строками.
  model.CAB = model.CAB.filter(c => c !== entry);
  model.CAB_BY_ID.delete(entry.id);
  assert.throws(() => checkCeilingBoxes(model), /c2copy \/ c85|c85 \/ c2copy/);
});

test('исключение вертикали спальни проверяет и ID, и фактическое подключение', () => {
  const model = loadModel();
  const bedroom = model.CAB_BY_ID.get('c153');
  const copy = duplicate(model, bedroom.id);
  assert.ok(knownVertical(model, bedroom));
  assert.equal(knownVertical(model, copy), undefined);
  assert.equal(knownVertical(model, { ...bedroom, from: 'U_B30n' }), undefined);
  const gaps = verticalsOffWalls(model, { ids: true });
  assert.deepEqual(gaps.map(v => v.id), ['c153', 'c153copy']);
  assert.equal(gaps[0].key, gaps[1].key);
  const result = checkVerticals(model);
  assert.equal(result.failed, true);
  assert.equal(result.lines.filter(line => line.startsWith('✗ Вертикаль не у стены')).length, 1);
});

test('описание известного кабеля не меняет его ID, другой кабель не наследует право идти в полу', () => {
  const model = loadModel();
  for (const id of ['c153', 'c2', 'c85']) model.CAB_BY_ID.get(id).o.lbl = 'Метка / кабеля: тест';
  checkFloor1Audit(model);
  checkCeilingBoxes(model);
  assert.equal(checkVerticals(model).failed, false);
  checkFloor1(model);
  duplicate(model, 'c85');
  assert.throws(() => checkFloor1(model), /Пол вне острова: QFD3 PANEL→K_V/);
});

test('подпись «драйвер» не освобождает розетку K_V от проверки автомата', () => {
  const model = loadModel();
  for (const lbl of ['Розетка', 'Пробная розетка · драйвер']) {
    const { report } = preview(model, { op: 'update', key: 'items', id: 'K_V', set: { k: 'sock', lbl } },
      { mode: 'local', details: false });
    assert.equal(report.ok, false);
    const error = report.validation.errors.find(e => e.id === 'sections');
    assert.ok(error);
    assert.match(error.lines.join('\n'), /K_V: розетка на линии АВДТ C25 больше 16 А/);
  }
});
