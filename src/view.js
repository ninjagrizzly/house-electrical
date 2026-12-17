// 3D-сцена и интерфейс страницы. Получают готовый результат ядра.
// Собственные имена закрыты в функции; проверки в node этот файл не выполняют.
(function(){
'use strict';
if(!window.THREE){ fail('не загрузилась библиотека Three.js. Проверьте интернет и обновите страницу.'); return; }
const {
  GROUPS,NOT_ROUTED,ITEMS,WALLS,CEILS,FLOORS,FURN,TVS,ROOMS,UNDER,F2,F2ROOM,
  U_DRIVERS,U_WALLS,U_WINDOWS,U_CEILS,U_FLOORS,U_ROOMS,
  sub,add,dist,dot,G,NP,IT,fmtS,CAB,BUN,laneOff,offsetPts,boxHulls,
  riserCabs,riserSleeves,k1Cabs,k1Sleeves,byType,lengthMm,buyM,conduitM,boxes,posts,fmt1,labelOf,ISSUES,
}=window.HOUSE_MODEL;

/* =====================================================================
   3D
   ===================================================================== */
const S=0.001;
const V=p=>new THREE.Vector3(p[0]*S,p[2]*S,p[1]*S);
const view=document.getElementById('view'),canvas=document.getElementById('cv');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
renderer.localClippingEnabled=true;
renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));renderer.setClearColor(0x000000,0);
const scene=new THREE.Scene();
scene.add(new THREE.AmbientLight(0xffffff,0.78));
const dl=new THREE.DirectionalLight(0xffffff,0.42);dl.position.set(-4,9,6);scene.add(dl);
const center=new THREE.Vector3(3.92,1.15,4.55);
const camO=new THREE.OrthographicCamera(-1,1,1,-1,-200,200),camP=new THREE.PerspectiveCamera(36,1,0.05,300);
let cam=camO;
const css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim()||'#888';
const col=n=>new THREE.Color(css(n));

const groups={walls:new THREE.Group(),ceil:new THREE.Group(),furn:new THREE.Group(),under:new THREE.Group(),cables:new THREE.Group(),items:new THREE.Group(),marks:new THREE.Group()};
Object.values(groups).forEach(g=>scene.add(g));
const themed=[];
function boxMesh(x0,y0,x1,y1,z0,z1,matFill,matLine){
  const g=new THREE.BoxGeometry((x1-x0)*S,(z1-z0)*S,(y1-y0)*S);const grp=new THREE.Group();
  if(matFill){const m=new THREE.Mesh(g,matFill);grp.add(m);}
  if(matLine){grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(g),matLine));}
  grp.position.set((x0+x1)/2*S,(z0+z1)/2*S,(y0+y1)/2*S);return grp;
}
const M={
  wallF:new THREE.MeshLambertMaterial({transparent:true,opacity:0.2,depthWrite:false}),
  gklF:new THREE.MeshLambertMaterial({transparent:true,opacity:0.12,depthWrite:false}),
  glassF:new THREE.MeshLambertMaterial({color:0xb5dbe3,transparent:true,opacity:0.22,depthWrite:false,side:THREE.DoubleSide}),
  glassL:new THREE.LineBasicMaterial({color:0x799da5,transparent:true,opacity:0.7}),
  beamF:new THREE.MeshLambertMaterial({transparent:true,opacity:0.62}),
  wallL:new THREE.LineBasicMaterial({transparent:true,opacity:0.75}),
  gklL:new THREE.LineBasicMaterial({transparent:true,opacity:0.5}),
  floorF:new THREE.MeshBasicMaterial({transparent:true,opacity:0.45,depthWrite:false,side:THREE.DoubleSide}),
  floorL:new THREE.LineBasicMaterial({transparent:true,opacity:0.6}),
  ceilL:new THREE.LineDashedMaterial({dashSize:0.12,gapSize:0.08,transparent:true,opacity:0.7}),
  furnL:new THREE.LineBasicMaterial({transparent:true,opacity:0.55}),
  tvF:new THREE.MeshLambertMaterial({transparent:true,opacity:0.55})
};
themed.push(()=>{M.wallF.color=col('--wallfill');M.gklF.color=col('--wallfill');M.beamF.color=col('--beam');M.wallL.color=col('--wall');M.gklL.color=col('--wall');
  M.floorF.color=col('--floor');M.floorL.color=col('--wall');M.ceilL.color=col('--ink3');M.furnL.color=col('--furn');M.tvF.color=col('--ink2');});
// В prepareData геометрия конструкций сгруппирована по этажам в порядке исходных коллекций.
const floorRefs=key=>[1,2].flatMap(f=>window.HOUSE_MODEL.data[key].filter(r=>r.floor===f).map(r=>key+':'+r.id));
const wallRefs=floorRefs('walls'),floorIds=floorRefs('floors'),ceilingRefs=floorRefs('ceilings');
for(const [i,[k,x0,y0,x1,y1,z0,z1]] of [...WALLS,...U_WALLS].entries()){
  const f=k==='glass'?M.glassF:k==='beam'?M.beamF:k==='gkl'?M.gklF:M.wallF,l=k==='glass'?M.glassL:k==='gkl'?M.gklL:M.wallL;
  const m=boxMesh(x0,y0,x1,y1,z0,z1,f,l);if(k==='glass'){m.userData.glass=true;m.children.forEach(o=>o.userData.glass=true);}if(k==='beam')m.userData.beam=1;m.userData.floor=z0>=F2?2:1;groups.walls.add(m);
  m.userData.ref=wallRefs[i];
}
for(const [i,[x0,y0,x1,y1,z=0]] of [...FLOORS,...U_FLOORS.map(f=>[...f,F2])].entries()){
  const g=new THREE.PlaneGeometry((x1-x0)*S,(y1-y0)*S);g.rotateX(-Math.PI/2);
  const m=new THREE.Mesh(g,M.floorF);m.position.set((x0+x1)/2*S,z*S,(y0+y1)/2*S);m.userData.floor=z>=F2?2:1;m.renderOrder=-1;groups.walls.add(m);
  m.userData.ref=floorIds[i];
}
for(const [i,[x0,y0,x1,y1,z]] of [...CEILS,...U_CEILS].entries()){
  const pts=[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]].map(([x,y])=>V([x,y,z]));
  const g=new THREE.BufferGeometry().setFromPoints(pts);const l=new THREE.Line(g,M.ceilL);l.computeLineDistances();l.userData.floor=z>=F2?2:1;groups.ceil.add(l);
  l.userData.ref=ceilingRefs[i];
}
for(const [i,f] of FURN.entries()){
  const obj=boxMesh(...f,null,M.furnL);obj.userData.ref='furniture:'+window.HOUSE_MODEL.data.furniture[i].id;groups.furn.add(obj);
}
const uFurn=[[100,900,950,2700,0,750],[2300,100,3400,2200,0,650],[4300,100,7000,800,0,750],[4800,1900,7200,2700,0,850],[700,7100,2900,8800,0,650],[5550,7000,7800,7600,0,2250]];
for(const [x0,y0,x1,y1,z0,z1] of uFurn){const m=boxMesh(x0,y0,x1,y1,F2+z0,F2+z1,null,M.furnL);m.userData.floor=2;groups.furn.add(m);}
for(const [i,t] of TVS.entries()){
  const obj=boxMesh(...t,M.tvF,null);obj.userData.ref='tvs:'+window.HOUSE_MODEL.data.tvs[i].id;groups.furn.add(obj);
}
for(let i=0;i<14;i++){const x0=3800+i*280;groups.furn.add(boxMesh(x0,2966,x0+280,3880,0,(i+1)*205,null,M.furnL));}
// подложка remplanner
if(REMPLANNER_SRC.startsWith('data:')){
  const tex=new THREE.TextureLoader().load(REMPLANNER_SRC,()=>render());
  const g=new THREE.PlaneGeometry(UNDER.w*S,UNDER.h*S);g.rotateX(-Math.PI/2);
  const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:0.92,depthWrite:false}));
  m.position.set((UNDER.x0+UNDER.w/2)*S,0.004,(UNDER.y0+UNDER.h/2)*S);m.renderOrder=0;groups.under.add(m);
}

// Размерный план 2 этажа (стр. 28 PDF), совмещён по внутреннему контуру 7835×9100.
if(FLOOR2_SRC.startsWith('data:')){
 const tex=new THREE.TextureLoader().load(FLOOR2_SRC,()=>render());
 const geo=new THREE.PlaneGeometry(8.435,9.7);geo.rotateX(-Math.PI/2);
 const m=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:0.92,depthWrite:false}));
 m.position.set(3.9175,F2*S+0.004,4.55);m.renderOrder=0;m.userData.floor=2;groups.under.add(m);
}

// Интерьер — отдельный слой представления. Координаты электрики и расчётные трассы не меняет.
// Мебель приближённо по стр. 11 PDF: крупные объёмы и узнаваемые приборы, без монтажных привязок.
const interior=new THREE.Group();scene.add(interior);interior.visible=false;
const interiorPick=[],interiorBlocks=[];
const voxelMats=new Map();
function voxel(b,color,floor=1,item=null,solid=false){
  if(!voxelMats.has(color))voxelMats.set(color,new THREE.MeshLambertMaterial({color}));
  const [x,y,X,Y,z,Z]=b,base=floor===2?F2:0;
  const m=new THREE.Mesh(new THREE.BoxGeometry((X-x)*S,(Z-z)*S,(Y-y)*S),voxelMats.get(color));
  m.position.copy(V([(x+X)/2,(y+Y)/2,base+(z+Z)/2]));m.userData.floor=floor;
  if(item){m.userData.item=item;interiorPick.push(m);}
  interior.add(m);if(solid)interiorBlocks.push({x,y,X,Y,floor,z,Z});return m;
}
const PAL={wood:0xa88c69,top:0xe5d6bd,fabric:0x819b91,cushion:0xb9c9b8,white:0xf0eee6,metal:0x637579,screen:0x243c48,tile:0xd8ddd7,rug:0xc9bca2};
function cabinet(b,floor=1,item=null){voxel(b,PAL.wood,floor,item,true);const [x,y,X,Y,z,Z]=b;
  voxel([x+8,y+8,X-8,Y-8,Z,Z+30],PAL.top,floor,item);
}
function sofa(x,y,w,d,floor=1){
  voxel([x,y,x+w,y+d,80,400],PAL.fabric,floor,null,true);
  voxel([x,y,x+180,y+d,400,850],PAL.fabric,floor);
  voxel([x+180,y,x+w,y+130,400,740],PAL.fabric,floor);
  voxel([x+180,y+d-130,x+w,y+d,400,740],PAL.fabric,floor);
  for(let i=0;i<3;i++)voxel([x+190,y+145+i*(d-290)/3,x+w-30,y+135+(i+1)*(d-290)/3,400,540],PAL.cushion,floor);
}
function bed(x,y,w,d,floor=2){
  voxel([x,y,x+w,y+d,90,360],PAL.wood,floor,null,true);
  voxel([x+30,y+20,x+w-30,y+d-20,360,560],PAL.white,floor);
  voxel([x+30,y+20,x+w-30,y+d-580,560,610],PAL.fabric,floor);
  for(let i=0;i<2;i++)voxel([x+60+i*w/2,y+d-490,x+w/2-30+i*w/2,y+d-90,560,690],PAL.cushion,floor);
  voxel([x,y+d-35,x+w,y+d+35,100,1050],PAL.wood,floor);
}
function table(x,y,w,d,floor=1){
  voxel([x,y,x+w,y+d,710,760],PAL.top,floor,null,true);
  for(const a of [x+55,x+w-110])for(const b of [y+55,y+d-110])voxel([a,b,a+55,b+55,0,710],PAL.wood,floor);
}
function chair(x,y,floor=1){
  voxel([x,y,x+430,y+430,380,460],PAL.fabric,floor,null,true);
  voxel([x,y+350,x+430,y+430,460,900],PAL.fabric,floor);
  for(const a of [x+40,x+340])for(const b of [y+40,y+340])voxel([a,b,a+45,b+45,0,380],PAL.wood,floor);
}
function screen(b,floor,item){voxel(b,PAL.screen,floor,item);}
// Первый этаж: гостиная, столовая, кухня и технические помещения.
voxel([900,2350,2650,4850,2,12],PAL.rug);
sofa(80,2090,870,3000);table(1300,4100,700,650);
voxel([285,2240,680,2680,550,650],PAL.top);
screen([3390,2815,3455,4265,1000,1830],1,'s20_TV1a');
table(3800,1120,1160,800);for(const [x,y] of [[4100,570],[4100,2110],[3260,1320],[5150,1320]])chair(x,y);
chair(6700,350);screen([7750,690,7830,1970,1300,2030],1,'s20_TV2a');
voxel([4115,20,5015,240,2640,2960],PAL.white,1,'AC1');
voxel([4170,245,4960,255,2680,2740],PAL.metal,1,'AC1');
voxel([7100,20,7500,230,1960,2350],PAL.white,1,'BR1');
voxel([7490,750,7810,2020,0,600],PAL.wood,1,'s20_fire',true);
screen([7450,930,7490,1800,120,450],1,'s20_fire');
// Шкафы кухни с отдельными дверцами; остров и техника выбираются как их реальные точки питания.
for(let i=0;i<5;i++)cabinet([i*570,8500,(i+1)*570-8,9100,0,870],1,i===0||i===2?'K_P':null);
voxel([1000,8610,1610,9020,900,925],PAL.metal,1,'K_P');
voxel([850,6200,1850,7200,0,870],PAL.wood,1,'K_F4',true);
voxel([830,6180,1870,7220,870,920],PAL.top,1,'K_F4');
voxel([1010,6440,1710,7000,920,940],PAL.screen,1,'K_V');
for(const x of [1110,1460])for(const y of [6530,6810])voxel([x,y,x+170,y+170,940,945],PAL.metal,1,'K_V');
for(let i=0;i<3;i++)cabinet([2855,6300+i*700,3455,6990+i*700,0,2450],1,i===2?'K_H':i===1?'K_D':'K_M');
voxel([2835,7100,2855,7670,500,1090],PAL.screen,1,'K_D');
voxel([2835,6380,2855,6900,1450,1850],PAL.screen,1,'K_M');
voxel([2825,7760,2855,8370,100,2170],PAL.white,1,'K_H');
for(const y of [6700,7400,8100])voxel([2815,y,2830,y+180,1150,1180],PAL.metal);
chair(230,6410);chair(230,6990);
cabinet([3755,6590,4350,7780,0,2500]);
voxel([4950,7470,5400,7770,0,450],PAL.fabric);
voxel([5580,6980,5700,7240,1330,1690],PAL.screen,1,'DM');
// Сантехника и приборы котельной.
cabinet([5830,4940,6660,5240,0,800]);voxel([5900,4970,6480,5230,810,855],PAL.white);
voxel([7200,4050,7700,4630,0,440],PAL.white,1,null,true);
voxel([7225,4790,7820,5276,0,850],PAL.white,1,'WM',true);
voxel([7225,4790,7820,5276,870,1720],PAL.white,1,'WM');
for(const z of [200,1070])voxel([7205,4900,7225,5160,z,z+350],PAL.screen,1,'WM');
voxel([7540,6720,7800,7180,1180,1980],PAL.white,1,'Q1');
voxel([7515,6870,7540,7030,1400,1510],PAL.screen,1,'Q1');
voxel([7610,7260,7800,7420,1250,1500],PAL.metal,1,'Q3');
voxel([7380,2570,7770,2830,0,850],PAL.white,1,'RB');
for(let i=0;i<14;i++)voxel([3800+i*280,2966,4080+i*280,3880,0,(i+1)*205],PAL.top);
// Второй этаж по мебели PDF: детская, кабинет, спальня, гардероб и оба санузла.
bed(2300,100,1100,2150);cabinet([100,3200,2100,3780,0,650],2);
table(100,2200,800,800,2);chair(1050,2420,2);chair(500,1250,2);
screen([15,700,65,1600,1100,1700],2,'U_C2');
voxel([15,1390,220,1800,1950,2310],PAL.white,2,'U_CBR');
table(4470,100,1400,650,2);chair(4920,950,2);
for(let i=0;i<3;i++)cabinet([7230,100+i*850,7820,940+i*850,0,2350],2);
sofa(4800,1900,2200,850,2);screen([3760,820,3810,1730,1150,1740],2,'U_O3');
bed(650,7000,2100,1900);cabinet([80,8440,530,9000,0,500],2);
screen([3510,9040,4400,9090,900,1700],2,'U_B4');
cabinet([3820,8570,4300,9060,0,720],2,'U_B5');
for(let i=0;i<4;i++)cabinet([7235,6900+i*540,7820,7430+i*540,0,2250],2,i===0?'U_G7s':null);
cabinet([5550,6900,7160,7480,0,2250],2,'U_G7s');
voxel([7640,7830,7800,8600,2300,2670],PAL.white,2,'U_GAC');
cabinet([200,3970,1700,4500,0,800],2,'U_V2');
voxel([300,4010,1550,4460,805,855],PAL.white,2,'U_V2');
voxel([20,3970,70,4670,1100,2000],PAL.metal,2,'U_V1');
voxel([750,5100,2450,5900,0,580],PAL.white,2,null,true);
voxel([880,5230,2320,5770,580,610],PAL.metal,2);
voxel([2900,4020,3390,4550,0,450],PAL.white,2,null,true);
cabinet([5580,6260,6520,6740,0,790],2,'U_M1');
voxel([5650,6310,6450,6680,800,840],PAL.white,2,'U_M1');
voxel([6500,5190,6920,5650,0,450],PAL.white,2,null,true);
voxel([7020,5050,7800,6740,0,570],PAL.white,2,null,true);
voxel([7140,5170,7680,6620,570,610],PAL.metal,2);
// Стеклянное ограждение вместо стены столовой/лестницы: тонкие стойки и поручень.
for(const x of [3770,4780,5790,6800,7820])voxel([x-12,2888,x+12,2924,0,1100],PAL.metal);
voxel([3755,2888,7835,2924,1080,1110],PAL.metal);
// Тонкая рама стеклянной перегородки ванной. Восточный проход открыт со стороны спальни.
for(const x of [0,1335,2675,3475])voxel([x-12,6078,x+12,6112,0,2850],PAL.metal,2);
voxel([0,6078,3475,6112,2826,2850],PAL.metal,2);
voxel([0,6078,2675,6112,0,24],PAL.metal,2);
voxel([2675,6078,3475,6112,2280,2310],PAL.metal,2);
// Оконные рамы и условное стекло внутри существующих проёмов.
const windows1=[[0,1255,0,3135,110,2430],[0,5025,0,6045,110,2430],[0,7105,0,8135,110,2430],[330,0,2860,0,0,2520],[5550,0,6570,0,110,2430],[935,9100,2820,9100,1020,2535],[7835,5555,7835,6360,900,2100]];
for(const [floor,windows] of [[1,windows1],[2,U_WINDOWS.map(w=>w.axis===0?[w.a,w.at+150,w.b,w.at+150,w.sill-F2,w.head-F2]:[w.at+150,w.a,w.at+150,w.b,w.sill-F2,w.head-F2])]]){
  for(const [x,y,X,Y,z,Z] of windows){
    const dx=X-x,dy=Y-y;
    voxel([x-4,y-4,X+4,Y+4,z,Z],0xcce3e5,floor);
    voxel([x-25,y-25,X+25,Y+25,z,z+45],PAL.white,floor);
    voxel([x-25,y-25,X+25,Y+25,Z-45,Z],PAL.white,floor);
    for(const t of [0,0.5,1]){const a=x+dx*t,b=y+dy*t;voxel([a-25,b-25,a+25,b+25,z,Z],PAL.white,floor);}
  }
}
// Потолки непрозрачны в интерьере. Выбранный кабель рисуется поверх как рентген трассы.
for(const [floor,cs] of [[1,CEILS],[2,U_CEILS]])for(const [x,y,X,Y,z] of cs)voxel([x,y,X,Y,z,z+25],PAL.white,floor);
const WALK_ROOMS=[
 {n:'Гостиная',floor:1,p:[2100,3900],at:[0,3500,1200]}, {n:'Кухня',floor:1,p:[1850,7800],at:[2200,9100,1250]},
 {n:'Столовая',floor:1,p:[6100,2200],at:[4300,1400,1400]}, {n:'Холл',floor:1,p:[4800,5300],at:[5600,5150,1400]},
 {n:'Прихожая',floor:1,p:[4900,7050],at:[5550,7826,1000]}, {n:'Санузел',floor:1,p:[6600,4470],at:[6100,5150,1200]},
 {n:'Котельная',floor:1,p:[6700,6400],at:[6240,5440,1650]},
 {n:'Детская',floor:2,p:[1800,3000],at:[3000,1000,1200]}, {n:'Кабинет',floor:2,p:[5400,1600],at:[5400,300,1200]},
 {n:F2ROOM.B,floor:2,p:[3050,6700],at:[1500,8300,1000]}, {n:F2ROOM.G,floor:2,p:[5000,8200],at:[7600,7800,1600]},
 {n:F2ROOM.V,floor:2,p:[2400,4700],at:[1400,5500,1000]}, {n:F2ROOM.M,floor:2,p:[6200,5800],at:[6650,6500,1200]},
 {n:'Холл',floor:2,p:[4700,5300],at:[4100,4200,1650]}
];

// --- точки ---
const FACE={E:[1,0,0],W:[-1,0,0],N:[0,0,-1],S:[0,0,1],D:[0,-1,0],U:[0,1,0]};
const itemMeshes=new Map();
const shared={plate:new THREE.BoxGeometry(1,1,1),sph:new THREE.SphereGeometry(1,14,10),tor:new THREE.TorusGeometry(0.045,0.009,8,28)};
const kindColor={sock:'--d-sock',ip:'--d-ip',sockS:'--d-pink',rj:'--d-rj',sw1:'--d-sw',sw2:'--d-sw',swx:'--d-swx',swm:'--d-pink',out:'--d-out',curt:'--d-out',out6:'--c6',led:'--d-led',spot:'--d-spot',pend1:'--d-fix',pend2:'--d-spot',bra:'--d-fix',lamp:'--d-fix',box:'--kr',panel:'--panel',riser:'--ink3'};
function makeItem(it){
  const grp=new THREE.Group();const mat=new THREE.MeshLambertMaterial({color:0xffffff,transparent:true});
  mat.userData={cv:kindColor[it.k]};const fv=FACE[it.f]||[0,0,1];
  const pos=V(it.p).add(new THREE.Vector3(fv[0],fv[1],fv[2]).multiplyScalar(0.012));
  const along=(it.f==='E'||it.f==='W')?'z':'x';
  const add3=(mesh)=>{mesh.userData.item=it.id;grp.add(mesh);return mesh;};
  if(['sock','ip','sockS','rj','sw1','sw2','swx','swm'].includes(it.k)){
    const n=it.n||1,w=0.072*n,h=0.072,t=0.016;const m=add3(new THREE.Mesh(shared.plate,mat));
    if(along==='z') m.scale.set(t,h,w); else m.scale.set(w,h,t);
    m.position.copy(pos);
    const e=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(m.scale.x,m.scale.y,m.scale.z)),edgeMat);e.position.copy(pos);grp.add(e);
  } else if(['out','curt','out6','led'].includes(it.k)){
    const m=add3(new THREE.Mesh(shared.sph,mat));m.scale.setScalar(it.k==='out6'?0.04:0.03);m.position.copy(pos);
  } else if(it.k==='spot'){
    const m=add3(new THREE.Mesh(shared.plate,mat));m.scale.set(0.17,0.014,0.085);m.position.copy(V(it.p)).add(new THREE.Vector3(0,-0.008,0));
  } else if(it.k==='pend2'){
    const base=V(it.p);[[0,0.11],[0.1,-0.06],[-0.1,-0.06]].forEach(([dx,dz])=>{const m=add3(new THREE.Mesh(shared.sph,mat));m.scale.setScalar(0.11);m.position.set(base.x+dx,2.35,base.z+dz);});
    const cord=new THREE.Line(new THREE.BufferGeometry().setFromPoints([base,new THREE.Vector3(base.x,2.46,base.z)]),edgeMat);grp.add(cord);
  } else if(it.k==='pend1'){
    const base=V(it.p);const m=add3(new THREE.Mesh(shared.plate,mat));m.scale.set(0.06,0.05,1.0);m.position.set(base.x,2.25,base.z);
    [-0.4,0.4].forEach(dz=>grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(base.x,base.y,base.z+dz),new THREE.Vector3(base.x,2.28,base.z+dz)]),edgeMat)));
  } else if(it.k==='bra'||it.k==='lamp'){
    const m=add3(new THREE.Mesh(shared.plate,mat));if(it.k==='lamp')m.scale.set(0.3,0.06,0.3);else if(along==='z')m.scale.set(0.08,0.07,0.12);else m.scale.set(0.12,0.07,0.08);
    m.position.copy(pos).add(new THREE.Vector3(fv[0]*0.04,it.k==='lamp'?-0.03:0,fv[2]*0.04));
  } else if(it.k==='box'){
    // корпус: полупрозрачный, чтобы были видны концы кабелей внутри; размер задаёт sizeBoxes по концам кабелей
    const fm=new THREE.MeshLambertMaterial({transparent:true,opacity:0.3,depthWrite:false});fm.userData={cv:'--kr',op:0.3};
    const em=new THREE.LineBasicMaterial({transparent:true,opacity:0.95});em.userData={cv:'--kr',op:0.95};
    const m=add3(new THREE.Mesh(shared.plate,fm));m.renderOrder=2;m.position.copy(V(it.p));m.scale.setScalar(0.1);
    const e=new THREE.LineSegments(new THREE.EdgesGeometry(shared.plate),em);e.position.copy(m.position);e.scale.copy(m.scale);grp.add(e);
    grp.userData.box={m,e};
  } else if(it.k==='panel'){
    const m=add3(new THREE.Mesh(shared.plate,mat));m.scale.set(0.8,1.1,0.15);m.position.set(6.24,1.4,5.43);
    const e=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.8,1.1,0.15)),edgeMat);e.position.copy(m.position);grp.add(e);
  } else if(it.k==='riser'){
    const a=V([it.p[0],it.p[1],it.floor===2?F2:3350]),b=V(it.p);if(it.floor===2)b.y+=0.12;grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a,b]),edgeMat));
    const cone=add3(new THREE.Mesh(new THREE.ConeGeometry(0.06,0.16,12),mat));cone.position.copy(b);
  }
  grp.userData.item=it.id;grp.userData.floor=it.floor||1;grp.userData.mats=[mat];
  return grp;
}
const edgeMat=new THREE.LineBasicMaterial({transparent:true,opacity:0.8});
themed.push(()=>{edgeMat.color=col('--ink2');});
for(const it of ITEMS){const g=makeItem(it);itemMeshes.set(it.id,g);groups.items.add(g);}

// проходы через стены
const passMat=new THREE.MeshLambertMaterial({transparent:true,opacity:0.9});
themed.push(()=>{passMat.color=col('--pass');});
const passMeshes=[];
// У разных проходов бывает одинаковая подпись (ps07, ps12). Корпус и нагрузка относятся к ID.
const passAt=new Map(window.HOUSE_MODEL.data.edges.map(e=>[e.id,e.passage]));
for(const {id,n:w} of window.HOUSE_MODEL.data.passages){
  const n=window.HouseEngine.passageLoad(window.HOUSE_MODEL,id).cables.length;if(!n)continue;
  const e=G.edges.find(e=>passAt.get(e.edgeId)===id);
  const a=NP(e.a),b=NP(e.b),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
  const m=new THREE.Mesh(shared.plate,passMat);const dx=Math.abs(b[0]-a[0]),dy=Math.abs(b[1]-a[1]);
  const span=Math.max(0.06,n*0.02+0.03);
  if(dx>=dy)m.scale.set(Math.max(0.08,dx*S),0.07,span);else m.scale.set(span,0.07,Math.max(0.08,dy*S));
  m.position.copy(V(mid));m.userData={pass:w,passId:id,count:n,floor:mid[2]>=F2?2:1};groups.marks.add(m);passMeshes.push(m);
}

// --- кабели ---
const secVar=s=>s>=6?'--c6':s>=4?'--c4':s>=2.5?'--c25':s>=1.5?'--c15':'--c075';
const secR=s=>s>=6?0.0085:s>=2.5?0.0065:0.0055;
function dotTexture(){
  const c=document.createElement('canvas');c.width=8;c.height=32;const x=c.getContext('2d');
  x.fillStyle=css('--c6');x.fillRect(0,0,8,32);x.fillStyle=css('--sheet');x.beginPath();x.arc(4,16,3.2,0,Math.PI*2);x.fill();
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;return t;
}
let dotTex=null;
function mergeGeos(geos){
  let total=0;const arr=geos.map(g=>{const ng=g.index?g.toNonIndexed():g;total+=ng.attributes.position.count;return ng;});
  const pos=new Float32Array(total*3),nor=new Float32Array(total*3),uv=new Float32Array(total*2);let o=0;
  for(const g of arr){pos.set(g.attributes.position.array,o*3);nor.set(g.attributes.normal.array,o*3);if(g.attributes.uv)uv.set(g.attributes.uv.array,o*2);o+=g.attributes.position.count;g.dispose();}
  const out=new THREE.BufferGeometry();out.setAttribute('position',new THREE.BufferAttribute(pos,3));out.setAttribute('normal',new THREE.BufferAttribute(nor,3));out.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  out.computeBoundingSphere();return out;
}
const UP=new THREE.Vector3(0,1,0);
function cableGeo(c,sp,radius){
  const raw=offsetPts(c,sp).map(V),pts=[];
  for(const p of raw) if(!pts.length||pts[pts.length-1].distanceTo(p)>1e-4) pts.push(p);
  const r=radius||secR(c.s),geos=[];
  for(let i=0;i<pts.length-1;i++){
    const a=pts[i],b=pts[i+1],d=new THREE.Vector3().subVectors(b,a),L=d.length();if(L<1e-4)continue;
    const g=new THREE.CylinderGeometry(r,r,L,7,1,true);const uv=g.attributes.uv;for(let k=0;k<uv.count;k++)uv.setY(k,uv.getY(k)*L/0.045);
    const q=new THREE.Quaternion().setFromUnitVectors(UP,d.clone().normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5),q,new THREE.Vector3(1,1,1)));geos.push(g);
  }
  for(let i=1;i<pts.length-1;i++){const g=new THREE.SphereGeometry(r,8,6);g.translate(pts[i].x,pts[i].y,pts[i].z);geos.push(g);}
  return geos.length?mergeGeos(geos):new THREE.BufferGeometry();
}
// Корпус распаечной коробки охватывает концы всех её кабелей при текущем разносе: границы считает boxHulls (routing.js)
function sizeBoxes(sp){
  for(const [id,{lo,hi}] of boxHulls(sp)){const B=itemMeshes.get(id).userData.box;if(!B)continue;
    B.m.scale.set((hi[0]-lo[0])*S,(hi[2]-lo[2])*S,(hi[1]-lo[1])*S);B.m.position.copy(V([(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,(lo[2]+hi[2])/2]));
    B.e.scale.copy(B.m.scale);B.e.position.copy(B.m.position);
  }
}
// Проход через стену (гильзы K1 и остальные): блок охватывает кабели там, где они реально идут при текущем разносе
// (+25 мм по сторонам), по длине — толщина стены, через которую проходит трасса
function sizePasses(sp){
  const bb=new Map();
  for(const c of CAB) for(const q of c.segs){const w=passAt.get(q.e?.edgeId);if(!w)continue;const O=laneOff(c,q,sp);
    if(!bb.has(w))bb.set(w,{lo:[1e9,1e9,1e9],hi:[-1e9,-1e9,-1e9],ax:q.ax,a:q.a,b:q.b});const b=bb.get(w);
    for(const p of [add(q.a,O),add(q.b,O)])for(let k=0;k<3;k++){b.lo[k]=Math.min(b.lo[k],p[k]);b.hi[k]=Math.max(b.hi[k],p[k]);}}
  for(const m of passMeshes){const b=bb.get(m.userData.passId);if(!b)continue;const lo=b.lo.slice(),hi=b.hi.slice(),ax=b.ax;
    // стена, которую пересекает ось трассы: по ней обрезаем длину блока
    let best=null,bo=0;
    for(const [,x0,y0,x1,y1,z0,z1] of [...WALLS,...U_WALLS]){const B=[[x0,x1],[y0,y1],[z0,z1]];let ok=true;
      for(let k=0;k<3;k++)if(k!==ax&&!(b.a[k]>B[k][0]&&b.a[k]<B[k][1])&&!(k===2&&m.userData.pass.includes('над верхом')&&Math.abs(b.a[k]-z1)<100))ok=false;if(!ok)continue;
      const o=Math.min(hi[ax],B[ax][1])-Math.max(lo[ax],B[ax][0]);if(o>bo){bo=o;best=B[ax];}}
    if(best){lo[ax]=Math.max(lo[ax],best[0]-10);hi[ax]=Math.min(hi[ax],best[1]+10);}
    if(hi[ax]-lo[ax]<60){const c=(lo[ax]+hi[ax])/2;lo[ax]=c-30;hi[ax]=c+30;}
    for(let k=0;k<3;k++)if(k!==ax){lo[k]-=25;hi[k]+=25;}
    m.scale.set((hi[0]-lo[0])*S,(hi[2]-lo[2])*S,(hi[1]-lo[1])*S);m.position.copy(V([(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,(lo[2]+hi[2])/2]));
    const L=m.userData.pass.startsWith('Узел K1')&&LBL.find(L=>L.s.textContent.startsWith('K1'));
    if(L)L.v.copy(V([(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]-110]));
  }
}
function buildCables(){
  for(const c of CAB){if(c.mesh){groups.cables.remove(c.mesh);c.mesh.geometry.dispose();c.mesh.material.dispose();}}
  if(!dotTex)dotTex=dotTexture();
  for(const c of CAB){
    const mat=c.s>=6?new THREE.MeshLambertMaterial({map:dotTex,transparent:true}):new THREE.MeshLambertMaterial({color:col(secVar(c.s)),transparent:true});
    const m=new THREE.Mesh(cableGeo(c,state.spacing),mat);m.userData.cable=c.id;c.mesh=m;groups.cables.add(m);
  }
  sizeBoxes(state.spacing);sizePasses(state.spacing);
  applyState();
}

/* =====================================================================
   СОСТОЯНИЕ И UI
   ===================================================================== */
const state={spacing:20,hidden:new Set(),layers:{floor1:true,floor2:true,power:true,light:true,points:true,walls:true,ceil:true,furn:true,under:false,labels:true},focus:null,sel:null,hover:null,view:'sw',persp:false,navMode:'fly',interior:false,insideFloor:1,insideRoom:0,route:null,routePinned:false};
let extMode=null;   // внешний режим вида (src/montage-view.js), см. setExtMode в конце файла
const applyHooks=[];
const LAYERS=[['floor1','1 этаж'],['floor2','2 этаж'],['power','Силовые'],['light','Свет'],['points','Точки'],['walls','Стены'],['ceil','Потолки'],['furn','Мебель'],['under','Подложки (планы)'],['labels','Подписи']];
const CBY=new Map(CAB.map(c=>[c.id,c]));
const pointGroups=new Map(ITEMS.map(it=>[it.id,new Set([it.g,...CAB.filter(c=>c.from===it.id||c.to===it.id).map(c=>c.g)].filter(Boolean))]));
const cabKind=c=>GROUPS[c.g].k;
const shownFloor=f=>state.layers['floor'+f];
const pointShown=p=>shownFloor(p.y>=F2*S?2:1);
function cableVisible(c){return !state.hidden.has(c.g)&&state.layers[cabKind(c)]&&c.segs.some(q=>
  (shownFloor(1)&&Math.min(q.a[2],q.b[2])<F2)||(shownFloor(2)&&Math.max(q.a[2],q.b[2])>=F2));}
// Общий полигон кабеля обрезается ровно по уровню пола: длинные вводы из щита показываются на нужном этаже.
function visibleBounds(){
  const b=new THREE.Box3();
  for(const k of ['walls','items','cables'])for(const o of groups[k].children){
    if(!o.visible)continue;const q=new THREE.Box3().setFromObject(o);
    if(k==='cables'){if(!shownFloor(1))q.min.y=Math.max(q.min.y,F2*S);if(!shownFloor(2))q.max.y=Math.min(q.max.y,F2*S);}
    if(!q.isEmpty())b.union(q);
  }
  return b.isEmpty()?new THREE.Box3(new THREE.Vector3(0,0,0),new THREE.Vector3(7.835,6.65,9.1)):b;
}
function itemVisible(it){
  if(!shownFloor(it.floor||1))return false;
  if(!state.layers.points) return it.k==='panel';
  if(!it.g) return true;
  return [...pointGroups.get(it.id)].some(g=>!state.hidden.has(g)&&state.layers[GROUPS[g].k]);
}
function applyState(){
  const F=state.interior?null:state.focus;
  const floors=[1,2].filter(shownFloor),both=floors.length===2,two=shownFloor(2)&&!shownFloor(1);
  document.getElementById('floor-stamp').innerHTML=`<div class="big">Совушки · ${floors.length?floors.join(' + ')+' этаж'+(both?'а':''):'этажи скрыты'}</div><div>Отм. от пола этажа</div><div>Эскиз · 08.11.2026</div><div>${both?'1 эт. потолок +3170':two?'потолок +2850':'потолок +3170'}</div><div>${both?'2 эт. потолок +2850':two?'верх стен +3000':'плита +3350'}</div><div class="last">${two?'обход стен +3040':'1 эт. трасса +3260'}</div><div class="last">${shownFloor(2)?'2 эт. пол условно +3650':'низ балки +2875'}</div>`;
  for(const k of ['floor1','floor2']){const el=document.getElementById('ly-'+k);if(el)el.checked=state.layers[k];}

  for(const c of CAB){if(!c.mesh)continue;c.mesh.visible=!state.interior&&cableVisible(c);const on=!F||F.cab.has(c.id);const m=c.mesh.material;
    m.clippingPlanes=shownFloor(1)&&shownFloor(2)?[]:[new THREE.Plane(new THREE.Vector3(0,shownFloor(2)?1:-1,0),(shownFloor(2)?-1:1)*F2*S)];
    m.opacity=on?1:0.09;m.depthWrite=on;m.emissive&&m.emissive.setHex(state.hover===c.id||state.sel===c.id?0x333333:0x000000);}
  for(const it of ITEMS){const g=itemMeshes.get(it.id);if(!g)continue;g.visible=itemVisible(it);const on=!F||F.items.has(it.id);
    g.traverse(o=>{const m=o.material;if(!m||!m.transparent)return;const op=m.userData&&m.userData.op!=null?m.userData.op:null;
      if(op!=null)m.opacity=on?op:Math.min(op,0.1);else if(o.isMesh)m.opacity=on?1:0.12;});}
  groups.walls.visible=state.layers.walls;groups.ceil.visible=state.layers.ceil;groups.furn.visible=state.layers.furn&&!state.interior;groups.under.visible=state.layers.under;
  groups.marks.visible=state.layers.walls&&!state.interior;
  for(const k of ['walls','ceil','furn','under','marks'])for(const o of groups[k].children)o.visible=shownFloor(o.userData.floor||1);
  interiorStyle();syncRouteOverlay();
  for(const it of ITEMS){const on=state.interior&&state.route?.items.has(it.id);itemMeshes.get(it.id).traverse(o=>{if(o.isMesh&&o.material.emissive)o.material.emissive.setHex(on?0x886020:0);});}
  document.getElementById('labels').style.display=state.layers.labels?'':'none';
  if(extMode&&extMode.apply)extMode.apply();
  for(const hook of applyHooks)hook();
  render();
}
function retheme(){
  themed.forEach(f=>f());
  for(const it of ITEMS){const g=itemMeshes.get(it.id);g&&g.traverse(o=>{if(o.material&&o.material.userData&&o.material.userData.cv)o.material.color=col(o.material.userData.cv);});}
  if(dotTex){dotTex.dispose();dotTex=dotTexture();}
  for(const c of CAB){if(!c.mesh)continue;if(c.s>=6){c.mesh.material.map=dotTex;c.mesh.material.needsUpdate=true;}else c.mesh.material.color=col(secVar(c.s));}
  interiorStyle();render();
}
const riserCables=()=>riserCabs;
function focusFor(cabIds,itemIds){
  const cab=new Set(cabIds||[]),items=new Set(itemIds||[]);
  for(const id of itemIds||[]){for(const c of id==='RISER'?riserCables():CAB.filter(c=>c.to===id||c.from===id))cab.add(c.id);}
  for(const id of cab){const c=CBY.get(id);if(c){items.add(c.from);items.add(c.to);}}
  items.add('PANEL');return {cab,items};
}

// Цепь питания ищется только внутри своей группы. Общий проходной не объединяет группы.
// Параллельные кабели двух рядов проходного включаются оба, соседние ответвления — нет.
const supplyCache=new Map();
function supplyRoute(id){
  if(supplyCache.has(id))return supplyCache.get(id);
  const driver=U_DRIVERS.find(d=>d.point===id),origin=driver?driver.driver:id,it=IT.get(origin);
  const route={id,origin,secondary:!!driver,cab:new Set(),items:new Set([id,'PANEL']),paths:[],missing:[]};
  if(!it||['rj','riser','panel'].includes(it.k)){supplyCache.set(id,route);return route;}
  const gs=new Set(CAB.filter(c=>c.from===origin||c.to===origin).map(c=>c.g));if(it.g)gs.add(it.g);
  for(const g of gs){
    const edges=CAB.filter(c=>c.g===g),d=new Map([['PANEL',0]]),prev=new Map(),pending=new Set(['PANEL']);
    while(pending.size){
      const a=[...pending].reduce((a,b)=>d.get(a)<=d.get(b)?a:b);pending.delete(a);
      for(const c of edges){const b=c.from===a?c.to:c.to===a?c.from:null;if(!b)continue;
        const nd=d.get(a)+c.len;if(nd<(d.get(b)??Infinity)){d.set(b,nd);prev.set(b,a);pending.add(b);}}
    }
    if(!d.has(origin)){route.missing.push(g);continue;}
    const nodes=[origin],cs=[];let a=origin;
    while(a!=='PANEL'){
      const b=prev.get(a);if(!b)break;
      for(const c of edges.filter(c=>(c.from===a&&c.to===b)||(c.from===b&&c.to===a))){cs.push(c.id);route.cab.add(c.id);}
      nodes.push(b);route.items.add(a);route.items.add(b);a=b;
    }
    route.paths.push({g,nodes,cabs:cs});
  }
  supplyCache.set(id,route);return route;
}
const routeOverlay=new THREE.Group();scene.add(routeOverlay);
const routeMat=new THREE.MeshBasicMaterial({color:0xffb52e,transparent:true,opacity:0.97,depthTest:false,depthWrite:false});
let drawnRoute=null,drawnSpacing=null;
function syncRouteOverlay(){
  const R=state.interior?state.route:null;
  if(R===drawnRoute&&state.spacing===drawnSpacing)return;
  for(const o of [...routeOverlay.children]){o.geometry.dispose();routeOverlay.remove(o);}
  drawnRoute=R;drawnSpacing=state.spacing;
  if(R)for(const id of R.cab){const c=CBY.get(id),m=new THREE.Mesh(cableGeo(c,state.spacing,0.014),routeMat);m.renderOrder=900;routeOverlay.add(m);}
}
function routeCard(){
  const el=document.getElementById('route-info');el.hidden=!state.interior;if(!state.interior)return;
  const R=state.route;
  if(!R){el.innerHTML='<h3>Путь до щита</h3><p>Наведите на розетку, прибор, светильник или выключатель. Жёлтая линия покажет всю цепочку через коробки до ЩР-1, в том числе между этажами.</p><p>Клик или касание закрепляет путь. Скрытую за мебелью розетку можно выбрать в «Найти точку».</p><p>Мебель схематична, по плану расстановки. Высота глаз 1,65 м; стены и крупная мебель ограничивают движение.</p>';return;}
  const it=IT.get(R.id),cs=[...R.cab].map(id=>CBY.get(id));
  el.innerHTML=`<h3>${esc(it.lbl)}</h3><p>${esc(it.room||'')} · ${it.floor||1} этаж${state.routePinned?' · закреплено':''}</p>`+
    (R.paths.length?`<p>До ЩР-1 · ${cs.length} каб. · суммарная трасса ${fmt1(cs.reduce((s,c)=>s+c.len,0)/1000)} м</p>`:it.k==='panel'?'<p>ЩР-1 — начало всех показанных цепей питания.</p>':'<p>Кабельный путь для этой точки ещё не спроектирован.</p>')+
    (R.secondary?`<p><b>24 В SELV.</b> Показан путь 230 В от драйвера до щита. Участок от ленты до драйвера ещё не трассирован.</p>`:'')+
    R.paths.map(p=>`<div class="route-group">${esc(p.g)} · ${esc(GROUPS[p.g].n)}</div><ol>${p.nodes.map(n=>`<li>${esc(labelOf(n))}</li>`).join('')}</ol>`).join('')+
    (R.missing.length?`<p>Нет пути до щита: ${R.missing.map(esc).join(', ')}.</p>`:'')+
    (R.cab.size?'<p>Путь виден сквозь стены и перекрытия. Другие ответвления скрыты.</p>':'')+
    `<button type="button" id="route-clear">Снять выделение</button>${R.cab.size?'<button type="button" id="route-all">Показать путь целиком</button>':''}`;
  document.getElementById('route-clear').onclick=()=>setRoute(null);
  const all=document.getElementById('route-all');if(all)all.onclick=()=>{
    const f={cab:new Set(R.cab),items:new Set(R.items)};leaveInterior();state.layers.floor1=true;state.layers.floor2=true;
    state.focus=f;state.sel=null;document.getElementById('sel').hidden=true;
    for(const id of f.cab)state.hidden.delete(CBY.get(id).g);state.layers.power=true;state.layers.light=true;
    layersUI();applyState();setView('sw');renderGroups();renderJournal();renderIssues();
  };
}
function setRoute(id,pinned=false){
  const R=id?supplyRoute(id):null;
  if(state.route===R&&state.routePinned===pinned)return;
  state.route=R;state.routePinned=pinned;routeCard();applyState();
  const select=document.getElementById('inside-target');select.value=pinned&&id?id:'';
}
function clearRoutePreview(){if(state.interior&&!state.routePinned)setRoute(null);}
let interiorSaved=null;
function interiorStyle(){
  const on=state.interior;
  M.wallF.opacity=on?1:0.2;M.wallF.depthWrite=on;M.gklF.opacity=on?1:0.12;M.gklF.depthWrite=on;M.beamF.opacity=on?1:0.62;
  M.floorF.opacity=on?1:0.45;M.floorF.depthWrite=on;
  M.wallL.opacity=on?0.18:0.75;M.gklL.opacity=on?0.18:0.5;
  if(on){M.wallF.color.setHex(0xd9dfd5);M.gklF.color.setHex(0xe2e3d9);M.floorF.color.setHex(0xc7bda9);}
  interior.visible=on;
  for(const o of interior.children)o.visible=on&&o.userData.floor===state.insideFloor;
  document.body.classList.toggle('interior-mode',on);
  document.getElementById('interior-bar').hidden=!on;document.getElementById('walk-pad').hidden=!on;
}
function interiorSelectors(){
  const floor=state.insideFloor;
  document.getElementById('inside-floor').value=String(floor);
  document.getElementById('inside-room').innerHTML=WALK_ROOMS.map((r,i)=>r.floor===floor?`<option value="${i}">${esc(r.n)}</option>`:'').join('');
  document.getElementById('inside-room').value=String(state.insideRoom);
  const ts=ITEMS.filter(i=>(i.floor||1)===floor&&!['box','panel','riser'].includes(i.k));
  document.getElementById('inside-target').innerHTML='<option value="">Выберите прибор или точку</option>'+ts.map(i=>`<option value="${i.id}">${esc((i.room||'')+' · '+i.lbl+' · '+(i.g||'RJ45'))}</option>`).join('');
}
function enterInterior(){
  if(state.interior)return;
  setExtMode(null);stopNavigation();
  interiorSaved={layers:{...state.layers},hidden:new Set(state.hidden),focus:state.focus,sel:state.sel,view:state.view,
    mode:state.navMode,persp:state.persp,speed:nav.speed,depth:nav.depth,fov:camP.fov,selHidden:document.getElementById('sel').hidden,
    p:cam.position.clone(),q:cam.quaternion.clone(),zoom:camO.zoom};
  setNavMode('fly');state.interior=true;state.focus=null;state.sel=null;state.hover=null;
  state.hidden.clear();Object.assign(state.layers,{floor1:true,floor2:false,walls:true,furn:true,points:true,power:true,light:true,ceil:false,under:false,labels:false});
  camP.fov=68;camP.updateProjectionMatrix();nav.speed=1.6;
  setWalkRoom(0);updateNavUI();routeCard();
}
function leaveInterior(){
  if(!state.interior)return;
  stopNavigation();state.interior=false;state.route=null;state.routePinned=false;
  const s=interiorSaved;Object.assign(state.layers,s.layers);state.hidden=new Set(s.hidden);state.focus=s.focus;state.sel=s.sel;state.view=s.view;
  camP.fov=s.fov;camP.updateProjectionMatrix();nav.speed=s.speed;
  state.navMode=s.mode;setPersp(s.persp);nav.depth=s.depth;cam.position.copy(s.p);cam.quaternion.copy(s.q);camO.zoom=s.zoom;camO.updateProjectionMatrix();
  document.getElementById('sel').hidden=s.selHidden;
  retheme();layersUI();routeCard();updateNavUI();applyState();renderGroups();renderJournal();
}
function setWalkRoom(index){
  const r=WALK_ROOMS[index];if(!r)return;
  stopNavigation();state.insideFloor=r.floor;state.insideRoom=index;
  state.layers.floor1=r.floor===1;state.layers.floor2=r.floor===2;
  state.route=null;state.routePinned=false;
  const base=r.floor===2?F2:0;camP.position.copy(V([...r.p,base+1650]));camP.up.set(0,1,0);camP.lookAt(V([r.at[0],r.at[1],base+r.at[2]]));
  interiorSelectors();routeCard();applyState();canvas.focus({preventScroll:true});
}
// Простая ходьба по выбранному этажу с запасом 160 мм до стен и крупных предметов.
// Малые подшаги не дают пройти сквозь стену при ускорении или низком FPS.
function walkAllowed(x,y){
  const floor=state.insideFloor,base=floor===2?F2:0,r=160;
  if(x<r||x>7835-r||y<r||y>9100-r||(floor===1&&x>3755-r&&y>7826-r))return false;
  if(floor===2&&x>5430-r&&y>2955-r&&y<4900+r)return false; // открытая лестничная клетка
  for(const [,a,b,A,B,z,Z] of floor===2?U_WALLS:WALLS){
    if(z>base+1700||Z<base+200)continue;
    if(x>a-r&&x<A+r&&y>b-r&&y<B+r)return false;
  }
  return !interiorBlocks.some(b=>b.floor===floor&&b.z<1700&&b.Z>200&&x>b.x-r&&x<b.X+r&&y>b.y-r&&y<b.Y+r);
}
function walkMove(dx,dy){
  const n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/0.06));
  for(let i=0;i<n;i++){
    let x=cam.position.x+dx/n,y=cam.position.z;
    if(walkAllowed(x/S,y/S))cam.position.x=x;
    x=cam.position.x;y+=dy/n;if(walkAllowed(x/S,y/S))cam.position.z=y;
  }
  cam.position.y=(state.insideFloor===2?F2*S:0)+1.65;
}

// размер, камера
function resize(){
  const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;
  renderer.setSize(w,h,false);const a=w/h,half=6.4;
  camO.left=-half*a;camO.right=half*a;camO.top=half;camO.bottom=-half;camO.updateProjectionMatrix();
  camP.aspect=a;camP.updateProjectionMatrix();render();
}
function setView(v){
  if(state.interior)leaveInterior();
  state.view=v;const dirs={sw:[-1,0.92,1.08],ne:[1.05,0.95,-1],top:[0,1,0.0008]};const d=new THREE.Vector3(...dirs[v]).normalize();
  stopNavigation();
  if(v==='top')setNavMode('orbit');
  resize();
  // Весь дом в кадре при любом соотношении сторон, включая узкий экран телефона.
  fitBounds(visibleBounds(),d);
  ['sw','ne','top'].forEach(k=>document.getElementById('v-'+k).setAttribute('aria-pressed',String(k===v)));
  render();
}
// Кадр по габаритам bounds; d — направление от цели к камере, по умолчанию текущее направление взгляда.
function fitBounds(bounds,d){
  d=(d||fwd().negate()).clone().normalize();
  const target=bounds.getCenter(new THREE.Vector3());
  for(const c of [camO,camP]){c.position.copy(target).addScaledVector(d,40);c.up.set(0,1,0);c.lookAt(target);}
  const right=new THREE.Vector3(1,0,0).applyQuaternion(camP.quaternion),up=new THREE.Vector3(0,1,0).applyQuaternion(camP.quaternion);
  const tan=Math.tan(THREE.MathUtils.degToRad(camP.fov/2));let hw=0,hh=0,depth=1;
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
    const p=new THREE.Vector3(x,y,z).sub(target),w=Math.abs(p.dot(right)),h=Math.abs(p.dot(up));
    hw=Math.max(hw,w);hh=Math.max(hh,h);depth=Math.max(depth,p.dot(d)+w/(tan*camP.aspect),p.dot(d)+h/tan);
  }
  camO.zoom=clamp(Math.min((camO.right-camO.left)/(2*hw),(camO.top-camO.bottom)/(2*hh))/1.12,ZMIN,ZMAX);camO.updateProjectionMatrix();
  camP.position.copy(target).addScaledVector(d,depth*1.12);nav.depth=depth*1.12;
  render();
}
// переключение проекции сохраняет ракурс и масштаб в точке по центру экрана
function setPersp(on){
  if(state.interior&&!on)leaveInterior();
  // Свободный полёт всегда в перспективе; прямой вызов setPersp(false) переводит в обзор (в том числе инструмент снимков).
  if(!on&&state.navMode==='fly'){stopNavigation();state.navMode='orbit';}
  if(on===state.persp){updateNavUI();return;}stopNavigation();
  const F=pointAtNdc(0,0),f=fwd(),tan=Math.tan(THREE.MathUtils.degToRad(camP.fov/2));
  if(on){const H=(camO.top-camO.bottom)/camO.zoom;camP.quaternion.copy(camO.quaternion);camP.position.copy(F).addScaledVector(f,-H/(2*tan));}
  else{const d=Math.max(0.3,F.clone().sub(camP.position).dot(f));camO.zoom=clamp((camO.top-camO.bottom)/(2*d*tan),ZMIN,ZMAX);camO.updateProjectionMatrix();
    camO.quaternion.copy(camP.quaternion);camO.position.copy(F).addScaledVector(f,-40);}
  state.persp=on;cam=on?camP:camO;
  document.getElementById('v-persp').setAttribute('aria-pressed',String(on));updateNavUI();render();
}
function setNavMode(mode){
  if(mode!=='fly'&&mode!=='orbit')return;
  if(state.interior)leaveInterior();
  stopNavigation();state.navMode=mode;setPersp(mode==='fly');updateNavUI();render();
}
function updateNavUI(){
  const free=state.navMode==='fly',get=id=>document.getElementById(id);
  get('nav-inside').setAttribute('aria-pressed',String(state.interior));
  get('nav-inside').textContent=state.interior?'К трассам':'Внутри дома';
  get('nav-fly').setAttribute('aria-pressed',String(free&&!state.interior));get('nav-orbit').setAttribute('aria-pressed',String(!free));
  get('projection-control').hidden=free;get('flight-speed').hidden=!free;
  get('fly-speed').textContent=nav.speed.toLocaleString('ru-RU',{maximumFractionDigits:1})+' м/с';
  get('nav-drag-help').textContent=free?'осмотреться на месте':'вращать вокруг точки под курсором';
  get('nav-pan-keys').innerHTML=free?'<kbd>ПКМ</kbd> · <kbd>СКМ</kbd>':'<kbd>ПКМ</kbd> · <kbd>Shift</kbd>+<kbd>ЛКМ</kbd>';
  get('nav-wheel-help').textContent=free?'вверх — быстрее, вниз — медленнее':'приблизить к курсору';
  get('nav-key-help').textContent=state.persp?'лететь по направлению взгляда, вниз и вверх':'W/S — масштаб, A/D и Q/E — сдвиг';
  get('nav-arrow-help').textContent=free?'повернуть взгляд':'повернуть вокруг точки в центре экрана';
  get('nav-touch-help').textContent=free?'осмотреться · сдвиг и приближение':'вращать · сдвиг и масштаб';
  get('nav-mode-help').textContent=free?'Для управления клавишами щёлкните по модели. «Общий вид» вернёт весь дом в кадр. «План» включает вид сверху.':'Вращение — вокруг точки под курсором. В перспективе Alt + ЛКМ позволяет осмотреться на месте. «Общий вид» вернёт весь дом в кадр.';
  if(state.interior){get('nav-key-help').textContent='WASD — идти по этажу на высоте глаз 1,65 м';get('nav-mode-help').textContent='Комната и этаж выбираются в панели. Наведение показывает путь, клик закрепляет. Esc снимает выделение.';}
  canvas.setAttribute('aria-label',state.interior?'Внутри дома. Мышь осматривает, WASD двигают по этажу, наведение показывает путь до щита':free?'Свободная камера. Перетаскивание поворачивает взгляд, WASD двигают камеру, Q и E меняют высоту, колесо меняет скорость':'Обзор модели. Перетаскивание вращает вокруг точки, колесо приближает к курсору');
}

// подписи
const labelsEl=document.getElementById('labels');const LBL=[];
function addLabel(text,p,cls,floor=1){const s=document.createElement('span');s.textContent=text;if(cls)s.className=cls;labelsEl.appendChild(s);LBL.push({s,v:V(p),floor});}
ROOMS.forEach(([n,x,y])=>addLabel(n,[x,y,20]));
U_ROOMS.forEach(([n,x,y])=>addLabel(n,[x,y,F2+20],'',2));
addLabel('ЩР',[6240,5520,2100],'k');addLabel('K1 · гильзы',[3600,6420,2580],'k');addLabel('балка ж/б, низ +2875',[3605,1300,2700],'k');addLabel('стояк · сухой гардероб',[7800,7400,F2+250],'k',2);
const tmpV=new THREE.Vector3();
function updateLabels(){
  if(!state.layers.labels)return;const w=view.clientWidth,h=view.clientHeight;
  for(const L of LBL){tmpV.copy(L.v).project(cam);const ok=shownFloor(L.floor)&&tmpV.z<1&&tmpV.z>-1;L.s.style.display=ok?'':'none';if(ok){L.s.style.left=((tmpV.x+1)/2*w)+'px';L.s.style.top=((1-tmpV.y)/2*h)+'px';}}
}
let rq=false;
const renderHooks=[];
function render(){if(rq)return;rq=true;requestAnimationFrame(()=>{rq=false;syncCam();sizePivot();renderer.render(scene,cam);updateLabels();for(const f of renderHooks)f();});}
new ResizeObserver(resize).observe(view);

// Два режима: свободный полёт (взгляд на месте, колесо — скорость) и обзор (вращение вокруг точки, колесо — масштаб).
const ZMIN=0.3,ZMAX=60;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const nav={depth:15,speed:2.4,drag:null,ptrs:new Map(),multi:false,travel:0,fly:0,keys:new Set(),keyRaf:0,keyT:0,keyPivot:null};
let downAt=null;
const fwd=()=>new THREE.Vector3(0,0,-1).applyQuaternion(cam.quaternion);
const rgt=()=>new THREE.Vector3(1,0,0).applyQuaternion(cam.quaternion);
const cup=()=>new THREE.Vector3(0,1,0).applyQuaternion(cam.quaternion);
function syncCam(){
  // ортокамеру держим в 40 м перед домом: картинка от этого не меняется, а лучи выбора всегда начинаются снаружи
  // Не накапливаем шум арифметики при повторной отрисовке неподвижной камеры.
  if(cam===camO){const f=fwd(),d=center.clone().sub(camO.position).dot(f);if(Math.abs(d-40)>1e-12)camO.position.addScaledVector(f,d-40);}
  cam.updateMatrixWorld();
}
const pivotMark=new THREE.Mesh(new THREE.SphereGeometry(1,16,12),new THREE.MeshBasicMaterial({depthTest:false,depthWrite:false,transparent:true,opacity:0.85}));
pivotMark.renderOrder=1000;pivotMark.visible=false;scene.add(pivotMark);
themed.push(()=>{pivotMark.material.color=col('--accent');});
function viewH(p){return cam===camP?2*Math.max(0.05,p.clone().sub(cam.position).dot(fwd()))*Math.tan(THREE.MathUtils.degToRad(camP.fov/2)):(camO.top-camO.bottom)/camO.zoom;}
function sizePivot(){if(pivotMark.visible)pivotMark.scale.setScalar(viewH(pivotMark.position)*0.007);}
const navRay=new THREE.Raycaster(),ndc=new THREE.Vector2();
function navTargets(){
  const a=[],b=[],F=state.focus;
  for(const c of CAB) if(c.mesh&&c.mesh.visible&&(!F||F.cab.has(c.id))) a.push(c.mesh);
  groups.items.children.forEach(g=>{if(g.visible)g.traverse(o=>{if(o.isMesh)a.push(o);});});
  if(groups.marks.visible) a.push(...passMeshes);
  for(const k of ['walls','furn','under']) if(groups[k].visible) groups[k].traverseVisible(o=>{if(o.isMesh)b.push(o);});
  if(state.interior)interior.traverseVisible(o=>{if(o.isMesh)b.push(o);});
  return [a,b];
}
// точка сцены под курсором: сначала кабели и точки, потом стены и пол, иначе плоскость пола
function pointAtNdc(nx,ny){
  syncCam();navRay.setFromCamera(ndc.set(nx,ny),cam);
  const [a,b]=navTargets(),R=navRay.ray,f=fwd();
  const h=navRay.intersectObjects(a,false).find(h=>pointShown(h.point))||navRay.intersectObjects(b,false).find(h=>pointShown(h.point));
  if(h){if(cam===camP)nav.depth=Math.max(0.3,h.point.clone().sub(cam.position).dot(f));return h.point.clone();}
  if(R.direction.y<-0.02){const t=-R.origin.y/R.direction.y;if(t>0&&t<120)return R.at(t,new THREE.Vector3());}
  const t=cam===camP?nav.depth/Math.max(0.2,R.direction.dot(f)):center.clone().sub(R.origin).dot(R.direction);
  return R.at(t,new THREE.Vector3());
}
function toNdc(cx,cy){const r=canvas.getBoundingClientRect();return [((cx-r.left)/r.width)*2-1,-((cy-r.top)/r.height)*2+1];}
const pointAt=(cx,cy)=>pointAtNdc(...toNdc(cx,cy));
// поворот камеры вокруг точки p: рыскание вокруг вертикали, наклон вокруг правой оси камеры без завала горизонта
function turn(p,yaw,dEl){
  const f=fwd(),e=Math.asin(clamp(-f.y,-1,1)),limit=Math.PI/2-0.02;
  const e2=state.navMode==='fly'?clamp(e+dEl,-limit,limit):clamp(e+dEl,-1.35,Math.PI/2);
  const q=new THREE.Quaternion().setFromAxisAngle(rgt(),e-e2);
  q.premultiply(new THREE.Quaternion().setFromAxisAngle(UP,yaw));
  cam.position.sub(p).applyQuaternion(q).add(p);
  cam.quaternion.premultiply(q).normalize();
}
// сдвиг: схваченная точка остаётся под курсором
function panBy(dx,dy,p){
  if(state.interior){const r=rgt(),f=fwd(),k=0.004;walkMove((-r.x*dx+f.x*dy)*k,(-r.z*dx+f.z*dy)*k);return;}
  const wpp=viewH(p)/(canvas.clientHeight||1);
  cam.position.addScaledVector(rgt(),-dx*wpp).addScaledVector(cup(),dy*wpp);
}
// масштаб к курсору; s<1 — приблизить
function zoomAt(cx,cy,s,p){
  if(state.interior){const f=fwd(),d=2*Math.log(1/s);walkMove(f.x*d,f.z*d);return;}
  if(cam===camO){
    const [nx,ny]=toNdc(cx,cy),z0=camO.zoom,z1=clamp(z0/s,ZMIN,ZMAX),k=1/z0-1/z1;
    camO.position.addScaledVector(rgt(),nx*camO.right*k).addScaledVector(cup(),ny*camO.top*k);
    camO.zoom=z1;camO.updateProjectionMatrix();return;
  }
  p=p||pointAt(cx,cy);const v=cam.position.clone().sub(p),nd=v.length()*s;
  if(s<1&&nd<0.3){ // упёрлись в поверхность: проходим сквозь неё вдоль луча
    syncCam();navRay.setFromCamera(ndc.set(...toNdc(cx,cy)),cam);cam.position.addScaledVector(navRay.ray.direction,0.8*Math.log(1/s));
  } else cam.position.copy(p).addScaledVector(v.normalize(),Math.min(nd,90));
}
function stopFly(){if(nav.fly){cancelAnimationFrame(nav.fly);nav.fly=0;}}
function stopNavigation(){
  stopFly();nav.keys.clear();nav.keyT=0;nav.keyPivot=null;
  if(nav.keyRaf){cancelAnimationFrame(nav.keyRaf);nav.keyRaf=0;}
  for(const id of nav.ptrs.keys()){try{canvas.releasePointerCapture(id);}catch(e){}}
  nav.ptrs.clear();nav.drag=null;downAt=null;pivotMark.visible=false;canvas.style.cursor='';
  document.getElementById('tip').hidden=true;render();
}
function flyTo(p){
  stopFly();syncCam();const c=cam,f=fwd(),from=c.position.clone(),z0=camO.zoom;let to,z1=z0;
  if(c===camP){const d=c.position.distanceTo(p);to=p.clone().addScaledVector(f,-clamp(d*0.45,0.9,4));}
  else{to=p.clone().addScaledVector(f,-40);z1=clamp(z0*2,ZMIN,ZMAX);}
  const T=matchMedia('(prefers-reduced-motion: reduce)').matches?0:420,t0=performance.now();
  const step=t=>{const k=T?clamp((t-t0)/T,0,1):1,e=k<0.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;
    c.position.lerpVectors(from,to,e);if(c===camO){camO.zoom=z0*Math.pow(z1/z0,e);camO.updateProjectionMatrix();}
    render();nav.fly=k<1?requestAnimationFrame(step):0;};
  nav.fly=requestAnimationFrame(step);
}
function beginDrag(ev){
  const P=[...nav.ptrs.values()];
  if(P.length>=2){const [a,b]=P,mx=(a.x+b.x)/2,my=(a.y+b.y)/2;nav.drag={mode:'pinch',x:mx,y:my,d:Math.hypot(a.x-b.x,a.y-b.y)||1,p:pointAt(mx,my)};pivotMark.visible=false;render();return;}
  const q=P[0],btn=ev?ev.button:0,mods=ev&&(ev.ctrlKey||ev.altKey||ev.metaKey);
  const mode=(btn===1||btn===2||(state.navMode==='orbit'&&ev&&ev.shiftKey))?'pan':(state.navMode==='fly'||(mods&&cam===camP))?'look':'orbit';
  nav.drag={mode,x:q.x,y:q.y,p:mode==='look'?null:pointAt(q.x,q.y)};
  pivotMark.visible=mode==='orbit';if(pivotMark.visible)pivotMark.position.copy(nav.drag.p);
  canvas.style.cursor=mode==='pan'?'move':mode==='look'?'crosshair':'';
  render();
}
canvas.addEventListener('pointerdown',ev=>{
  if(ev.pointerType==='mouse'&&ev.button>2)return;
  if(!nav.ptrs.size){nav.multi=false;nav.travel=0;}
  clearRoutePreview();stopFly();try{canvas.setPointerCapture(ev.pointerId);}catch(e){}canvas.focus({preventScroll:true});
  nav.ptrs.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});if(nav.ptrs.size>1)nav.multi=true;
  beginDrag(ev);
});
canvas.addEventListener('pointermove',ev=>{
  const q=nav.ptrs.get(ev.pointerId),D=nav.drag;if(!q||!D)return;q.x=ev.clientX;q.y=ev.clientY;
  const k=3.9/(canvas.clientHeight||1);
  if(D.mode==='pinch'){
    const [a,b]=[...nav.ptrs.values()],mx=(a.x+b.x)/2,my=(a.y+b.y)/2,d=Math.hypot(a.x-b.x,a.y-b.y)||1;
    panBy(mx-D.x,my-D.y,D.p);zoomAt(mx,my,D.d/d,D.p);D.x=mx;D.y=my;D.d=d;
  } else {
    const dx=ev.clientX-D.x,dy=ev.clientY-D.y;nav.travel+=Math.hypot(dx,dy);D.x=ev.clientX;D.y=ev.clientY;
    if(D.mode==='orbit')turn(D.p,-dx*k,dy*k);
    else if(D.mode==='look')turn(cam.position.clone(),-dx*k*0.7,dy*k*0.7);
    else panBy(dx,dy,D.p);
  }
  render();
});
function endPtr(ev){
  if(!nav.ptrs.delete(ev.pointerId))return;
  if(nav.ptrs.size){beginDrag(null);return;}
  nav.drag=null;pivotMark.visible=false;canvas.style.cursor='';render();
}
['pointerup','pointercancel','lostpointercapture'].forEach(t=>canvas.addEventListener(t,endPtr));
canvas.addEventListener('contextmenu',ev=>ev.preventDefault());
canvas.addEventListener('wheel',ev=>{
  ev.preventDefault();stopFly();
  const dy=ev.deltaY*(ev.deltaMode===1?33:ev.deltaMode===2?400:1)*(ev.ctrlKey?3:1);
  if(state.navMode==='fly'){nav.speed=clamp(nav.speed*Math.exp(-clamp(dy,-250,250)*0.0025),0.1,20);updateNavUI();return;}
  zoomAt(ev.clientX,ev.clientY,Math.exp(clamp(dy,-250,250)*0.0012));render();
},{passive:false});
canvas.addEventListener('dblclick',ev=>{ev.preventDefault();if(!state.interior)flyTo(pointAt(ev.clientX,ev.clientY));});
// клавиатура работает, когда фокус на модели (после щелчка по ней); ev.code не зависит от раскладки
const NAVK=['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
canvas.addEventListener('keydown',ev=>{
  if(ev.ctrlKey||ev.metaKey||ev.altKey)return;
  if(ev.code==='ShiftLeft'||ev.code==='ShiftRight'){nav.keys.add(ev.code);return;}
  if(!NAVK.includes(ev.code))return;
  ev.preventDefault();clearRoutePreview();stopFly();nav.keys.add(ev.code);
  if(!nav.keyRaf){nav.keyT=0;nav.keyRaf=requestAnimationFrame(keyLoop);}
});
canvas.addEventListener('keyup',ev=>nav.keys.delete(ev.code));
canvas.addEventListener('blur',stopNavigation);
window.addEventListener('blur',stopNavigation);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopNavigation();});
function keyLoop(t){
  const K=c=>nav.keys.has(c)?1:0;
  if(!NAVK.some(c=>nav.keys.has(c))){nav.keyRaf=0;nav.keyPivot=null;return;}
  const dt=nav.keyT?Math.min(0.05,(t-nav.keyT)/1000):1/60;nav.keyT=t;
  const fast=K('ShiftLeft')||K('ShiftRight')?3:1;
  const fb=K('KeyW')-K('KeyS'),lr=K('KeyD')-K('KeyA'),ud=K('KeyE')-K('KeyQ'),yaw=K('ArrowLeft')-K('ArrowRight'),pit=K('ArrowDown')-K('ArrowUp');
  if(cam===camP){
    const sp=(state.navMode==='fly'?nav.speed:2.4)*fast*dt;
    const move=new THREE.Vector3().addScaledVector(fwd(),fb).addScaledVector(rgt(),lr).addScaledVector(UP,ud);
    if(state.interior){move.y=0;const f=fwd().setY(0).normalize(),r=rgt().setY(0).normalize();move.copy(f).multiplyScalar(fb).addScaledVector(r,lr);if(move.lengthSq()>0){move.normalize();walkMove(move.x*sp,move.z*sp);}}
    else if(move.lengthSq()>0)cam.position.addScaledVector(move.normalize(),sp);
  } else {
    if(fb){camO.zoom=clamp(camO.zoom*Math.exp(fb*1.3*fast*dt),ZMIN,ZMAX);camO.updateProjectionMatrix();}
    const sp=(camO.top-camO.bottom)/camO.zoom*0.5*fast*dt;cam.position.addScaledVector(rgt(),lr*sp).addScaledVector(cup(),ud*sp);
  }
  if(yaw||pit){
    if(state.navMode==='fly')turn(cam.position.clone(),yaw*1.4*dt,pit*dt);
    else{if(!nav.keyPivot)nav.keyPivot=pointAtNdc(0,0);turn(nav.keyPivot,yaw*1.4*dt,pit*dt);}
  }
  render();nav.keyRaf=requestAnimationFrame(keyLoop);
}

// наведение и выбор
const ray=new THREE.Raycaster();const mouse=new THREE.Vector2();const tip=document.getElementById('tip');
function pick(ev){
  syncCam();
  const r=canvas.getBoundingClientRect();mouse.x=((ev.clientX-r.left)/r.width)*2-1;mouse.y=-((ev.clientY-r.top)/r.height)*2+1;
  ray.setFromCamera(mouse,cam);ray.params.Line={threshold:0.01};
  if(state.interior){
    const a=[];groups.items.traverseVisible(o=>{if(o.isMesh)a.push(o);});
    if(groups.walls.visible)groups.walls.traverseVisible(o=>{if(o.isMesh&&!o.userData.glass)a.push(o);});
    interior.traverseVisible(o=>{if(o.isMesh)a.push(o);});
    return ray.intersectObjects(a,false)[0]||null;
  }
  // Прозрачные стены не перехватывают обычный выбор кабелей.
  if(ev.altKey&&!extMode){
    const parts=[];
    for(const group of [groups.walls,groups.ceil,groups.furn])group.traverseVisible(o=>{
      if((o.isMesh||o.isLine)&&(o.userData.ref||o.parent?.userData.ref))parts.push(o);
    });
    const hit=ray.intersectObjects(parts,false)[0];
    if(hit){hit.ref=hit.object.userData.ref||hit.object.parent.userData.ref;return hit;}
  }
  const objs=[...CAB.filter(c=>c.mesh&&c.mesh.visible&&(!state.focus||state.focus.cab.has(c.id))).map(c=>c.mesh),...passMeshes.filter(m=>m.visible&&groups.marks.visible)];
  groups.items.children.forEach(g=>{if(g.visible)g.children.forEach(o=>{if(o.isMesh)objs.push(o);});});
  const hit=ray.intersectObjects(objs,false).find(h=>pointShown(h.point));return hit||null;
}
const esc=s=>String(s).replace(/[&<>]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[ch]));
function bundleAt(c,point){
  let best=null,bd=1e9;const P=[point.x/S,point.z/S,point.y/S];
  for(const q of c.segs){const ab=sub(q.b,q.a),L2=dot(ab,ab);let t=L2?dot(sub(P,q.a),ab)/L2:0;t=Math.max(0,Math.min(1,t));const pr=add(q.a,[ab[0]*t,ab[1]*t,ab[2]*t]);const d=dist(pr,P);if(d<bd){bd=d;best=q;}}
  if(!best)return null;const arr=BUN.get(best.key),R=best.run;
  return R&&R.ax!==2?arr.slice().sort((x,y)=>R.lane.get(x.c.id)-R.lane.get(y.c.id)):arr;
}
function cableHtml(c,b){
  const gr=GROUPS[c.g];let h=`<b>${esc(c.g)} · ${esc(gr.n)}</b><br><span class="m">ВВГнг(А)-LS ${c.type} · ${gr.b}</span><br>${esc(labelOf(c.from))} → ${esc(labelOf(c.to)+(c.o.lbl?' ('+c.o.lbl+')':''))}<br><span class="m">трасса ${fmt1(c.len/1000)} м · к закупке ${fmt1(c.buy)} м</span>`;
  if(c.floorLen>0) h+=`<br>в полу ${fmt1(c.floorLen/1000)} м`;
  if(c.walls.length) h+=`<br>проходы: ${esc(c.walls.join('; '))}`;
  if(c.size&&c.s>c.s0) h+=`<br>сечение увеличено с ${fmtS(c.s0)} мм²: ${esc(c.size.why)}`;
  if(c.o.note) h+=`<br>${esc(c.o.note)}`;
  if(b&&b.length>1) h+=`<br><span class="m">здесь в пучке ${b.length} каб. По порядку укладки, первым — тот, что идёт по этой трассе дальше всех: ${b.slice(0,6).map(x=>x.c.g).join(', ')}${b.length>6?'…':''}</span>`;
  return h+'<br><span class="m">cables:'+esc(c.id)+'</span>';
}
// кабели коробки: откуда приходит питание и куда уходят отводы
function boxCables(id){const cs=CAB.filter(c=>c.from===id||c.to===id);
  return {inn:cs.filter(c=>c.to===id).map(c=>({c,o:c.from})),out:cs.filter(c=>c.from===id).map(c=>({c,o:c.to}))};}
const cabLine=({c,o})=>`<span class="m">${esc(c.g)} ${c.type}</span> ${esc(labelOf(o)+(c.o.lbl&&o===c.to?' ('+c.o.lbl+')':''))}`;
function itemHtml(it){
  const gr=it.g?GROUPS[it.g]:null;const n=CAB.filter(c=>c.from===it.id||c.to===it.id).length;
  let h=`<b>${esc(it.k==='box'?it.lbl:it.lbl)}</b><br>${esc(it.room||'')}${gr?`<br><span class="m">${it.g} · ${esc(gr.n)}</span>`:''}`;
  if(it.k==='box'){h+=`<br><span class="m">КР ${it.f==='D'?'на потолке':'на стене'}, h=${it.p[2]-(it.floor===2?F2:0)} · кабелей: ${n}</span>`;
    const L=boxCables(it.id);if(L.inn.length)h+=`<br>Приходит: ${L.inn.slice(0,4).map(cabLine).join('; ')}`;
    if(L.out.length)h+=`<br>Уходит (${L.out.length}):<br>${L.out.slice(0,9).map(cabLine).join('<br>')}${L.out.length>9?'<br>…':''}`;}
  else if(it.k!=='panel'&&it.k!=='riser') h+=`<br><span class="m">x=${it.p[0]} · y=${it.p[1]} · h=${it.p[2]-(it.floor===2?F2:0)} от пола этажа</span>`;
  if(it.k==='panel') h+=`<br><span class="m">ABB ComfortLine CA36V, навесной · кабелей от щита: ${n}</span>`;
  if(it.k==='rj') h+='<br>слаботочка, кабель в следующем слое';
  if(it.k==='riser')h+=`<br>${riserCables().length} непрерывных кабелей · стыков нет`;
  if(it.note) h+=`<br>${esc(it.note)}`;return h+'<br><span class="m">items:'+esc(it.id)+'</span>';
}
function showTip(html,ev){const r=view.getBoundingClientRect();tip.innerHTML=html;tip.hidden=false;
  let x=ev.clientX-r.left+14,y=ev.clientY-r.top+14;const tw=tip.offsetWidth,th=tip.offsetHeight;
  if(x+tw>r.width-6)x=Math.max(6,ev.clientX-r.left-tw-14);if(y+th>r.height-6)y=Math.max(6,ev.clientY-r.top-th-14);tip.style.left=x+'px';tip.style.top=y+'px';}
let pendingEv=null;
canvas.addEventListener('pointermove',ev=>{if(ev.buttons){tip.hidden=true;return;}if(pendingEv){pendingEv=ev;return;}pendingEv=ev;requestAnimationFrame(()=>{const e=pendingEv;pendingEv=null;if(e)hover(e);});});
canvas.addEventListener('pointerleave',()=>{pendingEv=null;clearRoutePreview();tip.hidden=true;if(state.hover){state.hover=null;applyState();}});
function hover(ev){
  const hit=pick(ev);let hid=null;
  if(state.interior){const id=hit?.object.userData.item;canvas.style.cursor=id?'pointer':'';
    if(!state.routePinned)setRoute(id||null);
    if(id)showTip('<b>'+esc(IT.get(id).lbl)+'</b><br>Клик — закрепить путь до щита',ev);else tip.hidden=true;return;}

  if(hit?.ref)showTip('<span class="m">'+esc(hit.ref)+'</span>',ev);
  else if(hit&&hit.object.userData.cable){const c=CBY.get(hit.object.userData.cable);hid=c.id;showTip(cableHtml(c,bundleAt(c,hit.point))+(extMode&&extMode.tip?extMode.tip(c):''),ev);}
  else if(hit&&hit.object.userData.item){showTip(itemHtml(IT.get(hit.object.userData.item)),ev);}
  else if(hit&&hit.object.userData.pass){const {pass:w,passId,count}=hit.object.userData;showTip(`<b>${esc(w)}</b><br><span class="m">passages:${esc(passId)} · кабелей: ${count}</span>${w.startsWith('Узел K1')?`<br>гильз Ø50: ${k1Sleeves}`:''}`,ev);}
  else tip.hidden=true;
  if(hid!==state.hover){state.hover=hid;applyState();}
}
canvas.addEventListener('pointerdown',ev=>{downAt=[ev.clientX,ev.clientY];});
canvas.addEventListener('pointerup',ev=>{
  const start=downAt;downAt=null;
  if(!start||ev.button!==0||nav.multi||nav.travel>5||Math.hypot(ev.clientX-start[0],ev.clientY-start[1])>5)return;
  const hit=pick(ev);
  if(state.interior){setRoute(hit?.object.userData.item||null,!!hit?.object.userData.item);return;}
  if(hit?.ref)window.HOUSE_INSPECTOR?.go(hit.ref,{frame:false,show:false});
  else if(hit&&hit.object.userData.cable) select({cab:hit.object.userData.cable});
  else if(hit&&hit.object.userData.item) select({item:hit.object.userData.item});
  else if(hit?.object.userData.passId&&!extMode) window.HOUSE_INSPECTOR?.go('passages:'+hit.object.userData.passId,{frame:false});
  else if(state.sel||state.focus){clearFocus();}
});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'){stopNavigation();clearFocus();}});

// панель
const $=id=>document.getElementById(id);
function renderSum(){
  const types=Object.keys(byType).sort((a,b)=>byType[b]-byType[a]);
  $('sum').innerHTML=`<div><span class="l">Кабелей</span><span class="v">${CAB.length}</span></div><div><span class="l">Распаечных коробок</span><span class="v">${boxes.length}</span></div>
  <div><span class="l">Узел K1</span><span class="v">${k1Cabs.length} каб. · ${k1Sleeves} гильзы</span></div><div><span class="l">Постов розеток</span><span class="v">${posts}</span></div>
  <div><span class="l">Стояк 2 этажа</span><span class="v">${riserCabs.length} каб. · ≥${riserSleeves}×Ø50</span></div><div><span class="l">Трассы по осям</span><span class="v">${fmt1(lengthMm/1000)} м</span></div><div class="w lastrow"><span class="l">К закупке по всему дому ${fmt1(buyM)} м (+10 % и запасы на разделку)</span><div class="buy">${types.map(t=>{const s=parseFloat(t.split('×')[1].replace(',','.'));return `<i style="background:var(${secVar(s)})"></i><span>ВВГнг(А)-LS ${t}</span><span>${fmt1(byType[t])} м</span>`;}).join('')}<i style="background:var(--pass)"></i><span>гофра/ПНД в полу</span><span>${fmt1(conduitM)} м</span></div></div>`;
}
function renderGroups(){
  const ids=Object.keys(GROUPS).sort((a,b)=>{const n=x=>x==='M'?999:x.startsWith('QFD')?100+parseInt(x.slice(3)):parseInt(x.slice(2));return n(a)-n(b);});
  const row=g=>{const gr=GROUPS[g],cs=CAB.filter(c=>c.g===g);if(!cs.length)return '';const L=cs.reduce((s,c)=>s+c.buy,0);
    const sw=gr.s>=6?`background:repeating-linear-gradient(90deg,var(--c6) 0 3px,transparent 3px 6px)`:`background:var(${secVar(gr.s)})`;
    return `<div class="grp${state.focus&&state.focus.grp===g?' on':''}" data-g="${g}" tabindex="0" role="button" aria-label="Показать только ${g}"><input type="checkbox" id="gv-${g}" ${state.hidden.has(g)?'':'checked'} aria-label="Видимость ${g}"><span class="sw" style="${sw}"></span><span class="code">${g}</span><span class="nm">${esc(gr.n)}<small>${gr.b} · ${gr.u} · ${gr.ph} · ${cs.length} каб.</small></span><span class="ln">${fmt1(L)} м</span></div>`;};
  const one=ids.filter(g=>!GROUPS[g].up),up=ids.filter(g=>GROUPS[g].up),all=ids.filter(g=>CAB.some(c=>c.g===g));
  $('p-g').innerHTML=`<p class="hint">Этажи переключаются в 3D; ведомость и закупка — по всему дому. Нажмите на группу, чтобы оставить в модели только её. Галочка прячет группу совсем, «Все группы» — все сразу. Наведите на кабель — увидите, откуда он идёт и с чем лежит в пучке.</p><label class="gall" for="gv-all"><input type="checkbox" id="gv-all"><span>Все группы</span><span class="ln" id="gv-n"></span></label><div class="ghead">Общие группы и 1 этаж</div>${one.map(row).join('')}<div class="ghead">Группы 2 этажа</div>${up.map(row).join('')}`;
  const sync=()=>{const n=all.filter(g=>!state.hidden.has(g)).length,a=$('gv-all');a.checked=n===all.length;a.indeterminate=n>0&&n<all.length;$('gv-n').textContent=`${n} из ${all.length}`;};
  $('gv-all').addEventListener('change',ev=>{const on=ev.target.checked;all.forEach(g=>{if(on)state.hidden.delete(g);else state.hidden.add(g);$('gv-'+g).checked=on;});sync();applyState();});
  sync();
  $('p-g').querySelectorAll('.grp').forEach(el=>{
    const g=el.dataset.g;
    el.querySelector('input').addEventListener('click',ev=>{ev.stopPropagation();if(ev.target.checked)state.hidden.delete(g);else state.hidden.add(g);sync();applyState();});
    const act=()=>{if(state.focus&&state.focus.grp===g){clearFocus();return;}const f=focusFor(CAB.filter(c=>c.g===g).map(c=>c.id),ITEMS.filter(i=>i.g===g).map(i=>i.id));f.grp=g;state.focus=f;state.sel=null;$('sel').hidden=true;applyState();renderGroups();};
    el.addEventListener('click',act);el.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();act();}});
  });
}
function renderJournal(){
  const ord=Object.keys(GROUPS);
  const rows=[...CAB].sort((a,b)=>ord.indexOf(a.g)-ord.indexOf(b.g)||a.id.localeCompare(b.id,undefined,{numeric:true}));
  $('p-j').innerHTML=`<table><thead><tr><th>Группа</th><th>Кабель</th><th>Эт.</th><th>Откуда → куда</th><th style="text-align:right">Трасса</th><th style="text-align:right">Купить</th></tr></thead><tbody>${rows.map(c=>`<tr class="row${state.sel===c.id?' on':''}" data-c="${c.id}" tabindex="0"><td class="c">${c.g}</td><td class="c">${c.type}</td><td class="c">${c.floor===2?(c.segs.some(q=>Math.min(q.a[2],q.b[2])<F2)?'1↗2':'2'):'1'}</td><td>${esc(labelOf(c.from))} → ${esc(labelOf(c.to)+(c.o.lbl?' ('+c.o.lbl+')':''))}${c.k1?' <span class="c">· K1</span>':''}${c.floorLen>0?' <span class="c">· пол</span>':''}</td><td class="n">${fmt1(c.len/1000)}</td><td class="n">${fmt1(c.buy)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="6">Трасса — по осям магистралей, без разноса в пучке. «Купить» — плюс 0,6 м на разделку в щите, по 0,25 м на каждый конец в КР и точках и 10 % сверху. Не трассировано: ${esc(NOT_ROUTED)}.</td></tr></tfoot></table>`;
  $('p-j').querySelectorAll('tr.row').forEach(tr=>{const go=()=>select({cab:tr.dataset.c,fromList:true});tr.addEventListener('click',go);tr.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}});});
}
function renderIssues(){
  $('icnt').textContent=ISSUES.filter(i=>i.sev==='crit').length?` ${ISSUES.filter(i=>i.sev!=='info').length}`:'';
  const lab={crit:'Блокер',warn:'Проверить',info:'Заметка'};
  $('p-i').innerHTML=ISSUES.map((x,i)=>`<div class="iss${state.focus&&state.focus.iss===i?' on':''}" data-i="${i}" tabindex="0" role="button"><h4><span class="sev ${x.sev}">${lab[x.sev]}</span><span>${esc(x.t)}</span></h4><p>${esc(x.p)}</p></div>`).join('');
  $('p-i').querySelectorAll('.iss').forEach(el=>{const i=+el.dataset.i,x=ISSUES[i];const go=()=>{
    if(state.focus&&state.focus.iss===i){clearFocus();return;}
    if(!x.cab&&!x.items&&!x.grp){return;}
    const f=focusFor(x.cab||(x.grp?CAB.filter(c=>c.g===x.grp).map(c=>c.id):[]),x.items||[]);f.iss=i;state.focus=f;state.sel=null;$('sel').hidden=true;applyState();renderIssues();};
    el.addEventListener('click',go);el.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();go();}});});
}
function boxList(id){const L=boxCables(id),row=x=>`<li><button type="button" data-cab="${x.c.id}">${cabLine(x)}</button></li>`;
  return `${L.inn.length?`<p class="cl-h">Приходит</p><ul class="cl">${L.inn.map(row).join('')}</ul>`:''}${L.out.length?`<p class="cl-h">Уходит · ${L.out.length}</p><ul class="cl">${L.out.map(row).join('')}</ul>`:''}`;}
function select({cab,item,fromList}){
  if(extMode&&extMode.select&&extMode.select({cab,item}))return;
  if(state.interior){setRoute(item||(cab&&CBY.get(cab).to)||null,true);return;}
  const box=$('sel');
  if(cab){const c=CBY.get(cab);state.sel=cab;state.focus=focusFor([cab],[]);
    box.innerHTML=`<h3>${esc(c.g)} · ${esc(GROUPS[c.g].n)}</h3><p class="m">ВВГнг(А)-LS ${c.type} · трасса ${fmt1(c.len/1000)} м · купить ${fmt1(c.buy)} м</p><p>${esc(labelOf(c.from))} → ${esc(labelOf(c.to)+(c.o.lbl?' ('+c.o.lbl+')':''))}</p>${c.walls.length?`<p>Проходы: ${esc(c.walls.join('; '))}</p>`:''}${c.floorLen>0?`<p>В полу ${fmt1(c.floorLen/1000)} м — в гофре под утеплителем</p>`:''}${c.size&&c.s>c.s0?`<p>Сечение увеличено с ${fmtS(c.s0)} мм² по нагреву: ${esc(c.size.why)}.</p>`:''}${c.o.note?`<p>${esc(c.o.note)}</p>`:''}<button type="button" id="selx">Показать всё</button>`;}
  else {const it=IT.get(item);state.sel=null;state.focus=focusFor([],[item]);box.innerHTML=`<h3>${esc(it.lbl)}</h3><p>${esc(it.room||'')}</p>${it.g?`<p class="m">${it.g} · ${esc(GROUPS[it.g].n)}</p>`:''}${it.k!=='panel'&&it.k!=='riser'?`<p class="m">x=${it.p[0]} · y=${it.p[1]} · h=${it.p[2]-(it.floor===2?F2:0)} мм от пола этажа</p>`:''}${it.note?`<p>${esc(it.note)}</p>`:''}${it.k==='box'?boxList(it.id):it.k==='riser'?'<p>Непрерывные кабели через перекрытие:</p><ul class="cl">'+riserCables().map(c=>'<li><button type="button" data-cab="'+c.id+'">'+esc(c.g+' · '+labelOf(c.to))+'</button></li>').join('')+'</ul>':''}<button type="button" id="selx">Показать всё</button>`;
    box.querySelectorAll('[data-cab]').forEach(b=>b.addEventListener('click',()=>select({cab:b.dataset.cab})));}
  state.focus.refs=[cab?'cables:'+cab:'items:'+item];
  const code=document.createElement('code');code.textContent=state.focus.refs[0]+' · ';box.querySelector('h3').prepend(code);
  box.hidden=false;$('selx').addEventListener('click',clearFocus);applyState();renderJournal();renderGroups();
  if(!fromList&&cab){const tr=$('p-j').querySelector(`tr[data-c="${cab}"]`);if(tr&&!$('p-j').hidden)tr.scrollIntoView({block:'nearest'});}
}
function clearFocus(){if(extMode)return;if(state.interior){setRoute(null);return;}state.focus=null;state.sel=null;$('sel').hidden=true;applyState();renderGroups();renderJournal();renderIssues();}
function tabs(){const T=[['t-g','p-g'],['t-j','p-j'],['t-i','p-i']];T.forEach(([t,p])=>$(t).addEventListener('click',()=>{T.forEach(([t2,p2])=>{$(t2).setAttribute('aria-selected',String(t2===t));$(p2).hidden=t2!==t;});}));}
function layersUI(){
  $('layers').innerHTML=LAYERS.map(([k,n])=>`<label class="chip" for="ly-${k}"><input type="checkbox" id="ly-${k}" ${state.layers[k]?'checked':''}>${n}</label>`).join('');
  LAYERS.forEach(([k])=>$('ly-'+k).addEventListener('change',ev=>{state.layers[k]=ev.target.checked;applyState();if(k==='floor1'||k==='floor2')setView(state.view);}));
}
let spT=null;
$('sp').addEventListener('input',ev=>{state.spacing=+ev.target.value;$('spo').textContent=state.spacing+' мм';clearTimeout(spT);spT=setTimeout(buildCables,60);});
$('nav-inside').addEventListener('click',()=>state.interior?leaveInterior():enterInterior());
$('inside-floor').addEventListener('change',ev=>setWalkRoom(WALK_ROOMS.findIndex(r=>r.floor===+ev.target.value)));
$('inside-room').addEventListener('change',ev=>setWalkRoom(+ev.target.value));
$('inside-target').addEventListener('change',ev=>setRoute(ev.target.value||null,!!ev.target.value));
for(const button of document.querySelectorAll('[data-walk]')){
  button.addEventListener('pointerdown',ev=>{ev.preventDefault();canvas.focus({preventScroll:true});clearRoutePreview();stopFly();button.setPointerCapture(ev.pointerId);nav.keys.add(button.dataset.walk);if(!nav.keyRaf){nav.keyT=0;nav.keyRaf=requestAnimationFrame(keyLoop);}});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,()=>nav.keys.delete(button.dataset.walk));
}
$('v-sw').addEventListener('click',()=>setView('sw'));$('v-ne').addEventListener('click',()=>setView('ne'));$('v-top').addEventListener('click',()=>setView('top'));
$('v-persp').addEventListener('click',()=>setPersp(!state.persp));
$('nav-fly').addEventListener('click',()=>{setNavMode('fly');canvas.focus({preventScroll:true});});
$('nav-orbit').addEventListener('click',()=>{setNavMode('orbit');canvas.focus({preventScroll:true});});
if(window.matchMedia('(max-width:920px)').matches) $('legend').open=false;
if(window.matchMedia('(max-width:1180px)').matches) $('navhelp').open=false;
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',retheme);
new MutationObserver(retheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

/* =====================================================================
   ВНЕШНИЕ РЕЖИМЫ ВИДА
   ===================================================================== */
// Режим из отдельного файла (src/montage-view.js) работает со сценой через window.HOUSE_VIEW. Пока он включён,
// applyState после своей работы вызывает его apply(), выбор мышью и подсказка над кабелем идут через него,
// снятие выделения его не трогает, а «Внутри дома» сначала его выключает. Данные и расчёт модели режим не меняет.
function setExtMode(m){
  if(extMode===m)return;const old=extMode;extMode=null;stopNavigation();
  if(old&&old.leave)old.leave();
  if(m){if(state.interior)leaveInterior();if(m.enter)m.enter();}
  extMode=m;applyState();
}
window.HOUSE_VIEW={THREE,scene,state,CBY,itemMeshes,labelsEl,V,S,cableGeo,secR,secVar,col,esc,focusFor,
  applyState,render,resize,fitBounds,stopNavigation,layersUI,renderGroups,renderJournal,renderIssues,
  select,clearFocus,setNavMode,setPersp,setView,buildCables,passMeshes,nav,onApply:f=>applyHooks.push(f),
  onRender:f=>renderHooks.push(f),setMode:setExtMode,get mode(){return extMode},get cam(){return cam}};

renderSum();renderGroups();renderJournal();renderIssues();tabs();layersUI();
retheme();buildCables();resize();setNavMode('fly');setView('sw');
})();
