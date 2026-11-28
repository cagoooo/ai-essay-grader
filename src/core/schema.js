// Gemini 固定格式輸出（responseSchema）：規定 AI 一定照這個結構回傳，不會少括號。
const S = { type: 'STRING' };
const I = { type: 'INTEGER' };
const B = { type: 'BOOLEAN' };
const obj = (properties, required) => ({
  type: 'OBJECT', properties, propertyOrdering: Object.keys(properties), ...(required ? { required } : {}),
});
const arr = (items) => ({ type: 'ARRAY', items });

const PAGES = arr(obj({
  cellsPerColumn: I,
  blocks: arr(obj({
    type: { type: 'STRING', enum: ['title', 'para'] },
    continued: B,
    columns: arr(S),
  }, ['type', 'columns'])),
}, ['cellsPerColumn', 'blocks']));

const UNCLEAR = arr(obj({ page: I, text: S, alt: S }, ['page', 'text']));

/** 第一步：只照抄 */
export const TRANSCRIBE_SCHEMA = obj({ title: S, pages: PAGES, unclear: UNCLEAR }, ['title', 'pages']);

/** 第二步：只看文字批改 */
export const GRADE_SCHEMA = obj({
  corrections: arr(obj({ type: S, original: S, context: S, suggested: S, reason: S },
    ['type', 'original', 'context', 'suggested', 'reason'])),
  goods: arr(obj({ text: S, reason: S }, ['text', 'reason'])),
  notes: arr(obj({ para: I, note: S }, ['para', 'note'])),
  scores: obj({
    overall: I, score100: I,
    dimensions: arr(obj({ name: S, level: I, options: arr(S) }, ['name', 'level', 'options'])),
  }, ['overall', 'score100', 'dimensions']),
  comment: S, formatNote: S, note: S,
}, ['corrections', 'goods', 'notes', 'scores', 'comment', 'formatNote', 'note']);
