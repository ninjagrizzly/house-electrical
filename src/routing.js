// Граф трасс, маршруты, стопки и раскладка пучков: STACK_LAYOUT, CAB, RUNS, STK, STZ, U_LIFTS, offsetPts.
// Части модели подключаются обычными скриптами по порядку и делят одну область имён.
'use strict';

/* =====================================================================
   ГРАФ ТРАСС И МАРШРУТЫ
   ===================================================================== */
// Исходные семейства выше задают кабели; ниже — окончательная монтажная разбивка до построения графа.
// Рецепт: имя, индексы кабелей исходного семейства (с нуля), базовый ярус, опции.
// order:'listed' сохраняет дальний отвод над ранним внутри каждой новой колонки.
// heightBase сдвигает весь горизонтальный ход; liftSource наследует отметки межэтажных вводов.
const STACK_LAYOUT=[
 ["Магистраль кухни и ввод света санузла",[
  // laneAt на антресоли: стопка занимает полосу не ближе своего ряда подъёма после гильз K1 (три кабеля — третья полоса),
  // иначе нижние кабели на верхнем повороте проходят сквозь подъём верхнего. У стопки ПММ ниже — вторая полоса.
  ["Силовые кухни",[0,1,2],-6,{"laneAt":[[1,3455,3260,2]]}],
  // minPitch и grow: ввод света санузла (нижний) на 0,5 мм ниже — над ним у щита проходит нижний силовой кухни 3×4.
  ["Свет кухни и санузла",[3,4],-4,{"minPitch":11.5,"grow":"down"}]
 ]],
 ["Холл и котельная: свет, проходные, лестница и питание котла",[
  // Питание и межэтажный проходной каждой КР холла — своя колонка: проходной на +3337, у плиты, питание ниже
  // (+3249 у b21_P, +3238 у b23). Колонки идут со стороны холла: на y5440 (от щита до H1 и дальше к HP0) — в полосах 2–3,
  // между отводами на юг у H1 (кондиционер, C3) и кабелями к K1; без laneAt кабели к K1 встают южнее и у H1 проходят
  // под колонками. Проходные в двух полосах, а не одной колонкой: у щита они пересекают ноги веера всех кабелей к K1,
  // и над силовыми кухни (+3326) остаётся одна свободная отметка +3337. Питание b21_P выше питания b23: ввод от b21_h
  // с юга пересекает колонку b23, а ввод c0 к b20_h проходит у HW на +3227 под ней.
  // На втором этаже колонки делят полосу прежней стопки проходных на разных отметках (U_LIFTS: +6613 у b23, +6602
  // у b21_P), у самого U_Hs (ход x3755) расходятся в соседние полосы: спуски не совпадают и обходят линию TPB у стены.
  ["Питание и проходной b21_P",[4,3],0,{"laneAt":[[0,5440,3260,3],[0,7400,6580,4],[1,4100,6580,4],[0,5600,6580,0],[1,3755,6580,-1]]}],
  ["Питание и проходной b23",[1,0],1,{"liftSource":"Холл: питание и проходной КР подсветки лестницы","laneAt":[[0,5440,3260,2],[0,7400,6580,4],[1,4100,6580,4],[0,5600,6580,0],[1,3755,6580,0]]}],
  ["Свет котельной и питание котла",[5,6,2],4,{"mixedReason":"Короткий общий ход в котельной к светильнику и КР котла; кабель котла не имеет другого совместного силового хода."}]
 ]],
 ["Кухня: розетки, фартук и свет",[
  ["Три отвода света кухни",[0,1,2],1,{}]
 ]],
 ["Западная стена: розетки и шторы",[
  ["Розетки и шторы западной стены",[0,3,1,2],1,{}]
 ]],
 ["Юг: розетки, свет, кондиционер, бризер, робот и штора",[
  ["Свет юга и столовой",[7,6,5],-4,{}],
  // -7: кабель кондиционера сворачивает к своей оси спуска поперёк стопки света юга и дважды пересекал LN2 на +3293.
  // laneAt: на оси y5440 от щита, как раньше; иначе линия LN2 от b21_P (ход западнее H1) занимает ось, и у щита
  // стопка делает лишний шаг в 20 мм.
  ["Кондиционер, бризер и робот",[1,2,0],-7,{"laneAt":[[0,5440,3260,0]]}],
  ["Розетки и штора столовой",[4,3],1,{}]
 ]],
 // Трасса в прихожую вдоль стены котельной (x5680) и её поворот вдоль дальней стены (y7826). Порядок полос от стены:
 // дальние отводы света — начинаются у КР b21_HE на оси; силовые — домофон уходит к стене котельной, розетка спускается
 // у угла; управление и местный свет — спот и LED шкафа уходят в сторону от стены, не пересекая остальных.
 ["Прихожая: розетки, мастер-выключатель и домофон",[
  // minPitch и grow: ввод b20_h 3×4 (нижний) на 0,6 мм ниже, +3226,4: между холодильником 3×4 на +3238 и светом котельной на +3216.
  ["Силовые прихожей",[2,1,3],1,{"minPitch":11.3,"grow":"down","laneAt":[[1,5680,3260,1],[0,7826,3260,1]]}]
 ]],
 ["Кухня: ПММ, розетка под окном, холодильник, розетки и роутер",[
  // Базовый ярус −1: фартук K_F2 лёг над прежней тройкой, отметки QF13 → QF34 → QF4 от щита не изменились.
  ["ПММ, розетка под окном и холодильник",[0,1,2,3],-1,{"dz":11,"laneAt":[[1,3455,3260,1]]}],
  // Колонка идёт в своей полосе: кабели в холле лежат в порядке ухода за K1 (север, запад, юг), и прежний сдвиг
  // колонки под соседние полосы (columnShift) не нужен — она больше не встаёт на ось спуска к споту HS6.
  ["Питание розеток и роутера кухни",[4,5],6,{"dz":11}]
 ]],
 ["Прихожая: свет и выключатель от b21_HE",[
  ["Дальние отводы света прихожей",[1,0],-1,{"laneAt":[[1,5680,3260,0],[0,7826,3260,0]]}],
  // -2: ввод b21_h → b21_HE (+3249) проходит между поперечными кабелями щита у узла HW, мастер-выключатель (+3282) — над ними.
  // Кабель в прихожую (5×1,5) идёт от b21_HE, ввод в неё приходит снизу: шаг 16,5 вниз от мастер-выключателя (+3282)
  // держит ввод на прежних +3249, кабель в прихожую — между ними.
  ["Управление и местный свет прихожей",[2,3],-2,{"minPitch":16.5,"grow":"down","prepend":[["M","SW_EM","PANEL"]],"laneAt":[[1,5680,3260,2],[0,7826,3260,2]]}]
 ]],
 ["Стояк 2 этажа: свет и розетки коридора и санузлов",[
  ["Вводы света второго этажа",[0,1,2,5],0,{"lift":88}],
  // lift 29, а не 33: вводы 3×4 проходят под кондиционером и спальней 3×4 с зазором по наружным диаметрам.
  ["Вводы розеток коридора и санузлов",[3,4],3,{"lift":29}]
 ]],
 ["2 этаж: Спальня: прикроватный блок и ряды спотов",[
  ["Спальня: прикроватный блок и дальние споты",[0,1,2,3],0,{}]
 ]],
 ["2 этаж: Детский санузел: выключатель и LED-драйверы",[
  ["Детский санузел: три драйвера",[0,1,2],0,{}],
  ["Детский санузел: четвёртый драйвер и выключатель",[3,4],3,{}]
 ]],
];
for(const [source,parts] of STACK_LAYOUT){
 const index=STACKS.findIndex(s=>s.n===source),original=STACKS[index];
 if(!original)throw new Error('Не найдена исходная стопка: '+source);
 const made=parts.map(([n,indices,heightBase,options])=>{
  const {prepend=[],...opts}=options;
  return {...original,n,order:'listed',liftSource:source,heightBase,cabs:[...prepend,...indices.map(i=>original.cabs[i])],...opts};
 });
 STACKS.splice(index,1,...made);
}
// Исключения: непрерывный местный монтажный проход важнее разделения по типу нагрузки.
Object.assign(STACKS.find(s=>s.n==="Зал: свет и шторы от K1"),{"heightBase":-1,"mixedReason":"Непрерывный совместный путь света и маломощного привода шторы через тесный узел K1; разделение добавляет колонку в проходе."});
Object.assign(STACKS.find(s=>s.n==="2 этаж: Детский санузел: розетка и споты"),{"mixedReason":"Два непрерывных кабеля одного южного ввода над лёгкой перегородкой: общий обход сохраняет узкую монтажную полосу у санузла."});
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const nrm=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];};
const G={nodes:new Map(),adj:new Map(),edges:[]};
function addNode(id,p,owner){G.nodes.set(id,{id,p,owner:owner||null});G.adj.set(id,[]);}
function addEdge(a,b,o){const e={id:'e'+G.edges.length,a,b,o:o||{}};e.len=dist(G.nodes.get(a).p,G.nodes.get(b).p);G.edges.push(e);G.adj.get(a).push(e);G.adj.get(b).push(e);return e;}
const NP=id=>G.nodes.get(id).p;
const IT=new Map(ITEMS.map(i=>[i.id,i]));
if(IT.size!==ITEMS.length)throw new Error('Повторяющийся id точки: '+ITEMS.filter((it,i)=>ITEMS.findIndex(j=>j.id===it.id)!==i).map(it=>it.id).join(', '));
const TAN={E:[0,1],W:[0,1],N:[1,0],S:[1,0],D:[1,0],U:[1,0]};
// последний шаг к точке, сдвинутой от линии спуска по двум осям: сначала меньший сдвиг, потом больший
function hopTo(push,c,p){const dx=Math.abs(p[0]-c[0]),dy=Math.abs(p[1]-c[1]);if(dx>0.5&&dy>0.5)push(dx<dy?[p[0],c[1],p[2]]:[c[0],p[1],p[2]]);push(p.slice());}

for(const [id,p] of Object.entries(NODES)) addNode(id,p,null);
const recs=EDGES.map(([a,b,o])=>({a,b,o:o||{},splits:[]}));
const findRec=(a,b)=>recs.find(r=>(r.a===a&&r.b===b)||(r.a===b&&r.b===a));
const proj={};
for(const it of ITEMS){
  if(!it.at) continue;
  const r=findRec(it.at[0],it.at[1]); if(!r){console.warn('нет участка',it.id);continue;}
  const A=NODES[r.a],B=NODES[r.b],wp=it.wp||[it.p[0],it.p[1]];
  const dx=B[0]-A[0],dy=B[1]-A[1],L2=dx*dx+dy*dy,Lm=Math.sqrt(L2);
  const t=L2?((wp[0]-A[0])*dx+(wp[1]-A[1])*dy)/L2:0;
  const axis=Math.abs(dx)>=Math.abs(dy)?'x':'y';
  if(t*Lm<=2) proj[it.id]={node:r.a,axis};
  else if((1-t)*Lm<=2) proj[it.id]={node:r.b,axis};
  else { r.splits.push({t,id:it.id}); proj[it.id]={axis}; }
}
let sn=0;
for(const r of recs){
  r.splits.sort((x,y)=>x.t-y.t);
  const A=NODES[r.a],B=NODES[r.b],Lm=dist(A,B),chain=[r.a];
  let lastT=-9,lastId=null;
  for(const s of r.splits){
    if(lastId&&(s.t-lastT)*Lm<3){proj[s.id].node=lastId;continue;}
    const id='S'+(sn++);
    addNode(id,[A[0]+(B[0]-A[0])*s.t,A[1]+(B[1]-A[1])*s.t,A[2]+(B[2]-A[2])*s.t],null);
    chain.push(id);proj[s.id].node=id;lastT=s.t;lastId=id;
  }
  chain.push(r.b);
  for(let i=0;i<chain.length-1;i++) addEdge(chain[i],chain[i+1],Object.assign({base:r.a+'-'+r.b},r.o));
}
for(const it of ITEMS){
  addNode('X:'+it.id,it.p,it.id);
  const pr=proj[it.id];
  if(pr&&pr.node){
    const P0=NP(pr.node),wp=it.wp||[it.p[0],it.p[1]],tz=it.approachZ??P0[2];
    let c=P0.slice();const pts=[];
    const push=q=>{if(Math.abs(q[0]-c[0])+Math.abs(q[1]-c[1])+Math.abs(q[2]-c[2])>0.5){pts.push(q);c=q;}};
    // approachZ: перед боковым подходом опускаемся снаружи балки до её низа.
    if(it.approachZ!=null)push([c[0],c[1],tz]);
    if(pr.axis==='x'){push([c[0],wp[1],tz]);push([wp[0],wp[1],tz]);} else {push([wp[0],c[1],tz]);push([wp[0],wp[1],tz]);}
    push([wp[0],wp[1],it.p[2]]);hopTo(push,[wp[0],wp[1],it.p[2]],it.p);
    let prev=pr.node;
    if(!pts.length) addEdge(prev,'X:'+it.id,{stub:it.id,tan:TAN[it.f],laneShift:it.stubShift});
    pts.forEach((q,k)=>{const last=k===pts.length-1;const id=last?'X:'+it.id:'T:'+it.id+':'+k;if(!last)addNode(id,q,it.id);addEdge(prev,id,{stub:it.id,tan:TAN[it.f],laneShift:it.stubShift});prev=id;});
  }
  // связь точки с узлом: сначала отход от стены, потом вдоль неё, потом по вертикали
  if(it.links) for(const l of it.links){
    const o={link:it.id,tan:TAN[it.f],center:(it.k==='panel'||it.k==='riser')?1:0},q=NP(l);
    let c=it.p.slice();const pts=[];
    const push=v=>{if(Math.abs(v[0]-c[0])+Math.abs(v[1]-c[1])+Math.abs(v[2]-c[2])>0.5){pts.push(v);c=v;}};
    if(it.f==='E'||it.f==='W'){push([q[0],c[1],c[2]]);push([q[0],q[1],c[2]]);} else {push([c[0],q[1],c[2]]);push([q[0],q[1],c[2]]);}
    push(q.slice());
    let prev='X:'+it.id;
    if(!pts.length) addEdge(prev,l,o);
    pts.forEach((v,k)=>{const last=k===pts.length-1;const id=last?l:'T:'+it.id+':L'+k;if(!last)addNode(id,v,it.id);addEdge(prev,id,o);prev=id;});
  }
}
// санузел (без ниши стиральной машины): транзитом через него не идём, в его потолок заходят только кабели к его точкам (ПУЭ 7.1.47)
const inWC=p=>p[2]<F2&&p[0]>=5794&&p[0]<=7835&&p[1]>=3976&&p[1]<=5276&&!(p[0]>7065&&p[1]>4636);
function dijkstra(src,dst){
  const so=G.nodes.get(src).owner,doo=G.nodes.get(dst).owner,wcOK=inWC(NP(src))||inWC(NP(dst));
  const D=new Map([[src,0]]),prev=new Map(),done=new Set(),pq=[[0,src]];
  while(pq.length){
    let bi=0;for(let i=1;i<pq.length;i++) if(pq[i][0]<pq[bi][0]) bi=i;
    const [d,u]=pq.splice(bi,1)[0];
    if(done.has(u)) continue; done.add(u); if(u===dst) break;
    for(const e of G.adj.get(u)){
      const v=e.a===u?e.b:e.a,nv=G.nodes.get(v);
      if(nv.owner&&nv.owner!==so&&nv.owner!==doo) continue;
      if(!wcOK&&inWC(nv.p)) continue;
      const nd=d+e.len*(e.o.floor?1.5:1)+1;
      if(nd<(D.has(v)?D.get(v):Infinity)){D.set(v,nd);prev.set(v,{u,e});pq.push([nd,v]);}
    }
  }
  if(!prev.has(dst)) return null;
  const path=[];let cur=dst;
  while(cur!==src){const {u,e}=prev.get(cur);path.unshift({from:u,to:cur,e});cur=u;}
  return path;
}
function roomAt(x,y){
  if(x>5794&&x<7835&&y>3976&&y<5276) return 'wc';
  if(x>3755&&x<5715&&y>6525&&y<7826) return 'pr';
  if(x>5794&&y>5355&&y<7826) return 'kot';
  return 'main';
}
const SPOTZ={wc:2450,pr:3240,kot:3300,main:3215};
function wPts(A,B,z,lead){
  const a=A.p,wp=B.wp||[B.p[0],B.p[1]];const pts=[a.slice()];let c=a.slice();
  const push=q=>{if(dist(q,c)>0.5){pts.push(q);c=q;}};
  // Короткий выход из коробки к соседнему монтажному слою стены.
  if(lead){push([c[0]+lead[0],c[1],c[2]]);push([c[0],c[1]+lead[1],c[2]]);}
  // Отдельная отметка настенного отвода; концы и место коробки сохраняются.
  if(z!=null)push([c[0],c[1],z]);
  if(A.f==='E'||A.f==='W'){push([c[0],wp[1],c[2]]);push([wp[0],wp[1],c[2]]);} else {push([wp[0],c[1],c[2]]);push([wp[0],wp[1],c[2]]);}
  push([wp[0],wp[1],B.p[2]]);hopTo(push,[wp[0],wp[1],B.p[2]],B.p);return pts;
}
function cPts(A,B,yfirst,z){
  // z — отдельная отметка потолочного отвода, если стандартная высота пересекает соседний пучок.
  const sz=z??(B.floor===2?F2+2890:SPOTZ[roomAt(B.p[0],B.p[1])]);const pts=[A.p.slice()];let c=A.p.slice();
  const push=q=>{if(dist(q,c)>0.5){pts.push(q);c=q;}};
  push([c[0],c[1],sz]);
  const target=B.floor===2&&B.wp?[B.wp[0],B.wp[1],B.p[2]]:B.p;
  if(yfirst){push([c[0],target[1],sz]);push([target[0],target[1],sz]);} else {push([target[0],c[1],sz]);push([target[0],target[1],sz]);}
  push(target.slice());if(target!==B.p)hopTo(push,target,B.p);return pts;
}
const fmtS=s=>String(s).replace('.',',');
// ось участка: 0 — x, 1 — y, 2 — вертикаль
const axOf=(a,b)=>{const d=[Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]),Math.abs(b[2]-a[2])];return d[0]>=d[1]&&d[0]>=d[2]?0:d[1]>=d[2]?1:2;};
// страховка: косой участок раскладываем на осевые (вниз — сначала по горизонтали, вверх — сначала по вертикали)
function orthoSegs(segs,c){
  const out=[];
  for(const q of segs){
    const moved=[0,1,2].filter(i=>Math.abs(q.b[i]-q.a[i])>0.5);
    if(moved.length<2){out.push(Object.assign(q,{ax:axOf(q.a,q.b)}));continue;}
    console.warn('косой участок',c.id,q.key);
    const order=q.b[2]<q.a[2]?[0,1,2]:[2,0,1];let p=q.a.slice();
    order.filter(i=>moved.includes(i)).forEach((i,k)=>{const n=p.slice();n[i]=q.b[i];out.push({a:p,b:n,key:q.key+'#'+k,e:q.e,ax:i});p=n;});
  }
  return out;
}
/* Лишний поворот у конца: перед спуском к точке кабель идёт «вдоль — вбок — снова вдоль» (или так же после подъёма
   от точки). Меняем два последних горизонтальных участка местами: кабель по своей оси доходит до оси спуска и один раз
   сворачивает вбок. Только над потолком (или в полу), без проходов через стены и гильз, если новые участки не задевают
   стены и балку. Сдвигается либо короткий боковой участок (до 500 мм) не дальше чем на 600 мм,
   либо длинный участок трассы, но не дальше чем на 150 мм (кабель уходит к стене, вдоль которой шёл). Точки с флагом niche (вывод в нише штор) не трогаем: кабель заходит в нишу
   только в самой точке, а не идёт вдоль неё; с флагом keep — там, где кабели приходят и уходят лентой и перестановка
   дала бы пересечения (цепочка приводов штор). */
const ceilZ=(x,y,height=0)=>{for(const [x0,y0,x1,y1,z] of (height>=F2?U_CEILS:CEILS)) if(x>=x0&&x<=x1&&y>=y0&&y<=y1) return z; return null;};
const hiddenAt=p=>{if(p[2]<0)return true;const z=ceilZ(p[0],p[1],p[2]);return z==null?p[2]>=3000:p[2]>=z-0.5;};
const segInWall=(a,b)=>[...WALLS,...U_WALLS].some(w=>{const B=[[w[1],w[3]],[w[2],w[4]],[w[5],w[6]]];
  for(let k=0;k<3;k++){const lo=Math.min(a[k],b[k]),hi=Math.max(a[k],b[k]);if(hi<=B[k][0]+0.5||lo>=B[k][1]-0.5)return false;}return true;});
const segHidden=(a,b)=>[0,0.25,0.5,0.75,1].every(t=>hiddenAt([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]]));
function dirGroups(S){const G=[];S.forEach((q,i)=>{const s=Math.sign(q.b[q.ax]-q.a[q.ax]),g=G[G.length-1];if(g&&g.ax===q.ax&&g.s===s)g.i1=i;else G.push({ax:q.ax,s,i0:i,i1:i});});return G;}
function fixEndJog(S,tag){
  const G=dirGroups(S);if(G.length<4)return false;
  const [A,B,C,D]=G.slice(-4);
  if(D.ax!==2||A.ax===2||B.ax===2||C.ax===2||A.ax!==C.ax||A.s!==C.s||B.ax===A.ax)return false;
  for(let i=B.i0;i<=C.i1;i++){const e=S[i].e;if(e&&(e.o.wall||e.o.sleeve||e.o.link))return false;}
  const P1=S[B.i0].a,P3=S[C.i1].b;if(Math.abs(P1[2]-P3[2])>0.5)return false;
  const lenG=g=>Math.abs(S[g.i1].b[g.ax]-S[g.i0].a[g.ax]),lb=lenG(B),lc=lenG(C);
  // сдвигаем либо короткий боковой участок (до 500 мм), либо длинный, но не дальше чем на 150 мм (до стены вдоль трассы)
  if(lc>600||Math.min(lb,lc)>=500||(lb>=500&&lc>150))return false;
  const P1n=P1.slice();P1n[C.ax]=P3[C.ax];
  if(!segHidden(P1,P1n)||!segHidden(P1n,P3)||segInWall(P1,P1n)||segInWall(P1n,P3))return false;
  S.splice(B.i0,C.i1-B.i0+1,{a:P1,b:P1n,key:tag+'a',e:null,ax:C.ax},{a:P1n,b:P3,key:tag+'b',e:null,ax:B.ax});
  return true;
}
function straighten(c){
  const rev=S=>S.slice().reverse().map(q=>Object.assign({},q,{a:q.b,b:q.a}));
  // у коробок пока не выпрямляем: их переносим на потолок, там маршруты поменяются целиком
  const to=IT.get(c.to),fr=IT.get(c.from),ok=it=>it&&!it.niche&&!it.keep&&it.k!=='box';
  for(let k=0;k<3&&ok(to)&&fixEndJog(c.segs,'j:'+c.id+':e'+k+':');k++);
  if(ok(fr)){let R=rev(c.segs),ch=false;for(let k=0;k<3&&fixEndJog(R,'j:'+c.id+':s'+k+':');k++)ch=true;if(ch)c.segs=rev(R);}
}
const CAB=[];
LINKS.forEach(([g,from,to,mode,o],i)=>{
  o=o||{};const gr=GROUPS[g];const cores=o.cores||3;
  const c={id:'c'+i,g,from,to,mode,o,cores,s:gr.s,type:cores+'×'+fmtS(gr.s),floor:IT.get(to)?.floor===2||IT.get(from)?.floor===2?2:1};
  let segs=[];
  if(mode==='g'){
    // via — узел, через который кабель обязан пройти, когда кратчайший путь к коробке пересёк бы магистраль.
    const part=o.via?[dijkstra('X:'+from,o.via),dijkstra(o.via,'X:'+to)]:[dijkstra('X:'+from,'X:'+to)];
    const path=part.every(Boolean)?part.flat():null;
    if(!path){console.warn('нет маршрута',c);}
    else segs=path.map(st=>({a:NP(st.from),b:NP(st.to),key:st.e.id,e:st.e}));
  } else {
    const A=IT.get(from),B=IT.get(to);const pts=mode==='w'?wPts(A,B,o.z,o.sourceLead):cPts(A,B,o.yfirst,o.z);
    for(let k=0;k<pts.length-1;k++) segs.push({a:pts[k],b:pts[k+1],key:'u:'+c.id+':'+k,e:null});
  }
  c.segs=orthoSegs(segs.filter(q=>dist(q.a,q.b)>0.5),c);
  straighten(c);
  c.len=c.segs.reduce((s,q)=>s+dist(q.a,q.b),0);
  let cum=0;for(const q of c.segs){cum+=dist(q.a,q.b);q.rem=c.len-cum;}
  c.floorLen=c.segs.filter(q=>q.e&&q.e.o.floor).reduce((s,q)=>s+dist(q.a,q.b),0)+c.segs.filter(q=>q.a[2]<0&&q.b[2]<0&&!(q.e&&q.e.o.floor)).reduce((s,q)=>s+dist(q.a,q.b),0);
  c.walls=[...new Set(c.segs.filter(q=>q.e&&q.e.o.wall).map(q=>q.e.o.wall))];
  c.k1=c.segs.some(q=>q.e&&q.e.o.sleeve);
  const endRes=id=>id==='PANEL'?0.6:id==='RISER'?0:0.25;
  c.buy=Math.ceil(((c.len/1000+endRes(from)+endRes(to)+(to==='RB'?1:0))*1.1)*10)/10;
  CAB.push(c);
});
// кабель → стопка и уровень в ней (0 — верхний, самый длинный)
const STK=new Map();
STACKS.forEach((S,si)=>{S.cabs.map(([g,f,t,lbl])=>CAB.find(c=>c.g===g&&c.from===f&&c.to===t&&(lbl==null||c.o.lbl===lbl))).filter(Boolean)
  .sort((a,b)=>b.len-a.len).forEach((c,l)=>STK.set(c.id,{s:si,lvl:l}));});
const BUN=new Map();
for(const c of CAB) for(const q of c.segs){if(!BUN.has(q.key))BUN.set(q.key,[]);BUN.get(q.key).push({c,rem:q.rem});}
const LANE=new Map();
for(const [k,arr] of BUN){arr.sort((x,y)=>(y.rem-x.rem)||(x.c.id<y.c.id?-1:1));const m=new Map();arr.forEach((x,i)=>m.set(x.c.id,i));LANE.set(k,m);}
function perpOf(a,b,tan){const dx=b[0]-a[0],dy=b[1]-a[1],h=Math.hypot(dx,dy);if(h>1)return [-dy/h,dx/h,0];const t=tan||[1,0];return [t[0],t[1],0];}
/* Раскладка пучков. Трасса — прямая линия, по которой идут участки одного или нескольких кабелей (горизонтальная или стояк).
   На горизонтальной трассе кабель получает одну полосу на всю длину: сначала самый длинный по этой трассе,
   дальше остальные в свободные полосы. Поэтому на прямой нет ступенек, а ответвляющийся кабель уходит с края.
   Полосы откладываются в сторону от стен. Стояк берёт смещения у горизонталей, в которые он переходит,
   и гнётся как лента, без поперечных перескоков. */
const RUNS=[];
const overlap=(a,b)=>Math.min(a[1],b[1])-Math.max(a[0],b[0])>0.5;
{
  // трасса — участки разных кабелей на одной прямой, которые перекрываются или стыкуются
  const lineOf=q=>q.ax===2?'2|'+Math.round(q.a[0])+'|'+Math.round(q.a[1]):q.ax+'|'+Math.round(q.a[1-q.ax])+'|'+Math.round(q.a[2]);
  const byLine=new Map();
  for(const c of CAB) for(const q of c.segs){const L=lineOf(q);if(!byLine.has(L))byLine.set(L,[]);byLine.get(L).push({c,q,t:[Math.min(q.a[q.ax],q.b[q.ax]),Math.max(q.a[q.ax],q.b[q.ax])]});}
  for(const arr of byLine.values()){
    arr.sort((x,y)=>x.t[0]-y.t[0]);let R=null,end=-Infinity;
    for(const s of arr){
      if(!R||s.t[0]>end+1){R={ax:s.q.ax,segs:[],iv:new Map(),lane:new Map(),side:[0,0,0],off:new Map()};RUNS.push(R);end=-Infinity;}
      end=Math.max(end,s.t[1]);R.segs.push(s);s.q.run=R;
      const v=R.iv.get(s.c.id);R.iv.set(s.c.id,v?[Math.min(v[0],s.t[0]),Math.max(v[1],s.t[1])]:s.t.slice());
    }
  }
}
// Порядок в стопке: сверху тот, кто дольше идёт вместе с остальными, снизу — кто уходит раньше. Считаем общий путь:
// на каждой горизонтали — часть участка кабеля, где рядом идёт другой кабель этой стопки.
// Стопка действует только на горизонталях под потолком, в антресоли и в гильзах K1 (от +2690; minZ — для низкого потолка санузла), не на отводах по стенам;
// zone стопки [x0,y0,x1,y1] — ещё и только внутри неё. order:'listed' — явный порядок cabs сверху вниз,
// если кабели приходят из разных мест и длина общего пути до комнаты не отражает дальность ухода внутри неё.
const stkZone=(si,R)=>{const z=STACKS[si].zone,p=R.segs[0].q.a;if(p[2]<(STACKS[si].minZ??2690)||p[2]>(STACKS[si].maxZ??Infinity))return false;
  // После верхнего обхода стены ванной два спуска идут в отдельных полосах до своих корпусов.
  // Стопка на общей оси здесь пересекла бы более ранний спуск со следующим кабелем.
  // Это относится к отводам света; розеточные кабели продолжаются вместе до северной стены.
  if(p[2]>=F2&&R.ax===1&&p[0]===3200&&R.segs.some(s=>STK.get(s.c.id)?.s===si&&['U_Vs','U_VL1'].includes(s.c.to)))return false;if(!z)return true;let t0=Infinity,t1=-Infinity;
  for(const iv of R.iv.values()){t0=Math.min(t0,iv[0]);t1=Math.max(t1,iv[1]);}
  const lo=p.slice(),hi=p.slice();lo[R.ax]=t0;hi[R.ax]=t1;return lo[0]>=z[0]-1&&hi[0]<=z[2]+1&&lo[1]>=z[1]-1&&hi[1]<=z[3]+1;};
STACKS.forEach((S,si)=>{const ms=[...STK.entries()].filter(([,v])=>v.s===si).map(([id])=>CAB.find(c=>c.id===id));
  const common=c=>{let L=0;for(const R of RUNS){if(R.ax===2||!R.iv.has(c.id)||!stkZone(si,R))continue;const a=R.iv.get(c.id);
    const os=ms.filter(m=>m!==c&&R.iv.has(m.id)).map(m=>R.iv.get(m.id));if(!os.length)continue;
    const cut=[...new Set([a[0],a[1],...os.flat()])].filter(t=>t>=a[0]&&t<=a[1]).sort((x,y)=>x-y);
    for(let i=0;i+1<cut.length;i++){const t=(cut[i]+cut[i+1])/2;if(os.some(o=>o[0]<t&&o[1]>t))L+=cut[i+1]-cut[i];}}return L;};
  ms.map(c=>({c,L:common(c),order:S.cabs.findIndex(([g,f,t,lbl])=>c.g===g&&c.from===f&&c.to===t&&(lbl==null||c.o.lbl===lbl))}))
    .sort((a,b)=>S.order==='listed'?a.order-b.order:(b.L-a.L)||(b.c.len-a.c.len))
    .forEach((x,l)=>{const st=STK.get(x.c.id);st.lvl=l;st.n=ms.length;});});
const sideAx=R=>R.side[0]?0:R.side[1]?1:2,W_MAX=40;
// Сторона полос: отводы по стене от коробки ложатся друг под другом на стене, остальное — в сторону от стен.
function runSide(R){
  const ax=R.ax,la=1-ax,c=R.segs[0].q.a,v=[0,0,0];
  // Веер стояка заканчивается до магистрали гардероба. Полосы этой магистрали только к югу:
  // тогда её горизонтали не прорезают продолжающиеся вертикали соседних стопок.
  if(ax===0&&c[1]===7400&&c[2]>=F2+2800){v[1]=1;return v;}
  if(R.segs.every(s=>!s.q.e&&s.c.mode==='w')){v[2]=-1;return v;}
  const cnt=new Map(),keyOf=s=>s.q.e?s.q.e.id:s.q.key;let w=0,def=1,t0=Infinity,t1=-Infinity;
  for(const s of R.segs) cnt.set(keyOf(s),(cnt.get(keyOf(s))||0)+1);
  for(const s of R.segs){const n=cnt.get(keyOf(s));if(n>w){w=n;const e=s.q.e;def=Math.sign((e?perpOf(NP(e.a),NP(e.b),e.o.tan):perpOf(s.q.a,s.q.b,null))[la])||1;}}
  for(const iv of R.iv.values()){t0=Math.min(t0,iv[0]);t1=Math.max(t1,iv[1]);}
  // полоса пучка шириной wd: сколько поперечных отрезков от оси пересекают стену (точки, где ось сама в стене, как в гильзе, не считаем)
  // и нет ли рядом параллельной трассы, в чьи полосы мы залезем. Стена весит больше соседа.
  const wd=Math.max(160,R.iv.size*20+20),near=RUNS.filter(Q=>Q!==R&&Q.ax===ax&&Math.abs(Q.segs[0].q.a[2]-c[2])<1);
  const inWall=(p,lo,hi)=>WALLS.some(w=>{const B=[[w[1],w[3]],[w[2],w[4]],[w[5],w[6]]];
    for(let k=0;k<3;k++){const r=k===la?[lo,hi]:[p[k],p[k]];if(r[1]<=B[k][0]||r[0]>=B[k][1])return false;}return true;});
  const hits=s=>{let h=0;for(let i=0;i<=8;i++){const p=[0,0,c[2]];p[ax]=t0+(t1-t0)*i/8;p[la]=c[la];
      if(inWall(p,c[la]-1,c[la]+1))continue;
      const lo=s>0?c[la]+30:c[la]-wd,hi=s>0?c[la]+wd:c[la]-30;if(inWall(p,lo,hi))h+=3;}
    for(const Q of near){const d=(Q.segs[0].q.a[la]-c[la])*s;if(d<=0.5||d>wd+Q.iv.size*20+20)continue;
      for(const iv of Q.iv.values()) if(overlap(iv,[t0,t1])){h+=10;break;}}
    return h;};
  const hp=hits(1),hm=hits(-1);v[la]=hp===hm?def:hp<hm?1:-1;return v;
}
/* Полосы горизонтальной трассы. Кабель держит одну полосу на всю длину трассы, поэтому на прямой нет ступенек.
   Порядок подбирается как у линий на схеме метро: для пары кабелей идём вдоль их общего пути в обе стороны
   до места, где они расходятся. Кто там уходит наружу пучка, тот и лежит снаружи на всём общем пути; на углах
   порядок переносится как есть или зеркально, смотря в какую сторону раскладываются две трассы. Так пучок
   гнётся лентой, а пересечение остаётся только там, где кабели действительно меняются местами.
   Внутри этих условий ближе к оси трассы кладётся тот, что идёт по ней дальше. Конец кабеля удлиняем на его
   смещение в трассе, куда он сворачивает, если оно выводит конец наружу: так на Т-образном узле кабели не ложатся
   в одну полосу, а кабель, который после угла расходится с соседом, не перескакивает в другую полосу. */
{
  const CB0=new Map(CAB.map(c=>[c.id,c])),W=W_MAX,hR=RUNS.filter(R=>R.ax!==2);
  hR.forEach(R=>R.side=runSide(R));
  const VIS=new Map();   // кабель → трасса → [первый, последний] номер участка
  for(const c of CAB){const m=new Map();c.segs.forEach((q,i)=>{if(!q.run)return;const v=m.get(q.run);if(!v)m.set(q.run,[i,i]);else v[1]=i;});VIS.set(c.id,m);}
  const ext=(c,R)=>{
    const S=c.segs,[i0,i1]=VIS.get(c.id).get(R),iv=R.iv.get(c.id),e=[0,0];
    for(const [ii,dir] of [[i0,-1],[i1,1]]){
      let j=ii+dir;while(j>=0&&j<S.length&&S[j].ax===2)j+=dir;
      if(j<0||j>=S.length||S[j].run===R||sideAx(S[j].run)!==R.ax)continue;
      // удлиняем, только если смещение на соседней трассе выводит угол за конец интервала; если оно внутрь,
      // кабель и так начинается позже и соседу не мешает (иначе на углу появляется лишняя ступенька по высоте)
      const N=dir<0?S[ii].a:S[ii].b,k=S[j].run.lane.get(c.id)||0,m=Math.abs(N[R.ax]-iv[0])<Math.abs(N[R.ax]-iv[1])?0:1,sg=S[j].run.side[R.ax];
      if(m===0?sg<0:sg>0) e[m]=k*W;
    }
    return e;
  };
  // полоса на предыдущей трассе с той же поперечной осью: если она свободна, кабель сохраняет её и идёт без ступеньки
  const pref=(c,R)=>{const S=c.segs;const i0=S.findIndex(q=>q.run===R);let j=i0-1;while(j>=0&&S[j].ax===2)j--;
    if(j<0)return null;const Q=S[j].run;return Q!==R&&Q.ax!==2&&sideAx(Q)===sideAx(R)&&Q.side[sideAx(Q)]===R.side[sideAx(R)]?(Q.lane.get(c.id)??null):null;};
  // где кабель покидает трассу X, если идти по ней в сторону dir, и какой участок пути дальше
  const farEnd=(c,X,dir)=>{const S=c.segs,[i0,i1]=VIS.get(c.id).get(X),fw=Math.sign(S[i0].b[X.ax]-S[i0].a[X.ax])||1,f=fw===dir;
    const i=f?i1:i0,g=S[i],N=f?g.b:g.a;return {t:N[X.ax],N,j:i+(f?1:-1),step:f?1:-1,next:S[i+(f?1:-1)],c};};
  // куда уходит кабель с трассы X: s=+1 наружу пучка, −1 к оси, 0 вверх, вниз или конец; v — направление ухода
  const sideOf=(E,X)=>{const q=E.next;if(q&&q.ax===2&&q.run.pitchCap)return {s:-1};
    if(!q||q.ax===2||q.ax===X.ax)return {s:0};const la=sideAx(X);
    const v=Math.sign(E.step>0?q.b[q.ax]-q.a[q.ax]:q.a[q.ax]-q.b[q.ax]);return {s:Math.sign(v*X.side[la]),q,v};};
  // перенос порядка с трассы X на трассу Y через общий угол: +1 тот же, −1 зеркальный
  const carry=(X,dir,Y,vY)=>{if(X.ax===Y.ax)return Math.sign(dot(X.side,Y.side))||1;
    const u=[0,0,0],v=[0,0,0];u[X.ax]=-dir;v[Y.ax]=vY;return dot(Y.side,u)===dot(X.side,v)?1:-1;};
  // Стопка, закреплённая в первой полосе трассы X (laneAt с полосой 0), лежит у её оси.
  const axisPinned=(c,X)=>{const st=STK.get(c.id);
    return !!st&&(STACKS[st.s].laneAt||[]).some(p=>p[3]===0&&X.ax===p[0]&&X.segs[0].q.a[1-X.ax]===p[1]&&X.segs[0].q.a[2]===p[2]);};
  // порядок a относительно b на трассе X при движении из точки t в сторону dir: +1 a снаружи, −1 a ближе к оси, 0 неизвестно.
  // Второе число — номер участка кабеля a, где они расходятся: по нему все общие трассы пары выбирают одну и ту же точку
  const walk=(X,a,b,t,dir,depth)=>{const r=walk0(X,a,b,t,dir,depth);return Array.isArray(r)?r:[r,-1];};
  const walk0=(X,a,b,t,dir,depth)=>{
    if(depth>40)return 0;
    const A=farEnd(a,X,dir),B=farEnd(b,X,dir),da=(A.t-t)*dir,db=(B.t-t)*dir;
    // оба из веера над щитом: места в веере сами расставляются по этому порядку, отсюда сведений нет
    const fan=E=>E.next&&E.next.ax===2&&E.next.run.pitchCap;
    if(fan(A)&&fan(B))return 0;
    // Сосед уходит вниз или кончается раньше, а стопка первой полосы идёт по оси дальше: сосед лежит снаружи.
    // Так стопка проходных держит полосу у стены на всём пути от щита, хотя за спуском K1 сворачивает вдоль балки.
    if(Math.abs(da-db)>0.5){const first=da<db?A:B,rest=da<db?B:A,s=sideOf(first,X).s||(axisPinned(rest.c,X)?1:0);return [s*(da<db?1:-1),A.j];}
    const sa=sideOf(A,X),sb=sideOf(B,X);
    if(sa.s!==sb.s)return [sa.s&&sb.s?(sa.s>sb.s?1:-1):(sa.s||-sb.s),A.j];
    if(sa.s){if(!sa.q||!sb.q)return 0;const Y=sa.q.run;if(sb.q.run!==Y||!Y.lane)return 0;const [r,j]=walk(Y,a,b,A.N[Y.ax],sa.v,depth+1);return [carry(X,dir,Y,sa.v)*r,j];}
    // оба уходят в один стояк: проходим его насквозь до следующей горизонтали
    if(A.next&&B.next&&A.next.ax===2&&A.next.run===B.next.run){
      const hz=(c,E)=>{const S=c.segs;let j=E.j;while(j>=0&&j<S.length&&S[j].ax===2)j+=E.step;return S[j]||null;};
      const qa=hz(a,A),qb=hz(b,B);if(!qa||!qb||qa.run!==qb.run||qa.run.ax===2)return 0;
      const Z=qa.run,ent=A.step>0?qa.a:qa.b,vZ=Math.sign(A.step>0?qa.b[Z.ax]-qa.a[Z.ax]:qa.a[Z.ax]-qa.b[Z.ax]);
      const entB=B.step>0?qb.a:qb.b,vB=Math.sign(B.step>0?qb.b[Z.ax]-qb.a[Z.ax]:qb.a[Z.ax]-qb.b[Z.ax]);
      if(Math.abs(entB[Z.ax]-ent[Z.ax])>0.5||vB!==vZ)return 0;
      const [r,j]=walk(Z,a,b,ent[Z.ax],vZ,depth+1);return [carry(X,dir,Z,vZ)*r,j];
    }
    return 0;
  };
  // если пара так и не расходится по сторонам (например, обе уходят в стояки), держим её порядок как на соседней
  // трассе, откуда они пришли вместе: через угол — прямо или зеркально, через общий стояк — так же
  const nextTogether=(X,a,b,t,dir)=>{
    const A=farEnd(a,X,dir),B=farEnd(b,X,dir);if(Math.abs(A.t-B.t)>0.5)return null;
    const sa=sideOf(A,X),sb=sideOf(B,X);
    if(sa.s&&sa.s===sb.s&&sa.q&&sb.q&&sa.q.run===sb.q.run)return {Y:sa.q.run,sg:carry(X,dir,sa.q.run,sa.v)};
    if(!sa.s&&!sb.s&&A.next&&B.next&&A.next.ax===2&&A.next.run===B.next.run){
      const hz=(c,E)=>{const S=c.segs;let j=E.j;while(j>=0&&j<S.length&&S[j].ax===2)j+=E.step;return S[j]||null;};
      const qa=hz(a,A),qb=hz(b,B);if(!qa||!qb||qa.run!==qb.run||qa.run.ax===2)return null;
      const Z=qa.run,vZ=Math.sign(A.step>0?qa.b[Z.ax]-qa.a[Z.ax]:qa.a[Z.ax]-qa.b[Z.ax]);
      return {Y:Z,sg:carry(X,dir,Z,vZ)};
    }
    return null;};
  const dist0=new Map();
  for(const c of CAB){let L=c.from==='PANEL'?0:1e6;for(const q of c.segs){if(q.run&&(!dist0.has(q.run)||dist0.get(q.run)>L))dist0.set(q.run,L);L+=dist(q.a,q.b);}}
  hR.sort((A,B)=>dist0.get(A)-dist0.get(B));
  const reach=(x,y)=>{const st=[x],seen=new Set([x]);while(st.length){const u=st.pop();if(u===y)return true;for(const v of u.nxt)if(!seen.has(v)){seen.add(v);st.push(v);}}return false;};
  for(let pass=0;pass<5;pass++) for(const R of hR){
    const A=[...R.iv.entries()].map(([id,iv])=>{const c=CB0.get(id),e=pass?ext(c,R):[0,0];
      return {id,c,iv,x:[iv[0]-e[0],iv[1]+e[1]],p:pass?pref(c,R):null,len:iv[1]-iv[0],pre:[],nxt:[]};});
    // стопка на этой трассе занимает одну полосу: раскладываем её представителя — верхний кабель, на всех трассах один и тот же,
    // чтобы порядок стопки с соседями считался по одному пути и на углах не расходился; остальным даём его полосу
    const stkRep=new Map();
    {const by=new Map();for(const a of A){const st=STK.get(a.id);if(!st||!stkZone(st.s,R))continue;if(!by.has(st.s))by.set(st.s,[]);by.get(st.s).push(a);}
     for(const ms of by.values()){if(ms.length<2)continue;const rep=ms.reduce((m,a)=>STK.get(a.id).lvl<STK.get(m.id).lvl?a:m);
       for(const a of ms){if(a===rep)continue;rep.x=[Math.min(rep.x[0],a.x[0]),Math.max(rep.x[1],a.x[1])];rep.iv=[Math.min(rep.iv[0],a.iv[0]),Math.max(rep.iv[1],a.iv[1])];stkRep.set(a.id,rep.id);}
       if(!R.stk)R.stk=new Set();ms.forEach(a=>R.stk.add(a.id));}
     for(let i=A.length-1;i>=0;i--) if(stkRep.has(A[i].id)) A.splice(i,1);}
    const edge=(a,b)=>{if(!a.nxt.includes(b)){a.nxt.push(b);b.pre.push(a);}};   // a ближе к оси, чем b
    if(pass===0||!R.cons){R.cons=[];
      for(let i=0;i<A.length;i++)for(let j=i+1;j<A.length;j++){const a=A[i],b=A[j];if(!overlap(a.iv,b.iv))continue;
        const o0=Math.max(a.iv[0],b.iv[0]),o1=Math.min(a.iv[1],b.iv[1]);
        // считаем от кабеля с меньшим номером, чтобы на всех общих трассах пары выбор был один и тот же
        const sw=a.id>b.id,p=sw?b:a,q=sw?a:b;
        const [f,jf]=walk(R,p.c,q.c,o0,1,0),[g,jg]=walk(R,p.c,q.c,o1,-1,0);
        // если концы требуют разного — пересечение неизбежно; ставим его у ближнего к началу пути расхождения,
        // а порядок на всём общем пути берём от дальнего
        const r=f&&g&&f!==g?(jf>jg?f:g):(f||g);
        if(r)R.cons.push(r>0?[q.id,p.id]:[p.id,q.id]);}}
    const byId=new Map(A.map(a=>[a.id,a]));for(const [x,y] of R.cons)edge(byId.get(x),byId.get(y));
    // порядок от оси наружу; если условия замкнулись в круг (пересечение неизбежно), нарушаем как можно меньше из них
    // (эвристика Идса — Лина — Смита: источники в начало, стоки в конец, иначе узел с наибольшим перевесом исходящих)
    const better=(a,b)=>((a.p!=null)-(b.p!=null))||(a.len-b.len)||(a.id<b.id?1:-1);
    const eades=()=>{const left=new Set(A),head=[],tail=[],din=a=>a.pre.filter(p=>left.has(p)).length,dout=a=>a.nxt.filter(p=>left.has(p)).length;
      while(left.size){
        let moved=true;
        while(moved){moved=false;
          const sinks=[...left].filter(a=>!dout(a));if(sinks.length){const z=sinks.reduce((m,a)=>better(a,m)<0?a:m);left.delete(z);tail.push(z);moved=true;continue;}
          const srcs=[...left].filter(a=>!din(a));if(srcs.length){const z=srcs.reduce((m,a)=>better(a,m)>0?a:m);left.delete(z);head.push(z);moved=true;}}
        if(!left.size)break;
        const z=[...left].reduce((m,a)=>{const d=dout(a)-din(a),dm=dout(m)-din(m);return d>dm||(d===dm&&better(a,m)>0)?a:m;});
        left.delete(z);head.push(z);
      }
      return head.concat(tail.reverse());};
    // сначала разрываем круги в обязательных условиях, иначе через них отсекутся все желательные
    {const o=eades(),ps=new Map(o.map((a,i)=>[a,i]));
     for(const a of A){a.nxt=a.nxt.filter(b=>ps.get(b)>ps.get(a));a.pre=a.pre.filter(b=>ps.get(b)<ps.get(a));}}
    const soft=[];
    for(let i=0;i<A.length;i++)for(let j=i+1;j<A.length;j++){const a=A[i],b=A[j];if(!overlap(a.iv,b.iv))continue;
      if(a.nxt.includes(b)||b.nxt.includes(a))continue;
      const o0=Math.max(a.iv[0],b.iv[0]),o1=Math.min(a.iv[1],b.iv[1]);
      const cand=[nextTogether(R,a.c,b.c,o1,-1),nextTogether(R,a.c,b.c,o0,1)].filter(n=>n&&n.Y.lane.has(a.id)&&n.Y.lane.has(b.id));
      cand.sort((m,n)=>dist0.get(m.Y)-dist0.get(n.Y));
      for(const n of cand){const d=n.Y.lane.get(a.id)-n.Y.lane.get(b.id);if(!d)continue;
        const outer=n.sg*Math.sign(d);soft.push(outer>0?[b,a]:[a,b]);break;}
    }
    for(const [x,y] of soft) if(!reach(y,x)) edge(x,y);
    const order=eades(),pos=new Map(order.map((a,i)=>[a,i]));
    const lane=new Map(),placed=[],free=(k,x)=>!placed.some(p=>p.k===k&&overlap(p.x,x));
    // laneAt [[ось, поперечная координата, Z, полоса], …]: стопка занимает заданную полосу этой трассы, остальные её обходят.
    // Две стопки с одной полосой делят колонку: так ввод вдоль балки продолжает первую полосу за коробками холла.
    for(const a of order){const st=STK.get(a.id),pin=st&&(STACKS[st.s].laneAt||[]).find(p=>R.ax===p[0]&&R.segs[0].q.a[1-R.ax]===p[1]&&R.segs[0].q.a[2]===p[2]);
      if(pin){a.pin=pin[3];placed.push({k:a.pin,x:a.x});lane.set(a.id,a.pin);}}
    for(const a of order){
      if(a.pin!=null)continue;
      let k=0;for(const p of a.pre) if(pos.get(p)<pos.get(a)&&overlap(p.x,a.x)) k=Math.max(k,lane.get(p.id)+1);
      // продолжение той же трассы через спуск (магистраль → гильзы K1) держит свою полосу, даже если ради этого
      // где-то нарушится порядок: перескок на спуске заметнее
      if(a.p!=null&&free(a.p,a.x))k=a.p;else while(!free(k,a.x))k++;
      placed.push({k,x:a.x});lane.set(a.id,k);
    }
    for(const [m,r] of stkRep) lane.set(m,lane.get(r));
    R.lane=lane;
  }
}
// Пара кабелей, которая проходит трассу целиком вместе, не должна меняться местами на входе и обратно на выходе. Так бывает,
// когда условия порядка замкнулись в круг и эвристика разорвала его на этой паре, а не на кабеле, который входит в пучок
// посередине трассы. Меняем такой паре полосы на этой трассе (участки у них одинаковые, места свободны), если от этого
// на углах трассы становится меньше пересечений.
{
  const TU=new Map();
  for(const c of CAB){const S=c.segs;for(let i=0;i<S.length-1;i++){const p=S[i],q=S[i+1];
    if(p.ax===2||q.ax===2||p.ax===q.ax||!p.run||!q.run||!p.run.lane||!q.run.lane)continue;
    const d1=Math.sign(p.b[p.ax]-p.a[p.ax]),d2=Math.sign(q.b[q.ax]-q.a[q.ax]),k=RUNS.indexOf(p.run)+'>'+RUNS.indexOf(q.run)+'@'+p.b.map(Math.round)+'|'+d1+d2;
    if(!TU.has(k)){const u=[0,0,0],v=[0,0,0];u[p.ax]=-d1;v[q.ax]=d2;
      TU.set(k,{X:p.run,Y:q.run,sg:dot(q.run.side,u)===dot(p.run.side,v)?1:-1,c:[]});}
    TU.get(k).c.push(c.id);}}
  const T=[...TU.values()];
  const bad=t=>{let n=0;for(let i=0;i<t.c.length;i++)for(let j=i+1;j<t.c.length;j++){const a=t.c[i],b=t.c[j];
    const ox=Math.sign(t.X.lane.get(a)-t.X.lane.get(b)),oy=Math.sign(t.Y.lane.get(a)-t.Y.lane.get(b));if(ox&&oy&&oy!==t.sg*ox)n++;}return n;};
  for(const R of RUNS){if(R.ax===2||!R.lane)continue;const ts=T.filter(t=>t.X===R||t.Y===R);if(ts.length<2)continue;
    const ids=[...R.iv.keys()].filter(id=>!(R.stk&&R.stk.has(id)));
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){const a=ids[i],b=ids[j],ia=R.iv.get(a),ib=R.iv.get(b);
      if(Math.abs(ia[0]-ib[0])>1||Math.abs(ia[1]-ib[1])>1)continue;
      if(ts.filter(t=>t.c.includes(a)&&t.c.includes(b)).length<2)continue;
      const sum=()=>ts.reduce((n,t)=>n+bad(t),0),n0=sum(),la=R.lane.get(a),lb=R.lane.get(b);
      R.lane.set(a,lb);R.lane.set(b,la);if(sum()>=n0){R.lane.set(a,la);R.lane.set(b,lb);}}}
}
// Высота кабеля стопки: на её трассах и дальше по горизонталям до первого спуска или подъёма. Кабель, ушедший из стопки
// вбок по потолку, идёт на своей высоте и не перескакивает на углу. Шаг по высоте — dz стопки, иначе разнос, но не больше 20 мм.
const STZ=new Map();
for(const c of CAB){const st=STK.get(c.id);if(!st)continue;const m=new Map(),S=c.segs;
  for(let i=0;i<S.length;){if(S[i].ax===2){i++;continue;}let j=i;while(j<S.length&&S[j].ax!==2)j++;
    if(S.slice(i,j).some(q=>q.run&&q.run.stk&&q.run.stk.has(c.id)))for(let k=i;k<j;k++)m.set(S[k],st.lvl);i=j;}
  STZ.set(c.id,m);}
const stkDz=(st,sp)=>STACKS[st.s].dz!=null?STACKS[st.s].dz:Math.min(sp,20);
// Шаг между ярусами: не меньше полусуммы наружных диаметров соседей (minPitch задаёт src/sizing.js под толстые кабели).
// Стопка раздаётся от своей середины: базовый ярус heightBase кратен dz, верх поднимается, низ опускается на половину прибавки,
// поэтому соседние ходы над и под стопкой теряют вдвое меньше зазора.
const stkPitch=(st,sp)=>Math.max(stkDz(st,sp),STACKS[st.s].minPitch||0);
const stkLevelZ=(st,lvl,sp)=>{const d=stkDz(st,sp),p=stkPitch(st,sp),g=STACKS[st.s].grow||'mid';return lvl*p-(g==='down'?0:g==='up'?1:0.5)*((st.n||1)-1)*(p-d);};
function laneOff(c,q,sp){
  // columnRun [ось, поперечная координата, Z] ограничивает сдвиг общей прямой, не перенося его в K1.
  // Отводы и спуски остаются у своих точек.
  if(q.run&&q.run.ax!==2){const st=STK.get(c.id),S=st&&STACKS[st.s],shift=S&&q.run.stk?.has(c.id)&&(!S.columnRun||(q.ax===S.columnRun[0]&&q.a[1-q.ax]===S.columnRun[1]&&q.a[2]===S.columnRun[2]))?S.columnShift||0:0;
    const k=(q.run.lane.get(c.id)||0)+shift,o=q.run.side.map(v=>v*k*sp);
    if(st&&STZ.get(c.id).has(q))o[2]-=stkLevelZ(st,STZ.get(c.id).get(q),sp)+(STACKS[st.s].heightBase||0)*stkDz(st,sp);   // стопка: друг под другом
    if(q.e&&q.e.o.laneShift)q.e.o.laneShift.forEach((v,k)=>o[k]+=v*sp);
    // Боковой ввод перед первой общей горизонталью; вертикаль наследует ту же полосу.
    if(q===c.segs[1]&&c.segs[0].ax===2&&c.o.entryShift)c.o.entryShift.forEach((v,k)=>o[k]+=v*sp);
    return o;}
  if(q.run&&q.run.off.has(c.id)){const k=q.run.pitchCap?Math.min(sp,q.run.pitchCap):sp;return q.run.off.get(c.id).map(v=>v*k);}
  const arr=BUN.get(q.key),n=arr.length;if(n<2)return [0,0,0];
  const idx=LANE.get(q.key).get(c.id),k=(q.e&&q.e.o.center)?idx-(n-1)/2:idx;
  const pp=q.e?perpOf(NP(q.e.a),NP(q.e.b),q.e.o.tan):perpOf(q.a,q.b,null);
  return [pp[0]*k*sp,pp[1]*k*sp,0];
}
// Стояк: поперечное смещение входящей горизонтали и выходящей. Если задана только одна ось, вторая свободна:
// кабели одного направления ставим рядом и при совпадении сдвигаем всю группу в сторону, куда она уходит.
/* Стояк над щитом: кабели выходят из верха щита в его ширину и поднимаются по стене плоским рядом.
   Слева уходящие на запад, в середине — на юг, справа — на восток. В западной группе крайним слева стоит тот,
   кто в потолочном пучке лежит ближе к стене, в восточной — наоборот: веер на потолке тогда без пересечений. */
function panelRiser(R){
  const P=IT.get('PANEL'),G={W:[],S:[],E:[]};
  for(const c of CAB){const i=c.segs.findIndex(q=>q.run===R);if(i<0)continue;
    const S=c.segs,j=i===0?1:i-1,q=S[j];if(!q){G.S.push({c,lane:0});continue;}
    const away=i===0?q.b[q.ax]-q.a[q.ax]:q.a[q.ax]-q.b[q.ax],lane=q.run.lane.get(c.id)||0;
    (q.ax===1?G.S:away<0?G.W:G.E).push({c,lane});}
  for(const g of Object.values(G)) g.sort((a,b)=>a.lane-b.lane||(a.c.id<b.c.id?-1:1));
  const nW=G.W.length,m=G.S.length,nE=G.E.length;
  G.W.forEach((x,r)=>R.off.set(x.c.id,[-(nW-r),0,0]));
  G.S.forEach((x,r)=>R.off.set(x.c.id,[r,0,0]));
  G.E.forEach((x,r)=>R.off.set(x.c.id,[m+nE-1-r,0,0]));
  R.pitchCap=(P.w||800)/2*0.95/Math.max(nW,m+nE,1);
}
for(const R of RUNS){
  if(R.ax!==2)continue;
  if(R.segs.some(s=>s.q.e&&s.q.e.o.link==='PANEL')){panelRiser(R);continue;}
  const info=[];
  for(const c of CAB){const i=c.segs.findIndex(q=>q.run===R);if(i<0)continue;
    const S=c.segs;let a=i-1,b=i+1;while(a>=0&&S[a].ax===2)a--;while(b<S.length&&S[b].ax===2)b++;
    const o=[0,0,0],fixed=[];let free=null,sign=1,src=null,len=0;
    for(const [j,out] of [[a,0],[b,1]]){if(j<0||j>=S.length)continue;const q=S[j],lat=sideAx(q.run);if(lat===2||fixed.includes(lat))continue;
      o[lat]=laneOff(c,q,1)[lat];
      // Вынос короткого отвода (stubShift) не переносит конечный спуск и саму розетку со стены.
      // Вынос целой магистрали, наоборот, переходит в спуск: иначе у каждой точки появляется колено.
      if(q.e&&q.e.o.stub&&q.e.o.laneShift&&IT.get(c.to)?.k!=='box'&&S.some(v=>v.run===R&&v.e?.o.stub===c.to))o[lat]-=q.e.o.laneShift[lat];
      fixed.push(lat);free=q.ax;src=RUNS.indexOf(q.run);len=Math.abs(q.b[q.ax]-q.a[q.ax]);sign=Math.sign(out?q.b[q.ax]-q.a[q.ax]:q.a[q.ax]-q.b[q.ax])||1;}
    info.push({id:c.id,o,iv:R.iv.get(c.id),grp:fixed.length===2?'fix':fixed.length?free+'|'+sign+'|'+src:'none',free,sign,len});
  }
  const placed=[],hit=(o,iv)=>placed.some(p=>Math.abs(p.o[0]-o[0])<0.01&&Math.abs(p.o[1]-o[1])<0.01&&overlap(p.iv,iv));
  const groups=new Map();info.forEach(x=>{if(!groups.has(x.grp))groups.set(x.grp,[]);groups.get(x.grp).push(x);});
  for(const x of groups.get('fix')||[]){placed.push(x);R.off.set(x.id,x.o);}
  const glen=xs=>Math.min(...xs.map(x=>x.len));
  [...groups.entries()].filter(([g])=>g!=='fix'&&g!=='none').sort((A,B)=>(glen(A[1])-glen(B[1]))||(B[1].length-A[1].length)).forEach(([,xs])=>{
    for(let s=0;s<80;s++){const cand=xs.map(x=>{const o=x.o.slice();o[x.free]=x.sign*s;return o;});
      if(cand.some((o,k)=>hit(o,xs[k].iv)))continue;xs.forEach((x,k)=>{x.o=cand[k];placed.push(x);R.off.set(x.id,x.o);});break;}
  });
  const e0=R.segs.find(s=>s.q.e),t=(e0&&e0.q.e.o.tan)||[1,0];
  for(const x of groups.get('none')||[]){for(let s=0;s<80;s++){const o=[t[0]*s,t[1]*s,0];if(!hit(o,x.iv)){x.o=o;placed.push(x);R.off.set(x.id,o);break;}}}
}
// Стопка на вертикали: её кабели стоят в ряд вдоль своей горизонтали. Порядок такой, чтобы на углу не пересекаться:
// если вертикаль ниже стопки, верхний кабель поворачивает ближе к краю горизонтали, нижний — глубже; если выше — наоборот.
for(const R of RUNS){
  if(R.ax!==2)continue;const by=new Map();
  for(const c of CAB){const st=STK.get(c.id);if(!st||!R.off.has(c.id))continue;const i=c.segs.findIndex(q=>q.run===R);if(i<0)continue;
    const S=c.segs;let prior=i-1,next=i+1;
    while(prior>=0&&S[prior].ax===2)prior--;while(next<S.length&&S[next].ax===2)next++;
    const upperFan=STACKS[st.s].fanAt==='upper'&&prior>=0&&next<S.length&&S[prior].ax!==S[next].ax;
    if(c.floor===2&&Math.min(c.segs[i].a[2],c.segs[i].b[2])>=F2){
      // У подъёма между перпендикулярными горизонталями обе координаты уже заданы их полосами.
      // Перестановка вдоль нижней стопки сбивает верхнюю полосу и создаёт решётку на переходе.
      if(prior>=0&&next<S.length&&S[prior].ax!==S[next].ax&&!upperFan)continue;}
    let h=null,before=false;
    const isRiser=c.floor===2&&Math.min(c.segs[i].a[2],c.segs[i].b[2])>=3000&&c.segs.slice(i,next).some(q=>Math.max(q.a[2],q.b[2])>F2);
    // Локальный обход стены двумя кабелями: веер ориентирован вдоль верхнего хода.
    // Так вертикали разнесены, а на нижнем ходе остаётся только короткий осевой ввод в ряд.
    const upper=upperFan?(S[prior].a[2]>S[next].a[2]?prior:next):null;
    const adjacent=upperFan?[[upper,upper===prior]]:isRiser?[[next,false],[prior,true]]:[[i-1,true],[i+1,false]];
    for(const [j,b] of adjacent){const q=c.segs[j];if(q&&q.ax!==2&&q.run&&q.run.stk&&q.run.stk.has(c.id)){h=q;before=b;break;}}
    if(!h)continue;const V=c.segs[i],N=before?h.b:h.a,u=[0,0,0];
    u[h.ax]=before?Math.sign(h.a[h.ax]-h.b[h.ax]):Math.sign(h.b[h.ax]-h.a[h.ax]);   // от угла вглубь горизонтали
    const below=(V.a[2]+V.b[2])/2<N[2],key=st.s+'|'+h.ax+'|'+u[h.ax]+'|'+below;
    if(!by.has(key))by.set(key,[]);by.get(key).push({id:c.id,lvl:st.lvl,ax:h.ax,sg:u[h.ax],below});}
  for(const ms of by.values()){if(ms.length<2)continue;const {ax,sg,below}=ms[0],ids=new Set(ms.map(m=>m.id));
    ms.sort((a,b)=>below?a.lvl-b.lvl:b.lvl-a.lvl);   // в порядке вглубь горизонтали
    const o0=R.off.get(ms[0].id),base=Math.min(...ms.map(m=>R.off.get(m.id)[ax]*sg)),la=[0,1].find(k=>k!==ax);
    // занятые места на этой вертикали: тот же поперечный ряд и перекрывающиеся по высоте
    const busy=(pos,iv)=>[...R.off.entries()].some(([id,o])=>!ids.has(id)&&Math.abs(o[la]-o0[la])<0.01&&Math.abs(o[ax]*sg-pos)<0.01&&overlap(R.iv.get(id),iv));
    for(let t=0;t<60;t++){const pos=ms.map((m,k)=>base+t+k);if(pos.some((q,k)=>busy(q,R.iv.get(ms[k].id))))continue;
      ms.forEach((m,k)=>{const o=R.off.get(m.id).slice();o[ax]=pos[k]*sg;R.off.set(m.id,o);});break;}}
}
// K1: ряд после гильз целиком на кухонной стороне балки. Сдвигаем ряд без перестановки:
// отражение отдельных X поменяло бы порядок и создало пересечения прямо в гильзах.
for(const R of RUNS){
  if(R.ax!==2)continue;const rows=new Map();
  for(const c of CAB){const q=c.segs.find(q=>q.run===R&&q.e&&q.e.o.fanSide);if(!q)continue;
    const [ax,sg]=q.e.o.fanSide,o=R.off.get(c.id),key=ax+'|'+sg+'|'+o[1-ax];
    if(!rows.has(key))rows.set(key,{ax,sg,ids:[]});rows.get(key).ids.push(c.id);}
  for(const {ax,sg,ids} of rows.values()){
    const shift=1-Math.min(...ids.map(id=>R.off.get(id)[ax]*sg));
    for(const id of ids){const o=R.off.get(id).slice();o[ax]+=sg*shift;R.off.set(id,o);}}
}
// Ввод от коробки в стопку — сбоку, иначе вертикаль пробивает продолжающиеся нижние кабели.
// Знак entryLane задаёт сторону относительно оси горизонтали, а не меняет положение самой коробки.
for(const c of CAB){if(!c.o.entryLane)continue;const v=c.segs[0],h=c.segs[1];
  if(!v||v.ax!==2||!h||h.ax===2)continue;
  const o=v.run.off.get(c.id).slice();o[1-h.ax]+=c.o.entryLane;v.run.off.set(c.id,o);
}
// Боковой порт исходящей линии из общей КР: не пробиваем соседние входящие кабели над корпусом.
for(const c of CAB){if(!c.o.sourceShift)continue;const v=c.segs[0];if(!v||v.ax!==2)continue;
 const o=v.run.off.get(c.id).slice();c.o.sourceShift.forEach((d,k)=>o[k]+=d);v.run.off.set(c.id,o);
}
// Поднятые настенные отводы выходят из одной коробки: нижний сворачивает первым, верхний — за ним.
// Без этого обычный распределитель вертикалей пересекает кабели над корпусом коробки.
for(const R of RUNS){
  if(R.ax!==2)continue;const by=new Map();
  for(const c of CAB){const [v,h]=c.segs;
    if(c.mode!=='w'||c.o.z==null||!v||!h||v.run!==R||v.ax!==2||h.ax===2||c.o.z<=v.a[2])continue;
    const sg=Math.sign(h.b[h.ax]-h.a[h.ax]),key=c.from+'|'+h.ax+'|'+sg;
    if(!by.has(key))by.set(key,[]);by.get(key).push({c,h,sg});}
  for(const ms of by.values()){
    if(ms.length<2)continue;
    ms.sort((a,b)=>(a.c.o.z+laneOff(a.c,a.h,1)[2])-(b.c.o.z+laneOff(b.c,b.h,1)[2]));
    ms.forEach(({c,h,sg},k)=>{const o=R.off.get(c.id).slice();o[h.ax]=-sg*k;R.off.set(c.id,o);});}
}
// Вводы в общий двухклавишный механизм остаются в пределах его подрозетника при любом разносе.
// Масштабируем весь ряд одинаково, чтобы крайние порты не сливались после ограничения.
for(const R of RUNS){if(R.ax!==2)continue;
 const limits=R.segs.map(s=>{const it=IT.get(s.q.e?.o.stub);return it&&(s.q.a[2]===it.p[2]||s.q.b[2]===it.p[2])?it.portLimit:undefined;}).filter(Number.isFinite);
 if(!limits.length)continue;
 const maxOffset=Math.max(1,...[...R.off.values()].flat().map(Math.abs));
 R.pitchCap=Math.min(R.pitchCap??Infinity,Math.min(...limits)/maxOffset);
}
// В котельной новые магистрали проходят выше старого отвода к стиральной машине.
// Сдвигается весь горизонтальный ход стопки, без перестановки её кабелей.
// Межэтажные проходные КР холла — на +3337 (77 и 88 от их ярусов): над всеми ногами веера щита, в том числе над
// силовыми кухни на +3326; на прежних +3326/+3315 проходной b21_P касается QF32 у щита.
const U_LOWER_LIFTS={
 'Холл и котельная: свет, проходные, лестница и питание котла':77,
 'Холл: питание и проходной КР подсветки лестницы':88,
 'Стояк 2 этажа: свет и розетки коридора и санузлов':44,
 'Стояк 2 этажа: кондиционер, бризер и детская':33
};
const U_LIFTS={
  // Над вводами прикроватной стопки; два резерва кинотеатра сохраняют разные отметки.
  "QF30 U_B30→U_BSCREEN резерв, согласовать ТЗ": 33,
  // Ниже отводов QF11 у КР ванной, с постоянной высотой на каждом нижнем ходе.
  "QF10 U_V10→U_V1": -11,
  "QF10 U_V10→U_V2": -11,
  "стопка: Стояк 2 этажа: свет и розетки коридора и санузлов": 44,
  "стопка: Стояк 2 этажа: кондиционер, бризер и детская": 33,
  "QF21 U_HL8→U_HL9": -10,
  "стопка: Стояк и восток котельной: кабинет, спальня, стиральная": 20,
  "QF30 U_G30→U_B30": -20,
  "стопка: 2 этаж: новые вводы, шторы, роутер и обогрев": 33,
  "QF31 U_G31→U_B31": -10,
  "QF20 U_H20→U_H1": 44,
  "QF29 U_O29→U_Os": -10,
  "QF30 U_B30→U_B2": 66,
  "стопка: Холл и котельная: свет, проходные, лестница и питание котла": 22,
  "стопка: Холл: питание и проходной КР подсветки лестницы": 33
};
// sourcePort фиксирует порт КР в миллиметрах: физический зазор не зависит от визуального разноса.
const segOff=(c,i,sp)=>{
 const off=laneOff(c,c.segs[i],sp);
 if(i===0&&c.segs[i].ax===2&&c.o.sourcePort)c.o.sourcePort.forEach((v,k)=>off[k]=v);
 // sourceBase — постоянная добавка в мм к шаговому смещению первого подъёма (зазор до балки при любом разносе).
 if(i===0&&c.segs[i].ax===2&&c.o.sourceBase)c.o.sourceBase.forEach((v,k)=>off[k]+=v);
 return off;
};
// Полилиния кабеля со смещением в пучке. Каждый участок идёт строго вдоль своей оси; на стыке либо общий угол,
// либо короткий поперечный перескок — тоже по осям.
function offsetPts(c,sp){
  const S=c.segs;if(!S.length)return [];
  const O=S.map((q,i)=>segOff(c,i,sp)),out=[add(S[0].a,O[0])];
  for(let i=0;i<S.length-1;i++){
    const N=S[i].b.slice(),oi=O[i],oj=O[i+1],ai=S[i].ax,aj=S[i+1].ax;
    if(ai===aj){
      // на прямом стыке точка нужна только для поперечного перескока, иначе угол дальше по трассе может оказаться позади неё
      if([0,1,2].every(k=>Math.abs(oj[k]-oi[k])<0.01))continue;
      let p=add(N,oi);out.push(p);
      for(let k=0;k<3;k++){if(k===ai||Math.abs(oj[k]-oi[k])<0.01)continue;p=p.slice();p[k]=N[k]+oj[k];out.push(p);}
    } else {
      const an=3-ai-aj,P=[0,0,0];P[ai]=N[ai]+oj[ai];P[aj]=N[aj]+oi[aj];P[an]=N[an]+oi[an];out.push(P);
      if(Math.abs(oi[an]-oj[an])>0.01){const P2=P.slice();P2[an]=N[an]+oj[an];out.push(P2);}
    }
  }
  out.push(add(S[S.length-1].b,O[O.length-1]));
  // Развязка пересечений 2 этажа: постоянная отметка на всём верхнем горизонтальном ходе кабеля.
  // Концы в приборах остаются на проектной высоте; вводы КР находятся внутри её корпуса.
  const key=c.floor===2&&['PANEL','b21_P','b23'].includes(c.from)?'стопка: '+(STACKS[STK.get(c.id).s].liftSource||STACKS[STK.get(c.id).s].n):c.g+' '+c.from+'→'+c.to+(c.o.lbl?' '+c.o.lbl:'');
  const stack=STK.get(c.id),lift=(stack&&STACKS[stack.s].lift)!=null?STACKS[stack.s].lift:U_LIFTS[key]||0;
  const lowerLift=c.floor===2&&['PANEL','b21_P','b23'].includes(c.from)?U_LOWER_LIFTS[STACKS[STK.get(c.id).s].liftSource||STACKS[STK.get(c.id).s].n]||0:0;
  if(lowerLift)out.forEach(p=>{if(p[2]>=3000&&p[2]<F2)p[2]+=lowerLift;});
  if(lift)out.forEach((p,i)=>{if(p[2]>=F2+2800&&p[2]<F2+3000&&!(i===0&&IT.get(c.from).k!=='box')&&!(i===out.length-1&&IT.get(c.to).k!=='box'))p[2]+=lift;});
  if(c.floor===2){
    // Драйвер на той же потолочной отметке: после переноса полосы сохраняем осевой ввод в его корпус.
    const a=out.at(-2),b=out.at(-1);
    if(a&&Math.abs(a[2]-b[2])>0.01&&(Math.abs(a[0]-b[0])>0.01||Math.abs(a[1]-b[1])>0.01))out.splice(out.length-1,0,[b[0],b[1],a[2]]);
    out.forEach(p=>p.forEach((v,k)=>p[k]=Math.round(v*1e6)/1e6));
  }
  return out;
}
// Корпус распаечной коробки при разносе sp охватывает концы всех её кабелей (+30 мм): со стороны стены или плиты
// не выступает за дальний конец, в помещение — не меньше 60 мм, по остальным осям — не меньше 100 мм.
// Один расчёт для вида (sizeBoxes) и для проверки «сквозь корпус КР не проходят чужие кабели».
const FACESIGN={E:[0,1],W:[0,-1],N:[1,-1],S:[1,1]};
function boxHulls(sp){
  const ends=new Map(),hulls=new Map();
  for(const c of CAB){const P=offsetPts(c,sp);if(!P.length)continue;
    for(const [id,p] of [[c.from,P[0]],[c.to,P[P.length-1]]]){const it=IT.get(id);if(!it||it.k!=='box')continue;if(!ends.has(id))ends.set(id,[]);ends.get(id).push(p);}}
  for(const it of ITEMS){if(it.k!=='box')continue;
    const pts=[it.p,...(ends.get(it.id)||[])],lo=[0,1,2].map(k=>Math.min(...pts.map(p=>p[k]))-30),hi=[0,1,2].map(k=>Math.max(...pts.map(p=>p[k]))+30);
    const [na,fs]=FACESIGN[it.f]||[2,1];
    if(fs>0){lo[na]=Math.min(...pts.map(p=>p[na]));hi[na]=Math.max(hi[na],lo[na]+60);}else{hi[na]=Math.max(...pts.map(p=>p[na]));lo[na]=Math.min(lo[na],hi[na]-60);}
    for(let k=0;k<3;k++){if(k===na)continue;if(hi[k]-lo[k]<100){const m=(lo[k]+hi[k])/2;lo[k]=m-50;hi[k]=m+50;}}
    hulls.set(it.id,{lo,hi});
  }
  return hulls;
}
