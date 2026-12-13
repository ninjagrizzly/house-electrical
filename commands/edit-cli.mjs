import {readFileSync} from 'node:fs';
import {loadModel} from '../tools/model.mjs';
import {apply,preview,formatReview} from './edit.mjs';
import {undo,recover} from './store.mjs';

export const jsonFile = file => JSON.parse(readFileSync(file==='-' ? 0:file,'utf8').replace(/^\uFEFF/,''));

export function planFrom(input,pick) {
  if (input?.variants) {
    const n = Number(pick);
    if (!Number.isSafeInteger(n) || n < 1 || !input.variants[n-1]) throw new Error('Укажите номер варианта --pick от 1');
    return input.variants[n-1].plan;
  }
  if (pick != null) throw new Error('В файле нет вариантов для --pick');
  return input.plan ?? input;
}

export function editCommand(command,args,options) {
  const [id]=args;
  if (['undo','recover'].includes(command)) {
    if (args.length || Object.keys(options).some(k => k!=='json')) throw new Error('Ожидается только '+command+' [--json]');
    const result=command==='undo' ? undo() : recover();
    return {ok:true,result,text:'Восстановлено · '+result.files.join(', ')};
  }
  if (!id) throw new Error('Нужен ID или файл плана');
  let plan;
  if (command==='move-box') {
    const op={op:command,id};
    for (const k of ['x','y','z']) if (options[k]!=null) {
      if (!options[k].trim() || !Number.isFinite(+options[k])) throw new Error('Нужна координата '+k+' в мм');
      op[k]=+options[k];
    }
    plan=[op];
  } else if (command==='split-box') {
    if (!options.plan) throw new Error('Нужен --plan файл.json с массивом boxes');
    plan=[{op:command,id,boxes:jsonFile(options.plan).boxes}];
  } else if (command==='reroute') {
    if (!options.via) throw new Error('Нужен --via узел[,узел]');
    plan=[{op:command,id,via:options.via.split(',')}];
  } else if (command==='stack-add') plan=[{op:command,id,cable:args[1]}];
  else plan=planFrom(jsonFile(id),options.pick);
  if (args.length!==(command==='stack-add'?2:1)) throw new Error('Неверное число аргументов для '+command);
  if (command==='apply' && Object.keys(options).some(k => !['pick','json','verbose'].includes(k)))
    throw new Error('apply принимает только план, --pick и формат вывода');
  const result = command==='apply' ? apply(plan) : preview(loadModel(),plan,{mode:options.mode??'full'}).report;
  return {ok:result.ok,result,text:formatReview(result)};
}
