// Аудит T01. Исходная модель и её проверки берутся только из зафиксированного коммита.
// node tools/benchmark.mjs [--runs 3] [--context-only] [--after замеры.json]
// Как собирать контекст и интерпретировать числа, см. docs/audit.md.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = 'e9d7272dce2b03994ab7e48f9c37ba22b48edd8f';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const fileAtBase = path => git('show', base + ':' + path);
const scenarios = [
  // Сценарий, пример из истории, документ области, слова для поиска по исходной модели.
  ['move', '2cd76bc', 'boxes', 'b21_P HBa HP1 PBn'],
  ['split', 'e9d7272', 'boxes', 'b20_h b20_hs HW HWs Q20'],
  ['group', 'aa3eb61', 'k1-kitchen', 'K_F1 K_F2 QF33 QF34'],
  ['stack', '5e080fc', 'stacks', 'QF13 QF34 QF4'],
  ['collision', '6756a7c', 'floor1', 'HS5 b21_HE SW_E1'],
  ['route', '40f889c', 'floor1', 'b23 HPb HP0 H1'],
  ['optimize', 'c8c0731', 'k1-kitchen', 'b34_k K1 K_F2'],
  ['add', 'cb7d99c', 'floor2', 'QF27 U_C27 C27 U_DEST'],
  ['compare', 'f14ddd2', 'k1-kitchen', 'QF33 b33 K_M K_F1'],
];

function before([id, example, area, words]) {
  const inputs = ['AGENTS.md', 'docs/state.md', 'docs/areas/' + area + '.md'];
  const docs = inputs.map(fileAtBase);
  const matches = git('grep', '-n', '-w', '-F', ...words.split(' ').flatMap(w => ['-e', w]), base, '--',
    'src/floor1.js', 'src/floor2.js', 'src/routing.js', 'src/sizing.js', 'src/summary.js')
    .replaceAll(base + ':', '');
  const files = new Set(matches.trimEnd().split('\n').map(line => line.split(':')[0]));
  // Из истории получаем состав правки, команды сбора статистики не входят в число запросов контекста.
  const changed = git('diff-tree', '-r', '--name-only', '-z', example + '^', example).split('\0').filter(Boolean);
  const bytes = docs.map(s => Buffer.byteLength(s));
  return {
    id, example, words, inputs: [...inputs, ...files], inputFiles: inputs.length + files.size,
    contextBytes: bytes.reduce((a, b) => a + b, 0) + Buffer.byteLength(matches),
    startupBytes: bytes[0] + bytes[1], searchBytes: Buffer.byteLength(matches),
    contextCalls: inputs.length + 1, historicalChanged: changed, historicalChangedFiles: changed.length,
    historicalCalls: null, historicalFixes: null, historicalTokens: null,
  };
}

function stats(values) {
  if (!Array.isArray(values) || !values.length || !values.every(v => Number.isFinite(v) && v >= 0))
    throw new Error('Ожидается непустой массив замеров времени в мс');
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  return { samples: values, median: values.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2 };
}

function after(row, old) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(old.id + ' должен быть объектом');
  function paths(key) {
    if (!Array.isArray(row[key]) || !row[key].every(path => typeof path === 'string' && path))
      throw new Error(old.id + '.' + key + ' должен быть массивом путей');
    return row[key].map(path => resolve(root, path));
  }
  function count(key) {
    if (row[key] == null) return null;
    if (!Number.isSafeInteger(row[key]) || row[key] < 0) throw new Error(old.id + '.' + key + ' должен быть целым ≥ 0');
    return row[key];
  }
  const inputs = paths('inputs'), outputs = paths('outputs');
  let bytes = [...inputs, ...outputs].reduce((sum, path) => {
    if (basename(path).toLowerCase() === 'underlays.js') throw new Error('Подложки не входят в контекст');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
    return sum + Buffer.byteLength(text);
  }, 0);
  // При прогоне в памяти записываем дословный ответ или фрагмент источника.
  // Файлы, из которых показан фрагмент, входят в число прочитанных только один раз.
  const sources = new Set(inputs);
  for (const part of row.excerpts ?? []) {
    if (!part || typeof part.text !== 'string' || !part.text) throw new Error('Пустой фрагмент ' + old.id);
    if (part.file) sources.add(resolve(root, part.file));
    bytes += Buffer.byteLength(part.text);
  }
  if (!bytes) throw new Error('Пустой контекст ' + old.id);
  return {
    contextBytes: bytes, reduction: old.contextBytes / bytes, inputFiles: sources.size,
    changedFiles: row.changed == null ? null : new Set(paths('changed')).size,
    calls: count('calls'), contextCalls: count('contextCalls'), fixes: count('fixes'), tokens: count('tokens'),
    calcMs: row.calcMs == null ? null : stats(row.calcMs), checkMs: row.checkMs == null ? null : stats(row.checkMs),
  };
}

// Минимальная автономная копия исходного расчёта. Старый readModel загружает даже
// исключённые из расчёта скрипты. Убираем ссылки на подложки и вид до чтения.
async function measure(runs) {
  const tmp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(tmp, 'house-audit-'));
  try {
    mkdirSync(join(dir, 'src'));
    mkdirSync(join(dir, 'tools'));
    const page = 'Трассы кабелей 1 этаж.html';
    const html = fileAtBase(page).replace(/<script src="src\/(?:underlays|view|montage-view)\.js"><\/script>/g, '');
    writeFileSync(join(dir, page), html);
    const tools = git('ls-tree', '-r', '--name-only', base, 'tools').split('\n')
      .filter(path => /^tools\/(?:check-[\w-]+|model|floor2-width)\.mjs$/.test(path));
    for (const file of ['проверка-трасс.mjs', ...tools, ...['floor1', 'floor2', 'routing', 'sizing', 'summary', 'montage'].map(n => 'src/' + n + '.js')])
      writeFileSync(join(dir, file), fileAtBase(file));
    const { loadModel } = await import(pathToFileURL(join(dir, 'tools/model.mjs')).href);
    const samples = { loadMs: [], linesMs: [], montageMs: [], checkMs: [] };
    function timed(key, action) {
      const start = performance.now();
      const result = action();
      samples[key].push(performance.now() - start);
      return result;
    }
    let model, plan;
    for (let i = 0; i < runs; i++) {
      model = timed('loadMs', loadModel);
      timed('linesMs', () => {
        for (let sp = 0; sp <= 40; sp += 2) for (const cable of model.CAB) model.offsetPts(cable, sp);
      });
      plan = timed('montageMs', () => model.buildMontage(model));
      const output = timed('checkMs', () => execFileSync(process.execPath, ['проверка-трасс.mjs'], { cwd: dir, encoding: 'utf8' }));
      if (!output.includes('15 из 15 проверок пройдено')) throw new Error(output);
    }
    const boxes = model.ITEMS.filter(i => i.k === 'box');
    return {
      node: process.version, platform: process.platform, cpu: cpus()[0]?.model.trim(), runs,
      cables: model.CAB.length, boxes: boxes.length, boxes1: boxes.filter(i => i.floor !== 2).length,
      stacks: model.STACKS.length, stacked: model.STK.size, stages: plan.stages.length,
      lengthMm: model.CAB.reduce((sum, c) => sum + c.len, 0),
      purchaseM: model.CAB.reduce((sum, c) => sum + c.buy, 0),
      checksPassed: 15,
      ...Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, stats(values)])),
    };
  } finally {
    if (realpathSync(dir) !== dir || dirname(dir) !== tmp || !basename(dir).startsWith('house-audit-'))
      throw new Error('Изменился путь к временной папке ' + dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

let runs = 3, contextOnly = false, results = {};
const args = process.argv.slice(2);
while (args.length) {
  const arg = args.shift();
  if (arg === '--context-only') contextOnly = true;
  else if (arg === '--runs') {
    runs = Number(args.shift());
    if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('--runs требует положительное целое');
  } else if (arg === '--after') {
    const path = args.shift();
    results = JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8').replace(/^\uFEFF/, ''));
    if (!results || typeof results !== 'object' || Array.isArray(results) || !Object.keys(results).length)
      throw new Error('--after требует объект с результатами одного или нескольких сценариев');
    for (const id of Object.keys(results))
      if (!scenarios.some(([key]) => key === id)) throw new Error('Неизвестный сценарий ' + id);
  } else throw new Error('Неизвестный аргумент ' + arg);
}
const rows = scenarios.map(before);
for (const row of rows) if (Object.hasOwn(results, row.id)) row.after = after(results[row.id], row);
console.log(JSON.stringify({ base, scenarios: rows, baseline: contextOnly ? null : await measure(runs) }, null, 2));
