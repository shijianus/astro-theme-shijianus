# 個人口吻自評 / Build your own voice

**通用模板的準確度可能低於以親筆文章、多輪修改及陌生題材校準的專屬版本。** 分數是主觀自評，不能用於作者鑑定。每種語言分開做。沒有足夠親筆文字就先試用。不要把問卷或私人原稿提交到 GitHub。

**Generic templates may be less accurate than bespoke calibration.** Use separate sessions for each language, outside your repository. Scores reflect preferences only. Python 3.9+ standard library, no network or API key. In this Skill directory use python3 (Windows: py -3). Replace the folder with a new private location.

```sh
python3 scripts/voice.py init ~/my-en --lang en
python3 scripts/voice.py ask ~/my-en
python3 scripts/voice.py export ~/my-en --name my-english-voice
```

Choose A, B, AB (both), or - (neither). Prompts are shuffled within each pair. Completed pairs are saved. You can stop and resume. Read the options in the terminal first; the JSON includes the key. Record a private original and revision in session.json if useful. Rate a draft on an unseen topic after testing. Use a fresh name when exporting a revision. The output ZIP includes only SKILL.md, never raw answers or scores. Review its contents before installing. The adjacent report.json explains the signals. Missing scores remain null. Do not install this owner's Skill as your own.

## AI 協助 / Assisted
```sh
python3 scripts/voice.py init ~/my-zh --lang zh --mode ai
python3 scripts/voice.py ask ~/my-zh
python3 scripts/voice.py export ~/my-zh --name my-chinese-voice
```
After init, open prompt.md in a fresh AI chat. The assistant runs the interview; the offline ask step is optional. Provide only redacted selections, scene and reasons if you took the offline test. Review the assistant's final JSON and manually replace only the matching fields in session.json before export. If using AI alone you must approve at least one rule. Never copy unknown commands. For English use --lang en. If you do not use Python, apply the same protocol in chat and record the final preferences by hand.

離線模式先 init 建立空白測試，再 ask 做八組日常、博客、教程及評論。先答像自己，再答願意發表。AB 及 - 不強行推論。填入願意採納的 approved_rules，使用 export 匯出新名稱的 Skill 和報告。腳本只把發表偏好作為暫定提示，不自動分析自由文字。AI 模式會寫出 prompt.md，交給所選模型主持測試。可只貼去識別的片段。核對回傳的 JSON，僅手動替換同名欄位再匯出。腳本本身不連線。

## Rating / 評分
Each dimension is 0 absent, 50 mixed, 100 full. 前五項越高越好，依序為像現在的我、符合目標、用詞、自然度、願意發表。slop 越低越好，0 無灌水、100 全篇刻意。指數為前五項加 (100 − slop) 再除以六；不完整不算，無及格線。事實錯誤先退回。以親寫總分鐘扣除輔助總分鐘，含提示、等待、審核及發布。沒有計時則留 null。請以新題重測，依親改內容更新，不必追求指數最高。
