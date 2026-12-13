import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../engine/index.js';
import {loadModel} from '../tools/model.mjs';
import {revision} from '../commands/store.mjs';
import {optimize,formatOptimization} from '../commands/optimize.mjs';
import {candidates} from '../commands/search/candidates.mjs';
import {crossingCounter} from '../commands/search/metrics.mjs';
import {applyOperations} from '../commands/operations.mjs';
import {planFrom} from '../commands/edit-cli.mjs';
import {diffModels} from '../commands/diff.mjs';

const model=loadModel(), base=revision(model.data);
const copy=operations=>calculate(applyOperations(model.data,operations));
const x=value=>({op:'move-box',id:'b20_hs',x:value});
const y=value=>({op:'move-box',id:'b20_hs',y:value});
const via=node=>({op:'reroute',id:'c10',via:node});
const compare=(plans,options={})=>optimize(model,'plans',undefined,{plans,...options});

test('КР у щита, ранжирование, отбор, повторяемость и план для preview/apply',()=>{
  const options={radius:'5',axis:'x',lock:'PANEL',allow:'items:b20_hs.p.0',prefer:'length',limit:'2'};
  const result=optimize(model,'box','b20_hs',options);
  assert.equal(result.stop,'candidates');
  assert.equal(result.stats.iterations,4);
  assert.equal(result.stats.full,2);
  assert.deepEqual(result.variants.map(v=>v.delta.lengthMm),[-5,15]);
  assert.deepEqual(result.variants.map(v=>v.iteration),[1,3]);
  for (const v of result.variants) {
    assert.ok(v.validation.ok && v.validation.mode==='full');
    assert.ok(v.validation.checks.includes('montage'));
    assert.equal(v.metrics.routes,v.diff.routes.length);
    assert.equal(v.delta.installation,v.diff.montage.after.cost-v.diff.montage.before.cost);
    assert.equal(v.delta.passages,0);
    assert.deepEqual(v.diff.conflicts.added,[]);
  }
  assert.ok(result.rejected.every(r=>r.rule==='scope' && r.reason.includes('nodes:Q20')));
  const plan=planFrom(JSON.parse(JSON.stringify(result)),1);
  assert.deepEqual(plan,{base,lock:['PANEL'],operations:[x(5205)]});
  assert.equal(copy(plan.operations).IT.get('b20_hs').p[0],5205);
  assert.match(formatOptimization(result),/без записи/);
  const again=optimize(model,'box','b20_hs',{...options,limit:1});
  assert.deepEqual(again.variants,[result.variants[0]]);
  assert.equal(again.stats.full,1);
  assert.equal(again.stats.unverified,1);
  assert.equal(revision(model.data),base);
});

test('помещение самой коробки важнее помещения на другом конце кабеля',()=>{
  const pair=[x(5100),{op:'move',key:'nodes',id:'Q20',x:5100}];
  const reassign={op:'update',key:'items',id:'b20_hs',set:{zone:'living'}};
  const living=compare([pair,reassign],{zone:'living'});
  assert.equal(living.stats.full,0);
  assert.deepEqual(living.rejected.map(r=>r.rule),['scope','scope']);
  assert.match(living.rejected[0].reason,/items:b20_hs/);
  const hall=compare([pair,reassign],{zone:'hall'});
  assert.equal(hall.variants.length,1);
  assert.deepEqual(hall.variants[0].plan.operations,pair);
  assert.equal(hall.rejected[0].rule,'scope');
});

test('историческое разделение у ТВ без готового плана, эффект связки и пользовательской цены',()=>{
  const merged=copy([{op:'merge-box',id:'b20_tv2',source:'b20_tv3',cable:'c7'}]);
  const prices=Object.fromEntries(Object.keys(merged.byType).map(type=>[type,2]));
  const result=optimize(merged,'split','b20_tv2',{iterations:1,prefer:'cost',prices,zone:'dining'});
  const v=result.variants[0], child=v.plan.operations[0].boxes[0];
  assert.deepEqual(child.p,[7550,1090,3260]);
  assert.deepEqual([...child.cabs].sort(),['c8','c9']);
  assert.ok(v.diff.conflicts.removed.includes('capacity b20_tv2 5'));
  assert.equal(v.delta.lengthMm,-290);
  assert.ok(Math.abs(v.delta.buyM-0.3)<1e-9);
  assert.ok(Math.abs(v.delta.cost-0.6)<1e-9);
  assert.equal(merged.IT.has(child.id),false);
  assert.equal(merged.CAB_BY_ID.get('c9').from,'b20_tv2');
  const trial=structuredClone(v.plan);
  trial.operations[0].boxes[0].zone='hall';
  const wrong=optimize(merged,'plans',null,{zone:'dining',plans:[trial]});
  assert.equal(wrong.stats.full,0);
  assert.equal(wrong.rejected[0].rule,'scope');
  assert.ok(wrong.rejected[0].reason.includes('items:'+child.id));
  const blocked=optimize(model,'split','U_B31');
  assert.equal(blocked.stats.full,0);
  assert.match(blocked.message,/q34/);
});

test('собственные планы, мягкое предпочтение выше длины, повтор отсекается',()=>{
  const soft={id:'demo',level:'soft',target:'items:b20_hs',field:'p.0',op:'max',value:5200,reason:'Проба'};
  const withPreference=copy([{op:'constraint-add',value:soft}]);
  const options={plans:[x(5205),[x(5205)],{operations:[x(5195)],lock:['PANEL']},
    {op:'constraint-remove',id:'demo'}],zone:'hall',limit:1,prefer:['soft','length']};
  const r=optimize(withPreference,'plans',undefined,options);
  assert.equal(r.stats.duplicates,1);
  assert.equal(r.stats.local,3);
  assert.equal(r.variants[0].iteration,3);
  assert.deepEqual(r.variants[0].plan.lock,['PANEL']);
  assert.ok(r.rejected.some(e=>e.rule==='scope'));
  assert.equal(r.variants[0].metrics.soft,0);
});

test('полная проверка запрещает контакт при 40 мм, невидимый в локальной пробе',()=>{
  const result=optimize(model,'trunk','ed53',{iterations:1,step:5});
  assert.equal(result.stats.full,1);
  assert.equal(result.variants.length,0);
  assert.match(result.rejected[0].reason,/40/);
  assert.match(result.message,/не доказано/);
});

test('защиты, устаревшая база и границы поиска действуют и для составных планов',()=>{
  const r=compare([
    {op:'move',id:'PANEL',x:6210},
    {op:'constraint-remove',id:'panel-position'},
    {operations:[via('H1')],lock:['groups:QF20']},
    {operations:[x(5205)],base:'old'},
    {op:'update',key:'stacks',id:'st01',set:{mixedReason:'Нельзя'}},
    [x(5205),y(5225)],
  ],{allow:'items:b20_hs.p.0'});
  assert.deepEqual(r.rejected.map(e=>e.rule),['panel-position','input','locked','input','input','scope']);
  assert.ok(r.rejected[4].reason.includes('mixedReason'));
  assert.equal(r.variants.length,0);
  assert.equal(r.stats.full,0);
  assert.equal(revision(model.data),base);
  assert.equal(optimize(model,'box','b20_hs',{iterations:1,lock:'QF20'}).rejected[0].rule,'locked');
  const c0=model.data.cables.find(c=>c.id==='c0');
  const order=compare([[{op:'remove',key:'cables',id:'c0'},{op:'add',key:'cables',value:c0}]],{allow:'cables:c0.o'});
  assert.equal(order.rejected[0].rule,'scope');
  assert.match(order.rejected[0].reason,/порядок/);
});

test('контроль времени и параметров',()=>{
  const r=optimize(model,'box','b20_hs',{time:'1',iterations:5000});
  assert.equal(r.stop,'time');
  assert.equal(r.stats.full,0);
  assert.match(r.message,/не доказано/);
  assert.equal(optimize(model,'box','b20_hs',{radius:0}).stats.iterations,0);
  for (const options of [{step:0},{iterations:1.1},{time:'x'},{radius:-1},{prefer:'?'},
    {lock:'нет'}, {zone:'нет'},{prefer:'cost'},{prices:{}},{prices:{bad:-1}},{typo:'yes'}])
    assert.throws(()=>optimize(model,'box','b20_hs',options));
  assert.throws(()=>optimize(model,'stack','wrong'));
});

test('реальные альтернативы трассы, группы, стопки и яруса, проверка индекса пересечений',()=>{
  function first(kind,id,n=1) {
    const gen=candidates(model,kind,id,{axis:'xy',radius:500,step:5});
    return Array.from({length:n},()=>gen.next().value);
  }
  const group=first('group','c4,c10',2)[1];
  assert.deepEqual(group.map(op=>op.id),['c4','c10']);
  assert.ok(first('group','QF20')[0].every(op=>model.CAB_BY_ID.get(op.id).g==='QF20'));
  const [order,composition]=first('stack','st01',2);
  assert.equal(order[0].op,'stack-order');
  assert.equal(composition[0].op,'stack-remove');
  assert.ok(copy(composition).data.stacks[0].cabs.length<3);
  assert.equal(first('height','c18',2)[1][0].set.lowerLift,49);
  const detour=copy([via('C6')]);
  const diff=diffModels(model,detour,{details:false});
  const fast=crossingCounter(model,20);
  assert.equal(fast(detour,diff),crossingCounter(detour,20)());
  assert.ok(fast(detour,diff)>fast());
  const result=optimize(detour,'cable','c10',{iterations:1,prefer:'crossings,passages,installation'});
  assert.equal(result.variants[0].metrics.crossings,fast());
  assert.ok(result.variants[0].delta.lengthMm<0);
  assert.deepEqual(result.variants[0].plan.operations,[via(null)]);
});
