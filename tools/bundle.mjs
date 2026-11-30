// Собирает страницу и части из src/ в один самодостаточный HTML, чтобы переслать модель одним файлом.
//   node tools/bundle.mjs [html | git:<ревизия>] [выходной файл]
// По умолчанию пишет dist/Трассы кабелей 1 этаж.html; папка dist в git не хранится.
import fs from 'node:fs';
import path from 'node:path';
import { MODEL, MODEL_NAME, ROOT, readModel } from './model.mjs';

const out = path.resolve(process.argv[3] || path.join(ROOT, 'dist', MODEL_NAME));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, readModel(process.argv[2] || MODEL));
console.log('Один файл:', out);
