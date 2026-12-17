// Подключаем диагностические подписи и перечень проверок только в Node.
import dependencies from '../engine/dependencies.js';
import { cabKey } from '../tools/model.mjs';
import { createChecks } from '../проверка-трасс.mjs';

export function buildDependencyIndex(model) {
  return dependencies.buildDependencyIndex(model, { cabKey, createChecks });
}
