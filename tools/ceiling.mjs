// Для осевого участка пересечение проекций по X и Y точно даёт пересечение
// с прямоугольником потолка, в том числе между концами короткого участка.
// Границы зон включаются, на общей грани действует более высокая отметка.
export function upperCeiling(M, a, b) {
  let height = M.F2 + 2850;
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  for (const [west, south, east, north, z] of M.U_CEILS ?? []) {
    if (x0 <= east && x1 >= west && y0 <= north && y1 >= south) height = Math.max(height, z);
  }
  return height;
}
