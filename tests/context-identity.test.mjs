import test from 'node:test';
import assert from 'node:assert/strict';
import {loadModel,cabKey} from '../tools/model.mjs';
import {query} from '../commands/context.mjs';
import {collisions} from '../commands/diff.mjs';

test('транзит параллельных кабелей в карточке и в сравнении сохраняет оба ID',()=>{
  const m=loadModel();
  const first=m.CAB_BY_ID.get('c176'), second=m.CAB_BY_ID.get('c183');
  second.o.lbl=first.o.lbl;
  assert.equal(cabKey(first),cabKey(second));
  // Опускаем нижнюю грань контрольного корпуса до обеих линий на копии.
  const hulls=m.boxHulls;
  m.boxHulls=spacing=>{
    const boxes=new Map(hulls(spacing));
    const {lo,hi}=boxes.get('U_B30');
    boxes.set('U_B30',{lo:[lo[0],lo[1],6510],hi});
    return boxes;
  };
  const card=query(m,'inspect',['U_B30']);
  const contacts=collisions(m);
  for(const id of [first.id,second.id]){
    assert.ok(card.transit.includes(id));
    assert.ok(contacts.has('transit U_B30 '+id));
  }
  assert.ok(contacts.has('vertical c153'));
  assert.ok(contacts.has('contact c2 c85'));
});
