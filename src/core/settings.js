// 設定與金鑰：只存在這台裝置的瀏覽器（localStorage），不會上傳。
import { DEFAULT_MODEL } from './gemini.js';

const K = 'smesEssay.';
const get = (k, d) => { try { const v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* 空間不足或隱私模式 */ } };

export const settings = {
  get apiKey() { return get('apiKey', ''); },
  set apiKey(v) { set('apiKey', String(v || '').trim()); },
  get model() { return get('model', DEFAULT_MODEL); },
  set model(v) { set('model', v); },
  get signer() { return get('signer', ''); },
  set signer(v) { set('signer', v); },
  get commentLimit() { return get('commentLimit', 150); },
  set commentLimit(v) { set('commentLimit', Number(v) || 150); },
  get lastGrade() { return get('lastGrade', ''); },
  set lastGrade(v) { set('lastGrade', v); },
  get lastTopic() { return get('lastTopic', ''); },
  set lastTopic(v) { set('lastTopic', v); },
  get privacyAck() { return get('privacyAck', false); },
  set privacyAck(v) { set('privacyAck', !!v); },
};

/** 已驗證有免費額度的模型（2026-11-28 查官方定價頁：輸入、輸出皆 Free of charge） */
export const MODEL_OPTIONS = [
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash（建議，試驗最準）' },
  { id: 'gemini-3.6-flash', label: 'gemini-3.6-flash（備用）' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite（最快，但較不準）' },
];
