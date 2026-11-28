// 作文資料存在瀏覽器的 IndexedDB（只在這台裝置，不上傳）。
const DB = 'smes-essay-grader';
const STORE = 'essays';
let dbp = null;

function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(STORE, { keyPath: 'id' }); s.createIndex('createdAt', 'createdAt'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('資料庫寫入被中止（可能是瀏覽器空間不足）'));
  });
};
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const listEssays = () => tx('readonly', (s) => req(s.getAll())).then((a) => a.sort((x, y) => y.createdAt - x.createdAt));
export const getEssay = (id) => tx('readonly', (s) => req(s.get(id)));
export const putEssay = (e) => tx('readwrite', (s) => { e.updatedAt = Date.now(); return req(s.put(e)); });
export const deleteEssay = (id) => tx('readwrite', (s) => req(s.delete(id)));

const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emitChange = (id) => listeners.forEach((fn) => fn(id));

/** 部分更新並通知畫面 */
export async function patchEssay(id, patch) {
  const e = await getEssay(id);
  if (!e) return null;
  Object.assign(e, typeof patch === 'function' ? patch(e) : patch);
  await putEssay(e);
  emitChange(id);
  return e;
}

export const newId = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** 瀏覽器目前用了多少空間（給設定頁顯示） */
export async function storageEstimate() {
  try { const e = await navigator.storage.estimate(); return e; } catch { return null; }
}
