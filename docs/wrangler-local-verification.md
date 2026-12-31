# Cloudflare 本地驗證與除錯

需要 Node.js 24 與本專案已安裝的依賴。從 `repo` 目錄執行：

```powershell
npm run build:static
npm run pages:local -- --port 8799
```

開啟 <http://127.0.0.1:8799/>。第二個終端執行：

```powershell
npm run test:pages:local -- http://127.0.0.1:8799
node scripts/verify-blog-performance.mjs dist
node scripts/verify-media-delivery.mjs dist http://127.0.0.1:8799 ../artifacts/wrangler-media
```

`pages:local` 使用專案安裝的 Wrangler，在 `../artifacts/wrangler-local-project` 建立獨立 Pages 專案，複製目前 Functions，連結本專案的靜態輸出與依賴。它會先將全部 migration 套用至本地 D1，再啟動 workerd；不載入原專案的 AI 綁定或 `.dev.vars`。啟動輸出應只有本地 `DB`、`IS_DEV` 與 Pages 內建變數。

預設 D1 資料保存在 `.wrangler/local-pages-state`，重新啟動後仍保留。使用 `--persist-to .wrangler/another-local-state` 可建立另一套獨立資料。`--migrate-only` 只執行本地 migration。

`IS_DEV=true` 會在新資料庫初始化留言板示範討論；正式環境不會因此自動加入示範資料。驗證程式會新增測試留言、表單與 Lab 作品，因此僅接受本機網址。

修改 Functions 後，重新啟動 `pages:local` 以複製新程式；修改前端後，重新建置。終端保留實際 HTTP 狀態與執行錯誤。預設 8799 的除錯監聽埠是 9799，可用瀏覽器的 Workers 除錯工具連線。Ctrl+C 停止服務。

未設定供應商憑證時，測試會驗證明確失敗或降級狀態，不會將 Stripe 扣款、Telegram 送達、外部圖床或 AI 回答標記為已成功驗收。本地資料庫成功不等於正式資料庫已套用 migration。
