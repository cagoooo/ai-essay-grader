// 批改清單：所有作文的狀態，背景批改進度即時更新。
import { h, fmtTime, confirmDialog, toast } from './dom.js';
import { listEssays, onChange, deleteEssay, patchEssay } from '../core/store.js';
import { kick } from '../core/queue.js';
import { settings } from '../core/settings.js';

const STATUS = { queued: ['排隊中', 'queued'], running: ['批改中', 'running'], done: ['已完成', 'done'], error: ['失敗', 'error'] };

export async function renderList(root) {
  const urls = [];
  const head = h('div.listhead', {},
    h('div', {}, h('h1', {}, '批改清單'), h('p.lead', {}, '新增的作文會在背景排隊批改，完成後點「核對」對照原稿確認。')),
    h('div.row', {},
      h('a.btn.btn--primary', { href: '#/new' }, '➕ 新增作文'),
      h('a.btn', { href: '#/print/all' }, '🖨️ 列印全部已完成'),
      h('button.btn', { type: 'button', onclick: exportCsv }, '📊 匯出成績表')));
  const keyNotice = settings.apiKey ? null : h('div.notice.notice--info', { style: { marginBottom: '16px' } },
    '第一次使用？先到「⚙️ 設定」貼上你的免費 Gemini 金鑰（申請方法在「❓ 使用說明」）。也可以先 ',
    h('button.btn.btn--sm', { type: 'button', 'data-action': 'demo' }, '🎓 看示範作文'), ' 了解批改畫面。');
  const cards = h('div.cards');
  root.append(head, keyNotice || '', cards);

  async function draw() {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const list = await listEssays();
    cards.innerHTML = '';
    if (!list.length) {
      cards.append(h('div.empty.panel', { style: { gridColumn: '1 / -1' } },
        h('p', {}, '還沒有作文。'), h('div.row', { style: { justifyContent: 'center' } },
          h('a.btn.btn--primary', { href: '#/new' }, '➕ 新增第一篇作文'),
          h('button.btn', { type: 'button', 'data-action': 'demo' }, '🎓 看示範作文'))));
      return;
    }
    for (const e of list) {
      const [label, cls] = STATUS[e.status] || ['草稿', 'queued'];
      const url = e.pages?.[0] ? URL.createObjectURL(e.pages[0]) : '';
      if (url) urls.push(url);
      const n = e.result?.raw?.corrections?.length;
      const ign = Object.values(e.edits?.ignored || {}).filter(Boolean).length;
      cards.append(h('article.ecard', {},
        h('div.ecard__thumb', { style: { backgroundImage: url ? `url(${url})` : '' } },
          h(`span.chip.chip--${cls}`, {}, e.status === 'running' ? h('span.spin') : '', ' ', label)),
        h('div.ecard__body', {},
          h('div.ecard__title', {}, e.label || '未命名'),
          h('div.ecard__meta', {}, [e.grade, e.topic && `〈${e.topic}〉`, `${e.pages?.length || 0} 頁`].filter(Boolean).join('・')),
          h('div.ecard__meta', {}, `新增於 ${fmtTime(e.createdAt)}`),
          e.status === 'done' ? h('div.ecard__score', {}, `${e.edits?.overall ?? '—'} 級分・修正 ${n - ign}／${n} 處${e.edits?.done ? '・✔ 已核對' : ''}`) : '',
          e.status === 'running' || e.status === 'queued' ? h('div.ecard__status', {}, e.statusText || (e.status === 'queued' ? '等待中…' : '')) : '',
          e.status === 'error' ? h('div.notice.notice--err', {}, h('b', {}, e.error?.title || '失敗'), h('br'), e.error?.advice || '') : ''),
        h('div.ecard__actions', {},
          e.status === 'done' ? h('a.btn.btn--primary.btn--sm', { href: `#/essay/${e.id}` }, '✏️ 核對') : '',
          e.status === 'error' ? h('button.btn.btn--sm', { type: 'button', onclick: async () => { await patchEssay(e.id, { status: 'queued', error: null }); kick(); } }, '↻ 重試') : '',
          e.status !== 'running' ? h('button.btn.btn--ghost.btn--sm', { type: 'button', onclick: async () => {
            if (await confirmDialog(`確定刪除「${e.label || '未命名'}」？照片與批改內容都會刪除，無法復原。`, '刪除')) { await deleteEssay(e.id); draw(); toast('已刪除'); }
          } }, '🗑 刪除') : '')));
    }
  }
  await draw();
  let pending = false;
  const off = onChange(() => { if (pending) return; pending = true; setTimeout(() => { pending = false; draw(); }, 250); });
  return () => { off(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}

async function exportCsv() {
  const list = (await listEssays()).filter((e) => e.status === 'done');
  if (!list.length) { toast('還沒有已完成的作文'); return; }
  const rows = [['學生', '年級', '題目', '立意取材', '結構組織', '遣詞造句', '錯別字格式標點', '全文級分', '百分制', '採用修正數', '已核對', '總結評語']];
  for (const e of list.reverse()) {
    const ed = e.edits || {}, n = e.result.raw.corrections.length, ign = Object.values(ed.ignored || {}).filter(Boolean).length;
    rows.push([e.label, e.grade, e.topic || e.result.raw.title, ...(ed.levels || []), ed.overall, ed.score100, n - ign, ed.done ? '是' : '否', String(ed.comment || '').replace(/\s*\n+\s*/g, ' ')]);
  }
  const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `作文成績_${new Date().toLocaleDateString('zh-TW').replace(/\//g, '-')}.csv` });
  document.body.append(a); a.click(); a.remove();
  toast('已下載成績表（可用 Excel 開啟）');
}
