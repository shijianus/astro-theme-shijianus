# 本地预览：稳定入口 (Local preview: the stable entry)

本机预览的固定地址是 `http://127.0.0.1:4399`，留言板的入口页是
`http://127.0.0.1:4399/guestbook/#gesture-pinned_welcome_official`。本页说明这个地址靠什么保持可用，以及它不可用时如何在一分钟内定位。

## 启动

```bash
npm run dev:stable -- --detach        # 交给后台进程，立即返回
npm run dev:stable:status             # 打印健康状态；健康时退出码为 0
```

`npm run dev:stable`（不带 `--detach`）在前台运行，可以看到 Astro 的输出。`--port <n>` 换端口。

## 它保证什么

`scripts/dev-stable.mjs` 是一个守护进程，它独占 4399 端口，把 `astro dev` 放到私有端口后面，由它负责启动、看护和重启：

| 情形 | 地址上的表现 |
| --- | --- |
| Astro 正在启动（冷启动 1–2 分钟）或正在重启 | 页面导航得到一张自动刷新的等待页；接口得到 `503` JSON |
| Astro 进程退出 | 按退避自动重启（1 s、2 s … 最长 30 s），期间仍是等待页 |
| 守护进程自己被结束 | 它的 Astro 后端随之退出，不留孤儿进程 |
| 4399 被本仓库的裸 `astro dev` 占着 | 接管它（同一件事的更稳形态） |
| 4399 被别的程序占着 | 拒绝启动并说明是谁占的，绝不误杀 |
| 已经有一个守护进程在跑 | 第二个直接退出（退出码 0） |

Astro 7 对每个项目只允许一个 dev server。守护进程的后端遵守这把锁：锁若已被别的服务器持有，它不会去抢，而是在健康状态里说明；只有当它自己的后端被 `astro dev --force` 顶掉之后，才用官方命令 `astro dev stop` 把地址夺回来。需要并存时显式加 `--ignore-lock`。

## 它检查什么

`http://127.0.0.1:4399/__dev/health` 每次请求都实时核验，全部通过才返回 `ok: true`：

1. 后端已就绪
2. `/guestbook/` 返回 200 且包含留言板挂载点
3. `GET /api/gestures?id=pinned_welcome_official` 返回完整官方帖
4. `GET /api/comments?slug=guestbook` 的列表里有官方帖
5. 留言板调用的其余接口（`/api/upload-image`、`/api/auth/config`）返回 JSON，而不是 HTML 404 页

任何一项失败，`hint` 字段会写明原因和下一步。不变量失败**只上报、不重启**：重启修不了代码问题，还会打断正在改代码的人。

## 为什么留言板在本地一定有数据

本地没有 D1。`astro dev` 走内存兜底存储，它靠三条规则保证官方帖永远可读，而不是靠某一次手工准备的数据文件：

- `astro dev` 启动时，若本地存储里没有官方帖，自动补齐（优先用 `reports/gesture-reading-v2/baseline/welcome-source.json` 里的生产快照，没有该文件时用内置行）。
- 每次 `/api/gestures` 请求入口处自愈：存储被清空也会当场修复，所以读取和写入都不会落空。开发者在本地主动删除的帖子不会被违背意愿地复活。
- 本地 D1 为空且处于开发模式（`IS_DEV`）时，用内置官方帖应答。**生产行为不变**：生产以数据库为准，缺失仍是 404。

即使有人绕过守护进程直接 `astro dev`，启动时也会自检并在终端打印 `[guestbook] self-check ...`。

## 改了相关代码之后

```bash
npm run test:guestbook:local
```

约 1–2 分钟，不需要站点在跑。它覆盖兜底存储的各种状态、`astro dev` 下的真实接口行为、Worker 运行时的三种数据库绑定方式、浏览器端读取契约、接口路由清单，以及守护进程的全部承诺（等待页、透传含 WebSocket 与流式、崩溃重启、dev 锁、重复启动、外部端口、无孤儿）。

涉及文件：`functions/api/gestures.ts`、`functions/_lib/gesture-shared.ts`、`src/lib/gesture-detail-client.ts`、`src/lib/resilient-fetch.ts`、`src/components/theme/guestbook/`、`scripts/dev-stable*.mjs`。

## 出问题时

```bash
npm run dev:stable:status
```

| `hint` 指向 | 含义 | 处理 |
| --- | --- | --- |
| Nothing answers on … | 守护进程没在跑 | `npm run dev:stable -- --detach` |
| The Astro dev server is down | 后端起不来或反复退出 | 看 `.wrangler/dev-stable/backend.log` |
| Astro's dev lock is held by another dev server | 项目锁被别的 dev server 持有 | `npx astro dev stop`，或改用 `--ignore-lock` |
| An API route lost its dev middleware | 某个接口在 dev 下退化成了 HTML 404 | 检查 `astro.config.mjs` 里的 dev integrations |
| The guestbook data invariant is broken | 官方帖读不出来 | `node scripts/verify-guestbook-local.mjs` |

日志在 `.wrangler/dev-stable/`（`supervisor.log`、`backend.log`）。停止：结束守护进程进程树（Windows：`taskkill /PID <pid> /T /F`，pid 见健康状态；前台运行时 Ctrl+C）。
