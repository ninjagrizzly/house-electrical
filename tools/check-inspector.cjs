// Реальная страница с диска, затем автономная сцена на временной копии модели.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = async function checkInspector(page) {
  const { scene } = await import('../commands/scene.mjs');
  const { ROOT } = await import('./model.mjs');
  const source = page.url(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const input = page.locator('#inspect-id');
  const search = async id => {
    await input.fill(id);
    await input.press('Enter');
  };
  const marked = () => page.evaluate(() => {
    const overlay = window.HOUSE_VIEW.scene.getObjectByName('inspector');
    return [...new Set(overlay.children.map(c => c.userData.ref))];
  });
  const view = () => page.evaluate(() => {
    const { cam, state } = window.HOUSE_VIEW;
    return { p: cam.position.toArray(), q: cam.quaternion.toArray(), zoom: cam.zoom,
      mode: state.navMode, persp: state.persp, layers: state.layers, spacing: state.spacing, hidden: [...state.hidden] };
  });
  const shot = async name => {
    const dir = path.join(ROOT, 'snapshots');
    fs.mkdirSync(dir, { recursive: true });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.screenshot({ path: path.join(dir, 'inspector-' + name + '.png') });
  };
  await page.setViewportSize({ width: 1440, height: 980 });
  assert.equal(await input.count(), 1, 'Инспектор подключён на основной странице');
  assert.ok(await page.evaluate(() => ['ps07','ps12'].every(id =>
    window.HOUSE_VIEW.passMeshes.some(t => t.userData.passId === id))), 'Различать проходы с одной подписью');
  const initial = await view();
  await page.locator('#ly-floor1').uncheck();
  await page.locator('#gv-QF20').uncheck();
  await search('b20_hs');
  assert.equal(await input.inputValue(), 'items:b20_hs');
  assert.deepEqual(await marked(), ['items:b20_hs']);
  assert.notDeepEqual((await view()).p, initial.p);
  assert.ok(await page.locator('#ly-floor1').isChecked() && await page.locator('#gv-QF20').isChecked());
  await page.keyboard.press('Escape');
  await page.locator('#cv').click();
  assert.equal(await input.inputValue(),'items:b20_hs','Щелчок по корпусу КР показывает постоянный ID');
  assert.match(await page.locator('#sel h3').textContent(), /items:b20_hs/);
  // Не меняем пользовательский буфер обмена даже при локальном запуске теста.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.__copied = text; } },
  }));
  await page.locator('#inspect-copy').click();
  assert.equal(await page.evaluate(() => window.__copied), 'items:b20_hs');
  await page.locator('#inspect-links').click();
  assert.ok((await marked()).includes('cables:c10'));
  await shot('links');
  await page.locator('#inspect-list').getByText('cables:c10', { exact: true }).click();
  assert.equal(await input.inputValue(), 'cables:c10');
  assert.equal(await page.evaluate(() => window.HOUSE_VIEW.state.sel), 'c10');
  await search('объект-которого-нет');
  assert.match(await page.locator('#inspect-note').textContent(), /Не найден/);
  assert.deepEqual(await marked(), ['cables:c10']);
  await page.locator('#inspect-problems').click();
  assert.ok((await marked()).includes('items:U_B31'));
  await page.keyboard.press('Escape');
  assert.deepEqual(await marked(), []);
  await page.locator('#v-sw').click();
  await page.locator('#cv').click({ modifiers: ['Alt'] });
  assert.match(await input.inputValue(), /^(walls|floors|furniture|tvs|ceilings):/);
  await page.goto(source+'?id=nodes:U_C1,c38&layers=floor2,light,power&spacing=12&eye=6100,5700,2550&at=5200,5220,3260');
  assert.equal(await input.inputValue(), 'nodes:U_C1, cables:c38');
  const deep = await view();
  assert.equal(deep.spacing, 12);
  assert.equal(deep.layers.floor1, false);
  assert.ok(Math.abs(deep.p[0]-6.1)<1e-12 && Math.abs(deep.p[1]-2.55)<1e-12 && deep.p[2]===5.7);
  await page.locator('#v-top').click();
  await page.locator('#gv-QF20').uncheck();
  const restored = await view();
  await page.goto(await page.evaluate(() => window.HOUSE_INSPECTOR.sceneUrl()));
  assert.deepEqual(await view(), restored, 'Ссылка сохраняет ортопроекцию, ракурс и фильтры');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'house-inspector-'));
  try {
    const plan = path.join(tmp,'move.json'), config = path.join(tmp,'config.json');
    fs.writeFileSync(plan, JSON.stringify({ operations: [
      { op:'move-box', id:'b20_hs', x:5100, y:5220 }, { op:'move', key:'nodes', id:'Q20', x:5100 },
    ] }));
    fs.writeFileSync(config, JSON.stringify({ eye:[4600,5850,2800], at:[5150,5220,3260],
      layers:{ floor2:false, labels:false, walls:false, ceil:false, furn:false }, spacing:16 }));
    const out = path.join(tmp,'scene.html');
    scene(['b20_hs'], { plan, config, out });
    await page.goto(pathToFileURL(out).href);
    const before = await view();
    assert.equal(before.spacing,16);
    assert.equal(before.layers.floor2,false);
    assert.equal(await input.inputValue(),'items:b20_hs');
    await page.locator('#inspect-changed').click();
    assert.ok((await marked()).includes('items:b20_hs'));
    const x = () => page.evaluate(() => window.HOUSE_MODEL.IT.get('b20_hs').p[0]);
    const original = await x();
    await shot('before');
    const toggle = async n => {
      await page.locator('#compare-toggle').click();
      await page.waitForURL(url => url.searchParams.get('variant') === String(n));
      assert.deepEqual(await view(),before,'У вариантов одна и та же камера и видимость');
      assert.ok((await marked()).includes('items:b20_hs'));
    };
    await toggle(1);
    assert.equal(await x(),5100);
    assert.notEqual(original,5100);
    await shot('after');
    await toggle(0);
    assert.equal(await x(),original);
    await page.setViewportSize({ width:390, height:820 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
    console.log('Инспектор: поиск, копирование, связи, конфликты, сравнение и восстановление камеры — OK');
  } finally {
    fs.rmSync(tmp,{ recursive:true, force:true });
  }
};
