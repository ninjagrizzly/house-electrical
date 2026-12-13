// Операции меняют только копию декларативных записей. Расчёт, проверки
// трасс, сравнение и запись выполняет edit.mjs для всей транзакции сразу.
import {isDeepStrictEqual as same} from 'node:util';
import api from '../engine/data.js';
import {constraints} from './constraints.mjs';

// Вопросы, решения и реестры исключений не являются объектами редактора.
const editable = new Set(('items nodes edges passages rooms groups cables stacks drivers parameters ' +
  'walls ceilings floors windows transitions furniture tvs constraints').split(' '));
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
const list = x => Array.isArray(x) && x.length > 0;
function check(ok, message) { if (!ok) throw new Error(message); }

function collection(data,key) {
  check(editable.has(key) && Object.hasOwn(data,key), 'Нет редактируемой коллекции ' + key);
  return data[key];
}

function get(data,key,id) {
  const row = collection(data,key).find(r => r.id === id);
  check(row, 'Нет объекта ' + key + ':' + id);
  return row;
}

function add(data,key,row) {
  const rows = collection(data,key);
  check(object(row) && text(row.id), 'Нужна запись с id для ' + key);
  check(!rows.some(r => r.id === row.id), 'Повторный id ' + key + ':' + row.id);
  rows.push(row);
}

function remove(data,key,id) {
  const row = get(data,key,id);
  data[key].splice(data[key].indexOf(row),1);
}

function patch(row,{set={},unset=[]}) {
  check(object(set) && Array.isArray(unset) && unset.every(text) && (Object.keys(set).length || unset.length),
    'Нужны поля set или список unset');
  check(!Object.hasOwn(set,'id') && !unset.includes('id'), 'Нельзя менять постоянный id');
  for (const name of unset) {
    check(Object.hasOwn(row,name) && !Object.hasOwn(set,name), 'Нельзя удалить поле ' + name + ' у ' + row.id);
    delete row[name];
  }
  // При массовой правке у каждой записи собственные массивы и параметры.
  Object.assign(row,structuredClone(set));
}

function bulk(data,op) {
  check(object(op.where) && Object.keys(op.where).length, 'Для массовой правки нужен непустой фильтр where');
  const selected = collection(data,op.key).filter(row => Object.entries(op.where).every(([path,value]) => {
    const actual = path.split('.').reduce((r,k) => r != null && Object.hasOwn(r,k) ? r[k] : undefined,row);
    return same(actual,value);
  }));
  check(selected.length && (op.count === undefined || selected.length === op.count),
    'По фильтру ' + op.key + ' найдено ' + selected.length + ' объектов, ожидалось ' + (op.count ?? 'не меньше одного'));
  for (const row of selected) patch(row,op);
}

function unbound(row,path) {
  check(!Object.hasOwn(row.bind ?? {},path),row.id + ' — ' + path + ' вычисляется, сначала снимите привязку');
}

function move(row,op) {
  const axes = ['x','y','z'].filter(k => Object.hasOwn(op,k));
  check(axes.length, 'Для переноса нужны x, y или z');
  for (const axis of axes) {
    const i = 'xyz'.indexOf(axis), value = op[axis];
    check(Number.isFinite(value), 'Ожидается число ' + axis);
    unbound(row,axis);
    if (row.p && i < row.p.length) {
      unbound(row,'p.'+i);
      row.p[i] = value;
    } else if (row.lo && i < row.lo.length) {
      unbound(row,'lo.'+i);
      unbound(row,'hi.'+i);
      row.hi[i] += value - row.lo[i];
      row.lo[i] = value;
    } else if (Number.isFinite(row[axis])) row[axis] = value;
    else throw new Error('Нет координаты ' + row.id + '.' + axis);
  }
}

function box(data,id) {
  const row = get(data,'items',id);
  check(row.k === 'box',id + ' — не коробка');
  return row;
}

// Каждая новая КР получает свою связку. Разрешено питание от исходной
// коробки или от уже описанной в том же плане (цепочка без циклов).
function split(data,{id,boxes}) {
  const origin = box(data,id), parents = new Set([id]);
  check(list(boxes), 'Нужен список новых коробок boxes');
  const outgoing = new Set(data.cables.filter(c => c.from === id).map(c => c.id));
  for (const {cabs,link,...item} of boxes) {
    check(list(cabs) && object(link), 'У новой коробки нужны cabs и link');
    const from = link.from ?? id;
    check(parents.has(from) && (link.to === undefined || link.to === item.id) &&
      (link.g === undefined || link.g === origin.g), 'Неверная связка к ' + item.id);
    check((item.k === undefined || item.k === 'box') && (item.g === undefined || item.g === origin.g),
      'Новая КР должна принадлежать группе ' + origin.g);
    const child = {k:'box',f:'D',g:origin.g,zone:origin.zone,...item};
    if (origin.floor && item.floor === undefined) child.floor = origin.floor;
    if (item.edgeId === undefined && item.at === undefined) {
      for (const k of ['edgeId','reverseAt','at']) if (Object.hasOwn(origin,k)) child[k] = structuredClone(origin[k]);
    }
    add(data,'items',child);
    for (const cable of cabs) {
      check(outgoing.delete(cable), 'Кабель ' + cable + ' не отходит от ' + id + ' или уже перенесён');
      get(data,'cables',cable).from = child.id;
    }
    add(data,'cables',{mode:'g',...link,from,to:child.id,g:origin.g});
    parents.add(child.id);
  }
}

function merge(data,{id,source,cable}) {
  const target = box(data,id), old = box(data,source), bridge = get(data,'cables',cable);
  check(source !== id && target.g === old.g && bridge.g === target.g &&
    [id,source].every(k => k === bridge.from || k === bridge.to), 'Неверная связка коробок ' + cable);
  remove(data,'cables',cable);
  for (const c of data.cables) {
    if (c.from === source) c.from = id;
    if (c.to === source) c.to = id;
  }
  remove(data,'items',source);
}

function stack(data,{op,id,cable,cabs}) {
  const row = get(data,'stacks',id);
  if (op === 'stack-order') {
    check(list(cabs) && same([...row.cabs].sort(),[...cabs].sort()), 'Нужно переставить все кабели стопки ' + id);
    row.cabs = cabs;
    row.order = 'listed';
  } else if (op === 'stack-add') {
    check(text(cable) && !row.cabs.includes(cable), 'Нет ID или кабель уже в стопке ' + id);
    row.cabs.push(cable);
  } else {
    const pos = row.cabs.indexOf(cable);
    check(pos !== -1, 'Кабеля ' + cable + ' нет в стопке ' + id);
    row.cabs.splice(pos,1);
  }
}

const create = {
  'room-add':'rooms', 'group-add':'groups', 'box-add':'items', 'stack-create':'stacks',
  'constraint-add':'constraints', connect:'cables',
};

function perform(data,op) {
  check(object(op) && text(op.op), 'Ожидается операция с полем op');
  const {id,key='items'} = op;
  function fields(names) {
    const allowed = names.split(' ');
    for (const k of Object.keys(op)) check(k === 'op' || allowed.includes(k), 'Неизвестный параметр ' + k);
  }
  if (Object.hasOwn(create,op.op)) {
    fields('value');
    if (op.op === 'box-add') {
      check(op.value?.k === undefined || op.value.k === 'box', 'Ожидается КР');
      return add(data,'items',{k:'box',f:'D',...op.value});
    }
    return add(data,create[op.op],op.value);
  }
  switch (op.op) {
    case 'add':
      fields('key value');
      return add(data,op.key,op.value);
    case 'remove':
      fields('key id');
      return remove(data,op.key,id);
    case 'update':
      fields('key id set unset');
      return patch(get(data,op.key,id),op);
    case 'bulk':
      fields('key where count set unset');
      return bulk(data,op);
    case 'fix':
      fields('key id');
      get(data,key,id).fixed = true;
      return;
    case 'move':
      fields('key id x y z');
      return move(get(data,key,id),op);
    case 'move-box':
      fields('id x y z');
      return move(box(data,id),op);
    case 'resize': {
      fields('key id size');
      const row = get(data,op.key,id);
      check(row.lo && list(op.size) && op.size.length === row.lo.length &&
        op.size.every(n => Number.isFinite(n) && n > 0), 'Неверные размеры ' + id);
      for (const i of row.lo.keys()) {
        unbound(row,'lo.'+i);
        unbound(row,'hi.'+i);
      }
      row.hi = row.lo.map((n,i) => n + op.size[i]);
      return;
    }
    case 'bind': {
      fields('key id bind');
      const row = get(data,key,id);
      check(object(op.bind) && Object.keys(op.bind).length, 'Укажите привязки bind');
      for (const expr of Object.values(op.bind))
        check(object(expr) && Object.keys(expr).every(k => ['ref','field','factor','offset'].includes(k)),
          'Допустимые поля привязки — ref, field, factor и offset');
      row.bind = {...row.bind,...op.bind};
      return;
    }
    case 'unbind': {
      fields('key id field');
      const row = get(data,key,id);
      check(text(op.field) && Object.hasOwn(row.bind ?? {},op.field), 'Нет привязки ' + id + '.' + op.field);
      delete row.bind[op.field];
      if (!Object.keys(row.bind).length) delete row.bind;
      return;
    }
    case 'trunk':
      fields('nodes edges');
      check(list(op.edges) && (op.nodes === undefined || Array.isArray(op.nodes)), 'Нужны рёбра edges и необязательные узлы nodes');
      for (const node of op.nodes ?? []) add(data,'nodes',node);
      for (const edge of op.edges) add(data,'edges',edge);
      return;
    case 'group': {
      fields('id g cable from');
      const row = get(data,'items',id);
      check(text(op.g), 'Нужна группа g');
      if (op.cable !== undefined) {
        const c = get(data,'cables',op.cable);
        check(c.to === id && c.g === row.g, 'Нужен входящий кабель основной группы ' + id);
        c.g = op.g;
        if (op.from !== undefined) c.from = op.from;
      } else check(op.from === undefined, 'Для смены питания укажите cable');
      row.g = op.g;
      return;
    }
    case 'reconnect': {
      fields('id from to g');
      const {op:name,id:ref,...set} = op;
      return patch(get(data,'cables',ref),{set});
    }
    case 'reroute': {
      fields('id via');
      const row = get(data,'cables',id);
      check(Object.hasOwn(op,'via'), 'Нужен via, для снятия маршрута укажите null');
      if (op.via === null) {
        check(row.o?.via !== undefined, 'Нет via у ' + id);
        delete row.o.via;
        if (!Object.keys(row.o).length) delete row.o;
      } else (row.o ??= {}).via = op.via;
      return;
    }
    case 'split-box':
      fields('id boxes');
      return split(data,op);
    case 'merge-box':
      fields('id source cable');
      return merge(data,op);
    case 'stack-add':
    case 'stack-remove':
    case 'stack-order':
      fields(op.op === 'stack-order' ? 'id cabs' : 'id cable');
      return stack(data,op);
    case 'constraint-update':
      fields('id set unset');
      return patch(get(data,'constraints',id),op);
    case 'constraint-remove':
      fields('id');
      return remove(data,'constraints',id);
    default: throw new Error('Неизвестная операция ' + op.op);
  }
}

function protect(before,after) {
  // Защита по исходной версии действует и для общих команд, в том числе
  // пары remove/add с тем же ID и попытки снять фиксацию перед переносом.
  for (const [key,rows] of Object.entries(before)) for (const row of rows) {
    if (row.fixed || (key === 'constraints' && row.level === 'hard'))
      check(same(row,after[key].find(r => r.id === row.id)), 'Зафиксирован объект или правило ' + key + ':' + row.id);
  }
  for (const row of after.stacks) if (row.mixedReason !== undefined) {
    const prev = before.stacks.find(s => s.id === row.id);
    const signature = (data,id) => {
      const {g,from,to} = get(data,'cables',id);
      return [g,from,to,get(data,'groups',g).k];
    };
    check(prev?.mixedReason === row.mixedReason && row.cabs.every(id => prev.cabs.includes(id) &&
      same(signature(before,id),signature(after,id))), 'Нельзя расширить исключение mixedReason ' + row.id);
  }
}

// При первой явной фиксации запоминаем результат выражений в конечном
// варианте. В дальнейшем движение связанной стены вызовет ошибку в ядре.
function captureBindings(before,after,plan) {
  const pending = [];
  for (const {op,key='items',id} of plan) if (op === 'fix') {
    const row = after[key].find(r => r.id === id);
    if (!row?.fixed || !row.bind || before[key].some(r => r.id === id && r.fixed)) continue;
    delete row.fixed;
    pending.push([key,row]);
  }
  if (!pending.length) return;
  const resolved = api.resolveData(after);
  for (const [key,row] of pending) Object.assign(row,get(resolved,key,row.id),{fixed:true});
}

export function applyOperations(data,operations) {
  check(list(operations), 'Нужен непустой массив операций');
  // Редактор принимает только то, что можно без потерь записать в JSON.
  const plan = JSON.parse(JSON.stringify(operations,(k,v) => {
    check(k !== '__proto__', 'Недопустимый ключ ' + k);
    return v;
  }));
  check(same(plan,operations), 'Некорректные значения в плане, ожидается JSON');
  const next = structuredClone(data);
  for (const [i,op] of plan.entries()) {
    try { perform(next,op); }
    catch (err) { throw new Error('Операция ' + (i+1) + ' (' + op?.op + ') — ' + err.message,{cause:err}); }
  }
  captureBindings(data,next,plan);
  api.validateData(next,{previous:data});
  protect(data,next);
  if (!same(next.constraints,data.constraints)) constraints(next);
  return next;
}
