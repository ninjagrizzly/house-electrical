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
  for (const stage of ['Кухонная стопка', 'Состав, нагрузки', 'Коллизии отвода HS5', 'Коллизии K1']) assert.ok(result.output.includes(`✓ ${stage}`), result.output);
  assert.match(result.output, /Итог: 8 из 8 проверок пройдено/);
  assert.match(result.output, /--browser/);
});

test('путь с пробелами и явный нулевой разнос передаются без подмены на 20 мм', () => {
  const result = run(fixture('модель с пробелами'), '0');
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /✓ Маршруты, разнос 0 мм/);
  assert.doesNotMatch(result.output, /Маршруты, разнос 20 мм/);
  assert.match(result.output, /Итог: 5 из 5 проверок пройдено/);
});

test('реальные регрессии HS5 и K1 дают общий код 1 и обе ошибки в итоговом отчёте', () => {
  const source = fixture('коллизии HS5 и K1', [
    ["['QF21','b21_HE','HS5','c',{z:3280}]", "['QF21','b21_HE','HS5','c',{z:3215}]"],
    ['fanSide:[0,-1]', 'fanSide:null'],
  ]);
  const result = run(source);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Коллизии отвода HS5 в 3D/);
  assert.match(result.output, /✗ Коллизии K1 и антресоли в 3D/);
  assert.match(result.output, /Итог: 6 из 8 проверок пройдено/);
});

test('ошибка общей геометрии тоже влияет на общий код выхода', () => {
  const source = fixture('разорванный проход K1', [
    ["['K1b','K1c',{sleeve:1,wall:'Узел K1: гильзы под балкой'}],", ''],
  ]);
  const result = run(source);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /✗ Маршруты, разнос 20 мм/);
  assert.match(result.output, /✗ кабелей с маршрутом/);
  assert.match(result.output, /Итог: \d+ из 8 проверок пройдено/);
});

test('недоступный браузер явно проваливает дополнительный этап', () => {
  const result = spawnSync(process.execPath, [runner, '--browser'], {
    cwd: temp, encoding: 'utf8', env: { ...process.env, TMPDIR: temp, CHROMIUM_EXECUTABLE_PATH: path.join(temp, 'нет-браузера') },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /✗ Навигация в браузере/);
  assert.match(result.stdout, /Итог: 8 из 9 проверок пройдено/);
});

test('неверные аргументы и недоступная модель не дают успешный результат', () => {
  for (const spacing of ['NaN', '-1', '42', '']) assert.equal(run(fixture('верная модель'), spacing).status, 2);
  assert.equal(run('--unknown').status, 2);
  assert.equal(run(path.join(temp, 'отсутствующий файл.html')).status, 1);
});
