// Один формат для программы и локальной страницы. До prepareData порядок загрузки частей произволен.
(function () {
  'use strict';
  const required = ('parameters groups nodes edges items cables stacks rooms passages walls ceilings floors ' +
    'furniture tvs windows transitions drivers').split(' ');
  const sections = [1.5, 2.5, 4, 6];
  function breakerRating(label) {
    const match = /([BC])\s*(\d+)/.exec(label);
    return match ? +match[2] : null;
  }
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = s => typeof s === 'string' && s.trim().length > 0;
  const numeric = Number.isFinite;
  const coordinates = (v, n) => Array.isArray(v) && v.length === n && v.every(numeric);
  const pair = (a, b) => [a, b].sort().join(':');
  function check(ok, message) { if (!ok) throw new Error(message); }

  function index(data) {
    check(object(data), 'Ожидается объект коллекций');
    for (const name of required) check(Object.hasOwn(data, name), 'Нет коллекции ' + name);
    const refs = new Map();
    for (const [name, rows] of Object.entries(data)) {
      check(/^[a-z][a-zA-Z0-9_]*$/.test(name) && !Object.hasOwn(Object.prototype, name) && Array.isArray(rows),
        'Некорректная коллекция ' + name);
      for (const row of rows) {
        check(object(row) && text(row.id) && !/[:\s]/.test(row.id) && !Object.hasOwn(Object.prototype, row.id),
          'Некорректный id в ' + name + ': ' + row?.id);
        const ref = name + ':' + row.id;
        check(!refs.has(ref), 'Повторный id ' + ref);
        check(row.fixed === undefined || typeof row.fixed === 'boolean', ref + ' — fixed должен быть логическим');
        refs.set(ref, row);
      }
    }
    return refs;
  }

  // Привязки вычисляются для отдельных чисел. Две независимые координаты одной
  // точки могут ссылаться друг на друга через промежуточные объекты без ложного цикла.
  function bindings(refs) {
    const pending = new Map(), visiting = new Set();
    function field(ref, path) {
      const row = refs.get(ref);
      check(row && text(path), 'Нет источника или поля привязки ' + ref);
      if (row.p && ['x', 'y', 'z'].includes(path)) path = 'p.' + 'xyz'.indexOf(path);
      const parts = path.split('.');
      let target = row;
      for (const part of parts.slice(0, -1)) {
        check(target && Object.hasOwn(target, part) && part !== '__proto__', 'Нет поля ' + ref + '.' + path);
        target = target[part];
      }
      const key = parts.at(-1);
      check(target && Object.hasOwn(target, key) && numeric(target[key]), 'Ожидается число ' + ref + '.' + path);
      return { id: ref + '/' + path, target, key };
    }
    for (const [ref, row] of refs) {
      if (row.bind === undefined) continue;
      check(object(row.bind), ref + ' — bind должен быть объектом');
      for (const [key, value] of Object.entries(row.bind)) {
        check(object(value), 'Некорректная привязка ' + ref + '.' + key);
        const { ref: source, field: path, factor = 1, offset = 0 } = value;
        check(numeric(factor) && numeric(offset), ref + ' — некорректный множитель или отступ');
        const dest = field(ref, key);
        check(!pending.has(dest.id), 'Повторная привязка ' + dest.id);
        pending.set(dest.id, { dest, src: field(source, path), factor, offset, fixed: row.fixed });
      }
    }
    function evaluate(id) {
      if (!pending.has(id)) return;
      check(!visiting.has(id), 'Цикл привязок ' + [...visiting, id].join(' → '));
      visiting.add(id);
      const { dest, src, factor, offset, fixed } = pending.get(id);
      evaluate(src.id);
      const n = src.target[src.key] * factor + offset;
      check(numeric(n), 'Переполнение в привязке ' + id);
      check(!fixed || n === dest.target[dest.key], 'Привязка сдвигает зафиксированный объект ' + id);
      dest.target[dest.key] = n;
      visiting.delete(id);
      pending.delete(id);
    }
    for (const id of pending.keys()) evaluate(id);
  }

  function verify(data, refs) {
    const get = (key, id, owner) => {
      const row = refs.get(key + ':' + id);
      check(typeof id === 'string' && row, owner + ' — нет ссылки ' + key + ':' + id);
      return row;
    };
    const vector = (row, key, n) => check(coordinates(row[key], n), row.id + ' — неверные координаты ' + key);
    const number = (row, key) => check(numeric(row[key]), row.id + ' — ожидается число ' + key);
    const unique = (list, id) => check(Array.isArray(list) && new Set(list).size === list.length, id + ' — нужен список без повторов');
    const option = (row, names) => {
      for (const key of names) if (row[key] !== undefined) number(row, key);
    };
    const levels = get('parameters', 'floor2', 'Отметка этажа');
    number(levels, 'z'); number(levels, 'routeHeight');
    const underlay = get('parameters', 'underlay', 'План');
    for (const key of ['x0', 'y0', 'w', 'h']) number(underlay, key);
    check(text(get('parameters', 'unrouted', 'Сводка').text), 'Нет описания нетрассированных групп');
    for (const name of ['rooms', 'walls', 'floors', 'ceilings', 'windows', 'transitions', 'tvs', 'furniture'])
      for (const row of data[name]) check([1, 2].includes(row.floor), 'Неверный этаж ' + name + ':' + row.id);
    const codes = new Set();
    for (const room of data.rooms) {
      vector(room, 'p', 2);
      check(text(room.n), room.id + ' — не задано имя помещения');
      if (room.ceiling !== undefined) {
        const ceiling = get('ceilings', room.ceiling, room.id);
        check(ceiling.floor === room.floor && room.area === undefined && room.spotZ === undefined,
          room.id + ' — неверный этаж или повторная геометрия потолка');
        number(room, 'spotOffset');
      }
      if (room.area !== undefined) {
        vector(room, 'area', 4);
        const [x0, y0, x1, y1] = room.area;
        check(x0 < x1 && y0 < y1, room.id + ' — неверные границы помещения');
        number(room, 'spotZ');
      }
      if (room.nicheWall !== undefined)
        check(get('walls', room.nicheWall, room.id).floor === room.floor, room.id + ' — ниша на другом этаже');
      check(room.spotOpenX === undefined || typeof room.spotOpenX === 'boolean', room.id + ' — неверное расширение зоны света');
      if (room.code !== undefined) {
        check(text(room.code) && !codes.has(room.code) && !Object.hasOwn(Object.prototype, room.code), 'Неверный или повторный код помещения ' + room.id);
        codes.add(room.code);
      }
    }
    for (const name of ['walls', 'floors', 'ceilings', 'furniture', 'tvs']) for (const row of data[name]) {
      const dim = ['floors', 'ceilings'].includes(name) ? 2 : 3;
      vector(row, 'lo', dim); vector(row, 'hi', dim);
      check(row.lo.every((x, i) => x < row.hi[i]), row.id + ' — границы перепутаны или совпали');
      if (name === 'ceilings') number(row, 'z');
      if (name === 'walls') check(text(row.k), row.id + ' — нет типа стены');
    }
    for (const w of data.windows) {
      for (const key of ['at', 'a', 'b', 'sill', 'head']) number(w, key);
      check([0, 1].includes(w.axis) && w.a < w.b && w.sill < w.head, 'Некорректное окно ' + w.id);
    }
    for (const t of data.transitions) for (const key of ['x', 'y']) {
      vector(t, key, 2);
      check(t[key][0] < t[key][1], 'Неверные границы перехода ' + t.id);
    }
    for (const g of data.groups)
      check(text(g.n) && text(g.b) && ['power', 'light'].includes(g.k) && sections.includes(g.s), 'Неверная группа ' + g.id);
    for (const n of data.nodes) vector(n, 'p', 3);
    const routing = get('parameters', 'routing', 'Трассировка');
    for (const key of ['defaultSpotZ', 'upperSpotHeight', 'stackMinZ', 'ceilingLayerZ', 'panelWidth']) {
      number(routing, key);
      check(routing[key] > 0, 'routing — неположительное значение ' + key);
    }
    vector(routing, 'upperLiftRange', 2);
    check(routing.upperLiftRange[0] < routing.upperLiftRange[1], 'routing — неверный диапазон подъёма');
    get('nodes', routing.fanNode, routing.id);
    check([0, 1].includes(routing.fanAxis) && [-1, 1].includes(routing.fanSide), 'routing — неверная сторона веера');
    unique(routing.spotRooms, routing.id);
    for (const id of routing.spotRooms) {
      const room = get('rooms', id, routing.id);
      check(room.floor === 1 && (room.ceiling || room.area), id + ' — нет зоны света первого этажа');
    }
    const wet = get('rooms', routing.noTransit, routing.id);
    check(wet.floor === 1 && wet.ceiling && wet.nicheWall, 'routing — требуются потолок и перегородка ниши');
    const sizing = get('parameters', 'sizing', 'Нагрев');
    check(sizing.fixed === true, 'parameters:sizing — обязательна фиксация условий расчёта нагрева');
    const slab = get('rooms', sizing.openSlab, sizing.id);
    check(slab.floor === 1 && slab.area, 'sizing — нет границ помещения с открытой плитой');
    for (const key of ['smallLoad', 'fixedLoad', 'separate']) {
      unique(sizing[key], 'sizing.' + key);
      for (const id of sizing[key]) get('groups', id, 'sizing.' + key);
    }
    for (const p of data.passages) check(text(p.n), 'Нет названия прохода ' + p.id);
    const edges = new Set();
    for (const e of data.edges) {
      const a = get('nodes', e.a, e.id), b = get('nodes', e.b, e.id);
      check(a.p.filter((v, i) => v !== b.p[i]).length === 1, e.id + ' — ребро нулевой длины или вне оси');
      const k = pair(e.a, e.b);
      check(!edges.has(k), 'Повторное ребро ' + e.id + ' ' + k);
      edges.add(k);
      if (e.passage !== undefined) get('passages', e.passage, e.id);
      if (e.o !== undefined) {
        check(object(e.o) && e.o.wall === undefined, e.id + ' — проход задаётся через passage');
        for (const key of ['tan', 'fanSide', 'laneShift'])
          if (e.o[key] !== undefined) check(coordinates(e.o[key], key === 'laneShift' ? 3 : 2), e.id + ' — неверный ' + key);
      }
    }
    for (const it of data.items) {
      vector(it, 'p', 3);
      check(text(it.k) && text(it.lbl) && ['N', 'E', 'S', 'W', 'U', 'D'].includes(it.f), 'Неверная точка ' + it.id);
      const zone = get('rooms', it.zone, it.id);
      check(zone.floor === (it.floor ?? 1), it.id + ' — этаж не совпадает с помещением ' + it.zone);
      if (it.g != null) get('groups', it.g, it.id);
      else check(['panel', 'riser', 'rj'].includes(it.k), it.id + ' — не задана группа');
      if (it.extraGroups !== undefined) {
        unique(it.extraGroups, it.id);
        for (const g of it.extraGroups) get('groups', g, it.id);
      }
      if (it.links !== undefined) {
        unique(it.links, it.id);
        for (const n of it.links) get('nodes', n, it.id);
      }
      if (it.edgeId !== undefined) get('edges', it.edgeId, it.id);
      if (it.at !== undefined) {
        unique(it.at, it.id);
        check(it.edgeId === undefined && it.at.length === 2 && edges.has(pair(...it.at)), it.id + ' — неверная или двойная привязка at');
      }
      if (it.wp !== undefined) vector(it, 'wp', 2);
      if (it.stubShift !== undefined) vector(it, 'stubShift', 3);
      option(it, ['approachZ', 'portLimit', 'cores', 'keys', 'n']);
    }
    for (const c of data.cables) {
      get('groups', c.g, c.id);
      check(c.from !== c.to && ['g', 'w', 'c'].includes(c.mode), 'Неверные концы или режим ' + c.id);
      for (const id of [c.from, c.to]) {
        const it = get('items', id, c.id);
        check(it.k === 'panel' || it.k === 'riser' || it.g === c.g || it.extraGroups?.includes(c.g),
          c.id + ' — группа ' + c.g + ' не подключена к ' + id);
      }
      if (c.o !== undefined) {
        check(object(c.o), 'Неверные параметры кабеля ' + c.id);
        if (c.o.via !== undefined) {
          const via = Array.isArray(c.o.via) ? c.o.via : [c.o.via];
          check(c.mode === 'g' && via.length > 0, 'Некорректный via у ' + c.id);
          unique(via, c.id);
          for (const id of via) get('nodes', id, c.id);
        }
        if (c.o.z !== undefined) check(numeric(c.o.z), 'Неверная отметка ' + c.id);
        if (c.o.cores !== undefined) check(Number.isSafeInteger(c.o.cores) && c.o.cores > 0, 'Неверное число жил ' + c.id);
        for (const key of ['sourceBase', 'sourceLead', 'sourcePort'])
          if (c.o[key] !== undefined) check(coordinates(c.o[key], 2), c.id + ' — неверный ' + key);
      }
      option(c, ['lift', 'lowerLift']);
      if (c.noStackAt !== undefined) vector(c, 'noStackAt', 2);
    }
    for (const q of data.issues ?? []) {
      const owner = 'issues:' + q.id;
      check(text(q.t) && text(q.p) && text(q.status) && ['crit', 'warn', 'info'].includes(q.sev),
        owner + ' — нужны заголовок, текст, статус и важность');
      check(q.card === undefined || typeof q.card === 'boolean', owner + ' — card должен быть логическим');
      check(q.note === undefined || text(q.note), owner + ' — неверное примечание');
      for (const [field, name] of [['items', 'items'], ['cab', 'cables']]) if (q[field] !== undefined) {
        unique(q[field], owner);
        for (const id of q[field]) get(name, id, owner);
      }
      if (q.grp !== undefined) get('groups', q.grp, owner);
      if (q.passage !== undefined) get('passages', q.passage, owner);
      const template = [q.t, q.p, q.note].join(' ');
      const needs = key => template.includes('{{' + key + '}}');
      if (needs('boxLoad') || needs('boxCapacity'))
        check(get('items', q.items?.[0], owner).k === 'box', owner + ' — первой точкой должна быть КР');
      if (needs('height') || needs('firstX') || needs('firstY')) get('items', q.items?.[0], owner);
      if (needs('secondHeight')) get('items', q.items?.[1], owner);
      if (needs('cableBuy')) get('cables', q.cab?.[0], owner);
      if (needs('breaker') || needs('socketPosts')) get('groups', q.grp, owner);
      if (needs('passageLoad')) get('passages', q.passage, owner);
      if (q.itemSet !== undefined) check(['floor1Boxes', 'overCapacity'].includes(q.itemSet), owner + ' — неизвестный itemSet');
      if (q.cableSet !== undefined) check(['k1', 'upsized', 'floor'].includes(q.cableSet), owner + ' — неизвестный cableSet');
    }
    const stacked = new Set();
    for (const st of data.stacks) {
      unique(st.cabs, st.id);
      check(text(st.n) && st.cabs.length > 0 && st.cabs.length <= 4, 'Неверное имя или состав стопки ' + st.id);
      for (const id of st.cabs) {
        get('cables', id, st.id);
        check(!stacked.has(id), 'Кабель в нескольких стопках ' + id);
        stacked.add(id);
      }
      option(st, ['dz', 'lift', 'heightBase', 'minPitch', 'minZ', 'maxZ', 'columnShift']);
      if (st.laneAt !== undefined) check(Array.isArray(st.laneAt) && st.laneAt.every(l => coordinates(l, 4) && [0, 1].includes(l[0])), 'Неверная полоса ' + st.id);
      if (st.order !== undefined) check(st.order === 'listed', 'Неверный порядок ' + st.id);
      for (const key of ['grow', 'growIfThick']) if (st[key] !== undefined)
        check(['up', 'down', 'mid'].includes(st[key]), 'Не задано направление расширения ' + st.id);
    }
    const secondary = new Set(), drivers = new Set();
    for (const d of data.drivers) {
      const point = get('items', d.point, d.id), driver = get('items', d.driver, d.id);
      check(point.k === 'led' && point.supply === '24 В SELV', d.id + ' — неверная LED-точка ' + point.id);
      check(driver.k === 'out' && driver.supply === undefined && point.g === driver.g &&
        data.cables.some(c => c.to === driver.id && c.g === driver.g), d.id + ' — неверный выход питания драйвера ' + driver.id);
      check(!secondary.has(point.id), d.id + ' — повторная связь LED-точки ' + point.id);
      check(!drivers.has(driver.id), d.id + ' — повторная связь драйвера ' + driver.id);
      secondary.add(point.id);
      drivers.add(driver.id);
    }
    for (const it of data.items) if (it.supply === '24 В SELV')
      check(secondary.has(it.id), 'Нет драйвера LED-точки ' + it.id);
    for (const c of data.cables)
      check(!secondary.has(c.from) && !secondary.has(c.to), 'Силовой кабель ' + c.id + ' подключён к вторичной LED-точке');
  }

  // Все рабочие значения создаются заново. Вход с исходными выражениями остаётся пригоден для редактора.
  function resolve(data, validate) {
    const working = structuredClone(data);
    const refs = index(working);
    bindings(refs);
    if (validate) verify(working, refs);
    return { working, refs };
  }
  function resolveData(data) {
    return resolve(data, true).working;
  }
  // Сравнение со старыми ревизиями. Их схему уже проверило собственное ядро.
  function resolveBindings(data) {
    return resolve(data, false).working;
  }
  function validateData(data, { previous } = {}) {
    const { refs } = resolve(data, true);
    if (previous) for (const [ref, before] of index(previous)) {
      const now = refs.get(ref);
      // Сопоставляем по ID, включая удаление и добавление записи в одном плане.
      if (ref.startsWith('groups:') && now && before.b !== now.b) {
        const oldRating = breakerRating(before.b), nextRating = breakerRating(now.b);
        if (oldRating) check(nextRating > 0 && nextRating <= oldRating,
          ref + ' — нельзя повышать номинал автомата или убирать его из расчёта');
      }
      if (!before.fixed) continue;
      check(now?.fixed, 'Удалён объект или снята фиксация ' + ref);
      if (ref === 'parameters:sizing')
        check(JSON.stringify(now) === JSON.stringify(before), 'Зафиксированы условия нагрева ' + ref);
      for (const key of ['p', 'wp', 'lo', 'hi', 'z', 'x', 'y', 'a', 'b', 'at', 'sill', 'head'])
        check(JSON.stringify(now[key]) === JSON.stringify(before[key]), 'Сдвинут зафиксированный объект ' + ref);
    }
    return true;
  }
  function prepareData(data, { validate = true } = {}) {
    const { working: d, refs } = resolve(data, validate);
    const param = id => refs.get('parameters:' + id);
    const { z: F2, routeHeight } = param('floor2');
    const { x0, y0, w, h } = param('underlay');
    const routing = param('routing'), sizing = param('sizing');
    const roomRegion = id => {
      const r = refs.get('rooms:' + id), c = r.ceiling && refs.get('ceilings:' + r.ceiling);
      return {
        id, area: c ? [...c.lo, ...c.hi] : r.area,
        spotZ: c ? c.z + r.spotOffset : r.spotZ, spotOpenX: r.spotOpenX,
        niche: r.nicheWall && refs.get('walls:' + r.nicheWall).lo,
      };
    };
    const ROUTING = { ...routing, wet: roomRegion(routing.noTransit), spots: routing.spotRooms.map(roomRegion) };
    const HEATING = { ...sizing, area: roomRegion(sizing.openSlab).area };
    const GROUPS = Object.fromEntries(d.groups.map(({ id, ...g }) => [id, g]));
    const NODES = Object.fromEntries(d.nodes.map(({ id, p }) => [id, p]));
    const edgeMap = new Map(d.edges.map(e => [pair(e.a, e.b), e.id]));
    const EDGES = d.edges.map(({ a, b, o, passage }) => {
      const attrs = passage ? { ...o, wall: refs.get('passages:' + passage).n } : o;
      return attrs ? [a, b, attrs] : [a, b];
    });
    const ITEMS = d.items;
    for (const it of ITEMS) {
      if (it.edgeId) {
        const { a, b } = refs.get('edges:' + it.edgeId);
        it.at = it.reverseAt ? [b, a] : [a, b];
      } else if (it.at) it.edgeId = edgeMap.get(pair(...it.at));
    }
    const LINKS = d.cables.map(({ g, from, to, mode, o }) => o ? [g, from, to, mode, o] : [g, from, to, mode]);
    // Старые кортежи нужны для отчётов, устойчивые ссылки в расчёте — ids.
    const address = c => [c.g, c.from, c.to].join(':');
    const counts = new Map();
    for (const c of d.cables) counts.set(address(c), (counts.get(address(c)) ?? 0) + 1);
    const STACKS = d.stacks.map(({ cabs: ids, ...st }) => ({
      ...st, ids, cabs: ids.map(id => {
        const c = refs.get('cables:' + id);
        const tuple = [c.g, c.from, c.to];
        if (counts.get(address(c)) > 1 && c.o?.lbl) tuple.push(c.o.lbl);
        return tuple;
      }),
    }));
    const rect = r => [...r.lo.slice(0, 2), ...r.hi.slice(0, 2)];
    const box = r => [...rect(r), r.lo[2], r.hi[2]];
    const wall = r => [r.k, ...box(r)];
    const ceiling = r => [...rect(r), r.z];
    const room = r => [r.n, ...r.p];
    const on = (rows, floor, read) => rows.filter(r => r.floor === floor).map(read);
    const F2ROOM = Object.fromEntries(d.rooms.filter(r => r.floor === 2 && r.code).map(r => [r.code, r.roomName ?? r.n]));
    const U_SPOTS = {}, U_SOCKETS = [];
    for (const it of ITEMS) if (it.floor === 2) {
      if (it.k === 'spot') {
        const r = refs.get('rooms:' + it.zone);
        (U_SPOTS[r.code ?? r.id] ??= []).push(it.p.slice(0, 2));
      }
      if (it.k === 'sock' || it.k === 'ip')
        U_SOCKETS.push([it.id.replace(/^U_/, ''), it.g, it.p[0], it.p[1], it.p[2] - F2, it.f, it.n, it.lbl, it.at]);
    }
    return {
      collections: structuredClone(data), GROUPS, NODES, EDGES, ITEMS, LINKS, STACKS, CABLES: d.cables, EDGE_IDS: d.edges.map(e => e.id),
      NOT_ROUTED: param('unrouted').text, F2, F2Z: F2 + routeHeight, F2ROOM, UNDER: { x0, y0, w, h }, SECTIONS: [...sections],
      ROUTING, HEATING, breakerRating,
      WALLS: on(d.walls, 1, wall), U_WALLS: on(d.walls, 2, wall), FLOORS: on(d.floors, 1, rect), U_FLOORS: on(d.floors, 2, rect),
      CEILS: on(d.ceilings, 1, ceiling), U_CEILS: on(d.ceilings, 2, ceiling), FURN: d.furniture.map(box), TVS: d.tvs.map(box),
      ROOMS: on(d.rooms, 1, room), U_ROOMS: on(d.rooms, 2, room), U_SPOTS, U_SOCKETS,
      U_WINDOWS: d.windows.map(({ axis, at, a, b, sill, head }) => ({ axis, at, a, b, sill, head })),
      U_TRANSITIONS: d.transitions.map(({ x, y }) => ({ x, y })),
      U_DRIVERS: d.drivers.map(({ point, driver }) => ({ point, driver })),
    };
  }

  if (typeof module !== 'undefined') module.exports = { prepareData, validateData, resolveData, resolveBindings };
  else {
    window.HouseDataApi = { prepareData, validateData, resolveData, resolveBindings };
    window.houseCollections = Object.create(null);
    window.houseData = (key, rows) => {
      check(!Object.hasOwn(window.houseCollections, key), 'Повторная коллекция ' + key);
      window.houseCollections[key] = rows;
    };
  }
})();
