import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStacks } from '../tools/check-stacks.mjs';
import { upperCeiling } from '../tools/ceiling.mjs';
import { checkFloor2Plan, floor2Structure } from '../tools/check-floor2.mjs';
import { loadModel } from '../tools/model.mjs';
import { preview } from '../commands/edit.mjs';

test('назначение контрольной точки проверяется и по ID комнаты, и по плану', () => {
  for(const id of ['U_B1','U_V1','U_G1','U_M1']){
    const m=loadModel();
    m.IT.get(id).zone='hall2';
    assert.throws(()=>checkFloor2Plan(m),/неверная привязка к помещению/);
  }
});

test('высота потолка учитывает короткие зоны между концами и прежний минимум', () => {
  const m = { F2: 3650, U_CEILS: [[0, 0, 100, 100, 6400], [32, 32, 35, 35, 6520], [33, 33, 34, 34, 6530]] };
  assert.equal(upperCeiling(m, [0, 33], [100, 33]), 6530);
  assert.equal(upperCeiling(m, [33, 100], [33, 0]), 6530);
  assert.equal(upperCeiling(m, [35, 0], [35, 100]), 6520);
  assert.equal(upperCeiling(m, [0, 36], [100, 36]), 6500);
  assert.equal(upperCeiling(m, [0, 33], [30, 33]), 6500);
  assert.equal(upperCeiling(m, [-100, -20], [0, -20]), 6500);
  assert.equal(upperCeiling({ F2: 3700 }, [0, 0], [100, 0]), 6550);
});

test('проверка использует фактический разнос и максимум на всём отрезке', () => {
  const c = { id: 'test', type: 'probe', floor: 2 };
  const m = {
    F2: 3650, CAB: [c], OD: { probe: 13 }, U_WALLS: [], U_WINDOWS: [],
    U_CEILS: [[32, 35, 35, 37, 6520]],
    offsetPts: (_, sp) => [[0, sp, 6526], [100, sp, 6526]],
  };
  for (let sp = 0; sp <= 40; sp += 2) {
    const errors = floor2Structure(m, sp);
    assert.equal(errors.length, sp === 36 ? 1 : 0);
    if (errors.length) assert.match(errors[0], /под потолок 6520/);
  }
});

test('зазор до поднятого потолка проверяется до физического касания', () => {
  const m = loadModel();
  m.U_CEILS[0][4] = 6505;
  assert.deepEqual(floor2Structure(m,20),[]);
  assert.throws(() => checkStacks(m), /c227.*зазор над потолком 7\.5 мм/);
});

test('отсутствие поправки lift не отменяет контроль зазора в стопке', () => {
  const {report}=preview(loadModel(),[
    {op:'move',key:'ceilings',id:'cl08',z:6506},
    ...['U_CL1','U_CL2','U_CL3','U_CL4','U_CT1','U_CT2'].map(id => ({op:'move',id,z:6506})),
    {op:'update',key:'stacks',id:'st44',unset:['lift']},
  ]);
  assert.equal(report.ok,false);
  const failure=report.validation.errors.find(e=>e.id==='stacks');
  assert.match(failure.lines.join('\\n'),/c227.*зазор над потолком 6\.5 мм/);
});

test('подъём потолка детской вместе со светильниками оставляет c227 ниже потолка', () => {
  const m = loadModel();
  const operations = [
    { op: 'move', key: 'ceilings', id: 'cl08', z: 6525 },
    ...['U_CL1','U_CL2','U_CL3','U_CL4','U_CT1','U_CT2'].map(id => ({ op: 'move', id, z: 6525 })),
  ];
  const { after, report } = preview(m, operations);
  assert.equal(report.ok, false);
  const failure = report.validation.errors.find(e => e.id === 'floor2');
  assert.ok(failure, 'Дефект обязан поймать и этап проверок второго этажа');
  assert.match(failure.lines.join('\n'), /под потолок 6525 мм \(c227, ось 6518 мм\)/);
  for (let sp = 0; sp <= 40; sp += 2) {
    assert.ok(floor2Structure(after, sp).some(line => line.includes('c227')), 'разнос ' + sp);
  }
  assert.deepEqual(floor2Structure(m, 20), []);
});
