// Широкая фаза для проверок обоих этажей. Порог контакта не превышает разнос,
// поэтому зазор больше разноса хотя бы по одной оси исключает пару.
// Сохраняем порядок (i, j) прежнего полного перебора, в том числе для диагностики.
export function* nearPairs(segments, spacing) {
  if (!Number.isFinite(spacing) || spacing < 0) throw new Error('Некорректный разнос');
  const bounds = segments.map(({a,b},i) => ({
    i, x:Math.min(a[0],b[0]), X:Math.max(a[0],b[0]),
    y:Math.min(a[1],b[1]), Y:Math.max(a[1],b[1]),
    z:Math.min(a[2],b[2]), Z:Math.max(a[2],b[2]),
  })).sort((a,b) => a.x - b.x);
  const rows = [];
  for (let i=0; i<bounds.length; i++) {
    const a = bounds[i];
    for (let j=i+1; j<bounds.length; j++) {
      const b = bounds[j];
      if (b.x - a.X > spacing) break;
      if (a.y - b.Y > spacing || b.y - a.Y > spacing ||
          a.z - b.Z > spacing || b.z - a.Z > spacing) continue;
      (rows[Math.min(a.i,b.i)] ??= []).push(Math.max(a.i,b.i));
    }
  }
  for (let i=0; i<rows.length; i++) {
    if (rows[i]) for (const j of rows[i].sort((a,b) => a-b)) yield [segments[i],segments[j]];
  }
}
