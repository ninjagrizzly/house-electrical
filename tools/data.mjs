// В Node читаем только JSON внутри единственного вызова, не исполняя файлы модели.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MODEL_DIR = fileURLToPath(new URL('../model/', import.meta.url));

function checkPart(key, rows) {
  if (!/^[a-z][a-zA-Z0-9_]*$/.test(key) || Object.hasOwn(Object.prototype, key))
    throw new Error('Некорректное имя коллекции ' + key);
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
    throw new Error('Ожидается массив записей ' + key);
}

export function parsePart(key, text) {
  const match = /^\s*houseData\(\s*"([a-zA-Z0-9_]+)"\s*,\s*(\[[\s\S]*\])\s*\);\s*$/.exec(text);
  if (!match || match[1] !== key) throw new Error('Ожидается одна коллекция houseData в ' + key + '.js');
  const rows = JSON.parse(match[2], (k, v) => {
    if (k === '__proto__') throw new Error('Недопустимый ключ ' + k);
    return v;
  });
  checkPart(key, rows);
  return rows;
}

export function serializePart(key, rows) {
  checkPart(key, rows);
  const lines = rows.map(row => JSON.stringify(row, (k, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(key + ' ' + row.id + ': недопустимое число ' + k);
    if (k === '__proto__') throw new Error('Недопустимый ключ ' + k);
    return v;
  }).replaceAll('<', '\\u003c'));
  return 'houseData(' + JSON.stringify(key) + ', [\n' + lines.join(',\n') + '\n]);\n';
}

export function readData(dir = MODEL_DIR, {allowPending=false}={}) {
  // После обрыва между заменами файлов промежуточная модель не должна
  // использоваться для расчёта. Журнал может прочесть только восстановитель.
  function guard() {
    if (!allowPending && existsSync(join(dir,'.house','pending.json')))
      throw new Error('Запись не завершена. Если процесс остановлен, выполните node house.mjs recover');
  }
  guard();
  const data = Object.fromEntries(readdirSync(dir).filter(name => name.endsWith('.js')).sort().map(name => {
    const key = name.slice(0, -3);
    return [key, parsePart(key, readFileSync(join(dir, name), 'utf8'))];
  }));
  guard();
  return data;
}
