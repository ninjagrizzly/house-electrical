// Весь второй этаж и все 17 межэтажных линий целиком против соседей в 3D.
// Остальной первый этаж продолжает проверяться локальными HS5/K1, а не объявляется полностью проверенным.
import assert from 'node:assert/strict';
import { controlCable } from './check-cables.mjs';
import { nearPairs } from './near-pairs.mjs';
import { upperCeiling } from './ceiling.mjs';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';
const segments = P => P.slice(1).map((b,i)=>({a:P[i],b})).filter(s=>s.a.some((v,k)=>Math.abs(v-s.b[k])>0.01));
function contact(s,t){
  const lo=[],hi=[],gap=[];
  for(let k=0;k<3;k++){
    const a=Math.max(Math.min(s.a[k],s.b[k]),Math.min(t.a[k],t.b[k]));
    const b=Math.min(Math.max(s.a[k],s.b[k]),Math.max(t.a[k],t.b[k]));
    lo[k]=Math.min(a,b);hi[k]=Math.max(a,b);gap[k]=Math.max(0,a-b);
  }
  return {lo,hi,d:Math.hypot(...gap)};
}
export function floor2Contacts(M,spacing){
  const P=new Map(M.CAB.map(c=>[c.id,M.offsetPts(c,spacing)]));
  const boxes=new Map(M.ITEMS.filter(it=>['box','panel','spot','lamp','curt','swx'].includes(it.k)).map(it=>{
    const ends=M.CAB.flatMap(c=>c.from===it.id?[P.get(c.id)[0]]:c.to===it.id?[P.get(c.id).at(-1)]:[]);
    if(it.k==='panel')return [it.id,{lo:[it.p[0]-400,it.p[1]-150,it.p[2]-1100],hi:[it.p[0]+400,it.p[1]+150,it.p[2]+35]}];
    const points=[it.p,...ends];
    return [it.id,{lo:[0,1,2].map(k=>Math.min(...points.map(p=>p[k]))-35),hi:[0,1,2].map(k=>Math.max(...points.map(p=>p[k]))+35)}];
  }));
  const riser={lo:[7400,5200,3000],hi:[8135,7826,M.F2]};
  const nearRiser=s=>s.a.every((v,k)=>Math.max(v,s.b[k])>=riser.lo[k]&&Math.min(v,s.b[k])<=riser.hi[k]);
  const ss=M.CAB.flatMap(c=>segments(P.get(c.id)).map(s=>({...s,c,high:Math.max(s.a[2],s.b[2])>=M.F2+1,near:nearRiser(s),feed:c.floor===2&&['PANEL','b21_P','b23'].includes(c.from)})));
  const bad=[];
  for (const [s,t] of nearPairs(ss,spacing)) {
    if(s.c===t.c)continue;
    if(!s.high&&!t.high&&!s.feed&&!t.feed&&!s.near&&!t.near)continue;
    const h=contact(s,t),required=Math.min(spacing,(M.OD[s.c.type]+M.OD[t.c.type])/2);
    if(h.d>=required-0.01)continue;
    if(h.hi[2]<M.F2&&!s.feed&&!t.feed&&!h.lo.every((v,k)=>v<=riser.hi[k]&&h.hi[k]>=riser.lo[k]))continue;
    const common=[s.c.from,s.c.to].filter(id=>[t.c.from,t.c.to].includes(id)&&boxes.has(id));
    if(common.some(id=>{const b=boxes.get(id);return h.lo.every((v,k)=>v>=b.lo[k]-0.01&&h.hi[k]<=b.hi[k]+0.01);}))continue;
    bad.push({a:cabKey(s.c),b:cabKey(t.c),d:h.d,at:h.lo,ids:[s.c.id,t.c.id]});
  }
  return bad;
}
export function floor2Structure(M,spacing){
  const errors=[],beams=M.U_WALLS.filter(w=>w[0]==='beam');
  const bearing=M.U_WALLS.filter(w=>w[0]==='in'||w[0]==='out');
  for(const c of M.CAB){
    const radius=M.OD[c.type]/2,ss=segments(M.offsetPts(c,spacing));
    for(const s of ss){
      if(Math.max(s.a[2],s.b[2])<M.F2){
        if(c.floor===2&&['PANEL','b21_P','b23'].includes(c.from)&&Math.abs(s.a[2]-s.b[2])<.01&&s.a[2]>=3000&&s.a[2]+radius>3350+.01)errors.push(`${cabKey(c)}: потолочная часть ввода заходит в плиту 1 этажа`);
        continue;
      }
      if(Math.max(s.a[2],s.b[2])+radius>M.F2+3070+.01)errors.push(`${cabKey(c)}: выше принятой обшивки кровли`);
      for(const w of beams){const q={a:[w[1],w[2],w[5]],b:[w[3],w[4],w[6]]};
        if(contact(s,q).d<radius-.01)errors.push(`${cabKey(c)}: оболочка заходит в ригель`);
      }
      if(Math.abs(s.a[0]-s.b[0])<.01&&Math.abs(s.a[1]-s.b[1])<.01){
        for(const w of M.U_WINDOWS){const along=s.a[w.axis],normal=s.a[1-w.axis];
          if(along>w.a+.01&&along<w.b-.01&&normal>=w.at-radius&&normal<=w.at+300+radius
            &&Math.min(s.a[2],s.b[2])<w.head-.01&&Math.max(s.a[2],s.b[2])>w.sill+.01)errors.push(`${cabKey(c)}: спуск пересекает оконный проём`);
        }
      }else if(Math.abs(s.a[2]-s.b[2])<.01&&s.a[2]>=M.F2+2800){
        // Проверяем весь фактический горизонтальный ход с учётом радиуса. Низкие настенные отводы сюда не входят.
        const ceiling=upperCeiling(M,s.a,s.b);
        if(s.a[2]-Math.max(radius,5.5)<ceiling-.01)errors.push(`${cabKey(c)}: магистраль опустилась под потолок ${ceiling} мм (${c.id}, ось ${s.a[2]} мм)`);
        const ax=Math.abs(s.a[0]-s.b[0])>.01?0:1;
        for(const w of bearing){
          const lo=[w[1],w[2],w[5]],hi=[w[3],w[4],w[6]],normal=w[3]-w[1]<w[4]-w[2]?0:1;
          // Проверяем сквозной проход поперёк стены/перемычки. Штроба вдоль её поверхности — другое условие.
          if(ax===normal&&s.a[2]>lo[2]+.01&&s.a[2]<hi[2]+radius-.01
            &&s.a[1-ax]>lo[1-ax]+.01&&s.a[1-ax]<hi[1-ax]-.01
            &&Math.min(s.a[ax],s.b[ax])<lo[ax]+.01&&Math.max(s.a[ax],s.b[ax])>hi[ax]-.01)
            errors.push(`${cabKey(c)}: пересекает несущую стену/перемычку вместо прохода над ней`);
        }
      }
    }
  }
  return [...new Set(errors)];
}
export function checkFloor2Plan(M){
  const walls=M.U_WALLS,z=M.F2+1650;
  const covers=(x,y)=>walls.some(([,a,b,A,B,lo,hi])=>x>=a&&x<=A&&y>=b&&y<=B&&z>=lo&&z<=hi);
  for(let y=4000;y<=6000;y+=100)assert.ok(covers(3600,y),`Лишний проход из холла в ванную мастер-блока у y=${y}`);
  assert.ok(walls.some(w=>w[0]==='glass'&&w[1]===0&&w[3]>=2600&&w[2]>=6035&&w[4]<=6155),
    'Между спальней и ванной мастер-блока нужна стеклянная перегородка');
  assert.ok(!covers(3075,6095),'Вход в ванную мастер-блока должен оставаться со стороны спальни');
  for(const [id,zone,room] of [['U_V1','bathroom','Ванная мастер-блока'],['U_B1','bedroom','Спальня мастер-блока'],
    ['U_G1','dressing','Гардероб мастер-блока'],['U_M1','wc2','Детский санузел']]){
    if(M.data)assert.equal(M.IT.get(id).zone,zone,`${id}: неверная привязка к помещению, ожидается ${zone}`);
    assert.equal(M.IT.get(id).room,room,`${id}: неверное назначение комнаты`);
  }
}
export function checkFloor2(M){
  if(M.F2==null)return {lines:['В этой версии второй этаж ещё отсутствует.']};
  const lines=[];
  checkFloor2Plan(M);
  assert.equal(new Set(M.ITEMS.map(i=>i.id)).size,M.ITEMS.length,'Повторяющийся id точки');
  assert.equal(M.ITEMS.filter(i=>i.floor===2&&i.k==='spot').length,37,'В модели должно быть 37 отдельных двойных спотов');
  assert.equal(M.ITEMS.filter(i=>i.floor===2&&i.k==='lamp'&&i.id.startsWith('U_HROT')).length,2,'Два поворотных светильника холла отдельно от спотов');
  // Контроль источника: красные точки PDF, стр. 28 (лист 26), а не вынесенные значки блоков.
  // По примечанию проекта допускается 80 мм; два ТВ-блока имеют одну плановую привязку и разные высоты.
  for(const [id,x,y,h] of [['C5',3475,2845,300],['O4',4965,2875,300],['B1',3475,6330,300],
    ['B3',3625,9100,300],['B4',3625,9100,900],['B5',3880,9100,650],['G1',6600,9100,300],['H1',4825,6275,300]]){
    const p=M.IT.get('U_'+id).p;
    assert.ok(Math.abs(p[0]-x)<=80&&Math.abs(p[1]-y)<=80&&p[2]===M.F2+h,`${id}: нарушена привязка блока к красной точке PDF`);
  }
  // Каждая силовая точка и выключатель подключены. LED-маркеры вторичной стороны остаются 24 В.
  for(const it of M.ITEMS.filter(it=>it.floor===2&&!['rj','led','riser'].includes(it.k)))assert.ok(M.CAB.some(c=>c.from===it.id||c.to===it.id),`Нет кабеля к ${it.id}`);
  for(const {point,driver} of M.U_DRIVERS){
    const led=M.IT.get(point),drv=M.IT.get(driver);
    assert.equal(led.supply,'24 В SELV');assert.ok(drv&&M.CAB.some(c=>c.to===driver));
    assert.ok(!M.CAB.some(c=>c.to===point||c.from===point),`230 В заведено в LED ${point}`);
    if(point.startsWith('U_V')||point.startsWith('U_M'))assert.ok(drv.p[0]>3755&&drv.p[0]<5430,'Драйвер санузла должен быть в сухом холле');
  }
  assert.equal(M.CAB.filter(c=>c.to==='RISER'||c.from==='RISER').length,0,'В стояке не должно быть расчётных соединений');
  assert.equal(Object.values(M.U_SPOTS).flat().length,37,'Должно быть 37 двойных спотов по размерному плану');
  assert.equal(M.CAB.filter(c=>c.floor===2&&!c.segs.length).length,0,'Маршрут построен не ко всем точкам 2 этажа');
  const wet=[{lo:[0,3920,M.F2],hi:[3475,6035,M.F2+3000]},{lo:[5550,5020,M.F2],hi:[7835,6760,M.F2+3000]}];
  const inside=(p,b)=>p.every((v,k)=>v>=b.lo[k]-.01&&v<=b.hi[k]+.01);
  for(const c of M.CAB){
    for(const b of wet){
      if(inside(M.IT.get(c.from).p,b)||inside(M.IT.get(c.to).p,b))continue;
      for(const q of c.segs){
        const overlap=q.a.every((v,k)=>Math.max(v,q.b[k])>b.lo[k]+.01&&Math.min(v,q.b[k])<b.hi[k]-.01);
        assert.ok(!overlap,`${cabKey(c)}: транзит через санузел к чужой точке`);
      }
    }
  }
  for(const it of M.ITEMS.filter(i=>i.floor===2&&i.k==='box'&&/^U_[VM]/.test(i.id)))assert.ok(it.p[0]>3755&&it.p[0]<5430,`${it.id}: КР должна быть в сухом холле`);
  for(const id of ['U_VTf','U_VTw','U_MTf','U_MTw']){
    const it=M.IT.get(id);assert.ok(it.p[0]>=3755&&it.p[0]<=5430&&it.p[2]===M.F2+1350,`${id}: терморегулятор предложен в сухом холле на h=1350`);
  }
  for(const sp of Array.from({length:21},(_,i)=>i*2)){
    const inlet=controlCable(M,'c114','QF10','PANEL','U_V10'),P=M.offsetPts(inlet,sp);
    assert.ok(Math.abs(P.at(-1)[0]-P.at(-2)[0])<.01&&Math.abs(P.at(-1)[2]-P.at(-2)[2])<.01,
      `QF10: боковое колено у входа в КР ванной, разнос ${sp}`);
    const structural=floor2Structure(M,sp);
    assert.equal(structural.length,0,`Конструкции 2 этажа, разнос ${sp}:\n${structural.join('\n')}`);
    const bad=sp?floor2Contacts(M,sp):[];
    assert.equal(bad.length,0,`2 этаж, разнос ${sp}: ${bad.length} контактов\n`+bad.slice(0,20).map(b=>`${b.a} / ${b.b}: ${b.d.toFixed(1)} мм у [${b.at}]`).join('\n'));
  }
  lines.push('37 двойных спотов; все трассы; весь 2 этаж и 17 межэтажных линий целиком: кабели, ригель, окна, потолок, отсутствие транзита через санузлы при 0–40 мм — OK');
  return {lines};
}
if(isMain(import.meta.url)){
 const M=loadModel(process.argv[2]==='--contacts'?undefined:process.argv[2]);
 if(process.argv.includes('--contacts'))console.log(JSON.stringify(floor2Contacts(M,20),null,2));
 else console.log(checkFloor2(M).lines.join('\n'));
}
