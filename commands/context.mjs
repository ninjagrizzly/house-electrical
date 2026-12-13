// Индекс и проекции готового расчёта. Не запускаем страницу и не меняем объекты ядра.
import { readFileSync } from 'node:fs';
import { ROOT, cabKey } from '../tools/model.mjs';
import { parseSpacing } from '../tools/check-cli.mjs';
import summaryApi from '../engine/summary.js';
import { boxCapacity, TRANSIT_BOXES_PENDING, CAPACITY_BOXES_PENDING } from '../tools/check-boxes.mjs';
import { verticalsOffWalls, knownVertical } from '../tools/check-verticals.mjs';
import { floor1Pairs, knownContact } from '../tools/check-floor1-audit.mjs';
import { floor2Contacts } from '../tools/check-floor2.mjs';
import { buildDependencyIndex } from './dependencies.mjs';

const unique = xs => [...new Set(xs.filter(x => x != null))];
const norm = s => String(s).toLowerCase().replaceAll('ё', 'е').trim();
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const brief = ({ id, ref, kind, label, zone, p }) => ({ id, ref, kind, label, zone, p });
// Сравниваем окончания и беглые гласные в парах «розетки / розеток», «коробки / коробок».
// В обозначении узла допускаем кириллическую К. Точные ID ранжируем по исходной строке.
const stems = s => norm(s).split(/[^\p{L}\d_]+/u).filter(Boolean).map(w => {
  if (!/^[а-я]+$/.test(w)) return w.replace(/^к(?=\d)/,'k');
  return w.replace(/(?<=[а-я]{4})(ами|ями|ого|его|ий|ая|ую|ой|ом|ем|ам|ям|ах|ях|ов|ев|ей|а|е|и|ы|у|я|ю|ь)$/, '')
    .replace(/(?<=[а-я]{2}[бвгджзклмнпрстфхцчшщ])[ое]к$/, 'к');
});
const pointTypes = {
  box: 'коробка КР', sock: 'розетка', ip: 'розетка IP', sockS: 'розетка на выключателе',
  led: 'свет LED', spot: 'светильник спот', bra: 'светильник бра', lamp: 'светильник',
  pend1: 'светильник подвес', pend2: 'светильник подвес', sw1: 'выключатель', sw2: 'выключатель',
  swm: 'выключатель', swx: 'выключатель проходной', rj: 'слаботочка RJ45', curt: 'шторы',
};

// Для поиска в свободном тексте исторических решений. У объектов модели есть явная zone.
const rooms = {
  living: /гостин|откос (большого окна|окна [12])/i, kitchen: /кухн|остров|торец колонны|откос окна 3/i,
  dining: /столов/i, stairs: /лестниц/i, hall: /холл|проход/i, wc: /сануз/i,
  boiler: /котельн/i, entry: /прихож/i, nursery: /детск/i, office: /кабинет/i,
  bathroom: /ванн/i, bedroom: /спальн/i, dressing: /гардероб/i, wc2: /детский сануз/i, hall2: /холл/i,
};

function search({ rows, get }, text, zone) {
  const words = stems(text);
  if (!words.length) throw new Error('Для search укажите ID или слова для поиска');
  const hits = [];
  for (const r of rows) {
    if (zone && !(r.zone ? r.zone === zone : r.zones.includes(zone))) continue;
    const terms = stems([r.ref, r.kind, r.label, pointTypes[r.kind], r.zone, get('rooms',r.zone)?.label, r.data?.room,
      r.data?.g, r.data?.note, r.data?.reason, r.data?.o?.note, r.data?.o?.lbl].join(' '));
    if (!words.every(w => terms.some(t => t.includes(w)))) continue;
    const rank = r.ref === text || r.id === text ? 0 : norm(r.id) === norm(text) || norm(r.label) === norm(text) ? 1 :
      norm(r.label).includes(norm(text)) ? 2 : words.every(w => terms.includes(w)) ? 3 : 4;
    hits.push({ rank, row: brief(r) });
  }
  return hits.sort((a,b) => a.rank - b.rank || byId(a.row,b.row)).map(h => h.row);
}

// Отрезки осевые, поэтому расстояние между их габаритами — расстояние между самими отрезками.
function neighbors({ m, rows, cable }, row, radius, spacing, zone) {
  const boxes = r => {
    if (r.p) return [[r.p, r.p]];
    if (r.bounds) return [r.bounds];
    if (r.kind !== 'cable') return [];
    const pts = m.offsetPts(cable(r.id), spacing);
    return pts.slice(1).map((b,i) => [pts[i], b]);
  };
  function distance([a,b], [u,v]) {
    return Math.hypot(...a.map((x,i) => Math.max(0, Math.min(x,b[i]) - Math.max(u[i],v[i]),
      Math.min(u[i],v[i]) - Math.max(x,b[i]))));
  }
  const origin = boxes(row);
  if (!origin.length) throw new Error('Нужен объект с геометрией в 3D');
  const hits = [];
  for (const r of rows) {
    if (r === row || (zone && !(r.zone ? r.zone === zone : r.zones.includes(zone)))) continue;
    const target = boxes(r);
    if (!target.length) continue;
    const distanceMm = Math.min(...origin.flatMap(a => target.map(b => distance(a,b))));
    if (distanceMm <= radius) hits.push({ ...brief(r), bounds: r.bounds, distanceMm });
  }
  return hits.sort((a,b) => a.distanceMm - b.distanceMm || byId(a,b));
}

function stack(m, id) {
  const s = m.STK.get(id);
  if (s) return { id: m.STACKS[s.s].id, label: m.STACKS[s.s].n, level: s.lvl };
}
function route(m, c, spacing) {
  return { id: c.id, label: cabKey(c), group: c.g, from: c.from, to: c.to, type: c.type,
    mode: c.mode, lengthMm: c.len, buyM: c.buy, walls: c.walls, stack: stack(m, c.id),
    axis: c.segs.length ? [c.segs[0].a, ...c.segs.map(q => q.b)] : [], points: m.offsetPts(c, spacing) };
}

function lanes({ m, cable }, args) {
  let [ax, lat, z = 3260] = args.map(Number);
  let span;
  const nodes = args.map(name => m.NODES[name.replace(/^nodes?:/, '')]);
  if (args.length === 2 && nodes.every(Array.isArray)) {
    const [a,b] = nodes;
    ax = a[0] !== b[0] ? 0 : 1;
    if (a[ax] === b[ax] || a[1-ax] !== b[1-ax] || a[2] !== b[2])
      throw new Error('Узлы должны задавать горизонтальную прямую');
    lat = a[1-ax]; z = a[2];
    span = [Math.min(a[ax],b[ax]), Math.max(a[ax],b[ax])];
  } else if (![2,3].includes(args.length) || ![0,1].includes(ax) || !Number.isFinite(lat) || !Number.isFinite(z))
    throw new Error('Для lanes нужны два узла или ось (0, 1), поперечная координата и отметка');
  const rows = [];
  for (const r of m.RUNS) {
    const p = r.segs[0].q.a;
    if (r.ax !== ax || Math.abs(p[1-ax] - lat) >= .5 || Math.abs(p[2] - z) >= .5) continue;
    for (const [id, iv] of r.iv) {
      if (span && (iv[1] <= span[0] || iv[0] >= span[1])) continue;
      rows.push({ id, label: cabKey(cable(id)), lane: r.lane.get(id), interval: iv, side: r.side,
        stack: stack(m, id), stackedHere: !!r.stk?.has(id) });
    }
  }
  rows.sort((a,b) => a.lane - b.lane || a.interval[0] - b.interval[0] || byId(a,b));
  return { axis: ax, lat, z, span, rows };
}

// Берём факты из самих проверок. Вхождение в список исключений сообщает лишь статус.
function conflicts({ m, get, cable }, target, zone) {
  const rows = [];
  const add = (kind, box, cables, known, detail, extra={}) => {
    if (target && !(box === target.id || cables.some(id => target.cables.includes(id)))) return;
    if (zone && !(box ? get('items',box).zone === zone : cables.some(id => get('cables',id).zones.includes(zone)))) return;
    rows.push({ kind, box, cables, known, detail, ...extra });
  };
  for (const [id, pass] of summaryApi.boxTransits(m)) {
    if (pass.size) add('transit', id, [...pass], TRANSIT_BOXES_PENDING.includes(id), 'Транзит через КР');
  }
  for (const b of m.ITEMS.filter(i => i.k === 'box')) {
    const ids = get('items',b.id).cables, max = boxCapacity(ids.map(cable));
    if (ids.length > max) add('capacity', b.id, ids, CAPACITY_BOXES_PENDING.includes(b.id), 'Переполнение КР ' + ids.length + '/' + max);
  }
  for (const [key, location] of floor1Pairs(m,{ids:true}).pairs) {
    const ids=key.split(' / ');
    const reason=knownContact(m,...ids.map(cable));
    add('contact', null, ids, !!reason, [location, reason].filter(Boolean).join(' · '));
  }
  for (const v of verticalsOffWalls(m,{ids:true})) {
    const reason=knownVertical(m,cable(v.id));
    add('vertical', null, [v.id], !!reason,
      'Вертикаль вне стены на этаже '+v.floor+' у ['+v.x+', '+v.y+']', {...v,reason});
  }
  const pairs = new Set();
  for (let s = 2; s <= 40; s += 2) for (const hit of floor2Contacts(m, s)) {
    const key = [...hit.ids].sort().join('/');
    if (pairs.has(key)) continue;
    pairs.add(key);
    add('contact', null, hit.ids, false, 'Разнос ' + s + ' мм, расстояние ' + hit.d + ' мм у [' + hit.at + ']');
  }
  return rows;
}

const doc = name => readFileSync(ROOT + '/docs/' + name + '.md', 'utf8').split(/\r?\n/);
const mentioned = (text, ids) => text.match(/[\w-]+/g)?.some(id => ids.has(id));
function inZone(zone, text) {
  if (!zone) return true;
  if (zone === 'kitchen') return /кухн|остров|фартук|кофемашин|K1\b|K_F/i.test(text);
  if (zone === 'hall') return /холл/i.test(text);
  return rooms[zone]?.test(text);
}
function decisions(target, zone) {
  const keys = new Set([target?.id, target?.data?.g, target?.data?.from, target?.data?.to]);
  if (target?.k1 || target?.data?.o?.sleeve) keys.add('K1');
  const rows = [];
  for (const [i, line] of doc('decisions').entries()) {
    const match = /^\|\s*(\d{4}-\d\d-\d\d)\s*\|\s*(.+?)\s*\|$/.exec(line);
    if (!match) continue;
    const [,date,text] = match;
    if (!inZone(zone, text)) continue;
    if (target && !(mentioned(text,keys) || (target.zone && inZone(target.zone,text)) ||
      (target.kind === 'box' && /вместимост|неразъёмные|в стороне от общей трассы/i.test(text)) ||
      (target.kind === 'stack' && /стопк/i.test(text)))) continue;
    rows.push({ date, text, source: 'docs/decisions.md:' + (i + 1) });
  }
  return rows;
}
function rules(target) {
  const patterns = [/Только оси/, /Один спуск/, /Сечение по нагреву/];
  if (target.kind === 'box') patterns.push(/Коробк/);
  if (target.kind === 'stack') patterns.push(/Стопки|Порядок/);
  if (target.kind.startsWith('sock')) patterns.push(/шлейфа/);
  if (target.zone === 'kitchen') patterns.push(/Пол\.|Бетон/);
  return doc('state').flatMap((line,i) => {
    const title = /^- \*\*(.+?)\*\*/.exec(line)?.[1];
    if (!title || !patterns.some(re => re.test(title))) return [];
    return [{ title, text: line.slice(2).replaceAll('**',''), source: 'docs/state.md:' + (i + 1) }];
  });
}

function dependencies({ m, affected, records }, row) {
  const risk = affected(row.ref);
  const short = refs => refs.map(k => records.get(k).id);
  const stacks = unique(row.cables.map(id => stack(m,id)?.id));
  return { dependsOn: short(row.refs), dependents: short(row.dependents),
    inputRefs: row.refs, dependentRefs: row.dependents, cables: row.cables, stacks,
    affected: risk.refs, spatial: risk.spatial, affectedCables: risk.cables,
    sharedRunsWith: risk.cables.filter(id => !risk.primary.includes(id)), checks: risk.checks,
    impact: 'Пересчитать трассы и закупку связанных кабелей. На общих прямых проверить полосы, нагрев и контакты.' };
}

function inspect(ctx, row, options) {
  const { m, cable } = ctx;
  const { data, source, floor, bounds, xy } = row;
  const keys = new Set([row.id, data?.g, data?.from, data?.to]);
  const issues = m.ISSUES.filter(i => (row.collection === 'items' && i.items?.includes(row.id)) ||
    (i.id && row.dependents.includes('issues:' + i.id)) ||
    (i.grp != null && ((row.collection === 'groups' && i.grp === row.id) || i.grp === data?.g || data?.extraGroups?.includes(i.grp))) ||
    i.cab?.some(id => row.cables.includes(id)) ||
    mentioned(i.t + ' ' + i.p, keys) || (row.kind === 'room' && inZone(row.zone, i.t)))
    .map(i => ({ id:i.id, title:i.t, severity:i.sev, text:options.verbose ? i.p : undefined }));
  const constraints = row.dependents.filter(ref => ref.startsWith('constraints:')).map(ref => ctx.records.get(ref).data);
  const result = { ...brief(row), source, floor, xy, bounds, data, ...dependencies(ctx,row),
    input: row.input?.bind || row.kind === 'issue' ? row.input : undefined, constraints,
    groups: unique([data?.g, ...(data?.extraGroups ?? []), ...row.cables.map(id => cable(id).g)]),
    issues, rules: rules(row), decisions: decisions(row) };
  if (row.kind === 'box') {
    result.capacity = boxCapacity(row.cables.map(cable));
    result.hull = m.boxHulls(options.spacing).get(row.id);
    result.transit = [...summaryApi.boxTransits(m).get(row.id) ?? []];
  }
  if (row.kind === 'cable') result.route = route(m, cable(row.id), options.spacing);
  result.connections = row.cables.map(id => options.verbose ? route(m, cable(id), options.spacing)
    : { id, label: cabKey(cable(id)) });
  return result;
}

function explain(ctx, row, options) {
  if (row.kind !== 'cable') throw new Error('Для explain нужен ID кабеля из routes');
  const { m, cable } = ctx, c = cable(row.id);
  const reason = {
    g: 'Дейкстра по разрешённым рёбрам, без чужих отводов и транзита через санузел. Вес ребра — длина в мм (в полу ×1,5) + 1.',
    c: 'Прямой потолочный отвод. Сначала по оси ' + (c.o.yfirst ? 'Y' : 'X') + ', затем к точке.',
    w: 'Отвод вдоль стены с учётом стороны коробки и привязки спуска.',
  };
  const reasons = [reason[c.mode]];
  if (row.data.reason) reasons.push(row.data.reason);
  if (c.o.via) reasons.push('Обязательный путь via · ' + [c.o.via].flat().join(' → '));
  if (c.o.z != null) reasons.push('Назначена отметка отвода ' + c.o.z + ' мм.');
  if (c.segs.some(q => q.key.startsWith('j:'))) reasons.push('Перед спуском или после подъёма убран зигзаг.');
  if (c.o.note) reasons.push(c.o.note);
  if (c.size?.why) reasons.push(c.size.why);
  const segments = c.segs.map(q => ({ a: q.a, b: q.b, edge: q.e?.edgeId, wall: q.e?.o.wall, lane: q.run.lane.get(c.id),
    stacked: !!q.run.stk?.has(c.id), level: m.STZ.get(c.id)?.get(q) }));
  return { ...inspect(ctx,row,options), reasons, endpoints: [m.IT.get(c.from), m.IT.get(c.to)], segments,
    sizing: options.verbose ? c.size : c.size?.worst };
}

// Возвращаем обычные данные без ссылок на объекты ядра и его циклический граф.
export function query(model, command, args = [], options = {}) {
  if (!['inspect','explain','search','neighbors','lanes','dependencies','routes','conflicts','decisions'].includes(command))
    throw new Error('Неизвестная команда ' + command);
  if (options.zone != null && !['search','neighbors','routes','decisions','conflicts'].includes(command))
    throw new Error('--zone не применяется к ' + command);
  if (options.radius != null && command !== 'neighbors') throw new Error('--radius применяется только к neighbors');
  const ctx = buildDependencyIndex(model);
  const limit = options.limit == null ? undefined : Number(options.limit);
  if (limit != null && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('Лимит должен быть целым положительным числом');
  const spacing = parseSpacing(options.spacing ?? 20);
  const zone = options.zone && ctx.find(options.zone);
  if (zone && zone.kind !== 'room') throw new Error('Для --zone укажите помещение');
  const argsText = args.join(' ').trim();
  const result = { command, zoneFilter: zone?.id };
  const opts = { ...options, spacing };
  let rows;
  if (command === 'search') rows = search(ctx, argsText, zone?.id);
  else if (command === 'lanes') {
    const { rows: found, ...line } = lanes(ctx,args);
    rows = found;
    Object.assign(result,line);
  } else {
    const row = argsText ? ctx.find(argsText) : undefined;
    if (!row && !['conflicts','decisions','routes'].includes(command)) throw new Error('Нужен ID объекта для ' + command);
    switch (command) {
      case 'inspect': Object.assign(result, inspect(ctx,row,opts)); break;
      case 'explain': Object.assign(result, explain(ctx,row,opts)); break;
      case 'dependencies': Object.assign(result, brief(row), { source:row.source }, dependencies(ctx,row)); break;
      case 'decisions': rows = decisions(row, zone?.id); break;
      case 'conflicts': rows = conflicts(ctx,row,zone?.id); break;
      case 'routes': {
        result.spacing = spacing;
        const ids = row?.bounds && row.kind !== 'edge' ? ctx.affected(row.ref).primary : row?.cables;
        rows = (ids ? ids.map(ctx.cable) : model.CAB)
          .filter(c => !zone || ctx.get('cables',c.id).zones.includes(zone.id))
          .map(c => route(model,c,spacing));
        break;
      }
      case 'neighbors': {
        const radius = Number(options.radius ?? 500);
        if (!Number.isFinite(radius) || radius < 0) throw new Error('Радиус должен быть неотрицательным числом');
        Object.assign(result, { origin: row.id, radius, spacing });
        rows = neighbors(ctx,row,radius,spacing,zone?.id);
        break;
      }
    }
  }
  if (rows) Object.assign(result, { total: rows.length, rows: rows.slice(0,limit) });
  return JSON.parse(JSON.stringify(result));
}

const point = p => '[' + p.join(',') + ']';
const polyline = pts => pts.map(point).join(' → ');
const heading = r => [r.ref, r.kind, r.label, r.zone, r.p && point(r.p)].filter(Boolean).join(' · ');
const stackLabel = r => r.stack ? ' · ' + r.stack.id + ' «' + r.stack.label + '», ярус ' + r.stack.level : '';
const summary = r => r.id + ' ' + r.label + ' · ' + r.type + ' · ' + r.lengthMm + ' мм · купить ' + r.buyM + ' м' + stackLabel(r);

function formatRow(command, r, verbose) {
  switch (command) {
    case 'neighbors': return r.distanceMm + ' мм · ' + heading(r) + (r.bounds ? ' ' + polyline(r.bounds) : '');
    case 'routes': return summary(r) + (verbose ? '\n  Ось ' + polyline(r.axis) + '\n  Кабель ' + polyline(r.points) : '');
    case 'lanes': return 'Полоса ' + r.lane + ' · ' + r.interval.join('…') + ' · ' + r.id + ' ' + r.label +
        stackLabel(r) + (r.stack && !r.stackedHere ? ' (на этом участке отдельно)' : '') +
        (verbose ? ' · сторона ' + point(r.side) : '');
    case 'conflicts': return [r.known ? 'Известно' : 'Новое', r.box, r.cables.join(' '), r.detail].filter(Boolean).join(' · ');
    case 'decisions': return [r.date, r.text, r.source].join(' · ');
    default: return heading(r);
  }
}

export function formatContext(result, options = {}) {
  const r = result, lines = [], verbose = options.verbose;
  const cut = (items, n = 12) => {
    const count = options.limit ?? (verbose ? items.length : n);
    return items.slice(0, count).join(' ') + (count < items.length ? ' … +' + (items.length - count) : '');
  };
  if (r.rows) {
    const n = options.limit ?? (verbose ? r.rows.length : 12);
    const shown = r.rows.slice(0,n);
    lines.push([r.command, r.zoneFilter, r.origin, r.radius != null && 'до ' + r.radius + ' мм',
      r.spacing != null && 'разнос ' + r.spacing + ' мм', r.axis != null && ('XY'[r.axis] + ' · ' + r.lat + ' · Z ' + r.z),
      shown.length + ' из ' + r.total].filter(Boolean).join(' · '));
    lines.push(...shown.map(row => formatRow(r.command, row, verbose)));
    if (shown.length < r.total) lines.push('Дальше — --limit ' + r.total);
    return lines.join('\n');
  }
  lines.push(heading(r));
  if (r.source) lines.push('Источник ' + r.source);
  if (r.xy) lines.push('Подпись на плане ' + point(r.xy));
  if (r.bounds) lines.push('Границы ' + polyline(r.bounds));
  if (r.data) lines.push(JSON.stringify(r.data));
  if (r.capacity) lines.push('КР ' + r.cables.length + '/' + r.capacity + ' · транзит ' + (r.transit.join(', ') || 'нет'));
  if (r.route) lines.push(summary(r.route), 'Трасса ' + polyline(r.route.points));
  if (r.reasons) {
    lines.push(...r.reasons);
    if (r.route.walls.length) lines.push('Проходы · ' + r.route.walls.join(' / '));
    for (const { id, p, at, links, wp, approachZ } of r.endpoints)
      lines.push('Привязка ' + JSON.stringify({ id, p, at, links, wp, approachZ }));
  }
  for (const [key, title] of Object.entries({ groups: 'Группы', inputRefs: 'Зависит от', dependentRefs: 'Используют',
    cables: 'Кабели', stacks: 'Стопки', sharedRunsWith: 'Общие прямые с', spatial:'По геометрии' })) {
    if (r[key]?.length) lines.push(title + ' · ' + cut(r[key]));
  }
  if (r.connections && !r.route && (verbose || r.connections.length <= 6))
    lines.push(...r.connections.map(c => verbose ? summary(c) : c.id + ' ' + c.label));
  if (r.issues?.length) lines.push('Вопросы · ' + r.issues.map(i => [i.id,i.title].filter(Boolean).join(' ')).join(' / '));
  for (const item of r.constraints ?? []) lines.push('Ограничение ' + item.id + ' · ' + item.reason);
  if (r.rules?.length) lines.push('Правила · ' + r.rules.map(i => i.title.replace(/[.:]$/, '')).join(' / '));
  if (r.decisions?.length) lines.push('Решения · ' + cut(r.decisions.map(i => i.source), 3));
  if (verbose || r.command === 'dependencies') lines.push(r.impact, 'Возможно затронуты · ' + cut(r.affected),
    'Кабели в области · ' + cut(r.affectedCables), 'Проверки · ' + r.checks.join(' '));
  if (verbose) {
    for (const item of [...(r.rules ?? []), ...(r.decisions ?? []), ...(r.issues ?? [])])
      lines.push([item.source, item.title, item.text].filter(Boolean).join(' · '));
    if (r.segments) lines.push('Участки ' + JSON.stringify(r.segments), 'Сечения ' + JSON.stringify(r.sizing));
  }
  return lines.join('\n');
}
