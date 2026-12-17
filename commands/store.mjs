// Запись затронутых коллекций с проверкой версии. Журнал хранится локально
// рядом с данными и не попадает в Git. История проекта остаётся в Git.
import {readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync, existsSync, lstatSync} from 'node:fs';
import {join} from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {MODEL_DIR, readData, serializePart, parsePart} from '../tools/data.mjs';

export const revision = data => createHash('sha256').update(JSON.stringify(Object.keys(data).sort().map(k => [k,data[k]]))).digest('hex');

function releaseInterrupted(history,guard) {
  if (!existsSync(guard)) return;
  const token = readFileSync(guard,'utf8');
  const pid = Number(token.split('/')[0]);
  if (!Number.isSafeInteger(pid) || pid<=0) throw new Error('Неверная блокировка ' + guard);
  // Сигнал 0 лишь проверяет существование процесса. Ошибка доступа не
  // доказывает, что он завершился, и не разрешает захватывать его запись.
  try { process.kill(pid,0); }
  catch (error) {
    if (error.code !== 'ESRCH') throw new Error('Не удалось проверить процесс записи '+pid);
    const claim = join(history,'recover-'+pid);
    writeFileSync(claim,String(process.pid),{flag:'wx'});
    try {
      if (readFileSync(guard,'utf8')!==token) throw new Error('Смена владельца блокировки');
      unlinkSync(guard);
    } finally { unlinkSync(claim); }
    return;
  }
  throw new Error('Модель занята действующим процессом '+pid);
}

function lock(dir, run, recovery=false) {
  const history = join(dir,'.house');
  mkdirSync(history,{recursive:true});
  const guard = join(history,'lock');
  if (recovery) releaseInterrupted(history,guard);
  try { writeFileSync(guard,process.pid+'/'+randomUUID(),{flag:'wx'}); }
  catch (err) {
    if (err.code !== 'EEXIST') throw err;
    throw new Error('Модель занята другой записью. Проверьте журнал ' + history);
  }
  try { return run(history); }
  finally { unlinkSync(guard); }
}

function atomic(path,text) {
  const tmp = path+'.'+randomUUID()+'.tmp';
  writeFileSync(tmp,text,{flag:'wx'});
  try { renameSync(tmp,path); }
  finally { if (existsSync(tmp)) unlinkSync(tmp); }
}

function current(dir,allowPending=false) {
  const data = readData(dir,{allowPending});
  const files = {};
  for (const key of Object.keys(data)) {
    const file = join(dir,key+'.js');
    if (!lstatSync(file).isFile()) throw new Error('Ожидался обычный файл ' + file);
    files[key] = readFileSync(file,'utf8');
    if (!same(parsePart(key,files[key]),data[key])) throw new Error('Файл изменён во время чтения ' + file);
  }
  return {data,files};
}

// В журнал попадают точные исходные байты, включая пользовательские отступы.
function persist(dir,history,snapshot,target,texts,undo,write) {
  const journal = join(history,'pending.json'), last = join(history,'undo.json');
  if (existsSync(journal)) throw new Error('Незавершённая запись, нужен recover');
  const keys = Object.keys(texts);
  const paths = keys.map(key => join(dir,key+'.js'));
  if (!keys.length) throw new Error('Нет изменений для сохранения');
  const prior = Object.fromEntries(keys.map(key => [key,snapshot.files[key]]));
  const record = {prior,texts,from:revision(snapshot.data),to:revision(target)};
  writeFileSync(journal,JSON.stringify(record),{flag:'wx'});
  const done = [];
  try {
    for (const [i,key] of keys.entries()) {
      if (readFileSync(paths[i],'utf8') !== prior[key]) throw new Error('Конфликт записи ' + key);
      write(paths[i],texts[key]);
      done.push(i);
    }
    if (!same(readData(dir,{allowPending:true}),target)) throw new Error('Проверка записанных данных не прошла');
    atomic(last,JSON.stringify(undo ? null : record));
  } catch (error) {
    for (const i of done.reverse()) atomic(paths[i],prior[keys[i]]);
    unlinkSync(journal);
    throw error;
  }
  unlinkSync(journal);
  return {files:keys.map(k => 'model/'+k+'.js'),version:record.to};
}

export function saveChanges(base,next,{dir=MODEL_DIR,write=atomic}={}) {
  return lock(dir,history => {
    const snapshot = current(dir);
    if (!same(snapshot.data,base)) throw new Error('Модель изменилась после расчёта. Повторите preview');
    if (!same(Object.keys(base).sort(),Object.keys(next).sort())) throw new Error('Нельзя менять набор файлов проекта');
    const texts = Object.fromEntries(Object.keys(base).filter(k => !same(base[k],next[k]))
      .map(k => [k,serializePart(k,next[k])]));
    return persist(dir,history,snapshot,next,texts,false,write);
  });
}

function restore(dir,history,recover) {
  const journal = join(history,recover?'pending.json':'undo.json');
  const record = existsSync(journal) && JSON.parse(readFileSync(journal,'utf8'));
  if (!record) throw new Error(recover?'Нет прерванной записи':'Нет операции для отмены');
  const snapshot = current(dir,recover);
  const before = {...snapshot.data}, after = {...snapshot.data};
  for (const [key,text] of Object.entries(record.prior)) {
    if (!Object.hasOwn(before,key) || ![text,record.texts[key]].includes(snapshot.files[key]))
      throw new Error('Внешние изменения ' + key + ' не будут перезаписаны');
    before[key] = parsePart(key,text);
    after[key] = parsePart(key,record.texts[key]);
  }
  if (revision(before)!==record.from || revision(after)!==record.to ||
      (!recover && revision(snapshot.data)!==record.to)) throw new Error('Модель уже изменилась, автоматическая отмена невозможна');
  if (!recover) return persist(dir,history,snapshot,before,record.prior,true,atomic);
  for (const [key,text] of Object.entries(record.prior)) atomic(join(dir,key+'.js'),text);
  unlinkSync(journal);
  return {files:Object.keys(record.prior).map(k=>'model/'+k+'.js'),version:record.from};
}

export const undo = (dir=MODEL_DIR) => lock(dir,h => restore(dir,h,false));
export const recover = (dir=MODEL_DIR) => lock(dir,h => restore(dir,h,true),true);
