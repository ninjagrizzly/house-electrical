// Поиск, связи и сравнение локальных вариантов. Работает и в обычной странице с диска.
(function(){
'use strict';
const api=window.HOUSE_VIEW;
if(!api)return;
const {state,THREE,V,CBY}=api, m=window.HOUSE_MODEL;
const index=window.HouseDependencies.buildDependencyIndex(m);
const $=id=>document.getElementById(id);
const config=window.HOUSE_SCENE??{}, variants=config.variants??[];
const query=new URLSearchParams(location.search);
const variant=variants[Number(query.get('variant'))]?Number(query.get('variant')):0;
const current=variants[variant];
// В исходной сцене при сравнении показываем изменения именно выбранной альтернативы.
const compare=variant||(+query.get('compare')>0&&variants[+query.get('compare')]?+query.get('compare'):1);
const alternative=variants[compare];
const unique=xs=>[...new Set(xs)];
const rows=refs=>refs.map(ref=>index.records.get(ref)).filter(Boolean);

const style=document.createElement('style');
style.textContent=`
.side{overflow:auto;min-width:0}
.side .sum{flex:none}
.side .pane{min-height:150px}
#sel{order:-1;overflow-wrap:anywhere}
#inspector{order:-2;flex:none;display:grid;gap:6px;padding:9px 12px;border-bottom:1px solid var(--rule);font-size:12px}
.interior-mode #inspector,.montage-mode #inspector{display:none}
#inspector form,#inspector .actions,#compare-row{display:flex;gap:5px;align-items:center}
#inspector .actions{flex-wrap:wrap}
#inspector [hidden]{display:none}
#inspector input,#inspector select{flex:1;min-width:0;background:var(--sheet);font:12px var(--f-mono)}
#inspector button,#inspector select,#inspector input{padding:5px 7px;min-height:29px;border:1px solid var(--rule);color:var(--ink)}
#inspector button{font:500 12px var(--f-body);background:var(--paper);cursor:pointer}
#inspector button:hover,#inspector button:focus-visible{border-color:var(--accent)}
#inspector button[aria-pressed=true],#inspector button[type=submit]{background:var(--accent);color:var(--accent-ink)}
#inspector button:disabled{color:var(--ink3);cursor:default}
#inspect-note,#compare-info{color:var(--ink2);overflow-wrap:anywhere}
#compare-info.invalid,#inspect-note.invalid{color:var(--crit)}
#inspect-note:empty{display:none}
#inspect-list{font-size:12px;color:var(--ink2)}
#inspect-list summary{cursor:pointer;margin:5px 0}
#inspect-list button{font:12px var(--f-mono);color:var(--accent);margin:0 4px 4px 0;overflow-wrap:anywhere;max-width:100%}
@media(max-width:450px){#inspector form{flex-wrap:wrap}#inspector input{min-width:105px}}
`;
document.head.append(style);
const panel=document.createElement('section');
panel.id='inspector';
panel.setAttribute('aria-label','Объекты модели');
panel.innerHTML=`
  <div id="compare-row" hidden>
    <select id="compare-variant" aria-label="Вариант модели"></select>
    <button id="compare-toggle" type="button"></button>
  </div>
  <div id="compare-info" hidden></div>
  <form><input id="inspect-id" type="search" aria-label="ID объекта" placeholder="ID · c38, b20_hs" title="Щелчок по кабелю или точке. Alt + щелчок по конструкции. Для нескольких ID используйте запятую." list="inspect-suggestions" autocomplete="off" spellcheck="false">
    <datalist id="inspect-suggestions"></datalist>
    <button type="submit">Найти</button>
    <button type="button" id="inspect-copy" disabled>Копировать ID</button>
  </form>
  <div class="actions">
    <button id="inspect-links" aria-pressed="false" disabled>Связи</button>
    <button id="inspect-problems" aria-pressed="false">Проблемы</button>
    <button id="inspect-changed" aria-pressed="false" hidden>Изменения</button>
    <button id="inspect-url" title="Скопировать локальную ссылку с камерой и слоями">Ссылка</button>
  </div>
  <div id="inspect-note" role="status"></div>`;
$('sum').before(panel);
const input=$('inspect-id'), note=$('inspect-note'), card=$('sel');
const tell=(text,invalid=false)=>{note.textContent=text;note.classList.toggle('invalid',invalid);};
const split=value=>String(value).split(',').map(x=>x.trim()).filter(Boolean);
const refsFor=f=>f?.refs??(f?.grp?['groups:'+f.grp]:f?.iss!=null?['issues:'+m.ISSUES[f.iss].id]:[]);
const selectable=f=>!['problems','changed'].includes(f?.highlight);

// Конфликты всех видов проверяет CLI. Для страницы без плана доступны расчётные проверки КР.
let problems=current?.problems;
function problemRefs(){
  if(!problems){
    const found=[];
    for(const [id,cables] of window.HouseEngine.boxTransits(m)){
      if(cables.size)found.push('items:'+id,...[...cables].map(c=>'cables:'+c));
    }
    for(const box of m.boxOver)found.push('items:'+box.id,...index.get('items',box.id).cables.map(c=>'cables:'+c));
    problems=unique(found);
  }
  return problems;
}
if(!current)$('inspect-problems').textContent='Проблемы КР';

function linked(refs){
  const links=new Set();
  for(const r of rows(refs)){
    for(const ref of [...r.refs,...r.dependents])links.add(ref);
    const cables=r.bounds&&r.kind!=='edge'?index.affected(r.ref).primary:r.cables;
    for(const id of cables){
      links.add('cables:'+id);
      const c=CBY.get(id);
      links.add('items:'+c.from);links.add('items:'+c.to);
    }
  }
  for(const ref of refs)links.delete(ref);
  return [...links];
}
function list(refs,title){
  const details=document.createElement('details'), summary=document.createElement('summary');
  details.id='inspect-list';details.open=true;
  summary.textContent=title+' · '+refs.length;
  details.append(summary);
  for(const ref of refs){
    const r=index.records.get(ref);
    const button=document.createElement('button');
    button.type='button';button.textContent=r?ref:ref+' (нет в этом варианте)';
    button.disabled=!r;button.title=r?.label??'';
    button.onclick=()=>go(ref);
    details.append(button);
  }
  return details;
}

// Один слой поверх модели. Геометрия кабелей общая с видом, при смене разноса она заменяется.
// Материалы подсветки учитывают обрезку межэтажных кабелей, размеры КР берём с их реальных корпусов.
const overlay=new THREE.Group();
overlay.name='inspector';overlay.renderOrder=880;api.scene.add(overlay);
const unit=new THREE.BoxGeometry(1,1,1), outline=new THREE.EdgesGeometry(unit);
const material={transparent:true,depthTest:false,depthWrite:false};
const wire=new THREE.MeshBasicMaterial({...material,opacity:.92});
const line=new THREE.LineBasicMaterial(material);
const fill=new THREE.MeshBasicMaterial({...material,opacity:.17});
const colors={selection:0x008f84,links:0x008f84,problems:0xe54423,changed:0xbb34cb};
const passById=new Map(api.passMeshes.map(o=>[o.userData.passId,o]));
function objectBounds(r){
  const mesh=r.collection==='items'?api.itemMeshes.get(r.id):
    r.collection==='passages'?passById.get(r.id):r.kind==='cable'?CBY.get(r.id).mesh:null;
  if(mesh)return new THREE.Box3().setFromObject(mesh);
  if(r.bounds)return new THREE.Box3().setFromPoints(r.bounds.map(V));
  if(r.p)return new THREE.Box3().setFromPoints([V(r.p)]);
  if(r.xy)return new THREE.Box3().setFromPoints([V([...r.xy,r.floor===2?m.F2:0])]);
  return null;
}
function layer(r){
  if(r.collection==='items')return 'points';
  if(r.kind==='cable')return m.GROUPS[CBY.get(r.id).g].k;
  if(['passage','wall','floor','window'].includes(r.kind))return 'walls';
  if(r.kind==='ceiling')return 'ceil';
  if(['furniture','tv'].includes(r.kind))return 'furn';
}
function reveal(records){
  for(const r of records){
    const b=objectBounds(r),key=layer(r);
    if(!b)continue;
    if(key)state.layers[key]=true;
    if(b.min.y<m.F2*api.S)state.layers.floor1=true;
    if(b.max.y>=m.F2*api.S)state.layers.floor2=true;
    if(r.data.g){
      state.hidden.delete(r.data.g);
      state.layers[m.GROUPS[r.data.g].k]=true;
    }
  }
  api.layersUI();
}
function frame(records){
  const bounds=new THREE.Box3();
  for(const r of records){
    const b=objectBounds(r);
    if(b)bounds.union(b);
  }
  if(bounds.isEmpty())return;
  api.stopNavigation();
  $('legend').open=$('navhelp').open=false;
  api.fitBounds(bounds.expandByScalar(.16));
}
function draw(records,mode){
  overlay.clear();
  if(!state.layers.floor1&&!state.layers.floor2)return;
  const color=colors[mode];
  wire.color.setHex(color);line.color.setHex(color);fill.color.setHex(color);
  for(const r of records){
    if(r.kind==='cable'){
      const mesh=CBY.get(r.id).mesh;
      if(!mesh.visible)continue;
      wire.clippingPlanes=mesh.material.clippingPlanes;
      const path=new THREE.Mesh(mesh.geometry,wire);
      path.userData.ref=r.ref;overlay.add(path);
      continue;
    }
    const key=layer(r), b=objectBounds(r);
    if(!b||key&&!state.layers[key]||r.collection==='items'&&!api.itemMeshes.get(r.id).visible)continue;
    if(!state.layers.floor1)b.min.y=Math.max(b.min.y,m.F2*api.S);
    if(!state.layers.floor2)b.max.y=Math.min(b.max.y,m.F2*api.S);
    if(b.isEmpty())continue;
    const size=b.getSize(new THREE.Vector3()).max(new THREE.Vector3(.045,.045,.045));
    for(const marker of [new THREE.Mesh(unit,fill),new THREE.LineSegments(outline,line)]){
      marker.scale.copy(size);b.getCenter(marker.position);
      marker.userData.ref=r.ref;overlay.add(marker);
    }
  }
}

// Обновляем панель и подсветку при любом выборе, включая щелчок в 3D и строку журнала.
let shown, drawn, mesh, selection=[];
function sync(){
  const f=state.focus;
  overlay.visible=!state.interior&&!api.mode;
  if(!overlay.visible)return;
  const mode=f?.highlight??'selection';
  if(shown!==f){
    shown=f;drawn=null;tell('');
    const refs=refsFor(f);
    selection=rows(f?.marked??refs);
    input.value=selectable(f)?refs.join(', '):'';
    $('inspect-copy').disabled=!input.value;
    $('inspect-links').disabled=!input.value;
    for(const name of ['links','problems','changed'])$('inspect-'+name).setAttribute('aria-pressed',String(name===mode));
    if(refs.length&&mode==='selection'&&card.hidden){
      const row=index.records.get(refs[0]);
      if(row)tell(row.ref+' · '+row.label);
    }
    card.scrollTop=0;
    if(refs.length)panel.parentElement.scrollTop=0;
  }
  const key=[state.spacing,...Object.values(state.layers),...state.hidden].join('|');
  if(drawn!==key||mesh!==m.CAB[0]?.mesh){drawn=key;mesh=m.CAB[0]?.mesh;draw(selection,mode);}
}
api.onApply(sync);

function choose(refs,{highlight='selection',frame:fit=true,show=true}={}){
  const selected=rows(refs);
  const links=highlight==='links'?linked(refs):[];
  const marked=unique([...refs,...links]);
  // Группа, стопка или правило сами не рисуются. В режиме изменений подсвечиваем
  // только фактически изменившиеся кабели, а не всех соседей по общим стопкам.
  if(highlight==='selection')for(const r of selected)if(!objectBounds(r))for(const id of r.cables)marked.push('cables:'+id);
  const visible=rows(unique(marked));
  if(show)reveal(visible);
  if(fit)frame(selected.some(objectBounds)?selected:visible);
  const one=refs.length===1?selected[0]:null;
  if(highlight==='selection'&&(one?.kind==='cable'||one?.collection==='items')){
    api.select(one.kind==='cable'?{cab:one.id}:{item:one.id});
    api.renderIssues();
    return;
  }
  const cables=visible.filter(r=>r.kind==='cable').map(r=>r.id);
  const items=visible.filter(r=>r.collection==='items').map(r=>r.id);
  const f=api.focusFor(cables,[]);
  for(const id of items)f.items.add(id);
  if(one?.kind==='group')f.grp=one.id;
  state.focus={...f,refs,highlight,marked:visible.map(r=>r.ref)};
  state.sel=null;
  const title={problems:current?'Конфликты модели':'Переполнение и транзит в КР',
    changed:'Изменения · '+alternative?.name,links:'Связи · '+refs.join(', '),
    selection:one?one.ref+' · '+one.label:'Выбранные объекты'};
  const h=document.createElement('h3');
  h.textContent=title[highlight];card.replaceChildren(h);
  if(highlight==='links')card.append(list(links,'Зависимости'));
  else if(!one||highlight!=='selection')card.append(list(refs,'Объекты'));
  if(visible.some(objectBounds)){
    const fitButton=document.createElement('button');
    fitButton.type='button';fitButton.textContent='В кадр';
    fitButton.onclick=()=>{reveal(visible);api.applyState();api.renderGroups();frame(visible);};
    card.append(fitButton,' ');
  }
  const close=document.createElement('button');
  close.id='selx';close.type='button';close.textContent='Показать всё';close.onclick=api.clearFocus;
  card.append(close);card.hidden=false;
  api.applyState();api.renderJournal();api.renderGroups();api.renderIssues();
  if(!visible.some(objectBounds))tell('У выбранных объектов нет геометрии в этом варианте.');
}
function go(ids,options={}){
  if(state.interior||api.mode)return;
  let refs;
  try{
    refs=unique(split(ids).map(id=>index.find(id).ref));
    if(!refs.length)throw new Error('Введите ID объекта.');
  }catch(error){tell(error.message,true);return;}
  choose(refs,options);
}
panel.querySelector('form').onsubmit=event=>{event.preventDefault();go(input.value);};
input.oninput=()=>{
  const term=input.value.trim().toLowerCase(), hints=$('inspect-suggestions');
  hints.replaceChildren();
  if(term.length<2)return;
  for(const r of index.rows){
    if(!r.ref.toLowerCase().includes(term)&&!r.label.toLowerCase().includes(term))continue;
    hints.append(new Option(r.label,r.ref));
    if(hints.children.length===30)break;
  }
};
function highlight(mode){
  if(state.focus?.highlight===mode){
    if(mode==='links')choose(refsFor(state.focus),{frame:false,show:false});
    else api.clearFocus();
    return;
  }
  const refs=mode==='links'?refsFor(state.focus):mode==='changed'?alternative.changed:problemRefs();
  if(!refs.length){tell('Нет объектов для подсветки.');return;}
  choose(refs,{highlight:mode,frame:false,show:false});
}
for(const mode of ['links','changed','problems'])$('inspect-'+mode).onclick=()=>highlight(mode);

// Страница загружает данные варианта до calculate(). Передаём через URL точную камеру и видимость.
const xyz=v=>[v.x/api.S,v.z/api.S,v.y/api.S];
function sceneUrl(next=variant){
  const url=new URL(location.href), p=url.searchParams, cam=api.cam;
  const target=cam.position.clone().addScaledVector(cam.getWorldDirection(new THREE.Vector3()),api.nav.depth);
  const snapshot={eye:xyz(cam.position),at:xyz(target),q:cam.quaternion.toArray(),zoom:cam.zoom,
    mode:state.navMode,persp:Number(state.persp),view:state.view,spacing:state.spacing,
    layers:Object.keys(state.layers).filter(k=>state.layers[k]),hidden:[...state.hidden],
    id:selectable(state.focus)?refsFor(state.focus):[],highlight:state.focus?.highlight??'selection'};
  if(alternative)Object.assign(snapshot,{variant:next,compare:next||compare});
  for(const [key,value] of Object.entries(snapshot))p.set(key,value);
  return url.href;
}
async function copy(value,message){
  try{
    await navigator.clipboard.writeText(value);tell(message);
  }catch{
    // При запрете записи из file:// даём возможность скопировать текст вручную.
    const field=document.createElement('input');
    field.readOnly=true;field.value=value;
    tell('Нажмите Ctrl+C. ');note.append(field);field.select();
  }
}
$('inspect-copy').onclick=()=>copy(refsFor(state.focus).join(', '),'ID скопирован.');
$('inspect-url').onclick=()=>copy(sceneUrl(),'Локальная ссылка на сцену скопирована.');
if(alternative){
  $('compare-row').hidden=$('compare-info').hidden=$('inspect-changed').hidden=false;
  const select=$('compare-variant');
  variants.forEach((v,i)=>select.append(new Option(v.name,i)));
  select.value=String(variant);
  select.onchange=()=>location.assign(sceneUrl(+select.value));
  const toggle=$('compare-toggle');
  toggle.textContent=variant?'До изменений':'После · '+alternative.name;
  toggle.onclick=()=>location.assign(sceneUrl(variant?0:compare));
  const delta=n=>(n>0?'+':'')+n.toLocaleString('ru-RU',{maximumFractionDigits:6});
  const info=$('compare-info');
  info.classList.toggle('invalid',!alternative.ok);
  const status=alternative.ok?'Проверки пройдены':'Ошибки · '+alternative.errors.join(', ');
  info.textContent=alternative.name+' · трассы '+delta(alternative.lengthMm)+' мм · закупка '+delta(alternative.buyM)+' м · '+status;
}

function openScene(){
  const layers=query.has('layers')?split(query.get('layers')):config.layers;
  for(const k of Object.keys(state.layers)){
    if(Array.isArray(layers))state.layers[k]=layers.includes(k);
    else if(typeof layers?.[k]==='boolean')state.layers[k]=layers[k];
  }
  state.hidden=new Set(split(query.get('hidden')??'').filter(g=>Object.hasOwn(m.GROUPS,g)));
  const spacing=Number(query.get('spacing')??config.spacing);
  if(Number.isInteger(spacing)&&spacing>=0&&spacing<=40&&spacing%2===0&&spacing!==state.spacing){
    state.spacing=spacing;$('sp').value=spacing;$('spo').textContent=spacing+' мм';api.buildCables();
  }
  api.layersUI();api.applyState();api.renderGroups();
  const view=query.get('view')??config.view;
  if(view||layers)api.setView(['top','ne'].includes(view)?view:'sw');
  const vector=(key,n=3)=>{
    const value=query.has(key)?split(query.get(key)).map(Number):config[key];
    if(Array.isArray(value)&&value.length===n&&value.every(Number.isFinite))return value;
  };
  const eye=vector('eye'),at=vector('at'),q=vector('q',4);
  const mode=query.get('mode')??config.mode;
  if(mode)api.setNavMode(mode);
  const persp=query.has('persp')?query.get('persp')==='1':config.persp;
  if(persp!=null||eye)api.setPersp(persp??true);
  const refs=query.has('id')?query.getAll('id').flatMap(split):
    config.selection??unique(variants.flatMap(v=>v.selection??[]));
  const highlight=query.get('highlight')??config.highlight;
  const options={frame:!eye,show:!layers};
  if(highlight==='changed'&&alternative)choose(alternative.changed,{...options,highlight});
  else if(highlight==='problems')choose(problemRefs(),{...options,highlight});
  else if(refs.length){
    if(highlight==='links')options.highlight='links';
    if(alternative&&refs.some(ref=>!index.records.has(ref)&&alternative.changed.includes(ref)))choose(refs,options);
    else go(refs,options);
  }
  const cam=api.cam;
  if(eye){
    cam.position.copy(V(eye));
    const target=V(at??[3920,4550,1150]);
    api.nav.depth=Math.max(.05,cam.position.distanceTo(target));
    if(q&&Math.abs(Math.hypot(...q)-1)<1e-8)cam.quaternion.fromArray(q);
    else cam.lookAt(target);
    $('legend').open=$('navhelp').open=false;
  }
  const zoom=Number(query.get('zoom')??config.zoom);
  if(cam.isOrthographicCamera&&zoom>=.3&&zoom<=60){cam.zoom=zoom;cam.updateProjectionMatrix();}
  api.render();
}
window.HOUSE_INSPECTOR={go,sceneUrl};
if(query.size||current)openScene();
})();
