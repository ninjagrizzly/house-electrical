import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../engine/index.js';
import {loadModel} from '../tools/model.mjs';
import {buildDependencyIndex} from '../commands/dependencies.mjs';

const m=loadModel(), index=buildDependencyIndex(m);
const cables=m.CAB.map(c=>c.id);

test('параметры трассировки и нагрева связаны с расчётом каждого кабеля в обе стороны',()=>{
  for (const id of ['routing','sizing']) {
    const row=index.find('parameters:'+id);
    assert.deepEqual(row.cables,cables);
    assert.deepEqual(row.dependents.filter(k=>k.startsWith('cables:')),cables.map(k=>'cables:'+k));
    for (const cid of cables) assert.ok(index.get('cables',cid).refs.includes(row.ref));
    const impact=index.affected(row.ref);
    assert.deepEqual(impact.primary,cables);
    assert.ok(impact.checks.includes('floor1') && impact.checks.includes('floor2'));
  }
  assert.deepEqual(index.affected('parameters:underlay').cables,[]);
  assert.deepEqual(index.affected('parameters:unrouted').cables,[]);
});

test('второй этаж учитывает межэтажные линии и косвенные связи на первом этаже',()=>{
  const row=index.find('parameters:floor2');
  assert.deepEqual(row.cables,m.CAB.filter(c=>c.floor===2).map(c=>c.id));
  assert.ok(row.dependents.includes('cables:c18'));
  assert.ok(index.find('cables:c18').refs.includes(row.ref));
  assert.ok(!index.find('cables:c0').refs.includes(row.ref));
  const impact=index.affected(row.ref);
  assert.ok(impact.cables.length<cables.length);
  assert.ok(impact.cables.some(id=>index.cable(id).floor===1));
  assert.ok(impact.checks.includes('floor1') && impact.checks.includes('floor2'));
});

test('упоминание группы, узла или помещения в условиях сохраняет локальную область',()=>{
  for (const [ref,param] of [['groups:QF4','sizing'],['nodes:U_R','routing'],['rooms:wc','routing']]) {
    const area=index.affected(ref);
    assert.ok(area.refs.includes('parameters:'+param));
    assert.ok(area.cables.length>0 && area.cables.length<cables.length);
    assert.ok(!area.primary.includes('c144'));
  }
  // Настоящая числовая привязка меняет сам параметр и раскрывает его потребителей.
  const data=structuredClone(m.data);
  data.parameters.find(p=>p.id==='routing').bind={panelWidth:{ref:'items:b20_hs',field:'x',offset:-4400}};
  const trial=buildDependencyIndex(calculate(data));
  assert.equal(trial.affected('items:b20_hs').primary.length,cables.length);
  assert.ok(index.affected('items:b20_hs').primary.length<cables.length);
});
