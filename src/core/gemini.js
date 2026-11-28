// 直接從瀏覽器呼叫 Gemini API（老師自己的金鑰，只存在這台裝置）。

export const DEFAULT_MODEL = 'gemini-3.8-flash';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiError extends Error {
  constructor(info) {
    super(info.title);
    Object.assign(this, info);
  }
}

/** 遮掉訊息裡可能出現的金鑰 */
const mask = (s) => String(s || '').replace(/AIza[0-9A-Za-z_\-]{20,}/g, 'AIza…').replace(/AQ\.[0-9A-Za-z_\-.]{20,}/g, 'AQ.…');

/**
 * 依 Google 回傳的 status、error.details[].reason、訊息關鍵字分類錯誤，
 * 給老師看得懂的「原因＋建議」（見 skill gemini-api-integration 雷 #0、gemini-free-tier-first）。
 */
export function classifyError(status, data) {
  const e = data?.error || {};
  const msg = String(e.message || '');
  const reasons = (e.details || []).map((d) => d.reason).filter(Boolean);
  const has = (r) => reasons.includes(r);
  const raw = mask(`${status} ${reasons.join(',')} ${msg}`).slice(0, 300);
  const out = (code, title, advice, retry = false) => ({ code, title, advice, raw, status, retry });
  if (status === 402) return out('prepay', '這把金鑰所在的專案已綁定帳單，但預付餘額用完了', '請改用「沒有綁帳單」的個人 Gmail 專案重新建立金鑰（免費額度），或到 AI Studio 儲值。');
  if (/leaked/i.test(msg)) return out('leaked', '這把金鑰被 Google 判定外洩，已停用', '請到 AI Studio 刪除這把金鑰，重新建立一把。');
  if (has('API_KEY_INVALID') || (status === 400 && /api key not valid/i.test(msg))) return out('invalid', '金鑰不正確', '請回到 AI Studio 重新複製金鑰（整串，不要多空白）。');
  if (has('API_KEY_EXPIRED')) return out('expired', '金鑰已過期', '請到 AI Studio 重新建立一把。');
  if (has('SERVICE_DISABLED') || /has not been used in project|it is disabled/i.test(msg)) return out('disabled', '這個專案還沒開通 Gemini 服務', '剛建立的金鑰常要等幾分鐘，請 5 分鐘後再試。', true);
  if (has('API_KEY_HTTP_REFERRER_BLOCKED')) return out('referrer', '金鑰設了網站限制，擋住了這個網址', '請在金鑰的「網站限制」加上這個網站的網址，或改用沒有限制的金鑰。');
  if (has('API_KEY_SERVICE_BLOCKED')) return out('service', '金鑰的 API 限制沒有勾選 Generative Language API', '請到金鑰設定勾選 Generative Language API。');
  if (has('API_KEY_IP_ADDRESS_BLOCKED') || has('API_KEY_ANDROID_APP_BLOCKED') || has('API_KEY_IOS_APP_BLOCKED')) return out('restricted', '金鑰設了 IP 或 App 限制', '網頁用的金鑰請改成「網站限制」或不設限制。');
  if (has('CONSUMER_SUSPENDED')) return out('suspended', '這個 Google 專案被停權', '請換一個專案建立金鑰。');
  if (/location is not supported/i.test(msg)) return out('region', '目前所在地區不支援 Gemini API', '');
  if (status === 429 && /limit:\s*0/i.test(msg)) return out('no-free', '這個專案沒有免費額度', '學校 Workspace 帳號常沒有免費額度：請用「個人 Gmail」登入 AI Studio 重新建立金鑰。');
  if (status === 429) return out('quota', '免費額度暫時用完了', '等一下再試；如果是「今天」的額度用完，要等台灣時間下午 3～4 點（美西午夜）重置。', true);
  if (status === 401 || status === 403) return out('denied', 'Google 拒絕這把金鑰的使用權限', '請用個人 Gmail 登入 AI Studio 重新建立金鑰。');
  if (status === 404) return out('model', `找不到模型（可能已停用或改名）`, '請到「設定」換一個模型再試。');
  if (status >= 500) return out('server', 'Google 伺服器暫時忙碌', '過一會兒會自動重試。', true);
  return out('unknown', `Google 回傳錯誤（${status}）`, '請稍後再試。', true);
}

/**
 * 呼叫 generateContent。parts：[{inline_data:{mime_type,data}}, {text}]
 * 回傳 { text, usage, finishReason, seconds }
 */
export async function generate({ key, model = DEFAULT_MODEL, parts, schema, signal, maxOutputTokens = 32768, json = true }) {
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: { ...(json ? { responseMimeType: 'application/json' } : {}), maxOutputTokens, ...(schema ? { responseSchema: schema } : {}) },
  };
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new GeminiError({ code: 'network', title: '連不上 Google', advice: '請確認網路連線，或稍後再試。', retry: true, raw: mask(err?.message) });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GeminiError(classifyError(res.status, data));
  if (data.promptFeedback?.blockReason) {
    throw new GeminiError({ code: 'blocked', title: `Google 擋下了這次請求（${data.promptFeedback.blockReason}）`, advice: '通常重試就會通過；一直被擋請換一張照片或稍後再試。', retry: true, raw: '' });
  }
  const cand = data.candidates?.[0] || {};
  const text = (cand.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  return { text, usage: data.usageMetadata || {}, finishReason: cand.finishReason, seconds: Math.round((performance.now() - t0) / 100) / 10 };
}

/** 用一個很小的請求測試金鑰能不能用 */
export async function testKey(key, model = DEFAULT_MODEL) {
  const r = await generate({ key, model, parts: [{ text: '只回覆 JSON：{"ok":true}' }], maxOutputTokens: 512 });
  return r;
}

/** 寬鬆解析 JSON：直接解析 → 去掉 ``` 圍欄 → 取第一個 { 到最後一個 } → 括號修復 */
export function parseLoose(t) {
  const tryParse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
  if (!t) return null;
  let v = tryParse(t);
  if (v !== undefined) return v;
  const f = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (f && (v = tryParse(f[1])) !== undefined) return v;
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a && (v = tryParse(t.slice(a, b + 1))) !== undefined) return v;
  return repairJson(t);
}

/** 模型偶爾把 } 寫成 ]（或反過來）：在出錯位置附近換一下括號再試，最多 5 次。 */
export function repairJson(t) {
  let s = t || '';
  for (let k = 0; k < 5; k++) {
    try { return JSON.parse(s); } catch (err) {
      const m = String(err.message).match(/position (\d+)/);
      if (!m) return null;
      const pos = +m[1];
      let j = -1;
      if ('}]'.includes(s[pos])) j = pos;
      else {
        let i = pos;
        while (i > 0 && ' \n\r\t,'.includes(s[i - 1])) i--;
        if (i > 0 && '}]'.includes(s[i - 1])) j = i - 1;
      }
      if (j < 0) return null;
      s = s.slice(0, j) + (s[j] === ']' ? '}' : ']') + s.slice(j + 1);
    }
  }
  return null;
}
