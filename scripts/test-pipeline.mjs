// 用真的金鑰測兩段式流程（Node）。金鑰從 ~/.gemini/api_key.txt 讀，不會印出。
// 用法：node scripts/test-pipeline.mjs <作文資料夾> <年級> <題目> [輸出.json]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gradeEssay } from '../src/core/pipeline.js';

const [dir, grade = '', topic = '', out] = process.argv.slice(2);
const key = readFileSync(join(homedir(), '.gemini', 'api_key.txt'), 'utf8').replace(/^﻿/, '').trim();
const files = readdirSync(dir).filter((f) => /^page\d+\.jpe?g$/i.test(f)).sort();
const images = files.map((f) => ({ mime: 'image/jpeg', data: readFileSync(join(dir, f)).toString('base64') }));
const t0 = Date.now();
const r = await gradeEssay({ key, images, grade, topic, onStatus: (s) => console.log('  ', s) });
console.log(`完成：${((Date.now() - t0) / 1000).toFixed(0)} 秒（第一步 ${r.seconds.stage1}、第二步 ${r.seconds.stage2}）`);
console.log('修正：', r.raw.corrections.map((c) => `${c.original}→${c.suggested || '刪除'}${c.confirm ? '（確認）' : ''}`).join('；'));
console.log('濾掉／找不到：', r.dropped.map((d) => `${d.original}→${d.suggested}（${d.why}）`).join('；') || '無');
console.log('看不清楚：', r.raw.unclear.map((u) => `${u.text}/${u.alt}`).join('、') || '無');
console.log('級分：', r.raw.scores.overall, r.raw.scores.score100, '｜評語：', String(r.raw.comment).slice(0, 60), '…');
if (out) writeFileSync(out, JSON.stringify(r, null, 1));
