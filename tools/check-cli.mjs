import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const isMain = url => process.argv[1] != null && path.resolve(process.argv[1]) === fileURLToPath(url);

export function parseSpacing(value) {
  if (String(value).trim() === '') throw new Error('Разнос должен быть числом от 0 до 40 мм');
  const spacing = Number(value);
  if (!Number.isFinite(spacing) || spacing < 0 || spacing > 40) throw new Error('Разнос должен быть числом от 0 до 40 мм');
  return spacing;
}
