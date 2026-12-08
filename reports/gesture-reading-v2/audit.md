# GESTURE-READING-V2

**SUBMITTED_FOR_VISUAL_REVIEW** · `refactor/gesture-reading-v2`

## Baseline and scope

2026-12-08（Asia/Taipei）。Phase A 的干净 main 与指定 `3e9c2ae4bfba151068f0690c1094b462fa7cd9b9` 一致。续作时工作分支 HEAD 为 `dc23e95a121757915882190feec8c4c142533752`，工作区有未提交的证据和截图脚本。保留并核验后续作。AFTER 应用源码为 `6ee6b69fc6b0c080c0975f22294e511bde4d52d2`，其后交付提交只存放证据、报告和画廊脚本。Git 远端为 `origin`，本地 `main` 和 `origin/main` 检查时仍在指定基线。

Reviewed guestbook page, BlogLayout, GuestbookDashboard/Board, all requested detail components, both guestbook stylesheets, both clients, gestures API, scope correction report and existing regression/evidence assets. Backend schema, auth, shared client, public Boost policy and unrelated page styles remain outside scope. Board changes are limited to entering/leaving detail and restoring list context.

## Actual baseline findings

- Reading canvas is forced transparent in both themes; dark feathered Obsidian Veil peaks at 80% black; light has no reading surface. Background detail therefore changes the apparent text contrast.
- Body 15.5px/1.62 desktop, 15px/1.65 mobile; title 24px/20px. Actions are 26–28px tall, and 22px wide at 360px. Metadata competes with dense body.
- Fixed 56px axis, 32px gap, 86px sticky top and several 76/96/140px scroll offsets. Mobile authors and badges are forced into a clipped single row.
- More tray expands horizontally into other actions. Boost list has no default bound. Topic map requires both 15 replies and 500 views to reveal complexity; digest is labelled 总结 despite being excerpts.
- Returning from detail always scrolls to top. Existing filter/search/sort live in the mounted Board, so preserve them and capture scroll/focus/history context at entry.
- Existing renderer disables raw HTML and uses untrusted KaTeX. Reuse unchanged; no rendering pipeline or backend changes planned.
- Known public-list #418 hydration warning documented by historical report. Explicit reproduction and error classification retained; other errors fail tests.

## Evidence conditions

`scripts/verify-gesture-reading-v2.mjs` renders the built Astro site through the existing real API + ephemeral Miniflare D1 harness. The official welcome and replies are frozen public production data fetched with `trackView=0`; additional short/long/Boost content is explicitly local fixture data, never written remotely. BEFORE/AFTER use identical source fixture, DPR 1, browser/runtime and viewport matrix. Metadata/computed styles are in each phase's `evidence.json`.

LinuxDo live access: HTTP 403 challenge, **BLOCKED** (`baseline/linuxdo-access.png/json`). No bypass attempted. Existing published screenshots and their source URLs/hashes in `reports/gesture-scope-correction-20261123/reference/` are design references, not claimed as live captures.

## Build environment findings

- Windows PowerShell, Node 24.14.0, npm 11.9.0. Git Bash is the npm script shell for POSIX environment assignments in existing package scripts.
- Original npm pages pipeline exit 127: CRLF frontmatter injection duplicates fields. Generated unrelated tracked changes restored immediately.
- Existing dependency tree missed declared quickjs-emscripten. `npm install --ignore-scripts --package-lock=false` restored declared libraries, no manifest/lock change.
- Astro 7 requires Vite 8, while the repository override forces Vite 7. Direct build then fails `transformWithOxc`. A compatible Vite 8.4.0 runtime was installed in the OS temporary directory and junctioned only in ignored node_modules for baseline capture. With that runtime, the unmodified baseline built 330 pages, exit 0. Both compared browser phases must use this same runtime.

## Visual contract replacement map

| Legacy assertion | New acceptance | Reason |
| --- | --- | --- |
| Specific Obsidian RGBA stops | Opaque primary reading area, feathering outside content | Contrast must not depend on particles or black opacity |
| Transparent canvas | Computed opaque reading surface in both themes | Stable text background |
| Exact 56px content axis | Author/body/action/Boost axes align; mobile body uses full width | Responsive avatar and readable spacing |
| Exact 32px grid gap | 24–40px desktop gap and no timeline/content/control overlap | Geometry matters more than magic constants |
| Exact colors | Semantic token equality + measured AA text / 3:1 functional contrast | Native brand and independent theme calibration |
| Exact SVG paths | Accessible top-jump name + actual navigation behavior | Preserve behavior while allowing native icon evolution |
| Whole Board equals old commit | Unchanged non-navigation regions, exact shared/public source equality + business regression | Explicitly authorized minimal list return integration |

## 修改范围

| 范围 | 文件与变更 |
| --- | --- |
| 阅读布局 | `src/styles/gesture-detail.css` 与 `src/components/theme/gesture-detail/` 的 GestureAvatar、GestureHeaderZone、GestureFloorCard、GestureDetailPage、GestureTimelineScroller。浅色冰霜纸面和深色蓝灰稳定覆盖阅读区，边缘渐融入原生背景。保留连续楼层，标题、头像、作者和操作建立各自层级。时间轴和楼层锚点跟随原站导航高度。 |
| 互动 | GestureBoostSection 默认显示 3 条，可还原全部。GestureInlineReplyComposer 保留草稿、回复对象与引用，处理错误及重复发送。GestureRelatedAndTopicMap 将旧“总结”改为“讨论速览”，标注摘录来源。扩展概览按 15 条回复或至少 5 分钟预计阅读时间显示。 |
| 列表集成 | `GuestbookBoard.tsx` 只改进入、退出和历史处理。返回恢复筛选、搜索、排序、滚动和触发条目焦点。直接访问无历史的 hash 回到列表顶部。 |
| 构建与验证 | `package.json`、`package-lock.json` 对齐 Astro 7 与 Vite 8。`scripts/sync-content-versions.mjs` 统一 CRLF 计算，避免 Windows 构建更改版本或重复 frontmatter。`scripts/verify-gesture-*.mjs`、`verify-guestbook-board.mjs`、`guestbook-test-server.mjs`、`gesture-reading-contracts.mjs` 覆盖实际页面和 API。画廊由 `scripts/report-gesture-reading-v2.mjs` 生成。 |

原站品牌色用于操作、键盘焦点和时间轴。浅色沿用站点蓝，深色使用原生暖金的浅化值。正文、次要文本、元数据、分隔线、交互、引用和危险状态均由同一组语义 Token 提供给阅读区和弹层。色值、几何与实测对比度见 [design-tokens.json](design-tokens.json)。所有旧视觉断言的替换原因见 [assertion-map.json](comparison/assertion-map.json)。公共 Boost、共享客户端、认证、数据库迁移及站点基础样式的差异核查见 [scope-acceptance.json](after/gesture-scope-regression/scope-acceptance.json)。

## 实际执行

Windows PowerShell，Node 24.14.0，npm 11.9.0，Astro 7.4.7，Vite 8.4.1，Playwright 1.63.0 和 Chromium 153.0.8010.12。Pages 构建在 Windows 通过 Git Bash 执行现有 npm 脚本。浏览器回归使用 127.0.0.1 随机端口、构建后的 Astro 静态页面以及真实 comments/gestures Functions，D1 绑定由 Wrangler 同系的 Miniflare 在本进程内独立创建。线上请求仅用于冻结欢迎帖与复现基线现象。

| 执行命令 | 退出码 | 日志 |
| --- | ---: | --- |
| `npm run check` | 0 | [check-final-review.log](logs/check-final-review.log) |
| `npm run test:brand` | 0 | [brand-review.log](logs/brand-review.log) |
| `npm run pages:build` | 0 | [pages-build-masthead.log](logs/pages-build-masthead.log) |
| `wrangler pages functions build --outdir <独立临时目录>` | 0 | [wrangler-functions-acceptance.log](logs/wrangler-functions-acceptance.log) |
| `node scripts/verify-gesture-detail.mjs` | 0 | [gesture-detail-acceptance.log](logs/gesture-detail-acceptance.log) |
| `node scripts/verify-gesture-scope.mjs` | 0 | [gesture-scope-acceptance.log](logs/gesture-scope-acceptance.log) |
| `node scripts/verify-gesture-link-clicks.mjs` | 0 | [gesture-link-clicks-acceptance.log](logs/gesture-link-clicks-acceptance.log) |
| `node scripts/verify-gesture-baseline-hydration.mjs` | 0 | [gesture-baseline-hydration-acceptance.log](logs/gesture-baseline-hydration-acceptance.log) |
| `node scripts/verify-gesture-public-api.mjs` | 0 | [gesture-public-api-acceptance.log](logs/gesture-public-api-acceptance.log) |
| `node scripts/verify-guestbook-board.mjs` | 0 | [guestbook-board-acceptance.log](logs/guestbook-board-acceptance.log) |
| `node scripts/verify-gesture-reading-interactions.mjs` | 0 | [gesture-reading-interactions-acceptance.log](logs/gesture-reading-interactions-acceptance.log) |
| `node scripts/verify-gesture-native-controls.mjs`，先基线，后最终代码 | 0 / 0 | [基线](logs/native-header-baseline-final.log) · [最终](logs/native-header-final.log) |
| `node scripts/verify-gesture-reading-v2.mjs`，先基线，后最终代码 | 0 / 0 | [基线](logs/baseline-capture-acceptance.log) · [最终](logs/after-capture-acceptance.log) |
| `node scripts/report-gesture-reading-v2.mjs` | 0 | [comparison.log](logs/comparison.log) |

构建产出 330 页。类型检查 0 errors、0 warnings、209 hints。验证上限为 1001 条回复，最后一条跨页回到父楼并返回原阅读位置的偏差不超过 3px。两轮导航探针显示原生搜索按钮在基线 360px 页首和滚动后、390px 滚动后被站点标志拦截。修复后的 360、390、1440px 页首与滚动后均实点通过。缩短为 360 × 480 的视口时，聚焦的编辑器保留文字，移动时间轴入口让位。Chromium 另复核了画廊能打开、32 组图片存在以及所选手机原图尺寸匹配。见 [gallery-review.log](logs/gallery-review.log)。

早期失败保留原始日志。基线 Pages 预构建失败来自 Windows frontmatter 重复键，原基线的 Vite 7 override 也与 Astro 7 不兼容。浏览器并发初跑出现页面导航超时，顺序复跑通过。早期手机搜索用例揭示上面的导航重叠，最终使用实际点击复跑通过。

## 视觉证据与人工审定

32 组真实 BEFORE / AFTER 使用相同浏览器、DPR 1、viewport、主题与输入数据。16 组欢迎帖覆盖双主题和 8 档尺寸。其余覆盖短贴、长 Markdown、多楼层、父楼和子回复展开、Emoji、Boost 草稿与展开、速览、热门回复、时间轴跳转、手机编辑器与抽屉、返回列表。基线 Boost 直接展示全量，新版“展开”后和基线比较同一批内容。截图内的长图和技术讨论为本地固定样本。逐组人工检查了画廊总览和关键原图。蓝灰和冰霜正文表面让首屏标题与正文先被看到，浅色外围仍可见雪景，移动端为单列。父子上下文使用细线与稳定头像轴，回复操作在两种主题下清楚可辨。

从 [对照画廊](comparison/index.html) 先打开 1440px 桌面及 390px 手机的双主题欢迎帖，再看父楼、Emoji、Boost 及手机编辑器。点击图即可查看原始像素。需要实点时，运行构建，再在 PowerShell 设置 `$env:GESTURE_SERVE='1'` 后执行 `node scripts/verify-gesture-reading-v2.mjs`，访问终端打印的本地 URL。欢迎帖、技术长贴 `#gesture-v2_markdown` 和短贴 `#gesture-v2_short` 使用隔离测试数据。用真实手机复核软键盘弹出、收起以及浏览器工具栏变化。验收记录见 [acceptance.json](acceptance.json)。

## 已知遗留与外部状态

- **KNOWN BASELINE ISSUE — React #418。** 公共留言列表在 SSR 与客户端初始读取状态或相对日期不一致时重绘，最终生产只读探针观察到 1 次。详情截图脚本观察到 0 次。测试单列该异常，保留对其他未预期页面错误的检查。
- **KNOWN BASELINE ISSUE — 公共列表初始查询上限。** 1001 条回复样本中，公共评论 API 的前 100 条可被近期回复占满，旧根帖可能不在列表中。通过详情深链接可读取完整楼层，列表返回测试使用近期存在的根帖。
- **真机复核待完成。** Chromium 已验证窄屏、缩短视口和焦点行为。实体手机的系统输入法与浏览器工具栏留给人工视觉审定。
- **LinuxDo 实时访问 BLOCKED。** 指南返回 HTTP 403 验证页，使用仓库保存的公开指南图作参考。此次请求未附独立截图。
- **Cloudflare Pages Preview BLOCKED。** 缺少已核实的生产隔离绑定和指定部署目标授权。没有 Preview URL、生产部署、远端提交或生产 D1 写入。
