// Исключения исходной схемы. Устранив расхождение, удалить запись вручную.
// Новые случаи здесь не регистрируются по результатам проверок.
export const WALL_BOXES_PENDING = Object.freeze([]);
export const TRANSIT_BOXES_PENDING = Object.freeze([
  'b20_h', 'b21_h', 'b21_HE', 'b20_L3', 'b20_L2', 'b3',
  'U_C27', 'U_O28', 'U_O29', 'U_B30', 'U_B31', 'U_G30', 'U_H29', 'U_H20', 'U_H21', 'U_V10', 'U_B22', 'U_VTP',
]);
export const CAPACITY_BOXES_PENDING = Object.freeze(['U_B31']);
export const BOX_REASONS = Object.freeze({
  transit: 'Коробка на оси магистрали. Перенос в сторону отложен до подтверждения мест в холле (вопрос 28).',
  capacity: 'Разделение КР спальни зависит от таблицы коммутации проходных (вопрос 34).',
});

// Исключение принадлежит конкретной связи. Другой кабель с теми же концами
// и переподключённый кабель с тем же ID его не наследуют. Причины и ключи
// старого отчёта сохраняются для сравнения с эталоном до миграции.
const bedroom = { id: 'c153', g: 'QF30', from: 'U_B30', to: 'U_B1' };
const entry = { id: 'c2', g: 'QF20', from: 'b20_h', to: 's20_pr' };
const hob = { id: 'c85', g: 'QFD3', from: 'PANEL', to: 'K_V' };
const signature = c => `${c.g} ${c.from}→${c.to}`;
const matches = (M, c, rule) => c.g === rule.g && c.from === rule.from && c.to === rule.to &&
  (M.CAB_BY_ID ? c.id === rule.id : !c.o?.lbl);
const wall = signature(bedroom);
const hw = [entry, hob].map(signature).sort().join(' / ');
export const KNOWN_VERTICALS = new Map([
  [wall, 'розетка у входа спальни стоит на сплошной стене (PDF стр. 8 и 28), а в U_WALLS на её месте проём y6100–7000'],
]);
export const KNOWN_CONTACTS = new Map([
  [hw, 'пересекаются у узла HW с шагом стопки 11 мм при сумме радиусов 3×2,5 и 3×6 — 11,6 мм'],
]);
export const verticalException = (M, c) => matches(M, c, bedroom) ? wall : undefined;
export function contactException(M, a, b) {
  if (matches(M, a, entry) && matches(M, b, hob) || matches(M, b, entry) && matches(M, a, hob)) return hw;
}
// Этот контакт существовал до переноса потолочных КР. Ограничение именно для проверки отводов.
export const LEGACY_CONTACTS = new Set([hw]);
export const PANEL_REASON = 'Ряд вводов внутри корпуса щита условный. QF10 идёт вдоль его верха мимо остальных вводов.';
