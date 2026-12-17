// Сечения и нагрев: автомат защищает кабель от перегрузки на всей его длине с учётом пучка, способа прокладки и температуры.
//   node tools/check-sections.mjs [html | git:<ревизия>] [--list]
// Правила и таблицы — в engine/sizing.js (одни для модели и проверки), допущения — docs/areas/sections.md.
// Проверяется фактическое сечение каждого кабеля, а не только выбор расчёта: правка данных или правил,
// оставившая тонкий кабель в нагруженном пучке, ловится здесь.
import assert from 'node:assert/strict';
import { loadModel, cabKey, m } from './model.mjs';
import { isMain } from './check-cli.mjs';

const fmt = v => v.toFixed(1).replace('.', ',');
// Потеря напряжения от щита (ВРУ дома) до розетки при токе автомата — не больше 4 % (СП 256.1325800.2016, п. 8.23).
// Свет здесь не проверяется: его расчётный ток — доли ампера светодиодов, а не ток автомата.
const DROP_LIMIT = 4;
const SOCKETS = new Set(['sock', 'sockS', 'ip', 'out']);

// Каждый механизм проверяем внутри его группы. Два ряда проходного
// выключателя не могут соединить разные группы через общий механизм.
export function connectionErrors(M) {
  const errors = [];
  for (const g of Object.keys(M.GROUPS)) {
    const lines = M.CAB.filter(c => c.g === g);
    if (lines.length && g !== 'M' && !(M.SIZING.breaker(g)>0))
      errors.push(g+' — не удалось определить автомат для расчёта');
    const connected = new Set(['PANEL']);
    for (const id of connected) for (const c of lines) {
      if (id === c.from) connected.add(c.to);
      if (id === c.to) connected.add(c.from);
    }
    for (const it of M.ITEMS) {
      if (it.g !== g && !it.extraGroups?.includes(g)) continue;
      if (it.supply === '24 В SELV' && M.U_DRIVERS.some(d => d.point === it.id)) continue;
      if (!connected.has(it.id)) errors.push(g+' — нет электрической связи со щитом у '+it.id);
    }
    for (const c of lines) if (!Number.isFinite(M.OD[c.type])) errors.push(c.id+' — неизвестен диаметр '+c.type);
  }
  return errors;
}

export function checkSections(M, { list = false } = {}) {
  const errors = [], lines = [];
  if (!M.SIZING) return { failed: false, lines: ['В этой версии модели расчёта сечений нет (engine/sizing.js) — этап пропущен'] };
  const S = M.SIZING;
  if (M.data) errors.push(...connectionErrors(M));
  let checked = 0, minRatio = Infinity, minAt = null;
  for (const c of M.CAB) {
    const In = S.breaker(c.g);
    if (!In) continue;
    checked++;
    if (c.s < c.s0) errors.push(`${cabKey(c)}: ${c.type} тоньше, чем в проекте щита (${c.s0} мм²)`);
    const strict = S.overloadable(c), pieces = S.effective(S.pieces(c), strict);
    if (strict && c.s < S.SOCKET_MIN) errors.push(`${cabKey(c)}: ${c.type} ведёт к розеткам, нужно не тоньше ${S.SOCKET_MIN} мм² (СП 256, табл. 15.3)`);
    const weak = S.weak(pieces, c.s, In);
    if (weak) errors.push(`${cabKey(c)}: ${c.type} при ${M.GROUPS[c.g].b} держит ${fmt(weak.at.iz)} А < ${In} А на ${m(weak.len)} м — ${weak.at.w}, в пучке ${weak.at.n} нагруженных цепей, у [${weak.at.p.map(Math.round)}]`);
    for (const x of pieces) { const r = S.iz(c.s, x) / In; if (r < minRatio) { minRatio = r; minAt = { c, x, iz: S.iz(c.s, x), In }; } }
  }
  // Розетка и вывод под технику — только на линии не больше 16 А: контакты розетки рассчитаны на 16 А (ГОСТ IEC 60884-1).
  // Исключение для питания LED определяется связью с драйвером. По подписи
  // различаем выходы только при проверке исторических версий без данных.
  const drivers = M.data && new Set(M.U_DRIVERS.map(link => link.driver));
  let worstDrop = null;
  for (const it of M.IT.values()) {
    if (!SOCKETS.has(it.k) || (drivers ? drivers.has(it.id) : /драйвер/.test(it.lbl || ''))) continue;
    const In = S.breaker(it.g);
    if (In && In > 16) errors.push(`${it.id}: розетка на линии ${M.GROUPS[it.g].b} больше 16 А`);
    const d = S.voltageDrop(it.id);
    if (!d) continue;
    if (!worstDrop || d.pct > worstDrop.pct) worstDrop = { ...d, id: it.id };
    if (d.pct > DROP_LIMIT) errors.push(`${it.id}: потеря напряжения от щита ${fmt(d.pct)} % при ${d.In} А больше ${DROP_LIMIT} %`);
  }
  // Варочная идёт отдельно от пучков: в расчёте она одна, значит, и в стопках её быть не должно.
  for (const g of S.SEPARATE) for (const c of M.CAB.filter(c => c.g === g))
    if (M.STK.has(c.id)) errors.push(`${cabKey(c)}: кабель считается проложенным отдельно, а стоит в стопке`);
  const up = M.UPSIZED || [];
  lines.push(`Сечения: ${checked} кабелей с автоматом, In ≤ Iz на всей длине; увеличено ${up.length}; запас по самому нагруженному месту ${fmt((minRatio - 1) * 100)} % (${minAt ? `${cabKey(minAt.c)}, ${fmt(minAt.iz)} А при ${minAt.In} А, ${minAt.x.w}` : '—'})`);
  if (worstDrop) lines.push(`Потеря напряжения от щита при токе автомата: наибольшая ${fmt(worstDrop.pct)} % у ${worstDrop.id} (допуск ${DROP_LIMIT} %)`);
  if (list) for (const c of up) lines.push(`  ${cabKey(c)}: ${c.s0} → ${c.s} мм², ${c.size.why}`);
  if (errors.length) { lines.push(...errors); lines.push(`${errors.length} !== 0`); }
  return { failed: errors.length > 0, lines };
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2), list = args.includes('--list');
  const r = checkSections(loadModel(args.find(a => !a.startsWith('--'))), { list });
  console.log(r.lines.join('\n'));
  process.exit(r.failed ? 1 : 0);
}
