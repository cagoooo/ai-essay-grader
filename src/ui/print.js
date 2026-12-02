// 列印：給學生的批改單（全文紅筆、眉批、級分、評語、佳句、修正一覽、錯字訂正格）。用瀏覽器「列印 → 另存 PDF」即可。
import { h, esc } from './dom.js';
import { getEssay, listEssays } from '../core/store.js';
import { DIMS } from '../core/prompts.js';
import { essayParagraphs, paragraphHtml } from './essayText.js';

const CSS = `
.sheet { background: #fff; color: #111; padding: 18mm 16mm; margin: 0 auto 18px; width: 210mm; min-height: 297mm; box-shadow: 0 2px 14px rgba(0,0,0,.12); font-size: 11.5pt; line-height: 1.75; }
.sheet h2 { font-size: 16pt; margin: 0 0 4px; color: #1d3270; }
.sheet h3 { font-size: 12.5pt; margin: 14px 0 6px; color: #1d3270; border-left: 4px solid #d62b30; padding-left: 8px; }
.sheet .meta { color: #555; margin-bottom: 8px; }
.sheet .essay { font-family: var(--f-hand); font-size: 13.5pt; line-height: 2.2; }
.sheet .essay p { margin: 0 0 6px; text-indent: 2em; }
.sheet .essay .t { text-align: center; font-weight: 700; text-indent: 0; }
.sheet .essay del { color: #777; text-decoration-color: #d62b30; }
.sheet .essay ins { color: #d62b30; text-decoration: none; font-weight: 700; }
.sheet .essay .good { background: linear-gradient(transparent 60%, rgba(47,125,79,.25) 0); }
.sheet .pnote { font-family: var(--f-ui); font-size: 10pt; color: #d62b30; margin: -2px 0 8px; text-indent: 0; }
.sheet table { border-collapse: collapse; width: 100%; font-size: 10.5pt; }
.sheet td, .sheet th { border: 1px solid #bbb; padding: 4px 8px; text-align: left; vertical-align: top; }
.sheet th { background: #eef2f8; }
.sheet .scorebar { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; background: #eef4fb; border-radius: 8px; padding: 8px 12px; }
.sheet .scorebar b { font-size: 20pt; color: #1d3270; }
.sheet .comment { font-family: var(--f-hand); font-size: 13pt; color: #b01e23; white-space: pre-wrap; border: 1px dashed #d62b30; border-radius: 8px; padding: 8px 12px; }
.practice { display: flex; flex-wrap: wrap; gap: 10px; }
.practice .w { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.practice .cells { display: flex; }
.practice .c { width: 13mm; height: 13mm; border: 1px solid #8fbf9f; display: flex; align-items: center; justify-content: center; font-family: var(--f-hand); font-size: 20pt; }
.practice .c:first-child { color: #d62b30; }
.practice small { color: #777; font-size: 8.5pt; }
.printbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
@media print {
  @page { size: A4; margin: 0; }
  .printbar { display: none !important; }
  .sheet { box-shadow: none; margin: 0; width: auto; min-height: auto; page-break-after: always; }
}
@media screen and (max-width: 860px) {
  .sheet { width: auto; padding: 16px; min-height: 0; }
  .sheet td { white-space: normal !important; word-break: break-all; }
  .sheet td:first-child { white-space: nowrap !important; word-break: normal; }
  .practice small { font-size: 10pt; }
}
`;

export async function renderPrint(root, id) {
  const list = id === 'all' ? (await listEssays()).filter((e) => e.status === 'done').reverse() : [await getEssay(id)].filter((e) => e?.status === 'done');
  root.append(h('style', {}, CSS));
  root.append(h('div.printbar', {},
    h('a.btn', { href: id === 'all' ? '#/' : `#/essay/${id}` }, '← 返回'),
    h('button.btn.btn--primary', { type: 'button', onclick: () => window.print() }, `🖨️ 列印／存成 PDF（${list.length} 份）`),
    h('span.muted', {}, '列印對話框選「另存為 PDF」就能存檔；每位學生一頁起。')));
  if (!list.length) { root.append(h('p.empty.panel', {}, '沒有已完成的作文可以列印。')); return null; }
  for (const e of list) root.append(sheet(e));
  return null;
}

function sheet(e) {
  const raw = e.result.raw, ed = e.edits, fixes = raw.corrections || [];
  const active = fixes.filter((f) => !ed.ignored[f.id]);
  const paras = essayParagraphs(raw);
  let n = 0;
  const essayHtml = paras.map((p) => {
    if (p.type === 'title') return `<p class="t">${paragraphHtml(p.cells, fixes, ed.ignored)}</p>`;
    n++;
    const note = ed.notes[p.key] ?? p.note;
    return `<p>${paragraphHtml(p.cells, fixes, ed.ignored)}</p>${note ? `<p class="pnote">✎ ${esc(note)}</p>` : ''}`;
  }).join('');
  // 錯字訂正：錯別字類、建議字 1～4 個國字的，每字寫三遍
  const seen = new Set();
  const typos = active.filter((f) => /錯別|錯字|別字/.test(f.type) && /^[一-鿿]{1,4}$/.test(String(f.suggested || '')))
    .filter((f) => !seen.has(f.suggested) && seen.add(f.suggested));
  const date = new Date().toLocaleDateString('zh-TW');
  return h('article.sheet', { html: `
    <h2>〈${esc(e.topic || raw.title || '作文')}〉批改單</h2>
    <div class="meta">${esc(e.label || '')}　${esc(e.grade || '')}　批改日期：${date}</div>
    <div class="scorebar"><span>全文 <b>${ed.overall}</b> 級分</span>${ed.score100 !== '' ? `<span>百分制 <b>${esc(ed.score100)}</b> 分</span>` : ''}
      ${DIMS.map((d, i) => `<span>${esc(d.name)}：${ed.levels[i]}</span>`).join('')}</div>
    <h3>老師的話</h3><div class="comment">${esc(ed.comment || '')}</div>
    <h3>作文（紅字是修改建議，綠底線是佳句）</h3><div class="essay">${essayHtml}</div>
    ${raw.goods?.length ? `<h3>佳句</h3><ul>${raw.goods.map((g) => `<li><span style="font-family:var(--f-hand)">「${esc(g.text)}」</span>　${esc(g.reason || '')}</li>`).join('')}</ul>` : ''}
    ${active.length ? `<h3>修正一覽</h3><table><tr><th>類型</th><th>原文 → 建議</th><th>說明</th></tr>${active.map((f) => `<tr><td>${esc(String(f.type).replace(/（.*）/, ''))}</td><td style="font-family:var(--f-hand);white-space:nowrap">${esc(f.original)} → <b style="color:#d62b30">${esc(f.suggested || '（刪除）')}</b></td><td>${esc(f.reason || '')}</td></tr>`).join('')}</table>` : ''}
    ${typos.length ? `<h3>錯字訂正（每個字寫三遍）</h3><div class="practice">${typos.map((f) => [...f.suggested].map((ch) => `<div class="w"><div class="cells"><span class="c">${esc(ch)}</span><span class="c"></span><span class="c"></span><span class="c"></span></div><small>原寫「${esc(f.original)}」</small></div>`).join('')).join('')}</div>` : ''}
  ` });
}
