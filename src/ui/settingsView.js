// 設定：Gemini 金鑰（只存在這台裝置）、模型、簽名、評語字數。
import { h, toast } from './dom.js';
import { settings, MODEL_OPTIONS } from '../core/settings.js';
import { testKey, GeminiError } from '../core/gemini.js';
import { kick, resume, queueState } from '../core/queue.js';
import { storageEstimate } from '../core/store.js';

export async function renderSettings(root) {
  const key = h('input', { type: 'password', id: 'key', value: settings.apiKey, placeholder: 'AIza… 或 AQ.…', autocomplete: 'off', spellcheck: 'false' });
  const show = h('button.btn.btn--sm', { type: 'button', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; show.textContent = key.type === 'password' ? '👁 顯示' : '🙈 隱藏'; } }, '👁 顯示');
  const model = h('select', { id: 'model' }, MODEL_OPTIONS.map((m) => h('option', { value: m.id, selected: settings.model === m.id }, m.label)));
  const result = h('div', { 'aria-live': 'polite' });
  const testBtn = h('button.btn.btn--primary', { type: 'button', onclick: test }, '🔌 測試並儲存');
  const signer = h('input', { type: 'text', id: 'signer', value: settings.signer, placeholder: '例如：王老師' });
  const limit = h('select', { id: 'limit' }, [80, 100, 150, 200].map((n) => h('option', { value: n, selected: settings.commentLimit === n }, `${n} 字`)));
  const est = await storageEstimate();

  root.append(
    h('h1', {}, '設定'),
    h('p.lead', {}, '這些設定只存在這台電腦的瀏覽器，不會上傳。'),
    h('div.grid-2', {},
      h('section.panel.stack', {},
        h('h2', {}, '🔑 Gemini 金鑰'),
        h('div.notice.notice--info', { html: `還沒有金鑰？用<b>個人 Gmail</b>登入 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio 金鑰頁</a>，按「Create API key」複製貼到下面。<br><b>不要用學校信箱</b>：學校帳號常沒有免費額度。` }),
        h('label.field', { for: 'key' }, '金鑰', h('div.row', { style: { flexWrap: 'nowrap' } }, key, show)),
        h('label.field', { for: 'model' }, '使用的模型', h('small', {}, '三個都有免費額度（2026-11-28 查證官方定價頁）'), model),
        h('div.row', {}, testBtn, h('button.btn.btn--ghost', { type: 'button', onclick: () => { settings.apiKey = ''; key.value = ''; result.innerHTML = ''; toast('已清除這台電腦上的金鑰'); } }, '清除金鑰')),
        result,
        h('div.notice.notice--warn', { html: '<b>隱私提醒</b>：Google 免費額度的內容可能被用來改進 Google 的產品（付費方案則不會）。拍照前請遮住學生姓名、座號，也不要拍到其他個資。<br>金鑰存在這台電腦的瀏覽器：公用電腦用完請按「清除金鑰」。' })),
      h('section.panel.stack', {},
        h('h2', {}, '✍️ 評語'),
        h('label.field', { for: 'signer' }, '簽名', h('small', {}, '按「加上簽名」時使用'), signer),
        h('label.field', { for: 'limit' }, 'AI 重寫評語的字數上限', limit),
        h('h2', { style: { marginTop: '8px' } }, '💾 資料'),
        h('p.muted', {}, '作文照片與批改紀錄存在這台電腦的瀏覽器。換電腦、清除瀏覽器資料或用無痕視窗都會看不到。',
          est ? ` 目前使用約 ${(est.usage / 1048576).toFixed(1)} MB。` : ''))));

  signer.addEventListener('change', () => { settings.signer = signer.value.trim(); toast('已儲存簽名'); });
  limit.addEventListener('change', () => { settings.commentLimit = +limit.value; toast('已儲存'); });
  model.addEventListener('change', () => { settings.model = model.value; toast(`已改用 ${model.value}`); });

  async function test() {
    const k = key.value.trim();
    if (!k) { result.innerHTML = ''; result.append(h('div.notice.notice--err', {}, '請先貼上金鑰。')); return; }
    testBtn.disabled = true;
    result.innerHTML = '';
    result.append(h('p.muted', {}, h('span.spin'), ' 測試中…'));
    try {
      const r = await testKey(k, model.value);
      settings.apiKey = k; settings.model = model.value;
      result.innerHTML = '';
      result.append(h('div.notice.notice--info', {}, `✅ 金鑰可以使用（${model.value}，${r.seconds} 秒），已儲存在這台電腦。`));
      if (queueState().pauseReason) resume(); else kick();
    } catch (err) {
      result.innerHTML = '';
      const e = err instanceof GeminiError ? err : { title: '測試失敗', advice: String(err?.message || err), raw: '' };
      result.append(h('div.notice.notice--err', {}, h('b', {}, `❌ ${e.title}`), h('br'), e.advice || '',
        e.raw ? h('details', {}, h('summary', {}, 'Google 原始訊息'), h('code', { style: { wordBreak: 'break-all' } }, e.raw)) : ''));
    } finally { testBtn.disabled = false; }
  }
  return null;
}
