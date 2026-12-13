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

// Подписи фиксируют также концы и назначение. Переподключение не наследует исключение.
export const KNOWN_VERTICALS = new Map([
  ['QF30 U_B30→U_B1', 'розетка у входа спальни стоит на сплошной стене (PDF стр. 8 и 28), а в U_WALLS на её месте проём y6100–7000'],
]);
const hw = 'QF20 b20_h→s20_pr / QFD3 PANEL→K_V';
export const KNOWN_CONTACTS = new Map([
  [hw, 'пересекаются у узла HW с шагом стопки 11 мм при сумме радиусов 3×2,5 и 3×6 — 11,6 мм'],
]);
// Этот контакт существовал до переноса потолочных КР. Ограничение именно для проверки отводов.
export const LEGACY_CONTACTS = new Set([hw]);
export const PANEL_REASON = 'Ряд вводов внутри корпуса щита условный. QF10 идёт вдоль его верха мимо остальных вводов.';
