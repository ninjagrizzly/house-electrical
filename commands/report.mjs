// Срез одного рассчитанного варианта. Ничего не читаем из рабочей модели повторно.
import summary from '../engine/summary.js';
import { cabKey } from '../tools/model.mjs';
import { floor1Pairs } from '../tools/check-floor1-audit.mjs';
import { verticalsOffWalls } from '../tools/check-verticals.mjs';
import { TRANSIT_BOXES_PENDING, CAPACITY_BOXES_PENDING, BOX_REASONS, KNOWN_CONTACTS,
  LEGACY_CONTACTS, KNOWN_VERTICALS, PANEL_REASON } from '../tools/exceptions.mjs';
import { validate } from './validation.mjs';
import { query } from './context.mjs';

const ids = rows => rows.map(r => r.id);
function measures(cables, boxes) {
  return {
    cables:cables.length, stacked:cables.filter(c => c.stack).length,
    stacks:new Set(cables.map(c => c.stack).filter(Boolean)).size,
    boxes:boxes.length, ceiling:boxes.filter(b => b.ceiling).length,
    transit:boxes.filter(b => b.transit.length).length,
    overCapacity:boxes.filter(b => b.cables.length > b.capacity).length,
    upsized:cables.filter(c => c.section > c.originalSection).length,
    lengthMm:cables.reduce((sum,c) => sum + c.lengthMm, 0),
    buyM:cables.reduce((sum,c) => sum + c.buyM, 0),
  };
}

// Не подменяем диагностику реестром. Строка в нём может устареть, тогда проверка выдаст ошибку.
function diagnostics(model) {
  const exceptions = [
    ...TRANSIT_BOXES_PENDING.map(box => ({kind:'transit',box,reason:BOX_REASONS.transit})),
    ...CAPACITY_BOXES_PENDING.map(box => ({kind:'capacity',box,reason:BOX_REASONS.capacity})),
    ...[...KNOWN_CONTACTS].map(([key,reason]) => ({kind:'contact',key,reason,offshoot:LEGACY_CONTACTS.has(key)})),
    ...[...KNOWN_VERTICALS].map(([key,reason]) => ({kind:'vertical',key,reason})),
    ...model.STACKS.filter(s => s.mixedReason).map(s => ({kind:'mixed',stack:s.id,reason:s.mixedReason})),
  ];
  const rows = query(model,'conflicts').rows;
  const keys = new Map(model.CAB.map(c => [cabKey(c),c.id]));
  for (const v of verticalsOffWalls(model)) {
    rows.push({...v, kind:'vertical', cables:[keys.get(v.key)], known:KNOWN_VERTICALS.has(v.key),
      detail:'Вертикаль вне стены на этаже ' + v.floor + ' у [' + v.x + ', ' + v.y + ']'});
  }
  const panel = [...floor1Pairs(model).panel].map(key => key.split(' / ').map(k => keys.get(k)));
  const knownProblems = rows.filter(r => r.known).map(r => ({...r,
    reason:BOX_REASONS[r.kind] ?? KNOWN_VERTICALS.get(r.key) ?? r.detail}));
  return {exceptions, knownProblems, newProblems:rows.filter(r => !r.known), panel:{pairs:panel, reason:PANEL_REASON}};
}

export function report(model) {
  const {ok, checks, errors, warnings} = validate(model);
  const diagnosticsResult = diagnostics(model);
  const transit = new Map([...diagnosticsResult.knownProblems, ...diagnosticsResult.newProblems]
    .filter(r => r.kind === 'transit').map(r => [r.box,r.cables]));
  const loads = summary.boxLoads(model);
  const boxes = model.boxes.map(b => ({
    id:b.id, label:b.lbl, zone:b.zone, floor:b.floor ?? 1, ceiling:b.f === 'D',
    cables:ids(loads.get(b.id)), capacity:summary.boxCapacity(loads.get(b.id)), transit:transit.get(b.id) ?? [],
  }));
  const cables = model.CAB.map(c => {
    const s = model.STK.get(c.id);
    return {id:c.id, floor:c.floor, group:c.g, from:c.from, to:c.to, type:c.type, lengthMm:c.len, buyM:c.buy,
      section:c.s, originalSection:c.s0, floorLengthMm:c.floorLen, stack:s ? model.STACKS[s.s].id : null};
  });
  const floors = [1,2].map(floor => ({floor,
    ...measures(cables.filter(c => c.floor === floor),boxes.filter(b => b.floor === floor))}));
  const totals = {...measures(cables,boxes), groups:model.data.groups.length, items:model.ITEMS.length,
    posts:model.posts, floorLengthM:model.floorTotal, ledDrivers:model.U_DRIVERS.length};
  const purchase = {buyM:model.buyM, byType:model.byType, conduitM:model.conduitM};
  const issues = model.ISSUES;
  const journal = model.allIssues.filter(q => q.card === false);
  const state = {
    stage:'Эскиз', blockers:ids(model.allIssues.filter(q => q.sev === 'crit' && q.status !== 'закрыт')),
    unrouted:model.NOT_ROUTED, decisions:'docs/decisions.md', next:'docs/state.md',
  };
  const passages = model.data.passages.map(({id,n}) => ({id,label:n,...summary.passageLoad(model,id)}));
  const sleeves = {
    k1:{cables:ids(model.k1Cabs), minimum:model.k1Sleeves, separate:ids(model.k1Cabs.filter(c => model.SIZING.SEPARATE.has(c.g)))},
    riser:{cables:ids(model.riserCabs), minimum:model.riserSleeves},
  };
  const montage = errors.some(e => e.id === 'montage') ? null : model.buildMontage(model).stats;
  return structuredClone({ok, state, totals, floors, purchase, cables, boxes, passages, sleeves, montage, checks,
    violations:errors, warnings, calculationWarnings:model.warns, ...diagnosticsResult, issues, journal});
}

const fmt = value => value.toFixed(1).replace('.',',');
const list = rows => rows.join(', ') || 'нет';
const line = (name,m) => name + ' · кабелей ' + m.cables + ', в стопках ' + m.stacked +
  ' · КР ' + m.boxes + ', на потолке ' + m.ceiling + ', с транзитом ' + m.transit + ', переполнено ' + m.overCapacity +
  ' · трасса ' + m.lengthMm + ' мм · купить ' + fmt(m.buyM) + ' м';

export function formatReport(result, {verbose=false}={}) {
  const {ok, state, totals, floors, purchase, boxes, cables, sleeves, montage, issues, journal,
    checks, violations, warnings, calculationWarnings, knownProblems, newProblems, panel, exceptions} = result;
  const questions = [...issues,...journal];
  const lines = [
    state.stage + ' · ' + (ok ? 'проверки пройдены' : 'есть нарушения') + ' · проверок ' + checks.length +
      ', нарушений ' + violations.length + ', предупреждений ' + (warnings.length + calculationWarnings.length),
    line('Дом',totals), ...floors.map(f => line('Этаж ' + f.floor,f)),
    'Групп ' + totals.groups + ' · точек ' + totals.items + ' · постов розеток ' + totals.posts +
      ' · стопок ' + totals.stacks + ' · кабелей с увеличенным сечением ' + totals.upsized,
    'К закупке · ' + Object.entries(purchase.byType).sort((a,b) => b[1]-a[1]).map(([t,m]) => t + ' — ' + fmt(m) + ' м').join(' · '),
    'В полу ' + fmt(totals.floorLengthM) + ' м · гофра с запасом ' + fmt(purchase.conduitM) + ' м',
    'K1 · ' + sleeves.k1.cables.length + ' каб. · минимум гильз Ø50 по заполнению ' + sleeves.k1.minimum +
      ', отдельно ' + list(sleeves.k1.separate) + ' · стояк ' + sleeves.riser.cables.length + ' каб. · ≥' + sleeves.riser.minimum + '×Ø50',
    ...(montage ? ['Монтаж · шагов ' + montage.cables + ' · этапов ' + montage.stages] : []),
    'Известных проблем ' + knownProblems.length + ' · новых ' + newProblems.length + ' · условных пар у щита ' + panel.pairs.length,
    'КР с транзитом · ' + list(ids(boxes.filter(b => b.transit.length))),
    'Переполненные КР · ' + list(boxes.filter(b => b.cables.length > b.capacity).map(b => b.id + ' (' + b.cables.length + '/' + b.capacity + ')')),
    ...knownProblems.filter(r => ['contact','vertical'].includes(r.kind)).map(r => 'Известно · ' + list(r.cables) + ' · ' + r.reason),
    ...newProblems.map(r => 'Новая проблема · ' + [r.box,...r.cables].filter(Boolean).join(' ') + ' · ' + r.detail),
    ...violations.flatMap(e => ['Нарушение · ' + e.id + ' · ' + e.name, ...e.lines]),
    ...warnings.map(w => 'Предпочтение · ' + w.id + ' · ' + w.reason),
    ...calculationWarnings.map(w => 'Расчёт · ' + w),
    'Карточек «Решить» ' + issues.length + ' · блокеры · ' + list(questions.filter(q => state.blockers.includes(q.id)).map(q => q.id + ' ' + q.t)),
    'Не трассировано · ' + state.unrouted,
  ];
  if (verbose) lines.push(
    '', 'Кабели',
    ...cables.map(c => [c.id,c.group,c.from + ' → ' + c.to,c.type,c.lengthMm + ' мм',fmt(c.buyM) + ' м'].join(' · ')),
    '', 'Распаечные коробки',
    ...boxes.map(b => [b.id,b.label,b.cables.length + '/' + b.capacity,list(b.cables),'транзит ' + list(b.transit)].join(' · ')),
    '', 'Проходы',
    ...result.passages.map(p => [p.id,p.label,p.cables.length + ' каб.',list(p.cables)].join(' · ')),
    '', 'Причины исключений',
    ...exceptions.map(e => [e.box ?? e.stack ?? e.key,e.reason].join(' · ')), panel.reason,
    '', 'Решить и журнал',
    ...questions.flatMap(q => [[q.id,q.status,q.t].join(' · '),q.p,...(q.note ? [q.note] : [])]),
  );
  return lines.join('\n');
}
