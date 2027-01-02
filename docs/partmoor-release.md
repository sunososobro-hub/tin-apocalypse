# Partmoor 線上優先、本地備援

主地圖的入口 `src/app/partmoorBootstrap.ts` 先載入現在隨遊戲交付的 Partmoor 副本，確保任何 CDN 錯誤仍可進遊戲。接著一併取 `versions.json` 指定的 `tiecuo`（沒有就看 `default`，都沒有就用程式內經驗收的 commit pin），所有主地圖實際使用的零件從同一個 SHA 取得後才執行、驗證，全部成功才使用線上那一版。

- 版本清單與上次驗證的 SHA 並行讀取，`partmoorLocal.ts` 列的零件透過 jsDelivr combine 一次取得。固定 SHA 的網址沿用瀏覽器 HTTP cache；版本清單最多等 5 秒（失敗時使用上次驗證版本，首次用內建 pin），整體最多 12 秒；任何一檔 404、超時、缺少原有 API 或執行失敗，全部回到已打包的副本，不留下半套新版本。
- 在遊戲程式（包括頂層解構函式）初始化之前完成選擇，進入遊戲後不熱換版本、不增加每格工作。
- 手機轉頁 #607：線上零件也套用同一個 `tools/turn-loader.js`（viewport、safe-area、觸控滾動），保留直拿轉橫的處理。
- 開發除錯 `?partmoor=local` 強制打包版；主控台 `Partmoor source:` 或 `window.partmoorSource` 可查本次用的 SHA 或 `local`。
- 上游先 CI、合併，經測試才用 Partmoor 的 `node scripts/release.mjs tiecuo <commit>` 更新 `versions.json` 並推送。同一份已接好的遊戲程式重新開啟就會使用該版本，無須重新部署；回退選上個 SHA。
- 新零件仍需在遊戲接好 API 並在 `partmoorLocal.ts` 加入打包副本。**先換版再接**：線上版本（`versions.json` 指的）和內建 pin 缺任何零件或 API，`partmoorOnline.test.ts` 會紅（#1022）。變更遊戲連接、資料結構、設定或備援副本仍需正常部署。不要直接改副本。
- 只有少數地方才用到的零件不列在 `partmoorLocal.ts`，直接把原始檔複製進 `partmoor/<零件>/`、用到才載入（`shoal`、`underwaterview`、`swim`、`imprint`）：玩家不用一開始就下載，但換版要部署。
- 大又只有少數地方用的（`surf`，#1400）兩種都不是：沒有內附副本，用到才從遊戲正在用的那一版抓（`partmoorRelease.ts` 的 `fetchPart`），抓不到就不畫。換版不用部署；線上版和內建 pin 有沒有它，`partmoorOnline.test.ts` 會看。
- `/street/` 是獨立的試作頁，這次不改它的載入；主地圖舊、新引擎共用同一份選好的零件。
