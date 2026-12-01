// Режим «Монтаж» в браузере: запускается общим браузерным этапом check-navigation.cjs.
// Вход строит план, шаги листаются кнопками, вводом номера, этапом и клавишами; видны только уложенные и текущий
// кабель; выход и «Внутри дома» возвращают прежние слои, группы и выделение.
const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function checkMontageView(page, root) {
  const view = () => page.evaluate(() => {
    const t = window.__navTest, M = window.HOUSE_MONTAGE, V = window.HOUSE_VIEW;
    const vis = t.CAB.filter(c => c.mesh && c.mesh.visible).map(c => c.id);
    return { layers: { ...t.state.layers }, hidden: [...t.state.hidden], sel: t.state.sel, vis, active: V.mode === M.mode, step: M.step,
      focus: t.state.focus ? [...t.state.focus.cab] : null };
  });
  // Исходное состояние с выбранным кабелем и скрытой группой: режим обязан вернуть его как было.
  await page.locator('#t-j').click(); await page.locator('#p-j tr.row').nth(3).click();
  await page.locator('#t-g').click(); await page.locator('#gv-QF20').uncheck();
  const before = await view(), selText = await page.locator('#sel').innerText();

  await page.locator('#nav-montage').click();
  await page.waitForFunction(() => window.HOUSE_VIEW.mode === window.HOUSE_MONTAGE.mode);
  const plan = await page.evaluate(() => { const P = window.HOUSE_MONTAGE.plan; return { n: P.steps.length, cabs: P.steps.map(s => s.cab), stages: P.stages.map(s => s.first) }; });
  const total = await page.evaluate(() => window.__navTest.CAB.length);
  assert.equal(plan.n, total, 'В плане должны быть все кабели');
  assert.equal(new Set(plan.cabs).size, total, 'Каждый кабель в плане ровно один раз');
  assert.equal(await page.locator('#nav-montage').getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('#montage-bar').isVisible() && await page.locator('#montage-info').isVisible());
  assert.ok(await page.locator('#sum').isHidden() && await page.locator('#p-g').isHidden(), 'Ведомость скрыта, пока открыт монтаж');
  assert.match(await page.locator('#montage-info').innerText(), new RegExp(`Шаг 1 из ${total}`));

  // Видны только уложенные и текущий кабель; текущий в фокусе.
  const shown = async k => {
    const s = await view();
    assert.equal(s.step, k - 1); assert.deepEqual(s.focus, [plan.cabs[k - 1]], `Шаг ${k}: в фокусе должен быть только его кабель`);
    const laid = new Set(plan.cabs.slice(0, k));
    assert.ok(s.vis.every(id => laid.has(id)), `Шаг ${k}: видны кабели, которые ещё не уложены`);
    assert.ok(s.vis.includes(plan.cabs[k - 1]), `Шаг ${k}: текущий кабель не виден`);
    assert.equal(await page.locator('#mt-step').inputValue(), String(k));
    assert.match(await page.locator('#montage-info').innerText(), new RegExp(`Шаг ${k} из ${total}`));
  };
  await shown(1);
  assert.ok(await page.locator('#mt-prev').isDisabled());
  await page.locator('#mt-next').click(); await shown(2);
  await page.locator('#mt-step').fill('150'); await page.locator('#mt-step').press('Enter'); await shown(150);
  await page.locator('#cv').focus(); await page.keyboard.press('PageDown'); await shown(151);
  await page.keyboard.press('PageUp'); await shown(150);
  await page.keyboard.press('End'); await shown(total); assert.ok(await page.locator('#mt-next').isDisabled());
  await page.keyboard.press('Home'); await shown(1);
  await page.locator('#mt-stage').selectOption(String(plan.stages[2] - 1)); await shown(plan.stages[2]);
  await page.locator('#montage-info [data-step]').last().click();
  const last = (await view()).step + 1; await shown(last);
  await page.locator('#mt-rest').check();
  assert.equal((await view()).vis.length, (await page.evaluate(() => window.__navTest.CAB.filter(c => c.mesh.visible).length)));
  assert.ok((await view()).vis.length > last, '«Показать оставшиеся» должно показать и неуложенные кабели');
  await page.locator('#mt-rest').uncheck();
  // Двухэтажный кабель включает оба этажа, кабель первого этажа — только первый.
  const floors = await page.evaluate(() => {
    const M = window.HOUSE_MONTAGE, t = window.__navTest, CB = new Map(t.CAB.map(c => [c.id, c])), F2 = t.interior ? t.interior.F2 : 3650;
    const k = M.plan.steps.findIndex(s => CB.get(s.cab).segs.some(q => q.a[2] < F2) && CB.get(s.cab).segs.some(q => q.b[2] >= F2));
    M.go(k);return { k, layers: { ...t.state.layers } };
  });
  assert.ok(floors.k >= 0 && floors.layers.floor1 && floors.layers.floor2, 'Межэтажный кабель показывается на обоих этажах');
  await page.locator('#montage-info').screenshot({ path: path.join(root, 'snapshots/montage-card.png') });
  await page.screenshot({ path: path.join(root, 'snapshots/montage.png') });

  // Выход кнопкой и через «Внутри дома» возвращает слои, группы, выделение и обычную ведомость.
  await page.locator('#nav-montage').click();
  let after = await view();
  assert.equal(after.active, false);
  assert.deepEqual({ ...after, step: 0 }, { ...before, step: 0 }, 'Выход из монтажа должен вернуть слои, группы, выделение и видимость кабелей');
  assert.equal(await page.locator('#sel').innerText(), selText);
  assert.ok(await page.locator('#montage-bar').isHidden() && await page.locator('#sum').isVisible());
  await page.locator('#nav-montage').click(); await page.waitForFunction(() => window.HOUSE_VIEW.mode === window.HOUSE_MONTAGE.mode);
  await page.locator('#nav-inside').click();
  assert.ok(await page.evaluate(() => window.__navTest.state.interior && !window.HOUSE_VIEW.mode), '«Внутри дома» сначала выключает монтаж');
  await page.locator('#nav-inside').click();
  after = await view();
  assert.deepEqual({ ...after, step: 0 }, { ...before, step: 0 }, 'После «Внутри дома» из монтажа возвращается исходное состояние');
  await page.locator('#gv-QF20').check(); await page.keyboard.press('Escape');
  console.log(`Монтаж: ${total} шагов, ${plan.stages.length} этапов; кнопки, номер шага, этап, клавиши, видимость уложенных, этажи и возврат — OK`);
};
