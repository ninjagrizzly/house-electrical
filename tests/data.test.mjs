import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import api from '../engine/data.js';
import { readData, parsePart, serializePart, MODEL_DIR } from '../tools/data.mjs';
import { readReference } from '../tools/reference.mjs';

const { prepareData, validateData, resolveData } = api;
const find = (rows, id) => rows.find(row => row.id === id);
const input = readData();

test('пилот у щита — четыре коробки, привязки и 14 кабелей исходного узла', () => {
  const expected = readReference(), prepared = prepareData(input);
  const boxes = ['b20_h', 'b20_hs', 'b21_h', 'b21_hs'];
  for (const id of boxes) {
    const item = find(prepared.ITEMS, id);
    assert.equal(item.zone, 'hall');
    assert.equal(item.edgeId, 'ed13');
    for (const [key, value] of Object.entries(expected.items[id])) assert.deepEqual(item[key], value, id + '.' + key);
  }
  const cables = prepared.CABLES.filter(c => boxes.includes(c.from) || boxes.includes(c.to));
  assert.equal(cables.length, 14);
  for (const c of cables) {
    const old = expected.cables[c.id];
    assert.deepEqual([c.g, c.from, c.to, c.mode, c.o ?? {}], [old.g, old.from, old.to, old.mode, old.o]);
  }
});

test('оба этажа — геометрия, связи и стопки совпадают с исходным снимком до вычисления шага', () => {
  const d = prepareData(input), ref = readReference();
  for (const [key, value] of Object.entries(ref.building)) assert.deepEqual(d[key], value, key);
  assert.deepEqual(d.NODES, ref.nodes);
  assert.deepEqual(d.EDGES, ref.edges);
  assert.deepEqual(d.LINKS.map(([g, f, t, mode, o]) => [g, f, t, mode, o ?? {}]), ref.links);
  assert.equal(d.ITEMS.length, Object.keys(ref.items).length);
  for (const it of d.ITEMS) for (const [key, value] of Object.entries(ref.items[it.id]))
    assert.deepEqual(it[key], value, it.id + '.' + key);
  assert.equal(d.STACKS.length, ref.stacks.length);
  for (const [i, st] of d.STACKS.entries()) {
    assert.deepEqual(st.cabs, ref.stacks[i].cabs);
    for (const id of st.ids) assert.equal(ref.levels[id].s, i);
  }
  assert.equal(find(d.STACKS, 'st01').minPitch, undefined);
  assert.equal(find(d.STACKS, 'st02').minPitch, 11.5);
  assert.equal(find(d.CABLES, 'c38').lowerLift, 77);
  assert.equal(find(d.CABLES, 'c125').lowerLift, 88);
});

test('перестановка записей, смена подписи и координаты не влияют на ссылки по ID', () => {
  const data = structuredClone(input);
  data.edges.reverse();
  data.cables.reverse();
  data.stacks.reverse();
  find(data.items, 'b20_hs').p[0] = 5100;
  find(data.stacks, 'st03').n = 'Переименованная колонка';
  find(data.cables, 'c38').o.lbl = 'Новая подпись';
  const d = prepareData(data);
  assert.deepEqual(find(d.STACKS, 'st03').ids, ['c38', 'c23']);
  assert.equal(find(d.CABLES, 'c38').lowerLift, 77);
  assert.deepEqual(find(d.ITEMS, 'b20_hs').at, ['HW', 'HWs']);
  assert.equal(find(d.ITEMS, 'b20_hs').p[0], 5100);
  assert.deepEqual(d.EDGES[d.EDGE_IDS.indexOf('ed13')], ['HW', 'HWs']);
  d.ITEMS[0].p[0]++;
  d.STACKS[0].ids.reverse();
  assert.deepEqual(data, d.collections);
  d.collections.nodes[0].p[0]++;
  assert.notDeepEqual(data, d.collections);
});

test('привязка к стене, зависимые координаты, фиксация и цикл', () => {
  const data = structuredClone(input);
  const a = find(data.items, 'b20_hs'), b = find(data.items, 'b21_hs');
  const wall = find(data.walls, 'w04');
  a.bind = { x: { ref: 'walls:w04', field: 'lo.0', offset: -350 } };
  b.bind = { x: { ref: 'items:b20_hs', field: 'p.0', offset: 130 } };
  assert.equal(validateData(data), true);
  wall.lo[0] -= 10;
  const d = prepareData(data);
  assert.equal(find(d.ITEMS, a.id).p[0], 5190);
  assert.equal(find(d.ITEMS, b.id).p[0], 5320);
  assert.equal(find(resolveData(data).items, b.id).p[0], 5320);
  assert.equal(a.p[0], 5200);
  b.fixed = true;
  assert.throws(() => validateData(data), /зафиксированный объект/);
  b.fixed = false;
  a.bind.x = { ref: 'items:b21_hs', field: 'x' };
  assert.throws(() => prepareData(data), /Цикл привязок/);
  a.bind.x = { ref: 'walls:нет', field: 'hi.0' };
  assert.throws(() => validateData(data), /привязки/);
  const previous = structuredClone(input);
  previous.items[0].fixed = true;
  const moved = structuredClone(previous);
  moved.items[0].p[1]++;
  assert.throws(() => validateData(moved, { previous }), /зафиксированный объект/);
});

test('ошибки ссылок и значений не маскируются расчётом', () => {
  for (const [change, error] of [
    [d => d.nodes.push(d.nodes[0]), /Повторный id/],
    [d => d.cables[0].id = '', /Некорректный id/],
    [d => d.items[2].zone = 'нет', /rooms:нет/],
    [d => d.items[2].edgeId = 'нет', /edges:нет/],
    [d => d.items[0].links.push('нет'), /nodes:нет/],
    [d => d.items[1].p[1] = NaN, /координаты/],
    [d => d.groups[0].s = 17, /Неверная группа/],
    [d => d.edges[0].passage = 'нет', /passages:нет/],
    [d => d.edges[0].a = 'нет', /nodes:нет/],
    [d => d.stacks[0].cabs[0] = 'нет', /cables:нет/],
    [d => d.stacks[0].cabs[0] = d.stacks[1].cabs[0], /нескольких стопках/],
    [d => d.cables[0].g = 'нет', /groups:нет/],
    [d => d.cables[0].g = 'QF21', /не подключена/],
    [d => d.cables[0].to = 'нет', /items:нет/],
    [d => d.cables[0].o = { via: ['H1', 'нет'] }, /nodes:нет/],
    [d => d.drivers[0].point = 'нет', /items:нет/],
    [d => d.walls[0].lo[1] = 1, /границы/],
  ]) {
    const data = structuredClone(input);
    change(data);
    assert.throws(() => validateData(data), error, String(change));
    assert.throws(() => prepareData(data), error, String(change));
  }
});

test('каждой вторичной LED-точке соответствует свой выход питания драйвера', () => {
  for (const [change, error] of [
    [d => d.drivers[0].driver = 'U_C29', /выход питания драйвера U_C29/],
    [d => d.drivers[0].driver = 'U_Ce2', /выход питания драйвера U_Ce2/],
    [d => d.drivers[0].point = 'U_C29', /неверная LED-точка/],
    [d => d.drivers.push({ ...d.drivers[0], id: 'copy' }), /повторная связь LED-точки/],
    [d => d.drivers[1].point = d.drivers[0].point, /повторная связь LED-точки/],
    [d => d.drivers[1].driver = d.drivers[0].driver, /повторная связь драйвера/],
    [d => d.drivers.shift(), /Нет драйвера LED-точки U_Ce1/],
    [d => d.cables.push({ id: 'bad', g: 'QF29', from: 'U_C29d', to: 'U_Ce1', mode: 'c' }), /вторичной LED-точке/],
  ]) {
    const data = structuredClone(input);
    change(data);
    assert.throws(() => validateData(data), error);
    assert.throws(() => prepareData(data), error);
  }
});

test('только JSON из указанной коллекции, без исполнения посторонних выражений', () => {
  for (const [key, rows] of Object.entries(input)) {
    const text = readFileSync(join(MODEL_DIR, key + '.js'), 'utf8');
    assert.equal(serializePart(key, rows), text);
    assert.deepEqual(parsePart(key, text), rows);
  }
  for (const invalid of ['houseData("items", []); extra()', 'houseData("items", [foo()]);', 'houseData("nodes", []);',
    'houseData("items", [{"id":"a","__proto__":{}}]);'])
    assert.throws(() => parsePart('items', invalid));
  assert.throws(() => serializePart('items', [{ id: 'bad', p: [Infinity] }]), /число/);
  assert.doesNotMatch(serializePart('items', [{ id: 'text', note: '</script>' }]), /<\/script>/);
});

test('страница получает те же данные в обратном порядке загрузки коллекций', () => {
  const window = {};
  const sandbox = { window, structuredClone };
  runInNewContext(readFileSync(new URL('../engine/data.js', import.meta.url), 'utf8'), sandbox);
  for (const key of Object.keys(input).reverse()) runInNewContext(serializePart(key, input[key]), window);
  const d = window.HouseDataApi.prepareData(window.houseCollections);
  assert.deepEqual(d.collections, input);
  assert.throws(() => window.houseData('items', []), /Повторная коллекция/);
});
