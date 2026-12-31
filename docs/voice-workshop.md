# 建立自己的寫作 Skill / Build your own writing Skill

**通用模板可能不如以多輪親筆改稿校準的專屬版準確。** 這是偏好測試，不是英文程度、人格或 AI 身分鑑定。不要把 shijianus 的偏好當成自己的測試結果。

**Generic results may be less accurate than a custom profile.** No Python dependencies beyond the standard library (3.9+). Keep sessions outside the checkout. The script never calls a provider. Only share redacted inputs if you choose the assisted workflow.

- [測評腳本 / CLI](../.agent/skills/shijianus-blog/scripts/voice.py)
- [雙語操作 / Instructions](../.agent/skills/shijianus-blog/references/assessment.md)
- [AI 主持提示 / Interview prompt](../.agent/skills/shijianus-blog/references/ai-protocol.md)
- [中文八輪 / Chinese history](../.agent/skills/shijianus-blog/references/choices.md)
- [English calibration / 六輪英文](../.agent/skills/shijianus-blog/references/english-record.md)
- [中文文章](../src/content/posts/bilingual-writing-skill.md) · [English post](../src/content/posts/bilingual-writing-skill-en.md)

## Run from the repository root / 倉庫根目錄

```sh
cd .agent/skills/shijianus-blog
python3 scripts/voice.py init ~/voice-en --lang en
python3 scripts/voice.py ask ~/voice-en
python3 scripts/voice.py export ~/voice-en --name my-blog-en
python3 scripts/voice.py init ~/voice-zh --lang zh --mode ai
```

英文問卷不提供中文題幹。離線版按場景收集選項，A/B 是當時的亂序標籤；AB、- 代表都可、都不要。請先用 ask 作答再讀 session.json。自由改寫需要人工歸納。將同意的規則填進 approved_rules。匯出 ZIP 僅含可安裝的個人 SKILL.md，不包含練習原稿。保留自己每次的評測資料，另用新名稱匯出修訂。

For AI assistance, use --mode ai with either language. Paste prompt.md into an assistant, answer its questions and review its proposed JSON. Replace matching fields in session.json by hand. No code execution or API secrets are needed in the chat. Offline selections are optional in this mode. Approve at least one personal rule if you use AI alone.

```sh
python3 scripts/voice.py export ~/voice-zh --name my-blog-zh
```

If working entirely offline, compare a first draft and an edited draft. Ask a reader to hide the order, score both on a fresh topic, then enter your own scores. Author context and publication choices take priority over counts. A sample is not evidence of general accuracy.

## 判讀報告 / Report

report.json 的六項分數由人填寫。像自己、符合目標、用詞、自然度、願發表越高越好；slop 是刻意與灌水程度，越低越好。0 表示完全沒有，50 表示一半，100 表示完全符合或遍布全篇。等權參考指數為前五項與 100 減 slop 的平均。缺任何一項就不計算。事實錯誤需先修正；高分不自動發布。例：85、90、90、80、85、10 合計得 86.67，這是第一篇英文稿的主觀示例，不可套用到其他使用者。淨節省時間是親寫至發表減去 AI 整理、等待、核對及發表的總分鐘數。負值代表更費時。

## Project checks

From repository root run `python3 scripts/test-voice-workshop.py` and `node --test scripts/test-shijianus-voice.mjs`. The first uses synthetic inputs, including an assisted-mode JSON fixture. The second intercepts model requests. Neither test measures live model quality. A reader's exported profile is independent and does not modify the site's translation settings.
