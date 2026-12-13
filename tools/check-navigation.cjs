// Проверка навигации настоящими событиями мыши/клавиатуры в браузере.
// CHROMIUM_EXECUTABLE_PATH='/path/to/Chrome' node tools/check-navigation.cjs [html | git:<ревизия>]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const { readModel, injectView, ROOT, MODEL } = await import('./model.mjs');
  const html = readModel(process.argv[2]);
  const hook = 'window.__navTest={state,nav,fwd,rgt,groups,visibleBounds:typeof visibleBounds==="function"?visibleBounds:()=>new THREE.Box3().setFromObject(groups.walls).expandByObject(groups.cables).expandByObject(groups.items),CAB,ITEMS,itemMeshes,LBL,interior:typeof interior==="undefined"?null:{supplyRoute,routeOverlay,interiorPick,WALK_ROOMS,setWalkRoom,walkAllowed,walkMove,render,F2,U_DRIVERS},get cam(){return cam}};\n';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'navigation-'));
  const file = path.join(tmp, 'page.html');
  const instrumented=injectView(html,hook);
  fs.writeFileSync(file, /^<!doctype html>/i.test(html)?instrumented:'<!doctype html><html lang="ru"><head><meta charset="utf-8"></head><body>'+instrumented+'</body></html>');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const offline = async p => {
      await p.route('**/three.min.js', r => r.fulfill({ path: path.join(ROOT, 'node_modules/three/build/three.min.js'), contentType: 'application/javascript' }));
      await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    };
    // Рабочая страница открывается с диска как есть: части модели из src/ подключаются относительными путями.
    const source = process.argv[2] || MODEL;
    if (!source.startsWith('git:')) {
      const real = await browser.newPage(), realErrors = [];
      real.on('pageerror', e => realErrors.push(e.message));
      await offline(real);
      await real.goto(pathToFileURL(path.resolve(source)).href);
      const built = await real.evaluate(() => ({ error: document.getElementById('err').hidden ? '' : document.getElementById('err').textContent,
        cables: window.HOUSE_MODEL?.CAB.length ?? (typeof CAB === 'undefined' ? 0 : CAB.length) }));
      assert.deepEqual({ ...built, errors: realErrors }, { error: '', cables: built.cables, errors: [] }, 'Страница с диска должна строиться без ошибок');
      assert.ok(built.cables > 0, 'Страница с диска не построила кабели: части модели из src/ не подключились');
      if (path.resolve(source) === MODEL) await require('./check-inspector.cjs')(real);
      await real.close();
    }
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await offline(page);
    await page.goto(pathToFileURL(file).href);
    await page.waitForFunction(() => window.__navTest);
    const snap = () => page.evaluate(() => {
      const t = window.__navTest;
      return { p: t.cam.position.toArray(), q: t.cam.quaternion.toArray(), f: t.fwd().toArray(), r: t.rgt().toArray(),
        mode: t.state.navMode, persp: t.state.persp, speed: t.nav.speed, zoom: t.cam.zoom,
        keyRaf: t.nav.keyRaf, time: t.nav.keyT, focus: t.state.focus?.grp };
    });
    const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
    const delta = (a, b) => a.map((v, i) => v - b[i]);
    const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
    const closeHelp = () => page.evaluate(() => {
      document.getElementById('navhelp').open = false; document.getElementById('legend').open = false;
    });
    const center = async () => {
      const b = await page.locator('#cv').boundingBox();
      return { x: b.x + b.width * 0.45, y: b.y + b.height * 0.55 };
    };
    const drag = async (dx, dy, button = 'left') => {
      const p = await center(); await page.mouse.move(p.x, p.y); await page.mouse.down({ button });
      await page.mouse.move(p.x + dx, p.y + dy, { steps: 8 }); await page.mouse.up({ button });
    };
    const stable = async () => {
      const before = await snap(); await page.waitForTimeout(160);
      assert.ok(distance(before.p, (await snap()).p) < 1e-7, 'Камера продолжает двигаться после остановки');
    };
    const fits = async () => {
      assert.ok(await page.evaluate(() => {
        const t = window.__navTest;
        t.cam.updateMatrixWorld();
        const b = t.visibleBounds();
        for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(t.cam);
          if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z < -1 || p.z > 1) return false;
        }
        return true;
      }), 'Общий вид и план должны вмещать весь дом');
    };
    async function move(keys, length = 0.25) {
      await page.locator('#cv').focus();
      const before = await snap();
      try {
        for (const key of keys) await page.keyboard.down(key);
        await page.waitForFunction(({ p, length }) => {
          const v = window.__navTest.cam.position;
          return Math.hypot(v.x - p[0], v.y - p[1], v.z - p[2]) >= length;
        }, { p: before.p, length });
      } finally {
        for (const key of keys.slice().reverse()) await page.keyboard.up(key);
      }
      await page.waitForFunction(() => !window.__navTest.nav.keyRaf);
      const after = await snap(); return { before, after, d: delta(after.p, before.p) };
    }

    let before = await snap();
    assert.equal(before.mode, 'fly'); assert.equal(before.persp, true);
    assert.equal(await page.locator('#nav-fly').getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('#projection-control').isHidden());
    await fits();
    // Независимое скрытие этажей, включая геометрию длинных вводов и подписи.
    if(await page.locator('#ly-floor1').count()){
      await page.locator('#ly-floor1').uncheck();
      assert.ok(await page.evaluate(()=>{
        const t=window.__navTest;
        return t.visibleBounds().min.y>=3.64 && t.groups.walls.children.filter(o=>o.userData.floor===1).every(o=>!o.visible)
          && t.CAB.every(c=>!c.mesh.visible||c.mesh.material.clippingPlanes.length===1)
          && t.ITEMS.filter(i=>i.floor!==2).every(i=>!t.itemMeshes.get(i.id).visible)
          && t.groups.items.children.filter(o=>o.userData.floor!==2).every(o=>!o.visible);
      }), 'При скрытии 1 этажа остаётся только второй');
      await fits();
      await page.locator('#ly-floor2').uncheck();
      assert.ok(await page.evaluate(()=>window.__navTest.CAB.every(c=>!c.mesh.visible)), 'Можно скрыть оба этажа');
      await page.locator('#ly-floor1').check();await fits();
      assert.ok(await page.evaluate(()=>window.__navTest.groups.walls.children.filter(o=>o.userData.floor===2).every(o=>!o.visible)), 'Второй этаж скрыт');
      await page.locator('#ly-floor2').check();await fits();
      await page.locator('#gv-QF21').uncheck();
      assert.ok(await page.evaluate(()=>window.__navTest.itemMeshes.get('U_Hs').visible),'Общий проходной остаётся видимым для QF23');
      await page.locator('#gv-QF21').check();
    }
    await closeHelp();
    await drag(100, 35);
    let after = await snap();
    assert.ok(distance(before.p, after.p) < 1e-7, 'Свободный осмотр должен сохранять положение камеры');
    assert.ok(distance(before.q, after.q) > 0.01, 'Мышь должна поворачивать взгляд');
    before = await snap(); await page.keyboard.down('Shift'); await drag(40, 10); await page.keyboard.up('Shift');
    after = await snap();
    assert.ok(distance(before.p, after.p) < 1e-7 && distance(before.q, after.q) > 0.01,
      'Shift не должен мешать осматриваться во время ускоренного полёта');
    async function arrow() {
      const a = await snap(); await page.locator('#cv').focus(); await page.keyboard.down('ArrowLeft');
      await page.waitForFunction(q => window.__navTest.cam.quaternion.toArray().some((v, i) => Math.abs(v - q[i]) > 0.02), a.q);
      await page.keyboard.up('ArrowLeft'); await page.waitForFunction(() => !window.__navTest.nav.keyRaf);
      return { before: a, after: await snap() };
    }
    const freeArrow = await arrow();
    assert.ok(distance(freeArrow.before.p, freeArrow.after.p) < 1e-7, 'В свободном режиме стрелки поворачивают взгляд на месте');

    const p = await center(); await page.mouse.move(p.x, p.y);
    before = await snap(); await page.mouse.wheel(0, -120);
    await page.waitForFunction(speed => window.__navTest.nav.speed > speed, before.speed);
    after = await snap(); assert.ok(distance(before.p, after.p) < 1e-7, 'Колесо в полёте меняет скорость, а не положение');
    assert.ok((await page.locator('#fly-speed').textContent()).includes('м/с'));
    for (const [key, direction, sign] of [['w', 'f', 1], ['s', 'f', -1], ['a', 'r', -1], ['d', 'r', 1]]) {
      const m = await move([key]); assert.ok(dot(m.d, m.before[direction]) * sign > 0.2, `Неверное направление ${key}`);
    }
    for (const [key, sign] of [['q', -1], ['e', 1]]) {
      const m = await move([key]); assert.ok(m.d[1] * sign > 0.2, `Неверная высота ${key}`);
      assert.ok(Math.hypot(m.d[0], m.d[2]) < 1e-7, 'Q/E должны двигать по вертикали дома');
    }
    // Скорость измеряется по времени кадров: тест не зависит от задержки доставки событий Playwright.
    async function rate(shift) {
      if (shift) await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.__navTest.nav.keyT > 0);
      const a = await snap();
      await page.waitForFunction(p => {
        const v = window.__navTest.cam.position; return Math.hypot(v.x - p[0], v.y - p[1], v.z - p[2]) > 0.8;
      }, a.p);
      const b = await snap(); await page.keyboard.up('w'); if (shift) await page.keyboard.up('Shift');
      await page.waitForFunction(() => !window.__navTest.nav.keyRaf);
      return distance(a.p, b.p) / (b.time - a.time) * 1000;
    }
    const normal = await rate(false), fast = await rate(true);
    assert.ok(fast > normal * 1.8 && fast < normal * 4.2, 'Shift должен ускорять полёт');
    await stable();

    await page.keyboard.down('w'); await page.waitForFunction(() => window.__navTest.nav.keyT > 0);
    await page.locator('#v-sw').focus();
    await page.keyboard.up('w');
    assert.equal((await snap()).keyRaf, 0); await stable();
    await page.locator('#nav-orbit').click(); await closeHelp();
    before = await snap(); assert.equal(before.mode, 'orbit'); assert.equal(before.persp, false);
    assert.ok(await page.locator('#flight-speed').isHidden());
    await drag(90, 30); after = await snap();
    assert.ok(distance(before.p, after.p) > 0.1, 'В обзоре камера должна вращаться вокруг точки');
    const c = await center(); await page.mouse.move(c.x, c.y); before = await snap(); await page.mouse.wheel(0, -120);
    await page.waitForFunction(z => window.__navTest.cam.zoom > z, before.zoom);
    await page.locator('#v-persp').click(); assert.equal((await snap()).persp, true);
    assert.equal((await snap()).mode, 'orbit', 'Перспектива сама по себе не включает свободный полёт');
    const orbitArrow = await arrow();
    assert.ok(distance(orbitArrow.before.p, orbitArrow.after.p) > 0.1, 'В обзоре стрелки должны вращать вокруг точки и в перспективе');
    await page.locator('#nav-fly').click();
    assert.equal((await snap()).mode, 'fly'); assert.equal((await snap()).persp, true);
    await page.locator('#v-top').click();
    before = await snap(); assert.equal(before.mode, 'orbit'); assert.equal(before.persp, false);
    assert.ok(before.f[1] < -0.999, 'План должен смотреть вертикально вниз');
    await fits();
    await page.locator('#nav-fly').click(); await page.locator('#v-sw').click();
    const home = await snap(); await move(['w']); await drag(50, 0); await page.locator('#v-sw').click();
    after = await snap(); assert.ok(distance(home.p, after.p) < 1e-7 && distance(home.q, after.q) < 1e-7, 'Общий вид должен возвращать исходный ракурс');
    await fits();
    assert.equal(after.mode, 'fly');

    await page.locator('.grp[data-g="QF35"] .nm').click();
    assert.equal((await snap()).focus, 'QF35');
    const d = await center(); await page.mouse.move(d.x, d.y); await page.mouse.down();
    await page.mouse.move(d.x + 60, d.y, { steps: 5 }); await page.mouse.move(d.x, d.y, { steps: 5 }); await page.mouse.up();
    assert.equal((await snap()).focus, 'QF35', 'Возврат мыши к началу после осмотра не должен считаться щелчком');
    await page.keyboard.down('w'); await page.waitForFunction(() => window.__navTest.nav.keyT > 0);
    await page.keyboard.press('Escape'); await page.keyboard.up('w');
    assert.equal((await snap()).focus, undefined); await stable();
    await page.locator('#cv').focus(); await page.keyboard.down('w');
    await page.waitForFunction(() => window.__navTest.nav.keyT > 0);
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.keyboard.up('w');
    assert.equal((await snap()).keyRaf, 0); await stable();
    assert.deepEqual(errors, []);
    fs.mkdirSync(path.join(ROOT, 'snapshots'), { recursive: true });
    if (await page.locator('#nav-inside').count()) await require('./check-interior.cjs')(page, ROOT);
    if (await page.locator('#nav-montage').count()) await require('./check-montage-view.cjs')(page, ROOT);
    await page.locator('#v-sw').click(); await page.evaluate(() => { document.getElementById('navhelp').open = true; });
    await page.screenshot({ path: path.join(ROOT, 'snapshots/free-camera-desktop.png') });

    await page.setViewportSize({ width: 390, height: 844 }); await closeHelp();
    await page.locator('#v-top').click(); await fits(); await page.locator('#nav-fly').click();
    await page.locator('#v-sw').click(); await fits();
    const help = await page.locator('#navhelp').boundingBox(), legend = await page.locator('#legend').boundingBox();
    assert.ok(help.x >= legend.x + legend.width, 'Свернутые подсказка и легенда не должны перекрывать друг друга');
    await page.locator('#cv').scrollIntoViewIfNeeded();
    const touch = (type, id, x, y) => page.locator('#cv').dispatchEvent(type,
      { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    const t = await center(); before = await snap();
    await touch('pointerdown', 31, t.x - 30, t.y); await touch('pointermove', 31, t.x, t.y + 10); await touch('pointerup', 31, t.x, t.y + 10);
    after = await snap(); assert.ok(distance(before.p, after.p) < 1e-7 && distance(before.q, after.q) > 0.01);
    await touch('pointerdown', 31, t.x - 30, t.y); await touch('pointerdown', 32, t.x + 30, t.y);
    await touch('pointermove', 32, t.x + 60, t.y); await touch('pointerup', 32, t.x + 60, t.y);
    assert.equal(await page.evaluate(() => window.__navTest.nav.drag.mode), 'look', 'После жеста двумя пальцами должен вернуться свободный осмотр');
    await touch('pointerup', 31, t.x - 30, t.y);
    assert.equal(await page.evaluate(() => window.__navTest.nav.ptrs.size), 0);
    assert.ok((await snap()).p.every(Number.isFinite)); assert.deepEqual(errors, []);
    await page.locator('#v-sw').click(); await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(ROOT, 'snapshots/free-camera-mobile.png') });
    console.log('Навигация: свободный осмотр, WASD/QE, Shift, скорость, остановка, обзор, план, возврат, выбор и жесты — OK');
  } finally {
    await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
