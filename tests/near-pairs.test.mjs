import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nearPairs} from '../tools/near-pairs.mjs';

test('пространственный отбор равен полному перебору по трём интервалам и сохраняет порядок', () => {
  let state = 52371;
  const number = () => ((state = (Math.imul(1664525,state)+1013904223) >>> 0) % 300)/2 - 75;
  const point = () => [number(),number(),number()];
  const rows = Array.from({length:180},(_,id) => ({id,a:point(),b:point()}));
  rows.push({id:180,a:[0,0,0],b:[0,0,0]}, {id:181,a:[40,0,0],b:[40,0,0]});
  for (let d=0; d<=40; d+=2) {
    const expected = [];
    for (const s of rows) for (const t of rows) {
      if (t.id <= s.id) continue;
      const gap = k => Math.max(Math.min(s.a[k],s.b[k]),Math.min(t.a[k],t.b[k])) -
        Math.min(Math.max(s.a[k],s.b[k]),Math.max(t.a[k],t.b[k]));
      if (Math.max(gap(0),gap(1),gap(2))<=d) expected.push([s.id,t.id]);
    }
    assert.deepEqual(Array.from(nearPairs(rows,d),pair => pair.map(s => s.id)),expected);
  }
});
