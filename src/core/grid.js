// 作文簿格線偵測（從 recognition-test/grid_detect.py 移植）。只用灰階、二值化、形態學、投影，不需要 OpenCV。
// 輸入 ImageData（或 {width,height,data}），輸出 { cell, columns:[[{quad:[[x,y]×4], guess?}]] }（行由右往左、格由上往下）

/** 灰階（紅筆變白） */
export function grayNoRed({ width: W, height: H, data }) {
  const g = new Uint8ClampedArray(W * H);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    const r = data[p], gg = data[p + 1], b = data[p + 2];
    g[i] = (r > 110 && r - gg > 45 && r - b > 35) ? 255 : (0.299 * r + 0.587 * gg + 0.114 * b);
  }
  return g;
}

/** 自動二值化：比周圍 31×31 平均暗 8 以上 → 1 */
function binarize(g, W, H, win = 31, C = 8) {
  const ii = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += g[y * W + x]; ii[(y + 1) * (W + 1) + x + 1] = ii[y * (W + 1) + x + 1] + row; }
  }
  const r = win >> 1, bw = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const s = ii[y1 * (W + 1) + x1] - ii[y0 * (W + 1) + x1] - ii[y1 * (W + 1) + x0] + ii[y0 * (W + 1) + x0];
      bw[y * W + x] = g[y * W + x] < s / ((x1 - x0) * (y1 - y0)) - C ? 1 : 0;
    }
  }
  return bw;
}

/** 只留細長的線：先往垂直方向的另一邊加粗 5px，再保留長度 ≥ len 的連續段（等同直條開運算） */
function lineMask(bw, W, H, vertical, len) {
  const thick = new Uint8Array(W * H), out = new Uint8Array(W * H);
  if (vertical) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (let d = -2; d <= 2 && !v; d++) { const xx = x + d; if (xx >= 0 && xx < W) v = bw[y * W + xx]; }
      thick[y * W + x] = v;
    }
    for (let x = 0; x < W; x++) {
      let y = 0;
      while (y < H) {
        if (!thick[y * W + x]) { y++; continue; }
        let e = y;
        while (e < H && thick[e * W + x]) e++;
        if (e - y >= len) for (let k = y; k < e; k++) out[k * W + x] = 1;
        y = e;
      }
    }
  } else {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (let d = -2; d <= 2 && !v; d++) { const yy = y + d; if (yy >= 0 && yy < H) v = bw[yy * W + x]; }
      thick[y * W + x] = v;
    }
    for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        if (!thick[y * W + x]) { x++; continue; }
        let e = x;
        while (e < W && thick[y * W + e]) e++;
        if (e - x >= len) out.fill(1, y * W + x, y * W + e);
        x = e;
      }
    }
  }
  return out;
}

function peaks(prof, minVal, minGap) {
  const out = [];
  let i = 0;
  while (i < prof.length) {
    if (prof[i] >= minVal) {
      let j = i, sw = 0, sx = 0;
      while (j < prof.length && prof[j] >= minVal) { sw += prof[j]; sx += prof[j] * j; j++; }
      const c = sx / Math.max(sw, 1e-6);
      if (out.length && c - out[out.length - 1] < minGap) out[out.length - 1] = (out[out.length - 1] + c) / 2;
      else out.push(c);
      i = j;
    }
    i++;
  }
  return out;
}

/** 分段投影：每一帶各自找線的位置 */
function stripLines(mask, W, H, vertical, n, cover, minGap) {
  const along = vertical ? H : W, len = vertical ? W : H, res = [];
  for (let s = 0; s < n; s++) {
    const a0 = Math.floor(along * s / n), a1 = Math.floor(along * (s + 1) / n);
    const prof = new Float64Array(len);
    for (let a = a0; a < a1; a++) for (let b = 0; b < len; b++) prof[b] += vertical ? mask[a * W + b] : mask[b * W + a];
    const sm = new Float64Array(len);
    for (let b = 0; b < len; b++) { let t = 0; for (let d = -2; d <= 2; d++) { const k = b + d; if (k >= 0 && k < len) t += prof[k]; } sm[b] = t / 5; }
    res.push([(a0 + a1) / 2, peaks(sm, cover * (a1 - a0), minGap)]);
  }
  return res;
}

/** 二次曲線最小平方擬合 */
function polyfit(t, p, deg) {
  const n = deg + 1, A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (let i = 0; i < t.length; i++) {
    const pw = [1]; for (let k = 1; k < 2 * n; k++) pw.push(pw[k - 1] * t[i]);
    for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) A[r][c] += pw[r + c]; A[r][n] += pw[r] * p[i]; }
  }
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  const coef = A.map((row, i) => row[n] / row[i]); // coef[k] 對應 t^k
  return (x) => coef.reduce((s, c, k) => s + c * x ** k, 0);
}

/** 格線應平滑：擬合後反覆丟掉偏太遠的點，再在每一帶用擬合值（順便補上沒偵測到的段） */
function smooth(t, p, tAll, maxDev) {
  let keep = t.map(() => true), f = null;
  for (let it = 0; it < 4; it++) {
    const tt = t.filter((_, i) => keep[i]), pp = p.filter((_, i) => keep[i]);
    if (tt.length < 3) return null;
    f = polyfit(tt, pp, tt.length >= 5 ? 2 : 1);
    if (!f) return null;
    const nk = t.map((x, i) => Math.abs(f(x) - p[i]) < Math.max(3, maxDev));
    if (nk.every((v, i) => v === keep[i])) break;
    keep = nk;
  }
  const kt = t.filter((_, i) => keep[i]);
  const lo = Math.min(...kt), hi = Math.max(...kt);
  const T = tAll.filter((x) => x >= lo - 1 && x <= hi + 1);
  return { t: T, p: T.map(f) };
}

function link(strips, tol, minHits) {
  let best = 0;
  strips.forEach((s, k) => { if (s[1].length > strips[best][1].length) best = k; });
  const tAll = strips.map((s) => s[0]), lines = [];
  for (const p of strips[best][1]) {
    const pts = new Map([[best, p]]);
    for (const dir of [-1, 1]) {
      let cur = p;
      for (let k = best + dir; k >= 0 && k < strips.length; k += dir) {
        const cand = strips[k][1];
        if (!cand.length) continue;
        const q = cand.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a));
        if (Math.abs(q - cur) < tol) { pts.set(k, q); cur = q; }
      }
    }
    if (pts.size >= minHits) {
      const ks = [...pts.keys()].sort((a, b) => a - b);
      const L = smooth(ks.map((k) => strips[k][0]), ks.map((k) => pts.get(k)), tAll, tol * 0.5);
      if (L) lines.push(L);
    }
  }
  return lines;
}

/** 折線在 t 的位置（線性內插、兩端外插） */
function at(L, t) {
  const T = L.t, P = L.p, n = T.length;
  if (n === 1) return P[0];
  if (t <= T[0]) return P[0] + (P[1] - P[0]) * (t - T[0]) / (T[1] - T[0]);
  if (t >= T[n - 1]) return P[n - 1] + (P[n - 1] - P[n - 2]) * (t - T[n - 1]) / (T[n - 1] - T[n - 2]);
  for (let i = 1; i < n; i++) if (t <= T[i]) return P[i - 1] + (P[i] - P[i - 1]) * (t - T[i - 1]) / (T[i] - T[i - 1]);
  return P[n - 1];
}

function cross(vl, hl) {
  let y = [...hl.p].sort((a, b) => a - b)[hl.p.length >> 1], x = 0;
  for (let k = 0; k < 3; k++) { x = at(vl, y); y = at(hl, x); }
  return [x, y];
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

function edgeSupport(hmask, W, H, col) {
  let hit = 0, tot = 0;
  for (const c of col) {
    const [[x0, y0], [x1, y1]] = c.quad;
    for (let k = 0; k < 7; k++) {
      const f = 0.2 + 0.1 * k, x = Math.round(x0 + (x1 - x0) * f), y = Math.round(y0 + (y1 - y0) * f);
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      tot++;
      let v = 0; for (let d = -3; d <= 3 && !v; d++) { const yy = y + d; if (yy >= 0 && yy < H) v = hmask[yy * W + x]; }
      hit += v;
    }
  }
  return hit / Math.max(tot, 1);
}

/** 同一頁每一行格數應相同：以眾數為準，少的照格高往下（上）補，多的切掉 */
function normalizeRows(grid) {
  const counts = grid.filter((c) => c.length).map((c) => c.length);
  if (!counts.length) return grid;
  const freq = new Map(); counts.forEach((c) => freq.set(c, (freq.get(c) || 0) + 1));
  const n = [...freq].sort((a, b) => b[1] - a[1])[0][0];
  const good = grid.map((c, i) => [i, c]).filter(([, c]) => c.length === n);
  const top = (c) => (c.quad[0][1] + c.quad[1][1]) / 2;
  return grid.map((col, i) => {
    if (col.length === n || !col.length) return col;
    const [, ref] = good.reduce((a, b) => (Math.abs(b[0] - i) < Math.abs(a[0] - i) ? b : a));
    const refTop = top(ref[0]);
    const h = median(col.map((c) => c.quad[3][1] - c.quad[0][1]));
    let start = 0; col.forEach((c, k) => { if (Math.abs(top(c) - refTop) < Math.abs(top(col[start]) - refTop)) start = k; });
    let cells = col.slice(start, start + n);
    while (cells.length < n) {
      const [tl, tr, br, bl] = cells[cells.length - 1].quad;
      cells.push({ quad: [bl, br, [br[0] + (br[0] - tr[0]), br[1] + h], [bl[0] + (bl[0] - tl[0]), bl[1] + h]], guess: true });
    }
    while (top(cells[0]) - refTop > h * 0.5) {
      const [tl, tr] = cells[0].quad;
      cells = [{ quad: [[tl[0], tl[1] - h], [tr[0], tr[1] - h], tr, tl], guess: true }, ...cells.slice(0, -1)];
    }
    return cells;
  });
}

export function detectGrid(img, nStrips = 14) {
  const W = img.width, H = img.height;
  const g = grayNoRed(img), bw = binarize(g, W, H);
  const vmask = lineMask(bw, W, H, true, Math.max(25, Math.floor(H / 30)));
  const hmask = lineMask(bw, W, H, false, Math.max(25, Math.floor(W / 30)));
  const vs = stripLines(vmask, W, H, true, nStrips, 0.55, W * 0.012);
  const gaps = vs.flatMap(([, p]) => p.slice(1).map((v, i) => v - p[i]));
  if (gaps.length < 3) return null;
  // 一格寬：格子通常是正方形 → 先量橫線間距（格高），再找寬度差不多的直條（稿紙的窄空白欄不會被誤認）
  const hs0 = stripLines(hmask, W, H, false, nStrips, 0.45, H * 0.015);
  const rgaps = hs0.flatMap(([, p]) => p.slice(1).map((v, i) => v - p[i])).filter((v) => v > H * 0.02);
  let cell = null;
  if (rgaps.length >= 3) {
    const rh = median(rgaps), sq = gaps.filter((v) => Math.abs(v - rh) < rh * 0.25);
    if (sq.length >= 3) cell = median(sq);
  }
  if (cell == null) { // 退回：最常見的間距
    const mn = Math.min(...gaps), mx = Math.max(...gaps), bins = 60, step = (mx - mn) / bins || 1, hist = new Array(bins + 1).fill(0);
    gaps.forEach((v) => hist[Math.floor((v - mn) / step)]++);
    const k = hist.indexOf(Math.max(...hist));
    cell = median(gaps.filter((v) => v >= mn + k * step && v <= mn + (k + 1) * step));
  }
  const vlines = link(vs, cell * 0.3, Math.floor(nStrips / 3)).sort((a, b) => at(a, H / 2) - at(b, H / 2));
  const hs = stripLines(hmask, W, H, false, nStrips, 0.45, cell * 0.5);
  const hlines = link(hs, cell * 0.3, Math.floor(nStrips / 4));
  const cols = [];
  for (let i = 0; i < vlines.length - 1; i++) {
    const w = at(vlines[i + 1], H / 2) - at(vlines[i], H / 2);
    if (Math.abs(w - cell) < cell * 0.25) cols.push([vlines[i], vlines[i + 1]]);
  }
  cols.reverse(); // 直書：由右往左
  let grid = cols.map(([L, R]) => {
    const xm = (at(L, H / 2) + at(R, H / 2)) / 2;
    const hsorted = [...hlines].sort((a, b) => at(a, xm) - at(b, xm));
    const cells = [];
    for (let j = 0; j < hsorted.length - 1; j++) {
      const T = hsorted[j], B = hsorted[j + 1], h = at(B, xm) - at(T, xm);
      if (Math.abs(h - cell) < cell * 0.3) cells.push({ quad: [cross(L, T), cross(R, T), cross(R, B), cross(L, B)] });
    }
    return cells;
  });
  grid = grid.filter((col) => edgeSupport(hmask, W, H, col) >= 0.5); // 頁邊：沒有真的橫線
  grid = normalizeRows(grid);
  return { cell, columns: grid, width: W, height: H };
}

/** 每一格「有沒有字」0～1：數比這一格底色暗 40 以上的點（鉛筆字比印刷虛線深）。空格 <1%、有字 >3%。 */
export function inkMap(img, grid, delta = 40) {
  const g = grayNoRed(img), W = img.width, H = img.height;
  return grid.columns.map((col) => col.map((c) => {
    const xs = c.quad.map((p) => p[0]), ys = c.quad.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sx = (x1 - x0) * 0.12, sy = (y1 - y0) * 0.12; // 四邊各內縮 12%（與 Python 版相同，逗號常寫在格子右上角，不能縮太多）
    const vals = [];
    for (let y = Math.max(0, Math.round(y0 + sy)); y < Math.min(H, Math.round(y1 - sy)); y++)
      for (let x = Math.max(0, Math.round(x0 + sx)); x < Math.min(W, Math.round(x1 - sx)); x++) vals.push(g[y * W + x]);
    if (!vals.length) return 0;
    const sorted = Float64Array.from(vals).sort();
    const bg = sorted[Math.floor(sorted.length * 0.7)];
    let dark = 0; for (const v of vals) if (v < bg - delta) dark++;
    const pct = dark / vals.length * 100;
    return Math.min(1, Math.max(0, (pct - 1) / 2));
  }));
}

/**
 * 雙頁照片的中縫：兩頁的格線之間「最寬的空隙」（在畫面中間 30%～70% 範圍內）。
 * 找不到明顯的空隙就回傳 null（交給亮度法或老師手動調整）。img 建議先縮到寬約 1000px。
 */
export function gutterFromLines(img) {
  const W = img.width, H = img.height;
  const bw = binarize(grayNoRed(img), W, H);
  const vmask = lineMask(bw, W, H, true, Math.max(20, Math.floor(H / 30)));
  const vs = stripLines(vmask, W, H, true, 6, 0.55, W * 0.012);
  const best = vs.reduce((a, b) => (b[1].length > a[1].length ? b : a))[1];
  if (best.length < 6) return null;
  const gaps = best.slice(1).map((x, i) => ({ a: best[i], b: x, w: x - best[i] }));
  const med = median(gaps.map((g) => g.w));
  const mid = gaps.filter((g) => (g.a + g.b) / 2 > W * 0.3 && (g.a + g.b) / 2 < W * 0.7).sort((p, q) => q.w - p.w)[0];
  return mid && mid.w > med * 1.6 ? (mid.a + mid.b) / 2 : null;
}
