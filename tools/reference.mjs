// Строгая проверка миграции. Состав снимка и запуск — docs/reference.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { isMain } from './check-cli.mjs';
import { loadModel, MODEL } from './model.mjs';
import { boxCapacity, boxTransit, WALL_BOXES_PENDING, TRANSIT_BOXES_PENDING,
  CAPACITY_BOXES_PENDING, LEGACY_CONTACTS } from './check-boxes.mjs';
import { KNOWN_CONTACTS, floor1Pairs } from './check-floor1-audit.mjs';
import { KNOWN as KNOWN_VERTICALS, verticalsOffWalls } from './check-verticals.mjs';

export const BASELINE_COMMIT = 'e9d7272dce2b03994ab7e48f9c37ba22b48edd8f';
const fixture = new URL('../fixtures/e9d7272.json.gz', import.meta.url);
const fields = (row, keys) => Object.fromEntries(keys.split(' ').filter(k => row[k] !== undefined).map(k => [k, row[k]]));
const ids = cables => cables.map(c => c.id);

function index(rows, project) {
  const result = Object.create(null);
  for (const row of rows) {
    if (!row.id || Object.hasOwn(result, row.id)) throw new Error('Пустой или повторный id ' + row.id);
    result[row.id] = project(row);
  }
  return result;
}

function cable(M, c) {
  const route = c.segs.map(q => ({
    a: q.a, b: q.b, ax: q.ax,
    tags: fields(q.e?.o || {}, 'link stub wall sleeve floor'),
    level: M.STZ.get(c.id)?.get(q) ?? null,
  }));
  return { ...fields(c, 'g from to mode o floor cores s0 s type size len floorLen buy walls k1'), route };
}

// Прямоугольные объёмы стен и балок обоих этажей. Длина хода внутри объёма положительна,
// касание грани в одной точке или ход по её поверхности сюда не попадает.
// Доли отрезка от 0 до 1 сохраняют путь без принудительного выравнивания координат.
function wallIntersections(points, walls) {
  const hits = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const delta = b.map((x, k) => x - a[k]);
    if (delta.every(d => d === 0)) continue;
    for (const { id, lo, hi } of walls) {
      let start = 0, end = 1;
      for (let k = 0; k < 3 && start < end; k++) {
        if (delta[k] === 0) {
          if (a[k] <= lo[k] || a[k] >= hi[k]) end = 0;
          continue;
        }
        const u = (lo[k] - a[k]) / delta[k], v = (hi[k] - a[k]) / delta[k];
        start = Math.max(start, Math.min(u, v));
        end = Math.min(end, Math.max(u, v));
      }
      if (end > start) hits.push({ wall: id, segment: i - 1, start, end });
    }
  }
  return hits;
}

function geometry(M) {
  const walls = [...M.WALLS, ...M.U_WALLS].map(([, x0, y0, x1, y1, z0, z1], id) =>
    ({ id, lo: [x0, y0, z0], hi: [x1, y1, z1] }));
  const result = {};
  for (let sp = 0; sp <= 40; sp += 2) {
    const points = index(M.CAB, c => M.offsetPts(c, sp));
    const crossings = {}, passages = Object.create(null);
    for (const c of M.CAB) {
      const hits = wallIntersections(points[c.id], walls);
      if (hits.length) crossings[c.id] = hits;
      // Исходные для маркеров sizePasses. Они есть и над верхом стены, и в стояке,
      // где ось кабеля не обязана пересекать прямоугольник стены.
      for (const q of c.segs) {
        const name = q.e?.o.wall;
        if (!name) continue;
        const off = M.laneOff(c, q, sp), move = p => p.map((x, k) => x + off[k]);
        (passages[name] ??= []).push({ cab: c.id, a: move(q.a), b: move(q.b) });
      }
    }
    result[sp] = { points, boxes: Object.fromEntries(M.boxHulls(sp)), passages, crossings };
  }
  return result;
}

function audit(M) {
  const { pairs, panel } = floor1Pairs(M);
  const boxes = M.ITEMS.filter(b => b.k === 'box');
  const load = index(boxes, b => {
    const members = M.CAB.filter(c => c.from === b.id || c.to === b.id);
    return { members: ids(members), capacity: boxCapacity(members) };
  });
  const transit = [...boxTransit(M)].filter(([, cabs]) => cabs.size).map(([id, cabs]) => [id, [...cabs].sort()]);
  return {
    exceptions: {
      verticals: Object.fromEntries(KNOWN_VERTICALS), contacts: Object.fromEntries(KNOWN_CONTACTS),
      offshootContacts: [...LEGACY_CONTACTS], wall: WALL_BOXES_PENDING,
      transit: TRANSIT_BOXES_PENDING, capacity: CAPACITY_BOXES_PENDING,
      mixed: M.STACKS.filter(s => s.mixedReason).map(s => [s.n, s.mixedReason]),
    },
    observed: {
      load, over: Object.keys(load).filter(id => load[id].members.length > load[id].capacity),
      wall: boxes.filter(b => b.f !== 'D').map(b => b.id), transit: Object.fromEntries(transit),
      contacts: [...pairs.keys()].sort(), panel: [...panel].sort(),
      verticals: verticalsOffWalls(M), warnings: M.warns,
    },
  };
}

// Только данные результата. Ссылки на сегменты, карты графа и временные номера рёбер
// остаются внутри расчёта. Текст «Решить» хранится отдельно от ссылок и уровней важности.
export function captureReference(M) {
  const voltage = index(M.ITEMS, it => {
    const v = M.SIZING.voltageDrop(it.id);
    return v && { chain: ids(v.chain), In: v.In, volts: v.volts, pct: v.pct };
  });
  const snapshot = {
    building: fields(M, 'F2 WALLS U_WALLS U_WINDOWS U_TRANSITIONS FLOORS U_FLOORS CEILS U_CEILS FURN TVS ROOMS U_ROOMS UNDER U_DRIVERS'),
    nodes: M.NODES, edges: M.EDGES,
    groups: Object.fromEntries(Object.entries(M.GROUPS).map(([key, g]) => [key, fields(g, 'n s k b u ph up')])),
    items: index(M.ITEMS, it => fields(it, 'k p f links lbl room floor note g at n approachZ wp niche portLimit keep stubShift cores keys supply')),
    links: M.LINKS.map(([g, from, to, mode, options]) => [g, from, to, mode, options ?? {}]),
    cables: index(M.CAB, c => cable(M, c)),
    stacks: M.STACKS.map(s => fields(s, 'n cabs order dz minPitch grow heightBase laneAt minZ maxZ fanAt columnShift')),
    levels: Object.fromEntries(M.STK),
    geometry: geometry(M), diameters: M.OD, voltage,
    summary: {
      ...fields(M, 'wallCounts k1Sleeves riserSleeves byType floorTotal'),
      k1: ids(M.k1Cabs), riser: ids(M.riserCabs), upsized: ids(M.UPSIZED),
      length: M.CAB.reduce((s, c) => s + c.len, 0), buy: M.CAB.reduce((s, c) => s + c.buy, 0),
    },
    montage: M.buildMontage(M), ...audit(M),
    issues: M.ISSUES.map(issue => fields(issue, 'sev items grp cab')),
    issueText: M.ISSUES.map(issue => fields(issue, 't p')),
  };
  // Собственная копия нужна и при сравнении двух состояний одной изменяемой модели.
  return JSON.parse(encode(snapshot));
}

// Числа записываются в форме с точным обратным чтением IEEE 754. Явно сохраняем
// знак нуля и отказываемся от нечисловых значений вместо превращения их в null.
function encode(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Недопустимое число ' + value);
    return Object.is(value, -0) ? '-0' : String(value);
  }
  if (Array.isArray(value)) return '[' + Array.from(value, encode).join(',') + ']';
  if (value && typeof value === 'object') {
    if (Object.prototype.toString.call(value) !== '[object Object]') throw new Error('В снимке осталась коллекция ' + value);
    const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + encode(value[k])).join(',') + '}';
  }
  if (value === null || ['string', 'boolean'].includes(typeof value)) return JSON.stringify(value);
  throw new Error('Недопустимое значение ' + String(value));
}

export function readReference(file = fixture) {
  const { commit, model } = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
  if (commit !== BASELINE_COMMIT || !model) throw new Error('Неверный исходный коммит или формат снимка');
  return model;
}

// Считаем все отличия, ограничиваем только число примеров для вывода.
export function compareReference(expected, actual, limit = 15) {
  const examples = [], sections = {};
  let count = 0;
  const object = x => x !== null && typeof x === 'object';
  function visit(a, b, path) {
    if (Object.is(a, b)) return;
    if (object(a) && object(b) && Array.isArray(a) === Array.isArray(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of keys) visit(Object.hasOwn(a, k) ? a[k] : undefined, Object.hasOwn(b, k) ? b[k] : undefined, [...path, k]);
      return;
    }
    count++;
    const section = path[0];
    sections[section] = (sections[section] || 0) + 1;
    if (examples.length < limit) examples.push({ path: path.join('.'), before: a, after: b });
  }
  visit(expected, actual, []);
  return { count, sections, examples };
}

// Эталон e9d7272 остаётся неизменным. Для приёмки новой версии нужны ровно
// три конкретные поправки справочного текста. Любое иное отличие остаётся ошибкой.
export const corrections = [
  [8, '3×2,5 (12 шт.)', '3×2,5 (10 шт.) и 4×2,5 (2 шт.)'],
  [11, 'все 20 КР', 'все 28 КР'],
  [17, '7 кабелей в трёх колонках', '5 кабелей в трёх колонках'],
];

export function reviewedReference() {
  const expected = readReference();
  for (const [i,from,to] of corrections) {
    const row = expected.issueText[i];
    if (row.p.split(from).length !== 2) throw new Error('Неверная поправка текста ' + i);
    row.p = row.p.replace(from,to);
  }
  return expected;
}

function run(args) {
  if (args[0] === '--reviewed' && args.length === 1) {
    const actual = captureReference(loadModel());
    const raw = compareReference(readReference(),actual);
    console.log('Исходный снимок. Отличий',raw.count,raw.sections);
    for (const [i,from,to] of corrections) console.log('Текст issueText.'+i+'.p · '+from+' → '+to);
    const reviewed = compareReference(reviewedReference(),actual);
    if (reviewed.count) {
      console.error('FAIL. Непредусмотренных отличий',reviewed.count,reviewed.sections,
        reviewed.examples.map(d => d.path));
      process.exitCode = 1;
    } else console.log('PASS. Расчёт и геометрия совпали по всем 21 положениям. Три исправления текста подтверждены.');
    return;
  }
  if (args[0] === '--capture' && args.length === 2) {
    const model = captureReference(loadModel('git:' + BASELINE_COMMIT));
    const data = encode({ commit: BASELINE_COMMIT, model });
    writeFileSync(args[1], gzipSync(data, { level: 9 }), { flag: 'wx' });
    return;
  }
  if (args.length > 2 || args.some(arg => arg.startsWith('-'))) {
    throw new Error('Запуск: node tools/reference.mjs [эталон|git:ревизия|путь.html] [git:ревизия|путь.html]');
  }
  const [base = 'эталон', source = MODEL] = args;
  const expected = base === 'эталон' ? readReference() : captureReference(loadModel(base));
  const actual = captureReference(loadModel(source));
  const diff = compareReference(expected, actual);
  console.log(base + ' → ' + (source === MODEL ? 'рабочая модель' : source));
  if (diff.count) {
    console.error('FAIL. Отличий ' + diff.count, diff.sections);
    const show = v => v === undefined ? '∅' : encode(v).slice(0, 150);
    for (const d of diff.examples) console.error(d.path + '  ' + show(d.before) + ' → ' + show(d.after));
    process.exitCode = 1;
    return;
  }
  console.log('PASS. Отличий нет. Кабелей ' + Object.keys(actual.cables).length +
    ', положений ' + Object.keys(actual.geometry).length + ', шагов монтажа ' + actual.montage.steps.length + '.');
}

if (isMain(import.meta.url)) {
  try { run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
