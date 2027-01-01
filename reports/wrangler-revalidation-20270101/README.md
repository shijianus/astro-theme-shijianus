# Wrangler 本地真實驗收（2027-01-01）

全面交付狀態：**NO-GO（尚未全面達標）**。修復及已驗證的本地功能可供檢視，但手機複雜文章仍有明顯載入與捲動限制，星空首次整套檢查的兩項失敗亦須保留。未配置憑證的第三方服務只驗證明確失敗與降級行為，不將其視為真實交付成功，不宣稱所有環境、所有功能已 100% 驗收。

## 實際修正

| 問題 | 修正與證據 | Commit |
| --- | --- | --- |
| 持續捲動時雪花完全停止 | 移除暫停迴圈，沿用捲動期間 30fps 的更新節流；現有 `verify-snow-motion.mjs` 從失敗恢復通過 | `30e0857921813d06558d4d2d34d6dedd75698155` |
| 缺少圖床憑證卻回傳假成功網址 | 實際 PNG 上傳重現 `200` / `dev_mock_file`，修正後同一類請求為 `503` / `ok: false`；加入本地 API 回歸檢查 | `c8aeeaf9fe6687d1245a59a6f3474b2166392e6d` |
| 瀏覽器模式與除錯流程不明確 | 操作測試支援明確選擇 Chromium channel，補齊重現指令與量測限制 | `9f0a116be42624b2f04aacca21983802f9833a1d` |
| 圖片驗收缺少瀏覽器模式記錄 | 圖片驗收記錄實際版本與 channel，支援相同的明確選擇 | `5177b55397542db7403cc9938bf035fd5381095c` |
| 舊上傳測試仍期待假成功 | 改用實際 PNG 檔驗證缺少憑證的開發／正式模式皆為 503，並保留 MIME 與封面 URL 檢查 | `433ec96d9308a12087840c73c5ffcad43f97247b` |
| 建置同步資料 | 保留本次實際建置產生的日期、站點統計與動態同步時間 | `d2fd60f4381f333dbd0b52f821669feebabd3269` |

前端由修正雪花後的原始碼重新建置；後續業務變更限於 Functions 的圖片上傳。Wrangler 重啟後已複製修正的 Functions。深空星海凍結範圍未修改，凍結檢查通過。

## 指定的五份原始證據

[source-evidence.json](source-evidence.json) 保存五份來源檔案的路徑、大小與 SHA-256，並直接解析原始 NDJSON 的八份樣本。

- `verified-pilot` 每個裝置與路由只有一次觀察；`paired` 每組三次。兩者不能混為同一組驗收結果。
- pilot 手機複雜文章的 load 為 11,115ms，程式捲動約 43.29fps，原生捲動約 45.19fps；不能由零錯誤推導出效能完善。
- 原始影像掃描唯一缺檔 `/media/shijianus/does-not-exist.jpg` 是媒體文章的故障回退示例。本次另行驗證其回退。
- 原始 build log 確實以 `Exit Code: 0` 結束，但這只證明當次建置成功。

## 本次環境與通過的檢查

使用專案本地 Wrangler **4.177.0**、Node **24.14.0**、真實 workerd、全數 12 個本地 D1 migration。HTTP 服務為 `http://127.0.0.1:8799`，D1 保存在 `.wrangler/revalidation-20270101`。不使用靜態代理代替 Functions，也不攔截請求回傳假的 API 回應。

| 檢查 | 實際結果 | 紀錄 |
| --- | --- | --- |
| 重新建置 | 457 項頁面輸出，退出碼 0 | [build-fixed.log](logs/build-fixed.log) |
| Astro 型別檢查 | 231 個檔案，0 errors、0 warnings、209 hints，退出碼 0 | [typecheck-fixed.log](logs/typecheck-fixed.log) |
| 依賴審核門檻 | 未發現 high / critical，無登記例外，退出碼 0 | [audit.log](logs/audit.log) |
| 星空凍結檢查 | 通過，退出碼 0 | [starfield-lock.log](logs/starfield-lock.log) |
| 雪花動態 | 捲動、慢速裝置降級、背景分頁恢復、減少動態效果、重新選取與清理通過，退出碼 0 | [snow-motion-fixed.log](logs/snow-motion-fixed.log) |
| 留言板本地實作 | 37 項檢查，退出碼 0 | [guestbook.log](logs/guestbook.log) |
| 留言權限 | D1 與記憶體各 340 次請求，涵蓋所有權、回覆、Boost、訂閱、帳號與上限，退出碼 0 | [gesture-ownership.log](logs/gesture-ownership.log) |
| Lab 資料與限制 | 100 項 D1 請求／檢查；無 D1、無 limiter 時明確失敗，退出碼 0 | [lab-works.log](logs/lab-works.log) |
| 封面 URL 與圖片上傳契約 | 直接執行實際處理器，驗證 URL 白名單、MIME、開發與正式模式缺少圖床憑證，退出碼 0 | [upload-contract.log](logs/upload-contract.log) |
| 匯出結構 | 延遲載入、文章譯文與初始負載契約通過，退出碼 0 | [export-final.log](logs/export-final.log) |
| Pages API 與 HTML 路由 | 429 個 HTML 路由、安全標頭、留言／表單／Lab 讀寫、無憑證錯誤回應通過，退出碼 0 | [pages-final.log](logs/pages-final.log)、[pages-local.json](pages-local.json) |
| D1 重啟持久化 | 終止並重新啟動 Wrangler 後，重啟前建立的留言與 Lab 作品仍能讀回 | [d1-restart.json](d1-restart.json) |
| 真實瀏覽器操作 | 同版本 Chromium 153.0.8010.12 Headless Shell，原有四項測試全部通過，退出碼 0 | [interactions-shell.log](logs/interactions-shell.log) |
| 主題與通知 | 桌面首頁、桌面文章、手機首頁各七次真實點擊，雪花與星空有實際像素，通知不攔截導覽；退出碼 0 | [background.log](logs/background.log)、[background.json](background.json) |
| 圖片與故障回退 | 24 組桌面／手機頁面、68 張圖片解碼、812 次可見圖片觀察、四種故障回退皆通過，退出碼 0 | [media.log](logs/media.log)、[media.json](media.json) |
| 除錯介面 | Inspector `9799/json/list` 實際回應 200，存在可連接的除錯目標 | [inspector.json](inspector.json) |

星空行為另列，不混入全部通過的檢查：完整首次執行為 **23／25 通過、退出碼 1**；其中原版對照、DPR 2 與流星檢查通過，`homeDark.direction` 與 `homeLight.direction` 失敗。後者在採樣區間僅觀察到約 4.5 幀，不能直接歸因為引擎方向錯誤，也不能將失敗刪除。

保持同一份原始碼與門檻，單獨重跑站內情境後為 **18／18 通過、退出碼 0**。這顯示檢查有波動，尚不能宣稱所有條件下穩定通過。見 [首次報告](sky/first-run.json)、[首次紀錄](logs/sky.log)、[站內重測報告](sky/repeat.json)、[重測紀錄](logs/sky-site-repeat.log) 與 [原版對照圖](screenshots/final-compare-sheet.png)。

完整結果與實際執行命令見同目錄 [results.json](results.json)。原始資料與執行紀錄一併保存。

## 重複效能採樣

真實 workerd 與 Headless Shell 下共 18 次冷啟動採樣；每個裝置、每個路由各三次。手機設定為 390×844、DPR 2、CPU 4 倍節流、下行 10Mbps、上行 2Mbps、80ms 延遲。頁面介面與動畫保持啟用，不替換資源、不注入假的 API 回應；每次使用新瀏覽器 context，並阻擋 Service Worker 以量測冷啟動。

| 裝置／路由 | load 中位數 | LCP 中位數 | 原生捲動 FPS 中位數 | 原生捲動 p95 |
| --- | ---: | ---: | ---: | ---: |
| 桌面首頁 | 1194.6ms | 812ms | 54.00 | 33.3ms |
| 桌面 readable-geek-interfaces | 1466.3ms | 560ms | 43.06 | 33.4ms |
| 桌面 content-formats-and-markup-mastery | 1775.9ms | 932ms | 53.58 | 33.3ms |
| 手機首頁 | 2898.7ms | 1552ms | 58.58 | 16.7ms |
| 手機 readable-geek-interfaces | 4450.1ms | 1392ms | 47.44 | 50ms |
| 手機 content-formats-and-markup-mastery | 9992.7ms | 2020ms | 40.22 | 50ms |

18 次皆為 HTTP 200，無導覽失敗、失敗請求、HTTP 錯誤回應、頁面執行錯誤或搜尋操作錯誤。六組 CLS 中位數均為 0，單次最大值約為 0.01。這些通過項目不代表效能已完善：手機複雜文章仍約需 10 秒完成 load，程式捲動 FPS 中位數僅 28.39；不能宣稱穩定 60fps。

採樣中主機可用記憶體最低約 0.01GB，手機複雜文章的主機忙碌比例中位數為 83.66%。這些條件必須保留，既不能把全部延遲歸因於網站，也不能用主機負載為由將慢樣本刪除。

見 [完整中位數](performance/summary.json)、[18 次原始樣本](performance/samples.ndjson)、[環境與 GPU](performance/environment.json) 與 [執行紀錄](logs/performance.log)。此組是 Headless Shell／workerd 觀察，和舊的完整 Chromium／靜態代理紀錄不能直接宣稱效能提升。

## 保留的失敗與限制

第一次 API 檢查在 Wrangler 尚未 ready 時得到連線失敗；等待真實健康回應後重跑通過。原始本機瀏覽器缺少對應執行檔；全域安裝遇到舊瀏覽器清理阻塞，改用獨立目錄安裝相同版本並保存紀錄。

完整 Chromium 模式曾有三項通過、一項因 FCP 尚無觀察值而失敗，另外的完整模式重試被中止；紀錄保存於 `diagnostics/`。Headless Shell 保留原有斷言與門檻，四項全部通過。這不能推導成所有瀏覽器均通過。

另有一次重試誤用預設的 4321 埠，已中止並排除本次 8799 的驗收；其紀錄為 `diagnostics/reading-desktop-repeat.log`。

主機在檢查期間記憶體不足，[host-load.json](host-load.json) 保存其中一次實測。效能採樣的每個原始樣本另記錄主機負載與可用記憶體；不同瀏覽器 channel、不同負載或靜態代理／workerd 的數值不能直接宣稱加速。

尚未驗收真實 Stripe 扣款、Telegram 送達、外部圖床保存、供應商 AI 生成、外部 OAuth 登入或正式 Cloudflare 資料庫 migration。沒有因本地通過而把這些項目標為成功。

## 重現與除錯

完整步驟見 [本地驗證文件](../../docs/wrangler-local-verification.md)。本次瀏覽器位於獨立快取；重現本次命令時先設定：

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=[IO.Path]::GetFullPath('../artifacts/playwright-browsers')
$env:BLOG_BROWSER_CHANNEL='shell'
$env:BLOG_TEST_PORT='8799'
```

本次標準錯誤與輸出均保留，結尾 `Exit Code` 是實際程序退出碼。刻意注入的圖片失敗請求與無憑證 API 的 `400` / `503` 是驗證情境，不當作供應商真實交付。

GitHub 推送目標為 `origin` 的 `fix/wrangler-verified-release-20261231` 分支。遠端最終 SHA 會在交付訊息及工作區推送紀錄中核對。
