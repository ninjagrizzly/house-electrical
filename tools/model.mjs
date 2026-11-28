// Загрузка расчётной части модели в node, без браузера.
// Берёт из страницы всё до раздела 3D (данные, граф, маршруты, раскладку пучков, сводки)
// и выполняет в песочнице vm. Подложка REMPLANNER_SRC отрезается.
//
// Источник модели — путь к html или «git:<ревизия>»: версия из git (git:HEAD, git:HEAD~3, git:a1d6d6a).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODEL_NAME = 'Трассы кабелей 1 этаж.html';
export const MODEL = path.join(ROOT, MODEL_NAME);

const NAMES = ['GROUPS', 'NODES', 'EDGES', 'ITEMS', 'LINKS', 'STACKS', 'WALLS', 'CEILS', 'FLOORS', 'FURN', 'IT', 'CAB', 'RUNS', 'STK',
  'F2', 'U_WINDOWS', 'U_TRANSITIONS', 'U_DRIVERS', 'U_WALLS', 'U_CEILS', 'U_FLOORS', 'U_SPOTS', 'U_SOCKETS', 'riserCabs', 'riserSleeves', 'offsetPts', 'laneOff', 'k1Cabs', 'k1Sleeves', 'wallCounts', 'byType', 'floorTotal', 'OD'];

export function readModel(src = MODEL) {
  const m = /^git:(.+)$/.exec(src);
  if (m) return execFileSync('git', ['show', `${m[1]}:${MODEL_NAME}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  return fs.readFileSync(src, 'utf8');
}

// Для git-ревизии кладёт копию во временную папку и возвращает путь (нужно, чтобы запустить на ней проверку).
export function modelFile(src = MODEL) {
  if (!src.startsWith('git:')) return path.resolve(src);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'model-')), MODEL_NAME);
  fs.writeFileSync(f, readModel(src));
  return f;
}

export function loadModel(src = MODEL) {
  const html = readModel(src);
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];
  const cut = js.indexOf('/* =====================================================================\n   3D');
  if (cut < 0) throw new Error('не нашёл начало раздела 3D в скрипте страницы');
  const exp = NAMES.map(n => `${n}:typeof ${n}==='undefined'?undefined:${n}`).join(',');
  const core = js.slice(0, cut).split('\n').filter(l => !l.startsWith('const REMPLANNER_SRC') && !l.startsWith('const FLOOR2_SRC')).join('\n')
    + `\nglobalThis.__M={${exp}};\n})();`;
  const warns = [];
  const ctx = { window: { addEventListener() {}, THREE: {} }, THREE: {}, document: { getElementById: () => null },
    console: { log() {}, warn: (...a) => warns.push(a.join(' ')) }, REMPLANNER_SRC: '' };
  vm.runInNewContext(core, ctx);
  return { ...ctx.__M, warns };
}

// Ключ кабеля, устойчивый между версиями (id вида c51 сдвигаются при добавлении кабелей).
export const cabKey = c => `${c.g} ${c.from}→${c.to}${c.o && c.o.lbl ? ' ' + c.o.lbl : ''}`;
export const m = mm => (mm / 1000).toFixed(2);
