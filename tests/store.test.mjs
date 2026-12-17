import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readData, serializePart} from '../tools/data.mjs';
import {spawnSync} from 'node:child_process';
import {saveChanges,undo,recover} from '../commands/store.mjs';

function sample(t) {
  const dir=mkdtempSync(join(tmpdir(),'house-demo-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const before = {items:[{id:'a',p:[2,1,1]}],cables:[{id:'c1',from:'a'}]};
  for (const [k,rows] of Object.entries(before)) writeFileSync(join(dir,k+'.js'),' '+serializePart(k,rows));
  const after = {items:[{id:'a',p:[2,8,1]}],cables:[{id:'c1',from:'b'}]};
  return {dir,before,after};
}

test('сбой записи второго файла оставляет оба исходника байт в байт', t => {
  const {dir,before,after}=sample(t);
  const paths=['items.js','cables.js'].map(f=>join(dir,f));
  const bytes = paths.map(f=>readFileSync(f));
  let n=0;
  assert.throws(() => saveChanges(before,after,{dir,write:(f,text) => {
    if (++n===2) throw new Error('сбой записи');
    writeFileSync(f,text);
  }}),/сбой записи/);
  assert.deepEqual(paths.map(f=>readFileSync(f)),bytes);
  assert.throws(()=>undo(dir),/Нет операции/);
});

test('recover восстанавливает оба файла после остановки процесса перед второй записью',t=>{
  const {dir,before,after} = sample(t);
  const child = spawnSync(process.execPath,['--input-type=module','-e',`
    import {writeFileSync} from 'node:fs';
    import {saveChanges} from '${new URL('../commands/store.mjs',import.meta.url).href}';
    let calls=0;
    saveChanges(${JSON.stringify(before)},${JSON.stringify(after)},{dir:process.argv[1],write(path,text){
      if (++calls===2) process.exit(29);
      writeFileSync(path,text);
    }});
  `,dir],{encoding:'utf8'});
  assert.equal(child.status,29,child.stderr);
  assert.throws(()=>readData(dir),/recover/);
  const interrupted = readData(dir,{allowPending:true});
  assert.notDeepEqual(interrupted,before);
  assert.notDeepEqual(interrupted,after);
  assert.throws(()=>saveChanges(before,after,{dir}),/занята/);
  recover(dir);
  assert.deepEqual(readData(dir),before);
  assert.equal(saveChanges(before,after,{dir}).files.length,2);
});

test('recover не забирает блокировку у работающего процесса', t=>{
  const {dir,before,after}=sample(t);
  saveChanges(before,after,{dir,write:(file,text)=>{
    assert.throws(()=>recover(dir),/занята/);
    writeFileSync(file,text);
  }});
  assert.deepEqual(readData(dir),after);
});

test('отмена последней операции восстанавливает исходный формат, запрещена при чужой правке',t=>{
  const {dir,before,after}=sample(t);
  const path = join(dir,'items.js'), original = readFileSync(path);
  saveChanges(before,after,{dir});
  assert.deepEqual(readData(dir),after);
  assert.throws(()=>saveChanges(before,after,{dir}),/изменилась/);
  undo(dir);
  assert.deepEqual(readData(dir),before);
  assert.deepEqual(readFileSync(path),original);
  saveChanges(before,after,{dir});
  writeFileSync(path,serializePart('items',[{id:'user'}]));
  assert.throws(()=>undo(dir),/Внешние/);
  assert.equal(readData(dir).items[0].id,'user');
});
