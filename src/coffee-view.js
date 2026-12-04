// Временный слой выбора места кофемашины (QF33, открытый вопрос 10).
// Только вид: прибор, розетка, КР и ветки нарисованы эскизом поверх сцены через window.HOUSE_VIEW.
// В CAB, трассы, закупку, ведомость и проверки не входит; данные и расчёт модели не меняет.
// После выбора: удалить этот файл и строку его подключения в странице, выбранный вариант внести в модель
// обычными данными (ITEMS, LINKS), пункт QF33 в ISSUES и вопрос 10 в docs/open-questions.md закрыть.
(function(){
'use strict';
const api=window.HOUSE_VIEW,$=id=>document.getElementById(id);
const side=document.querySelector('.side'),tabsEl=document.querySelector('.side .tabs'),viewEl=$('view');
if(!api||!side||!tabsEl||!viewEl)return;
const {THREE,state,esc,V,S}=api;

// Места взяты из дизайн-проекта (стр. 11 — мебель, стр. 27 — привязки розеток, стр. 35 — развёртка кухни) и remplanner.
// Колонна у балки с юга на север: шкаф 1000, холодильник 600 (y7265–7865), ДШ/СВЧ 600 (y7865–8465), пенал 635 (y8465–9100).
// Длины — по осям, относительно нынешнего кабеля PANEL → K_M 9,29 м; питание от щита до КР идёт по его трассе через K1.
const VARS=[
  {n:1,col:0x0b9e8f,css:'#0b9e8f',short:'пенал',t:'Встроенная в пенал 635 у северной стены',
    body:[2860,8485,3330,9080,1040,1495],ctx:[2855,8465,3455,9100,0,2870],
    sock:[3455,8783,1700],sockT:'розетка кофемашины h=1700',box:[3200,8250,3260],
    paths:[[[3200,8250,3260],[3200,7950,3260],[3440,7950,3260],[3440,7950,1700]],
           [[3200,8250,3260],[3200,8783,3260],[3440,8783,3260],[3440,8783,1700]]],
    rows:[['Место','Ниша 455 мм в среднем ярусе пенала, ≈1040–1495 от пола. Пенал — стр. 11 и развёртка 01 на стр. 35; в проекте там шкаф с дверцей.'],
      ['Розетка','x3455 · y≈8780 (середина пенала) · h=1700: в верхнем ярусе над нишей, на одной высоте с розеткой СВЧ.'],
      ['КР','На потолке над колонной, x3200 · y8250 · +3260.'],
      ['Кабель','С КР +3,5 м. Вторым кабелем от щита +10,1 м 3×4 и 15 кабелей в K1.'],
      ['Плюсы','Розетка СВЧ остаётся на месте. Машина на удобной высоте, не над духовкой.'],
      ['Минусы','Пенал теряет часть места для хранения; гарнитур меняется против проекта.']]},
  {n:2,col:0xd6249f,css:'#d6249f',short:'над СВЧ',t:'Встроенная над СВЧ',
    body:[2860,7868,3330,8462,1495,1950],ctx:[2855,7865,3455,8465,0,2870],
    sock:[3455,8165,2050],sockT:'розетка кофемашины h=2050',box:[3200,8060,3260],
    move:[3455,7950,2050],moveT:'СВЧ: розетку поднять 1700 → 2050',
    paths:[[[3200,8060,3260],[3200,7950,3260],[3440,7950,3260],[3440,7950,2050]],
           [[3200,8060,3260],[3200,8165,3260],[3440,8165,3260],[3440,8165,2050]]],
    rows:[['Место','Ниша 455 мм над СВЧ, ≈1495–1950: вместо узкой панели и низа верхнего шкафа колонны ДШ/СВЧ (развёртка 01, стр. 35).'],
      ['Розетка','x3455 · y8165 (ось колонны, стр. 27: 935 от северной стены) · h=2050, над нишей.'],
      ['СВЧ','Розетку СВЧ (h=1700, y7950 по remplanner) придётся поднять на 2050: иначе она окажется за кофемашиной.'],
      ['КР','На потолке над колонной, x3200 · y8060 · +3260.'],
      ['Кабель','С КР +2,0 м. Вторым кабелем от щита +8,8 м 3×4 и 15 кабелей в K1.'],
      ['Плюсы','Самый короткий; классическая колонна из трёх приборов.'],
      ['Минусы','Меняется точка СВЧ из remplanner. Выдача и дисплей на высоте ≈1,5–1,9 м; три прибора друг над другом.']]},
  {n:3,col:0xe8a400,css:'#e8a400',short:'столешница',t:'Отдельно стоящая на столешнице',
    body:[200,8670,440,9080,900,1250],ctx:null,
    sock:[500,9100,1050],sockT:'розетка кофемашины h=1050',box:[3200,7800,3260],
    paths:[[[3200,7800,3260],[3200,7950,3260],[3440,7950,3260],[3440,7950,1700]],
           [[3200,7800,3260],[3200,9080,3260],[500,9080,3260],[500,9080,1050]]],
    rows:[['Место','Угол у северной стены над шкафом 600 и ПММ (стр. 11). Окно начинается с x935, поэтому стена у столешницы свободна только между углом и фартуком.'],
      ['Розетка','x≈500 · y9100 · h=1050: между углом и розетками фартука K_F2 (x800).'],
      ['КР','На потолке над колонной, x3200 · y7800 · +3260. Ветка к машине идёт по потолку вдоль северной стены над окном.'],
      ['Кабель','С КР +6,7 м. Вторым кабелем от щита +14,1 м 3×4 и 15 кабелей в K1.'],
      ['Плюсы','Гарнитур не меняется; подойдёт любая машина.'],
      ['Минусы','Самый длинный; новая трасса над окном. Занимает рабочий угол: до мойки 1,2 м столешницы.']]}
];
const KITCHEN=[0,7300,3455,9100,0,3350],COLUMN=[2800,7400,3455,9100,500,3300];
// Существующая техника колонны по развёртке 01 (стр. 35), высоты сняты по масштабу чертежа: только контур для ориентира.
const APPL=[['Х',[2860,7268,3330,7862,0,2050]],['СВЧ',[2860,7868,3330,8462,980,1360]],['ДШ',[2860,7868,3330,8462,450,970]]];

const cf={show:'all',vis:''};
const overlay=new THREE.Group();overlay.renderOrder=950;api.scene.add(overlay);
const unit=new THREE.BoxGeometry(1,1,1),unitEdges=new THREE.EdgesGeometry(unit);
const mat=(o)=>Object.assign(o,{transparent:true,depthTest:false,depthWrite:false});
const LBL=[];

function block(group,b,material,edges){
  const [x,y,X,Y,z,Z]=b,c=V([(x+X)/2,(y+Y)/2,(z+Z)/2]),sc=[(X-x)*S,(Z-z)*S,(Y-y)*S];
  if(material){const m=new THREE.Mesh(unit,material);m.position.copy(c);m.scale.set(...sc);m.renderOrder=950;group.add(m);}
  if(edges){const l=new THREE.LineSegments(unitEdges,edges);l.position.copy(c);l.scale.set(...sc);l.renderOrder=951;group.add(l);}
}
// Эскиз ветки — пунктир вдоль осей, чтобы не путать с рассчитанными трассами.
function dashed(group,pts,material,r=11,dash=140,gap=70){
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],k=[0,1,2].find(j=>a[j]!==b[j]);if(k==null)continue;
    const s=Math.sign(b[k]-a[k]),L=Math.abs(b[k]-a[k]);
    for(let t=0;t<L;t+=dash+gap){
      const e=Math.min(L,t+dash),p=a.slice(),q=a.slice();p[k]=a[k]+s*t;q[k]=a[k]+s*e;
      const lo=[0,1,2].map(j=>Math.min(p[j],q[j])-(j===k?0:r)),hi=[0,1,2].map(j=>Math.max(p[j],q[j])+(j===k?0:r));
      block(group,[lo[0],lo[1],hi[0],hi[1],lo[2],hi[2]],material,null);
    }
  }
}
function plate(p,f){const [x,y,z]=p,h=45,t=12;
  return f==='N'?[x-h,y-t,x+h,y,z-h,z+h]:[x-t,y-h,x,y+h,z-h,z+h];}
function mkSpan(text,css){
  const s=document.createElement('span');s.className='k cf-l';s.textContent=text;s.style.borderLeftColor=css;s.hidden=true;
  api.labelsEl.appendChild(s);return {s};
}
function label(text,p,v,main){LBL.push(Object.assign(mkSpan(text,v.css),{v:V(p),n:v.n,main}));}

const ctx=new THREE.Group();overlay.add(ctx);
const grey=mat(new THREE.LineBasicMaterial({color:0x7b8a8f,opacity:0.9}));
for(const [t,b] of APPL){block(ctx,b,null,grey);LBL.push(Object.assign(mkSpan(t,'#7b8a8f'),{v:V([(b[0]+b[2])/2,(b[1]+b[3])/2,(b[4]+b[5])/2]),n:'ctx'}));}
for(const v of VARS){
  const g=new THREE.Group();g.userData.n=v.n;overlay.add(g);v.group=g;
  const solid=mat(new THREE.MeshBasicMaterial({color:v.col,opacity:0.95}));
  const glass=mat(new THREE.MeshBasicMaterial({color:v.col,opacity:0.3}));
  const line=mat(new THREE.LineBasicMaterial({color:v.col,opacity:0.95}));
  const thin=mat(new THREE.LineBasicMaterial({color:v.col,opacity:0.45}));
  if(v.ctx)block(g,v.ctx,null,thin);
  block(g,v.body,glass,line);
  block(g,plate(v.sock,v.sock[1]===9100?'N':'W'),solid,null);
  if(v.move)block(g,plate(v.move,'W'),solid,line);
  const [bx,by,bz]=v.box;block(g,[bx-60,by-60,bx+60,by+60,bz-40,bz+40],glass,line);
  dashed(g,[[3440,by,3260],[bx+60,by,3260]],solid,14);
  for(const p of v.paths)dashed(g,p,solid);
  const [x,y,X,Y,,Z]=v.body;
  label(`${v.n} · ${v.short}`,[(x+X)/2,(y+Y)/2,Z+90],v,true);
  label(v.sockT,[v.sock[0],v.sock[1],v.sock[2]-110],v,false);
  label('КР QF33',[bx,by,bz+110],v,false);
  if(v.move)label(v.moveT,[v.move[0],v.move[1],v.move[2]+110],v,false);
}

// Видимость: слой выбран, первый этаж включён, не «Внутри дома» и не «Монтаж».
function syncVis(){
  const on=cf.show!=='off'&&state.layers.floor1&&!state.interior&&!api.mode;
  const key=on+'|'+cf.show+'|'+state.layers.labels;if(key===cf.vis)return false;cf.vis=key;
  overlay.visible=on;
  for(const v of VARS)v.group.visible=on&&(cf.show==='all'||cf.show===v.n);
  const one=typeof cf.show==='number';
  for(const L of LBL)L.s.hidden=!(on&&state.layers.labels&&(cf.show===L.n||(L.n==='ctx'&&one)||(cf.show==='all'&&L.main)));
  return true;
}
const tmp=new THREE.Vector3();
api.onRender(()=>{
  if(syncVis()){api.render();return;}
  const w=viewEl.clientWidth,h=viewEl.clientHeight,cam=api.cam;
  for(const L of LBL){if(L.s.hidden)continue;tmp.copy(L.v).project(cam);const ok=tmp.z<1&&tmp.z>-1;
    L.s.style.display=ok?'':'none';if(ok){L.s.style.left=((tmp.x+1)/2*w)+'px';L.s.style.top=((1-tmp.y)/2*h)+'px';}}
});

function frame(n){
  const b=new THREE.Box3(),add=p=>b.expandByPoint(V(p));
  const boxPts=bb=>[[bb[0],bb[1],bb[4]],[bb[2],bb[3],bb[5]]];
  const vs=n==='all'?VARS:VARS.filter(v=>v.n===n);
  boxPts(n==='all'||n===3?KITCHEN:COLUMN).forEach(add);
  for(const v of vs){boxPts(v.body).forEach(add);add(v.sock);add(v.box);v.paths.flat().forEach(add);add([3455,7950,1700]);}
  b.expandByScalar(0.2);
  state.layers.floor2=false;state.layers.furn=true;api.layersUI();api.applyState();
  api.fitBounds(b,new THREE.Vector3(-1,0.4,-0.55));
}

// Карточка в боковой панели.
const style=document.createElement('style');
style.textContent=`#coffee-info{border-bottom:1px solid var(--rule);background:var(--paper);flex:none;max-height:40vh;overflow:auto}
#coffee-info summary{cursor:pointer;padding:9px 12px;font:600 13.5px var(--f-body)}
#coffee-info .cf-in{padding:0 12px 10px}
#coffee-info .cf-btns{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 6px}
#coffee-info button{font:500 12px var(--f-body);padding:5px 8px;border:1px solid var(--rule);background:var(--sheet);color:var(--ink);cursor:pointer;min-height:30px}
#coffee-info button[aria-pressed="true"]{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
#coffee-info .cf-sw{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:-1px}
#coffee-info h3{margin:6px 0 2px;font:600 13.5px var(--f-body)}
#coffee-info dl{display:grid;grid-template-columns:62px 1fr;gap:3px 8px;margin:6px 0;font-size:12.5px}
#coffee-info dt{color:var(--ink3)}
#coffee-info dd{margin:0;color:var(--ink2)}
#coffee-info p,#coffee-info li{margin:4px 0;font-size:12.5px;color:var(--ink2)}
#coffee-info ul{margin:4px 0;padding-left:0;list-style:none}
#coffee-info .cf-note{border-left:3px solid var(--info);padding:4px 8px;background:var(--sheet)}
#labels span.cf-l{border-left-width:4px}
body.interior-mode #coffee-info,body.montage-mode #coffee-info{display:none}`;
document.head.appendChild(style);
const card=document.createElement('section');card.id='coffee-info';card.setAttribute('aria-label','Кофемашина: выбор места');
card.innerHTML=`<details><summary>Кофемашина QF33 · 3 варианта места</summary><div class="cf-in">
<div class="cf-btns" role="group" aria-label="Показать вариант"><button type="button" data-v="all">Все</button>${VARS.map(v=>`<button type="button" data-v="${v.n}"><span class="cf-sw" style="background:${v.css}"></span>${v.n} · ${esc(v.short)}</button>`).join('')}<button type="button" data-v="off">Скрыть</button></div>
<div id="cf-body"></div></div></details>`;
side.insertBefore(card,tabsEl);
const POWER='QF33 — B16, это ≈3,7 кВт. СВЧ на 38 см ≈1,3 кВт, островная вытяжка 0,13–0,28 кВт, встраиваемая кофемашина ≈1,6 кВт: вместе до 3,2 кВт (≈14 А). Хватает и при одновременной работе.';
const NOTE='Эскиз для выбора: в расчёт, закупку и проверки не входит. Пунктир — ветки от новой КР; питание от щита до КР идёт по нынешнему кабелю QF33 через K1, там остаётся 14 кабелей. Длины по осям, к закупке ≈ +20 %.';
function renderCard(){
  card.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===String(cf.show))));
  const body=$('cf-body'),v=VARS.find(x=>x.n===cf.show);
  if(v){body.innerHTML=`<h3><span class="cf-sw" style="background:${v.css}"></span>${v.n}. ${esc(v.t)}</h3><dl>${v.rows.map(([a,b])=>`<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
<button type="button" id="cf-frame">Показать вариант крупно</button><p class="cf-note">${esc(NOTE)}</p>`;}
  else if(cf.show==='all'){body.innerHTML=`<p>Места кофемашины нет ни в дизайн-проекте (стр. 11, 21, 25, 27, 35), ни в remplanner. Три варианта на выбор:</p>
<ul>${VARS.map(x=>`<li><span class="cf-sw" style="background:${x.css}"></span>${x.n}. ${esc(x.t)} · ${esc(x.rows.find(r=>r[0]==='Кабель')[1].split('.')[0])}</li>`).join('')}</ul>
<button type="button" id="cf-frame">Показать кухню</button><p class="cf-note">${esc(POWER)}</p><p class="cf-note">${esc(NOTE)}</p>`;}
  else body.innerHTML='<p>Варианты скрыты.</p>';
  const fb=$('cf-frame');if(fb)fb.addEventListener('click',()=>frame(cf.show));
}
card.querySelectorAll('[data-v]').forEach(b=>b.addEventListener('click',()=>{
  const k=b.dataset.v,n=k==='all'||k==='off'?k:+k,changed=n!==cf.show;cf.show=n;renderCard();syncVis();api.render();
  if(changed&&n!=='off'&&n!=='all')frame(n);
}));
renderCard();syncVis();api.render();
window.COFFEE_VARIANTS={show(n){cf.show=n;renderCard();syncVis();api.render();},frame};
})();
