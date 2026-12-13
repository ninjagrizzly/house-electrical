// Сопоставление двух независимых расчётов по постоянным ID, включая косвенное
// влияние через раскладку. Для отбора кандидатов можно отложить дорогой монтаж.
import {isDeepStrictEqual as same} from 'node:util';
import api from '../engine/data.js';
import {query} from './context.mjs';
import {verticalsOffWalls} from '../tools/check-verticals.mjs';
import {cabKey} from '../tools/model.mjs';

const index = rows => new Map(rows.map(r => [r.id,r]));
const union = (a,b) => new Set([...a.keys(),...b.keys()]);
const sp = Array.from({length:21},(_,i)=>i*2);
const delta = (from,to) => ({from,to,delta:to-from});
const total = (m,k) => m.CAB.reduce((a,c) => a+c[k],0);
const route = c => c && [c.g,c.from,c.to,c.mode,c.walls,c.segs.map(s => [s.a,s.b])];
const models = new WeakMap();

function memo(m,key,fn) {
  if (!models.has(m)) models.set(m,{});
  const cache = models.get(m);
  return cache[key] ??= fn();
}

// Среди записей с неизменными полями сохраняем самую длинную подпоследовательность
// в прежнем порядке. Вставка или перенос одной записи не помечает весь хвост.
function reordered(positions,after) {
  const ids = [...after.keys()].filter(id => positions.has(id));
  if (ids.every((id,i) => positions.get(id) === i)) return [];
  const tails = [], previous = [];
  for (const [i,id] of ids.entries()) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1;
      if (positions.get(ids[tails[mid]]) < positions.get(id)) lo = mid+1;
      else hi = mid;
    }
    previous[i] = tails[lo-1];
    tails[lo] = i;
  }
  const changed = new Set(ids);
  for (let i = tails.at(-1); i !== undefined; i = previous[i]) changed.delete(ids[i]);
  return changed;
}

export function inputChanges(a,b) {
  const result = [];
  for (const key of new Set([...Object.keys(a),...Object.keys(b)])) {
    const before = index(a[key] ?? []), after = index(b[key] ?? []);
    const positions = new Map();
    for (const id of union(before,after)) {
      if (same(before.get(id),after.get(id))) positions.set(id,positions.size);
      else result.push({key,id,change:before.has(id) ? after.has(id) ? 'edit':'remove':'add'});
    }
    for (const id of reordered(positions,after)) result.push({key,id,change:'reorder'});
  }
  return result;
}

function boundRows(model) {
  return memo(model,'boundRows',() => {
    const result = new Map();
    if (!Object.values(model.data).some(rows => rows.some(r => r.bind))) return result;
    for (const [key,rows] of Object.entries(api.resolveData(model.data))) {
      for (const row of rows) if (row.bind) result.set(key+':'+row.id,{key,row});
    }
    return result;
  });
}

export function collisions(m) {
  return memo(m,'collisions',() => {
    const set = new Set();
    for (const row of query(m,'conflicts').rows) {
      if (row.kind === 'transit') for (const id of row.cables) set.add('transit '+row.box+' '+id);
      else if (row.kind === 'capacity') set.add('capacity '+row.box+' '+row.cables.length);
      else set.add(row.kind+' '+[...row.cables].sort().join(' '));
    }
    const byKey = new Map(m.CAB.map(c => [cabKey(c),c.id]));
    for (const v of verticalsOffWalls(m)) set.add('vertical '+byKey.get(v.key));
    return set;
  });
}

export function installation(m) {
  return memo(m,'montage',() => {
    const plan = m.buildMontage(m);
    return {stats:plan.stats,order:new Map(plan.steps.map(s => [s.cab,[s.n,s.stage,s.front]]))};
  });
}

// Целая проверка по всем положениям работает и когда длина по оси не меняется.
export function moved(a,b,x,y) {
  if (!x || !y) return sp;
  return sp.filter(n => !same(a.offsetPts(x,n),b.offsetPts(y,n)));
}

export function diffModels(a,b,{details=true}={}) {
  const direct = inputChanges(a.data,b.data);
  const left = index(a.CAB), right = index(b.CAB);
  const routes = [], sections = [], lengths = [], indirect = [], changed = new Set();
  const modified = new Set(direct.map(d => d.key+':'+d.id));
  const mark = (key,id) => {
    const ref = key+':'+id;
    if (modified.has(ref)) return;
    modified.add(ref);
    indirect.push({key,id});
  };
  const bound = boundRows(a);
  for (const [ref,{key,row}] of boundRows(b)) {
    if (!same(bound.get(ref)?.row,row)) mark(key,row.id);
  }
  for (const id of union(left,right)) {
    const x=left.get(id), y=right.get(id);
    const geometry = moved(a,b,x,y), axis = !same(route(x),route(y));
    if (axis || geometry.length) routes.push({id,axis,geometry,from:x?.walls,to:y?.walls});
    if (x?.type !== y?.type) sections.push({id,from:x?.type,to:y?.type});
    if (x?.len !== y?.len || x?.buy !== y?.buy) lengths.push({id,
      mm:delta(x?.len??0,y?.len??0),buyM:delta(x?.buy??0,y?.buy??0)});
    if (axis || geometry.length || x?.type !== y?.type || !same(x?.size,y?.size) || x?.buy !== y?.buy) {
      changed.add(id);
      mark('cables',id);
    }
  }
  for (const [id,it] of b.IT) {
    if (!same(a.IT.get(id)?.p,it.p)) mark('items',id);
  }
  for (const s of b.STACKS) if (s.ids.some(id => changed.has(id))) mark('stacks',s.id);
  const types = new Set([...Object.keys(a.byType),...Object.keys(b.byType)]);
  const byType = Object.fromEntries([...types].filter(k => a.byType[k] !== b.byType[k])
    .map(k => [k,delta(a.byType[k]??0,b.byType[k]??0)]));
  const result = {direct,indirect,routes,sections,lengths,changedCables:[...changed],
    lengthMm:delta(total(a,'len'),total(b,'len')),buyM:delta(total(a,'buy'),total(b,'buy')),byType};
  if (details) {
    const previous = collisions(a), next = collisions(b);
    result.conflicts = {added:[...next].filter(k => !previous.has(k)),removed:[...previous].filter(k => !next.has(k))};
    const x=installation(a), y=installation(b);
    result.montage = {before:x.stats,after:y.stats,
      changes:[...union(x.order,y.order)].filter(id => !same(x.order.get(id),y.order.get(id)))
        .map(id => ({id,from:x.order.get(id),to:y.order.get(id)}))};
  }
  return result;
}

export function formatDiff(d) {
  const signed = n => (n>0?'+':'')+n;
  const changes = d.direct.map(r => r.key+':'+r.id+' ('+r.change+')');
  return [
    'Правки · '+(changes.join(', ')||'нет'),
    'Косвенные изменения · '+d.indirect.length+' · изменённых трасс '+d.routes.length+' · сечений '+d.sections.length,
    'Длина '+signed(d.lengthMm.delta)+' мм · закупка '+signed(+d.buyM.delta.toFixed(6))+' м',
    ...Object.entries(d.byType).map(([k,v]) => k+' · '+signed(+v.delta.toFixed(6))+' м'),
    ...(d.conflicts ? ['Коллизии · новых '+d.conflicts.added.length+' · устранено '+d.conflicts.removed.length] : []),
    ...(d.montage ? ['Монтаж · изменённых шагов '+d.montage.changes.length] : []),
  ].join('\n');
}
