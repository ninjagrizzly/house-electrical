import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculate } from '../engine/index.js';
import { readData } from '../tools/data.mjs';
import { loadModel, readModel, MODEL } from '../tools/model.mjs';

const data = readData();
const original = structuredClone(data);
const base = calculate(data);
const cable = (m, id) => m.CAB_BY_ID.get(id);

test('расчёты не меняют исходные данные и не делят геометрию', () => {
  const next = calculate(data);
  assert.deepEqual(data, original);
  assert.deepEqual(base.data, original);
  assert.notEqual(next.IT.get('PANEL').p, base.IT.get('PANEL').p);
  assert.notEqual(next.data.cables, data.cables);
  const first = base.offsetPts(cable(base, 'c38'), 38);
  const second = next.offsetPts(cable(next, 'c38'), 38);
  assert.equal(base.offsetPts(cable(base, 'c38'), 38), first);
  assert.deepEqual(second, first);
  assert.notEqual(second, first);
  assert.throws(() => { first[0][0]++; }, TypeError);
  assert.throws(() => { first.pop(); }, TypeError);
});

test('имена стопок и подписи точек не задают высоты, шаг яруса и сечения', () => {
  const copy = structuredClone(data);
  for (const s of copy.stacks) s.n = 'Новая подпись ' + s.id;
  for (const it of copy.items) it.lbl = it.id;
  const model = calculate(copy);
  assert.deepEqual(model.byType, base.byType);
  assert.ok(model.SIZING.feedsSocket(model.IT.get('SW_T')));
  assert.equal(model.SIZING.feedsSocket(model.IT.get('U_Ce1DRV')), false);
  for (const c of base.CAB) {
    const same = cable(model, c.id);
    assert.equal(c.s, same.s);
    for (let sp = 0; sp <= 40; sp += 2) assert.deepEqual(base.offsetPts(c, sp), model.offsetPts(same, sp));
  }
});

test('перестановка строк сохраняет ID, членство в стопках и связь с исходным ребром', () => {
  const copy = structuredClone(data);
  copy.cables.push(copy.cables.shift());
  copy.nodes.push({ id: 'S0', p: [1, 2, 3] });
  const model = calculate(copy);
  assert.equal(model.CAB.at(-1).id, copy.cables.at(-1).id);
  assert.deepEqual(model.NP('S0'), [1, 2, 3]);
  assert.equal(cable(model, 'c0').segs.find(q => q.e?.edgeId)?.e.edgeId, 'ed01');
  for (const st of model.STACKS) for (const id of st.ids)
    assert.equal(model.STACKS[model.STK.get(id).s].id, st.id);
});

test('обязательные узлы маршрута принимаются по одному и списком', () => {
  const copy = structuredClone(data);
  const row = copy.cables.find(c => c.id === 'c0');
  // Временный обход специально отличается от кратчайшего пути.
  for (const via of ['KTq', ['KTq', 'RIS'], ['RIS', 'KTq']]) {
    row.o = { via };
    const m = calculate(copy);
    const visited = cable(m, 'c0').segs.flatMap(q => ['KTq', 'RIS'].filter(id => q.b === m.NP(id)));
    assert.deepEqual(visited, [via].flat());
    assert.deepEqual(m.warns, []);
  }
  row.o = { via: ['KT0', 'missing'] };
  assert.throws(() => calculate(copy), /missing/);
});

test('вариант JSON и расчётная часть автономного HTML читаются отдельными путями', t => {
  const dir = mkdtempSync(join(tmpdir(), 'engine-'));
  const json = join(dir, 'variant.json'), html = join(dir, 'page.html');
  writeFileSync(json, JSON.stringify(data));
  writeFileSync(html, readModel(MODEL, { coreOnly: true }));
  t.after(() => { unlinkSync(json); unlinkSync(html); rmdirSync(dir); });
  for (const file of [json, html]) {
    const other = loadModel(file);
    assert.deepEqual({ ...other.byType }, base.byType);
    assert.equal(other.CAB.length, base.CAB.length);
    assert.equal(other.STK.size, base.STK.size);
    assert.deepEqual(structuredClone(other.offsetPts(cable(other, 'c125'), 40)), base.offsetPts(cable(base, 'c125'), 40));
  }
});
