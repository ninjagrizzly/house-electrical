// Метрика пересечений отличает перехлёст в плане от запрещённого
// физического контакта. Последний проверяется отдельно и на всех разносах.
import {installation} from '../diff.mjs';
import {constraints} from '../constraints.mjs';

export const criteria = {
  'minimal-changes':['direct','indirect','movementMm'],
  length:['lengthMm'], purchase:['buyM'], cost:['cost'],
  crossings:['crossings'], passages:['passages','passageCount'],
  installation:['installation','returns','stages'], soft:['soft'],
};

function lines(model,id,spacing) {
  const c = model.CAB_BY_ID.get(id);
  if (!c) return [];
  const out = [], pts = model.offsetPts(c,spacing);
  for (let i=1; i<pts.length; i++) {
    const a=pts[i-1], b=pts[i];
    if (a[2]!==b[2] || (a[0]===b[0] && a[1]===b[1])) continue;
    const axis=a[0]===b[0]?1:0, at=a[1-axis], z=a[2];
    const last=out.at(-1);
    // Участки одной прямой часто порезаны проекциями соседних точек.
    if (last && last.axis===axis && last.z===z && last.at===at && last.end===a[axis]) {
      last.lo=Math.min(last.lo,b[axis]);
      last.hi=Math.max(last.hi,b[axis]);
      last.end=b[axis];
    } else out.push({id,axis,at,z,floor:z>=model.F2?2:1,end:b[axis],
      lo:Math.min(a[axis],b[axis]),hi:Math.max(a[axis],b[axis])});
  }
  return out;
}

// Горизонтальный отрезок попадает в ячейку по Y, вертикальный — по X.
// На запрос проверяем только встречные отрезки на том же этаже.
function index(segments) {
  const bins = new Map(), bin = v => Math.floor(v/250);
  for (const s of segments) {
    const key=[s.floor,s.axis,bin(s.at)].join('/');
    if (!bins.has(key)) bins.set(key,[]);
    bins.get(key).push(s);
  }
  return function* hits(s) {
    if (bin(s.hi)-bin(s.lo)>bins.size || !Number.isSafeInteger(bin(s.lo)) || !Number.isSafeInteger(bin(s.hi))) {
      for (const t of segments) if (s.id!==t.id && s.floor===t.floor && s.axis!==t.axis &&
          s.lo<t.at && t.at<s.hi && t.lo<s.at && s.at<t.hi) yield t;
      return;
    }
    for (let i=bin(s.lo);i<=bin(s.hi);i++) {
      for (const t of bins.get([s.floor,1-s.axis,i].join('/')) ?? []) {
        if (s.id!==t.id && s.lo<t.at && t.at<s.hi && t.lo<s.at && s.at<t.hi) yield t;
      }
    }
  };
}

export function crossingCounter(before,spacing) {
  const all=before.CAB.flatMap(c=>lines(before,c.id,spacing)), query=index(all);
  const pairs=[];
  for (const s of all) if (!s.axis) for (const t of query(s)) pairs.push([s.id,t.id]);
  return (after,diff) => {
    if (!diff) return pairs.length;
    if (before.F2!==after.F2 || spacing%2!==0) return crossingCounter(after,spacing)();
    // Вычитаем затронутые пары один раз. Временный индекс строится
    // только для изменившихся маршрутов, в том числе косвенных.
    const ids=new Set(diff.routes.map(r=>r.id));
    const updated=[...ids].flatMap(id=>lines(after,id,spacing)), local=index(updated);
    let total=pairs.length;
    for (const [a,b] of pairs) if (ids.has(a) || ids.has(b)) total--;
    for (const s of updated) {
      for (const t of query(s)) if (!ids.has(t.id)) total++;
      if (!s.axis) for (const t of local(s)) total++;
    }
    return total;
  };
}

function passageCount(m) {
  const byEdge=new Map(m.data.edges.filter(e=>e.passage).map(e=>[e.id,e.passage]));
  const used=new Set();
  let passages=0;
  for (const c of m.CAB) {
    const ids=new Set(c.segs.map(s=>byEdge.get(s.e?.edgeId)).filter(Boolean));
    passages+=ids.size;
    for (const id of ids) used.add(id);
  }
  return {passages,passageCount:used.size};
}

function cost(m,prices) {
  let sum=0;
  for (const [type,meters] of Object.entries(m.byType)) {
    if (!Object.hasOwn(prices,type)) throw new Error('Нет цены за метр кабеля '+type);
    sum+=prices[type]*meters;
  }
  if (!Number.isFinite(sum)) throw new Error('Неверная стоимость закупки');
  return sum;
}

function movement(before,model,diff) {
  let mm=0;
  for (const {key,id,change} of diff.direct) {
    if (change!=='edit') continue;
    const pos = m => key==='items'?m.IT.get(id).p:key==='nodes'?m.NODES[id]:null;
    const a=pos(before), b=pos(model);
    if (a && b) mm+=Math.hypot(...a.map((x,i)=>x-b[i]));
  }
  return mm;
}

export function measurements(before,options) {
  const count=crossingCounter(before,options.spacing);
  const fields=options.prefer.flatMap(k=>criteria[k]);
  function montage({cost,returns,stages}) {
    return {installation:cost,returns,stages};
  }
  function measure(m,report) {
    const diff=report?.diff;
    const result={
      direct:diff?.direct.length??0,indirect:diff?.indirect.length??0,
      routes:diff?.routes.length??0,sections:diff?.sections.length??0,
      movementMm:diff?movement(before,m,diff):0,
      lengthMm:m.CAB.reduce((n,c)=>n+c.len,0),buyM:m.CAB.reduce((n,c)=>n+c.buy,0),
      crossings:count(m,diff),...passageCount(m),
      soft:report?.validation.warnings.length??constraints(m.data).filter(r=>r.level==='soft'&&!r.ok).length,
    };
    if (options.prices) result.cost=cost(m,options.prices);
    if (diff?.montage) {
      Object.assign(baseline,montage(diff.montage.before));
      Object.assign(result,montage(diff.montage.after));
    } else if (fields.includes('installation')) {
      Object.assign(result,montage(installation(m).stats));
    }
    return result;
  }
  function compare(a,b) {
    for (const k of fields) if (a.metrics[k]!==b.metrics[k]) return a.metrics[k]-b.metrics[k];
    return a.iteration-b.iteration;
  }
  const baseline=measure(before);
  return {baseline,measure,compare};
}
