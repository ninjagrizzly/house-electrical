// Единая точка запуска проверок модели. Новые обязательные проверки добавлять в реестр checks ниже.
// node проверка-трасс.mjs [html | git:<ревизия>] [разнос, мм] [--browser]
// Без разноса проверяет общую геометрию при 20/0/10/40 мм; специальные проверки — всегда во всём своём диапазоне.
// Код 0 — все выбранные проверки прошли; 1 — есть ошибки; 2 — неверные аргументы.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MODEL, ROOT, loadModel } from './tools/model.mjs';
import { parseSpacing } from './tools/check-cli.mjs';
import { checkRoutes } from './tools/check-routes.mjs';
import { checkKitchenStack } from './tools/check-kitchen-stack.mjs';
import { checkStacks } from './tools/check-stacks.mjs';
import { checkHallStack } from './tools/check-hall-stack.mjs';
import { checkK1 } from './tools/check-k1.mjs';
import { checkFloor2 } from './tools/check-floor2.mjs';
import { checkBoxes } from './tools/check-boxes.mjs';
import { checkFloor1 } from './tools/check-floor1.mjs';
import { checkVerticals } from './tools/check-verticals.mjs';

const help = `node проверка-трасс.mjs [html | git:<ревизия>] [разнос, мм] [--browser]
  Без аргументов: маршруты при 0/10/20/40 мм, кухонная стопка, все стопки, HS5, K1, второй этаж и стояк, назначение КР, пол и спуски первого этажа, вертикали вдоль стен.
  Разнос задан: общая геометрия при этом разносе; остальные проверки всё равно запускаются.
  --browser: дополнительно проверить камеру в Chrome/Chromium (нужен Playwright).
  --help: показать эту справку.`;

function main(args) {
  if (args.includes('--help')) { console.log(help); return 0; }
  let source, spacings, browser;
  try {
    const unknown = args.find(a => a.startsWith('--') && a !== '--browser');
    if (unknown) throw new Error(`Неизвестный аргумент: ${unknown}`);
    const positional = args.filter(a => a !== '--browser');
    if (positional.length > 2) throw new Error('Слишком много аргументов');
    source = positional[0] || MODEL;
    if (!source.startsWith('git:')) source = path.resolve(source);
    spacings = positional[1] == null ? [20, 0, 10, 40] : [parseSpacing(positional[1])];
    browser = args.includes('--browser');
  } catch (error) {
    console.error(`${error.message}\n\n${help}`);
    return 2;
  }

  let model;
  try { model = loadModel(source); }
  catch (error) { console.error(`Не удалось загрузить модель ${source}: ${error.message}`); return 1; }
  console.log(`Модель: ${source}`);
  // Один реестр, одна загруженная модель, правила не дублируются между общим и отдельными запусками.
  const checks = [
    ...spacings.map((spacing, i) => ({ name: `Маршруты, разнос ${spacing} мм`, run: () => checkRoutes(model, spacing), details: i === 0 })),
    { name: 'Кухонная стопка QF13 → QF34 → QF4', run: () => checkKitchenStack(model) },
    { name: 'Состав, нагрузки и зазоры всех стопок', run: () => checkStacks(model) },
    { name: 'Коллизии отвода HS5 в 3D', run: () => checkHallStack(model) },
    { name: 'Коллизии K1 и антресоли в 3D', run: () => checkK1(model) },
    { name: 'Второй этаж и стояк в 3D', run: () => checkFloor2(model), details: true },
    { name: 'Назначение КР на обоих этажах', run: () => checkBoxes(model), details: true },
    { name: 'Первый этаж: пол только к острову и потолочные спуски', run: () => checkFloor1(model), details: true },
    { name: 'Подъёмы и спуски вдоль стен', run: () => checkVerticals(model), details: true },
  ];
  if (browser) checks.push({ name: 'Навигация в браузере', run: () => {
    const result = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-navigation.cjs'), source], { cwd: ROOT, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.signal) throw new Error(`Браузерная проверка прервана сигналом ${result.signal}`);
    return { failed: result.status !== 0, lines: [] };
  } });

  const failed = [];
  for (const check of checks) {
    let result;
    try { result = check.run(); }
    catch (error) { result = { failed: true, lines: [error.message] }; }
    if (result.failed) failed.push(check.name);
    console.log(`\n${result.failed ? '✗' : '✓'} ${check.name}`);
    if (result.failed || check.details) console.log(result.lines.join('\n'));
  }
  console.log(`\nИтог: ${checks.length - failed.length} из ${checks.length} проверок пройдено.`);
  if (failed.length) console.log('Ошибки:\n' + failed.map(name => `  ✗ ${name}`).join('\n'));
  if (!browser) console.log('Камера: отдельный браузерный этап; включить через --browser.');
  return failed.length ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
