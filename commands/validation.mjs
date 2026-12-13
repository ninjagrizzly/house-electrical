// Правила из основного запуска используются без подмен и в расчёте вариантов.
import { createChecks, evaluateCheck } from '../проверка-трасс.mjs';
import { floor1Contacts } from '../tools/check-floor1.mjs';
import { floor2Contacts } from '../tools/check-floor2.mjs';
import { KNOWN_CONTACTS } from '../tools/check-floor1-audit.mjs';
import { cabKey } from '../tools/model.mjs';
import { constraints } from './constraints.mjs';
export { constraints };

import { buildDependencyIndex } from './dependencies.mjs';

function scope(model,ids) {
  const index = buildDependencyIndex(model);
  const domains = ids.map(id => index.affected(id));
  return { cables:new Set(domains.flatMap(d => d.cables)), checks:new Set(domains.flatMap(d => d.checks)) };
}

function localCheck(model, cables) {
  const ids = new Set(cables.map(c => c.id));
  const targets = new Set(cables.filter(c => c.floor === 1).map(c => c.to));
  const lines = [];
  if (targets.size) {
    const floor = {...model,CAB:model.CAB.filter(c => c.floor === 1)};
    for (const h of floor1Contacts(floor,20,{targets,detail:true})) {
      if (KNOWN_CONTACTS.has([cabKey(h.a),cabKey(h.b)].sort().join(' / '))) continue;
      if ([h.a,h.b].every(c => [c.from,c.to].includes('PANEL')) && h.hi[2] <= model.IT.get('PANEL').p[2]+0.5) continue;
      lines.push(h.text);
    }
  }
  for (const h of floor2Contacts(model,20)) {
    if (h.ids.some(id => ids.has(id))) lines.push(h.ids.join(' / ') + ' у [' + h.at + ']');
  }
  return {failed:lines.length > 0,lines};
}

// local — быстрая диагностика при 20 мм, affected — этапы зависимых этажей,
// full — тот же полный реестр, что у npm run check. Успех local не разрешает запись.
export function validate(model,{mode='full',ids=[],failFast=false}={}) {
  if (!['local','affected','full'].includes(mode)) throw new Error('Режим проверки local, affected или full');
  const rules = constraints(model.data);
  const failed = rules.filter(r => !r.ok);
  const warnings = failed.filter(r => r.level === 'soft');
  const errors = failed.filter(r => r.level === 'hard').map(r => ({id:r.id,name:r.reason,lines:[r.target+'.'+r.field]}));
  const checks = [];
  const selected = mode !== 'full' && ids.length ? scope(model,ids) : null;
  const cables = selected ? model.CAB.filter(c => selected.cables.has(c.id)) : model.CAB;
  let registry = createChecks(model);
  if (mode === 'local') {
    registry = registry.filter(c => ['routes-20','verticals','sections'].includes(c.id));
    registry.push({id:'local',name:'Контакты в области при 20 мм',doc:'docs/tools.md',run:() => localCheck(model,cables)});
  } else if (mode === 'affected') {
    registry = registry.filter(({id}) => id !== 'montage' && (!selected || selected.checks.has(id)));
  }
  for (const c of registry) {
    if (errors.length && failFast) break;
    const result = evaluateCheck(c);
    checks.push(c.id);
    if (result.failed) errors.push({id:c.id,name:c.name,doc:c.doc,why:c.why,lines:result.lines});
  }
  return {ok:errors.length === 0,mode,checks,errors,warnings,cables:cables.length};
}
