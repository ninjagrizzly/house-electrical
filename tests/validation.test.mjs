import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validate, constraints} from '../commands/validation.mjs';
import {readReference,reviewedReference,compareReference} from '../tools/reference.mjs';
import {connectionErrors} from '../tools/check-sections.mjs';
import {loadModel} from '../tools/model.mjs';

test('ограничение проверяет заданное поле, запрещает потерянные ссылки и неизвестные операции', () => {
  const rule = {id:'r',target:'items:x',field:'p.1',op:'max',value:10,level:'hard',reason:'демонстрация'};
  const data = {items:[{id:'x',p:[1,20,3]}],constraints:[rule]};
  assert.equal(constraints(data)[0].ok,false);
  rule.value=20;
  assert.equal(constraints(data)[0].ok,true);
  for (const patch of [{op:'typo'},{target:'items:y'},{field:'p.10'},{level:'x'}])
    assert.throws(() => constraints({...data,constraints:[{...rule,...patch}]}));
});

test('оторванная розетка первого этажа, нераспознанный автомат и неизвестный диаметр обнаруживаются', () => {
  const base = loadModel();
  const model = {...base, CAB:base.CAB.filter(c=>c.id!=='c113')};
  assert.deepEqual(connectionErrors(base),[]);
  assert.ok(connectionErrors(model).some(msg=>msg.includes('WCs1')));
  base.GROUPS.QF20.b='?';
  base.CAB[0].type='?';
  const errors=connectionErrors(base);
  assert.ok(errors.some(msg=>msg.includes('определить автомат')));
  assert.ok(errors.some(msg=>msg.includes('неизвестен диаметр')));
});

test('поправки текста не затрагивают ссылки, числа и координаты', () => {
  const before=readReference(),after=reviewedReference();
  assert.deepEqual(compareReference(before,after).sections,{issueText:3});
  const damaged=reviewedReference();
  damaged.geometry[38].points.c0[0][0]+=1e-9;
  damaged.issueText[8].p+='?';
  assert.deepEqual(compareReference(after,damaged).sections,{geometry:1,issueText:1});
});

test('условия исторической версии не требуют новых записей routing и sizing', () => {
  const old=structuredClone(loadModel().data);
  old.parameters=old.parameters.filter(r=>!['routing','sizing'].includes(r.id));
  const panel=old.items.find(x=>x.id==='PANEL');
  panel.bind={x:{ref:'nodes:Q20',field:'x',offset:1040}};
  assert.equal(constraints(old).find(r=>r.id==='panel-position').ok,true);
  panel.bind.x.offset++;
  assert.equal(constraints(old).find(r=>r.id==='panel-position').ok,false);
});

test('локальный режим не выдаёт себя за полную проверку', () => {
  const m = loadModel();
  const r = validate(m,{mode:'local',ids:['b20_hs']});
  assert.equal(r.ok,true);
  assert.ok(r.checks.includes('local') && !r.checks.includes('montage'));
  assert.throws(() => validate(m,{mode:'none'}));
  assert.equal(validate({...m,warns:['проба']},{mode:'local',ids:['b20_hs']}).ok,false);
});
