// Индекс строится для одного рассчитанного варианта. Все ключи внутри графа квалифицированы.
(function(){
'use strict';
const node = typeof module !== 'undefined' && module.exports;
const dataApi = node ? require('./data.js') : window.HouseDataApi;

const unique = xs => [...new Set(xs.filter(x => x != null))];
const kinds = { rooms:'room', groups:'group', items:'item', nodes:'node', edges:'edge', cables:'cable',
  stacks:'stack', passages:'passage', walls:'wall', ceilings:'ceiling', floors:'floor', furniture:'furniture',
  tvs:'tv', windows:'window', transitions:'transition', drivers:'driver', parameters:'parameter',
  constraints:'constraint', issues:'issue' };
const labels = { ceilings:'Потолок', floors:'Пол', furniture:'Мебель', tvs:'ТВ', windows:'Окно',
  transitions:'Область поднятого прохода' };
const norm = s => String(s).toLowerCase().replaceAll('ё','е').trim();

function geometry(m, kind, d) {
  if (kind === 'room') return { xy: d.p, zone: d.id };
  if (Array.isArray(d.p) && d.p.length === 3) return { p: d.p };
  if (kind === 'edge') return { bounds: [m.NODES[d.a],m.NODES[d.b]] };
  if (kind === 'window') {
    const { axis, at, a, b, sill, head } = d;
    return { bounds: axis === 0 ? [[a,at,sill],[b,at+300,head]] : [[at,a,sill],[at+300,b,head]] };
  }
  // Те же границы верхнего перехода, что в tools/check-routes.mjs.
  if (kind === 'transition') return { bounds: [[d.x[0],d.y[0],m.F2+2850],[d.x[1],d.y[1],m.F2+3040]] };
  if (d.lo && d.hi) {
    const z = d.z ?? (d.floor === 2 ? m.F2 : 0);
    return { bounds: [d.lo,d.hi].map(p => p.length === 2 ? [...p,z] : p) };
  }
  return {};
}

// Оцениваем риск для существующего положения конструкции, не утверждая наличие коллизии.
// Потолки и полы влияют на всю проекцию. У стены важны и спуски в пределах допуска 60 мм.
function structuralNeighbors(m, row, rows) {
  const [lo,hi] = row.bounds;
  const plan = ['ceiling','floor'].includes(row.kind);
  const gap = ['wall','window'].includes(row.kind) ? 60 : 0;
  function overlaps(a,b) {
    if (plan && (row.floor === 2 ? Math.max(a[2],b[2]) < m.F2 : Math.min(a[2],b[2]) >= m.F2)) return false;
    return lo.every((x,i) => (plan && i === 2) ||
      (Math.max(a[i],b[i]) >= x-gap && Math.min(a[i],b[i]) <= hi[i]+gap));
  }
  const refs = rows.filter(r => r.p && overlaps(r.p,r.p)).map(r => r.ref);
  for (const c of m.CAB) {
    const pts = m.offsetPts(c,20);
    if (c.segs.some(s => overlaps(s.a,s.b)) || pts.some((p,i) => i && overlaps(pts[i-1],p)))
      refs.push('cables:' + c.id);
  }
  return refs;
}

// Команды передают подпись старого формата и набор проверок из tools/.
// Страница строит тот же граф без загрузки инструментов Node.
function buildDependencyIndex(m, { cabKey = c => [c.g, c.from + ' → ' + c.to, c.o?.lbl].filter(Boolean).join(' '),
    createChecks } = {}) {
  const { data } = m;
  if (!data) throw new Error('Для контекста нужен расчёт коллекций model/');
  const records = new Map(), byId = new Map();
  const resolved = Object.values(data).some(arr => arr.some(d => d.bind)) ? dataApi.resolveBindings(data) : data;
  const cable = id => m.CAB_BY_ID.get(id);
  const get = (key,id) => records.get(key + ':' + id);
  const add = (collection,id,props) => {
    const ref = collection + ':' + id;
    if (records.has(ref)) throw new Error('Повторный ID ' + ref);
    const row = { id, ref, collection, source:'model/' + collection + '.js',
      refs:[], dependents:[], cables:[], ...props };
    records.set(ref,row);
    if (!byId.has(id)) byId.set(id,[]);
    byId.get(id).push(row);
  };
  for (const [collection, list] of Object.entries(resolved)) for (const [i,d] of list.entries()) {
    const kind = collection === 'items' ? d.k : kinds[collection] ?? collection;
    let label = d.lbl ?? d.n ?? d.t ?? d.reason ?? labels[collection] ?? d.id;
    if (kind === 'cable') label = cabKey(cable(d.id));
    if (kind === 'edge') label = d.a + '–' + d.b;
    if (kind === 'wall') label = d.k === 'beam' ? 'Балка' : 'Стена ' + d.k;
    if (kind === 'driver') label = d.point + ' → ' + d.driver;
    const input = data[collection][i];
    add(collection,d.id,{ kind, label, input, data: collection === 'items' ? m.IT.get(d.id) : d,
      zone:d.zone, floor:d.floor ?? (collection === 'items' ? 1 : collection === 'cables' ? cable(d.id).floor : undefined),
      ...geometry(m,kind,d) });
    for (const [field, binding] of Object.entries(input.bind ?? {})) {
      const owner = collection + ':' + d.id;
      add('bindings',owner + ':' + field,{ kind:'binding', label:owner + '.' + field,
        source:'model/' + collection + '.js', data:{ owner, field, binding } });
    }
  }

  const rows = [...records.values()];
  const link = (row, ref) => {
    const source = records.get(ref);
    if (!source) throw new Error('Потеряна связь ' + row.ref + ' → ' + ref);
    if (row.refs.includes(ref)) return;
    row.refs.push(ref);
    source.dependents.push(row.ref);
  };
  const issueMap = new Map([...(m.allIssues ?? []),...m.ISSUES].filter(i => i.id).map(i => [i.id,i]));
  for (const r of rows) {
    const d = r.data;
    const refs = (name,...ids) => unique(ids.flat()).forEach(id => link(r,name + ':' + id));
    switch (r.collection) {
      case 'rooms':
        refs('ceilings',d.ceiling);
        refs('walls',d.nicheWall);
        break;
      case 'parameters':
        if (d.id === 'routing') {
          refs('rooms',d.noTransit,d.spotRooms);
          refs('nodes',d.fanNode);
        }
        if (d.id === 'sizing') {
          refs('rooms',d.openSlab);
          refs('groups',d.smallLoad,d.fixedLoad,d.separate);
        }
        break;
      case 'items':
        refs('groups',d.g,d.extraGroups);
        refs('rooms',d.zone);
        refs('edges',d.edgeId);
        refs('nodes',d.links);
        break;
      case 'edges':
        refs('nodes',d.a,d.b);
        refs('passages',d.passage);
        if (d.passage) r.label += ' · ' + get('passages',d.passage).label;
        break;
      case 'cables': {
        refs('groups',d.g);
        refs('items',d.from,d.to);
        refs('nodes',d.o?.via);
        const c = cable(d.id);
        refs('edges',c.segs.map(q => q.e?.edgeId));
        refs('parameters','routing','sizing');
        if (c.floor === 2) refs('parameters','floor2');
        r.k1 = c.k1;
        break;
      }
      case 'stacks': refs('cables',d.cabs); break;
      case 'drivers':
        refs('items',d.point,d.driver);
        link(get('items',d.point),'items:' + d.driver);
        break;
      case 'constraints': link(r,d.target); break;
      case 'issues': {
        const issue = issueMap.get(d.id) ?? d;
        r.label = issue.t ?? r.label;
        r.data = { ...d, ...issue };
        refs('items',issue.items,d.items);
        refs('groups',issue.grp,d.grp);
        refs('cables',issue.cab,d.cab);
        refs('passages',d.passage);
        break;
      }
      case 'bindings': {
        const owner = records.get(d.owner);
        link(r,d.binding.ref);
        link(owner,r.ref);
        link(owner,d.binding.ref);
        break;
      }
    }
  }

  // Связанные кабели и область влияния различаются. Например, точка проецируется на
  // ребро, но её кабель может сразу уйти к соседнему узлу, не занимая само ребро.
  for (const r of rows) {
    if (r.kind === 'cable') r.cables = [r.id];
    else if (r.kind === 'stack') r.cables = [...r.data.cabs];
    else r.cables = r.dependents.map(k => records.get(k)).filter(x => x.kind === 'cable').map(x => x.id);
  }
  const links = list => list.map(key => records.get(key));
  for (const r of rows) {
    if (['node','room','passage'].includes(r.kind)) {
      const next = links(r.dependents).filter(t => ['items','edges'].includes(t.collection));
      r.cables = unique([...r.cables,...next.flatMap(t => t.cables)]);
    }
  }
  for (const r of rows) {
    if (['driver','issue','constraint'].includes(r.kind)) r.cables = unique(links(r.refs).flatMap(t => t.cables));
    r.zones = unique([r.zone,...r.cables.flatMap(id => {
      const c = cable(id);
      return [get('items',c.from).zone,get('items',c.to).zone];
    })]);
  }
  function find(key) {
    const exact = records.get(key.replace(/^node:/,'nodes:'));
    if (exact) return exact;
    const same = byId.get(key);
    // Совместимость короткой команды inspect U_O1 с исходными точками проекта.
    if (same?.length === 2 && get('items',key) && get('nodes',key)) return get('items',key);
    const matches = same ?? rows.filter(r => norm(r.id) === norm(key) || norm(r.label) === norm(key));
    if (matches.length === 1) return matches[0];
    if (matches.length) throw new Error('Уточните ID объекта · ' + matches.map(r => r.ref).join(', '));
    throw new Error('Не найден объект «' + key + '». Уточните ID через search');
  }
  function affected(key) {
    const root = find(key);
    const linked = new Set([root.ref]), spatial = new Set(), mentioned = new Set();
    for (const ref of linked) {
      const row = records.get(ref);
      for (const next of row.dependents) {
        // Упоминание ID в настройках не означает изменения общих правил
        // для дома. Сами параметры и их вычисляемые привязки раскрываем
        // полностью, для местной правки оставляем ссылку на настройку.
        if (records.get(next).kind==='parameter' && row.kind!=='binding') mentioned.add(next);
        else linked.add(next);
      }
      if (['stack','driver'].includes(row.kind))
        for (const id of row.cables) linked.add('cables:' + id);
      if (row.bounds && row.kind !== 'edge') {
        for (const item of structuralNeighbors(m,row,rows)) { spatial.add(item); linked.add(item); }
      }
    }
    for (const ref of mentioned) linked.add(ref);
    const objects = links([...linked]);
    const primary = unique([...root.cables, ...objects.filter(r => r.kind === 'cable').map(r => r.id)]);
    const related = new Set(primary);
    for (const id of primary) for (const q of cable(id).segs)
      for (const other of q.run.iv.keys()) related.add(other);
    const cables = [...related];
    const floors = new Set(objects.map(r => r.floor).filter(Boolean));
    for (const id of cables) {
      const c = cable(id);
      floors.add(c.floor);
      if (c.floor === 2 && c.segs.some(q => q.a[2] < m.F2 || q.b[2] < m.F2)) floors.add(1);
    }
    const first = !floors.size || floors.has(1), second = !floors.size || floors.has(2);
    const checks = createChecks?.(m).map(c => c.id).filter(id => id !== 'montage' &&
      (second || id !== 'floor2') && (first || !['kitchen','hall','k1','floor1','contacts'].includes(id)));
    linked.delete(root.ref);
    return { refs:[...linked], spatial:[...spatial], primary, cables, checks };
  }
  return { m, records, rows, find, get, cable, affected };
}

if (node) module.exports = { buildDependencyIndex };
else window.HouseDependencies = { buildDependencyIndex };
})();
