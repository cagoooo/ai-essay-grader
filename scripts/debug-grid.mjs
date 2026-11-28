import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { detectGrid } from '../src/core/grid.js';
const f = process.argv[2];
const img = jpeg.decode(readFileSync(f), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
const g = detectGrid(img);
console.log('cell', g.cell.toFixed(1), 'cols', g.columns.length);
for (const ci of [0, Math.floor(g.columns.length / 2), g.columns.length - 1]) {
  const col = g.columns[ci];
  console.log(`col ${ci}: x≈${col[0].quad[0][0].toFixed(0)}-${col[0].quad[1][0].toFixed(0)} rows:`, col.map((c) => `${c.quad[0][1].toFixed(0)}${c.guess ? '*' : ''}`).join(' '));
}
