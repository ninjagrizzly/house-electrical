// Ширина совместных потолочных ходов 2 этажа по фактическим полосам.
// Сумма «ширина между крайними осями × длина хода» — сравнительная метрика,
// а не площадь уникальной поверхности потолка: пересекающиеся ходы считаются отдельно.
import { loadModel } from './model.mjs';
import { isMain } from './check-cli.mjs';

export function floor2Width(M, spacing = 20) {
  if (M.F2 == null) return { widthLength: 0, parallelLength: 0, stackedLength: 0, sections: [] };
  const bands = new Map();
  for (const c of M.CAB) for (const q of c.segs) {
    if (q.ax === 2 || q.a[2] < M.F2 + 2800) continue;
    const key = `${q.ax}:${Math.round(q.a[1 - q.ax] * 1000) / 1000}`;
    if (!bands.has(key)) bands.set(key, []);
    bands.get(key).push({ c, q, lo: Math.min(q.a[q.ax], q.b[q.ax]), hi: Math.max(q.a[q.ax], q.b[q.ax]),
      lat: q.a[1 - q.ax] + M.laneOff(c, q, spacing)[1 - q.ax] });
  }
  let widthLength = 0, parallelLength = 0, stackedLength = 0;
  const sections = [];
  for (const [key, segs] of bands) {
    const cuts = [...new Set(segs.flatMap(s => [s.lo, s.hi]))].sort((a, b) => a - b);
    let peakWidth = 0, peakColumns = 0;
    for (let i = 1; i < cuts.length; i++) {
      const mid = (cuts[i - 1] + cuts[i]) / 2, length = cuts[i] - cuts[i - 1];
      const active = [...new Map(segs.filter(s => s.lo < mid && s.hi > mid).map(s => [s.c.id, s])).values()];
      if (!active.length) continue;
      const columns = new Map();
      for (const s of active) {
        const k = Math.round(s.lat * 1000) / 1000;
        if (!columns.has(k)) columns.set(k, []);
        columns.get(k).push(s);
      }
      const positions = [...columns.keys()], width = Math.max(...positions) - Math.min(...positions);
      widthLength += width * length;
      if (active.length > 1) parallelLength += active.length * length;
      for (const col of columns.values()) if (col.length > 1) stackedLength += col.length * length;
      peakWidth = Math.max(peakWidth, width); peakColumns = Math.max(peakColumns, columns.size);
    }
    const [axis, coordinate] = key.split(':').map(Number);
    sections.push({ axis, coordinate, peakWidth, peakColumns });
  }
  return { widthLength: widthLength / 1e6, parallelLength: parallelLength / 1000,
    stackedLength: stackedLength / 1000, sections: sections.sort((a, b) => b.peakWidth - a.peakWidth) };
}

if (isMain(import.meta.url)) {
  for (const source of process.argv.slice(2).length ? process.argv.slice(2) : [undefined]) {
    const result = floor2Width(loadModel(source));
    console.log(`${source || 'Рабочая модель'}: ширина × длина ${result.widthLength.toFixed(3)} м²; ` +
      `совместный ход ${result.parallelLength.toFixed(1)} кабель·м; одной колонкой ${result.stackedLength.toFixed(1)} кабель·м`);
    for (const s of result.sections.filter(s => s.peakWidth > 0))
      console.log(`  ${s.axis === 0 ? 'X, y' : 'Y, x'}=${s.coordinate}: до ${s.peakColumns} колонок, ${s.peakWidth} мм между осями`);
  }
}
