import test from 'node:test';
import assert from 'node:assert/strict';
import { readData } from '../tools/data.mjs';
import { calculate } from '../engine/index.js';
import { readReference, reviewedReference } from '../tools/reference.mjs';
import { report, formatReport } from '../commands/report.mjs';
import { checkBoxTransit, checkBoxCapacity } from '../tools/check-boxes.mjs';
import { query } from '../commands/context.mjs';

const input = readData(), model = calculate(input);
const find = (list, id) => list.find(row => row.id === id);

test('все карточки и статусы сохранены, три числовые справки уточнены отдельно', () => {
  const ref = readReference(), reviewed = reviewedReference();
  assert.equal(model.ISSUES.length, 37);
  const changes = [];
  for (const [i,q] of model.ISSUES.entries()) {
    const {sev, items, cab, grp, t, p} = q;
    assert.deepEqual(JSON.parse(JSON.stringify({sev,items,cab,grp})), ref.issues[i]);
    if (p !== ref.issueText[i].p) changes.push(q.id);
    assert.deepEqual({t,p}, reviewed.issueText[i]);
    assert.ok(q.status && q.id);
  }
  assert.deepEqual(changes,['q30','q19','q27']);
  for (let n=1; n<=38; n++) assert.ok(find(model.allIssues,'q'+n));
  assert.deepEqual(model.allIssues.filter(q => q.status === 'закрыт').map(q => q.id).sort(),['q16','q17','q19','q32','q6']);
  assert.equal(find(model.allIssues,'q18').card, false);
  assert.equal(find(model.allIssues,'q18').status,'проверить');
  assert.match(find(model.ISSUES,'q21').note,/3 гильз Ø50, с резервом 4/);
  assert.doesNotMatch(JSON.stringify(model.allIssues),/\{\{/);
});

test('расчётные данные и ведомость по этажам совпадают с моделью без округления', () => {
  const ref = readReference(), r = report(model);
  assert.equal(r.ok,true);
  assert.deepEqual(r.violations,[]);
  assert.deepEqual(r.newProblems,[]);
  assert.equal(r.totals.lengthMm,ref.summary.length);
  assert.equal(r.purchase.buyM,ref.summary.buy);
  assert.deepEqual(r.purchase.byType,ref.summary.byType);
  assert.equal(r.purchase.conduitM,ref.summary.floorTotal * 1.1);
  assert.equal(r.cables.length,r.totals.cables);
  assert.deepEqual(r.floors.map(f => [f.cables, f.stacked, f.boxes, f.ceiling, f.transit]),[[120,58,28,28,6],[131,72,27,27,12]]);
  assert.equal(r.boxes.length,r.totals.boxes);
  for (const b of r.boxes) {
    const source = ref.observed.load[b.id];
    assert.deepEqual(b.cables, source.members);
    assert.equal(b.capacity,source.capacity);
  }
  assert.deepEqual(r.sleeves.riser.cables, ref.summary.riser);
  assert.deepEqual(r.sleeves.k1.separate, ['c85']);
  assert.deepEqual(find(r.passages,'ps05').cables,['c2','c52','c57','c70','c121']);
  assert.equal(find(r.passages,'ps05').columns,3);
  assert.deepEqual(r.montage,ref.montage.stats);
  assert.deepEqual(r.state.blockers,['q1']);
  assert.deepEqual(r.issues,model.ISSUES);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
  assert.equal(r.knownProblems.length,21);
  assert.equal(r.panel.pairs.length,ref.observed.panel.length);
  assert.ok(r.knownProblems.every(p => p.reason));
  assert.ok(r.exceptions.every(p => p.reason));
  assert.deepEqual(r.exceptions.filter(e => e.kind === 'transit').map(e => e.box),ref.exceptions.transit);
  assert.deepEqual(r.exceptions.filter(e => e.kind === 'capacity').map(e => e.box),ref.exceptions.capacity);
  assert.deepEqual(r.exceptions.filter(e => e.kind === 'mixed').map(e => e.reason),ref.exceptions.mixed.map(([,reason]) => reason));
  const short = formatReport(r), long = formatReport(r,{verbose:true});
  assert.match(short,/1272,3 м/);
  assert.match(short,/U_B31 \(11\/5\)/);
  assert.match(long,/5 кабелей в трёх колонках/);
  assert.match(long,/Розетка санузла/);
  assert.match(long,/c59 · QF21/);
  r.purchase.byType['3×4'] = 0;
  r.issues[0].cab.splice(0);
  assert.equal(model.byType['3×4'],ref.summary.byType['3×4']);
  assert.deepEqual(model.ISSUES[0].cab,ref.issues[0].cab);
  assert.deepEqual(input,model.data);
});

test('новые нарушения попадают в отчёт, не пополняя реестр исключений', () => {
  const copy = structuredClone(input);
  find(copy.items,'b23').p[0] = 3780;
  copy.cables.push({id:'extraLiving',g:'QF20',from:'b20_k',to:'s20_L1',mode:'g'});
  const m = calculate(copy), r = report(m);
  assert.equal(r.ok,false);
  assert.ok(r.violations.some(v => v.id === 'boxes'));
  assert.throws(() => checkBoxTransit(m),/b23/);
  assert.throws(() => checkBoxCapacity(m),/b20_k/);
  assert.equal(r.totals.cables,252);
  assert.equal(r.totals.overCapacity,2);
  assert.equal(r.totals.transit,19);
  assert.match(find(r.issues,'q28').t,/ещё 19/);
  assert.match(find(r.issues,'q28').p,/7 на первом этаже/);
  assert.match(find(r.issues,'q31').p,/переполнено ещё 2/);
  assert.ok(find(r.issues,'q31').items.includes('b20_k'));
  for (const id of ['b20_k','b23']) {
    assert.ok(r.newProblems.some(p => p.box === id));
    assert.ok(!r.exceptions.some(p => p.box === id));
  }
  assert.match(formatReport(r),/Нарушение · boxes/);
});

test('шаблоны и ссылки проверяются без исполнения выражений', () => {
  for (const edit of [
    {grp:'нет'}, {items:['нет']}, {cab:['нет']}, {passage:'нет'}, {cableSet:'нет'},
    {itemSet:'нет'}, {sev:'нет'}, {items:['SW_H','SW_H']}, {p:'{{constructor}}'},
    {p:'{{1+1}}'}, {p:'{{process.exit(1)}}'}, {p:'{{transit'}, {p:'{{boxCapacity}}',items:['SW_H']},
  ]) {
    const copy = structuredClone(input);
    Object.assign(find(copy.issues,'q1'),edit);
    assert.throws(() => calculate(copy),/issues:q1/);
  }
  const copy = structuredClone(input);
  delete copy.issues;
  assert.deepEqual(calculate(copy).ISSUES,[]);
});

test('у варианта свой пересчёт по ID прохода, кабелям и координатам', () => {
  const copy = structuredClone(input);
  find(copy.items,'WCs1').p[2] = 1000;
  find(copy.passages,'ps05').n = find(copy.passages,'ps04').n;
  find(copy.edges,'ed56').passage = 'ps01';
  copy.issues.reverse();
  const m = calculate(copy);
  assert.match(find(m.ISSUES,'q27').p,/0 кабелей/);
  assert.match(find(m.allIssues,'q18').p,/в модели 1000/);
  assert.match(find(model.allIssues,'q18').p,/в модели 1200/);
  const row = query(m,'inspect',['issues:q27']);
  assert.ok(row.inputRefs.includes('passages:ps05'));
  assert.equal(row.data.p,find(m.ISSUES,'q27').p);
});
