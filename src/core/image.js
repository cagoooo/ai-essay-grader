import { gutterFromLines } from './grid.js';

// 照片處理（瀏覽器）：讀檔轉正、旋轉 90°、找中縫切兩頁、壓縮、轉 base64、裁格子小圖。

const WORK_MAX = 2600; // 編輯時保留的長邊上限
export const SEND_MAX = 2000; // 送 AI 與存檔的長邊上限（與試驗相同）

export async function fileToCanvas(file) {
  let src, w, h, close = () => {};
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = src.width; h = src.height; close = () => src.close?.();
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new Error('照片打不開（可能是 HEIC 格式，請改用 JPG 或截圖後再上傳）'); }
    src = img; w = img.naturalWidth; h = img.naturalHeight; close = () => URL.revokeObjectURL(url);
  }
  const k = Math.min(1, WORK_MAX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(src, 0, 0, c.width, c.height);
  close();
  return c;
}

/** dir = 1 順時針、-1 逆時針 */
export function rotateCanvas(c, dir) {
  const o = document.createElement('canvas');
  o.width = c.height; o.height = c.width;
  const x = o.getContext('2d');
  x.translate(o.width / 2, o.height / 2);
  x.rotate(dir * Math.PI / 2);
  x.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}

/** 找雙頁照片的中縫：先找「兩頁格線之間最寬的空隙」，找不到再退回找最暗的直條（裝訂處的陰影） */
export function detectGutter(c) {
  const W = c.width, H = c.height, s = Math.min(1, 1000 / W);
  {
    const t = document.createElement('canvas');
    t.width = Math.round(W * s); t.height = Math.round(H * s);
    t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
    const x = gutterFromLines(t.getContext('2d').getImageData(0, 0, t.width, t.height));
    if (x != null) return x / s;
  }
  const t = document.createElement('canvas');
  t.width = Math.round(W * s); t.height = Math.round(H * s);
  const x = t.getContext('2d', { willReadFrequently: true });
  x.drawImage(c, 0, 0, t.width, t.height);
  const { data } = x.getImageData(0, 0, t.width, t.height);
  const col = new Float64Array(t.width);
  const y0 = Math.round(t.height * 0.15), y1 = Math.round(t.height * 0.85);
  for (let y = y0; y < y1; y++) for (let i = 0; i < t.width; i++) {
    const p = (y * t.width + i) * 4;
    col[i] += data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
  }
  const a = Math.round(t.width * 0.3), b = Math.round(t.width * 0.7);
  let best = (a + b) >> 1, bv = Infinity;
  for (let i = a; i < b; i++) {
    let v = 0; for (let d = -3; d <= 3; d++) v += col[Math.min(t.width - 1, Math.max(0, i + d))];
    if (v < bv) { bv = v; best = i; }
  }
  return best / s;
}

/** 從 x 切開；直書作文「右頁在前」，所以回傳 [右頁, 左頁] */
export function splitCanvas(c, x) {
  const cut = (sx, sw) => {
    const o = document.createElement('canvas');
    o.width = Math.round(sw); o.height = c.height;
    o.getContext('2d').drawImage(c, sx, 0, sw, c.height, 0, 0, sw, c.height);
    return o;
  };
  const pad = Math.round(c.width * 0.004);
  return [cut(x - pad, c.width - x + pad), cut(0, x + pad)];
}

/** 縮到長邊 SEND_MAX、存成 JPG */
export function canvasToJpeg(c, max = SEND_MAX, q = 0.88) {
  const k = Math.min(1, max / Math.max(c.width, c.height));
  let src = c;
  if (k < 1) {
    src = document.createElement('canvas');
    src.width = Math.round(c.width * k); src.height = Math.round(c.height * k);
    const x = src.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, src.width, src.height);
  }
  return new Promise((res, rej) => src.toBlob((b) => (b ? res(b) : rej(new Error('照片轉檔失敗'))), 'image/jpeg', q));
}

export function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

export async function blobToCanvas(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

export const imageData = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);

/**
 * 整行原稿小圖：把一行格子由上往下接起來，目標格子框紅框（就算定位偏一格，老師也看得到正確的字）。
 * column：該行的格子 [{quad}]；rows：要框起來的格子序號
 */
export function columnStrip(pageCanvas, column, rows, size = 60, guess = false) {
  const o = document.createElement('canvas');
  o.width = size + 8; o.height = column.length * size + 8;
  const x = o.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height);
  column.forEach((c, i) => {
    const xs = c.quad.map((p) => p[0]), ys = c.quad.map((p) => p[1]);
    const sx = Math.min(...xs), sy = Math.min(...ys), sw = Math.max(...xs) - sx, sh = Math.max(...ys) - sy;
    x.drawImage(pageCanvas, sx, sy, sw, sh, 4, 4 + i * size, size, size);
  });
  x.lineWidth = 3.5; x.strokeStyle = guess ? '#c9700f' : '#d62b30';
  if (guess) x.setLineDash([7, 5]); // 推測位置用虛線
  rows.forEach((r) => x.strokeRect(5.5, 5.5 + r * size, size - 3, size - 3));
  return o;
}
