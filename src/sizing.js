// Сечения кабелей: допустимый длительный ток с поправками на способ прокладки, группу и температуру и выбор сечения.
// Части модели подключаются обычными скриптами по порядку и делят одну область имён.
'use strict';

/* =====================================================================
   СЕЧЕНИЯ. Условие защиты от перегрузки: ток автомата In не больше допустимого тока Iz на всей длине кабеля
   (ГОСТ Р 50571.4.43, п. 433.1; ПУЭ 3.1.9). Iz — по ГОСТ Р 50571.5.52-2011 (МЭК 60364-5-52): медь, ПВХ 70 °C,
   две нагруженные жилы, табл. B.52.2; группа — табл. B.52.17, строка 1 «пучком» (стопки по четыре кабеля соприкасаются,
   зазор между полосами при монтаже не гарантирован); температура — табл. B.52.14.
   Раскладка и маршруты от сечения не зависят: меняются марка, наружный диаметр, закупка и проверки зазоров.
   Подробности и принятые допущения — docs/areas/sections.md.
   ===================================================================== */
// Способы — табл. A.52.3. За подвесным потолком кабель на скобах — поз. 47 (B1 при пустоте 5–50 диаметров), в гофре —
// поз. 42 (B2 при пустоте меньше 20 диаметров): берём B2, он строже и годится для обоих случаев (СП 256, п. 15.15).
const IZ_TABLE={
  A2:{1.5:14,2.5:18.5,4:25,6:32},     // в трубе в теплоизолированной конструкции: пол под утеплителем
  B2:{1.5:16.5,2.5:23,4:30,6:38},     // за ГКЛ, в коробе и трубе на стене, в гильзе
  C:{1.5:19.5,2.5:27,4:36,6:46}       // открыто на плите и стене: котельная без подвесного потолка (поз. 20)
};
const GROUP_FACTOR=[1,1,0.80,0.70,0.65,0.60,0.57,0.54,0.52,0.50];   // индекс — число цепей в пучке
// Больше 6 мм² расчёт не выбирает: такой кабель не войдёт в клеммы техники, нужна другая раскладка. Проверка тогда падает.
const SECTIONS=[1.5,2.5,4,6];
// Линия к розеткам — не тоньше 2,5 мм² (СП 256.1325800.2016, табл. 15.3), даже если она на группе света.
const SOCKET_MIN=2.5;
// Наружные диаметры ВВГнг(А)-LS, мм: для гильз, зазоров и проверок контактов.
const OD={'3×1,5':9.0,'4×1,5':9.8,'5×1,5':10.6,'3×2,5':10.2,'4×2,5':11.2,'5×2,5':12.2,'3×4':11.6,'3×6':13.0};
// Холодильник, роутер, шторы, робот, ворота и домофон: малая нагрузка, пучок не греют (как в check-stacks).
// ГОСТ Р 50571.5.52, п. 523.5: кабели, нагруженные не больше 30 % допустимого тока, из числа цепей группы исключаются.
const SMALL_LOAD=new Set(['QF4','QF7','QF22','QF26','QF5','M']);
// Стационарные потребители без розеток: перегрузить кабель нечем (ГОСТ Р 50571.4.43, п. 433.3.1).
const FIXED_LOAD=new Set(['QF22','QF5']);
// Варочная идёт отдельно: своя гильза в K1, своя гофра в полу, зазор от соседей не меньше двух диаметров (табл. B.52.17, прим.).
const SEPARATE=new Set(['QFD3']);
// Вводной QF1 — C25 на фазу (проект щита, кабельный журнал): длительно больше 25–28 А на фазу дом не возьмёт.
// Значит, полную нагрузку одновременно несут не больше двух линий B16 на фазу, шести на три фазы; больший пучок считается как из шести.
const SIMULTANEOUS=6;
// Перекрытие короче этого (перекрёсток, поворот у узла) группой не считается: тепло уходит вдоль жилы.
const GROUP_MIN_LEN=100;
const BOILER_ROOM=[5794,5355,7835,7826];   // открытый потолок, кабели по плите; температура у потолка до 35 °C
const sizeBreaker=g=>{const m=/([BC])\s*(\d+)/.exec(GROUPS[g].b);return m?+m[2]:null;};
const sizeMethod=(p,ax)=>{
  if(p[2]<0)return {m:'A2',t:1,w:'в полу, гофра под утеплителем'};
  const [x0,y0,x1,y1]=BOILER_ROOM;
  if(p[2]<F2&&p[0]>x0&&p[0]<x1&&p[1]>y0&&p[1]<y1)return ax===2?{m:'B2',t:0.94,w:'котельная: короб на стене, до 35 °C'}:{m:'C',t:0.94,w:'котельная: по плите, до 35 °C'};
  if(p[2]>=F2)return {m:'B2',t:1,w:ax===2?'2 этаж: в стене':'2 этаж: над потолком, не в утеплителе'};
  return {m:'B2',t:1,w:ax===2?'1 этаж: в стене':'1 этаж: за ГКЛ'};
};
// Кабель может быть перегружен, если за ним есть розетка или вывод под технику; свет без розеток — нет (п. 433.3.1 b).
// Выключатель розеток (WS в откосах) несёт их ток: кабель к нему считается как к розетке.
const SOCKET_KINDS=new Set(['sock','sockS','ip','out','out6']);
const feedsSocket=it=>it&&(SOCKET_KINDS.has(it.k)&&!/драйвер/.test(it.lbl||'')||/^sw/.test(it.k)&&/розет/i.test(it.lbl||''));
const cabByFrom=new Map();for(const c of CAB){if(!cabByFrom.has(c.from))cabByFrom.set(c.from,[]);cabByFrom.get(c.from).push(c);}
function sizeOverloadable(c){
  const gr=GROUPS[c.g];if(FIXED_LOAD.has(c.g))return false;if(gr.k==='power')return true;
  const seen=new Set(),walk=id=>{if(seen.has(id))return false;seen.add(id);const it=IT.get(id);
    if(feedsSocket(it))return true;return (cabByFrom.get(id)||[]).some(x=>walk(x.to));};
  return walk(c.to);
}
const sizeLoaded=g=>GROUPS[g].k==='power'&&!SMALL_LOAD.has(g);
// Участки кабеля по ходу трассы: длина, число цепей рядом и способ прокладки.
function sizePieces(c){
  const out=[];
  for(const q of c.segs){
    const R=q.run,lo=Math.min(q.a[q.ax],q.b[q.ax]),hi=Math.max(q.a[q.ax],q.b[q.ax]),dir=q.b[q.ax]>=q.a[q.ax];
    const cuts=[...new Set([lo,hi,...[...R.iv.values()].flat().filter(t=>t>lo&&t<hi)])].sort((a,b)=>dir?a-b:b-a);
    for(let i=0;i+1<cuts.length;i++){
      const L=Math.abs(cuts[i+1]-cuts[i]);if(L<0.5)continue;
      const t=(cuts[i]+cuts[i+1])/2,p=q.a.slice();p[q.ax]=t;
      const here=[...R.iv.entries()].filter(([,v])=>v[0]<t&&v[1]>t).map(([id])=>CAB_BY_ID.get(id));
      const groups=SEPARATE.has(c.g)?new Set():new Set(here.filter(x=>sizeLoaded(x.g)&&!SEPARATE.has(x.g)).map(x=>x.g));
      groups.add(c.g);
      out.push({L,n:groups.size,groups:[...groups],p,...sizeMethod(p,q.ax)});
    }
  }
  return out;
}
const CAB_BY_ID=new Map(CAB.map(c=>[c.id,c]));
const sizeIz=(s,x)=>IZ_TABLE[x.m][s]*x.t*GROUP_FACTOR[Math.min(x.n,SIMULTANEOUS)];
// Группа короче GROUP_MIN_LEN подряд (перекрёсток, поворот у узла) не считается: тепло уходит вдоль жилы.
// У кабеля, который нельзя перегрузить, считается только собственный нагрев: n = 1.
function sizeEffective(pieces,strict){
  const out=pieces.map(x=>({...x,n:strict?x.n:1}));
  for(let i=0;i<out.length;){
    if(out[i].n<2){i++;continue;}
    let j=i,len=0;while(j<out.length&&out[j].n>1)len+=out[j++].L;
    if(len<GROUP_MIN_LEN)for(let k=i;k<j;k++)out[k].n=1;
    i=j;
  }
  return out;
}
// Самый длинный непрерывный участок, где Iz < In, и самое слабое место на нём.
function sizeWeak(pieces,s,In){
  let len=0,cur=null,best=null;
  for(const x of pieces){
    const iz=sizeIz(s,x);
    if(iz<In){len+=x.L;if(!cur||iz<cur.iz)cur={...x,iz};if(!best||len>best.len)best={len,at:cur};}
    else{len=0;cur=null;}
  }
  return best;
}
const setSection=(c,s)=>{c.s=s;c.type=c.cores+'×'+fmtS(s);};
for(const c of CAB){
  const In=sizeBreaker(c.g);c.s0=c.s;c.size=null;
  if(!In)continue;
  const strict=sizeOverloadable(c),pieces=sizeEffective(sizePieces(c),strict);
  let s=strict?Math.max(c.s,SOCKET_MIN):c.s;
  while(s<SECTIONS[SECTIONS.length-1]&&sizeWeak(pieces,s,In))s=SECTIONS[SECTIONS.indexOf(s)+1];
  let worst=null;for(const x of pieces){const iz=sizeIz(s,x);if(!worst||iz<worst.iz)worst={...x,iz};}
  c.size={In,strict,need:s,worst,pieces};
  if(s>c.s){
    const w=sizeWeak(pieces,c.s,In)?.at;
    c.size.why=!w?`к розеткам — не тоньше ${fmtS(SOCKET_MIN)} мм² (СП 256, табл. 15.3)`:`${fmtS(c.s)} мм² держит здесь ${w.iz.toFixed(1).replace('.',',')} А < ${In} А: ${w.w}${w.n>1?`, в пучке ${w.n} нагруженных цепей${w.n>SIMULTANEOUS?`, по вводу одновременно не больше ${SIMULTANEOUS}`:''}`:''}`;
    setSection(c,s);
  }
}
const UPSIZED=CAB.filter(c=>c.size&&c.s>c.s0);
// Стопка с толстыми кабелями: шаг ярусов не меньше полусуммы двух самых толстых наружных диаметров (с округлением вверх до 0,1 мм).
// Куда раздаётся стопка: 'mid' — от середины (по умолчанию), 'down' — верх на месте, 'up' — низ на месте.
// Выбрано перебором по соседним ходам, которые проходят над стопкой или под ней на шаге 11 мм (2026-12-03):
// над силовыми кухни на +3326 идут HS5 и межэтажные проходные, под холодильником на +3238 — ввод b20_h,
// над кондиционером на +3315 — LN2 и WS2; на втором этаже стопки стояка и новых вводов уходят вниз от верхних ходов.
const STACK_GROW={'Силовые кухни':'down','Кондиционер, бризер и робот':'up','ПММ, розетка под окном и холодильник':'up',
  'Стояк 2 этажа: кондиционер, бризер и детская':'down','2 этаж: новые вводы, шторы, роутер и обогрев':'down'};
STACKS.forEach((S,si)=>{
  const d=CAB.filter(c=>STK.get(c.id)?.s===si).map(c=>OD[c.type]).sort((a,b)=>b-a);
  if(d.length<2)return;const need=Math.ceil((d[0]+d[1])/2*10-1e-9)/10;
  if(need>(S.dz??0)){S.minPitch=Math.max(S.minPitch||0,need);if(STACK_GROW[S.n])S.grow=STACK_GROW[S.n];}
});
// Для сводок, карточки кабеля и проверки «Сечения и нагрев» (tools/check-sections.mjs): те же правила, без копий.
const SIZING={IZ_TABLE,GROUP_FACTOR,SECTIONS,SOCKET_MIN,SIMULTANEOUS,GROUP_MIN_LEN,SEPARATE,feedsSocket,breaker:sizeBreaker,method:sizeMethod,
  overloadable:sizeOverloadable,pieces:sizePieces,effective:sizeEffective,weak:sizeWeak,iz:sizeIz};
// Потеря напряжения от щита до точки при токе автомата: ΔU = 2·L·r·In / 230 по всей цепочке кабелей от щита.
// r — сопротивление жилы при 70 °C: при 20 °C × (234,5+70)/(234,5+20) = 1,196 (МЭК 60228, прил. B).
const R20={1.5:12.1,2.5:7.41,4:4.61,6:3.08};   // Ом/км, ГОСТ 22483-2021, табл. 3
const cabByTo=new Map();for(const c of CAB)if(!cabByTo.has(c.to))cabByTo.set(c.to,c);
function voltageDrop(id){
  const chain=[];let c=cabByTo.get(id);
  while(c&&!chain.includes(c)){chain.unshift(c);if(c.from==='PANEL')break;c=cabByTo.get(c.from);}
  if(!chain.length||chain[0].from!=='PANEL')return null;
  const In=sizeBreaker(chain[0].g);if(!In)return null;
  const volts=chain.reduce((s,x)=>s+2*x.len/1e6*R20[x.s]*1.196*In,0);
  return {chain,In,volts,pct:volts/230*100};
}
SIZING.voltageDrop=voltageDrop;SIZING.R20=R20;
