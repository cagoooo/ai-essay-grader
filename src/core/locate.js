// 把 AI 抄的字放到照片上的格子（從 recognition-test/locate.py 移植）。
// 整篇依閱讀順序對齊，「換行」當錨點；不完全相信 AI 的換行與段首空格。
import { parseCells } from './merge.js';

const BRK = { brk: true };
const PUNCT = new Set('，、。：；！？「」『』（）…—─-,.;:!?○〇');

function alignSeq(atoks, gtoks) {
  const A = atoks.length, G = gtoks.length, NEG = -1e9;
  const dp = Array.from({ length: A + 1 }, () => new Float64Array(G + 1).fill(NEG));
  const op = Array.from({ length: A + 1 }, () => new Int8Array(G + 1));
  dp[0][0] = 0;
  const skipA = (t) => (t === BRK ? -2.5 : t.ch ? -1.2 : -0.3);
  const skipG = (t) => (t === BRK ? -2.5 : -1.2 * t.ink - 0.4 * (1 - t.ink)); // 跳過空格也扣一點：同一行字中間不會突然空好幾格
  const pair = (a, g) => {
    if ((a === BRK) !== (g === BRK)) return null;
    if (a === BRK) return 3;
    const k = g.ink;
    if (!a.ch) return 0.5 - 1.5 * k;
    if (PUNCT.has(a.ch)) return 2.3 * k - 0.3; // 小標點常偵測不到墨跡
    return 4 * k - 2;                          // 一般的字一定有墨跡
  };
  const sg = gtoks.map(skipG);
  for (let g = 1; g <= G; g++) { dp[0][g] = dp[0][g - 1] + sg[g - 1]; op[0][g] = 2; }
  for (let a = 1; a <= A; a++) {
    const ta = atoks[a - 1], sa = skipA(ta), prev = dp[a - 1], cur = dp[a];
    cur[0] = prev[0] + sa; op[a][0] = 1;
    for (let g = 1; g <= G; g++) {
      let best = prev[g] + sa, o = 1;
      const v = cur[g - 1] + sg[g - 1];
      if (v > best) { best = v; o = 2; }
      const ps = pair(ta, gtoks[g - 1]);
      if (ps !== null && prev[g - 1] + ps > best) { best = prev[g - 1] + ps; o = 0; }
      cur[g] = best; op[a][g] = o;
    }
  }
  const res = new Map();
  let a = A, g = G;
  while (a > 0 || g > 0) {
    const o = op[a][g];
    if (o === 0) { res.set(a - 1, g - 1); a--; g--; } else if (o === 1) a--; else g--;
  }
  return res;
}

/**
 * raw：合併後的結果（pages→blocks→columns，含 [c]/[g] 標記）
 * pages：[{ grid, ink }]（每張照片一份）
 * 回傳 placed：[{ page, col, row, quad, ch, cid, gid }]
 */
export function locate(raw, pages) {
  const st = {}, atoks = [];
  for (const p of raw.pages || []) for (const b of p.blocks || []) for (const c of b.columns || []) {
    const cs = parseCells(c, st);
    while (cs.length && !cs[cs.length - 1].ch) cs.pop();
    if (cs.length) atoks.push(...cs, BRK);
  }
  const gtoks = [];
  pages.forEach(({ grid, ink }, pi) => {
    if (!grid) return;
    grid.columns.forEach((col, ci) => {
      col.forEach((c, ri) => gtoks.push({ page: pi, col: ci, row: ri, quad: c.quad, ink: ink[ci][ri] }));
      gtoks.push(BRK);
    });
  });
  const m = alignSeq(atoks, gtoks);
  const placed = [];
  let prev = null; // 前一個放上去的字（給找不到位置的字推測用）
  atoks.forEach((t, a) => {
    if (t === BRK || !t.ch) return;
    const g = m.get(a);
    if (g != null) {
      const c = gtoks[g];
      prev = { page: c.page, col: c.col, row: c.row, quad: c.quad, ch: t.ch, cid: t.cid, gid: t.gid };
      placed.push(prev);
    } else if (prev && t.cid) {
      // AI 換行位置跟原稿不同時，偶爾會有字找不到格子：先標在前一個字的下一格（虛線），老師看整行原稿仍能確認
      const col = pages[prev.page].grid.columns[prev.col];
      const row = Math.min(prev.row + 1, col.length - 1);
      placed.push({ page: prev.page, col: prev.col, row, quad: col[row].quad, ch: t.ch, cid: t.cid, gid: t.gid, guess: true });
    }
  });
  return placed;
}
