// 兩段式批改流程（瀏覽器與 Node 測試共用，不碰畫面）。
import { generate, parseLoose, GeminiError, DEFAULT_MODEL } from './gemini.js';
import { transcribePrompt, gradePrompt } from './prompts.js';
import { TRANSCRIBE_SCHEMA, GRADE_SCHEMA } from './schema.js';
import { merge, paragraphs } from './merge.js';

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); }, { once: true });
});

/** 呼叫並解析 JSON；格式錯、被擋、伺服器忙會自動重試（最多 3 次） */
async function callJson(opts, label, onStatus) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await generate(opts);
      const json = parseLoose(r.text);
      if (json && typeof json === 'object') return { json, ...r, attempt };
      last = new GeminiError({ code: 'format', title: `AI 回傳的資料格式不完整（${r.finishReason || '未知'}）`, advice: '會自動重試。', retry: true, raw: '' });
    } catch (err) {
      if (err?.name === 'AbortError' || !err?.retry || err.code === 'quota') throw err;
      last = err;
    }
    if (attempt < 3) {
      onStatus?.(`${label}：${last.title}，${attempt === 1 ? 3 : 8} 秒後重試…`);
      await sleep(attempt === 1 ? 3000 : 8000, opts.signal);
    }
  }
  throw last;
}

/**
 * images：[{ mime:'image/jpeg', data:'base64…' }]，依頁序
 * 回傳 { stage1, stage2, raw, dropped, usage:{stage1,stage2}, seconds:{stage1,stage2} }
 */
export async function gradeEssay({ key, model = DEFAULT_MODEL, images, grade, topic, signal, onStatus }) {
  onStatus?.('第一步：AI 逐格照抄中（約 1 分鐘）…');
  const s1 = await callJson({
    key, model, signal, schema: TRANSCRIBE_SCHEMA,
    parts: [...images.map((im) => ({ inline_data: { mime_type: im.mime, data: im.data } })), { text: transcribePrompt(images.length) }],
  }, '第一步', onStatus);
  const stage1 = s1.json;
  if (!stage1.pages?.length) throw new GeminiError({ code: 'empty', title: 'AI 沒有辨識出作文內容', advice: '請確認照片清楚、字是正的，再試一次。', retry: false, raw: '' });
  const { title, paras } = paragraphs(stage1);
  onStatus?.('第二步：AI 批改中（約 20 秒）…');
  const s2 = await callJson({
    key, model, signal, schema: GRADE_SCHEMA,
    parts: [{ text: gradePrompt({ grade, topic, title, paras, unclear: stage1.unclear }) }],
  }, '第二步', onStatus);
  const { raw, dropped } = merge(stage1, s2.json);
  return {
    stage1, stage2: s2.json, raw, dropped, model,
    usage: { stage1: s1.usage, stage2: s2.usage },
    seconds: { stage1: s1.seconds, stage2: s2.seconds },
  };
}

/** 老師修改轉錄後，只重跑第二步（只有文字，幾秒鐘） */
export async function regrade({ key, model = DEFAULT_MODEL, stage1, grade, topic, signal, onStatus }) {
  const { title, paras } = paragraphs(stage1);
  onStatus?.('重新批改中（約 20 秒）…');
  const s2 = await callJson({
    key, model, signal, schema: GRADE_SCHEMA,
    parts: [{ text: gradePrompt({ grade, topic, title, paras, unclear: stage1.unclear }) }],
  }, '批改', onStatus);
  const { raw, dropped } = merge(stage1, s2.json);
  return { stage2: s2.json, raw, dropped, usage: s2.usage, seconds: s2.seconds };
}
