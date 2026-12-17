// Каждое предложение пересчитывается из исходных коллекций. Применение
// повторяет полную проверку, даже если в плане сохранился результат preview.
import {isDeepStrictEqual as same} from 'node:util';
import {calculate} from '../engine/index.js';
import api from '../engine/data.js';
import {readData, MODEL_DIR} from '../tools/data.mjs';
import {applyOperations} from './operations.mjs';
import {validate} from './validation.mjs';
import {diffModels, moved, formatDiff} from './diff.mjs';
import {saveChanges,revision} from './store.mjs';

export function normalizePlan(input) {
  if (Array.isArray(input)) input={operations:input};
  else if (input?.op) input={operations:[input]};
  if (!Array.isArray(input?.operations) || !input.operations.length)
    throw new Error('Нужна операция или непустой массив operations');
  if (input.lock != null && (!Array.isArray(input.lock) || !input.lock.every(id => typeof id === 'string')))
    throw new Error('lock должен содержать ID объектов');
  return input;
}

export function locks(before,after,lock=[]) {
  const errors=[], fixed=new Set(lock);
  for (const [key,rows] of Object.entries(before.data)) {
    for (const r of rows) if (r.fixed) fixed.add(key+':'+r.id);
  }
  const frozen = new Set();
  if (!fixed.size) return [];
  const aData = api.resolveData(before.data), bData = api.resolveData(after.data);
  for (const ref of fixed) {
    const parts = ref.split(':');
    const matches = Object.entries(before.data).flatMap(([key,rows]) => rows
      .filter(r => [key+':'+r.id,r.id].includes(ref)).map(r => [key,r]));
    if (matches.length !== 1 || parts.length>2) throw new Error('Нужна однозначная ссылка фиксации ' + ref);
    const [key,r]=matches[0], id=r.id;
    const next=after.data[key]?.find(x => x.id===id);
    if (!same(r,next) || !same(aData[key].find(x=>x.id===id),bData[key].find(x=>x.id===id))) errors.push(ref);
    if (key==='items' && !same(before.IT.get(id)?.p,after.IT.get(id)?.p)) errors.push(ref);
    if (key==='nodes' && !same(before.NODES[id],after.NODES[id])) errors.push(ref);
    if (key==='groups') {
      const members = m => m.items.filter(it => it.g===id || it.extraGroups?.includes(id));
      if (!same(members(aData),members(bData)) || !same(members(before.data),members(after.data))) errors.push(ref);
      for (const model of [before,after]) for (const c of model.CAB) if (c.g===id) frozen.add(c.id);
    }
    if (key==='stacks') for (const cid of r.cabs) frozen.add(cid);
    if (key==='cables') frozen.add(id);
  }
  for (const id of frozen) {
    const a=before.CAB_BY_ID.get(id), b=after.CAB_BY_ID.get(id);
    if (!a || !b || !same(before.data.cables.find(c=>c.id===id),after.data.cables.find(c=>c.id===id)) ||
        !same(aData.cables.find(c=>c.id===id),bData.cables.find(c=>c.id===id)) || a.g!==b.g || a.from!==b.from || a.to!==b.to || a.type!==b.type ||
        !same(a.walls,b.walls) || a.len!==b.len || moved(before,after,a,b).length) errors.push('cables:'+id);
  }
  return [...new Set(errors)];
}

export function preview(before,input,{mode='full',details=true,failFast=false}={}) {
  const plan = normalizePlan(input), base=revision(before.data);
  if (plan.base && plan.base!==base) throw new Error('План создан для другой версии модели');
  const data=applyOperations(before.data,plan.operations);
  const after=calculate(data);
  const blocked=locks(before,after,plan.lock);
  const diff=diffModels(before,after,{details});
  const ids=diff.direct.some(r=>r.change==='remove') ? [] : diff.direct.map(r=>r.key+':'+r.id);
  const validation=validate(after,{mode,ids,failFast});
  if (blocked.length) {
    validation.ok=false;
    validation.errors.push({id:'locked',name:'Нарушена фиксация',lines:blocked});
  }
  // Изменение состава транзита даже у ранее проблемной КР не должно
  // молча расширять исключение на новые кабели.
  if (diff.conflicts?.added.length) {
    validation.ok=false;
    validation.errors.push({id:'new-conflicts',name:'Новые коллизии',lines:diff.conflicts.added});
  }
  const report={ok:validation.ok,base,plan:{...plan,base},blocked,diff,validation};
  return {after,report};
}

export function apply(input,{dir=MODEL_DIR}={}) {
  const before=calculate(readData(dir));
  const {after,report}=preview(before,input);
  if (report.ok) report.saved=saveChanges(before.data,after.data,{dir});
  return report;
}

export function formatReview(r) {
  const errorText = e => {
    const bad = e.lines.filter(line=>line.startsWith('✗'));
    return e.name+' · '+(bad.length ? bad : e.lines).join(' ').split('\n').slice(0,3).join(' ').slice(0,380);
  };
  return [r.ok ? r.saved ? 'Сохранено' : 'Проверки пройдены, без записи' : 'Отклонено, без записи',
    formatDiff(r.diff),...r.validation.errors.map(errorText),
    ...r.validation.warnings.map(w => 'Предпочтение · '+w.reason),
    ...(r.saved ? [r.saved.files.join(', ')] : [])].join('\n');
}
