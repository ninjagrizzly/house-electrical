// Полный попарный аудит первого этажа: каждый кабель против каждого по наружным диаметрам при разносах 2–40 мм.
//   node tools/check-floor1-audit.mjs [html | git:<ревизия>] [база: какие пары исчезли и появились]
// Специальные проверки (HS5, K1, отводы потолочных КР, шесть линий с пола) смотрят только свои кабели;
// этот этап ловит контакт любой другой пары, например ввода в коробку с поперечным кабелем на той же отметке.
// Межэтажные вводы и второй этаж проверяет check-floor2.mjs.
import assert from 'node:assert/strict';
import { loadModel, cabKey } from './model.mjs';
import { isMain } from './check-cli.mjs';
import { floor1Contacts } from './check-floor1.mjs';

const pairKey = (a, b) => [cabKey(a), cabKey(b)].sort().join(' / ');

// Контакты, существовавшие до аудита 2026-11-30, с причиной. Список не расширять ради прохождения этапа:
// новый контакт исправлять в модели. Пару, которая перестала касаться, убрать отсюда — этап напомнит.
export const KNOWN_CONTACTS = new Map([
  ['QF20 b20_h→s20_pr / QFD3 PANEL→K_V', 'пересекаются у узла HW с шагом стопки 11 мм при сумме радиусов 3×2,5 и 3×6 — 11,6 мм'],
  ['QF34 b34_k→K_F4 / QFD3 PANEL→K_V', 'в полу у спуска K1 труба розеток острова пересекает трубу варочной: её полоса лежит дальше от стены'],
]);

// Ряд вводов в корпус щита условный: линия QF10 выходит из его левого края вдоль верха корпуса мимо остальных вводов.
// Контакт считается вводом в щит, если оба кабеля начинаются в щите и точка лежит не выше его верха.
function inPanel(M, h) {
  const top = M.IT.get('PANEL').p[2];
  return [h.a, h.b].every(c => c.from === 'PANEL' || c.to === 'PANEL') && h.hi[2] <= top + 0.5;
}

// Пары первого этажа с контактом: ключ пары → первый разнос и место. Вводы в корпус щита считаются отдельно.
export function floor1Pairs(M) {
  const F1 = { ...M, CAB: M.CAB.filter(c => c.floor !== 2) };
  const targets = new Set(F1.CAB.map(c => c.to));
  const pairs = new Map(), panel = new Set();
  for (let spacing = 2; spacing <= 40; spacing += 2) for (const h of floor1Contacts(F1, spacing, { targets, detail: true })) {
    const key = pairKey(h.a, h.b);
    if (inPanel(M, h)) panel.add(key);
    else if (!pairs.has(key)) pairs.set(key, `разнос ${spacing}: ${h.d.toFixed(1)} < ${h.required} мм у [${h.lo.map(Math.round)}]`);
  }
  return { pairs, panel, cables: F1.CAB.length };
}

export function checkFloor1Audit(M) {
  const { pairs, panel, cables } = floor1Pairs(M);
  const fresh = [...pairs].filter(([key]) => !KNOWN_CONTACTS.has(key));
  assert.equal(fresh.length, 0, `Новые контакты кабелей первого этажа (${fresh.length}):\n` + fresh.slice(0, 12).map(([key, where]) => `${key} — ${where}`).join('\n'));
  const gone = [...KNOWN_CONTACTS.keys()].filter(key => !pairs.has(key));
  assert.equal(gone.length, 0, 'Пара из списка известных контактов больше не касается, убрать её из KNOWN_CONTACTS: ' + gone.join('; '));
  return { lines: [`${cables} кабелей первого этажа попарно по наружным диаметрам при 2–40 мм: новых контактов нет; известных пар ${KNOWN_CONTACTS.size}, условных пересечений во вводе щита ${panel.size} — OK`] };
}

if (isMain(import.meta.url)) {
  const [source, base] = process.argv.slice(2);
  const model = loadModel(source);
  if (base) {
    // Сравнение с базой не требует, чтобы сама проверка проходила: показывает, что изменилось.
    const now = floor1Pairs(model).pairs, was = floor1Pairs(loadModel(base)).pairs;
    console.log(`Пар с контактом: ${was.size} → ${now.size}`);
    for (const [key, where] of was) if (!now.has(key)) console.log(`  исчезла  ${key} — ${where}`);
    for (const [key, where] of now) if (!was.has(key)) console.log(`  появилась ${key} — ${where}`);
    for (const [key, where] of now) if (was.has(key)) console.log(`  осталась ${key} — ${where}`);
  }
  console.log(checkFloor1Audit(model).lines.join('\n'));
}
