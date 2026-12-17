(function(){
'use strict';

// Общее правило для карточек, ведомости, контекста и проверок (docs/areas/boxes.md).
const lightCapacity = 5, powerCapacity = 4;
const boxCapacity = cables => cables.every(c => c.s <= 1.5) ? lightCapacity : powerCapacity;

function boxLoads({ITEMS, CAB}) {
  const loads = new Map(ITEMS.filter(i => i.k === 'box').map(b => [b.id, []]));
  for (const c of CAB) {
    loads.get(c.from)?.push(c);
    if (c.to !== c.from) loads.get(c.to)?.push(c);
  }
  return loads;
}

// Чужие кабели в корпусе потолочной КР при любом разносе ползунка.
// Для исторических проверок ключом остаётся полная подпись кабеля.
function boxTransits(model, key = c => c.id) {
  const found = new Map(model.ITEMS.filter(b => b.k === 'box' && b.f === 'D').map(b => [b.id, new Set()]));
  for (let spacing = 0; spacing <= 40; spacing += 2) {
    const hulls = model.boxHulls(spacing);
    for (const c of model.CAB) {
      const points = model.offsetPts(c, spacing), r = model.OD[c.type] / 2, cable = key(c);
      for (const [id, hits] of found) {
        if (c.from === id || c.to === id || hits.has(cable)) continue;
        const {lo, hi} = hulls.get(id);
        for (let i = 1; i < points.length; i++) {
          const a = points[i-1], b = points[i];
          let k = 0;
          for (; k < 3; k++) if (!(Math.max(a[k], b[k]) > lo[k] - r + .01 && Math.min(a[k], b[k]) < hi[k] + r - .01)) break;
          if (k === 3) { hits.add(cable); break; }
        }
      }
    }
  }
  return found;
}

// У прохода свой ID. Совпадение подписей проходов не объединяет кабели двух стен.
function passageLoad(model, id) {
  const edges = new Set(model.data.edges.filter(e => e.passage === id).map(e => e.id));
  const lanes = new Set(), cables = [];
  for (const c of model.CAB) {
    const parts = c.segs.filter(s => edges.has(s.e?.edgeId));
    if (!parts.length) continue;
    cables.push(c.id);
    for (const s of parts) if (s.ax !== 2) lanes.add(s.run.lane.get(c.id));
  }
  return {cables, columns:lanes.size};
}

function questions(model, {boxes, loads, boxOver, k1Cabs, k1Sleeves, riserSleeves, floorTotal, fmt1}) {
  const {ITEMS, IT, GROUPS, CAB, CAB_BY_ID, UPSIZED, F2, NOT_ROUTED} = model;
  const floor1 = boxes.filter(b => b.floor !== 2);
  const ceiling = floor1.filter(b => b.f === 'D').length;
  const itemSets = {floor1Boxes:floor1, overCapacity:boxOver};
  const cableSets = {k1:k1Cabs, upsized:UPSIZED, floor:CAB.filter(c => c.floorLen > 0)};
  const collect = (fixed, computed) => [...new Set([...(fixed ?? []), ...(computed ?? []).map(c => c.id)])];
  const upsized = section => {
    const counts = new Map();
    for (const c of UPSIZED) if (c.s === section) counts.set(c.type, (counts.get(c.type) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a < b ? -1 : 1).map(([type,n]) => type + ' (' + n + ' шт.)').join(' и ') || '0 шт.';
  };
  const passage = q => {
    const {cables, columns} = passageLoad(model, q.passage);
    const n = cables.length, ending = n % 100 >= 11 && n % 100 <= 14 ? 'ей' : ['', 'ь', 'я', 'я', 'я'][n % 10] || 'ей';
    const where = columns === 3 ? 'в трёх колонках' : 'колонок — ' + columns;
    return n + ' кабел' + ending + (columns === 3 ? ' ' : ', ') + where;
  };
  // Геометрия на 21 разносе нужна лишь при чтении карточки с транзитом.
  // Пробный расчёт маршрута не несёт затрат на полный аудит.
  let transit;
  function withTransit() {
    if (!transit) transit = [...boxTransits(model)].filter(([,cables]) => cables.size).map(([id]) => IT.get(id));
    return transit;
  }
  const height = (q, n) => {
    const it = IT.get(q.items?.[n]);
    return it && it.p[2] - (it.floor === 2 ? F2 : 0);
  };
  const values = {
    k1Count:() => k1Cabs.length, k1Sleeves:() => k1Sleeves, k1Reserve:() => k1Sleeves + 1,
    lightCapacity:() => lightCapacity, powerCapacity:() => powerCapacity,
    overCapacity:() => boxOver.length, boxLoad:q => loads.get(q.items?.[0])?.length,
    boxCapacity:q => boxCapacity(loads.get(q.items?.[0]) ?? []),
    ceilingBoxes:() => ceiling === floor1.length ? 'все ' + ceiling : ceiling + ' из ' + floor1.length,
    transit:() => withTransit().length,
    transitFirst:() => withTransit().filter(b => b.floor !== 2).length,
    transitSecond:() => withTransit().filter(b => b.floor === 2).length,
    upsizedPower:() => upsized(4), upsizedLight:() => upsized(2.5),
    cableBuy:q => fmt1(CAB_BY_ID.get(q.cab?.[0]).buy), floorTotal:() => fmt1(floorTotal),
    socketPosts:q => ITEMS.filter(i => i.g === q.grp && i.k === 'sock').reduce((s,i) => s + (i.n || 1), 0),
    breaker:q => GROUPS[q.grp]?.b, passageLoad:passage,
    height:q => height(q,0), secondHeight:q => height(q,1),
    firstX:q => IT.get(q.items[0]).p[0], firstY:q => IT.get(q.items[0]).p[1],
    ledDrivers:() => model.U_DRIVERS.length, powerDiameter:() => fmt1(model.OD['3×4']),
    riserSleeves:() => riserSleeves, riserReserve:() => riserSleeves + 1,
    riserX:() => model.NODES.U_RMID?.[0], riserY:() => model.NODES.U_RMID?.[1],
    floor2:() => F2, unrouted:() => NOT_ROUTED,
  };
  function render(q, template) {
    const parts = template.split(/(\{\{[^{}]*\}\})/);
    const tokens = parts.map((part, i) => {
      if (!(i % 2)) {
        if (part.includes('{{') || part.includes('}}')) throw new Error('Некорректный шаблон issues:' + q.id);
        return part;
      }
      const key = part.slice(2,-2);
      if (!Object.hasOwn(values,key)) throw new Error('Неизвестный показатель ' + part + ' в issues:' + q.id);
      return values[key];
    });
    const format = () => tokens.map(t => typeof t === 'string' ? t : t(q)).join('');
    return template.includes('{{transit') ? format : format();
  }
  return (model.data.issues ?? []).map(q => {
    const {itemSet, cableSet, passage, ...card} = q;
    if (itemSet) card.items = collect(q.items, itemSets[itemSet]);
    if (cableSet) card.cab = collect(q.cab, cableSets[cableSet]);
    for (const field of ['t','p','note']) {
      if (q[field] === undefined) continue;
      const text = render(q, q[field]);
      if (typeof text === 'string') card[field] = text;
      else Object.defineProperty(card, field, {enumerable:true, get:text});
    }
    return card;
  });
}

function summarize(model) {
  const {ITEMS,IT,CAB,OD,SIZING,F2} = model;
  // Проход стояка определяется по линии, пересекающей отметку второго этажа.
  const riserCabs=CAB.filter(c=>c.segs.some(({a,b})=>Math.min(a[2],b[2])<F2&&Math.max(a[2],b[2])>=F2));
  const riserArea=riserCabs.reduce((sum,c)=>sum+Math.PI/4*OD[c.type]**2,0);
  const riserSleeves=Math.ceil(riserArea/(Math.PI/4*45**2*0.4));
  const k1Cabs=CAB.filter(c=>c.k1);
  // Варочная идёт своей гильзой (docs/areas/sections.md): в заполнение общих гильз не входит.
  const k1Area=k1Cabs.filter(c=>!SIZING.SEPARATE.has(c.g)).reduce((s,c)=>s+Math.PI/4*Math.pow(OD[c.type]||10,2),0);
  const k1Sleeves=Math.max(1,Math.ceil(k1Area/(Math.PI/4*45*45*0.4)));
  const wallCounts={};for(const c of CAB) for(const w of c.walls) wallCounts[w]=(wallCounts[w]||0)+1;
  const byType={};for(const c of CAB){byType[c.type]=(byType[c.type]||0)+c.buy;}
  const floorTotal=CAB.reduce((s,c)=>s+c.floorLen,0)/1000;
  const lengthMm = CAB.reduce((sum,c) => sum + c.len, 0);
  const buyM = CAB.reduce((sum,c) => sum + c.buy, 0);
  const conduitM = floorTotal * 1.1;
  const boxes=ITEMS.filter(i=>i.k==='box');

  const loads = boxLoads(model);
  const boxOver = boxes.filter(b => loads.get(b.id).length > boxCapacity(loads.get(b.id)));
  const posts=ITEMS.filter(i=>['sock','ip','sockS'].includes(i.k)).reduce((s,i)=>s+(i.n||1),0);
  const fmt1=v=>v.toFixed(1).replace('.',',');
  const labelOf=id=>{if(id==='PANEL')return 'Щит';if(id==='RISER')return '2 этаж';const it=IT.get(id);return it?(it.k==='box'?it.lbl:it.lbl+(it.room?' · '+it.room:'')):id;};

  const allIssues = questions(model, {boxes, loads, boxOver, k1Cabs, k1Sleeves, riserSleeves, floorTotal, fmt1});
  const ISSUES = allIssues.filter(q => q.card !== false);
  return {riserCabs,riserSleeves,k1Cabs,k1Sleeves,wallCounts,byType,floorTotal,lengthMm,buyM,conduitM,
    boxes,boxOver,posts,fmt1,labelOf,ISSUES,allIssues};
}

if(typeof module!=='undefined' && module.exports)module.exports={summarize,boxCapacity,boxLoads,boxTransits,passageLoad};
else Object.assign(window.HouseEngine??={}, {summarize,boxTransits,boxCapacity,boxLoads,passageLoad});
})();
