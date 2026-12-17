// Генераторы создают обычные планы редактора, не меняя ни граф, ни коллекции.
// Порядок обхода определяется входными записями и параметрами поиска.
import summary from '../../engine/summary.js';
import {CAPACITY_BOXES_PENDING} from '../../tools/check-boxes.mjs';

const axes = 'xyz';
const dist = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));
const patch = (key,id,set) => ({op:'update',key,id,set});
const cableInZone = (m,c,z) => !z || [c.from,c.to].some(id=>m.IT.get(id).zone===z);

function* steps({step,radius},minimum=0) {
  for (let i=Math.max(1,Math.ceil(minimum/step)); i*step<=radius; i++) {
    yield i*step;
    yield -i*step;
  }
}

// Выбираем всю связанную линию: иначе на поперечном смещении одного
// участка соседние рёбра того же направления превращаются в диагонали.
function followers(m,start,k) {
  const ids=new Set([start]);
  for (const id of ids) for (const {a,b} of m.data.edges) {
    if ((id===a || id===b) && m.NODES[a][k]===m.NODES[b][k]) ids.add(id===a?b:a);
  }
  return [...ids];
}

function* trunk(m,edge,o) {
  const a=m.NODES[edge.a], b=m.NODES[edge.b];
  for (const k of [0,1]) if (a[k]===b[k] && o.axis.includes(axes[k])) {
    const ids=followers(m,edge.a,k);
    for (const d of steps(o)) {
      yield ids.map(id=>({op:'move',key:'nodes',id,[axes[k]]:a[k]+d}));
    }
  }
}

function* box(m,it,o) {
  const links = [0,1].map(k=>(it.links??[]).filter(id=>m.NODES[id][k]===it.p[k])
    .flatMap(id=>followers(m,id,k)));
  function* at(dx,dy) {
    const move={op:'move-box',id:it.id}, related=new Map();
    for (const [k,d] of [dx,dy].entries()) if (d) {
      move[axes[k]]=it.p[k]+d;
      for (const id of links[k]) {
        if (!related.has(id)) related.set(id,{op:'move',key:'nodes',id});
        related.get(id)[axes[k]]=it.p[k]+d;
      }
    }
    yield [move];
    if (related.size) yield [move,...related.values()];
  }
  // Пробы на осях вблизи, в середине и у края области, затем квадратные
  // кольца сетки, отсечённые окружностью.
  const x=o.axis.includes('x'), y=o.axis.includes('y');
  const n=Math.floor(o.radius/o.step);
  function* axial(i) {
    const d=i*o.step;
    if (x) { yield* at(d,0); yield* at(-d,0); }
    if (y) { yield* at(0,d); yield* at(0,-d); }
  }
  const first=new Set([1,Math.ceil(n/2),n]);
  for (const i of first) if (i && i<=n) yield* axial(i);
  for (let i=1;i<=n;i++) {
    if (!first.has(i)) yield* axial(i);
    const d=i*o.step;
    if (x && y) for (let j=1; j<=i && Math.hypot(d,j*o.step)<=o.radius;j++) {
      for (const u of [-d,d]) for (const v of [-j*o.step,j*o.step]) {
        yield* at(u,v);
        if (j<i) yield* at(v,u);
      }
    }
  }
}

function* combinations(rows,n,start=0) {
  if (!n) { yield []; return; }
  for (let i=start; i<=rows.length-n; i++) {
    for (const tail of combinations(rows,n-1,i+1)) yield [rows[i],...tail];
  }
}

function nextId(model,stem) {
  let id=stem;
  for (let i=2; model.some(r=>r.id===id); i++) id=stem+'_'+i;
  return id;
}

function* split(m,it,o) {
  const load=summary.boxLoads(m).get(it.id), capacity=summary.boxCapacity(load);
  if (load.length<=capacity) return 'Коробка в пределах вместимости '+load.length+'/'+capacity;
  if (CAPACITY_BOXES_PENDING.includes(it.id)) {
    const q=m.data.issues.find(q=>q.items?.includes(it.id));
    return 'Сначала согласовать разделение '+it.id+(q?' · '+q.id+' '+q.t:'')+
      '. Снятие исключения CAPACITY_BOXES_PENDING требует отдельного решения';
  }
  const out=load.filter(c=>c.from===it.id);
  const count=Math.ceil((load.length-capacity)/(capacity-2));
  const min=load.length-capacity+1, max=Math.min(load.length-2,out.length,capacity-1);
  // Наиболее перспективные места — на осях отводов. Далее обычная сетка.
  function* positions() {
    const order=[0,1], edge=m.data.edges.find(e=>e.id===it.edgeId);
    if (edge && m.NODES[edge.a][1]!==m.NODES[edge.b][1]) order.reverse();
    for (const k of order) if (o.axis.includes(axes[k])) {
      const align=out.map(c=>m.IT.get(c.to).p[k]-it.p[k])
        .filter(d=>Math.abs(d)>=250 && Math.abs(d)*count<=o.radius);
      yield* [...new Set(align)].sort((a,b)=>Math.abs(a)-Math.abs(b)).map(d=>[k,d]);
    }
    for (const d of steps({...o,radius:o.radius/count},250)) {
      for (const k of [0,1]) if (o.axis.includes(axes[k])) yield [k,d];
    }
  }
  // При нескольких новых КР строим цепь, оставляя ёмкость для связок.
  for (const [k,d] of positions()) {
    const sorted=out.slice().sort((a,b)=>(m.IT.get(b.to).p[k]-m.IT.get(a.to).p[k])*Math.sign(d));
    const position=i=>it.p.map((v,j)=>k===j?v+d*i:v);
    const boxes=[];
    for (let i=1; i<=count; i++) {
      const id=nextId(m.ITEMS,it.id+'_part'+i);
      const from=i===1?it.id:boxes[i-2].id;
      boxes.push({id,p:position(i),lbl:it.lbl+' · '+(i+1),
        link:{id:nextId(m.CAB,'link_'+id),from}});
    }
    if (count===1) {
      for (let n=min; n<=max; n++) for (const part of combinations(sorted,n))
        yield [{op:'split-box',id:it.id,boxes:[{...boxes[0],cabs:part.map(c=>c.id)}]}];
    } else {
      const take=load.length-capacity+1;
      if (take>out.length) return 'Не хватает отводов для разделения коробки';
      const left=sorted.slice(0,take).map(c=>c.id);
      for (let i=count-1;i>=0;i--) boxes[i].cabs=left.splice(0,Math.min(left.length-i,i===count-1?capacity-1:capacity-2));
      yield [{op:'split-box',id:it.id,boxes}];
    }
  }
  return 'Нет подходящего разделения с расстоянием между центрами от 250 мм в заданной области';
}

function distanceToRoute(c,p) {
  return Math.min(...c.segs.map(({a,b})=>dist(p,p.map((v,k)=>
    Math.max(Math.min(a[k],b[k]),Math.min(Math.max(a[k],b[k]),v))))));
}

// Узлы оторванной ветки, например отвода к прибору, не дадут маршрут.
// Игнорировать чужие приборы в графе нужно так же, как при трассировке.
function accessible(m,c) {
  const reached=new Set(['X:'+c.from]);
  for (const u of reached) for (const e of m.G.adj.get(u)) {
    const v=e.a===u?e.b:e.a, owner=m.G.nodes.get(v).owner;
    if (!owner || owner===c.from || owner===c.to) reached.add(v);
  }
  return reached;
}

function* routes(m,c,o) {
  if (c.mode==='c') {
    yield patch('cables',c.id,{o:{...c.o,yfirst:c.o.yfirst?0:1}});
  }
  const reachable=accessible(m,c);
  if (c.mode!=='g') {
    if (reachable.has('X:'+c.to)) yield patch('cables',c.id,{mode:'g'});
  } else {
    if (c.o.via!==undefined) yield {op:'reroute',id:c.id,via:null};
    // Чередуем узлы вне прежнего пути и явные фиксации пути.
    const nodes=Object.entries(m.NODES).filter(([id])=>reachable.has(id)).map(([id,p])=>({id,d:distanceToRoute(c,p)}))
      .filter(r=>r.d<=o.radius && r.id!==c.o.via)
      .sort((a,b)=>a.d-b.d);
    const other=nodes.filter(n=>n.d), anchors=nodes.filter(n=>!n.d);
    for (let i=0;i<Math.max(other.length,anchors.length);i++) {
      for (const n of [other[i],anchors[i]]) if (n) yield {op:'reroute',id:c.id,via:n.id};
    }
  }
}

function* routeSet(m,cables,o) {
  // Чередуем одиночные маршруты и совместные изменения пары.
  const generators=cables.filter(c=>cableInZone(m,c,o.zone)).map(c=>routes(m,c,o));
  while (true) {
    const all=generators.map(g=>g.next().value).filter(Boolean);
    if (!all.length) return;
    for (let i=0;i<all.length;i++) {
      yield [all[i]];
      if (i+1<all.length) yield [all[i],all[i+1]];
    }
  }
}

function* permutations(ids) {
  if (ids.length===1) yield ids;
  else for (const id of ids) for (const tail of permutations(ids.filter(k=>k!==id))) yield [id,...tail];
}

function* stack(m,s) {
  const {id,cabs}=s;
  // R.iv — уже готовый индекс общих прямых, кабели с соседних этажей
  // и без совместного участка не попадают в перебор.
  const members=new Set(m.data.stacks.flatMap(t=>t.cabs));
  const overlap=new Map();
  for (const c of cabs) for (const {run} of m.CAB_BY_ID.get(c).segs) {
    if (run.ax===2) continue;
    const [a,b]=run.iv.get(c);
    for (const [other,[lo,hi]] of run.iv) {
      const cable=m.CAB_BY_ID.get(other);
      if (members.has(other) || cable.g==='QFD3' || cable.floorLen ||
          m.GROUPS[cable.g].k!==m.GROUPS[m.CAB_BY_ID.get(c).g].k) continue;
      const length=Math.min(b,hi)-Math.max(a,lo);
      if (length>=20) overlap.set(other,Math.max(length,overlap.get(other)??0));
    }
  }
  function* composition() {
    if (cabs.length>2) for (const cable of cabs) yield [{op:'stack-remove',id,cable}];
    for (const [cable] of [...overlap].sort((a,b)=>b[1]-a[1])) {
      const add={op:'stack-add',id,cable};
      if (cabs.length<4) yield [add];
      for (const old of cabs) yield [{op:'stack-remove',id,cable:old},add];
    }
  }
  const changes=composition();
  for (const order of permutations(cabs)) {
    if (s.order!=='listed' || order.some((c,i)=>c!==cabs[i])) {
      yield [{op:'stack-order',id,cabs:order}];
      const next=changes.next();
      if (!next.done) yield next.value;
    }
  }
  yield* changes;
}

function* height(m,target,o) {
  const stack=target.cabs, c=stack?null:m.CAB_BY_ID.get(target.id);
  // Без фиксированного dz ядро берёт min(разнос,20). Поиск ограничиваем
  // наибольшим фактическим шагом по всей шкале ползунка.
  const pitch=target.dz??20;
  if (stack && pitch<=0) throw new Error('Нужен положительный шаг яруса '+target.id);
  const upper=stack?stack.some(id=>m.CAB_BY_ID.get(id).floor===2):c.floor===2;
  const lower=!stack && c.segs.some(s=>s.a[2]>=3000 && s.a[2]<m.F2);
  if (!stack && !upper && !lower) return;
  for (const d of steps(o)) {
    if (stack) {
      if (upper) yield [patch('stacks',target.id,{lift:(target.lift??0)+d})];
      const level=d/pitch;
      if (Number.isInteger(level)) yield [patch('stacks',target.id,{heightBase:(target.heightBase??0)+level})];
    } else {
      if (upper) yield [patch('cables',c.id,{lift:(target.lift??0)+d})];
      if (lower) yield [patch('cables',c.id,{lowerLift:(target.lowerLift??0)+d})];
    }
  }
}

export function* candidates(m,kind,id,o) {
  if (o.plans) { yield* o.plans; return; }
  const item=m.IT.get(id), stackRow=m.data.stacks.find(s=>s.id===id);
  const c=m.data.cables.find(c=>c.id===id);
  switch (kind) {
    case 'box':
    case 'split':
      if (item?.k!=='box') throw new Error('Нет коробки '+id);
      return yield* (kind==='box'?box:split)(m,item,o);
    case 'trunk': {
      const edge=m.data.edges.find(e=>e.id===id);
      if (!edge) throw new Error('Нет ребра '+id);
      return yield* trunk(m,edge,o);
    }
    case 'group':
      if (id?.includes(',')) {
        const ids=[...new Set(id.split(',').map(x=>x.trim()))];
        if (ids.some(cid=>!m.CAB_BY_ID.has(cid))) throw new Error('Неизвестный кабель в '+id);
        return yield* routeSet(m,ids.map(cid=>m.CAB_BY_ID.get(cid)),o);
      }
      if (!Object.hasOwn(m.GROUPS,id)) throw new Error('Нет группы '+id);
      return yield* routeSet(m,m.CAB.filter(c=>c.g===id),o);
    case 'cable':
      if (!c) throw new Error('Нет кабеля '+id);
      return yield* routeSet(m,[m.CAB_BY_ID.get(id)],o);
    case 'stack':
      if (!stackRow) throw new Error('Нет стопки '+id);
      return yield* stack(m,stackRow);
    case 'height':
      if (!c && !stackRow) throw new Error('Нет кабеля или стопки '+id);
      return yield* height(m,stackRow??c,o);
    default: throw new Error('Нужен вид поиска box, split, cable, group, trunk, stack, height или plans с массивом plans');
  }
}
