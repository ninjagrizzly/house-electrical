// Интеграция общего запуска: обязательные этапы, сбор ошибок и передача выбранной модели.
// node --test tools/check-runner.test.mjs
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, readModel } from './model.mjs';

const runner = path.join(ROOT, 'проверка-трасс.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'route-checks-'));
after(() => fs.rmSync(temp, { recursive: true, force: true }));
const html = readModel();
const run = (...args) => {
  const result = spawnSync(process.execPath, [runner, ...args], { cwd: temp, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { status: result.status, output: result.stdout + result.stderr };
};
function fixture(name, changes = []) {
  let content = html;
  for (const [from, to] of changes) {
    assert.equal(content.split(from).length - 1, 1, `Неоднозначная правка фикстуры: ${from}`);
    content = content.replace(from, to);
  }
  const file = path.join(temp, name + '.html');
  fs.writeFileSync(file, content);
  return file;
}

test('одна команда из другой папки запускает все расчётные проверки', () => {
  const result = run();
  assert.equal(result.status, 0, result.output);
  for (const spacing of [0, 10, 20, 40]) assert.ok(result.output.includes(`✓ Маршруты, разнос ${spacing} мм`), result.output);
  for (const stage of ['Кухонная стопка', 'Состав, нагрузки', 'Коллизии отвода HS5', 'Коллизии K1', 'Второй этаж и стояк', 'Назначение КР', 'Первый этаж: пол только к острову', 'Первый этаж: попарный аудит контактов', 'Подъёмы и спуски вдоль стен', 'Сечения и нагрев', 'План монтажа']) assert.ok(result.output.includes(`✓ ${stage}`), result.output);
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
  const source = fixture('коллизии HS5 и K1', [
    ["['QF21','b21_HE','HS5','c',{z:3338,sourceBase:[17,0]}]", "['QF21','b21_HE','HS5','c',{z:3215,sourceBase:[17,0]}]"],
    ['fanSide:[0,-1]', 'fanSide:null'],
  ]);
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
  const source = fixture('разорванный проход K1', [
    ["['K1b','K1c',{sleeve:1,wall:'Узел K1: гильзы под балкой'}],", ''],
  ]);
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
  for (const spacing of ['NaN', '-1', '42', '']) assert.equal(run(fixture('верная модель'), spacing).status, 2);
  assert.equal(run('--unknown').status, 2);
  assert.equal(run(path.join(temp, 'отсутствующий файл.html')).status, 1);
});

test('первый этаж: возврат пола, спуск в балке и пересечение потолочных ходов обнаруживаются', () => {
  const anchor = 'const sub=(a,b)=>';
  const floor = `
NODES.BAD_FLOOR0=[2920,5900,-110];NODES.BAD_FLOOR1=[2920,3000,-110];
EDGES.push(['TVbase','BAD_FLOOR0'],['BAD_FLOOR0','BAD_FLOOR1',{floor:1}]);
ITEMS.find(it=>it.id==='s20_TV1a').at=['BAD_FLOOR0','BAD_FLOOR1'];
`;
  const cases = [
    ['возврат ТВ в пол', [[anchor, floor + anchor]], /Пол вне острова: QF20 b20_k→s20_TV1a/],
    ['спуск ТВ через балку', [['wp:[3430,3295]', 'wp:[3455,3295]']], /оболочка заходит в балку/],
    // Ход питания ТВ гостиной на общей +3260 вместо +3200 ложится на пучок гостиной у балки, а не проходит под ним.
    // Прежний сценарий «колонка вдоль балки на отметках стопки проходных» снят: с 2026-12-01 по ветке идёт только колонка.
    ['пересечение потолочных ходов', [[
      'TVbase:[2920,5900,3200],TV1:[3430,5900,3200],TV2:[3430,3000,3200]',
      'TVbase:[2920,5900,3260],TV1:[3430,5900,3260],TV2:[3430,3000,3260]',
    ]], /Первый этаж, разнос \d+:\n[^\n]*QF20 b20_k→s20_TV1/],
  ];
  for (const [name, changes, error] of cases) {
    const result = run(fixture(name, changes));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /✗ Первый этаж: пол только к острову и потолочные спуски/);
    assert.match(result.output, error);
  }
});

test('колонка у балки и питание КР холла: плоский ряд, вторая полоса, угол K1, полосы и отметки обнаруживаются', () => {
  const flat = run(fixture('верхний ход у балки без стопки', [['maxZ:3400,fanAt:', 'maxZ:3000,fanAt:']]));
  assert.equal(flat.status, 1, flat.output);
  assert.match(flat.output, /✗ Состав, нагрузки и зазоры всех стопок/);
  // У дальнего STL после переноса КР на потолок нет нижнего хода: без верхней стопки он вообще не идёт с соседями.
  assert.match(flat.output, /QF23 b23→STL.*(?:должны идти одной полосой|должен идти выше|нет совместного горизонтального хода)/);
  // Прежний сценарий «два ввода на одной Y» снят: КР холла на потолке, вводов внутри стены и вертикалей у коробок больше нет.
  // Колонка во второй полосе ветки отходит от грани балки.
  const lane = run(fixture('колонка вдоль балки во второй полосе', [
    ["heightBase:-7,laneAt:[[1,3780,3260,0]],order:'listed',", "heightBase:-7,laneAt:[[1,3780,3260,1]],order:'listed',"],
  ]));
  assert.equal(lane.status, 1, lane.output);
  assert.match(lane.output, /✗ Состав, нагрузки и зазоры всех стопок/);
  assert.match(lane.output, /Колонка вдоль балки должна идти в первой полосе/);
  // Прежний ход питания по магистрали у стены и вдоль балки за спуск K1: кабель ложится под опускаемый пучок.
  const corner = run(fixture('питание КР холла через угол спуска K1', [
    ['HBa:[3780,5870,3260],', 'HBj:[3780,6420,3260],HBa:[3780,5870,3260],'],
    ["  ['HBa','HB1'],['HB1','HB2'],", "  ['H3','HBj'],['HBj','HBa'],['HBa','HB1'],['HB1','HB2'],"],
    ["  ['QF21','b21_h','b21_P','g'],", "  ['QF21','b21_h','b21_P','g',{via:'HBj'}],"],
  ]));
  assert.equal(corner.status, 1, corner.output);
  assert.match(corner.output, /✗ Коллизии K1 и антресоли в 3D/);
  assert.match(corner.output, /Над спуском K1 вдоль балки идут чужие кабели[^\n]*\nQF21 b21_h→b21_P/);
  // Кабель к K1, закреплённый на y5440 южнее колонок питания, у H1 проходит под ними. До 2026-12-11 так ложились
  // кабели к K1 без laneAt у колонок; теперь кабели в холле лежат в порядке ухода за K1 и сами встают севернее.
  const order = run(fixture('питание розеток кухни южнее колонок питания КР холла', [
    ['["Питание розеток и роутера кухни",[4,5],6,{"dz":11}]', '["Питание розеток и роутера кухни",[4,5],6,{"dz":11,"laneAt":[[0,5440,3260,1]]}]'],
  ]));
  assert.equal(order.status, 1, order.output);
  assert.match(order.output, /✗ Состав, нагрузки и зазоры всех стопок/);
  assert.match(order.output, /Колонки питания КР холла должны лежать на y5440 южнее кабелей к K1/);
  // Межэтажный проходной на прежней +3326 пересекает ноги веера щита на отметке силовых кухни.
  const level = run(fixture('межэтажный проходной на прежней отметке', [
    [" 'Холл и котельная: свет, проходные, лестница и питание котла':77,", " 'Холл и котельная: свет, проходные, лестница и питание котла':66,"],
  ]));
  assert.equal(level.status, 1, level.output);
  assert.match(level.output, /✗ Второй этаж и стояк в 3D/);
  assert.match(level.output, /QF21 b21_P→U_Hs[^\n]*\/ QF32 PANEL→K_D/);
});


test('второй этаж обнаруживает спуск через окно и коллизии в котельной под стояком', () => {
  const window = run(fixture('спуск в оконном проёме', [["['C3',[0,1950]]", "['C3',[0,2620]]"]]));
  assert.equal(window.status, 1, window.output);
  assert.match(window.output, /✗ Второй этаж и стояк в 3D/);
  assert.match(window.output, /оконный проём/);
  const riser = run(fixture('старый отвод котла под стояком', [["['QF3','b3','Q1','w',{z:3190}]", "['QF3','b3','Q1','w',{z:3260}]"]]));
  assert.equal(riser.status, 1, riser.output);
  assert.match(riser.output, /✗ Второй этаж и стояк в 3D/);
  assert.match(riser.output, /QF3/);
});

test('драйвер ванной нельзя вернуть в мокрую зону', () => {
  const result = run(fixture('драйвер в ванной', [['V:[4800+i*160,5100+i*150]', 'V:[3300,4500+i*150]']]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Второй этаж и стояк в 3D/);
  assert.match(result.output, /сухом холле/);
});


test('повторение id светильника не подменяет точку молча', () => {
  const result = run(fixture('дублированный id', [["uItem('HROT1','lamp'", "uItem('HL1','lamp'"]]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Повторяющийся id точки: U_HL1/);
});

test('привязка ТВ-блока берётся по точке на стене, проход в детскую — над перемычкой', () => {
  const tv=run(fixture('ТВ по вынесенному значку', [["'B4','QF30',3625,9100,900,'N'", "'B4','QF30',3475,8350,900,'W'"]]));
  assert.equal(tv.status,1,tv.output);
  assert.match(tv.output,/B4: нарушена привязка блока/);
  // Питание КР света детской с 2026-12-11 переходит стену своим ходом по y3450 (U_CQa → U_CQb): опускаем его в перемычку.
  const wall=run(fixture('проход внутри перемычки', [[
    'U_CQa:[3950,3450,F2+3040],U_CQb:[3400,3450,F2+3040]',
    'U_CQa:[3950,3450,F2+2990],U_CQb:[3400,3450,F2+2990]',
  ]]));
  assert.equal(wall.status,1,wall.output);
  assert.match(wall.output,/пересекает несущую стену/);
});

test('лишние КР с одним входом и выходом обнаруживаются на обоих этажах', () => {
  // Лишняя КР детского санузла на x4600: на прежнем x4800 её ввод задевал кабель к коробке драйверов ванной (2026-12-11).
  const anchor = 'const IT=new Map(ITEMS.map(i=>[i.id,i]));';
  const restore = `
uBox('M10','QF10',4600,6000,['U_MD0','U_MD1']);
LINKS.find(l=>l[1]==='U_V10'&&l[2]==='U_M1')[1]='U_M10';
LINKS.push(['QF10','U_V10','U_M10','c']);
for(const st of STACKS)for(const c of st.cabs)if(c[1]==='U_V10'&&c[2]==='U_M1')c[1]='U_M10';
ITEMS.push({id:'b20_pr',k:'box',g:'QF20',p:[5640,7826,3010],f:'N',at:['P1','P2'],lbl:'КР прихожая'});
LINKS.find(l=>l[1]==='b20_h'&&l[2]==='s20_pr')[2]='b20_pr';
LINKS.push(['QF20','b20_pr','s20_pr','w']);
for(const st of STACKS)for(const c of st.cabs)if(c[1]==='b20_h'&&c[2]==='s20_pr')c[2]='b20_pr';
`;
  const result = run(fixture('коробки без разветвления', [[anchor, restore + anchor]]));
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
  const elbow=run(fixture('КР ванной в стороне от магистрали', [["uBox('V10','QF10',4100,5700", "uBox('V10','QF10',4500,5700"]]));
  assert.equal(elbow.status,1,elbow.output);
  assert.match(elbow.output,/боковое колено у входа в КР ванной/);
  const flat=run(fixture('розетки ванной без стопки', [["cabs:[['QF10','U_V10','U_V1'],['QF10','U_V10','U_V2']]", 'cabs:[]']]));
  assert.equal(flat.status,1,flat.output);
  assert.match(flat.output,/✗ Состав, нагрузки и зазоры всех стопок/);
  assert.match(flat.output,/U_V10→U_V1.*(?:должны идти одной полосой|должен идти выше)/);
  const fan=run(fixture('стопка ванной без веера', [["fanAt:'upper',columnShift:3", 'fanAt:null,columnShift:3']]));
  assert.equal(fan.status,1,fan.output);
  assert.match(fan.output,/✗ Второй этаж и стояк в 3D/);
  assert.match(fan.output,/U_V10→U_V1 \/ QF10 U_V10→U_V2/);
});

test('комнатный пучок второго этажа нельзя вернуть в плоский ряд', () => {
  const result=run(fixture('плоский ряд детской', [[
    "uLocalStack('Детская: ТВ и рабочий стол',", "false&&uLocalStack('Детская: ТВ и рабочий стол',",
  ]]));
  assert.equal(result.status,1,result.output);
  assert.match(result.output,/✗ Состав, нагрузки и зазоры всех стопок/);
  assert.match(result.output,/QF27 U_C27→U_C2/);
});

test('два кабеля проходного выбираются по ряду, без молчаливой подмены первым', () => {
  const result=run(fixture('проходной без уточнения ряда', [[
    "['QF31','U_B31','U_Bs','проходной, ряд 2']", "['QF31','U_B31','U_Bs']",
  ]]));
  assert.equal(result.status,1,result.output);
  assert.match(result.output,/Неоднозначный кабель QF31 U_B31→U_Bs/);
});

test('запись в STACKS без общего горизонтального хода не считается стопкой', () => {
  const result=run(fixture('фиктивная стопка терморегуляторов', [[
    "LINKS.push([g,'U_'+r+'TP','U_'+r+tail,'c']);", "LINKS.push([g,'U_'+r+'TP','U_'+r+tail,'c',{yfirst:r==='M'?1:0}]);",
  ]]));
  assert.equal(result.status,1,result.output);
  assert.match(result.output,/TPM U_MTP→U_MTf: в стопке нет совместного горизонтального хода/);
});

test('мастер-блок: нет двери из холла, есть стеклянная перегородка; восточный санузел детский', () => {
  const cases=[
    ['возврат двери в ванную из холла', "['in',3475,5000,3755,5900,0,3000]", "['in',3475,5000,3755,5900,2300,3000]", /Лишний проход из холла/],
    ['непрозрачная перегородка ванной', "['glass',0,6085,2675,6105,0,2850]", "['in',0,6085,2675,6105,0,2850]", /стеклянная перегородка/],
    ['неверное назначение детского санузла', "M:'Детский санузел'", "M:'Мастер-санузел'", /U_M1: неверное назначение комнаты/],
  ];
  for(const [name,from,to,error] of cases){const result=run(fixture(name,[[from,to]]));
    assert.equal(result.status,1,result.output);assert.match(result.output,/✗ Второй этаж и стояк в 3D/);assert.match(result.output,error);
  }
});

test('вместо перегородки лестницы — стекло, выключатель на стене с ТВ, подвод снаружи балки', () => {
  const cases=[
    ['возврат перегородки лестницы', "['glass',3755,2896,7835,2916,0,1100]", "['gkl',3755,2866,7835,2946,0,3350]", /снесённая перегородка лестницы/],
    ['выключатель в воздухе', "p:[3605,2866,900],wp:[3605,2841]", "p:[3830,2866,900],wp:[3605,2841]", /Выключатель столовой должен стоять на торце стены с ТВ/],
    ['подвод выключателя внутри балки', "cores:4,z:2800,sourceLead:[-50,0]", "cores:4,z:3240,sourceLead:[-50,0]", /оболочка заходит в балку/],
    ['пересечение подвеса столовой', "['QF21','b21_D','DP','c',{z:3226}]", "['QF21','b21_D','DP','c',{z:3215}]", /Перенос КР столовой/],
  ];
  for(const [name,from,to,error] of cases){const result=run(fixture(name,[[from,to]]));
    assert.equal(result.status,1,result.output);assert.match(result.output,/✗ Первый этаж/);assert.match(result.output,error);
  }
});

test('нижний кабель стопки сохраняет монтажный запас над потолком', () => {
  const block=/uLocalStack\('Ванная мастер-блока: драйверы и питание детского санузла',\[[\s\S]*?\],11,0\);/.exec(html)?.[0];
  assert.ok(block,'Не найден проверяемый пучок драйверов ванной');
  const result=run(fixture('недостаточный зазор над потолком', [[block,block.replace('],11,0);','],0,0);')]]));
  assert.equal(result.status,1,result.output);
  assert.match(result.output,/монтажный зазор над потолком 1\.5 мм/);
});


test('монтажный лимит — четыре кабеля, смешанная стопка требует причины', () => {
  const anchor = 'const sub=(a,b)=>';
  const cases = [
    ['пять в стопке', 'STACKS[0].cabs.push(...STACKS[1].cabs);', /5 кабелей в стопке вместо не более четырёх/],
    ['смешанная без причины', 'delete STACKS.find(s=>s.mixedReason).mixedReason;', /смешанная стопка требует причины/],
  ];
  for (const [name, code, error] of cases) {
    const result = run(fixture(name, [[anchor, code + '\n' + anchor]]));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /✗ Состав, нагрузки и зазоры всех стопок/);
    assert.match(result.output, error);
  }
});

test('неявная колонка из пяти кабелей тоже обнаруживается', () => {
  const anchor = 'const sub=(a,b)=>';
  // Два ввода розеток стояка сдвигаются в колонку кондиционера, бризера и детской: пять кабелей без записи в STACKS.
  const merge = "Object.assign(STACKS.find(s=>s.n==='Вводы розеток коридора и санузлов'),{columnShift:4});";
  const result = run(fixture('пять вводов стояка в одной колонке', [[anchor, merge + '\n' + anchor]]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Фактическая колонка.*5 кабелей вместо четырёх/);
});

test('короткий выход из КР не разрешает длинные ступеньки на настенной трассе', () => {
  const result = run(fixture('длинный выход перед сменой высоты', [[
    "['QF21','b21_D','SW_D','w',{cores:4,z:2800,sourceLead:[-50,0]}]",
    // Перепад после выхода меньше 100 мм: считается ступенькой, если сам выход длиннее 50 мм.
    "['QF21','b21_D','SW_D','w',{cores:4,z:3200,sourceLead:[-100,0]}]",
  ]]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ ступеньки по высоте между горизонталями/);
});


test('колонка разделённой стопки не пересекает спуск к соседнему споту', () => {
  const cases = [
    // Колонка питания розеток кухни, сдвинутая на три полосы от своей, встаёт на ось спуска к споту HS6
    // (с 2026-12-12 питание K1 идёт от КР b20_hs у ввода, его полоса на ходе x5450 на одну ближе к оси).
    ['питание розеток кухни над спотом холла', '["Питание розеток и роутера кухни",[4,5],6,{"dz":11}]',
      '["Питание розеток и роутера кухни",[4,5],6,{"dz":11,"columnShift":3,"columnRun":[1,5450,3260]}]', /QF20 b20_hs→b20_k \/ QF21 HS5→HS6/],
  ];
  // Прежние случаи «старый порт столовой» и «старый вход LS5» сняты: КР холла на потолке, вертикальных портов у них нет.
  for (const [name, from, to, error] of cases) {
    const result = run(fixture(name, [[from, to]]));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /Вводы разделённых стопок/);
    assert.match(result.output, error);
  }
});

test('магистраль антресоли кухни идёт к технике без колена', () => {
  const cases = [
    // Прежняя раскладка 2026-11-28: ход +3050 на боковой грани балки, ниже ГКЛ кухни, и отдельный подъём к гостиной.
    ['магистраль антресоли на грани балки', [
      ['KC0:[3455,6420,3260],KC1:[3455,8300,3260]', 'KC0:[3455,6420,3050],KCU:[3455,6420,3260],KC1:[3455,8300,3050]'],
      ['KC2:[3455,9100,3260],KC3:[2950,9100,3260],KC4:[800,9100,3260]', 'KC2:[3455,9100,3050],KC3:[2950,9100,3050],KC4:[800,9100,3050]'],
      ["['KC3','KC4'],['KC0','L0']", "['KC3','KC4'],['KC0','KCU',{tan:[0,1]}],['KCU','L0']"],
    ], /Стопка антресоли должна идти по потолку/],
    ['вынос антресоли только до коробок', [["['KC1','KC2',{laneShift:[-1,0,0]}]", "['KC1','KC2']"]], /Колено на антресоли: QF13 PANEL→K_P/],
    ['спуск к технике возвращён к стене', [['if(q.e&&q.e.o.stub&&q.e.o.laneShift', 'if(q.e&&q.e.o.laneShift']], /Колено перед спуском к технике: QF4 PANEL→K_H/],
  ];
  for (const [name, changes, error] of cases) {
    const result = run(fixture(name, changes));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /✗ Кухонная стопка QF13 → QF34 → QF4/);
    assert.match(result.output, error);
  }
});

test('спуск в воздухе, точка без стены и спуск внутри колонны обнаруживаются', () => {
  const cases = [
    ['спуск к розетке ТВ в стороне от стены', [['wp:[3430,3295]', 'wp:[2850,3295]']],
      /Вертикаль не у стены: QF20 b20_k→s20_TV1a — этаж 1, x2850 y3295/],
    ['станция робота на снесённой перегородке', [["{id:'RB',k:'out',g:'QF26',p:[7835,2750,100],f:'W'", "{id:'RB',k:'out',g:'QF26',p:[7660,2866,100],f:'N'"]],
      /Вертикаль не у стены: QF26 PANEL→RB — этаж 1, x7660 y2866/],
    ['спуск к острову внутри колонны шкафов', [['KFs2:[3455,7000,-110],KFn:[1215,7000,-110],KFa:[3200,7000,3200],KFw:[3455,7000,3200],',
      'KFs2:[3300,7000,-110],KFn:[1215,7000,-110],KFa:[3200,7000,3200],KFw:[3300,7000,3200],']],
      /Вертикаль не у стены: QF34 b34_k→K_F4 — этаж 1, x3300 y7000/],
  ];
  for (const [name, changes, error] of cases) {
    const result = run(fixture(name, changes));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /✗ Подъёмы и спуски вдоль стен/);
    assert.match(result.output, error);
  }
});

test('потолочная КР не возвращается на стену, а её отвод не пересекает магистраль', () => {
  const cases = [
    ['КР у дивана снова на стене', "{id:'b20_L2',k:'box',g:'QF20',p:[450,4825,3260],f:'D',", "{id:'b20_L2',k:'box',g:'QF20',p:[0,4825,2970],f:'E',",
      /КР b20_L2 должна стоять на потолке/],
    // Без второго слоя отвод к СВЧ идёт от КР к стене на отметке магистрали антресоли и пересекает её колонки.
    ['отвод к СВЧ на отметке магистрали', "['QF33','b33','K_M','w',{z:3200}]", "['QF33','b33','K_M','w']",
      /Отводы потолочных КР задевают соседей[\s\S]*b33→K_M/],
    // Выключатель под самой КР у двери прихожей: без approachZ отвод к нему встаёт в полосы хода x5680 у стены котельной,
    // и полосы перестраиваются по всему ходу — спуски к розетке холла и выключателю котельной у ввода задевают
    // соседей (до 2026-12-12 отвод проходил сквозь колонки трассы в прихожую).
    ['спуск к выключателю у двери на отметке трассы', "f:'N',at:['HW','HE'],approachZ:3200,", "f:'N',at:['HW','HE'],",
      /Отводы потолочных КР задевают соседей[\s\S]*b20_h→s20_hall/],
    // Дальний отвод к выключателю у входа должен лежать выше раннего спуска к бра.
    ['ранний спуск к бра над дальним отводом', '["Дальние отводы света прихожей",[1,0],-1,', '["Дальние отводы света прихожей",[0,1],-1,',
      /QF21 b21_HEp→PB \/ QF21 b21_HE→SW_E1/],
  ];
  for (const [name, from, to, error] of cases) {
    const result = run(fixture(name, [[from, to]]));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /✗ Назначение КР на обоих этажах/);
    assert.match(result.output, error);
  }
});

test('потолочная КР стоит в стороне от трассы: чужой кабель в корпусе обнаруживается', () => {
  // КР подсветки лестницы на оси ветки вдоль балки: сквозь корпус идёт колонка выключателей от соседней КР b21_P.
  const onAxis = run(fixture('КР на оси ветки вдоль балки', [
    ["p:[3860,5700,3260],f:'D',at:['HBa','HB1'],", "p:[3780,5700,3260],f:'D',at:['HBa','HB1'],"],
  ]));
  assert.equal(onAxis.status, 1, onAxis.output);
  assert.match(onAxis.output, /✗ Назначение КР на обоих этажах/);
  assert.match(onAxis.output, /Сквозь корпус КР проходят чужие кабели[\s\S]*b23 \(КР подсветки лестницы\): QF21 b21_Pa→SW_P1/);
});

test('КР не переполняется: лишний кабель в коробке обнаруживается', () => {
  // Вторая линия от КР розеток гостиной: пять кабелей с жилами 2,5–4 мм² при вместимости четыре.
  const anchor = 'const IT=new Map(ITEMS.map(i=>[i.id,i]));';
  const extra = "LINKS.push(['QF20','b20_k','s20_L1','g']);";
  const result = run(fixture('пятый кабель в КР розеток', [[anchor, extra + '\n' + anchor]]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Назначение КР на обоих этажах/);
  assert.match(result.output, /В КР больше кабелей, чем в ней можно опрессовать[\s\S]*b20_k \([^)]*\): 5 кабелей при вместимости 4/);
});

test('попарный аудит первого этажа ловит контакт, которого не видят остальные проверки', () => {
  // Ввод b21_h → b21_HE на +3238 пересекает три поперечных кабеля щита на той же отметке у узла HW.
  // Ввод в коробку не входит в цели HS5, K1 и правила потолочных КР: падает только аудит.
  const result = run(fixture('ввод КР прихожей на отметке поперечных кабелей', [[
    '["Управление и местный свет прихожей",[2,3],-2,{', '["Управление и местный свет прихожей",[2,3],-1,{',
  ]]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Первый этаж: попарный аудит контактов/);
  assert.match(result.output, /QF21 b21_h→b21_HE \/ QF22 PANEL→C3/);
  assert.match(result.output, /Итог: 14 из 15 проверок пройдено/);
});

test('план монтажа не меняет схему и не теряет кабели', () => {
  // План, который тайком правит длину кабеля, и план без последнего шага: оба ловит этап «План монтажа».
  const mutated = run(fixture('план меняет схему', [['  const n=CAB.length,ix=new Map(CAB.map((c,i)=>[c.id,i]));', '  CAB[0].len+=1;const n=CAB.length,ix=new Map(CAB.map((c,i)=>[c.id,i]));']]));
  assert.equal(mutated.status, 1, mutated.output);
  assert.match(mutated.output, /✗ План монтажа/);
  assert.match(mutated.output, /Построение плана изменило схему/);
  const lost = run(fixture('план без шага', [['  const steps=ord.map((v,s)=>{', '  const steps=ord.slice(0,-1).map((v,s)=>{']]));
  assert.equal(lost.status, 1, lost.output);
  assert.match(lost.output, /Кабель не попал в план/);
});

test('при провале этап называет причину правила и существующий документ области', () => {
  const docs = [...fs.readFileSync(runner, 'utf8').matchAll(/doc: '([^']+)'/g)].map(m => m[1]);
  assert.ok(docs.length >= 10, 'у каждого этапа реестра должен быть doc');
  for (const doc of docs) assert.ok(fs.existsSync(path.join(ROOT, doc)), `нет документа ${doc}`);
  const result = run(fixture('подсказка при провале', [["['QF21','b21_HE','HS5','c',{z:3338,sourceBase:[17,0]}]", "['QF21','b21_HE','HS5','c',{z:3215,sourceBase:[17,0]}]"]]));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Зачем правило: Отвод b21_HE → HS5/);
  assert.match(result.output, /Перед исправлением прочитать: docs\/areas\/floor1\.md/);
});

test('сечения: тонкий кабель в пучке и розеточная линия с автоматом больше 16 А обнаруживаются', () => {
  // Питание розеток фартука возвращено на 3×2,5: над щитом в коробе 17 нагруженных цепей, B16 его не защищает.
  const thin = run(fixture('тонкое питание фартука', [[
    'const UPSIZED=CAB.filter(c=>c.size&&c.s>c.s0);',
    "setSection(CAB.find(c=>c.g==='QF34'&&c.from==='PANEL'),2.5);\nconst UPSIZED=CAB.filter(c=>c.size&&c.s>c.s0);",
  ]]));
  assert.equal(thin.status, 1, thin.output);
  assert.match(thin.output, /✗ Сечения и нагрев/);
  assert.match(thin.output, /QF34 PANEL→b34_k: 3×2,5 при B16 держит 12,3 А < 16 А/);
  // Автомат «под толстый кабель»: розетки рассчитаны на 16 А, контакты перегреются раньше, чем сработает защита.
  const breaker = run(fixture('фартук на C25', [["QF34:{n:'Розетки фартука и острова',s:2.5,k:'power',b:'B16'", "QF34:{n:'Розетки фартука и острова',s:2.5,k:'power',b:'C25'"]]));
  assert.equal(breaker.status, 1, breaker.output);
  assert.match(breaker.output, /✗ Сечения и нагрев/);
  assert.match(breaker.output, /K_F2: розетка на линии C25 больше 16 А/);
});
