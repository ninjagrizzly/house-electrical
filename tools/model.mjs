// Рабочие данные и автономные варианты JSON считаются непосредственно в Node.
// Для сравнения с другими ревизиями расчёт берётся из их собственных файлов.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calculate } from '../engine/index.js';
import { readData } from './data.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODEL_NAME = 'Трассы кабелей 1 этаж.html';
export const MODEL = path.join(ROOT, MODEL_NAME);

const NAMES = ['GROUPS', 'NODES', 'EDGES', 'ITEMS', 'LINKS', 'STACKS', 'WALLS', 'CEILS', 'FLOORS', 'FURN', 'IT', 'CAB', 'RUNS', 'STK',
  'TVS', 'ROOMS', 'U_ROOMS', 'UNDER', 'STZ', 'ISSUES',
  'F2', 'U_WINDOWS', 'U_TRANSITIONS', 'U_DRIVERS', 'U_WALLS', 'U_CEILS', 'U_FLOORS', 'U_SPOTS', 'U_SOCKETS', 'riserCabs', 'riserSleeves', 'offsetPts', 'boxHulls', 'laneOff', 'k1Cabs', 'k1Sleeves', 'wallCounts', 'byType', 'floorTotal', 'OD', 'buildMontage', 'SIZING', 'UPSIZED'];
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
const attr = (attrs, name) => (new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs) || [])[1];
const remote = src => /^(?:[a-z]+:)?\/\//i.test(src);
// Части, которые расчёту не нужны: подложки, 3D и интерфейс (view.js и режимы вида *-view.js).
const NOT_CORE = /(?:^|\/)(?:underlays|view|[\w-]+-view)\.js$/;
const VIEW_START = '/* =====================================================================\n   3D';

function open(src) {
  const m = /^git:(.+)$/.exec(src);
  if (m) {
    const show = rel => execFileSync('git', ['show', `${m[1]}:${rel}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
    return { html: show(MODEL_NAME), part: show };
  }
  const dir = path.dirname(path.resolve(src));
  return { html: fs.readFileSync(src, 'utf8'), part: rel => fs.readFileSync(path.join(dir, rel), 'utf8') };
}

// Вся модель одним HTML: местные скрипты страницы встроены, имя файла сохранено в data-src.
export function readModel(src = MODEL, { coreOnly = false } = {}) {
  const { html, part } = open(src);
  return html.replace(SCRIPT, (tag, attrs) => {
    const file = attr(attrs, 'src');
    if (coreOnly && NOT_CORE.test(file || '')) return '';
    return file && !remote(file) ? `<script data-src="${file}">\n${part(file)}</script>` : tag;
  });
}

// Вставляет код в конец закрытой функции src/view.js, перед её последней строкой «})();»: так инструменты получают
// доступ к камере и состоянию вида. Режимы вида из своих файлов (*-view.js) подключаются после view.js и не мешают.
// Версии до разделения на файлы — один встроенный скрипт: вставка перед последним «})();» страницы.
export function injectView(html, code) {
  const start = html.indexOf('<script data-src="src/view.js">');
  const stop = start < 0 ? html.length : html.indexOf('</script>', start);
  const end = html.lastIndexOf('})();', stop);
  if (end < 0 || end < start) throw new Error('не нашёл конец скрипта вида src/view.js');
  return html.slice(0, end) + code + html.slice(end);
}

// Кладёт самодостаточную копию во временную папку и возвращает путь (нужно, чтобы открыть версию из git).
export function modelFile(src = MODEL) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'model-')), MODEL_NAME);
  fs.writeFileSync(f, readModel(src));
  return f;
}

export function loadModel(src = MODEL) {
  if (!src.startsWith('git:')) {
    if (path.resolve(src) === MODEL) return calculate(readData());
    if (/\.json$/i.test(src)) return calculate(JSON.parse(fs.readFileSync(src, 'utf8')));
  }
  return loadHistoricalModel(src);
}

// Только для доверенных снимков и локальной истории проекта. Старые ревизии
// получают прежние переменные, новые экспортируют результат через HOUSE_MODEL.
function loadHistoricalModel(src) {
  const scripts = [...readModel(src, { coreOnly: true }).matchAll(SCRIPT)].map(([, attrs, text]) => ({ file: attr(attrs, 'data-src'), src: attr(attrs, 'src'), text }));
  const exp = `\nglobalThis.__M={${NAMES.map(n => `${n}:typeof ${n}==='undefined'?undefined:${n}`).join(',')}};\n})();`;
  const single = scripts.find(s => !s.file && !s.src && s.text.includes(VIEW_START));
  let core;
  if (single) {
    // Версия до разделения: один скрипт-функция, расчётная часть — всё до раздела 3D, подложки отрезаются.
    core = single.text.slice(0, single.text.indexOf(VIEW_START)).split('\n')
      .filter(l => !l.startsWith('const REMPLANNER_SRC') && !l.startsWith('const FLOOR2_SRC')).join('\n') + exp;
  } else {
    const parts = scripts.filter(s => !s.src && !NOT_CORE.test(s.file || ''));
    if (!parts.some(s => s.file)) throw new Error('не нашёл расчётную часть модели: ни скриптов из src/, ни раздела 3D во встроенном скрипте');
    core = `(function(){'use strict';\n${parts.map(s => s.text).join('\n')}${exp}`;
  }
  const warns = [];
  const ctx = { addEventListener() {}, THREE: {}, structuredClone, document: { getElementById: () => null },
    console: { log() {}, warn: (...a) => warns.push(a.join(' ')) }, REMPLANNER_SRC: '' };
  ctx.window = ctx;
  vm.runInNewContext(core, ctx);
  if (ctx.HOUSE_MODEL) return ctx.HOUSE_MODEL;
  return { ...ctx.__M, warns };
}

// Подпись для диагностики и сопоставления со старыми версиями, где id зависел от позиции.
export const cabKey = c => `${c.g} ${c.from}→${c.to}${c.o && c.o.lbl ? ' ' + c.o.lbl : ''}`;
export const m = mm => (mm / 1000).toFixed(2);
