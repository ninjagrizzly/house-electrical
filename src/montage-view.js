// Режим «Монтаж»: последовательность протяжки кабелей шаг за шагом.
// План считает buildMontage (engine/montage.js) из готовой схемы при первом входе в режим; со сценой режим работает
// только через window.HOUSE_VIEW (src/view.js). Свои объекты — подсветку текущего кабеля и метки его концов —
// держит отдельно и убирает при выходе; прежние слои, группы и выделение восстанавливает. Схему не меняет.
(function(){
'use strict';
const api=window.HOUSE_VIEW,$=id=>document.getElementById(id);
const {GROUPS,ITEMS,F2,IT,CAB,offsetPts,riserSleeves,k1Sleeves,wallCounts,floorTotal,fmt1,labelOf,buildMontage}=window.HOUSE_MODEL;
const btn=$('nav-montage'),bar=$('montage-bar'),card=$('montage-info');
if(!api||!btn||!bar||!card||typeof buildMontage!=='function'){if(btn)btn.hidden=true;return;}
const {THREE,state,esc}=api;

let plan=null,cur=0,saved=null,drawn='';
const stepOf=new Map(),CB=new Map(CAB.map(c=>[c.id,c]));
const overlay=new THREE.Group();overlay.renderOrder=900;api.scene.add(overlay);
// Подсветка текущего кабеля видна сквозь стены и перекрытия, как путь до щита во «Внутри дома».
const hiMat=new THREE.MeshBasicMaterial({color:0xffb52e,transparent:true,opacity:0.55,depthTest:false,depthWrite:false});
const marks=['начало','конец'].map(t=>{const s=document.createElement('span');s.className='k mt-end';s.textContent=t;s.hidden=true;api.labelsEl.appendChild(s);return s;});
let markPts=[];

const DIR={E:'на восток',W:'на запад',N:'на север',S:'на юг',U:'вверх',D:'вниз'};
const m2=mm=>(mm/1000).toFixed(2).replace('.',',')+' м';
const lvl=z=>Math.abs(z-F2)<1?'пол 2 этажа':z>=F2?`+${Math.round(z-F2)} (2 эт.)`:z<0?`${Math.round(z)} (в полу)`:`+${Math.round(z)}`;
const frontName=id=>id==='PANEL'?'Щит ЩР-1':IT.get(id)?(IT.get(id).lbl+(IT.get(id).room&&IT.get(id).k!=='box'?' · '+IT.get(id).room:'')):id;
const cabName=c=>`${c.g} · ${labelOf(c.from)} → ${labelOf(c.to)}${c.o.lbl?' ('+c.o.lbl+')':''}`;
const swatch=c=>c.s>=6?'background:repeating-linear-gradient(90deg,var(--c6) 0 3px,transparent 3px 6px)':`background:var(${api.secVar(c.s)})`;

function build(){
  plan=buildMontage(window.HOUSE_MODEL);
  plan.steps.forEach((s,i)=>stepOf.set(s.cab,i));
  $('mt-step').max=String(plan.steps.length);$('mt-of').textContent='из '+plan.steps.length;
  $('mt-stage').innerHTML=plan.stages.map(S=>`<option value="${S.first-1}">${S.n}. ${esc(frontName(S.front))}${S.again?' (снова)':''} · ${S.first}–${S.last}</option>`).join('');
}

// Кадр и этажи текущего шага: показываем этажи, по которым идёт кабель, и сам кабель с запасом вокруг.
function frame(c){
  const f1=c.segs.some(q=>Math.min(q.a[2],q.b[2])<F2),f2=c.segs.some(q=>Math.max(q.a[2],q.b[2])>=F2);
  state.layers.floor1=f1||!f2;state.layers.floor2=f2;api.layersUI();
  const b=new THREE.Box3();for(const p of offsetPts(c,state.spacing))b.expandByPoint(api.V(p));
  b.expandByScalar(0.6);const ctr=b.getCenter(new THREE.Vector3()),sz=b.getSize(new THREE.Vector3());
  for(const k of ['x','z'])if(sz[k]<3){b.min[k]=ctr[k]-1.5;b.max[k]=ctr[k]+1.5;}
  api.fitBounds(b);
}
function syncOverlay(){
  const c=CB.get(plan.steps[cur].cab),key=c.id+'|'+state.spacing;if(key===drawn)return;drawn=key;
  for(const o of [...overlay.children]){o.geometry.dispose();overlay.remove(o);}
  const m=new THREE.Mesh(api.cableGeo(c,state.spacing,0.024),hiMat);m.renderOrder=900;overlay.add(m);
  const P=offsetPts(c,state.spacing),st=plan.steps[cur],ends=[api.V(P[0]),api.V(P[P.length-1])];
  markPts=st.start===c.from?ends:ends.reverse();
}
function show(i,{follow=$('mt-follow').checked,apply=true}={}){
  if(!plan)return;cur=Math.max(0,Math.min(plan.steps.length-1,i|0));
  const st=plan.steps[cur],c=CB.get(st.cab);
  state.focus=api.focusFor([c.id],[]);state.sel=null;
  if(follow)frame(c);
  syncOverlay();renderBar();renderCard();
  if(apply)api.applyState();
}
const go=i=>show(i);

function renderBar(){
  const n=plan.steps.length,st=plan.steps[cur];
  $('mt-step').value=String(cur+1);$('mt-prev').disabled=cur===0;$('mt-next').disabled=cur===n-1;
  $('mt-stage').value=String(plan.stages[st.stage-1].first-1);
}
function pathHtml(st){
  return `<ol class="mt-path">${st.path.map(p=>`<li>${DIR[p.dir]} ${m2(p.len)}${p.dir==='U'||p.dir==='D'?' до '+lvl(p.z):' на '+lvl(p.z)}${p.tag?' · '+esc(p.tag==='K1'?'гильзы K1':'проход: '+p.tag):''}${p.floor?' · в полу, в гофре':''}</li>`).join('')}</ol>`;
}
function underHtml(st){
  if(!st.under.length)return '<p class="mt-note">В общих пучках ложится снаружи уже уложенных кабелей.</p>';
  const where=u=>u.ax===0?`ход вдоль x на y=${u.at}, x ${u.from}–${u.to}`:`ход вдоль y на x=${u.at}, y ${u.from}–${u.to}`;
  const who=u=>u.cabs.slice(0,3).map(x=>`<span class="m">${esc(CB.get(x.cab).g)}</span> (шаг ${x.step})`).join(', ')+(u.cabs.length>3?` и ещё ${u.cabs.length-3}`:'');
  return `<div class="mt-note warn">Местами ложится ближе к стене или оси трассы, чем уже уложенные: заводить под них, всего ${m2(st.slide)}.<ul>${st.under.slice(0,4).map(u=>
    `<li>${u.stack?'<b>в стопке</b> · ':''}${m2(u.len)} · ${esc(where(u))}, ${lvl(u.z)} · под ${u.cabs.length} каб.: ${who(u)}</li>`).join('')}${st.under.length>4?`<li>и ещё ${st.under.length-4} мест</li>`:''}</ul></div>`;
}
function renderCard(){
  const st=plan.steps[cur],c=CB.get(st.cab),gr=GROUPS[c.g],S=plan.stages[st.stage-1],prev=cur?CB.get(plan.steps[cur-1].cab):null,prevSt=cur?plan.steps[cur-1]:null;
  const from=IT.get(st.start),to=IT.get(st.end),at=it=>it&&it.k!=='panel'?` · h=${Math.round(it.p[2]-((it.floor||1)===2?F2:0))}`:'';
  const notes=[];
  if(prevSt&&prevSt.front!==st.front)notes.push(`Новый участок работ: ${esc(frontName(st.front))}${st.floor!==prevSt.floor?`, ${st.floor} этаж`:''}.`);
  if(prev&&prev.type!==c.type)notes.push(`Смена бухты: ${prev.type} → ${c.type}.`);
  if(st.feedLater){const k=stepOf.get(st.feed);notes.push(`Питающий кабель начальной точки ляжет позже, на шаге ${k+1}: так он не окажется под этим кабелем в пучке.`);}
  if(c.k1)notes.push('Проходит гильзы узла K1.');
  if(c.floorLen>0)notes.push(`В полу ${m2(c.floorLen)}: своя гофра или ПНД под утеплителем, до стяжки.`);
  const list=plan.steps.slice(S.first-1,S.last).map((s,k)=>{const i=S.first-1+k,x=CB.get(s.cab);
    return `<li><button type="button" data-step="${i}" class="${i<cur?'done':''}"${i===cur?' aria-current="step"':''}><span class="n">${i+1}</span><span>${esc(x.g)} → ${esc(labelOf(s.end))}</span><span class="t">${x.type}</span></button></li>`;}).join('');
  const P=plan.stats;
  card.innerHTML=`<p class="mt-stage">Этап ${S.n} из ${plan.stages.length} · ${esc(frontName(S.front))} · ${S.floor} этаж</p>
<h3>Шаг ${cur+1} из ${plan.steps.length} · ${esc(c.g)} · ${esc(gr.n)}</h3>
<p class="mt-big"><i style="${swatch(c)}"></i>ВВГнг(А)-LS ${c.type} · отрезать ${fmt1(c.buy)} м</p>
<dl><dt>Откуда</dt><dd>${esc(labelOf(st.start))}<span class="m">${at(from)}</span></dd>
<dt>Куда</dt><dd>${esc(labelOf(st.end)+(c.o.lbl?' ('+c.o.lbl+')':''))}<span class="m">${at(to)}</span></dd>
<dt>Трасса</dt><dd class="m">${m2(c.len)}${c.walls.length?' · проходов: '+c.walls.length:''}</dd></dl>
${notes.map(t=>`<p class="mt-note">${t}</p>`).join('')}
${underHtml(st)}
<h4>Путь от начала</h4>${pathHtml(st)}
${c.walls.length?`<p class="m">Проходы: ${esc(c.walls.join('; '))}</p>`:''}
<h4>Этап ${S.n}: шаги ${S.first}–${S.last}</h4><ul class="mt-list">${list}</ul>
<details><summary>Как построен порядок</summary>
<ol><li>В стопке кабель, лежащий выше, укладывается раньше нижнего: нижний не заводится между плитой и уложенным.</li>
<li>На общей трассе раньше ложится кабель ближе к стене или оси пучка, новые — снаружи. На углах пучок гнётся лентой и порядок полос зеркалится, поэтому полностью это выполнить нельзя: выбран вариант с меньшей длиной заводов под уложенные.</li>
<li>Работа идёт участками: подряд все кабели от щита или одной КР, с одной расстановкой лестницы и бухт. Начало — у щита, второй этаж — после первого.</li>
<li>По возможности сначала кабель, питающий КР или начало цепочки, затем её отводы; меньше смен бухты и переходов.</li></ol>
<p>Этапов ${P.stages}, возвратов на участок ${P.returns}, смен бухты ${P.coilChanges}. Заводы под уложенные: ${m2(P.slide)} на ${P.slideSteps} шагах. План пересчитывается из схемы при каждом открытии страницы.</p></details>
<details><summary>Подготовка до протяжки</summary><ul>
<li>Корпуса КР: ${ITEMS.filter(i=>i.k==='box').length} шт., на потолке над ГКЛ.</li>
<li>Гильзы узла K1: ${k1Sleeves} × Ø50; стояк на 2 этаж: не менее ${riserSleeves} × Ø50.</li>
<li>Проходы через стены: ${Object.keys(wallCounts).length}.</li>
<li>Гофра или ПНД в полу: ${fmt1(floorTotal*1.1)} м.</li></ul></details>`;
  card.querySelectorAll('[data-step]').forEach(b=>b.addEventListener('click',()=>go(+b.dataset.step)));
  card.scrollTop=0;
}

const mode={
  enter(){
    saved={layers:{...state.layers},hidden:new Set(state.hidden),focus:state.focus,sel:state.sel,selHidden:$('sel').hidden};
    state.hidden.clear();Object.assign(state.layers,{power:true,light:true,points:true});$('sel').hidden=true;
    document.body.classList.add('montage-mode');bar.hidden=false;card.hidden=false;btn.setAttribute('aria-pressed','true');
    marks.forEach(s=>s.hidden=false);overlay.visible=true;
    show(cur,{follow:true,apply:false});
  },
  leave(){
    const s=saved;saved=null;Object.assign(state.layers,s.layers);state.hidden=s.hidden;state.focus=s.focus;state.sel=s.sel;$('sel').hidden=s.selHidden;
    document.body.classList.remove('montage-mode');bar.hidden=true;card.hidden=true;btn.setAttribute('aria-pressed','false');
    marks.forEach(s=>s.hidden=true);overlay.visible=false;
    api.layersUI();api.renderGroups();api.renderJournal();
  },
  // Уложенные — приглушённо, текущий — ярко с подсветкой, оставшиеся скрыты или едва видны.
  apply(){
    const rest=$('mt-rest').checked;
    for(const c of CAB){const m=c.mesh;if(!m)continue;const k=stepOf.get(c.id);
      if(k>cur){if(rest){m.material.opacity=0.06;m.material.depthWrite=false;}else m.visible=false;}
      else if(k<cur){m.material.opacity=0.42;m.material.depthWrite=false;}}
    syncOverlay();
  },
  select({cab,item}){
    if(cab&&stepOf.has(cab))go(stepOf.get(cab));
    else if(item){const k=plan.steps.findIndex(s=>{const c=CB.get(s.cab);return c.from===item||c.to===item;});if(k>=0)go(k);}
    return true;
  },
  tip(c){const k=stepOf.get(c.id);return k==null?'':`<br><span class="m">Монтаж: шаг ${k+1} · ${k<cur?'уже уложен':k>cur?'ещё не уложен':'текущий'}</span>`;}
};

api.onRender(()=>{
  if(api.mode!==mode||!markPts.length)return;
  const w=api.labelsEl.clientWidth,h=api.labelsEl.clientHeight,v=new THREE.Vector3();
  marks.forEach((s,i)=>{v.copy(markPts[i]).project(api.cam);const ok=v.z<1&&v.z>-1;s.style.display=ok?'':'none';
    if(ok){s.style.left=((v.x+1)/2*w)+'px';s.style.top=((1-v.y)/2*h-14)+'px';}});
});

function start(){
  if(api.mode===mode){api.setMode(null);return;}
  if(plan){api.setMode(mode);return;}
  btn.disabled=true;btn.textContent='Строю план…';
  // Даём странице отрисовать надпись: расчёт плана занимает пару секунд.
  setTimeout(()=>{
    try{build();}catch(e){console.error(e);btn.textContent='Монтаж: ошибка';btn.title='План монтажа не построился: '+e.message;return;}
    finally{btn.disabled=false;}
    btn.textContent='Монтаж';api.setMode(mode);
  },30);
}
btn.addEventListener('click',start);
$('mt-prev').addEventListener('click',()=>go(cur-1));
$('mt-next').addEventListener('click',()=>go(cur+1));
const jump=()=>{const v=parseInt($('mt-step').value,10);if(Number.isFinite(v))go(v-1);else renderBar();};
$('mt-step').addEventListener('change',jump);
$('mt-step').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();jump();}});
$('mt-stage').addEventListener('change',ev=>go(+ev.target.value));
$('mt-follow').addEventListener('change',ev=>{if(ev.target.checked)show(cur);});
$('mt-rest').addEventListener('change',()=>api.applyState());
document.addEventListener('keydown',ev=>{
  if(api.mode!==mode||ev.ctrlKey||ev.metaKey||ev.altKey)return;
  if(/^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName)&&ev.target.type!=='checkbox')return;
  const n=plan.steps.length,to={PageDown:cur+1,PageUp:cur-1,Home:0,End:n-1}[ev.key];
  if(to==null)return;ev.preventDefault();go(to);
});
// Для проверок и инструментов: план и переход к шагу без интерфейса.
window.HOUSE_MONTAGE={get plan(){return plan},get step(){return cur},start,go,mode};
})();
