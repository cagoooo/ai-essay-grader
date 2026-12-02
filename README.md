# AI 作文批閱助教（v0.1.2 試用版）

> 個人製作的小工具，讓老師試用看看 AI 批改手寫作文的品質；不是任何學校的正式做法。

拍照上傳手寫直書作文，AI 先「照抄」、再「批改」，每一處修正都對照原稿格子，由老師決定採用。
老師使用**自己的免費 Gemini 金鑰**，金鑰與作文只存在老師的瀏覽器，直接連 Google，不經過其他伺服器。

## 功能
- **設定金鑰**：貼上個人 Gmail 申請的 Gemini 金鑰，一鍵測試；錯誤會說明原因（金鑰不正確、沒有免費額度、額度用完…）。
- **新增作文**：多張照片、旋轉、雙頁照片切成兩頁（自動找中縫＋老師拖動確認）、排序；可連續新增多位學生。
- **背景排隊批改**：一篇一篇送出；額度用完自動暫停，按「繼續」接著批。
- **兩段式批改**：第一步只照抄（不偷改學生錯字）→ 第二步只看文字批改（便宜、快）。
- **核對畫面**：原稿照片上用紅框標出修正處（橘色＝請老師確認）；每一處修正附「原稿那一行」小圖，AI 看錯時按「略過」。
- **評分評語**：會考四向度 1～6 級分、百分制、AI 建議句、AI 依目前級分重寫評語、簽名。
- **列印**：批改單（全文紅筆、眉批、佳句、修正一覽、錯字訂正格），可另存 PDF；成績表 CSV。
- **示範作文**：用電腦字型做的模擬作文，不用金鑰就能看效果。

## 開發
```powershell
npm install
npm run dev        # http://localhost:5188
npm run build      # 輸出到 dist/（base: './'，可放 GitHub Pages 子目錄）
```

測試腳本（Node，金鑰從 `~/.gemini/api_key.txt` 讀取、不會印出）：
```powershell
node scripts/test-pipeline.mjs <作文資料夾> <年級> <題目> [輸出.json]   # 真的呼叫 Gemini 跑兩段式
node scripts/test-grid.mjs                                               # 格線偵測＋定位，和參考答案比對
```

## 程式結構
| 檔案 | 用途 |
|---|---|
| `src/core/gemini.js` | 呼叫 Gemini、錯誤分類、JSON 修復 |
| `src/core/prompts.js` | 照抄、批改、重寫評語的提示詞 |
| `src/core/pipeline.js` | 兩段式批改流程（含自動重試） |
| `src/core/merge.js` | 修正放回轉錄位置、濾掉同字假修正、可疑字檢查 |
| `src/core/grid.js` | 作文簿格線偵測、墨跡判斷、雙頁中縫 |
| `src/core/locate.js` | 把 AI 抄的字對到照片格子 |
| `src/core/queue.js` | 背景排隊批改 |
| `src/core/store.js` | IndexedDB（作文照片與批改紀錄） |
| `src/ui/*` | 清單、新增、設定、核對、列印畫面 |

試驗紀錄與數據見上一層的 `recognition-test/`。

---

Made with ❤️ by [阿凱老師](https://cagoooo.github.io/Akai/)
批改畫面構想參考 Ray's Classroom Lab「AI 助教批閱工作站」（陳耿睿老師）
