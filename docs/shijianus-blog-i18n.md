# shijianus 的寫作與文章轉譯

[完整博客稿](../src/content/posts/custom-ai-writing-skill.md) · [寫作 Skill](../.agent/skills/shijianus-blog/SKILL.md) · [轉譯規則](../.agent/skills/shijianus-blog/references/translation.json) · [翻譯實作](../src/lib/server-article-i18n.ts)

## 編寫文章

本倉庫使用 shijianus-blog v1.0.0，保留 v0.5.0 中文規則並加入驗收後的英文口吻。[讀者自評與模板](voice-workshop.md)。若編輯器不會自動發現 .agent/skills，直接指定上面的 SKILL.md。示例指令如下。

> 使用 $shijianus-blog，依照這篇文章的實際操作順序寫一份教程。只把我測過的項目寫成親測，原樣保留版本號、單位和引用。

新文章使用專屬的 i18nKey，設定原文 lang，明寫 author。此篇是 zh-Hant 原文。發布前核對日期、資料來源、親測範圍與英語對照例句。作者使用 AI 協作撰稿並不表示它是某個語種的自動譯本。不要給原文設定 aiTranslatedFrom。

## 多語言

文章的 AI 翻譯仍由既有的 sync-post-i18n 腳本啟動。主題介面的簡繁轉換與圖片 OCR 不套此規則。從專案根目錄執行並保留 .agent 隱藏目錄。只有原文 YAML 頂層標準單行 `author: "shijianus"`（也支援無引號及單引號）才附加規則。無署名或其他作者不推測口吻。

1. 整篇 Markdown、分段正文、分開翻譯的 YAML 與抽取模式（逐行或 JSON）共用同一份規則。只傳 common 加對應方向的短指引，從不載入盲測題庫到翻譯請求。文章本身仍會送至設定的模型。
2. 外語回譯成 zh-Hant 或 zh-CN 時，依中文表達習慣處理上下文、補充及保留語氣。簡繁互轉以字體轉換為主。
3. 英文（含 en-US、en-GB）使用 english 指引，保留第一人稱範圍、自然縮寫和克制幽默，避免反覆使用正式副詞。其他語言仍走 international，不推定個人口吻。
4. 翻譯指引無法保證模型每次照做。尤其檢查文章刻意引用的原句、破折號及英語對照是否被翻成同一句。

已按專案方式配置模型後，以下指令會呼叫原有供應商並可能產生費用。在工作分支執行，先看差異再提交。無須為此啟用全站自動翻譯。

```sh
npm run i18n:translate -- --post custom-ai-writing-skill --locales en
```

外語原文回譯範例。另備一篇 i18nKey 為 my-english-note、lang 為 en、署名 shijianus 的文章，沒有其他手寫原文時執行以下指令。

```sh
npm run i18n:translate -- --post my-english-note --locales zh-Hant
```

現有腳本會為非 zh-CN 原文補上 zh-CN 目標，指定單一語言也可能多產生簡中檔。已有人工版本會跳過。多篇同鍵時優先選非機翻 zh-CN，否則選第一份非機翻原文。不要以刪除手稿的方式強制回譯。保留原 i18nKey，檢查生成稿的 lang、aiTranslatedFrom 及與原文的差異。

## 人工複核示例

| 原句 | 候選譯文 | 退回條件 |
| --- | --- | --- |
| I couldn't get it to work. | 我試過、沒成功。 | 變成「已經不能用了」 |
| I haven't tried it myself. | 這個我沒試過。 | 寫成「我試過但失敗了」 |
| 我聽說可以轉過去，但是沒試過。 | I've heard you can switch, but I haven't tried it. | 變成推薦或保證 |
| 我打算看看這樣有沒有省時間。 | I plan to check whether this saves time. | 聲稱已節省時間 |

## 離線驗證與停用

在 Node 24 執行 `node --test scripts/test-shijianus-voice.mjs`。使用模擬回應驗證模型請求的方向、範圍及原有格式，無需付費金鑰。這項測試不評估外語流暢度。設 `ARTICLE_I18N_SHIJIANUS_VOICE=false` 可停用本擴充。缺少規則檔則沿用原提示，規則格式錯誤會報錯。檔案在程序內快取，修改後重新啟動翻譯程序。
