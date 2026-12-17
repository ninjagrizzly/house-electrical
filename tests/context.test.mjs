import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModel } from '../tools/model.mjs';
import { query, formatContext } from '../commands/context.mjs';
import { buildDependencyIndex } from '../commands/dependencies.mjs';
import { calculate } from '../engine/index.js';
import { createChecks } from '../проверка-трасс.mjs';

const m = loadModel();
const ask = (command, id, opts) => query(m, command, id ? [id] : [], opts);
const inspect = id => ask('inspect', id);

test('карточки коробки, помещения и группы опираются на расчёт', () => {
  const box = inspect('b20_hs');
  assert.deepEqual(box.p, [5200,5220,3260]);
  assert.equal(box.zone, 'hall');
  assert.equal(box.capacity, 4);
  assert.deepEqual(box.transit, []);
  assert.deepEqual(box.cables, ['c3','c4','c10']);
  assert.equal(box.stacks.length, 2);
  assert.deepEqual(box.data.at, ['HW','HWs']);
  assert.ok(box.rules.some(r => r.text.includes('Коробки')));
  assert.ok(box.issues.some(r => r.title.includes('QF20')));
  assert.equal(box.source, 'model/items.js');
  const text = formatContext(box);
  assert.match(text, /b20_hs→b20_k/);
  assert.ok(text.length < 2300);
  const kitchen = inspect('kitchen');
  assert.ok(kitchen.dependents.includes('K_F1'));
  assert.ok(kitchen.dependents.includes('K_V'));
  assert.ok(!kitchen.dependents.includes('b20_hs'));
  assert.ok(inspect('QF20').cables.includes('c10'));
  assert.equal(inspect('Кухня').id, kitchen.id);
  box.p[0] = -1;
  assert.equal(m.IT.get('b20_hs').p[0], 5200);
});

test('карточки показывают все прямые ссылки ISSUES независимо от текста', () => {
  const expected = new Map();
  const ISSUES = m.ISSUES.map((issue,i) => {
    const title = 'Вопрос №' + (i + 1);
    for (const id of [...(issue.items ?? []), ...(issue.cab ?? []), ...(issue.grp ? [issue.grp] : [])]) {
      if (!expected.has(id)) expected.set(id, new Set());
      expected.get(id).add(title);
    }
    return { ...issue, t: title, p: '' };
  });
  for (const [id, titles] of expected) {
    const result = query({ ...m, ISSUES }, 'inspect', [id]);
    for (const title of titles) assert.ok(result.issues.some(i => i.title === title), id + ' · ' + title);
  }
  assert.match(formatContext(inspect('U_B1')), /стена у входа в спальню/);
  assert.match(formatContext(inspect('PANEL')), /Дверь котельной/);
});

test('не путает узел и розетку, заглавную C в ID точки и строчную в ID кабеля', () => {
  assert.equal(inspect('U_O1').kind, 'sock');
  const node = inspect('node:U_O1');
  assert.equal(node.kind, 'node');
  assert.deepEqual(node.p, [...m.NODES.U_O1]);
  assert.equal(inspect('C1').kind, 'curt');
  assert.equal(inspect('c1').kind, 'cable');
});

test('поиск по ID, названию комнаты, назначению и разным формам слов', () => {
  assert.equal(ask('search','b20_hs').rows[0].id, 'b20_hs');
  const hits = ask('search','розетки гостиной');
  assert.equal(hits.rows[0].id, 'QF20');
  assert.ok(hits.rows.some(r => r.id === 's20_L1'));
  assert.ok(ask('search','кофемашина',{zone:'kitchen'}).rows.some(r => r.id === 'K_F1'));
  assert.ok(!ask('search','кофемашина',{zone:'hall'}).rows.some(r => r.id === 'K_F1'));
  const first = ask('search','розетки',{limit:1});
  assert.equal(first.rows.length, 1);
  assert.ok(first.total > 1);
  assert.equal(ask('search','НетТакойТочки').total, 0);
});

test('поиск учитывает падежи и беглые гласные с сохранением приоритета точного ID', () => {
  for (const text of ['розетки K1','розетки K1 и столовой','розетками К1','розеток K1']) {
    assert.equal(ask('search',text).rows[0].id, 'b20_hs', text);
  }
  for (const text of ['коробок кухни','коробками кухни']) {
    assert.ok(ask('search',text).rows.some(r => r.id === 'b33'), text);
  }
  assert.ok(ask('search','выключателем кухни').rows.some(r => r.id === 'SW_KC1'));
  for (const id of ['C1','c1']) assert.equal(ask('search',id).rows[0].id, id);
});

test('ближайшие объекты по расстоянию до реальной полилинии, включая середину отрезка', () => {
  const neighbors = ask('neighbors','b20_hs',{radius:500});
  assert.ok(neighbors.rows.every((r,i) => r.id !== 'b20_hs' && r.distanceMm <= 500 &&
    (!i || r.distanceMm >= neighbors.rows[i-1].distanceMm)));
  assert.ok(neighbors.rows.some(r => r.id === 'b21_hs'));
  assert.ok(neighbors.rows.some(r => r.kind === 'edge'));
  assert.ok(neighbors.rows.some(r => r.kind === 'wall'));
  const dist = (r,id) => r.rows.find(row => row.id === id).distanceMm;
  assert.equal(dist(neighbors,'c4'), 11);
  const c10 = m.CAB.find(c => c.id === 'c10');
  const x = m.offsetPts(c10,20)[0][0];
  assert.equal(x, m.IT.get('b20_hs').p[0]);
  assert.equal(dist(neighbors,'c10'), Math.abs(m.offsetPts(c10,20)[0][2] - m.IT.get('b20_hs').p[2]));
  const c75 = m.CAB.find(c => c.id === 'c75');
  // Все вершины дальше 500 мм, в сферу поиска входит только середина отрезка.
  assert.ok(m.offsetPts(c75,20).every(p => Math.hypot(...p.map((x,i) => x - m.IT.get('b20_hs').p[i])) > 500));
  assert.ok(dist(neighbors,'c75') < 500);
});

test('routes показывает длину оси, закупку и линию с заданным разносом', () => {
  const routes = ask('routes','QF20',{spacing:12});
  assert.equal(routes.total, m.CAB.filter(c => c.g === 'QF20').length);
  for (const r of routes.rows) {
    const c = m.CAB.find(c => c.id === r.id);
    assert.equal(r.group, 'QF20');
    assert.equal(r.lengthMm, c.len);
    assert.equal(r.buyM, c.buy);
    assert.deepEqual(r.points, JSON.parse(JSON.stringify(m.offsetPts(c,12))));
  }
  assert.ok(formatContext(routes,{verbose:true}).includes('Кабель ['));
  assert.equal(ask('routes').total,m.CAB.length);
});

test('полосы H2—H3 не зависят от порядка узлов и не включают продолжение прямой', () => {
  const a = query(m,'lanes',['H2','H3']);
  assert.deepEqual(query(m,'lanes',['H3','H2']), a);
  assert.deepEqual(a.span,[3800,5450]);
  assert.equal(a.rows.find(r => r.id === 'c10').lane,3);
  assert.ok(a.rows.every(r => r.interval[0] < a.span[1] && r.interval[1] > a.span[0]));
  assert.ok(query(m,'lanes',['0','6420','3260']).total >= a.total);
});

test('причины маршрута, обязательный узел, сечение и принадлежность стопке', () => {
  const via = ask('explain','c87');
  assert.ok(via.reasons.some(s => s.includes('KFa')));
  const c = ask('explain','c10',{verbose:true});
  assert.ok(c.segments.some(q => q.wall?.includes('K1')));
  assert.ok(c.reasons.some(s => s.includes('Дейкстра')));
  assert.ok(c.reasons.includes(m.CAB.find(r => r.id === 'c10').size.why));
  const stack = inspect(c.route.stack.id);
  assert.ok(stack.cables.includes('c10'));
  assert.equal(c.route.stack.label,stack.label);
  assert.match(formatContext(ask('explain','c40')), /вдоль стены/);
  assert.match(formatContext(ask('explain','c28')), /потолочный отвод/);
});

test('зависимости отличают электрические связи от соседства на общих прямых', () => {
  const deps = ask('dependencies','b20_hs');
  assert.ok(deps.dependsOn.includes('QF20'));
  assert.ok(deps.dependents.includes('c10'));
  assert.ok(deps.sharedRunsWith.length > 0);
  assert.ok(!deps.sharedRunsWith.some(id => deps.cables.includes(id)));
  assert.ok(deps.checks.some(s => s.includes('boxes')));
  assert.ok(ask('dependencies','U_Ce1').dependsOn.includes('U_Ce1DRV'));
});

test('решения берутся из журнала и отбираются по кухне', () => {
  const d = ask('decisions',null,{zone:'kitchen'});
  assert.ok(d.rows.some(r => r.text.includes('K_F1') && r.date === '2026-12-08'));
  assert.ok(d.rows.every(r => r.source.startsWith('docs/decisions.md:')));
  assert.ok(!d.rows.some(r => r.text.includes('SW_D')));
});

test('конфликты получены проверками, с известной парой у HW и переполнением U_B31', () => {
  const all = ask('conflicts');
  assert.equal(all.rows.filter(r => r.kind === 'transit').length,18);
  assert.deepEqual(all.rows.filter(r => r.kind === 'capacity').map(r => r.box), ['U_B31']);
  assert.ok(all.rows.every(r => r.known));
  const hall = ask('conflicts',null,{zone:'hall'});
  assert.deepEqual(hall.rows.filter(r => r.kind === 'transit').map(r => r.box).sort(), ['b20_h','b21_HE','b21_h']);
  assert.deepEqual(hall.rows.find(r => r.kind === 'contact').cables, ['c2','c85']);
});

test('ошибки входа не превращаются в пустой или глобальный ответ', () => {
  for (const [cmd,args,opts] of [
    ['inspect',[]], ['search',[]], ['inspect',['несуществующая']], ['explain',['QF20']],
    ['neighbors',['b20_hs'],{radius:-1}], ['routes',[],{spacing:41}], ['routes',[],{limit:0}],
    ['decisions',[],{zone:'QF20'}], ['lanes',['H2','H2']], ['lanes',['H2','KT1']], ['bad',[]],
  ]) assert.throws(() => query(m,cmd,args,opts));
});

test('все записи имеют адрес редактирования и симметричные прямые и обратные ссылки', () => {
  const index = buildDependencyIndex(m);
  for (const [key, rows] of Object.entries(m.data)) for (const input of rows) {
    const ref = key + ':' + input.id, record = index.find(ref);
    assert.equal(record.ref, ref);
    assert.equal(record.source, 'model/' + key + '.js');
    assert.equal(record.input, input);
    for (const link of record.refs) assert.ok(index.find(link).dependents.includes(ref), ref + ' → ' + link);
    for (const link of record.dependents) assert.ok(index.find(link).refs.includes(ref), ref + ' ← ' + link);
  }
  for (const c of m.CAB) {
    const ref = 'cables:' + c.id;
    const edges = [...new Set(c.segs.map(q => q.e?.edgeId).filter(Boolean))];
    assert.deepEqual(index.find(ref).refs.filter(s => s.startsWith('edges:')), edges.map(id => 'edges:' + id));
  }
  assert.ok(index.find('groups:QF23').dependents.includes('items:SW_P2'));
  assert.ok(index.find('groups:QF23').dependents.includes('items:U_Hs'));
  assert.deepEqual(index.find('drivers:drv01').refs, ['items:U_Ce1','items:U_Ce1DRV']);
  assert.ok(index.affected('items:U_Ce1').cables.includes('c227'));
  assert.ok(index.find('items:U_C1').refs.includes('edges:ed95'));
  assert.notDeepEqual(index.find('nodes:U_C1').p, index.find('items:U_C1').p);
});

test('переименование и перестановка не меняют ID, зоны и маршрут через обязательные узлы', () => {
  const data = structuredClone(m.data);
  data.rooms.find(r => r.id === 'kitchen').n = 'Буфетная';
  data.stacks.reverse();
  data.cables.find(c => c.id === 'c87').o.via = ['KFa','KFw'];
  const next = calculate(data);
  assert.equal(query(next,'inspect',['Буфетная']).ref, 'rooms:kitchen');
  assert.ok(query(next,'search',['кофемашина'],{zone:'Буфетная'}).rows.some(r => r.id === 'K_F1'));
  assert.equal(query(next,'inspect',['c79']).route.stack.id, 'st01');
  const e = query(next,'explain',['c87']);
  assert.deepEqual(e.inputRefs.filter(s => s.startsWith('nodes:')), ['nodes:KFa','nodes:KFw']);
  assert.ok(e.reasons.some(s => s.includes('KFa → KFw')));
  assert.deepEqual(e.route.points, inspect('c87').route.points);
  assert.ok(e.segments.some(s => s.edge === 'ed39'));
  assert.deepEqual(ask('routes','passages:ps07').rows.map(r => r.id), ['c127','c128']);
  assert.deepEqual(ask('routes','passages:ps12').rows.map(r => r.id), ['c143']);
  assert.throws(() => inspect('2 этаж: над верхом стены детской'), /Уточните/);
});

test('перенос грани стены через привязку меняет три кабеля в предсказанной области', () => {
  const data = structuredClone(m.data);
  data.items.find(i => i.id === 'b20_hs').bind = {x:{ref:'walls:w04',field:'lo.0',offset:-350}};
  const before = calculate(data);
  const deps = query(before,'dependencies',['walls:w04']);
  assert.ok(deps.dependentRefs.includes('items:b20_hs'));
  assert.ok(deps.dependentRefs.includes('bindings:items:b20_hs:x'));
  assert.equal(query(before,'inspect',['bindings:items:b20_hs:x']).source,'model/items.js');
  assert.ok(deps.affected.includes('stacks:st11'));
  data.walls.find(w => w.id === 'w04').lo[0] += 5;
  const after = calculate(data);
  const card = query(after,'inspect',['items:b20_hs']);
  assert.equal(card.input.p[0],5200);
  assert.equal(card.p[0],5205);
  const changed = after.CAB.filter(c => JSON.stringify(after.offsetPts(c,20)) !==
    JSON.stringify(before.offsetPts(before.CAB_BY_ID.get(c.id),20))).map(c => c.id);
  assert.deepEqual(changed,['c3','c4','c10']);
  assert.ok(changed.every(id => deps.affectedCables.includes(id)));
  assert.equal(m.IT.get('b20_hs').p[0],5200);
});

test('приграничные объекты, учёт межэтажного ввода и реестр проверок области', () => {
  const index = buildDependencyIndex(m);
  const checks = createChecks(m).map(c => c.id).filter(id => id !== 'montage');
  assert.deepEqual(index.affected('cables:c18').checks, checks);
  const office = index.affected('items:U_O1');
  assert.ok(office.checks.includes('floor2'));
  assert.ok(!office.checks.includes('floor1'));
  assert.ok(index.affected('walls:w01').spatial.includes('items:C1'));
  assert.ok(index.affected('ceilings:cl01').spatial.includes('items:s20_L1'));
  assert.ok(index.affected('transitions:tr01').spatial.length);
  for (const key of ['walls','ceilings','floors','furniture','tvs','transitions','windows']) {
    const ref = key + ':' + m.data[key][0].id;
    assert.equal(inspect(ref).bounds[0].length, 3);
    assert.ok(index.affected(ref).checks.every(id => checks.includes(id)));
  }
  assert.deepEqual(index.find('st01').cables, ['c79','c80','c86']);
  assert.ok(index.affected('st01').refs.includes('cables:c80'));
});

test('вопросы и ограничения указывают на цели по полным ссылкам', () => {
  const data = structuredClone(m.data);
  data.constraints = [{ id:'panel-test',target:'items:PANEL',field:'p',op:'eq',value:[6240,5440,1950],
    level:'hard',reason:'Проверка положения щита' }];
  const next = calculate(data);
  next.data.issues = [{ id:'test',t:'Проверка',items:['U_C1'],grp:'QF27',cab:['c144'],passage:'ps05' }];
  next.ISSUES = [{ ...next.data.issues[0], p:'Раскрытый текст' }];
  const index = buildDependencyIndex(next);
  assert.equal(query(next,'inspect',['items:PANEL']).constraints[0].id,'panel-test');
  assert.deepEqual(index.find('constraints:panel-test').refs,['items:PANEL']);
  assert.deepEqual(index.find('issues:test').refs,['items:U_C1','groups:QF27','cables:c144','passages:ps05']);
  assert.equal(query(next,'inspect',['issues:test']).data.p,'Раскрытый текст');
  assert.equal(query(next,'inspect',['passages:ps05']).issues[0].id,'test');
  assert.ok(!index.find('nodes:U_C1').dependents.includes('issues:test'));
  next.data.constraints[0].target = 'items:нет';
  assert.throws(() => buildDependencyIndex(next),/Потеряна связь/);
  next.data.items.push(next.data.items[0]);
  assert.throws(() => buildDependencyIndex(next),/Повторный ID/);
});
