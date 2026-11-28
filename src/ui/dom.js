// 小工具：建立元素、跳脫文字、提示訊息、對話框。

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** h('div.cls#id', {attr}, ...children) */
export function h(sel, attrs = {}, ...kids) {
  const [tag, ...rest] = sel.split(/(?=[.#])/);
  const el = document.createElement(tag || 'div');
  for (const r of rest) { if (r[0] === '.') el.classList.add(r.slice(1)); else el.id = r.slice(1); }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

let toastTimer;
export function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/** 開對話框；buttons：[{label, kind, value}]，回傳按下的 value */
export function openDialog(content, buttons = [{ label: '關閉', kind: 'primary', value: true }]) {
  const d = document.getElementById('dialog');
  d.innerHTML = '';
  const body = h('div.dialog__body', {}, content);
  const foot = h('div.dialog__foot');
  return new Promise((res) => {
    for (const b of buttons) foot.append(h(`button.btn${b.kind ? '.btn--' + b.kind : ''}`, { type: 'button', onclick: () => { d.close(); res(b.value); } }, b.label));
    d.append(body, foot);
    d.onclose = () => res(undefined);
    d.showModal();
  });
}

export const confirmDialog = (msg, ok = '確定', kind = 'red') =>
  openDialog(h('p', {}, msg), [{ label: '取消', value: false }, { label: ok, kind, value: true }]);

export const fmtTime = (t) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const GRADES = ['一年級', '二年級', '三年級', '四年級', '五年級', '六年級'];
