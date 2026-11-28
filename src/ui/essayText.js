// 全文顯示：學生原文＋紅筆修正（刪除線、紅字）＋佳句底線＋眉批。核對畫面與列印共用。
import { esc } from './dom.js';
import { parseCells } from '../core/merge.js';

/** 依段落整理：[{ type:'title'|'para', cells:[{ch,cid,gid}], note, key }] */
export function essayParagraphs(raw) {
  const out = [], st = {};
  (raw.pages || []).forEach((p, pi) => (p.blocks || []).forEach((b, bi) => {
    const cells = (b.columns || []).flatMap((c) => parseCells(c, st)).filter((c) => c.ch);
    if (b.type === 'title') out.push({ type: 'title', cells, key: `${pi}-${bi}` });
    else if (b.continued && out.length && out[out.length - 1].type === 'para') out[out.length - 1].cells.push(...cells);
    else out.push({ type: 'para', cells, note: b.note || '', key: `${pi}-${bi}` });
  }));
  return out;
}

/** 一段的 HTML。ignored：老師略過的修正 */
export function paragraphHtml(cells, corrections, ignored) {
  const byId = Object.fromEntries(corrections.map((c) => [c.id, c]));
  let html = '', i = 0;
  while (i < cells.length) {
    const c = cells[i];
    if (c.cid && byId[c.cid]) {
      let j = i, text = '';
      while (j < cells.length && cells[j].cid === c.cid) { text += cells[j].ch; j++; }
      const fix = byId[c.cid];
      const good = cells.slice(i, j).some((x) => x.gid);
      let seg;
      if (ignored?.[c.cid]) seg = esc(text);
      else {
        const sug = String(fix.suggested ?? '');
        if (sug && sug.startsWith(text) && sug.length > text.length) seg = `${esc(text)}<ins>${esc(sug.slice(text.length))}</ins>`;
        else seg = `<del>${esc(text)}</del>${sug ? `<ins>${esc(sug)}</ins>` : ''}`;
      }
      html += good ? `<span class="good">${seg}</span>` : seg;
      i = j;
    } else if (c.gid) {
      let j = i, text = '';
      while (j < cells.length && cells[j].gid === c.gid && !cells[j].cid) { text += cells[j].ch; j++; }
      html += `<span class="good">${esc(text)}</span>`;
      i = j;
    } else { html += esc(c.ch); i++; }
  }
  return html;
}
