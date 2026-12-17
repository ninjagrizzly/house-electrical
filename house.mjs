#!/usr/bin/env node
// Небольшой внешний интерфейс. Вычисления доступны также напрямую из модулей.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { loadModel, ROOT } from './tools/model.mjs';
import { isMain } from './tools/check-cli.mjs';
import { query, formatContext } from './commands/context.mjs';

const help = `node house.mjs команда [ID] [параметры]
  search "розетки гостиной"   поиск по модели
  inspect b20_hs              карточка и источник
  neighbors b20_hs --radius 500
  routes QF20                 связанные трассы
  lanes H2 H3                 полосы между узлами
  explain c0                  почему здесь проходит кабель
  dependencies b20_hs         связи и область влияния
  decisions --zone kitchen    решения заказчика
  conflicts --zone hall       проблемы и исключения
  report                      сводка проекта
  validate [ID …] --mode local|affected|full|browser|reference
  preview план.json           расчёт без записи, diff — тот же отчёт
  apply план.json [--pick 1]  полная проверка и запись
  undo                        отменить последнюю запись
  move-box b20_hs --x 5100 --y 5220
  split-box U_B31 --plan split.json
  reroute c10 --via H1
  stack-add st02 c99          предметные команды только показывают результат
  optimize box b20_hs --radius 500 --limit 3 --lock PANEL --out snapshots/options.json
  compare plans.json          сравнить собственные планы, цены и приоритеты
  scene [ID …] --plan snapshots/options.json --out snapshots/hall.html
  --json  --verbose  --limit N  --spacing мм`;

export function parseArgs(argv, flags = ['json','verbose','help'], values = ['radius','zone','limit','spacing','mode','x','y','z','via','plan','pick','prefer','step','axis','allow','lock','config','time','iterations','out']) {
  const args = [], options = Object.create(null);
  for (let i=0; i<argv.length; i++) {
    const word = argv[i];
    if (!word.startsWith('--')) { args.push(word); continue; }
    const key = word.slice(2);
    if (Object.hasOwn(options, key)) throw new Error('Параметр повторяется ' + word);
    if (flags.includes(key)) options[key] = true;
    else if (values.includes(key)) {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('Нужен аргумент ' + word);
      options[key] = value;
    } else throw new Error('Неизвестный параметр ' + word);
  }
  return {args,options};
}

function check(ids,mode='full') {
  if (mode === 'reference' || mode === 'browser') {
    if (ids.length) throw new Error('Для этого режима проверяется весь дом');
    const command = mode === 'reference' ? ['tools/reference.mjs','--reviewed'] : ['проверка-трасс.mjs','--browser'];
    const result = spawnSync(process.execPath,[join(ROOT,command[0]),...command.slice(1)],{cwd:ROOT,encoding:'utf8'});
    if (result.error) throw result.error;
    return {ok:result.status===0,mode,output:(result.stdout+result.stderr).trim()};
  }
}

function checkText(r) {
  if (r.output) return r.output;
  return [(r.ok?'PASS':'FAIL')+' · '+r.mode+' · '+r.checks.length+' этапов · '+r.cables+' кабелей',
    ...r.errors.map(e=>[e.name,...e.lines,e.doc].filter(Boolean).join(' · ')),...r.warnings.map(w=>w.reason)].join('\n');
}

export async function execute(argv) {
  const {args,options} = parseArgs(argv);
  const command = args.shift();
  if (!command || options.help || command === 'help') return help;
  if (command === 'optimize' || command === 'compare') {
    const {optimize,formatOptimization} = await import('./commands/optimize.mjs');
    const {jsonFile} = await import('./commands/edit-cli.mjs');
    const {config,out,...params} = options;
    const opts = {...(config ? jsonFile(config) : {}),...params};
    const [kind,id] = command==='compare' ? ['plans',undefined] : args;
    if (command==='compare') {
      const input=jsonFile(args[0]);
      opts.plans=input.plans ?? input.variants?.map(v=>v.plan) ?? input;
    }
    if (args.length!==(kind==='plans'?1:2)) throw new Error('Укажите вид поиска и ID либо файл сравнения');
    const result = optimize(loadModel(),kind,id,opts);
    if (out) {
      if (!/\.json$/i.test(out)) throw new Error('Для вариантов нужен файл .json');
      mkdirSync(dirname(out),{recursive:true});
      writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    }
    return options.json ? JSON.stringify(result) : formatOptimization(result,options);
  }
  if (['preview','diff','apply','undo','recover','move-box','split-box','reroute','stack-add'].includes(command)) {
    const {editCommand} = await import('./commands/edit-cli.mjs');
    const {ok,result,text} = editCommand(command,args,options);
    if (!ok && isMain(import.meta.url)) process.exitCode=1;
    return options.json ? JSON.stringify(result) : text;
  }
  if (command === 'scene') {
    const {scene}=await import('./commands/scene.mjs');
    const result=scene(args,options);
    return options.json ? JSON.stringify(result) : result.path;
  }
  if (command === 'validate') {
    const {validate} = await import('./commands/validation.mjs');
    const mode = options.mode ?? (args.length?'affected':'full');
    if (mode==='full' && args.length) throw new Error('Полная проверка не принимает список ID');
    const result = check(args,mode) ?? validate(loadModel(),{mode,ids:args});
    if (!result.ok && isMain(import.meta.url)) process.exitCode=1;
    return options.json ? JSON.stringify(result) : checkText(result);
  }
  if (command === 'report') {
    if (args.length) throw new Error('Для report укажите только --json или --verbose');
    const {report,formatReport} = await import('./commands/report.mjs');
    const result = report(loadModel());
    return options.json ? JSON.stringify(result) : formatReport(result,options);
  }
  const result = query(loadModel(),command,args,options);
  return options.json ? JSON.stringify(result) : formatContext(result,options);
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  try { console.log(await execute(argv)); }
  catch (error) {
    const message = error.message;
    console.error(argv.includes('--json') ? JSON.stringify({error:message}) : 'Ошибка. ' + message);
    process.exitCode = 1;
  }
}
