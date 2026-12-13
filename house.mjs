#!/usr/bin/env node
// Небольшой внешний интерфейс. Вычисления доступны также напрямую из модулей.
import { loadModel } from './tools/model.mjs';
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
  --json  --verbose  --limit N  --spacing мм`;

export function parseArgs(argv, flags = ['json','verbose','help'], values = ['radius','zone','limit','spacing']) {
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

export async function execute(argv) {
  const {args,options} = parseArgs(argv);
  const command = args.shift();
  if (!command || options.help || command === 'help') return help;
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
