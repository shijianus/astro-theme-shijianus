# Gesture 定向发布与楼层操作

- [x] 服务端按实际作者和目标校验，保存 Boost 来源，兼容旧入口。ff525b8 / ff525b81b1d4c2e3d6ff07b27e17d7fc3ba9ec13
- [x] 每楼独立操作区，按目标恢复草稿，移除底部常驻操作，自动判断 Boost 与 Gesture，修复刷新时的首屏差异。1026087 / 10260879a21ef6570e788d5f4262c0f72ad7d78f
- [x] 双身份发布、图片读取、移动端编辑器与时间轴回归。5b7efba / 5b7efba9286e735a9f75f7f50fb2a01023f7eb3c

LinuxDo 访客环境实点 [社区话题](https://linux.do/t/topic/3208166) 的 5 条回复，确认就地展开和收起入口。登录态菜单和编辑器依照用户提供的截图对比，本机浏览器无法核验另一个窗口网址。没有向第三方发布。本站两个独立浏览器身份实点验证，后台同时验证访客、账号与管理员。

短单行文字按主帖上限自动归入 Boost。超长、多行、图片、显式引用或针对他人 Boost 的内容发布成 Gesture。书签沿用浏览器本机存储。测试数据库和图片随本机服务重启而清空。

## 本机复核

在仓库目录执行，日志和截图相对于 `../gesture-logs/`。应用代码对应 1026087，最后一次图片测试对应 5b7efba 的测试脚本。构建环境为 `BLOG_BUILD_TARGET=static`、`SITE_URL=https://blog.epocanvas.com`。浏览器测试使用 `GESTURE_DIST=dist-gesture-targeted`，`GESTURE_SHOTS=../gesture-logs/target-shots`，视觉测试使用 `GESTURE_PHASE=../../../gesture-logs/target-visual`。

| 命令 | 退出码 | 日志与证据 |
| --- | --- | --- |
| `node scripts/verify-gesture-ownership-api.mjs` | 0 | api-targets.log，D1 和内存各 209 次请求 |
| `.\node_modules\.bin\astro.cmd build --outDir ../gesture-targeted` | -1073740791 | target-build.log，初次构建未指定静态模式，项目外找不到依赖 |
| `.\node_modules\.bin\astro.cmd build --outDir dist-gesture-targeted` | 0 | target-rebuild.log，136 页 |
| `node scripts/verify-gesture-publish.mjs` | 0 | target-attachments.log，target-shots/，双身份、楼层、图片、草稿、书签、Pulse |
| `node scripts/verify-gesture-reading-v2.mjs` | 0 | target-visual-final.log，target-visual/evidence.json，32 张截图，首屏不一致 0 次 |
| `.\node_modules\.bin\tsc.cmd --noEmit --pretty false` | 2 | target-tsc.log，仅 LabStudio.tsx 两处与 lab-studio-local.ts 一处，保留工作区独立改动 |

预览服务使用 `GESTURE_DIST=dist-gesture-targeted`、`GESTURE_PHASE=target-local`、`GESTURE_PORT=55836`、`GESTURE_SERVE=1` 执行 `node scripts/verify-gesture-reading-v2.mjs`，运行日志为 final-preview.log 与 final-preview-err.log。已复核 [本机页面](http://127.0.0.1:55836/guestbook/#gesture-pinned_welcome_official) HTTP 200，置顶主题 5 层、主帖 2 条 Boost。未推送或更改线上数据库。
