import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readData,serializePart} from '../tools/data.mjs';
import {calculate} from '../engine/index.js';
import {applyOperations} from '../commands/operations.mjs';
import {inputChanges} from '../commands/diff.mjs';
import {preview,apply} from '../commands/edit.mjs';
import {constraints} from '../commands/constraints.mjs';
import {undo} from '../commands/store.mjs';

const data = readData();
const row = (data,key,id) => data[key].find(r => r.id === id);
const item = (d,id) => row(d,'items',id);
const move = [{op:'move-box',id:'b20_hs',x:5100,y:5220},{op:'move',key:'nodes',id:'Q20',x:5100}];
const merge = {op:'merge-box',id:'b20_tv2',source:'b20_tv3',cable:'c7'};
const group = {id:'DEMO',k:'power',n:'Проба разделения QF10',b:'B16',s:2.5,u:'УЗО-2',ph:'L1'};

test('одна транзакция может ссылаться на будущую группу, результат отделён от обоих входов', () => {
  const original = structuredClone(data);
  const operations = [{op:'group',id:'WCs1',g:group.id,cable:'c113'},{op:'group-add',value:group}];
  const edited = applyOperations(data,operations);
  assert.equal(item(edited,'WCs1').g,group.id);
  assert.equal(row(edited,'cables','c113').g,group.id);
  row(edited,'groups',group.id).n = 'Изменённая подпись';
  item(edited,'PANEL').p[0] = 0;
  assert.equal(group.n,'Проба разделения QF10');
  assert.deepEqual(data,original);
  assert.throws(() => applyOperations(data,operations.slice(0,1)), /groups:DEMO/);
  assert.throws(() => applyOperations(data,[{...operations[0],cable:'c1'}]), /входящий/);
});

test('редактирование помещений, конструкций, отметок, магистралей, подключений и маршрута', () => {
  const steps = [
    {op:'room-add',value:{id:'demo',p:[0,1],floor:1,n:'Пробное помещение'}},
    {op:'update',key:'rooms',id:'demo',set:{n:'Проба'}},
    {op:'move',key:'walls',id:'w04',x:5551},
    {op:'resize',key:'walls',id:'w04',size:[1000,250,300]},
    {op:'move',key:'ceilings',id:'cl01',z:3171},
    {op:'trunk',nodes:[{id:'branch',p:[5680,5440,3150]}],edges:[{id:'branch1',a:'HW',b:'branch'}]},
    {op:'move',key:'nodes',id:'branch',z:3200},
    {op:'box-add',value:{id:'branchBox',zone:'demo',p:[5800,5440,3200],lbl:'Проба',g:'QF20',edgeId:'branch1'}},
    {op:'connect',value:{id:'branchWire',from:'b20_h',to:'branchBox',g:'QF20',mode:'g'}},
    {op:'reconnect',id:'c1',from:'branchBox'},
    {op:'reroute',id:'c10',via:['HW','H1']},
  ];
  const edited = applyOperations(data,steps);
  assert.equal(row(edited,'rooms','demo').n,'Проба');
  assert.deepEqual(row(edited,'walls','w04').hi,[6551,-50,300]);
  assert.equal(row(edited,'ceilings','cl01').z,3171);
  assert.equal(row(edited,'nodes','branch').p[2],3200);
  assert.equal(item(edited,'branchBox').k,'box');
  assert.equal(row(edited,'cables','c1').from,'branchBox');
  assert.deepEqual(row(edited,'cables','c10').o.via,['HW','H1']);
  assert.deepEqual(row(applyOperations(edited,[{op:'reroute',id:'c10',via:null}]),'cables','c10'),
    row(data,'cables','c10'));
  assert.throws(() => applyOperations(edited,[{op:'remove',key:'nodes',id:'branch'}]), /nodes:branch/);
  assert.throws(() => applyOperations(data,[{op:'reroute',id:'c10',via:'typo'}]), /nodes:typo/);
});

test('привязка к стене, снятие, фиксация и защита от косвенного переноса', () => {
  const id = 'b20_hs';
  const bound = applyOperations(data,[{op:'bind',id,bind:{x:{ref:'walls:w04',field:'lo.0',offset:-350}}}]);
  const wall = {op:'move',key:'walls',id:'w04',x:5560};
  assert.equal(calculate(applyOperations(bound,[wall])).IT.get(id).p[0],5210);
  assert.throws(() => applyOperations(bound,[move[0]]), /привязку/);
  assert.equal(item(applyOperations(bound,[{op:'unbind',id,field:'x'},move[0]]),id).p[0],5100);
  const pinned = applyOperations(bound,[wall,{op:'fix',id}]);
  assert.equal(item(pinned,id).p[0],5210);
  const fixed = applyOperations(bound,[{op:'fix',id}]);
  assert.throws(() => applyOperations(fixed,[wall]), /зафиксированный/);
  assert.throws(() => applyOperations(fixed,[
    {op:'update',key:'items',id,unset:['fixed','bind']},move[0],
  ]), /фиксац/);
  assert.throws(() => applyOperations(fixed,[{op:'bulk',key:'items',where:{id},set:{lbl:'Другое'}}]), /Зафиксирован/);
  assert.throws(() => applyOperations(data,[{op:'bind',id,bind:{x:{ref:'items:'+id,field:'x'}}}]), /Цикл/);
});

test('diff показывает сдвинутый по привязке узел и зависимую от него подпись комнаты', () => {
  const d = structuredClone(data);
  row(d,'nodes','Q20').bind = {x:{ref:'items:b20_hs',field:'x'}};
  row(d,'rooms','hall').bind = {x:{ref:'nodes:Q20',field:'x',offset:-500}};
  const before = calculate(d);
  const {after,report} = preview(before,move[0]);
  assert.equal(report.ok,true);
  assert.equal(before.NODES.Q20[0],5200);
  assert.equal(after.NODES.Q20[0],5100);
  assert.deepEqual(report.diff.direct,[{key:'items',id:'b20_hs',change:'edit'}]);
  assert.deepEqual(report.diff.indirect.filter(r => ['rooms','nodes'].includes(r.key)),
    [{key:'nodes',id:'Q20'},{key:'rooms',id:'hall'}]);
});

test('diff отмечает перенос c0 в конец без изменений полей остальных кабелей', () => {
  const operations = [{op:'remove',key:'cables',id:'c0'},{op:'add',key:'cables',value:row(data,'cables','c0')}];
  const {after,report} = preview(calculate(data),operations,{mode:'local',details:false});
  assert.equal(after.data.cables.at(-1).id,'c0');
  assert.deepEqual(report.diff.direct,[{key:'cables',id:'c0',change:'reorder'}]);
  const sample = ids => ({nodes:ids.split('').map(id => ({id}))});
  assert.deepEqual(inputChanges(sample('abcd'),sample('xbcd')),[
    {key:'nodes',id:'a',change:'remove'},{key:'nodes',id:'x',change:'add'},
  ]);
  assert.equal(inputChanges(sample('abcdef'),sample('cdefab')).length,2);
});

test('массовая правка ограничена фильтром, количество проверяется, массивы не связаны', () => {
  const bulk = {op:'bulk',key:'items',where:{k:'box',g:'QF20',zone:'hall','p.2':3260},count:2,set:{links:['Q21']}};
  const edited = applyOperations(data,[bulk]);
  item(edited,'b20_h').links.push('Q20');
  assert.deepEqual(item(edited,'b20_hs').links,['Q21']);
  assert.deepEqual(item(edited,'s20_hall'),item(data,'s20_hall'));
  assert.throws(() => applyOperations(data,[{...bulk,count:3}]), /найдено 2/);
  assert.throws(() => applyOperations(data,[{...bulk,where:{}}]), /фильтр/);
  assert.throws(() => applyOperations(data,[{...bulk,where:{g:'нет'}}]), /найдено 0/);
});

test('состав, порядок и высота стопки, без расширения прежних исключений', () => {
  const edited = applyOperations(data,[
    {op:'stack-create',value:{id:'new',n:'Пример',cabs:['c90']}},
    {op:'stack-remove',id:'st02',cable:'c90'},
    {op:'stack-add',id:'new',cable:'c99'},
    {op:'stack-order',id:'new',cabs:['c99','c90']},
    {op:'update',key:'stacks',id:'new',set:{lift:-11}},
  ]);
  assert.deepEqual(row(edited,'stacks','new'),{id:'new',n:'Пример',cabs:['c99','c90'],order:'listed',lift:-11});
  assert.throws(() => applyOperations(data,[{op:'stack-order',id:'st02',cabs:['c90']}]), /переставить/);
  assert.throws(() => applyOperations(data,[{op:'stack-add',id:'st02',cable:'c79'}]), /нескольких стопках/);
  assert.throws(() => applyOperations(data,[{op:'stack-add',id:'st01',cable:'c90'},{op:'stack-add',id:'st01',cable:'c99'}]), /состав стопки/);
  assert.throws(() => applyOperations(data,[{op:'update',key:'stacks',id:'st02',set:{mixedReason:'Обход'}}]), /mixedReason/);
  assert.throws(() => applyOperations(data,[{op:'stack-add',id:'st05',cable:'c99'}]), /mixedReason/);
});

test('новые правила и предпочтения, запрет изменения жёстких правил любым способом', () => {
  const value = {id:'trial',target:'items:b20_hs',field:'p.0',op:'min',value:5300,reason:'Проба',level:'soft'};
  const withSoft = applyOperations(data,[{op:'constraint-add',value}]);
  assert.equal(constraints(withSoft).find(r => r.id === value.id).ok,false);
  assert.deepEqual(applyOperations(withSoft,[{op:'constraint-remove',id:value.id}]),data);
  const hard = applyOperations(withSoft,[{op:'constraint-update',id:value.id,set:{value:5100,level:'hard'}}]);
  assert.equal(constraints(hard).find(r => r.id === value.id).ok,true);
  assert.throws(() => applyOperations(hard,[{op:'remove',key:'constraints',id:value.id}]), /Зафиксирован/);
  assert.throws(() => applyOperations(hard,[{op:'constraint-update',id:value.id,set:{level:'soft'}}]), /Зафиксирован/);
  assert.throws(() => applyOperations(hard,[{op:'bulk',key:'constraints',where:{level:'hard'},set:{level:'soft'}}]), /Зафиксирован/);
  assert.throws(() => applyOperations(data,[{op:'constraint-add',value:{...value,op:'typo'}}]), /ограничение/);
});

test('опечатки, потеря ID, повтор и некорректные входы отменяют всю правку', () => {
  const original = structuredClone(data);
  for (const bad of [null,{op:'oops'},{op:'move-box',id:'PANEL',x:0},{op:'move',id:'PANEL',Z:0},
    {op:'move',id:'PANEL',z:NaN},{op:'move',id:'PANEL',x:'10'},{op:'remove',key:'items',id:'typo'},
    {op:'update',key:'items',id:'PANEL',set:{id:'other'}},{op:'add',key:'items',value:item(data,'PANEL')},
    {op:'add',key:'exceptions',value:{id:'override'}},{op:'remove',key:'__proto__',id:'toString'},
    JSON.parse('{"op":"update","key":"items","id":"PANEL","set":{"__proto__":{"a":1}}}')]) {
    assert.throws(() => applyOperations(data,[...move,bad]));
  }
  assert.deepEqual(data,original);
});

test('цепочка новых КР допускает только разные отводы исходной коробки', () => {
  const first = {id:'test1',lbl:'Первая',p:[3200,6200,6580],cabs:['c176','c177'],link:{id:'wire1',mode:'c'}};
  const second = {id:'test2',lbl:'Вторая',p:[3500,6200,6580],cabs:['c183','c184'],link:{id:'wire2',mode:'c',from:'test1'}};
  const split = boxes => applyOperations(data,[{op:'split-box',id:'U_B31',boxes}]);
  const edited = split([first,second]);
  assert.equal(row(edited,'cables','wire2').from,first.id);
  assert.equal(row(edited,'cables','c184').from,second.id);
  assert.equal(item(edited,first.id).floor,2);
  assert.equal(item(edited,second.id).edgeId,item(data,'U_B31').edgeId);
  assert.throws(() => split([first,{...second,cabs:['c176']}]), /уже перенесён/);
  assert.throws(() => split([{...first,cabs:['c139']}]), /не отходит/);
  assert.throws(() => split([second,first]), /связка/);
  assert.throws(() => applyOperations(data,[{...merge,cable:'c8'}]), /связка/);
});

test('разделение перегруженной КР столовой на копии проходит полный расчёт', () => {
  const crowded = calculate(applyOperations(data,[merge]));
  const child = {...item(data,'b20_tv3'),cabs:['c8','c9'],link:{id:'c7'}};
  const {after,report} = preview(crowded,{op:'split-box',id:'b20_tv2',boxes:[child]});
  assert.equal(report.ok,true);
  assert.ok(report.diff.conflicts.removed.includes('capacity b20_tv2 5'));
  assert.equal(report.diff.lengthMm.delta,-290);
  assert.equal(after.CAB_BY_ID.get('c8').from,'b20_tv3');
  assert.equal(crowded.CAB_BY_ID.get('c8').from,'b20_tv2');
});

test('блокировка группы для одного варианта защищает и геометрию её кабелей', () => {
  const {report} = preview(calculate(data),{lock:['groups:QF20'],operations:move},{mode:'local',details:false});
  assert.equal(report.ok,false);
  assert.ok(report.blocked.includes('cables:c3'));
});

test('блокировка группы защищает обязательный узел и при неизменной геометрии', () => {
  const operations = [{op:'reroute',id:'c10',via:'H1'}];
  const {report} = preview(calculate(data),{lock:['groups:QF20'],operations},{mode:'local',details:false});
  assert.equal(report.diff.lengthMm.delta,0);
  assert.equal(report.ok,false);
  assert.ok(report.blocked.length);
});

test('на копии дома отказ не пишет файлы, успешный перенос двух объектов можно отменить', t => {
  const dir = mkdtempSync(join(tmpdir(),'house-operations-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  for (const [key,rows] of Object.entries(data)) writeFileSync(join(dir,key+'.js'),serializePart(key,rows));
  assert.throws(() => apply([...move,{op:'remove',key:'items',id:'b20_h'}],{dir}), /items:b20_h/);
  const rejected = apply([...move,merge],{dir});
  assert.equal(rejected.ok,false);
  assert.ok(rejected.diff.conflicts.added.includes('capacity b20_tv2 5'));
  assert.deepEqual(readData(dir),data);
  const accepted = apply(move,{dir});
  assert.equal(accepted.ok,true);
  assert.deepEqual(accepted.saved.files,['model/items.js','model/nodes.js']);
  assert.equal(accepted.diff.lengthMm.delta,100);
  assert.ok(accepted.diff.indirect.some(r => r.id === 'c3'));
  assert.deepEqual(readData(dir),applyOperations(data,move));
  assert.throws(() => apply(accepted.plan,{dir}), /другой версии/);
  undo(dir);
  assert.deepEqual(readData(dir),data);
});
