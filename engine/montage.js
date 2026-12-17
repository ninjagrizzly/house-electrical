(function(){
'use strict';

// План монтажа: порядок протяжки кабелей шаг за шагом. Отдельный слой поверх готовой схемы.
// buildMontage(модель) только читает CAB, RUNS, IT, laneOff и offsetPts и возвращает новый объект: схему, маршруты
// и раскладку не меняет и при загрузке страницы ничего не считает. Вид (src/montage-view.js) вызывает её при входе
// в режим «Монтаж», проверка tools/check-montage.mjs — на загруженной модели. После любой правки схемы план
// строится заново тем же вызовом; правила плана — в docs/areas/montage.md.
function buildMontage(model,options){
  const {CAB,RUNS,IT,laneOff,offsetPts}=model;
  const O=Object.assign({
    sp:20,        // разнос, при котором сравниваются положения кабелей в пучке
    lateral:0.7,  // за метр, на котором кабель ложится ближе к оси трассы, чем уже уложенный
    front:6,      // смена участка работ (щит или КР, от которой тянется кабель)
    walk:0.5,     // за метр перехода между участками по плану
    floor:8,      // переход на другой этаж
    coil:1,       // смена бухты: другое сечение или число жил
    feed:3,       // кабель раньше того, который питает его начальную точку (КР, светильник цепочки, выключатель)
    hard:1e6,     // нарушение порядка в стопке: верхний кабель раньше нижнего
    stackGap:30,  // мм: кабели одной колонки ближе этого по высоте лежат друг на друге, дальше — не мешают друг другу
    block:12,     // наибольший блок шагов, который переставляет улучшение
    passes:30
  },options||{});
  const n=CAB.length,ix=new Map(CAB.map((c,i)=>[c.id,i]));
  // W[a*n+b] — штраф, если b уложен раньше a. U — то же без штрафов удобства, только длина в мм, для отчёта.
  const W=new Float64Array(n*n),U=new Float64Array(n*n),HARD=new Uint8Array(n*n),where=new Map();
  const drawn=new Map(),pts=c=>{if(!drawn.has(c.id))drawn.set(c.id,offsetPts(c,O.sp));return drawn.get(c.id);};
  // Высота кабеля на участке берётся из нарисованной линии: подъёмы целых ходов (lift и lowerLift) laneOff не учитывает.
  function zOn(c,q,la,o){
    const P=pts(c),ax=q.ax,L=q.a[la]+o[la],z0=q.a[2]+o[2],t0=Math.min(q.a[ax],q.b[ax]),t1=Math.max(q.a[ax],q.b[ax]);let z=z0,d=150;
    for(let i=0;i+1<P.length;i++){const a=P[i],b=P[i+1];
      if(Math.abs(a[la]-L)>0.6||Math.abs(b[la]-L)>0.6||Math.abs(a[2]-b[2])>0.01||Math.abs(a[2]-z0)>=d)continue;
      if(Math.min(Math.max(a[ax],b[ax]),t1)-Math.max(Math.min(a[ax],b[ax]),t0)>0.5){z=a[2];d=Math.abs(a[2]-z0);}}
    return z;
  }
  for(const R of RUNS){
    if(R.ax===2||!R.lane)continue;
    const la=R.side[0]?0:R.side[1]?1:2,per=new Map();
    for(const s of R.segs){const q=s.q,o=laneOff(s.c,q,O.sp),lat=o[la]*R.side[la],t=[Math.min(q.a[R.ax],q.b[R.ax]),Math.max(q.a[R.ax],q.b[R.ax])];
      const v=per.get(s.c.id);if(v)v.iv.push(t);else per.set(s.c.id,{lat,z:zOn(s.c,q,la,o),iv:[t]});}
    const ids=[...per.keys()],p0=R.segs[0].q.a;
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
      const a=per.get(ids[i]),b=per.get(ids[j]),parts=[];let ov=0;
      for(const x of a.iv)for(const y of b.iv){const lo=Math.max(x[0],y[0]),hi=Math.min(x[1],y[1]);if(hi-lo>0){ov+=hi-lo;parts.push([lo,hi]);}}
      if(ov<1)continue;
      let first,hard=false;
      // Рядом по горизонтали: раньше тот, что ближе к оси трассы (к стене или балке). Друг под другом в одной колонке: раньше верхний.
      if(Math.abs(a.lat-b.lat)>0.5)first=a.lat<b.lat?0:1;
      else if(Math.abs(a.z-b.z)>0.5&&Math.abs(a.z-b.z)<O.stackGap){first=a.z>b.z?0:1;hard=true;}
      else continue;
      const x=ix.get(first?ids[j]:ids[i]),y=ix.get(first?ids[i]:ids[j]),k=x*n+y;
      if(hard){W[k]+=O.hard;HARD[k]=1;}else W[k]+=ov/1000*O.lateral;
      U[k]+=ov;
      if(!where.has(k))where.set(k,[]);where.get(k).push({ax:R.ax,at:Math.round(p0[1-R.ax]),z:Math.round(p0[2]),parts,stack:hard});
    }
  }
  // Участок работ — откуда тянется кабель: щит или КР. Цепочка светильников и приводов штор на том же этаже относится
  // к своей КР; кабель от выключателя — к выключателю; кабель от точки к щиту (мастер-выключатель) — к щиту.
  const feedTo=new Map();for(const c of CAB)if(!feedTo.has(c.to))feedTo.set(c.to,c);
  const CHAIN=new Set(['spot','led','lamp','pend1','pend2','bra','curt','out']);
  const frontOf=c=>{if(c.to==='PANEL')return 'PANEL';let id=c.from;
    for(let k=0;k<30&&CHAIN.has(IT.get(id)?.k)&&feedTo.has(id);k++){const up=feedTo.get(id).from;if((IT.get(up)?.floor||1)!==(IT.get(id)?.floor||1))break;id=up;}
    return id;};
  const FR=CAB.map(frontOf),POS=FR.map(f=>IT.get(f)?.p||[0,0,0]),FL=FR.map(f=>IT.get(f)?.floor||1);
  // Питание раньше отвода: кабель, приходящий в начальную точку (КР, светильник цепочки, выключатель), лучше уложить раньше.
  const FEED=CAB.map(c=>{const f=feedTo.get(c.from);return f&&f!==c?ix.get(f.id):-1;});
  for(let i=0;i<n;i++)if(FEED[i]>=0&&FEED[i]!==i)W[FEED[i]*n+i]+=O.feed;
  // Цена перехода от кабеля a к следующему b; a<0 — первый шаг. Таблица считается один раз.
  const step0=(a,b)=>{let k=CAB[a].type!==CAB[b].type?O.coil:0;
    if(FR[a]!==FR[b])k+=O.front+Math.hypot(POS[a][0]-POS[b][0],POS[a][1]-POS[b][1])/1000*O.walk+(FL[a]!==FL[b]?O.floor:0);return k;};
  const ST=new Float64Array(n*n);for(let a=0;a<n;a++)for(let b=0;b<n;b++)ST[a*n+b]=step0(a,b);

  // Работа начинается у щита: перед первым шагом монтажник стоит там. Первый шаг от КР — нарушение того же
  // порядка, что и в стопке (hard): иначе при перевесе в несколько единиц план начинался с КР у ввода.
  const P0=IT.get('PANEL')?.p||[0,0,0];
  const F0=CAB.map((c,b)=>FR[b]==='PANEL'?0:O.hard+O.front+Math.hypot(P0[0]-POS[b][0],P0[1]-POS[b][1])/1000*O.walk+(FL[b]!==1?O.floor:0));
  const step=(a,b)=>a<0?F0[b]:ST[a*n+b];
  const total=ord=>{let t=0;for(let s=0;s<n;s++){t+=step(s?ord[s-1]:-1,ord[s]);for(let r=0;r<s;r++)t+=W[ord[s]*n+ord[r]];}return t;};
  // Два начальных порядка. Жадный: каждый раз самый дешёвый следующий кабель с учётом уже уложенных.
  const greedy=()=>{const ord=[],done=new Uint8Array(n),pen=new Float64Array(n);let prev=-1;
    for(let s=0;s<n;s++){let best=-1,bc=Infinity;
      for(let i=0;i<n;i++){if(done[i])continue;const k=pen[i]+step(prev,i);if(k<bc-1e-9){bc=k;best=i;}}
      done[best]=1;ord.push(best);prev=best;for(let i=0;i<n;i++)if(!done[i])pen[i]+=W[i*n+best];}
    return ord;};
  // По дереву питания: щит, затем участки в порядке, в каком до них дошло питание; внутри участка — по цепочке.
  const tree=()=>{const by=new Map(),depth=CAB.map((c,i)=>{let d=0,id=c.from;while(d<30&&id!==FR[i]&&feedTo.has(id)){id=feedTo.get(id).from;d++;}return d;});
    CAB.forEach((c,i)=>{if(!by.has(FR[i]))by.set(FR[i],[]);by.get(FR[i]).push(i);});
    const ord=[],seen=new Set(),stack=['PANEL'];
    const visit=f=>{if(seen.has(f)||!by.has(f))return;seen.add(f);const cs=by.get(f).slice().sort((a,b)=>depth[a]-depth[b]||a-b);ord.push(...cs);
      for(let k=cs.length-1;k>=0;k--)stack.push(CAB[cs[k]].to);};
    while(ord.length<n){const f=stack.length?stack.pop():[...by.keys()].find(f=>!seen.has(f));visit(f);}
    return ord;};
  // Улучшение: блок подряд идущих шагов переносится туда, где сумма штрафов меньше. Блоки — от 1 до block шагов
  // и от одного до четырёх этапов целиком (так переезжает весь участок работ). Детерминированно.
  const improve=ord=>{
    const tryMove=(i,len)=>{
      const blk=ord.slice(i,i+len),rest=ord.slice(0,i).concat(ord.slice(i+len)),m=rest.length;
      const pref=new Float64Array(m+1);let c=0;
      for(const u of rest)for(const b of blk)c+=W[u*n+b];pref[0]=c;
      for(let p=0;p<m;p++){const u=rest[p];for(const b of blk)c+=W[b*n+u]-W[u*n+b];pref[p+1]=c;}
      const seq=p=>{const a=p>0?rest[p-1]:-1,z=p<m?rest[p]:-1;return step(a,blk[0])+(z>=0?step(blk[len-1],z)-step(a,z):0);};
      const cur=pref[i]+seq(i);let best=cur-1e-6,bp=-1;
      for(let p=0;p<=m;p++){if(p===i)continue;const v=pref[p]+seq(p);if(v<best){best=v;bp=p;}}
      if(bp<0)return false;rest.splice(bp,0,...blk);ord=rest;return true;};
    for(let pass=0;pass<O.passes;pass++){let moved=false;
      for(let len=1;len<=O.block;len++)for(let i=0;i+len<=n;i++)if(tryMove(i,len))moved=true;
      for(let k=1;k<=4;k++)for(let i=0;i<n;){
        let j=i;for(let t=0;t<k&&j<n;t++){const f=FR[ord[j]];while(j<n&&FR[ord[j]]===f)j++;}
        const len=j-i;if(len>O.block&&tryMove(i,len))moved=true;
        const f=FR[ord[i]];while(i<n&&FR[ord[i]]===f)i++;}
      if(!moved)break;}
    return ord;};
  const tries=[improve(greedy()),improve(tree())].map(ord=>({ord,t:total(ord)}));
  const ord=tries.reduce((a,b)=>b.t<a.t-1e-6?b:a).ord;

  // Результат: шаги, этапы (подряд идущие шаги одного участка) и показатели плана.
  const at=new Int32Array(n);ord.forEach((v,s)=>at[v]=s);
  const steps=ord.map((v,s)=>{
    // Где кабель ложится ближе к оси трассы (к стене), чем уже уложенные: по трассам, длина — объединение участков.
    const c=CAB[v],by=new Map();
    for(let s2=0;s2<s;s2++){const u=ord[s2],k=v*n+u;if(!(U[k]>0))continue;
      for(const w of where.get(k)){const key=w.ax+'|'+w.at+'|'+w.z;if(!by.has(key))by.set(key,{ax:w.ax,at:w.at,z:w.z,stack:false,parts:[],cabs:[]});
        const g=by.get(key);g.stack||=w.stack;g.parts.push(...w.parts);if(!g.cabs.some(x=>x.cab===CAB[u].id))g.cabs.push({cab:CAB[u].id,step:s2+1});}}
    const under=[...by.values()].map(g=>{g.parts.sort((a,b)=>a[0]-b[0]);let len=0,e=-Infinity;
      for(const [a,b] of g.parts){if(b>e){len+=b-Math.max(a,e);e=b;}}
      return {ax:g.ax,at:g.at,z:g.z,from:Math.round(g.parts[0][0]),to:Math.round(e),len:Math.round(len),stack:g.stack,cabs:g.cabs};}).sort((a,b)=>b.len-a.len);
    // Кабель к щиту (мастер-выключатель) тянется от щита: начало и путь показываются с его конца.
    const rev=FR[v]===c.to&&c.to!==c.from;
    return {n:s+1,cab:c.id,front:FR[v],floor:FL[v],start:rev?c.to:c.from,end:rev?c.from:c.to,
      feed:FEED[v]>=0?CAB[FEED[v]].id:null,feedLater:FEED[v]>=0&&at[FEED[v]]>s,under,slide:under.reduce((t,g)=>t+g.len,0),path:pathOf(c,rev)};
  });
  const stages=[];for(const st of steps){const S=stages[stages.length-1];if(S&&S.front===st.front)S.last=st.n;else stages.push({n:stages.length+1,front:st.front,floor:st.floor,first:st.n,last:st.n,again:stages.some(x=>x.front===st.front)});st.stage=stages.length;}
  let inner=0,unavoidable=0,hardBroken=0,coil=0,fronts=0,returns=0,walk=0;
  for(let a=0;a<n;a++)for(let b=a+1;b<n;b++){const x=ord[a],y=ord[b];
    if(HARD[y*n+x])hardBroken++;else inner+=U[y*n+x];
    if(!HARD[x*n+y]&&!HARD[y*n+x])unavoidable+=Math.min(U[x*n+y],U[y*n+x]);}
  for(let s=1;s<n;s++){const a=ord[s-1],b=ord[s];if(CAB[a].type!==CAB[b].type)coil++;
    if(FR[a]!==FR[b]){fronts++;walk+=Math.hypot(POS[a][0]-POS[b][0],POS[a][1]-POS[b][1]);}}
  returns=stages.filter(s=>s.again).length;
  return {steps,stages,options:O,stats:{cost:Math.round(total(ord)),tries:tries.map(x=>Math.round(x.t)),cables:n,stages:stages.length,frontChanges:fronts,returns,coilChanges:coil,walk:Math.round(walk),
    inner:Math.round(inner),unavoidable:Math.round(unavoidable),slide:steps.reduce((t,s)=>t+s.slide,0),slideSteps:steps.filter(s=>s.slide>0).length,
    hardBroken,feedLater:steps.filter(s=>s.feedLater).length}};

  // Путь кабеля словами от начала протяжки: участки одной оси и направления подряд сливаются; проходы, гильзы и пол
  // отмечены; z — отметка в конце участка.
  function pathOf(c,rev){const out=[],segs=rev?c.segs.slice().reverse().map(q=>({...q,a:q.b,b:q.a})):c.segs;
    for(const q of segs){const d=q.b[q.ax]-q.a[q.ax],dir=q.ax===0?(d>0?'E':'W'):q.ax===1?(d>0?'N':'S'):(d>0?'U':'D');
      const tag=q.e&&q.e.o.wall?q.e.o.wall:q.e&&q.e.o.sleeve?'K1':'',floor=!!(q.e&&q.e.o.floor)||(q.a[2]<0&&q.b[2]<0);
      const L=Math.abs(d),last=out[out.length-1];
      if(last&&last.dir===dir&&last.tag===tag&&last.floor===floor){last.len+=L;last.z=q.b[2];}
      else out.push({dir,len:L,tag,floor,z:q.b[2]});}
    return out.filter(p=>p.len>=1).map(p=>Object.assign(p,{len:Math.round(p.len),z:Math.round(p.z)}));}
}

if(typeof module!=='undefined' && module.exports)module.exports={buildMontage};
else (window.HouseEngine??={}).buildMontage=buildMontage;
})();
