// Режим «Внутри дома»: запускается общим браузерным этапом check-navigation.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function checkInterior(page, root) {
  const snapshot = () => page.evaluate(() => {
    const t=window.__navTest;return {layers:{...t.state.layers},p:t.cam.position.toArray(),q:t.cam.quaternion.toArray()};
  });
  const restore=await snapshot();
  await page.locator('#nav-inside').click();
  await page.waitForFunction(() => window.__navTest.state.interior);
  assert.equal(await page.locator('#nav-inside').getAttribute('aria-pressed'),'true');
  assert.ok(await page.locator('#interior-bar').isVisible());
  assert.ok(await page.locator('#sum').isHidden());
  const graph=await page.evaluate(() => {
    const t=window.__navTest,I=t.interior,errors=[];
    const ids=new Set(t.CAB.flatMap(c=>[c.from,c.to]).filter(id=>id!=='PANEL'));
    for(const id of ids){
      const r=I.supplyRoute(id);
      if(!r.paths.length||r.missing.length)errors.push('Не дошёл до щита: '+id);
      for(const p of r.paths){
        if(p.nodes[0]!==r.origin||p.nodes.at(-1)!=='PANEL')errors.push('Неверные концы '+id);
        if(new Set(p.nodes).size!==p.nodes.length)errors.push('Петля '+id);
        for(const cid of p.cabs){const c=t.CAB.find(c=>c.id===cid);
          if(c.g!==p.g||!p.nodes.some((a,j)=>j&&[a,p.nodes[j-1]].includes(c.from)&&[a,p.nodes[j-1]].includes(c.to)))errors.push('Чужая ветка '+id);}
      }
    }
    const hall=I.supplyRoute('s20_hall');
    if(hall.cab.size!==2||hall.paths[0].nodes.join(',')!=='s20_hall,b20_h,PANEL')errors.push('Лишняя ветка холла');
    if(I.supplyRoute('U_Hs').paths.map(p=>p.g).sort().join(',')!=='QF21,QF23')errors.push('Группы общего проходного');
    if([...I.supplyRoute('U_Bb').cab].filter(id=>t.CAB.find(c=>c.id===id).to==='U_Bb').length!==2)errors.push('Потеря ряда проходного');
    for(const {point,driver} of I.U_DRIVERS){const r=I.supplyRoute(point);
      if(!r.secondary||r.origin!==driver||!r.cab.size||r.missing.length)errors.push('Потеря драйвера '+point);
      if([...r.cab].some(id=>{const c=t.CAB.find(c=>c.id===id);return c.from===point||c.to===point;}))errors.push('230 В в LED '+point);
    }
    if(I.supplyRoute('rj1').cab.size)errors.push('Вымышленная слаботочка');
    for(let i=0;i<I.WALK_ROOMS.length;i++){
      I.setWalkRoom(i);const r=I.WALK_ROOMS[i];
      if(!I.walkAllowed(...r.p))errors.push('Комната начинается внутри препятствия: '+r.n);
      if(Math.abs(t.cam.position.y-(r.floor===2?I.F2/1000:0)-1.65)>1e-8)errors.push('Высота глаз '+r.n);
    }
    I.setWalkRoom(13);
    if(I.walkAllowed(3600,5450))errors.push('Лишний проход из холла в ванную');
    if(I.walkAllowed(1500,6095))errors.push('Можно пройти сквозь стекло ванной');
    if(!I.walkAllowed(3075,6095))errors.push('Закрыт вход в ванную из спальни');
    t.cam.position.set(4.2,I.F2/1000+1.65,5.45);I.walkMove(-1.5,0);
    if(t.cam.position.x<3.915)errors.push('Ходьба сквозь стену холла в ванную');
    t.cam.position.set(3.075,I.F2/1000+1.65,6.5);I.walkMove(0,-1);
    if(t.cam.position.z>6.035)errors.push('Из спальни нельзя войти в ванную');
    const glass=t.groups.walls.children.filter(o=>o.userData.glass);
    if(!glass.length||glass.some(o=>o.children.some(m=>m.isMesh&&(!m.material.transparent||m.material.opacity>=0.5))))errors.push('Стеклянная перегородка не прозрачна в интерьере');
    I.setWalkRoom(2);
    if(I.walkAllowed(5000,2906))errors.push('Можно пройти сквозь стеклянное ограждение лестницы');
    const ray=new THREE.Raycaster(new THREE.Vector3(4.65,1.65,2.5),new THREE.Vector3(0,0,1),0,0.8),walls=[];
    t.groups.walls.traverseVisible(o=>{if(o.isMesh)walls.push(o);});
    if(ray.intersectObjects(walls,false).length)errors.push('Снесённая перегородка закрывает вид на лестницу на уровне глаз');
    return {errors,points:ids.size};
  });
  assert.deepEqual(graph.errors,[]);
  for(const [index,name] of [[0,'living'],[2,'dining'],[7,'child'],[8,'office'],[9,'bedroom']]){
    await page.evaluate(i=>window.__navTest.interior.setWalkRoom(i),index);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.screenshot({path:path.join(root,`snapshots/interior-${name}.png`)});
  }
  async function aim(room,id,appliance=false){
    await page.evaluate(({room,id,appliance})=>{
      const t=window.__navTest,I=t.interior;I.setWalkRoom(room);
      const mesh=appliance?I.interiorPick.find(m=>m.userData.item===id):t.itemMeshes.get(id).children.find(o=>o.isMesh);
      t.cam.lookAt(mesh.position);I.render();
    },{room,id,appliance});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const b=await page.locator('#cv').boundingBox(),p={x:b.x+b.width/2,y:b.y+b.height/2};
    await page.mouse.move(p.x+3,p.y);await page.mouse.move(p.x,p.y);
    await page.waitForFunction(id=>window.__navTest.state.route?.id===id,id);
    return p;
  }
  // Настоящее наведение лучом на розетку, светильник, выключатель и объёмный прибор.
  for(const [room,id,appliance] of [[0,'s20_L1',false],[0,'LS5',false],[2,'SW_D',false],[4,'SW_E1',false],[1,'K_H',true],[8,'U_OL1',false]]){
    await aim(room,id,appliance);
    assert.ok(await page.evaluate(()=>window.__navTest.interior.routeOverlay.children.length>0));
  }
  const p=await aim(1,'K_H',true);await page.mouse.click(p.x,p.y);await page.mouse.move(p.x+160,p.y+130);
  assert.ok(await page.evaluate(()=>window.__navTest.state.routePinned&&window.__navTest.state.route.id==='K_H'));
  await page.screenshot({path:path.join(root,'snapshots/interior-kitchen-route.png')});
  await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(()=>!window.__navTest.state.route&&!window.__navTest.interior.routeOverlay.children.length));
  // Стена закрывает выбор прибора в соседней комнате.
  await page.evaluate(()=>{const t=window.__navTest;t.interior.setWalkRoom(3);
    t.cam.lookAt(t.interior.interiorPick.find(m=>m.userData.item==='WM').position);t.interior.render();});
  await page.mouse.move(p.x+2,p.y);await page.mouse.move(p.x,p.y);await page.waitForTimeout(100);
  assert.ok(await page.evaluate(()=>!window.__navTest.state.route),'Выбор прибора сквозь стену');
  await page.evaluate(()=>window.__navTest.interior.setWalkRoom(0));
  const before=await snapshot();
  await page.keyboard.down('w');await page.waitForTimeout(300);await page.keyboard.up('w');
  const after=await snapshot();assert.ok(Math.abs(after.p[1]-before.p[1])<1e-8);
  assert.ok(Math.hypot(after.p[0]-before.p[0],after.p[2]-before.p[2])>0.1);
  await page.keyboard.down('e');await page.waitForTimeout(120);await page.keyboard.up('e');
  assert.ok(Math.abs((await snapshot()).p[1]-before.p[1])<1e-8);
  assert.ok(await page.evaluate(()=>{const t=window.__navTest,I=t.interior;t.cam.position.set(2,1.65,1);I.walkMove(-5,0);
    return t.cam.position.x>=0.16&&t.cam.position.x<0.23&&t.cam.position.y===1.65;}),'Нельзя пройти сквозь наружную стену');
  await page.locator('#inside-floor').selectOption('2');await page.locator('#inside-target').selectOption('U_Ve1');
  assert.match(await page.locator('#route-info').innerText(),/24 В SELV/);
  assert.match(await page.locator('#route-info').innerText(),/ещё не трассирован/);
  assert.ok(await page.evaluate(()=>{const t=window.__navTest;return t.state.routePinned&&t.interior.routeOverlay.children.every(m=>!m.material.depthTest&&!m.material.clippingPlanes);}),
    'Цепь через скрытый первый этаж должна оставаться видимой');
  await page.locator('#inside-room').selectOption('11');
  await page.screenshot({path:path.join(root,'snapshots/interior-floor2-bath.png')});
  const viewport=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.__navTest.interior.setWalkRoom(7));
  await page.locator('#cv').scrollIntoViewIfNeeded();
  const mobileBefore=await snapshot(),up=page.locator('[data-walk="KeyW"]');
  const rect=await up.boundingBox();await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
  await page.mouse.down();await page.waitForTimeout(250);await page.mouse.up();
  const mobileAfter=await snapshot();
  assert.ok(Math.hypot(mobileAfter.p[0]-mobileBefore.p[0],mobileAfter.p[2]-mobileBefore.p[2])>0.08,'Экранная кнопка должна двигать камеру');
  await page.waitForFunction(()=>!window.__navTest.nav.keyRaf);
  const mobileStop=await snapshot();await page.waitForTimeout(100);assert.deepEqual(await snapshot(),mobileStop);
  await page.locator('#inside-target').selectOption('U_C3');
  assert.ok(await page.evaluate(()=>window.__navTest.state.routePinned&&window.__navTest.state.route.id==='U_C3'));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Интерфейс не должен расширять экран телефона');
  await page.locator('#cv').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(root,'snapshots/interior-mobile.png')});
  await page.setViewportSize(viewport);
  await page.locator('#nav-inside').click();
  assert.deepEqual(await snapshot(),restore,'Выход должен вернуть слои и прежний ракурс');
  await page.locator('#nav-inside').click();await page.locator('#inside-floor').selectOption('2');
  await page.locator('#inside-target').selectOption('U_V1');await page.locator('#route-all').click();
  assert.ok(await page.evaluate(()=>{const t=window.__navTest;return !t.state.interior&&t.state.layers.floor1&&t.state.layers.floor2&&t.state.focus.cab.size===2;}));
  await page.keyboard.press('Escape');
  // Возврат сохраняет план, скрытый этаж/группу и карточку выбранного кабеля.
  await page.locator('#v-top').click();await page.locator('#ly-floor1').uncheck();
  await page.locator('#gv-QF21').uncheck();await page.locator('#t-j').click();
  await page.locator('#p-j tr.row').first().click();
  const selected=await snapshot(),selection=await page.locator('#sel').innerText();
  await page.locator('#nav-inside').click();await page.locator('#inside-target').selectOption('s20_hall');
  await page.locator('#nav-inside').click();assert.deepEqual(await snapshot(),selected);
  assert.equal(await page.locator('#sel').innerText(),selection);assert.ok(await page.locator('#sel').isVisible());
  await page.locator('#nav-inside').click();await page.locator('#inside-target').selectOption('s20_hall');await page.locator('#route-all').click();
  assert.ok(await page.locator('#sel').isHidden());assert.ok(await page.evaluate(()=>window.__navTest.state.sel===null));
  await page.keyboard.press('Escape');await page.locator('#t-g').click();
  await page.locator('#gv-QF21').check();await page.locator('#ly-floor1').check();await page.locator('#nav-fly').click();
  console.log(`Интерьер: ${graph.points} точек до щита, 16 LED-драйверов, оба ряда проходных, наведение, приборы, стены, ходьба, этажи и возврат — OK`);
};
