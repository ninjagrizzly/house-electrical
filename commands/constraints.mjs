import api from '../engine/data.js';
import {isDeepStrictEqual} from 'node:util';

export function constraints(data) {
  const rules = [];
  // Проверяем действующее значение после параметрических привязок.
  // В архиве набор параметров проверило ядро соответствующей версии.
  // Для условий нужна только подстановка ссылок, без требования новой схемы.
  if (data?.parameters && data.constraints?.length && Object.values(data).some(rows => rows.some(r => r.bind)))
    data = api.resolveBindings(data);
  const ops = {
    eq: isDeepStrictEqual,
    ne: (x,y) => !isDeepStrictEqual(x,y),
    min: (x,y) => Number.isFinite(x) && Number.isFinite(y) && x >= y,
    max: (x,y) => Number.isFinite(x) && Number.isFinite(y) && x <= y,
    in: (x,y) => Array.isArray(y) && y.some(v => isDeepStrictEqual(x,v)),
  };
  const seen = new Set();
  for (const r of data?.constraints ?? []) {
    const [key,id,rest] = String(r.target).split(':');
    const record = Object.hasOwn(data,key) && data[key].find(x => x.id === id);
    if (!record || rest !== undefined || !r.field || !r.reason || !r.id || seen.has(r.id)
      || !Object.hasOwn(ops,r.op) || !Object.hasOwn(r,'value') || !['hard','soft'].includes(r.level))
      throw new Error('Некорректное ограничение ' + r.id + ' → ' + r.target);
    seen.add(r.id);
    const value = r.field.split('.').reduce((row,k) => row != null && Object.hasOwn(row,k) ? row[k] : undefined,record);
    if (value === undefined) throw new Error('Нет поля ' + r.target + '.' + r.field);
    rules.push({...r,actual:value,ok:ops[r.op](value,r.value)});
  }
  return rules;
}
