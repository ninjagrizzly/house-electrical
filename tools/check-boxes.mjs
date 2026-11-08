// КР нужна в точке разветвления: два конца одного кабеля не требуют соединения.
import assert from 'node:assert/strict';
import { loadModel } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function checkBoxes(M) {
  const boxes = M.ITEMS.filter(i => i.k === 'box');
  const redundant = boxes.filter(b => M.CAB.filter(c => c.from === b.id || c.to === b.id).length < 3);
  assert.equal(redundant.length, 0, 'КР без разветвления: ' + redundant.map(b => `${b.id} (${b.lbl})`).join(', '));
  return { lines: [`Все ${boxes.length} КР на обоих этажах имеют не меньше трёх кабелей — OK`] };
}

if (isMain(import.meta.url)) console.log(checkBoxes(loadModel(process.argv[2])).lines.join('\n'));
