// 核對畫面：左邊原稿（紅框標出 AI 建議修改處），右邊修正清單（每處附原稿整行）、評分評語、全文。
import { h, esc, toast, openDialog } from './dom.js';
import { getEssay, patchEssay, onChange } from '../core/store.js';
import { blobToCanvas, imageData, columnStrip } from '../core/image.js';
import { detectGrid, inkMap } from '../core/grid.js';
import { locate } from '../core/locate.js';
import { DIMS, rewriteCommentPrompt } from '../core/prompts.js';
import { generate } from '../core/gemini.js';
import { settings } from '../core/settings.js';
import { paragraphs as essayParas } from '../core/merge.js';
import { essayParagraphs, paragraphHtml } from './essayText.js';

const cache = new Map(); // id → { canvases, urls, pages:[{grid,ink}], placed }

async function analyze(e) {
  const hit = cache.get(e.id);
  if (hit && hit.resultAt === e.finishedAt) return hit;
  const canvases = [], urls = [], pages = [];
  for (const b of e.pages) {
    const c = await blobToCanvas(b);
    canvases.push(c); urls.push(URL.createObjectURL(b));
    await new Promise((r) => setTimeout(r, 0));
    let grid = null, ink = [];
    try { grid = detectGrid(imageData(c)); if (grid) ink = inkMap(imageData(c), grid); } catch (err) { console.warn('格線偵測失敗', err); }
    pages.push({ grid, ink });
  }
  const placed = pages.some((p) => p.grid) ? locate(e.result.raw, pages) : [];
  const out = { canvases, urls, pages, placed, resultAt: e.finishedAt };
  cache.set(e.id, out);
  return out;
}

export async function renderReview(root, id) {
  let e = await getEssay(id);
  if (!e) { root.append(h('div.notice.notice--err', {}, '找不到這篇作文。'), h('a.btn', { href: '#/' }, '回清單')); return null; }
  if (e.status !== 'done') {
    root.append(h('div.panel.empty', {}, h('p', {}, e.status === 'error' ? `批改失敗：${e.error?.title || ''}` : 'AI 還在批改這篇作文…'), h('a.btn', { href: '#/' }, '回清單')));
    const off = onChange((cid) => { if (cid === id) getEssay(id).then((n) => { if (n?.status === 'done') { off(); root.innerHTML = ''; renderReview(root, id); } }); });
    return off;
  }
  root.append(h('div.panel.empty', {}, h('span.spin'), ' 正在對照原稿格子…'));
  const A = await analyze(e);
  root.innerHTML = '';

  const raw = e.result.raw;
  const fixes = raw.corrections || [];
  const ed = e.edits;
  let page = 0, selected = null, tab = 'fix', saveTimer = null;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => patchEssay(id, { edits: ed }), 400); };
  const cellsOf = (cid) => A.placed.filter((p) => p.cid === cid);
  const pageOf = (cid) => { const c = cellsOf(cid)[0]; return c ? c.page : null; };

  // ---- 頁首 ----
  const doneBtn = h('button.btn.btn--sm', { type: 'button', onclick: () => { ed.done = !ed.done; save(); drawHead(); toast(ed.done ? '已標記為核對完成' : '已取消標記'); } });
  const drawHead = () => { doneBtn.textContent = ed.done ? '✔ 已核對完成' : '☐ 標記核對完成'; doneBtn.className = `btn btn--sm${ed.done ? ' btn--primary' : ''}`; };
  drawHead();
  const head = h('div.review__head', {},
    h('a.btn.btn--sm', { href: '#/' }, '← 清單'),
    h('h1', {}, e.label || '未命名'),
    h('span.muted', {}, [e.grade, `〈${e.topic || raw.title || '未訂題目'}〉`, e.demo ? '示範作文' : ''].filter(Boolean).join('・')),
    h('span', { style: { marginLeft: 'auto' } }), doneBtn,
    h('a.btn.btn--sm', { href: `#/print/${id}` }, '🖨️ 列印'));

  // ---- 左：原稿 ----
  const tabsEl = h('div.viewer__tabs');
  const img = h('img', { alt: '作文原稿照片' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const stage = h('div.viewer__stage', {}, img, svg);
  const showGrid = h('input', { type: 'checkbox', id: 'sg', onchange: () => drawViewer() });
  const viewer = h('section.viewer', { 'aria-label': '作文原稿' }, tabsEl, stage,
    h('div.row', { style: { marginTop: '8px', fontSize: 'var(--fs-sm)' } },
      h('span', {}, '🟥 建議修改　🟧 請老師確認　⬜ 已略過'),
      h('label', { for: 'sg', style: { marginLeft: 'auto' } }, showGrid, ' 顯示偵測到的格子')),
    A.pages.some((p) => !p.grid) ? h('div.notice.notice--warn', { style: { marginTop: '8px' } }, '有照片找不到作文格線（可能拍得太歪或不是方格作文簿），那一頁無法標出修正位置，請直接對照右側說明。') : '');

  function drawViewer() {
    tabsEl.innerHTML = '';
    A.urls.forEach((_, i) => tabsEl.append(h(`button.btn.btn--sm${i === page ? '.btn--primary' : ''}`, { type: 'button', onclick: () => { page = i; drawViewer(); } }, `第 ${i + 1} 頁`)));
    const c = A.canvases[page];
    img.src = A.urls[page];
    svg.setAttribute('viewBox', `0 0 ${c.width} ${c.height}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const pts = (q) => q.map((p) => p.join(',')).join(' ');
    let s = '';
    if (showGrid.checked && A.pages[page].grid) for (const col of A.pages[page].grid.columns) for (const cell of col) s += `<polygon class="ov-grid" points="${pts(cell.quad)}"/>`;
    for (const p of A.placed) if (p.page === page && p.gid) s += `<polygon class="ov-good" points="${pts(p.quad)}"/>`;
    for (const u of raw.unclear || []) {
      const p = A.placed.find((x) => x.page === page && x.ch === String(u.text || '')[0] && !x.cid);
      if (p) s += `<polygon class="ov-unclear" points="${pts(p.quad)}"><title>AI 看不清楚：${esc(u.text)}／${esc(u.alt || '')}</title></polygon>`;
    }
    for (const f of fixes) {
      const cls = `ov-box${ed.ignored[f.id] ? ' ign' : f.confirm ? ' conf' : ''}${selected === f.id ? ' sel' : ''}`;
      for (const p of cellsOf(f.id)) if (p.page === page) s += `<polygon class="${cls}${p.guess ? ' guess' : ''}" data-cid="${f.id}" points="${pts(p.quad)}"><title>${esc(f.original)} → ${esc(f.suggested || '刪除')}${p.guess ? '（推測位置）' : ''}</title></polygon>`;
    }
    svg.innerHTML = s;
  }
  svg.addEventListener('click', (ev) => { const cid = ev.target.closest('[data-cid]')?.dataset.cid; if (cid) select(cid, true); });

  // ---- 右：分頁 ----
  const tabBar = h('div.tabs', { role: 'tablist' });
  const pane = h('div.stack');
  const side = h('section.side', { 'aria-label': '批改內容' }, tabBar, pane);
  const TABS = [['fix', `修正（${fixes.length}）`], ['score', '評分評語'], ['text', '全文']];
  function drawTabs() {
    tabBar.innerHTML = '';
    for (const [k, l] of TABS) tabBar.append(h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; drawTabs(); drawPane(); } }, l));
  }
  function drawPane() {
    pane.innerHTML = '';
    if (tab === 'fix') drawFixes(); else if (tab === 'score') drawScore(); else drawText();
  }

  function select(cid, fromViewer) {
    selected = selected === cid && fromViewer ? null : cid;
    const pg = pageOf(cid);
    if (pg != null && pg !== page) page = pg;
    drawViewer();
    if (tab !== 'fix') { tab = 'fix'; drawTabs(); }
    drawPane();
    if (fromViewer && selected) pane.querySelector(`[data-fix="${cid}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function stripFor(cells) {
    if (!cells.length) return h('small.muted', {}, '原稿位置找不到');
    const { page: pg, col } = cells[0];
    const column = A.pages[pg].grid.columns[col];
    const rows = cells.filter((c) => c.page === pg && c.col === col).map((c) => c.row);
    const guess = cells.every((c) => c.guess);
    const cv = columnStrip(A.canvases[pg], column, rows, 60, guess);
    cv.title = guess ? `原稿第 ${pg + 1} 頁：AI 換行的位置跟原稿不同，虛線框是推測位置，請在這一行附近找` : `原稿第 ${pg + 1} 頁的這一行（紅框是 AI 說的位置）`;
    const wrap = h('div.strip-scroll', {}, cv);
    const rowPx = 60 * (46 / 68); // 小圖每格 60px、整張寬 68px，畫面上縮成 46px 寬
    requestAnimationFrame(() => { const r = Math.max(0, Math.min(...rows)); wrap.scrollTop = Math.max(0, (r - 2) * rowPx); });
    return wrap;
  }

  function drawFixes() {
    const n = fixes.length, used = fixes.filter((f) => !ed.ignored[f.id]).length;
    pane.append(h('div.row', {},
      h('span.chip.chip--done', {}, `採用 ${used}／${n}`),
      fixes.some((f) => f.confirm) ? h('span.chip.chip--confirm', {}, `請老師確認 ${fixes.filter((f) => f.confirm).length}`) : '',
      h('span.muted', { style: { fontSize: 'var(--fs-sm)' } }, '看原稿小圖確認：是學生寫錯，還是 AI 看錯？')));
    if (!n) pane.append(h('p.muted', {}, 'AI 沒有找到需要修改的地方。'));
    for (const f of fixes) {
      const ign = !!ed.ignored[f.id];
      const sug = String(f.suggested ?? '');
      const card = h(`article.fix${ign ? '.ign' : ''}${selected === f.id ? '.sel' : ''}`, { 'data-fix': f.id, onclick: (ev) => { if (!ev.target.closest('button')) select(f.id); } },
        h('div.fix__text', {},
          h('div.row', {}, h('span.chip.chip--type', {}, f.type.replace(/（.*）/, '')), f.confirm ? h('span.chip.chip--confirm', {}, '請老師看原稿確認') : '',
            pageOf(f.id) != null ? h('span.muted', { style: { fontSize: 'var(--fs-xs)' } }, `第 ${pageOf(f.id) + 1} 頁`) : ''),
          h('div.fix__change', { html: `<del>${esc(f.original)}</del> → <b>${esc(sug || '（刪除）')}</b>` }),
          h('div.fix__reason', {}, f.reason)),
        h('div.fix__strip', {}, stripFor(cellsOf(f.id)),
          h(`button.btn.btn--sm${ign ? '' : '.btn--primary'}`, { type: 'button', 'aria-pressed': String(!ign), onclick: () => { ed.ignored[f.id] = !ign; save(); drawViewer(); drawPane(); } }, ign ? '已略過' : '✓ 採用')));
      pane.append(card);
    }
    const unclear = (raw.unclear || []).filter((u) => !fixes.some((f) => String(f.original).includes(u.text)));
    if (unclear.length) {
      pane.append(h('h3', { style: { marginTop: '8px' } }, '🟧 AI 看不清楚的字'),
        h('p.muted', { style: { fontSize: 'var(--fs-sm)', margin: 0 } }, '這些字 AI 不太確定，有空請對照原稿看一眼。'));
      for (const u of unclear) {
        const p = A.placed.filter((x) => x.ch === String(u.text || '')[0] && !x.cid).slice(0, 1);
        pane.append(h('article.fix', {}, h('div.fix__text', {}, h('div.fix__change', { html: `<b>${esc(u.text)}</b>` }), h('div.fix__reason', {}, u.alt ? `也可能是：${u.alt}` : '')),
          h('div.fix__strip', {}, stripFor(p))));
      }
    }
    if (e.result.dropped?.length) {
      pane.append(h('details.dropped', {}, h('summary', {}, `已自動濾掉 ${e.result.dropped.length} 處（例如原字和建議相同的假修正）`),
        h('ul', {}, e.result.dropped.map((d) => h('li', {}, `${d.original} → ${d.suggested || '刪除'}：${d.why}`)))));
    }
  }

  function drawScore() {
    const big = h('span.overall__big', {}, String(ed.overall));
    const s100 = h('input', { type: 'number', min: 0, max: 100, value: ed.score100, style: { width: '90px' }, 'aria-label': '百分制分數',
      onchange: () => { ed.score100 = s100.value === '' ? '' : Math.max(0, Math.min(100, Math.round(+s100.value))); save(); } });
    const bump = (d) => { ed.overall = Math.max(1, Math.min(6, ed.overall + d)); big.textContent = ed.overall; save(); };
    pane.append(h('div.overall', {},
      h('button.btn.btn--sm', { type: 'button', 'aria-label': '降低級分', onclick: () => bump(-1) }, '－'), big, h('span', {}, '級分'),
      h('button.btn.btn--sm', { type: 'button', 'aria-label': '提高級分', onclick: () => bump(1) }, '＋'),
      h('label', { style: { marginLeft: 'auto' } }, '百分制 ', s100, ' 分'),
      h('small.muted', { style: { width: '100%' } }, `AI 參考：${raw.scores?.overall ?? '—'} 級分・${raw.scores?.score100 ?? '—'} 分（會考寫作 1～6 級分）`)));
    const dims = h('div.dims');
    DIMS.forEach((d, i) => {
      const opts = (raw.scores?.dimensions?.[i]?.options || []).filter(Boolean);
      const lv = h('div.levels', { role: 'group', 'aria-label': `${d.name}級分` });
      const drawLv = () => { lv.innerHTML = ''; for (let n = 1; n <= 6; n++) lv.append(h('button', { type: 'button', 'aria-pressed': String(ed.levels[i] === n), onclick: () => { ed.levels[i] = n; save(); drawLv(); } }, n)); };
      drawLv();
      dims.append(h('div.dim', {}, h('div.dim__head', {}, h('b', {}, d.name), lv),
        opts.map((o, k) => h('p.dim__opt', {}, h('span.chip', { style: { background: k ? 'var(--orange-soft)' : 'var(--green-soft)', color: k ? 'var(--orange)' : 'var(--green)' } }, k ? '建議' : '亮點'), ' ', o,
          h('button.btn.btn--ghost.btn--sm', { type: 'button', title: '把這句加到總結評語', onclick: () => { ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + o; ta.dispatchEvent(new Event('input')); } }, '＋')))));
    });
    const count = h('small.muted');
    const ta = h('textarea', { rows: 7, style: { fontFamily: 'var(--f-hand)', fontSize: 'var(--fs-md)' }, 'aria-label': '總結評語',
      oninput: () => { ed.comment = ta.value; count.textContent = `${ta.value.replace(/\s/g, '').length} 字`; save(); } });
    ta.value = ed.comment || '';
    count.textContent = `${ta.value.replace(/\s/g, '').length} 字`;
    const aiBtn = h('button.btn.btn--sm', { type: 'button', onclick: rewrite }, '✨ AI 依目前級分重寫');
    async function rewrite() {
      if (!settings.apiKey) { toast('請先到「設定」貼上金鑰'); return; }
      aiBtn.disabled = true; aiBtn.textContent = '撰寫中…';
      const before = ta.value;
      try {
        const fixesText = fixes.filter((f) => !ed.ignored[f.id]).map((f) => `${f.original}→${f.suggested || '刪除'}`).join('；');
        const { paras, title } = essayParas(e.result.stage1 || raw);
        const r = await generate({ key: settings.apiKey, model: settings.model, json: false, maxOutputTokens: 4096,
          parts: [{ text: rewriteCommentPrompt({ grade: e.grade, title, paras, levels: ed.levels, fixes: fixesText, limit: settings.commentLimit }) }] });
        const sign = before.split('\n').filter((l) => l.trim().startsWith('——'));
        ta.value = r.text.trim() + (sign.length ? '\n\n' + sign.join('\n') : '');
        ta.dispatchEvent(new Event('input'));
        toast('已重寫評語（可按「復原」改回）');
        undo.hidden = false; undo.onclick = () => { ta.value = before; ta.dispatchEvent(new Event('input')); undo.hidden = true; };
      } catch (err) { openDialog(h('div', {}, h('h2', {}, err.title || '重寫失敗'), h('p', {}, err.advice || String(err.message || err)))); }
      finally { aiBtn.disabled = false; aiBtn.textContent = '✨ AI 依目前級分重寫'; }
    }
    const undo = h('button.btn.btn--sm.btn--ghost', { type: 'button', hidden: true }, '↩ 復原');
    pane.append(dims, h('div.stack', {},
      h('div.row', {}, h('b', {}, '✍️ 總結評語'), count, h('span', { style: { marginLeft: 'auto' } }), aiBtn, undo),
      ta,
      h('div.row', {},
        h('button.btn.btn--sm', { type: 'button', onclick: () => {
          const s = `—— ${settings.signer || '老師'}　${new Date().toLocaleDateString('zh-TW')}`;
          ta.value = ta.value.replace(/\s+$/, '') + (ta.value.trim() ? '\n\n' : '') + s; ta.dispatchEvent(new Event('input'));
          if (!settings.signer) toast('可以到「設定」填寫簽名');
        } }, '🖊 加上簽名'),
        h('button.btn.btn--sm', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(ta.value); toast('已複製評語'); } catch { ta.select(); toast('已選取，請按 Ctrl+C 複製'); } } }, '📋 複製'))));
  }

  function drawText() {
    const paras = essayParagraphs(raw);
    const box = h('div.essay-text');
    let n = 0;
    for (const p of paras) {
      if (p.type === 'title') { box.append(h('p.t', { html: paragraphHtml(p.cells, fixes, ed.ignored) })); continue; }
      n++;
      const key = p.key;
      box.append(h('p', { html: paragraphHtml(p.cells, fixes, ed.ignored) }));
      const note = h('input', { type: 'text', value: ed.notes[key] ?? p.note, 'aria-label': `第 ${n} 段眉批`, style: { fontSize: 'var(--fs-sm)', minHeight: '38px' },
        onchange: () => { ed.notes[key] = note.value; save(); } });
      box.append(h('div.note', {}, h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, `眉批 ${n}`, note)));
    }
    pane.append(h('p.muted', { style: { fontSize: 'var(--fs-sm)', margin: 0 } }, '紅字是採用的修正、綠底線是佳句。眉批可以直接修改。'),
      box, raw.formatNote ? h('div.notice.notice--info', {}, `格式提醒：${raw.formatNote}`) : '',
      raw.note ? h('div.notice.notice--warn', {}, raw.note) : '');
  }

  root.append(h('div.review', {}, head, viewer, side));
  drawViewer(); drawTabs(); drawPane();
  return () => { clearTimeout(saveTimer); patchEssay(id, { edits: ed }); };
}
