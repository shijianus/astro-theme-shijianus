# Gesture 图标与回复层级复审

- [x] 样式提交 `4ee85f7` / `4ee85f7975d679ba86c691f6659c44a5a7503f67`。
- [x] 主帖「回复」使用原站强调色的实底按钮。楼层回复使用低一层的底色。主操作图标 20px，表态、Boost、分享、更多和时间轴操作图标 18px，展开与收起图标 16px。手机主回复热区为 44px。
- [x] Chromium 验证 360 × 800、390 × 844、1440 × 900 的深浅主题。实点回复、表态与移动时间轴。三档宽度页面横向溢出均为 0，主帖回复按钮常态文字对比度浅色 5.33:1、深色 13.12:1。

桌面 [深色](dark-1440.png) · [浅色](light-1440.png)。手机 [深色](dark-390.png) · [浅色](light-390.png)。手机时间轴 [深色](drawer-dark-390.png) · [浅色](drawer-light-390.png)。

| 命令 | 退出码 | 日志 |
| --- | ---: | --- |
| `npm run pages:build` | 0 | [Pages 构建](../logs/pages-build-icon-review.log) |
| `node scripts/verify-gesture-detail.mjs` | 0 | [详情回归](../logs/detail-icon-review.log) |
| `node --input-type=module`（Playwright 图标尺寸、对比度及交互探针） | 0 | [图标实测](../logs/browser-icon-review.log) |
| `node --input-type=module`（Playwright 同尺寸深浅截图） | 0 | [截图记录](../logs/icon-review-capture.log) |

在仓库根目录完成 Pages 构建后，执行 PowerShell 命令 `$env:GESTURE_SERVE='1'; node scripts/verify-gesture-reading-v2.mjs`，打开终端打印的本地链接即可交互。数据使用冻结的公开欢迎帖快照和本地测试 D1。
