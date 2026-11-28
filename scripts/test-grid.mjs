// 格線偵測＋定位的 JavaScript 版，跟 Python 版比對（Node）。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { detectGrid, inkMap } from '../src/core/grid.js';
import { locate } from '../src/core/locate.js';

const ROOT = '../recognition-test';
const decode = (f) => jpeg.decode(readFileSync(f), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
const truthRaw = (t) => ({ pages: t.pages.map((p) => ({ blocks: [{ type: 'para', columns: p.columns }] })) });

for (const essay of ['模擬作文_一次難忘的挑戰', '真實01_C切兩頁', '真實02_切兩頁']) {
  const dir = join(ROOT, 'samples', essay);
  const files = readdirSync(dir).filter((f) => /^page\d+\.jpg$/.test(f)).sort();
  const t0 = Date.now();
  const pages = files.map((f) => { const img = decode(join(dir, f)); const grid = detectGrid(img); return { grid, ink: grid ? inkMap(img, grid) : [] }; });
  const ms = Date.now() - t0;
  console.log(`== ${essay}：${pages.map((p) => p.grid ? `${p.grid.columns.length} 行×${Math.max(...p.grid.columns.map((c) => c.length))} 格` : '失敗').join('、')}（${ms} ms）`);
  const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8'));
  const tp = locate(truthRaw(truth), pages);
  const tcell = new Map(tp.map((p) => [`${p.page},${p.col},${p.row}`, p.ch]));
  const tchars = new Set(tp.map((p) => p.ch));
  for (const tag of ['2stageB__r1', '2stageB__r2', '2stageB__r3']) {
    let f; try { f = readFileSync(join(ROOT, 'results', essay, `gemini-3.8-flash__${tag}.json`), 'utf8'); } catch { continue; }
    const placed = locate(JSON.parse(f).raw, pages);
    let ok = 0, tot = 0;
    for (const p of placed) {
      const k = `${p.page},${p.col},${p.row}`;
      if (!tchars.has(p.ch) || tcell.get(k) === '？') continue;
      tot++; if (tcell.get(k) === p.ch) ok++;
    }
    console.log(`   ${tag}：位置正確 ${ok}/${tot}（${(ok / tot * 100).toFixed(1)}%）；參考答案放上 ${tp.length} 字`);
  }
}
