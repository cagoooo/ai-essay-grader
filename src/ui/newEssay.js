// 新增作文：選照片 → 轉正、切頁、排序 → 加入批改佇列（可連續新增好幾位學生）。
import { h, toast, GRADES, openDialog } from './dom.js';
import { fileToCanvas, rotateCanvas, detectGutter, splitCanvas, canvasToJpeg } from '../core/image.js';
import { putEssay, newId, emitChange } from '../core/store.js';
import { kick } from '../core/queue.js';
import { settings } from '../core/settings.js';

export async function renderNew(root) {
  let pages = []; // [{ canvas, url }]
  const label = h('input', { type: 'text', id: 'stu', placeholder: '例如：12 號、甲班 A', autocomplete: 'off' });
  const grade = h('select', { id: 'grade' }, h('option', { value: '' }, '未指定'), GRADES.map((g) => h('option', { value: g, selected: settings.lastGrade === g }, g)));
  const topic = h('input', { type: 'text', id: 'topic', placeholder: '照片上沒寫題目時可以補充', value: settings.lastTopic });
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { addFiles(e.target.files); e.target.value = ''; } });
  const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => { addFiles(e.target.files); e.target.value = ''; } });
  const busy = h('div.muted', { hidden: true }, h('span.spin'), ' 處理照片中…');
  const grid = h('div.pages');
  const submit = h('button.btn.btn--primary', { type: 'button', disabled: true, onclick: save }, '✅ 加入批改');
  const uploader = h('div.uploader', {
    ondragover: (e) => { e.preventDefault(); uploader.classList.add('drag'); },
    ondragleave: () => uploader.classList.remove('drag'),
    ondrop: (e) => { e.preventDefault(); uploader.classList.remove('drag'); addFiles(e.dataTransfer.files); },
  },
  h('p', { style: { fontSize: 'var(--fs-md)', margin: '0 0 6px' } }, '📷 選擇或拖曳作文照片（可一次選多張，依頁序）'),
  h('p.muted', { style: { margin: '0 0 14px' } }, '字要是正的；一張照片拍到左右兩頁時按「切成兩頁」。拍照前請遮住姓名、座號。'),
  h('div.row', { style: { justifyContent: 'center' } },
    h('button.btn.btn--primary', { type: 'button', onclick: () => file.click() }, '🖼️ 選擇照片'),
    h('button.btn', { type: 'button', onclick: () => camera.click() }, '📸 用相機拍')),
  file, camera, busy);

  root.append(
    h('h1', {}, '新增作文'),
    h('p.lead', {}, '一位學生一篇。加入後會在背景批改，可以接著新增下一位。'),
    settings.apiKey ? '' : h('div.notice.notice--warn', { style: { marginBottom: '16px' } }, '還沒設定金鑰：作文可以先加入，等到「⚙️ 設定」貼上金鑰後才會開始批改。'),
    h('div.grid-2', {},
      h('div.panel.stack', {},
        h('label.field', { for: 'stu' }, '學生代號', h('small', {}, '座號或代號即可，請勿填全名'), label),
        h('div.row', { style: { alignItems: 'stretch' } },
          h('label.field', { for: 'grade', style: { flex: '1 1 140px' } }, '年級', grade),
          h('label.field', { for: 'topic', style: { flex: '2 1 220px' } }, '作文題目（選填）', topic))),
      h('div.panel', {}, uploader)),
    grid,
    h('div.row', { style: { marginTop: '18px', justifyContent: 'flex-end' } }, h('a.btn', { href: '#/' }, '取消'), submit));

  async function addFiles(list) {
    const files = [...list].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (!files.length) return;
    busy.hidden = false;
    for (const f of files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }))) {
      try { pages.push({ canvas: await fileToCanvas(f) }); } catch (err) { toast(err.message || '照片打不開'); }
    }
    busy.hidden = true;
    draw();
  }

  function draw() {
    pages.forEach((p) => { if (!p.url) p.url = p.canvas.toDataURL('image/jpeg', 0.6); });
    grid.innerHTML = '';
    pages.forEach((p, i) => {
      const landscape = p.canvas.width > p.canvas.height * 1.15;
      grid.append(h('div.pcard', {},
        h('div.row', { style: { justifyContent: 'space-between' } }, h('span.pcard__no', {}, `第 ${i + 1} 頁`),
          landscape ? h('span.chip.chip--confirm', {}, '橫的？') : ''),
        h('img.pcard__img', { src: p.url, alt: `第 ${i + 1} 頁預覽` }),
        h('div.pcard__tools', {},
          h('button.btn.btn--sm', { type: 'button', title: '逆時針轉 90 度', onclick: () => { p.canvas = rotateCanvas(p.canvas, -1); p.url = null; draw(); } }, '⟲ 左轉'),
          h('button.btn.btn--sm', { type: 'button', title: '順時針轉 90 度', onclick: () => { p.canvas = rotateCanvas(p.canvas, 1); p.url = null; draw(); } }, '⟳ 右轉'),
          landscape ? h('button.btn.btn--sm', { type: 'button', title: '左右兩頁切開，右頁在前', onclick: async () => {
            const x = await chooseSplit(p.canvas);
            if (x == null) return;
            const [r, l] = splitCanvas(p.canvas, x);
            pages.splice(i, 1, { canvas: r }, { canvas: l }); draw(); toast('已切成兩頁（右頁在前）');
          } }, '✂ 切成兩頁') : '',
          i > 0 ? h('button.btn.btn--sm', { type: 'button', title: '往前移', onclick: () => { [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; draw(); } }, '◀') : '',
          i < pages.length - 1 ? h('button.btn.btn--sm', { type: 'button', title: '往後移', onclick: () => { [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; draw(); } }, '▶') : '',
          h('button.btn.btn--sm.btn--ghost', { type: 'button', title: '移除這頁', onclick: () => { pages.splice(i, 1); draw(); } }, '🗑'))));
    });
    submit.disabled = !pages.length;
    submit.textContent = pages.length ? `✅ 加入批改（${pages.length} 頁）` : '✅ 加入批改';
  }

  async function save() {
    submit.disabled = true;
    try {
      const blobs = [];
      for (const p of pages) blobs.push(await canvasToJpeg(p.canvas));
      settings.lastGrade = grade.value; settings.lastTopic = topic.value.trim();
      const e = { id: newId(), createdAt: Date.now(), label: label.value.trim() || `作文 ${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`,
        grade: grade.value, topic: topic.value.trim(), pages: blobs, status: 'queued', statusText: '' };
      await putEssay(e);
      emitChange(e.id);
      kick();
      toast(`已加入批改：${e.label}`);
      pages = []; label.value = ''; draw(); label.focus();
    } catch (err) {
      toast(`儲存失敗：${err.message || err}`);
      submit.disabled = false;
    }
  }
  return null;
}

/** 切頁確認：顯示照片與紅色切割線（預設在自動找到的中縫），老師用滑桿調整後再切。回傳 x 或 null */
async function chooseSplit(canvas) {
  const W = canvas.width, x0 = detectGutter(canvas);
  const preview = document.createElement('canvas');
  const k = Math.min(1, 900 / W);
  preview.width = Math.round(W * k); preview.height = Math.round(canvas.height * k);
  preview.style.cssText = 'width:100%;height:auto;border-radius:10px;display:block';
  const range = h('input', { type: 'range', min: Math.round(W * 0.2), max: Math.round(W * 0.8), value: Math.round(x0), step: 1, style: { width: '100%' }, 'aria-label': '切割線位置' });
  const paint = () => {
    const x = preview.getContext('2d');
    x.drawImage(canvas, 0, 0, preview.width, preview.height);
    const px = +range.value * k;
    x.fillStyle = 'rgba(214,43,48,.12)'; x.fillRect(px, 0, preview.width - px, preview.height);
    x.strokeStyle = '#d62b30'; x.lineWidth = 3; x.setLineDash([10, 6]);
    x.beginPath(); x.moveTo(px, 0); x.lineTo(px, preview.height); x.stroke();
    x.setLineDash([]); x.font = 'bold 20px sans-serif'; x.fillStyle = '#d62b30';
    x.fillText('第 1 頁（右頁）', px + 10, 28); x.fillStyle = '#1d3270'; x.fillText('第 2 頁（左頁）', 10, 28);
  };
  range.addEventListener('input', paint);
  paint();
  const ok = await openDialog(h('div.stack', {},
    h('h2', {}, '確認切割線'),
    h('p.muted', { style: { margin: 0 } }, '紅色虛線要落在兩頁中間的裝訂處；不對的話拖動下面的滑桿調整。直書作文右頁是第 1 頁。'),
    preview, range), [{ label: '取消', value: false }, { label: '✂ 切開', kind: 'primary', value: true }]);
  return ok ? +range.value : null;
}
