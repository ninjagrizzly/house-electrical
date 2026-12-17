// Девять сценариев T80. Только копии в памяти. См. docs/scenarios.md.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { calculate } from '../engine/index.js';
import { ROOT } from './model.mjs';
import { readData } from './data.mjs';
import { query, formatContext } from '../commands/context.mjs';
import { preview } from '../commands/edit.mjs';
import { optimize } from '../commands/optimize.mjs';
import { applyOperations } from '../commands/operations.mjs';
import { validate } from '../commands/validation.mjs';
import { revision } from '../commands/store.mjs';

const initial = readData(), base = revision(initial);
const dataRow = (key, id) => initial[key].find(r => r.id === id);
const move = [{ op:'move-box', id:'b20_hs', x:5100 }, { op:'move', key:'nodes', id:'Q20', x:5100 }];
const stack = { op:'stack-order', id:'st13', cabs:['c89','c84','c88','c78'] };
const hs = z => ({ op:'update', key:'cables', id:'c50', set:{ o:{ z, sourceBase:[17,0] } } });
const cases = {
  move: {
    target:'b20_hs', rule:'Без лишних изгибов', area:'boxes', line:'Место освободили',
    retry:move[0], plan:move,
    verify: m => assert.deepEqual([m.IT.get('b20_hs').p[0], m.NODES.Q20[0]], [5100,5100]),
  },
  split: {
    target:'b20_tv2', rule:'**Коробки**', area:'boxes', line:'`b20_tv2` x7550',
    setup:{ op:'merge-box', id:'b20_tv2', source:'b20_tv3', cable:'c7' }, fault:'boxes',
    plan:{ op:'split-box', id:'b20_tv2', boxes:[{ ...dataRow('items','b20_tv3'), cabs:['c8','c9'], link:{ id:'c7' } }] },
    verify:(m, diff) => {
      assert.ok(diff.conflicts.removed.includes('capacity b20_tv2 5'));
      for (const c of ['c8','c9']) assert.equal(m.CAB_BY_ID.get(c).from, 'b20_tv3');
    },
  },
  group: {
    target:'K_F1', rule:'Фартук кухни разделён', area:'k1-kitchen', line:'Спуски к холодильнику',
    setup:{ op:'group', id:'K_F1', g:'QF34', cable:'c83', from:'b34_k' }, fault:'boxes',
    plan:{ op:'group', id:'K_F1', g:'QF33', cable:'c83', from:'b33' },
    verify: m => {
      assert.equal(m.IT.get('K_F1').g,'QF33');
      assert.equal(m.IT.get('K_F2').g,'QF34');
      assert.equal(m.CAB_BY_ID.get('c83').from,'b33');
    },
  },
  stack: {
    target:'st13', rule:'**Стопки.', area:'k1-kitchen', line:'**Кухонная стопка.',
    setup:{ ...stack, cabs:[...stack.cabs].reverse() }, fault:'kitchen', plan:stack,
    verify: m => assert.deepEqual(m.STACKS.find(s => s.id === stack.id).ids, stack.cabs),
  },
  collision: {
    target:'c50', rule:'**Один спуск.', area:'floor1', line:'Отвод QF21 `b21_HE → HS5`',
    setup:hs(3215), fault:'hall', plan:hs(3338),
    verify: m => assert.equal(m.CAB_BY_ID.get('c50').o.z,3338),
  },
  route: {
    target:'c10', command:'explain', rule:'Без лишних изгибов', area:'floor1', line:'Над спуском K1 и между ним',
    setup:{ op:'reroute', id:'c10', via:'C6' }, fault:'contacts',
    plan:{ op:'reroute', id:'c10', via:'H1' },
    verify: (m, diff) => {
      const c = m.CAB_BY_ID.get('c10');
      assert.equal(c.o.via,'H1');
      assert.ok(c.segs.some(s => s.b === m.NP('H1')));
      assert.ok(diff.routes.some(r => r.id === 'c10' && r.axis), 'Не изменилась ось c10');
    },
  },
  optimize: {
    target:'b34_k', rule:'**Коробка — там', area:'k1-kitchen', line:'| `b34_k` (QF34)',
    search:['box','b34_k',{ axis:'y', step:25, radius:100, iterations:2, limit:1 }],
  },
  add: {
    target:'WCs1', rule:'Сечение по нагреву.', area:'sections', line:'**Автоматы не повышать.',
    plan:[
      { op:'group-add', value:{ id:'DEMO', k:'power', n:'Проба разделения QF10', b:'B16', s:2.5, u:'УЗО-2', ph:'L1' } },
      { op:'group', id:'WCs1', g:'DEMO', cable:'c113' },
    ],
    verify: m => {
      assert.equal(m.GROUPS.DEMO.s,2.5);
      assert.equal(m.CAB_BY_ID.get('c113').g,'DEMO');
      assert.equal(m.IT.get('WCs1').g,'DEMO');
    },
  },
  compare: {
    target:'b33', rule:'Фартук кухни разделён', area:'k1-kitchen', line:'Спуски к холодильнику',
    search:['plans', undefined, { plans:[3190,3210].map(x => ({ op:'move-box', id:'b33', x })) }],
  },
};

const args = process.argv.slice(2);
let runs = 3, selected;
while (args.length) {
  const flag = args.shift();
  if (flag === '--runs') {
    runs = Number(args.shift());
    assert.ok(Number.isSafeInteger(runs) && runs > 0, 'Нужно положительное число повторов');
  } else if (flag === '--case') {
    selected = args.shift();
    assert.ok(Object.hasOwn(cases, selected), 'Неизвестный сценарий ' + selected);
  } else throw new Error('Неизвестный аргумент ' + flag);
}

const execute = (args, input) => execFileSync(process.execPath, args, { cwd:ROOT, encoding:'utf8', input });
const inspect = (m, command, id) => formatContext(query(m,command,[id])) + '\n';
function excerpt(file, match) {
  const text = readFileSync(join(ROOT,file),'utf8').split('\n').find(s => s.includes(match));
  assert.ok(text, 'Не найдено правило ' + file + ' · ' + match);
  return { file, text:text + '\n' };
}
function time(work) {
  const start = performance.now();
  const result = work();
  return [performance.now() - start, result];
}
function profile() {
  const sample = { loadMs:[], linesMs:[], montageMs:[], checkMs:[], coldInspectMs:[], warmInspectMs:[], localMs:[] };
  for (let i = 0; i < runs; i++) {
    const [elapsed, m] = time(() => calculate(readData()));
    sample.loadMs.push(elapsed);
    sample.linesMs.push(time(() => {
      for (let sp = 0; sp <= 40; sp += 2) for (const c of m.CAB) m.offsetPts(c,sp);
    })[0]);
    sample.montageMs.push(time(() => m.buildMontage(m))[0]);
    const [duration, output] = time(() => execute(['проверка-трасс.mjs']));
    assert.match(output,/15 из 15 проверок пройдено/);
    sample.checkMs.push(duration);
    const [cold, card] = time(() => execute(['house.mjs','inspect','b20_hs']));
    sample.coldInspectMs.push(cold);
    assert.equal(inspect(m,'inspect','b20_hs'),card);
    sample.warmInspectMs.push(time(() => inspect(m,'inspect','b20_hs'))[0]);
    const [local, validation] = time(() => validate(m,{mode:'local',ids:['items:b20_hs']}));
    assert.equal(validation.ok,true);
    sample.localMs.push(local);
  }
  return sample;
}

const context = {}, results = {};
for (const [id, task] of Object.entries(cases)) {
  if (selected && selected !== id) continue;
  const before = calculate(task.setup ? applyOperations(initial,[task.setup]) : initial);
  const startRevision = revision(before.data);
  const faults = task.setup ? validate(before).errors.map(e => e.id) : [];
  if (task.fault) assert.ok(faults.includes(task.fault), id + ' — не воспроизведён ожидаемый дефект ' + faults);
  const record = { inputs:[], outputs:[], excerpts:[], calls:0, fixes:0 };
  const request = fn => { record.calls++; return fn(); };
  const cmd = task.command ?? 'inspect';
  record.excerpts.push(
    request(() => ({ file:'AGENTS.md', text:readFileSync(join(ROOT,'AGENTS.md'),'utf8') })),
    request(() => excerpt('docs/state.md',task.rule)),
    request(() => excerpt('docs/areas/' + task.area + '.md',task.line)),
    request(() => ({text:inspect(before,cmd,task.target)})),
  );
  record.contextCalls = record.calls;
  const bytes = Object.fromEntries(record.excerpts.map(p => [p.file ?? cmd, Buffer.byteLength(p.text)]));
  const answer = { target:task.target, command:cmd, bytes, faults, setup:task.setup, attempts:[] };
  if (task.retry) {
    const [ms,{ report }] = time(() => request(() => preview(before,task.retry)));
    assert.equal(report.ok,false);
    const errors = report.validation.errors.map(e => e.id);
    assert.ok(errors.includes('routes-20'));
    answer.attempts.push({ ms, errors, plan:task.retry });
    record.fixes++;
  }
  let final;
  if (task.search) {
    const [ms, search] = time(() => request(() => optimize(before,...task.search)));
    assert.equal(search.variants.length, id === 'compare' ? 2 : 1);
    for (const proposal of search.variants) assert.ok(proposal.validation.ok && proposal.validation.mode === 'full');
    if (id === 'compare') {
      assert.deepEqual(search.variants.map(v=>v.iteration),[2,1]);
      assert.ok(search.variants[0].metrics.lengthMm < search.variants[1].metrics.lengthMm);
    } else {
      assert.equal(search.stats.iterations,2);
      assert.ok(search.variants[0].plan.operations.some(op => op.id === task.target && op.y === 7025));
    }
    answer.attempts.push({ ms, stats:search.stats, rejected:search.rejected.map(r=>r.rule),
      variants:search.variants.map(v=>({ iteration:v.iteration, operations:v.plan.operations, delta:v.delta })) });
    final = search.variants[0];
  } else {
    const [ms,{ after, report }] = time(() => request(() => preview(before,task.plan)));
    assert.ok(report.ok, id + ' ' + JSON.stringify(report.validation.errors));
    task.verify(after,report.diff);
    final = report;
    answer.attempts.push({ ms, plan:task.plan });
  }
  assert.equal(final.validation.mode,'full');
  assert.equal(final.validation.checks.length,15);
  assert.ok(final.validation.checks.includes('montage'));
  assert.equal(revision(before.data),startRevision);
  record.changed = [...new Set(final.diff.direct.map(r => 'model/' + r.key + '.js'))];
  context[id] = record;
  results[id] = { ...answer, changed:record.changed, checks:final.validation.checks.length,
    changedRoutes:final.diff.routes.length, lengthMm:final.diff.lengthMm.delta, buyM:final.diff.buyM.delta };
}
const current = profile();
const benchmark = JSON.parse(execute(['tools/benchmark.mjs','--runs',String(runs),'--after','-'],JSON.stringify(context)));
for (const row of benchmark.scenarios) if (row.after) {
  Object.assign(results[row.id], { example:row.example, originalBytes:row.contextBytes, originalFiles:row.inputFiles,
    historicalChangedFiles:row.historicalChangedFiles, context:row.after });
}
assert.equal(revision(initial),base);
assert.equal(revision(readData()),base);
console.log(JSON.stringify({ base, original:benchmark.baseline, current, results }, null, 2));
