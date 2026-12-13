// В старом HTML номера зависели от позиции кабелей. Только там различаем
// параллельные кабели по подписи, причём неоднозначность остаётся ошибкой.
import assert from 'node:assert/strict';
import { cabKey } from './model.mjs';

export function legacyCable(M, g, from, to, label) {
  const found = M.CAB.filter(c => c.g === g && c.from === from && c.to === to && (label == null || c.o?.lbl === label));
  assert.equal(found.length, 1, `Неоднозначный кабель ${g} ${from}→${to}`);
  return found[0];
}

export function cableById(M, id) {
  const c = M.CAB_BY_ID.get(id);
  assert.ok(c && c.id === id, `Не найден кабель с ID ${id}`);
  return c;
}

// Для контрольных сечений проверяем также проектную связь. Указанный ID
// нельзя подменить соседним кабелем, даже если подписи полностью совпадают.
export function controlCable(M, id, g, from, to, legacyLabel) {
  if (!M.CAB_BY_ID) return legacyCable(M, g, from, to, legacyLabel);
  const c = cableById(M, id);
  assert.ok(c.g === g && c.from === from && c.to === to, `Кабель ${id} должен соединять ${g} ${from}→${to}`);
  return c;
}

// Проверки HS5 и K1 с базой требуют прежних связей. Когда одна из версий
// старая, сопоставление по подписи допускается только один к одному.
export function baselineCables(M, baseline) {
  const stable = M.CAB_BY_ID && baseline.CAB_BY_ID;
  const key = stable ? c => c.id : cabKey;
  const old = new Map(baseline.CAB.map(c => [key(c), c]));
  assert.equal(old.size, baseline.CAB.length, 'Неоднозначные кабели в базовой модели');
  const matched = new Map();
  for (const c of M.CAB) {
    const prev = old.get(key(c));
    assert.ok(prev && c.g === prev.g && c.from === prev.from && c.to === prev.to,
      `Новая или неоднозначная электрическая связь ${c.id} ${cabKey(c)}`);
    old.delete(key(c));
    matched.set(c.id, prev);
  }
  assert.equal(old.size, 0, 'Не все связи базовой модели сохранились');
  return matched;
}
