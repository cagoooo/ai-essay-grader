// 第一步（照抄）＋第二步（批改）合併：把修正、佳句放回轉錄裡的位置，加上 [cN]…[/cN]、[gN]…[/gN] 標記。

const BLANK = new Set([' ', '　', '□', '\t']);
export const TAG = /\[\[?\s*(\/?)\s*([A-Za-z]{0,3}\d{0,4})\s*\]\]?/g;
const stripTags = (s) => String(s ?? '').replace(TAG, '').replace(/[\r\n]/g, '');
const noBlank = (s) => [...String(s ?? '')].filter((c) => !BLANK.has(c)).join('');

/** 轉錄整理成段落：{ title, paras:[文字] }（continued 的段落接到前一段） */
export function paragraphs(stage1) {
  let title = '';
  const paras = [];
  for (const p of stage1?.pages || []) {
    for (const b of p.blocks || []) {
      const text = (b.columns || []).map(stripTags).join('');
      if (b.type === 'title') title = title || text.replace(/^[　 ]+|[　 ]+$/g, '');
      else if (b.continued && paras.length) paras[paras.length - 1] += text;
      else paras.push(text.replace(/^[　 ]+/, ''));
    }
  }
  return { title, paras };
}

/** 轉錄裡出現英文字母、數字等不該出現在小學生作文的東西 → 列為「看不清楚的字」，請老師確認 */
export function suspiciousChars(stage1) {
  const out = [];
  (stage1?.pages || []).forEach((p, pi) => (p.blocks || []).forEach((b) => (b.columns || []).forEach((c) => {
    for (const m of stripTags(c).matchAll(/[A-Za-z]+/g)) out.push({ page: pi + 1, text: m[0], alt: '（轉錄出現英文字母，可能是 AI 看錯）' });
  })));
  return out;
}

export function merge(stage1, stage2) {
  const cols = [];  // [{ pi, bi, chars:[...] }]
  const flat = [];  // 非空白字
  const where = []; // flat 第 i 字 → [col, k]
  (stage1.pages || []).forEach((p, pi) => (p.blocks || []).forEach((b, bi) => (b.columns || []).forEach((c) => {
    const chars = [...stripTags(c)];
    cols.push({ pi, bi, chars });
    chars.forEach((ch, k) => { if (!BLANK.has(ch)) { flat.push(ch); where.push([cols.length - 1, k]); } });
  })));
  const text = flat.join('');
  // 注意：text 以 code point 為單位才對得上 where；中文字都在 BMP，這裡用陣列索引比對
  const used = new Array(flat.length).fill(false);
  const opens = new Map(), closes = new Map();
  const key = ([c, k]) => `${c}:${k}`;
  const push = (m, k, v, front) => { const a = m.get(k) || []; front ? a.unshift(v) : a.push(v); m.set(k, a); };

  const indexAll = (hay, needle) => {
    const out = [];
    const H = [...hay], N = [...needle];
    for (let i = 0; i + N.length <= H.length; i++) {
      let ok = true;
      for (let j = 0; j < N.length; j++) if (H[i + j] !== N[j]) { ok = false; break; }
      if (ok) out.push(i);
    }
    return out;
  };
  const find = (original, context) => {
    const o = noBlank(original), c = noBlank(context);
    if (!o) return null;
    let starts = [];
    if (c && c.includes(o)) {
      const off = [...c.slice(0, c.indexOf(o))].length;
      starts = indexAll(text, c).map((i) => i + off);
    }
    if (!starts.length) starts = indexAll(text, o);
    const len = [...o].length;
    for (const s0 of starts) if (!used.slice(s0, s0 + len).some(Boolean)) return [s0, s0 + len];
    return null;
  };

  const corrections = [], dropped = [];
  for (const c of stage2.corrections || []) {
    const orig = String(c.original ?? '').trim(), sug = String(c.suggested ?? '').trim();
    if (orig === sug) { dropped.push({ why: '原字與建議相同（假修正，已自動濾掉）', ...c }); continue; }
    const pos = find(orig, c.context);
    if (!pos) { dropped.push({ why: '在轉錄裡找不到這段原文', ...c }); continue; }
    const [a, b] = pos;
    for (let i = a; i < b; i++) used[i] = true;
    const id = `c${corrections.length + 1}`;
    push(opens, key(where[a]), `[${id}]`);
    push(closes, key(where[b - 1]), `[/${id}]`);
    corrections.push({ id, type: c.type || '修正', original: c.original, suggested: c.suggested ?? '', reason: c.reason || '',
      confirm: /確認/.test(c.type || '') });
  }
  const goods = [];
  for (const g of stage2.goods || []) {
    const pos = find(g.text, '');
    if (!pos) continue;
    const id = `g${goods.length + 1}`;
    push(opens, key(where[pos[0]]), `[${id}]`, true);
    push(closes, key(where[pos[1] - 1]), `[/${id}]`);
    goods.push({ id, text: g.text, reason: g.reason });
  }
  const notes = new Map((stage2.notes || []).map((n) => [Number(n.para), n.note || '']));
  let ci = 0, paraNo = 0;
  const pages = (stage1.pages || []).map((p) => ({
    cellsPerColumn: p.cellsPerColumn,
    blocks: (p.blocks || []).map((b) => {
      const columns = (b.columns || []).map(() => {
        const { chars } = cols[ci];
        const s = chars.map((ch, k) => (opens.get(`${ci}:${k}`) || []).join('') + ch + (closes.get(`${ci}:${k}`) || []).join('')).join('');
        ci++;
        return s;
      });
      const nb = { type: b.type === 'title' ? 'title' : 'para', columns, continued: !!b.continued, note: '' };
      if (nb.type === 'para' && !nb.continued) nb.note = notes.get(++paraNo) || '';
      return nb;
    }),
  }));
  const unclear = [...(stage1.unclear || []), ...suspiciousChars(stage1)];
  return {
    raw: { title: stage1.title || '', pages, corrections, goods, scores: stage2.scores || {}, comment: stage2.comment || '',
      formatNote: stage2.formatNote || '', note: stage2.note || '', unclear },
    dropped,
  };
}

/** 解析一行（含標記）→ 每一格 { ch, cid, gid }；st 跨行保存「目前開著的標記」 */
export function parseCells(s, st) {
  const cells = [];
  const push = (t) => { for (const ch of t) { const blank = BLANK.has(ch); cells.push({ ch: blank ? '' : ch, cid: blank ? null : st.open || null, gid: blank ? null : st.good || null }); } };
  let last = 0;
  const str = String(s ?? '').replace(/[\r\n]/g, '');
  for (const m of str.matchAll(TAG)) {
    push(str.slice(last, m.index));
    const isG = /^g/i.test(m[2]);
    if (m[1]) { if (isG) st.good = null; else st.open = null; } else if (m[2]) { if (isG) st.good = m[2]; else st.open = m[2]; }
    last = m.index + m[0].length;
  }
  push(str.slice(last));
  return cells;
}
