import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculate } from '../engine/index.js';
import { buildDependencyIndex } from '../engine/dependencies.js';
import { applyOperations } from '../commands/operations.mjs';
import { optimize } from '../commands/optimize.mjs';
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

test('запрет транзита включает грани санузла, зоны высоты света открыты', () => {
  for (const [x,y] of [[5794,3976], [7835,3976], [5794,5276], [7065,5000], [7250,4636]]) {
    assert.ok(base.inWC([x,y,3260]));
    assert.equal(base.inWC([x,y,base.F2]), false);
  }
  assert.equal(base.inWC([7065.1,4636.1,3260]), false);
  assert.equal(base.inWC([5793.9,3976,3260]), false);
  for (const xy of [[5794,4000], [7835,4000], [6000,3976], [6000,5276], [3755,7200], [4900,7826]])
    assert.equal(base.spotHeight(xy), 3215);
  assert.equal(base.spotHeight([6200,4500]), 2450);
  assert.equal(base.spotHeight([4900,7200]), 3240);
  assert.equal(base.spotHeight([8000,6500]), 3300);
  assert.equal(base.spotHeight([6200,4500],2), base.F2 + 2890);
  const method = (x,y,z=3260) => base.SIZING.method([x,y,z],0);
  for (const p of [[5794,6500], [7835,6500], [8000,6500], [6000,5355], [6000,7826], [6000,6500,base.F2]])
    assert.equal(method(...p).t, 1);
  assert.equal(method(6000,6500).t, 0.94);
});

test('отметки и грани берутся по ID после перестановки записей', () => {
  const copy = structuredClone(data);
  copy.ceilings.reverse();
  copy.parameters.reverse();
  copy.groups.reverse();
  copy.rooms.reverse();
  copy.ceilings.find(c=>c.id==='cl06').z += 17;
  copy.walls.find(w=>w.id==='w39').lo[0] += 5;
  const m = calculate(copy);
  assert.equal(m.spotHeight([6200,4500]), 2467);
  assert.equal(m.inWC([7068,5000,3260]), true);
  assert.equal(base.inWC([7068,5000,3260]), false);
  const index = buildDependencyIndex(m);
  assert.ok(index.find('rooms:wc').refs.includes('ceilings:cl06'));
  assert.ok(index.find('walls:w39').dependents.includes('rooms:wc'));
  assert.ok(index.find('parameters:routing').refs.includes('nodes:U_R'));
  assert.ok(index.find('parameters:sizing').refs.includes('groups:QFD3'));
});

test('схема отклоняет потерянные ссылки, повторные группы и неверные диапазоны', () => {
  for (const [key,id,set,reason] of [
    ['rooms','wc',{ceiling:'missing'}, /ceilings:missing/],
    ['rooms','wc',{nicheWall:'missing'}, /walls:missing/],
    ['rooms','boiler',{area:[1,2,1,4]}, /границы/],
    ['parameters','routing',{fanNode:'missing'}, /nodes:missing/],
    ['parameters','routing',{upperLiftRange:[3,1]}, /диапазон/],
    ['parameters','sizing',{smallLoad:['missing']}, /groups:missing/],
    ['parameters','sizing',{separate:['QFD3','QFD3']}, /повторов/],
  ]) {
    const copy = structuredClone(data);
    Object.assign(copy[key].find(r=>r.id===id),set);
    assert.throws(()=>calculate(copy),reason);
  }
});

test('редактор и поиск сохраняют предел автомата и списки исключений по ID', () => {
  const rating = {op:'update',key:'groups',id:'QF34',set:{b:'C25'}};
  const extra = {op:'update',key:'parameters',id:'sizing',set:{separate:['QFD3','QF34']}};
  const old = data.groups.find(r=>r.id==='QF34');
  assert.throws(()=>applyOperations(data,[rating]), /номинал/);
  assert.throws(()=>applyOperations(data,[{op:'remove',key:'groups',id:old.id},
    {op:'group-add',value:{...old,b:'C25'}}]), /номинал/);
  assert.throws(()=>applyOperations(data,[extra]), /нагрева/);
  assert.throws(()=>applyOperations(data,[{...extra,set:{fixed:false}}]), /фиксация/);
  const permitted = applyOperations(data,[{...rating,set:{b:'B10',n:'Проба'}}]);
  assert.equal(calculate(permitted).SIZING.breaker('QF34'),10);
  const result = optimize(base,'plans',undefined,{plans:[rating,extra]});
  assert.equal(result.variants.length,0);
  assert.deepEqual(result.rejected.map(r=>r.rule),['input','input']);
  const copy = structuredClone(data);
  copy.groups.find(r=>r.id==='QF34').b='C25';
  assert.equal(calculate(copy).SIZING.breaker('QF34'),25);
});
