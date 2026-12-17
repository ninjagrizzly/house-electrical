// Единая точка запуска проверок модели. Новые обязательные проверки добавлять в реестр checks ниже.
// node проверка-трасс.mjs [html | git:<ревизия>] [разнос, мм] [--browser]
// Без разноса проверяет общую геометрию при 20/0/10/40 мм; специальные проверки — всегда во всём своём диапазоне.
// Код 0 — все выбранные проверки прошли; 1 — есть ошибки; 2 — неверные аргументы.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MODEL, ROOT, loadModel } from './tools/model.mjs';
import { isMain, parseSpacing } from './tools/check-cli.mjs';
import { checkRoutes } from './tools/check-routes.mjs';
import { checkKitchenStack } from './tools/check-kitchen-stack.mjs';
import { checkStacks } from './tools/check-stacks.mjs';
import { checkHallStack } from './tools/check-hall-stack.mjs';
import { checkK1 } from './tools/check-k1.mjs';
import { checkFloor2 } from './tools/check-floor2.mjs';
import { checkBoxes } from './tools/check-boxes.mjs';
import { checkFloor1 } from './tools/check-floor1.mjs';
import { checkFloor1Audit } from './tools/check-floor1-audit.mjs';
import { checkVerticals } from './tools/check-verticals.mjs';
import { checkMontage } from './tools/check-montage.mjs';
import { checkSections } from './tools/check-sections.mjs';

const help = `node проверка-трасс.mjs [html | git:<ревизия>] [разнос, мм] [--browser]
  Без аргументов: маршруты при 0/10/20/40 мм, кухонная стопка, все стопки, HS5, K1, второй этаж и стояк, назначение КР, пол и спуски первого этажа, попарный аудит первого этажа, вертикали вдоль стен, сечения и нагрев, план монтажа.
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
  const checks = createChecks(model, { spacings, browser, source });
  return printResults(checks, browser);
}

export function createChecks(model, { spacings = [20, 0, 10, 40], browser = false, source = MODEL } = {}) {
  // Один реестр, одна загруженная модель, правила не дублируются между общим и отдельными запусками.
  // why и doc печатаются при провале этапа: зачем правило и какой документ области прочитать перед исправлением.
  const checks = [
    ...spacings.map((spacing, i) => ({ id: `routes-${spacing}`, name: `Маршруты, разнос ${spacing} мм`, run: () => checkRoutes(model, spacing), details: i === 0,
      why: 'Трассы идут только по осям, без разворотов назад и ступенек по высоте; у каждого кабеля есть маршрут.', doc: 'docs/state.md' })),
    { id: 'kitchen', name: 'Кухонная стопка QF13 → QF34 → QF4', run: () => checkKitchenStack(model),
      why: 'Стопка кухни держит одну полосу и порядок, магистраль антресоли идёт по потолку одним прямым ходом. Ход +3050 по грани балки и вынос с возвратом (узел KCR) отклонены.', doc: 'docs/areas/k1-kitchen.md' },
    { id: 'stacks', name: 'Состав, нагрузки и зазоры всех стопок', run: () => checkStacks(model),
      why: 'В стопке не больше четырёх кабелей и трёх нагруженных групп, силовые и свет раздельно, дальний отвод сверху, над потолком остаётся зазор.', doc: 'docs/areas/stacks.md' },
    { id: 'hall', name: 'Коллизии отвода HS5 в 3D', run: () => checkHallStack(model),
      why: 'Отвод b21_HE → HS5 идёт на +3338 над трассой в прихожую и магистралью холла: на стандартной +3215 он задевает спуск к выключателю и отвод к бра.', doc: 'docs/areas/floor1.md' },
    { id: 'k1', name: 'Коллизии K1 и антресоли в 3D', run: () => checkK1(model),
      why: 'После гильз K1 кабели не касаются друг друга и не заходят в балку; подъёмы стоят снаружи балки (fanSide). Над спуском K1 вдоль балки идут только его кабели: иначе пучок при монтаже опускают поверх них (замечание Никиты 2026-12-01).', doc: 'docs/areas/k1-kitchen.md' },
    { id: 'floor2', name: 'Второй этаж и стояк в 3D', run: () => checkFloor2(model), details: true,
      why: 'Кабели второго этажа и межэтажные вводы не касаются соседей, ригеля, окон и потолка; под это подобраны высоты ходов U_LIFTS.', doc: 'docs/areas/floor2.md' },
    { id: 'boxes', name: 'Назначение КР на обоих этажах', run: () => checkBoxes(model), details: true,
      why: 'Коробка нужна только для разветвления и стоит на потолке над ГКЛ без люка. В коробке не больше 4 кабелей, только со светом 1,5 мм² — до 5: больше в ней аккуратно не опрессовать; переполненные перечислены в CAPACITY_BOXES_PENDING, список не расширять. Отводы потолочных КР не задевают соседей. Коробка стоит в стороне от трассы: чужие кабели сквозь корпус не идут; коробки на оси трассы перечислены в TRANSIT_BOXES_PENDING, список не расширять.', doc: 'docs/areas/boxes.md' },
    { id: 'floor1', name: 'Первый этаж: пол только к острову и потолочные спуски', run: () => checkFloor1(model), details: true,
      why: 'Решение Никиты: по полу идут только три кабеля острова, остальное приходит с потолка снаружи балки; бетон не штробить.', doc: 'docs/areas/floor1.md' },
    { id: 'contacts', name: 'Первый этаж: попарный аудит контактов', run: () => checkFloor1Audit(model), details: true,
      why: 'Ни одна пара кабелей первого этажа не касается по наружным диаметрам при любом разносе. Известные пары перечислены поимённо в KNOWN_CONTACTS: список не расширять, контакт исправлять в модели.', doc: 'docs/tools.md' },
    { id: 'verticals', name: 'Подъёмы и спуски вдоль стен', run: () => checkVerticals(model), details: true,
      why: 'Решение Никиты: ничего не висит в воздухе. Ось вертикали — не дальше 60 мм от стены или балки, стекло стеной не считается.', doc: 'docs/state.md' },
    { id: 'sections', name: 'Сечения и нагрев', run: () => checkSections(model), details: true,
      why: 'Автомат защищает кабель, только если допустимый ток кабеля в пучке, коробе и при температуре места не меньше тока автомата (ГОСТ Р 50571.4.43, п. 433.1); иначе при перегрузке кабель перегревается раньше, чем сработает защита. Автомат под толстый кабель не повышать: розетки рассчитаны на 16 А.', doc: 'docs/areas/sections.md' },
    { id: 'montage', name: 'План монтажа', run: () => checkMontage(model), details: true,
      why: 'План монтажа строится из готовой схемы и её не меняет; каждый кабель в нём один раз, работа начинается у щита, в стопке верхний кабель укладывается раньше нижнего.', doc: 'docs/areas/montage.md' },
  ];
  if (browser) checks.push({ id: 'browser', name: 'Навигация в браузере',
    why: 'Страница строится с диска вместе с src/, камера, жесты и «Внутри дома» ведут себя как описано.', doc: 'docs/areas/view.md', run: () => {
    const result = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-navigation.cjs'), source], { cwd: ROOT, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.signal) throw new Error(`Браузерная проверка прервана сигналом ${result.signal}`);
    return { failed: result.status !== 0, lines: [] };
  } });

  return checks;
}

// Возвращает единый формат и для проверок с assert, и для проверок со списком ошибок.
export function evaluateCheck(check) {
  try { return check.run(); }
  catch (error) { return { failed: true, lines: [error.message] }; }
}

function printResults(checks, browser) {
  const failed = [];
  for (const check of checks) {
    const result = evaluateCheck(check);
    if (result.failed) failed.push(check.name);
    console.log(`\n${result.failed ? '✗' : '✓'} ${check.name}`);
    if (result.failed || check.details) console.log(result.lines.join('\n'));
    if (result.failed) console.log(`  Зачем правило: ${check.why}\n  Перед исправлением прочитать: ${check.doc}`);
  }
  console.log(`\nИтог: ${checks.length - failed.length} из ${checks.length} проверок пройдено.`);
  if (failed.length) console.log('Ошибки:\n' + failed.map(name => `  ✗ ${name}`).join('\n'));
  if (!browser) console.log('Камера: отдельный браузерный этап; включить через --browser.');
  return failed.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
