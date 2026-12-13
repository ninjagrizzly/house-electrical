// Поиск ничего не записывает. В результат включается только план, прошедший
// полный preview редактора, включая фиксации, исключения и косвенные изменения.
import {isDeepStrictEqual as same} from 'node:util';
import {normalizePlan,locks,preview} from './edit.mjs';
import {revision} from './store.mjs';
import {parseSpacing} from '../tools/check-cli.mjs';
import {buildDependencyIndex} from './dependencies.mjs';
import {candidates} from './search/candidates.mjs';
import {criteria,measurements} from './search/metrics.mjs';

const txt=x=>typeof x==='string' && x.trim().length>0;
const keys='radius step axis zone allow spacing lock prefer prices limit iterations time plans json verbose out'.split(' ');
function list(value,key) {
  const rows=typeof value==='string'?value.split(',').map(s=>s.trim()):value;
  if (!Array.isArray(rows) || !rows.every(txt)) throw new Error('Нужен список '+key);
  return [...new Set(rows)];
}

function settings(m,kind,id,options) {
  for (const k of Object.keys(options)) if (!keys.includes(k)) throw new Error('Неизвестный параметр поиска '+k);
  const number=(key,def,min=1) => {
    if (!Object.hasOwn(options,key)) return def;
    const raw=options[key], n=Number(raw);
    if ((!txt(raw) && typeof raw!=='number') || !Number.isSafeInteger(n) || n<min)
      throw new Error('Параметр '+key+' должен быть целым от '+min);
    return n;
  };
  const plans=options.plans;
  if (plans!==undefined && (!Array.isArray(plans) || !plans.length)) throw new Error('Нужен непустой массив plans');
  if (kind==='plans' && !plans) throw new Error('Для сравнения нужен массив plans');
  const lock=list(options.lock??[],'lock'), allow=list(options.allow??[],'allow');
  if (Object.hasOwn(options,'allow') && !allow.length) throw new Error('Пустой список allow');
  if (lock.length) locks(m,m,lock);
  const prefer=list(options.prefer??['soft','length','purchase','minimal-changes'],'prefer');
  if (!prefer.length || prefer.some(p=>!Object.hasOwn(criteria,p)))
    throw new Error('Порядок prefer · '+Object.keys(criteria).join(', '));
  if (!prefer.includes('soft')) prefer.push('soft');
  const prices=options.prices;
  if (prefer.includes('cost') && !prices) throw new Error('Для cost нужны цены за метр в prices');
  if (prices!==undefined && (!prices || Array.isArray(prices) || typeof prices!=='object' ||
      Object.values(prices).some(v=>!Number.isFinite(v) || v<0))) throw new Error('В prices нужны неотрицательные числовые цены');
  const zone=options.zone;
  if (zone!==undefined && !m.data.rooms.some(r=>r.id===zone)) throw new Error('Нет помещения '+zone);
  const axis=options.axis??'xy';
  if (!['x','y','xy','yx'].includes(axis)) throw new Error('Оси поиска x, y или xy');
  const radius=number('radius',kind==='height'?55:500,0);
  const stack=kind==='height' && m.data.stacks.find(s=>s.id===id);
  const step=number('step',stack?(stack.dz??20):Math.max(1,Math.min(5,radius)));
  if (plans && ['axis','radius','step'].some(k=>Object.hasOwn(options,k)))
    throw new Error('Для готовых plans задайте область правок через allow и zone, без параметров генератора');
  if (!plans) {
    if (options.axis!==undefined && !['box','split','trunk'].includes(kind)) throw new Error('Ось применима к box, split или trunk');
    if (options.step!==undefined && !['box','split','trunk','height'].includes(kind)) throw new Error('Шаг применим к box, split, trunk или height');
    if (options.radius!==undefined && kind==='stack') throw new Error('Для состава стопки задайте область через allow или zone');
  }
  return {lock,allow,prefer,plans,zone,prices,radius,axis,step,spacing:parseSpacing(options.spacing??20),
    limit:number('limit',5),iterations:number('iterations',plans?.length??30),time:number('time',null)};
}

// Разрешения проверяем по изменениям данных, а не по имени операции:
// bulk, произвольные update и составные планы проходят одну проверку.
function denied(a,b,path,allow) {
  if (allow.includes(path) || same(a,b)) return;
  const nested=x=>x && typeof x==='object';
  if (nested(a) && b===undefined || nested(b) && a===undefined) {
    // o.via может быть первым или последним полем вложенной записи.
    if (a===undefined) a=Array.isArray(b)?[]:{};
    if (b===undefined) b=Array.isArray(a)?[]:{};
    if (same(a,b)) return path;
  }
  if (nested(a) && nested(b) && Array.isArray(a)===Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a),...Object.keys(b)])) {
      const rejected=denied(a[k],b[k],path+'.'+k,allow);
      if (rejected) return rejected;
    }
    return;
  }
  return path;
}

function scope(before,{allow,zone}) {
  const old=zone && buildDependencyIndex(before);
  const inZone=row=>row.zone!=null ? row.zone===zone : row.zones.includes(zone);
  return (after,diff)=>{
    const changed=diff.direct;
    if (!changed.length) return 'Нет изменений входных данных';
    const next=zone && buildDependencyIndex(after);
    // Даже при изменении полей через remove + add порядок оставшихся
    // записей должен совпасть. Он влияет на выбор пути при равенстве длин.
    if (allow.length) for (const key of new Set(changed.map(r=>r.key))) {
      const kept=m=>m.data[key].map(r=>r.id).filter(id=>!allow.includes(key+':'+id));
      if (!same(kept(before),kept(after))) return 'Состав или порядок вне allow · '+key;
    }
    for (const {key,id,change} of changed) {
      if (key==='constraints') return 'Поиск не меняет ограничения';
      if (allow.length) {
        const row=m=>m.data[key].find(r=>r.id===id);
        const path=denied(row(before),row(after),key+':'+id,allow);
        if (path) return 'Параметр вне allow · '+path;
      }
      if (zone) {
        // Явное помещение важнее дальнего конца кабеля. Проверяем обе
        // версии, чтобы присвоение новой zone само не разрешало перенос.
        if ((change!=='add' && !inZone(old.get(key,id))) ||
            (change!=='remove' && !inZone(next.get(key,id))))
          return 'Вне помещения '+zone+' · '+key+':'+id;
      }
    }
  };
}

function failure(report) {
  const e=report.validation.errors.find(e=>e.id==='locked')??report.validation.errors[0];
  const example=e.lines.find(line=>line.startsWith('✗'))??e.lines[0]??'';
  return {rule:e.id,reason:[e.name,example].filter(Boolean).join(' · ').slice(0,500),doc:e.doc};
}

function clonePlan(candidate,base,lock) {
  const p=normalizePlan(candidate);
  if (p.base && p.base!==base) throw new Error('План создан для другой версии модели');
  return {base,operations:structuredClone(p.operations),lock:[...new Set([...lock,...(p.lock??[])])]};
}

export function optimize(before,kind,id,options={}) {
  const start=performance.now(), cfg=settings(before,kind,id,options);
  const base=revision(before.data), within=scope(before,cfg);
  const {plans,...parameters}=cfg;
  const gen=candidates(before,kind,id,cfg), seen=new Set(), ranked=[], rejected=[], variants=[];
  const stats={iterations:0,duplicates:0,local:0,full:0,unverified:0};
  const elapsed=()=>performance.now()-start;
  const expired=()=>cfg.time!==null && elapsed()>=cfg.time;
  const score=measurements(before,cfg);
  let stop='iterations', empty;
  for (let i=1;i<=cfg.iterations;i++) {
    // Оставляем часть бюджета на полную проверку хотя бы одного лидера.
    if (expired() || (ranked.length && cfg.time!==null && elapsed()>=cfg.time/2)) { stop='time'; break; }
    const candidate=gen.next();
    if (candidate.done) { stop='candidates'; empty=candidate.value; break; }
    stats.iterations=i;
    let plan;
    try {
      plan=clonePlan(candidate.value,base,cfg.lock);
      const signature=JSON.stringify(plan);
      if (seen.has(signature)) {
        stats.duplicates++;
        rejected.push({iteration:i,rule:'duplicate',reason:'Повтор плана'});
        continue;
      }
      seen.add(signature);
      stats.local++;
      const {after,report}=preview(before,plan,{mode:'local',details:false,failFast:true});
      if (!report.ok) { rejected.push({iteration:i,operations:plan.operations,...failure(report)}); continue; }
      const reason=within(after,report.diff);
      if (reason) { rejected.push({iteration:i,operations:plan.operations,rule:'scope',reason}); continue; }
      if (!plans && kind==='height' && !report.diff.routes.length) {
        rejected.push({iteration:i,operations:plan.operations,rule:'height',reason:'Поправка не изменила высоту трасс'});
        continue;
      }
      ranked.push({iteration:i,plan,metrics:score.measure(after,report)});
    } catch (e) {
      rejected.push({iteration:i,rule:'input',reason:e.message});
    }
  }
  if (plans?.length===stats.iterations) stop='candidates';
  stats.selectionMs=elapsed();
  // Место в очереди определяется точными ключами сравнения. Ни один
  // результат только локального отбора не возвращаем как пригодный.
  for (const {iteration,plan} of ranked.sort(score.compare)) {
    if (variants.length===cfg.limit) break;
    if (expired()) { stop='time'; break; }
    stats.full++;
    try {
      const {after,report}=preview(before,plan,{mode:'full',details:true,failFast:true});
      if (!report.ok) { rejected.push({iteration,operations:plan.operations,...failure(report)}); continue; }
      const {diff,validation}=report, metrics=score.measure(after,report);
      const delta=Object.fromEntries(Object.keys(metrics).map(k=>[k,metrics[k]-score.baseline[k]]));
      variants.push({iteration,plan,metrics,delta,diff,validation});
    } catch (e) {
      rejected.push({iteration,rule:'full',reason:e.message});
    }
  }
  stats.unverified=ranked.length-stats.full;
  stats.elapsedMs=elapsed();
  stats.fullMs=stats.elapsedMs-stats.selectionMs;
  const result={kind,id,base,parameters,baseline:score.baseline,stats,stop,
    rejected:rejected.sort((a,b)=>a.iteration-b.iteration),variants};
  if (!variants.length) result.message=[
    stats.iterations?'Допустимый вариант не найден':empty??(stop==='time'?'Поиск не успел начать проверку':'Нет кандидатов в заданной области'),
    stop==='time'?'Остановлено по времени':stop==='iterations'?'Исчерпан лимит итераций':'Перебор завершён',
    'Отсутствие решения не доказано',
  ].join('. ');
  return result;
}

const signed=n=>(n>0?'+':'')+n;
export function formatOptimization(result,{verbose=false}={}) {
  const {stats,variants,parameters,rejected,stop}=result;
  const lines=[
    'Поиск без записи · итераций '+stats.iterations+' · на полной проверке '+stats.full+' · выдано '+variants.length+
      ' · '+Math.round(stats.elapsedMs)+' мс · '+({time:'лимит времени',iterations:'лимит итераций',candidates:'конец перебора'})[stop],
    'Приоритеты · '+parameters.prefer.join(' → '),
  ];
  if (result.message) lines.push(result.message);
  variants.forEach(({iteration,plan,metrics:m,delta:d,validation},i)=>{
    lines.push((i+1)+'. Итерация '+iteration+' · '+JSON.stringify(plan.operations),
      '   Длина '+signed(d.lengthMm)+' мм · закупка '+signed(+d.buyM.toFixed(6))+' м'+
      (m.cost===undefined?'':' · стоимость '+signed(+d.cost.toFixed(6)))+
      ' · прямых правок '+m.direct+' · косвенных '+m.indirect+' · трасс изменено '+m.routes,
      '   Пересечения '+signed(d.crossings)+' · проходы '+signed(d.passages)+' · оценка монтажа '+signed(d.installation)+
      ' · предпочтений нарушено '+validation.warnings.length);
    if (verbose) for (const w of validation.warnings) lines.push('   '+w.reason);
  });
  if (rejected.length) {
    lines.push('Отклонено · '+rejected.length);
    for (const r of verbose?rejected:rejected.slice(0,3))
      lines.push('   '+r.iteration+' · '+r.rule+' · '+r.reason+(verbose && r.operations?' · '+JSON.stringify(r.operations):''));
  }
  return lines.join('\n');
}
