import './styles.css';
import { h, openDialog, toast } from './ui/dom.js';
import { renderList } from './ui/list.js';
import { renderNew } from './ui/newEssay.js';
import { renderSettings } from './ui/settingsView.js';
import { renderReview } from './ui/review.js';
import { renderPrint } from './ui/print.js';
import { kick, onQueue, queueState, resume, pause } from './core/queue.js';
import { listEssays, putEssay, newId, emitChange } from './core/store.js';
import { initialEdits } from './core/queue.js';
import { settings } from './core/settings.js';

const app = document.getElementById('app');
let cleanup = null;

async function route() {
  cleanup?.(); cleanup = null;
  const hash = location.hash.replace(/^#/, '') || '/';
  const [, view, id] = hash.split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (view || 'list')));
  // 每次換頁用新的容器：前一頁如果還在計算、晚一點才畫好，只會畫進已經移除的舊容器，不會蓋到新頁面
  const root = h('div');
  app.replaceChildren(root);
  document.body.classList.toggle('printing', view === 'print');
  try {
    let c = null;
    if (!view) c = await renderList(root);
    else if (view === 'new') c = await renderNew(root);
    else if (view === 'settings') c = await renderSettings(root);
    else if (view === 'essay' && id) c = await renderReview(root, id);
    else if (view === 'print') c = await renderPrint(root, id);
    else location.hash = '#/';
    if (root.isConnected) cleanup = c; else c?.();
  } catch (err) {
    console.error(err);
    root.append(h('div.notice.notice--err', {}, `畫面載入失敗：${err.message || err}`));
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

// 頁首高度（含排隊列）給原稿區的黏住位置用
const topbar = document.querySelector('.topbar');
if (topbar && 'ResizeObserver' in window) new ResizeObserver(() => document.documentElement.style.setProperty('--hdr', `${topbar.offsetHeight}px`)).observe(topbar);

// 排隊批改的狀態列
const bar = document.getElementById('queueBar');
function renderBar(s) {
  bar.className = `queuebar${s.paused || (!s.running && s.pauseReason) ? ' paused' : ''}`;
  if (s.running) {
    bar.hidden = false;
    bar.innerHTML = '';
    bar.append(h('div.wrap', {}, h('span.spin'), ' AI 正在背景批改，請保持這個頁面開著', h('span.qb-extra', {}, '（可以先核對已完成的作文）'), '。',
      h('button.btn.btn--sm', { type: 'button', onclick: () => pause('老師按了暫停') }, '⏸ 暫停')));
  } else if (s.pauseReason) {
    bar.hidden = false;
    bar.innerHTML = '';
    bar.append(h('div.wrap', {}, '⚠️ 批改暫停：', s.pauseReason,
      settings.apiKey ? h('button.btn.btn--sm', { type: 'button', onclick: () => resume() }, '▶ 繼續批改') : h('a.btn.btn--sm', { href: '#/settings' }, '去設定', h('span.qb-extra', {}, '金鑰'))));
  } else bar.hidden = true;
}
onQueue(renderBar);
renderBar(queueState());

// 使用說明
export function showHelp() {
  openDialog(h('div', { html: `
    <h2>使用說明</h2>
    <p class="notice notice--info">這是個人製作的<b>試用版</b>小工具，讓老師試試 AI 批改手寫作文的品質；AI 會看錯字，請一定對照原稿確認。</p>
    <h3>第一次使用：申請免費的 Gemini 金鑰（約 3 分鐘）</h3>
    <ol>
      <li>用<b>個人 Gmail 帳號</b>登入 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio 金鑰頁</a>。<br><b>不要用學校信箱</b>：學校帳號常沒有免費額度。</li>
      <li>按「Create API key（建立 API 金鑰）」，複製產生的一長串金鑰。</li>
      <li>回到本網站「⚙️ 設定」，貼上金鑰、按「測試並儲存」。</li>
    </ol>
    <h3>批改一篇作文</h3>
    <ol>
      <li><b>拍照</b>：老師用紅筆批改<b>之前</b>先拍；一頁一張、手機直拿、整頁格子入鏡。拍照前<b>用便利貼遮住姓名、座號</b>。</li>
      <li>「➕ 新增作文」：選照片 → 字是歪的就按旋轉；一張照片拍到兩頁就按「切成兩頁」（直書右頁在前）。</li>
      <li>按「加入批改」，AI 會在背景排隊批改（每篇約 1～2 分鐘），可以接著新增下一位學生。</li>
      <li>批改完成後打開作文：左邊是原稿，紅框是 AI 建議修改的地方；右邊每一處修正都附<b>原稿那一行</b>，AI 看錯字時按「略過」。</li>
      <li>調整級分與評語後，按「🖨️ 列印」印出給學生的批改單（含錯字訂正格）。</li>
    </ol>
    <h3>關於隱私與費用</h3>
    <ul>
      <li>金鑰、照片與批改紀錄<b>只存在這台電腦的瀏覽器</b>，直接連到 Google，不經過其他伺服器。換電腦或清除瀏覽器資料就會不見。</li>
      <li>Google 免費額度的內容<b>可能被用來改進 Google 的產品</b>（付費方案則不會），所以請一定遮住學生姓名，不要拍到其他個資。</li>
      <li>免費額度用完時會自動暫停，等額度重置（約台灣時間下午 3～4 點）後按「繼續批改」即可，不會被扣錢。</li>
    </ul>
    <h3>為什麼 AI 先「照抄」再「批改」？</h3>
    <p>我們實測發現：AI 一邊抄一邊改，常會把學生的錯字「讀成對的」再抄下來，錯字就被藏起來了。分成兩步後，學生錯字被偷改的比例從 7/12 降到 1/12，抓到的錯字也明顯變多。</p>
  ` }), [{ label: '我知道了', kind: 'primary', value: true }]);
}

// 示範作文：用電腦字型做的模擬作文（沒有個資），老師不用金鑰就能先看看效果
export async function loadDemo() {
  const all = await listEssays();
  const old = all.find((e) => e.demo);
  if (old) { location.hash = `#/essay/${old.id}`; return; }
  toast('正在載入示範作文…');
  const [p1, p2, result] = await Promise.all([
    fetch('./demo/page1.jpg').then((r) => r.blob()), fetch('./demo/page2.jpg').then((r) => r.blob()),
    fetch('./demo/result.json').then((r) => r.json()),
  ]);
  const e = { id: newId(), createdAt: Date.now(), demo: true, label: '示範：王小明（模擬作文）', grade: '六年級', topic: '一次難忘的挑戰',
    pages: [p1, p2], status: 'done', result, edits: initialEdits(result) };
  await putEssay(e);
  emitChange(e.id);
  location.hash = `#/essay/${e.id}`;
}

document.addEventListener('click', (ev) => {
  const a = ev.target.closest('[data-action]');
  if (!a) return;
  if (a.dataset.action === 'help') showHelp();
  if (a.dataset.action === 'demo') loadDemo();
});

route();
kick();
