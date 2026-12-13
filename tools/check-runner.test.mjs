// Интеграция общего запуска: обязательные этапы, сбор ошибок и передача выбранной модели.
// node --test tools/check-runner.test.mjs
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './model.mjs';
import { readData } from './data.mjs';
import { calculate } from '../engine/index.js';
import { route } from '../engine/routing.js';
import { createChecks, evaluateCheck } from '../проверка-трасс.mjs';

const runner = path.join(ROOT, 'проверка-трасс.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'route-checks-'));
after(() => fs.rmSync(temp, { recursive: true, force: true }));
const original = readData();
const run = (...args) => {
  const result = spawnSync(process.execPath, [runner, ...args], { cwd: temp, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { status: result.status, output: result.stdout + result.stderr };
};

// У каждого дефекта своя копия. Номер строки и порядок записей не участвуют в выборе объекта.
function record(rows, id) {
  const found = rows.filter(row => row.id === id);
  assert.equal(found.length, 1, `Нужна одна запись с id ${id}`);
  return found[0];
}

function variant(change) {
  const data = structuredClone(original);
  change(data);
  return data;
}

// Коды выхода, сводки и передачу файла проверяем настоящим запуском CLI из другой папки.
function fixture(name, data = original) {
  const file = path.join(temp, name + '.json');
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

// У отдельного правила проверяем и провал именно его этапа, и точную причину.
function expectFailure(id, model, ...errors) {
  const check = record(createChecks(model), id);
  const result = evaluateCheck(check);
  const output = result.lines.join('\n');
  assert.equal(result.failed, true, `Этап «${check.name}» пропустил дефект ${errors[0]}\n${output}`);
  for (const error of errors) assert.match(output, error);
}

function defect(id, change, ...errors) {
  expectFailure(id, calculate(variant(change)), ...errors);
}

function lowerHS5({ cables }) {
  record(cables, 'c50').o.z = 3215;
}

test('одна команда из другой папки запускает все расчётные проверки', () => {
  const result = run();
  assert.equal(result.status, 0, result.output);
  for (const spacing of [0, 10, 20, 40]) assert.ok(result.output.includes(`✓ Маршруты, разнос ${spacing} мм`), result.output);
  for (const stage of [
    'Кухонная стопка QF13 → QF34 → QF4', 'Состав, нагрузки и зазоры всех стопок',
    'Коллизии отвода HS5 в 3D', 'Коллизии K1 и антресоли в 3D', 'Второй этаж и стояк в 3D',
    'Назначение КР на обоих этажах', 'Первый этаж: пол только к острову и потолочные спуски',
    'Первый этаж: попарный аудит контактов', 'Подъёмы и спуски вдоль стен', 'Сечения и нагрев', 'План монтажа',
  ]) assert.ok(result.output.includes(`✓ ${stage}`), result.output);
  assert.match(result.output, /Итог: 15 из 15 проверок пройдено/);
  assert.match(result.output, /--browser/);
});

test('путь с пробелами и явный нулевой разнос передаются без подмены на 20 мм', () => {
  const result = run(fixture('модель с пробелами'), '0');
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /✓ Маршруты, разнос 0 мм/);
  assert.doesNotMatch(result.output, /Маршруты, разнос 20 мм/);
  assert.match(result.output, /Итог: 12 из 12 проверок пройдено/);
});

test('реальные регрессии HS5 и K1 дают общий код 1 и обе ошибки в итоговом отчёте', () => {
  const source = fixture('коллизии HS5 и K1', variant(data => {
    lowerHS5(data);
    delete record(data.edges, 'ed21').o.fanSide;
  }));
  const result = run(source);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Коллизии отвода HS5 в 3D/);
  assert.match(result.output, /✗ Коллизии K1 и антресоли в 3D/);
  // Без fanSide подъёмы после гильз встают со стороны балки, в её тело. Кабели за K1 разложены по направлениям
  // и между собой при этом не пересекаются: правило потолочных КР и попарный аудит остаются зелёными.
  assert.match(result.output, /Кабель в теле балки/);
  assert.match(result.output, /Итог: 13 из 15 проверок пройдено/);
});

test('ошибка общей геометрии тоже влияет на общий код выхода', () => {
  const source = fixture('разорванный проход K1', variant(({ edges }) => {
    edges.splice(edges.indexOf(record(edges, 'ed20')), 1); // K1b → K1c
  }));
  const result = run(source);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Маршруты, разнос 20 мм/);
  assert.match(result.output, /✗ кабелей с маршрутом/);
  assert.match(result.output, /Итог: \d+ из 15 проверок пройдено/);
});

test('недоступный браузер явно проваливает дополнительный этап', () => {
  const result = spawnSync(process.execPath, [runner, '--browser'], {
    cwd: temp, encoding: 'utf8', env: { ...process.env, TMPDIR: temp, CHROMIUM_EXECUTABLE_PATH: path.join(temp, 'нет-браузера') },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /✗ Навигация в браузере/);
  assert.match(result.stdout, /Итог: 15 из 16 проверок пройдено/);
});

test('неверные аргументы и недоступная модель не дают успешный результат', () => {
  const file = fixture('верная модель');
  for (const spacing of ['NaN', '-1', '42', '']) assert.equal(run(file, spacing).status, 2);
  assert.equal(run('--unknown').status, 2);
  assert.equal(run(path.join(temp, 'отсутствующий файл.html')).status, 1);
  assert.equal(run(path.join(temp, 'отсутствующий файл.json')).status, 1);
});

test('первый этаж: возврат пола, спуск в балке и пересечение потолочных ходов обнаруживаются', () => {
  defect('floor1', ({ nodes, edges, items }) => {
    nodes.push({ id: 'BAD_FLOOR0', p: [2920, 5900, -110] }, { id: 'BAD_FLOOR1', p: [2920, 3000, -110] });
    edges.push({ id: 'badDrop', a: 'TVbase', b: 'BAD_FLOOR0' },
      { id: 'badFloor', a: 'BAD_FLOOR0', b: 'BAD_FLOOR1', o: { floor: 1 } });
    record(items, 's20_TV1a').edgeId = 'badFloor';
  }, /Пол вне острова: QF20 b20_k→s20_TV1a/);
  defect('floor1', ({ items }) => {
    record(items, 's20_TV1a').wp[0] = 3455;
  }, /оболочка заходит в балку/);
  // На общей +3260 вместо +3200 питание ТВ ложится на пучок гостиной у балки.
  defect('floor1', ({ nodes }) => {
    for (const id of ['TVbase', 'TV1', 'TV2']) record(nodes, id).p[2] = 3260;
  }, /Первый этаж, разнос \d+:\n[^\n]*QF20 b20_k→s20_TV1/);
});

test('колонка у балки и питание КР холла: плоский ряд, вторая полоса, угол K1, полосы и отметки обнаруживаются', () => {
  // Без верхней стопки дальний STL вообще не идёт с соседями.
  defect('stacks', ({ stacks }) => {
    record(stacks, 'st15').maxZ = 3000;
  }, /QF23 b23→STL.*(?:должны идти одной полосой|должен идти выше|нет совместного горизонтального хода)/);
  defect('stacks', ({ stacks }) => {
    record(stacks, 'st15').laneAt = [[1, 3780, 3260, 1]];
  }, /Колонка вдоль балки должна идти в первой полосе/);
  // Прежний ход питания по магистрали у стены и вдоль балки за спуск K1: кабель ложится под опускаемый пучок.
  defect('k1', ({ nodes, edges, cables }) => {
    nodes.push({ id: 'HBj', p: [3780, 6420, 3260] });
    edges.push({ id: 'badCorner', a: 'H3', b: 'HBj' }, { id: 'badBeam', a: 'HBj', b: 'HBa' });
    record(cables, 'c23').o = { via: 'HBj' };
  }, /Над спуском K1 вдоль балки идут чужие кабели[^\n]*\nQF21 b21_h→b21_P/);
  // Кабель к K1 южнее колонок питания у H1 проходит под ними.
  defect('stacks', ({ stacks }) => {
    record(stacks, 'st14').laneAt = [[0, 5440, 3260, 1]];
  }, /Колонки питания КР холла должны лежать на y5440 южнее кабелей к K1/);
  // Проходной на прежней +3326 пересекает ноги веера щита на отметке силовых кухни.
  defect('floor2', ({ cables }) => {
    record(cables, 'c38').lowerLift = 66;
  }, /QF21 b21_P→U_Hs[^\n]*\/ QF32 PANEL→K_D/);
});

test('второй этаж обнаруживает спуск через окно и коллизии в котельной под стояком', () => {
  defect('floor2', ({ items }) => {
    record(items, 'U_C3').wp = [0, 2620];
  }, /оконный проём/);
  defect('floor2', ({ cables }) => {
    record(cables, 'c119').o.z = 3260;
  }, /QF3 b3→Q1/);
});

test('драйвер ванной нельзя вернуть в мокрую зону', () => {
  defect('floor2', ({ items }) => {
    for (const [i, id] of ['U_Ve1DRV', 'U_Ve2DRV', 'U_Ve3DRV'].entries()) {
      const { p } = record(items, id);
      p[0] = 3300;
      p[1] = 4500 + i * 150;
    }
  }, /сухом холле/);
});

test('повторение id светильника не подменяет точку молча', () => {
  const duplicate = items => { record(items, 'U_HROT1').id = 'U_HL1'; };
  const result = run(fixture('дублированный id', variant(({ items }) => duplicate(items))));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Повторный id items:U_HL1/);
  // Отдельно сохраняем защиту маршрутизатора на случай вызова после проверки данных.
  const model = calculate(original);
  duplicate(model.ITEMS);
  assert.throws(() => route(model), /Повторяющийся id точки: U_HL1/);
  expectFailure('floor2', model, /Повторяющийся id точки/);
});

test('привязка ТВ-блока берётся по точке на стене, проход в детскую — над перемычкой', () => {
  defect('floor2', ({ items }) => {
    const tv = record(items, 'U_B4');
    [tv.p[0], tv.p[1], tv.f] = [3475, 8350, 'W'];
  }, /B4: нарушена привязка блока/);
  // Опускаем проход питания КР света детской на y3450 в перемычку.
  defect('floor2', ({ nodes, parameters }) => {
    const floor = record(parameters, 'floor2').z;
    for (const id of ['U_CQa', 'U_CQb']) record(nodes, id).p[2] = floor + 2990;
  }, /пересекает несущую стену/);
});

test('лишние КР с одним входом и выходом обнаруживаются на обоих этажах', () => {
  // Лишняя КР детского санузла на x4600: на прежнем x4800 её ввод задевал кабель к коробке драйверов ванной.
  const data = variant(({ items, cables }) => {
    items.push(
      { ...record(items, 'U_M11'), id: 'U_M10', g: 'QF10', p: [4600, 6000, 6580], lbl: 'КР · Детский санузел · QF10' },
      { id: 'b20_pr', k: 'box', g: 'QF20', p: [5640, 7826, 3010], f: 'N', edgeId: 'ed57', zone: 'entry', lbl: 'КР прихожая' },
    );
    // Старые кабели остаются в своих стопках по ID, меняются только точки подключения.
    record(cables, 'c163').from = 'U_M10';
    record(cables, 'c2').to = 'b20_pr';
    cables.push(
      { id: 'extraWC', g: 'QF10', from: 'U_V10', to: 'U_M10', mode: 'c' },
      { id: 'extraEntry', g: 'QF20', from: 'b20_pr', to: 's20_pr', mode: 'w' },
    );
  });
  const result = run(fixture('коробки без разветвления', data));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Назначение КР на обоих этажах/);
  assert.match(result.output, /КР без разветвления:.*U_M10/);
  assert.match(result.output, /КР без разветвления:.*b20_pr/);
  // Кабель b20_h → s20_pr стал b20_h → b20_pr и вышел из списка известных контактов: его контакт с QFD3 аудит считает новым.
  assert.match(result.output, /✗ Первый этаж: попарный аудит контактов/);
  // Лишняя КР в прихожей стоит на ходе x5680 и перестраивает его полосы: у угла прихожей подъём к HS5 подходит
  // к кабелю мастер-выключателя (с 2026-12-12 на этом ходе больше кабелей КР у ввода).
  assert.match(result.output, /✗ Коллизии отвода HS5 в 3D/);
  assert.match(result.output, /Итог: 12 из 15 проверок пройдено/);
});

test('QF10 ванной: колено, потеря стопки и пересечение на подъёме обнаруживаются', () => {
  defect('floor2', ({ items }) => {
    record(items, 'U_V10').p[0] = 4500;
  }, /боковое колено у входа в КР ванной/);
  // Пустой состав отсекается до расчёта. Проверяем также фактические полосы без стопки.
  const empty = variant(({ stacks }) => { record(stacks, 'st28').cabs = []; });
  assert.throws(() => calculate(empty), /Неверное имя или состав стопки st28/);
  expectFailure('stacks', calculate(empty, { validate: false }), /U_V10→U_V1.*(?:должны идти одной полосой|должен идти выше)/);
  defect('floor2', ({ stacks }) => {
    delete record(stacks, 'st28').fanAt;
  }, /U_V10→U_V1 \/ QF10 U_V10→U_V2/);
});

test('комнатный пучок второго этажа нельзя вернуть в плоский ряд', () => {
  defect('stacks', ({ stacks }) => {
    stacks.splice(stacks.indexOf(record(stacks, 'st29')), 1);
  }, /QF27 U_C27→U_C2/);
});

test('два кабеля проходного выбираются по ряду, без молчаливой подмены первым', () => {
  // В старой модели без постоянных ID потеря уточнения ряда делает выбор неоднозначным.
  const model = calculate(original);
  const stack = record(model.STACKS, 'st36');
  const spec = stack.cabs[stack.ids.indexOf('c183')];
  assert.equal(spec.pop(), 'проходной, ряд 2');
  delete model.CAB_BY_ID;
  for (const s of model.STACKS) delete s.ids;
  expectFailure('stacks', model, /Неоднозначный кабель QF31 U_B31→U_Bs/);
});

test('запись в STACKS без общего горизонтального хода не считается стопкой', () => {
  defect('stacks', ({ cables }) => {
    for (const id of ['c247', 'c248']) record(cables, id).o = { yfirst: 1 };
  }, /TPM U_MTP→U_MTf: в стопке нет совместного горизонтального хода/);
});

test('мастер-блок: нет двери из холла, есть стеклянная перегородка; восточный санузел детский', () => {
  defect('floor2', ({ walls, parameters }) => {
    record(walls, 'w84').lo[2] = record(parameters, 'floor2').z + 2300;
  }, /Лишний проход из холла/);
  defect('floor2', ({ walls }) => {
    record(walls, 'w78').k = 'in';
  }, /стеклянная перегородка/);
  defect('floor2', ({ rooms, items }) => {
    const room = record(rooms, 'wc2');
    room.n = 'Мастер-санузел';
    for (const it of items) if (it.zone === room.id) it.room = room.n;
  }, /U_M1: неверное назначение комнаты/);
});

test('вместо перегородки лестницы — стекло, выключатель на стене с ТВ, подвод снаружи балки', () => {
  defect('floor1', ({ walls }) => {
    Object.assign(record(walls, 'w31'), { k: 'gkl', lo: [3755, 2866, 0], hi: [7835, 2946, 3350] });
  }, /снесённая перегородка лестницы/);
  defect('floor1', ({ items }) => {
    record(items, 'SW_D').p[0] = 3830;
  }, /Выключатель столовой должен стоять на торце стены с ТВ/);
  defect('floor1', ({ cables }) => {
    record(cables, 'c40').o.z = 3240;
  }, /оболочка заходит в балку/);
  defect('floor1', ({ cables }) => {
    record(cables, 'c41').o.z = 3215;
  }, /Перенос КР столовой/);
});

test('нижний кабель стопки сохраняет монтажный запас над потолком', () => {
  defect('stacks', ({ stacks }) => {
    record(stacks, 'st41').lift = 0; // Драйверы ванной и питание детского санузла.
  }, /монтажный зазор над потолком 1\.5 мм/);
});

test('монтажный лимит — четыре кабеля, смешанная стопка требует причины', () => {
  const five = variant(({ stacks }) => {
    record(stacks, 'st01').cabs.push(...record(stacks, 'st02').cabs);
  });
  // Проверяем оба барьера: формат входа и независимое правило монтажа в готовой модели.
  assert.throws(() => calculate(five), /Неверное имя или состав стопки st01/);
  expectFailure('stacks', calculate(five, { validate: false }), /5 кабелей в стопке вместо не более четырёх/);
  defect('stacks', ({ stacks }) => {
    delete record(stacks, 'st05').mixedReason;
  }, /смешанная стопка требует причины/);
});

test('неявная колонка из пяти кабелей тоже обнаруживается', () => {
  // Два ввода розеток стояка сдвигаются в колонку кондиционера, бризера и детской.
  defect('stacks', ({ stacks }) => {
    record(stacks, 'st23').columnShift = 4;
  }, /Фактическая колонка.*5 кабелей вместо четырёх/);
});

test('короткий выход из КР не разрешает длинные ступеньки на настенной трассе', () => {
  // Перепад после выхода меньше 100 мм считается ступенькой, если сам выход длиннее 50 мм.
  defect('routes-20', ({ cables }) => {
    Object.assign(record(cables, 'c40').o, { z: 3200, sourceLead: [-100, 0] });
  }, /✗ ступеньки по высоте между горизонталями/);
});

test('колонка разделённой стопки не пересекает спуск к соседнему споту', () => {
  // Сдвиг питания розеток кухни на три полосы попадает на ось спуска к споту HS6.
  defect('stacks', ({ stacks }) => {
    Object.assign(record(stacks, 'st14'), { columnShift: 3, columnRun: [1, 5450, 3260] });
  }, /Вводы разделённых стопок/, /QF20 b20_hs→b20_k \/ QF21 HS5→HS6/);
});

test('магистраль антресоли кухни идёт к технике без колена', () => {
  // Прежняя раскладка: ход +3050 на боковой грани балки, ниже ГКЛ кухни, отдельный подъём к гостиной.
  defect('kitchen', ({ nodes, edges }) => {
    for (const id of ['KC0', 'KC1', 'KC2', 'KC3', 'KC4']) record(nodes, id).p[2] = 3050;
    nodes.push({ id: 'KCU', p: [3455, 6420, 3260] });
    edges.push({ id: 'badLift', a: 'KC0', b: 'KCU', o: { tan: [0, 1] } });
    record(edges, 'ed26').a = 'KCU';
  }, /Стопка антресоли должна идти по потолку/);
  defect('kitchen', ({ edges }) => {
    delete record(edges, 'ed23').o.laneShift;
  }, /Колено на антресоли: QF13 PANEL→K_P/);
  // Возвращаем спуск холодильника к стене на одну полосу, сохраняя вынос магистрали.
  const model = calculate(original);
  const fridge = model.CAB_BY_ID.get('c78');
  const drop = fridge.segs.at(-1);
  assert.equal(drop.ax, 2);
  drop.run.off.get(fridge.id)[0] -= fridge.segs.at(-2).e.o.laneShift[0];
  expectFailure('kitchen', model, /Колено перед спуском к технике: QF4 PANEL→K_H/);
});

test('спуск в воздухе, точка без стены и спуск внутри колонны обнаруживаются', () => {
  defect('verticals', ({ items }) => {
    record(items, 's20_TV1a').wp[0] = 2850;
  }, /Вертикаль не у стены: QF20 b20_k→s20_TV1a — этаж 1, x2850 y3295/);
  defect('verticals', ({ items }) => {
    Object.assign(record(items, 'RB'), { p: [7660, 2866, 100], f: 'N' });
  }, /Вертикаль не у стены: QF26 PANEL→RB — этаж 1, x7660 y2866/);
  defect('verticals', ({ nodes }) => {
    for (const id of ['KFs2', 'KFw']) record(nodes, id).p[0] = 3300;
  }, /Вертикаль не у стены: QF34 b34_k→K_F4 — этаж 1, x3300 y7000/);
});

test('потолочная КР не возвращается на стену, а её отвод не пересекает магистраль', () => {
  defect('boxes', ({ items }) => {
    Object.assign(record(items, 'b20_L2'), { p: [0, 4825, 2970], f: 'E' });
  }, /КР b20_L2 должна стоять на потолке/);
  // Без второго слоя отвод к СВЧ идёт на отметке магистрали антресоли и пересекает её колонки.
  defect('boxes', ({ cables }) => {
    delete record(cables, 'c82').o.z;
  }, /Отводы потолочных КР задевают соседей[\s\S]*b33→K_M/);
  // Без approachZ отвод к выключателю у двери перестраивает полосы по всему ходу x5680.
  defect('boxes', ({ items }) => {
    delete record(items, 'SW_H').approachZ;
  }, /Отводы потолочных КР задевают соседей[\s\S]*b20_h→s20_hall/);
  // Дальний отвод к выключателю у входа должен лежать выше раннего спуска к бра.
  defect('boxes', ({ stacks }) => {
    record(stacks, 'st17').cabs.reverse();
  }, /QF21 b21_HEp→PB \/ QF21 b21_HE→SW_E1/);
});

test('потолочная КР стоит в стороне от трассы: чужой кабель в корпусе обнаруживается', () => {
  // На оси ветки вдоль балки сквозь корпус идёт колонка выключателей от соседней КР.
  defect('boxes', ({ items }) => {
    record(items, 'b23').p[0] = 3780;
  }, /Сквозь корпус КР проходят чужие кабели[\s\S]*b23 \(КР подсветки лестницы\): QF21 b21_Pa→SW_P1/);
});

test('КР не переполняется: лишний кабель в коробке обнаруживается', () => {
  // Вторая линия от КР розеток гостиной: пять кабелей с жилами 2,5–4 мм² при вместимости четыре.
  defect('boxes', ({ cables }) => {
    cables.push({ id: 'extraLiving', g: 'QF20', from: 'b20_k', to: 's20_L1', mode: 'g' });
  }, /В КР больше кабелей, чем в ней можно опрессовать[\s\S]*b20_k \([^)]*\): 5 кабелей при вместимости 4/);
});

test('попарный аудит первого этажа ловит контакт, которого не видят остальные проверки', () => {
  // Ввод b21_h → b21_HE на +3238 пересекает три поперечных кабеля щита у узла HW.
  // Ввод в коробку не входит в цели HS5, K1 и правила потолочных КР: падает только аудит.
  const result = run(fixture('ввод КР прихожей на отметке поперечных кабелей', variant(({ stacks }) => {
    record(stacks, 'st18').heightBase = -1;
  })));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Первый этаж: попарный аудит контактов/);
  assert.match(result.output, /QF21 b21_h→b21_HE \/ QF22 PANEL→C3/);
  assert.match(result.output, /Итог: 14 из 15 проверок пройдено/);
});

test('план монтажа не меняет схему и не теряет кабели', () => {
  // Повреждаем построение плана, сохраняя реальный алгоритм и проверку схемы до и после вызова.
  const mutated = calculate(original);
  const build = mutated.buildMontage;
  mutated.buildMontage = model => {
    model.CAB_BY_ID.get('c0').len += 1;
    return build(model);
  };
  expectFailure('montage', mutated, /Построение плана изменило схему/);
  const lost = calculate(original);
  lost.buildMontage = model => {
    const plan = build(model);
    plan.steps.pop();
    return plan;
  };
  expectFailure('montage', lost, /Кабель не попал в план/);
});

test('при провале этап называет причину правила и существующий документ области', () => {
  const checks = createChecks(calculate(original), { browser: true });
  assert.equal(checks.length, 16);
  for (const { id, doc, why } of checks) {
    assert.ok(why?.trim(), 'Нет причины правила ' + id);
    assert.ok(doc && fs.existsSync(path.join(ROOT, doc)), 'Нет документа у этапа ' + id + ' — ' + doc);
  }
  const result = run(fixture('подсказка при провале', variant(lowerHS5)));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Зачем правило: Отвод b21_HE → HS5/);
  assert.match(result.output, /Перед исправлением прочитать: docs\/areas\/floor1\.md/);
});

test('сечения: тонкий кабель в пучке и розеточная линия с автоматом больше 16 А обнаруживаются', () => {
  // Возвращаем сечение питания фартука к 3×2,5 уже после автоматического подбора.
  const thin = calculate(original);
  const cable = thin.CAB_BY_ID.get('c86');
  cable.s = 2.5;
  cable.type = cable.cores + '×' + thin.fmtS(cable.s);
  expectFailure('sections', thin, /QF34 PANEL→b34_k: 3×2,5 при B16 держит 12,3 А < 16 А/);
  defect('sections', ({ groups }) => {
    record(groups, 'QF34').b = 'C25';
  }, /K_F2: розетка на линии C25 больше 16 А/);
});
