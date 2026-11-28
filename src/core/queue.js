// 背景排隊批改：一篇一篇送出，頁面開著就會一直跑。額度用完會自動暫停。
import { listEssays, getEssay, patchEssay, emitChange } from './store.js';
import { blobToBase64 } from './image.js';
import { gradeEssay } from './pipeline.js';
import { settings } from './settings.js';

const state = { running: false, paused: false, pauseReason: '', currentId: null, ctl: null };
const subs = new Set();
export const queueState = () => ({ ...state });
export const onQueue = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const notify = () => subs.forEach((fn) => fn(queueState()));

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* 不支援就算了 */ }
}

export function resume() { state.paused = false; state.pauseReason = ''; notify(); kick(); }
export function pause(reason = '已暫停') { state.paused = true; state.pauseReason = reason; state.ctl?.abort(); notify(); }

/** 有排隊中的作文就開始跑（重複呼叫沒關係） */
export async function kick() {
  if (state.running || state.paused) return;
  if (!settings.apiKey) { state.pauseReason = '還沒設定 Gemini 金鑰'; notify(); return; }
  state.pauseReason = ''; // 有金鑰了，清掉之前「還沒設定金鑰」的提示
  state.running = true; notify();
  await keepAwake(true);
  try {
    for (;;) {
      if (state.paused) break;
      const next = (await listEssays()).filter((e) => e.status === 'queued').sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!next) break;
      await runOne(next.id);
    }
  } finally {
    state.running = false; state.currentId = null; notify();
    await keepAwake(false);
  }
}

async function runOne(id) {
  const e = await getEssay(id);
  state.currentId = id; state.ctl = new AbortController(); notify();
  await patchEssay(id, { status: 'running', statusText: '準備照片…', error: null });
  try {
    const images = [];
    for (const b of e.pages) images.push({ mime: 'image/jpeg', data: await blobToBase64(b) });
    const result = await gradeEssay({
      key: settings.apiKey, model: settings.model, images, grade: e.grade, topic: e.topic, signal: state.ctl.signal,
      onStatus: (s) => patchEssay(id, { statusText: s }),
    });
    await patchEssay(id, (cur) => ({
      status: 'done', statusText: '', result, finishedAt: Date.now(),
      edits: initialEdits(result, cur.edits),
    }));
  } catch (err) {
    if (err?.name === 'AbortError') { await patchEssay(id, { status: 'queued', statusText: '' }); return; }
    const info = { title: err?.title || '批改沒有完成', advice: err?.advice || String(err?.message || err), raw: err?.raw || '', code: err?.code || 'error' };
    if (['quota', 'no-free', 'invalid', 'leaked', 'prepay', 'denied', 'expired', 'referrer', 'service', 'restricted', 'suspended'].includes(info.code)) {
      // 金鑰或額度的問題：這一篇放回排隊，整個佇列暫停，等老師處理
      await patchEssay(id, { status: 'queued', statusText: '' });
      pause(`${info.title}。${info.advice}`);
      return;
    }
    await patchEssay(id, { status: 'error', statusText: '', error: info });
  } finally {
    state.ctl = null; emitChange(id);
  }
}

export function initialEdits(result, prev = {}) {
  const sc = result.raw.scores || {};
  const dims = sc.dimensions || [];
  return {
    ignored: {},
    levels: [0, 1, 2, 3].map((i) => clampLevel(dims[i]?.level)),
    overall: clampLevel(sc.overall),
    score100: Number.isFinite(+sc.score100) ? Math.max(0, Math.min(100, Math.round(+sc.score100))) : '',
    comment: result.raw.comment || '',
    notes: {},
    done: false,
    ...(prev && prev.keep ? prev : {}),
  };
}
const clampLevel = (v) => Math.max(1, Math.min(6, Math.round(+v || 4)));
