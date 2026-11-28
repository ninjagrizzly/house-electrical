// Снимки 3D-вида модели в PNG: headless Chromium через Playwright, WebGL через swiftshader.
//
//   node tools/snapshot.cjs '<JSON: вид или массив видов>' [html | git:<ревизия>]
//
// Вид — объект, все поля необязательные:
//   out     файл PNG (по умолчанию snapshots/view-N.png)
//   g       группы через запятую, например "QF4,QF32,QF33": они ярко, остальное приглушено
//   cabs    id кабелей ["c107"], items — id точек ["WCs1"] (тоже в фокус)
//   view    стандартный вид: "sw" (по умолчанию), "ne", "top"
//   eye, at камера и точка, куда она смотрит, в мм в координатах модели [x, y, z] (z — высота от пола)
//   persp   перспектива (по умолчанию да, если задан eye, иначе нет)
//   zoom    масштаб для ортогональной камеры
//   layers  слои: {floor1, floor2, walls, ceil, furn, under, labels, power, light, points}; по умолчанию оба этажа включены,
//           стены, потолки и мебель выключены
//   inside  индекс комнаты WALK_ROOMS: снимок режима «Внутри дома»; target — закреплённая электрическая точка
//   w, h    размер кадра, по умолчанию 1500×1000
//   CHROMIUM_EXECUTABLE_PATH — путь к установленному Chrome вместо браузера Playwright (переменная окружения).
//
// Примеры:
//   node tools/snapshot.cjs '{"out":"snapshots/qf10.png","g":"QF10","eye":[7600,3600,2400],"at":[6300,4700,1600]}'
//   node tools/snapshot.cjs '[{"view":"top","out":"snapshots/plan.png"},{"view":"sw","g":"QF21","out":"snapshots/qf21.png"}]' git:HEAD~1
//
// Нужен playwright и Chrome/Chromium: наличие проверять на текущей машине.
// npm i --no-save --package-lock=false playwright; при отсутствии Chrome — npx playwright install chromium.
// Three.js берётся из node_modules (npm install), если он там есть, иначе с CDN jsDelivr.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch { console.error('Нет пакета playwright. Поставить: npm i --no-save playwright && npx playwright install chromium'); process.exit(2); }
  const { readModel, ROOT } = await import('./model.mjs');

  let views = JSON.parse(process.argv[2] || '{}');
  if (!Array.isArray(views)) views = [views];
  const html = readModel(process.argv[3]);
  const end = html.lastIndexOf('})();');
  if (end < 0) throw new Error('не нашёл конец скрипта страницы');
  const hook = 'window.__t={camO,camP,setView,setPersp,render,state,focusFor,applyState,CAB,ITEMS,inside:typeof enterInterior==="function"?{enterInterior,setWalkRoom,setRoute}:null,get cam(){return cam}};\n';
  const instrumented = html.slice(0, end) + hook + html.slice(end);
  const page = /^<!doctype html>/i.test(html) ? instrumented : '<!doctype html><html lang="ru"><head><meta charset="utf-8"></head><body>\n' + instrumented + '\n</body></html>';
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'snap-')), 'page.html');
  fs.writeFileSync(tmp, page);

  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
  p.on('pageerror', e => console.error('Ошибка на странице:', e.message));
  const three = path.join(ROOT, 'node_modules/three/build/three.min.js');
  if (fs.existsSync(three)) await p.route('**/three.min.js', r => r.fulfill({ path: three, contentType: 'application/javascript' }));
  await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await p.goto('file://' + tmp);
  await p.waitForFunction(() => window.__t, null, { timeout: 30000 });

  for (const [i, v] of views.entries()) {
    await p.setViewportSize({ width: v.w || 1500, height: v.h || 1000 });
    await p.evaluate(v => {
      const t = window.__t;
      for (const id of ['navhelp', 'legend']) { const e = document.getElementById(id); if (e) e.open = false; }
      Object.assign(t.state.layers, { walls: false, ceil: false, furn: false, labels: true }, v.layers || {});
      let f = null;
      if (v.g || v.cabs || v.items) {
        const gs = v.g ? v.g.split(',') : [], ids = v.cabs || [];
        f = t.focusFor(t.CAB.filter(c => gs.includes(c.g) || ids.includes(c.id)).map(c => c.id), v.items || []);
        f.grp = v.g;
      }
      t.state.focus = f; t.applyState();
      t.setPersp(false); t.setView(v.view || 'sw');
      if (v.persp ?? !!v.eye) t.setPersp(true);
      if (v.inside != null) {
        if (!t.inside) throw new Error('В этой версии нет режима «Внутри дома»');
        t.inside.enterInterior(); t.inside.setWalkRoom(v.inside);
        if (v.target) t.inside.setRoute(v.target, true);
      }
      if (v.eye) {
        const S = q => [q[0] / 1000, q[2] / 1000, q[1] / 1000], c = t.cam;
        c.position.set(...S(v.eye)); c.up.set(0, 1, 0); c.lookAt(...S(v.at || [3920, 4550, 1150]));
      }
      if (v.zoom && t.cam.isOrthographicCamera) { t.cam.zoom = v.zoom; t.cam.updateProjectionMatrix(); }
      t.render();
    }, v);
    await p.waitForTimeout(800);
    const out = v.out || `snapshots/view-${i + 1}.png`;
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    await p.locator('#view').screenshot({ path: out });
    console.log('сохранён', out);
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
