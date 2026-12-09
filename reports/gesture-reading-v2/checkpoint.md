# GESTURE-READING-V2 checkpoint

- Repository is `repo/` below the supplied workspace root.
- Clean starting branch: main. Baseline HEAD: 3e9c2ae4bfba151068f0690c1094b462fa7cd9b9 (matches requested baseline).
- Working branch: refactor/gesture-reading-v2. Remote: origin, https://github.com/shijianus/astro-theme-shijianus.git. No external writes authorized or attempted.
- [x] A: audit and 30 real browser BEFORE captures committed as `c5f6e57` / `c5f6e57cfdd428095b7381b818219538a7bfb49e`.
- [x] B/C and detail interaction hierarchy: `46d1ac7` / `46d1ac720b79674f518862a0f89a083a1bdbbc26`. Includes surface/tokens/typography, measured navigation, Boost folding, digest naming, draft/error handling and mobile drawer lock/focus.
- Typecheck: exit 0, 0 errors; first AFTER build: exit 0, 330 pages. Logs: check-first.log and after-build-first.log.
- [x] D Board context/history: `9e6ec67` / `9e6ec673bc20a9217b077d21cf28fa691089f4ec`.
- [x] Necessary build fixes: `b58c19e` / `b58c19e6ef23cc14444e19be1e652e7d5097b7e8`; clean locked npm ci succeeds; npm run pages:build exit 0, 330 pages. CRLF-normalized hash avoids spurious content version bumps. Generated public/content files restored after build.
- [x] Draft recipient and keyboard focus follow-up: `e579e49` / `e579e498867badc80d39e29fb2ed7c1b7c98bb98`.
- [x] E/F/G: tests and scope contracts at `1e3878d` / `1e3878d16facd8e9318b2f6074b3a8a32477988e`. Both themes at all eight sizes, 1001-reply pagination, cross-page origin return, quote escaping, owner/unauthorized permissions, draft failure/resize/reload preservation, duplicate guard, actual new-floor positioning, native theme/Portal, mobile drawer lock/focus and list/history restore verified.
- Final test contracts preserve business assertions, replace only obsolete visual/selector/mock contracts and record known public-list #418 warnings. Detailed mapping and final logs in audit/acceptance.
- [x] H capture framing at `dc23e95` / `dc23e95a121757915882190feec8c4c142533752`. Final matching 32-pair captures, visual inspection, gallery and acceptance report are included in the evidence delivery commit. Browser Chromium 153.0.8010.12, DPR 1, Node 24.14.0, Astro 7.4.7 / Vite 8.4.1 / Playwright 1.63.0.
- 2026-12-08 handoff review: preserved all incoming screenshot/script changes at dc23e95; check, brand, pages:build and all eight browser/API scripts rerun successfully with explicit exit codes in logs/*-review.log and logs/checks-review.json. Build-only generated unrelated files restored.
- [x] Reduced motion and strict hydration probe at `d8fb647` / `d8fb6479465308de3d121b605cb63c7eed554c69`.
- [x] Narrow reader masthead at `6ee6b69` / `6ee6b69fc6b0c080c0975f22294e511bde4d52d2`. Real search clicks pass at 360, 390 and 1440px at top and after scroll. This is the final tested application source SHA.
- Baseline isolated worktree: C:/Users/Smart Kevin/.codex/worktrees/gesture-reading-v2-baseline/repo (detached 3e9c2ae); attached to chat. Builds from its own CWD to avoid cross-drive EXDEV.
- Baseline `npm run pages:build` executed using Git Bash as npm script shell on Windows: exit 127. Content version synchronization creates duplicate frontmatter keys on CRLF files. All resulting unrelated tracked changes restored.
- Direct Astro baseline build initially failed: existing node_modules missing declared quickjs-emscripten. Restoring declared dependencies without lockfile changes.
- Production welcome saved with GET /api/gestures?id=pinned_welcome_official&trackView=0; public snapshot is baseline/welcome-source.json. No production mutation.
- Local result: SUBMITTED_FOR_VISUAL_REVIEW. Review `comparison/index.html`, then follow `audit.md` for an interactive local session and physical mobile IME check.
- Deployment: BLOCKED pending a verified isolated Preview environment and specific deployment authorization.
- [x] Follow-up icon and reply hierarchy at `4ee85f7` / `4ee85f7975d679ba86c691f6659c44a5a7503f67`. [Live preview instructions, fresh screenshots, and browser checks](icon-review/README.md).

## 留言簿按钮点击区域

- [x] 详情页、楼层导航、表态面板、列表和发布编辑器的按钮采用至少 44 × 44 CSS 像素的点击区域。修复提交为 `c136049` / `c136049c0d180d1a4c4668b1028d86914ab2d4aa`。
- 在预览中使用冻结的欢迎帖和隔离的本地 D1。浏览器验证覆盖 320、360、390、768、769、1024 和 1440 像素宽度，以及鼠标、模拟触控、键盘焦点和交互回归。
- 日志相对于本机 `%LOCALAPPDATA%\Temp\epocanvas-gesture-verify-2d9e6bf2`。测试使用 `GESTURE_DIST` 指向该目录下的 `site/dist`。触控截图输出使用 `GESTURE_TARGET_SCREENSHOTS` 指向 `screenshots`。

| 实际命令 | 退出码 | 日志 |
| --- | --- | --- |
| `.\node_modules\.bin\astro.cmd build`（`BLOG_BUILD_TARGET=static`，`PUBLIC_STATIC_EXPORT=1`，检出基线加本次修复） | 0（330 个页面） | `build.log` |
| `node scripts/verify-guestbook-targets.mjs` | 0 | `targets.log` |
| `node scripts/verify-gesture-reading-interactions.mjs` | 0 | `interactions.log` |
| `node scripts/verify-gesture-reading-v2.mjs`（`GESTURE_PHASE=after`） | 0（32 张截图） | `visual-regression.log` |

工作区直接构建遇到实验田的 `StudioComposer` 导入缺失（退出码 `-1073740791`，日志 `%TEMP%\epocanvas-gesture-targets-build.log`）。在隔离副本构建后已比对四个运行时文件与修复提交的内容。线上部署待授权。

## 留言簿按钮视觉尺寸

- [x] 桌面按钮提高到 52 像素，手机按钮提高到 48 像素。常用图标采用 23–24 像素，主要标签采用 16–17 像素。常用动作加上可见的底色和边框。修复提交为 `778992b` / `778992bb2fc644334086cbe972d55feeaeb257e4`。
- 保留本机预览实例和测试数据，将已验证的页面和资源更新到 [欢迎帖预览](http://127.0.0.1:55833/guestbook/?preview=larger-controls#gesture-pinned_welcome_official)。在 920 像素宽窗口实测大小和底色，并确认可打开表态面板。

| 实际命令 | 退出码 | 日志 |
| --- | --- | --- |
| `.\node_modules\.bin\astro.cmd build --outDir dist-controls`（同一隔离副本和构建变量） | 0（330 个页面） | `visible-controls-build.log` |
| `node scripts/verify-guestbook-targets.mjs`（`GESTURE_DIST` 指向 `site/dist-controls`） | 0（320–1440 像素的八种宽度） | `visible-controls-targets.log` |
| `node scripts/verify-gesture-reading-interactions.mjs`（同一构建） | 0 | `visible-controls-interactions.log` |

## 按 LinuxDo 的比例对齐楼层操作

- [x] 在 1440 像素宽窗口测量 [LinuxDo 公开主题](https://linux.do/t/topic/3208166)。正文和操作图标均为 16 像素。相邻图标按钮约宽 38 像素、间隔 4 像素，默认背景透明。讨论摘要按钮约高 41 像素。
- 同一页内将图标统一为 17 像素，操作采用 44 像素点击区域和等距列，回复文字采用 15 像素。没有更多操作的楼层保留该列，常用操作继续与主帖对齐。讨论速览和时间轴保留细边框。修复提交为 `1e6c875` / `1e6c875b610d77bd8e76baa2cdfad0d0b946a9ce`。
- [本机欢迎帖](http://127.0.0.1:55833/guestbook/?preview=aligned-controls#gesture-pinned_welcome_official) 已更新。在 920 像素宽窗口核对前两楼的列位置、按钮背景和表态操作。

| 实际命令 | 退出码 | 日志 |
| --- | --- | --- |
| `.\node_modules\.bin\astro.cmd build --outDir dist-aligned`（隔离副本，静态构建） | 0（330 个页面） | `aligned-controls-build.log` |
| `node scripts/verify-guestbook-targets.mjs`（`GESTURE_DIST` 指向 `site/dist-aligned`） | 0（320–1440 像素的八种宽度） | `aligned-controls-targets.log` |
| `node scripts/verify-gesture-reading-interactions.mjs`（同一构建） | 0 | `aligned-controls-interactions.log` |

## 留言簿与站点背景衔接

- [x] 正文和时间轴一起透出站点背景。星空和深色雪景使用一层边缘渐隐的黑曜石底色，浅色雪景和纯净模式直接透出站点背景。浅色主题手动选星空时，阅读区使用适合深色背景的文字和控件配色。修复提交为 `31fbb1c` / `31fbb1cf5e12ec1663a4242964a5d5e2661b46f9`。
- 已更新 [本机欢迎帖](http://127.0.0.1:55833/guestbook/?preview=obsidian#gesture-pinned_welcome_official)。在 920 像素宽窗口确认正文透明、黑曜石底色半透明、表态按钮高 44 像素并且可以打开面板。

| 实际命令 | 退出码 | 日志 |
| --- | --- | --- |
| `.\node_modules\.bin\astro.cmd build --outDir dist-obsidian-final`（隔离副本，静态构建） | 0（330 个页面） | `obsidian-build-final.log` |
| `node scripts/verify-gesture-reading-v2.mjs` | 0（32 张截图） | `obsidian-final-verify-gesture-reading-v2.log` |
| `node scripts/verify-guestbook-targets.mjs` | 0（320–1440 像素的八种宽度） | `obsidian-final-verify-guestbook-targets.log` |
| `node scripts/verify-gesture-scope.mjs` | 0 | `obsidian-final-verify-gesture-scope.log` |
| `node scripts/verify-gesture-reading-interactions.mjs`（单独运行） | 0 | `obsidian-serial-verify-gesture-reading-interactions.log` |
| `node scripts/verify-gesture-detail.mjs` | 1（父楼引导线对齐断言在改动前后的构建均失败） | `obsidian-verify-gesture-detail.log`、`obsidian-detail-baseline.log` |

## 留言详情阅读栏居中

- [x] 对称网格将返回入口、标题和阅读栏对齐到同一列，时间轴位于右侧独立列。移动端沿用单栏和底部楼层导航，左右安全边距取同一值。修复提交为 `b729e0d` / `b729e0d900d03130538b53101135e0bce5c5e82c`。
- [本机欢迎帖](http://127.0.0.1:55833/guestbook/?preview=centered#gesture-pinned_welcome_official) 已更新。920 像素窗口的阅读栏左右各留 182 像素，实测时间轴滚动吸附及输入跳转至第 3 楼。

| 实际命令 | 退出码 | 日志 |
| --- | --- | --- |
| `.\node_modules\.bin\astro.cmd build --outDir dist-centered`（隔离副本，静态构建） | 0（330 个页面） | `centered-build.log` |
| `node scripts/verify-guestbook-targets.mjs`（`GESTURE_DIST` 指向 `site/dist-centered`） | 0（320–1920 像素的 11 种宽度） | `centered-verify-guestbook-targets.log` |
| `node scripts/verify-gesture-reading-v2.mjs`（同一构建） | 0（32 张截图） | `centered-verify-gesture-reading-v2.log` |
| `node scripts/verify-gesture-reading-interactions.mjs`（同一构建） | 0 | `centered-verify-gesture-reading-interactions.log` |
| `node --input-type=module`（本机预览几何和楼层跳转验证） | 0 | `centered-local-preview.log` |

## 统一发布与 Pulse

- [x] 主帖和所有子楼层共用发布编辑器，使用主 Gesture 的 Boost 字数上限（默认 16，可配置为 8–32 的整数）。上限计入 Boost 范围，超过上限、显式引用或图片内容发布为 SubGesture。子楼层按时间顺序平铺并记录关联楼层。实现提交 `ad4e42946c7907608d5bb6af26c9e8bddbdc5bbf`，实际时间轴间距测试修正 `e96af986f7b3fac02e2fbc34292fcd4216ce2903`。
- [本机预览](http://127.0.0.1:55834/guestbook/#gesture-pinned_welcome_official) 使用新版接口和独立本地数据库。

| 实际命令 | 退出码 | 日志 |
| --- | --- | --- |
| `.\node_modules\.bin\astro.cmd build --outDir dist-unified`（隔离副本） | 0（330 个页面） | `unified-publish-build.log` |
| `node scripts/verify-gesture-publish.mjs` | 0 | `unified-serial-verify-gesture-publish.log` |
| `node scripts/verify-guestbook-targets.mjs` | 0（11 种宽度） | `unified-verify-guestbook-targets.log` |
| `node scripts/verify-gesture-reading-interactions.mjs` | 0 | `unified-serial-verify-gesture-reading-interactions.log` |
| `node scripts/verify-gesture-reading-v2.mjs` | 0（32 张截图） | `unified-serial-verify-gesture-reading-v2.log` |
| `node scripts/verify-gesture-detail.mjs` | 0 | `unified-serial-verify-gesture-detail-final.log` |
