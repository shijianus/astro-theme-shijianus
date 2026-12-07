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
- [x] E/F/G: both themes at all eight sizes; 1001-reply pagination, cross-page origin return, quote escaping, owner/unauthorized permissions, draft failure/resize/reload preservation, duplicate guard, actual new-floor positioning, native theme/Portal, mobile drawer lock/focus and list/history restore verified.
- Final test contracts preserve business assertions, replace only obsolete visual/selector/mock contracts and record known public-list #418 warnings. Detailed mapping and final logs in audit/acceptance.
- H in progress: final matching 32-pair captures, visual inspection, gallery and acceptance report. Browser Chromium 153.0.8010.12, DPR 1, Node 24.14.0, Astro 7.4.7 / Vite 8.4.1 / Playwright 1.63.0.
- Baseline isolated worktree: C:/Users/Smart Kevin/.codex/worktrees/gesture-reading-v2-baseline/repo (detached 3e9c2ae); attached to chat. Builds from its own CWD to avoid cross-drive EXDEV.
- Baseline `npm run pages:build` executed using Git Bash as npm script shell on Windows: exit 127. Content version synchronization creates duplicate frontmatter keys on CRLF files. All resulting unrelated tracked changes restored.
- Direct Astro baseline build initially failed: existing node_modules missing declared quickjs-emscripten. Restoring declared dependencies without lockfile changes.
- Production welcome saved with GET /api/gestures?id=pinned_welcome_official&trackView=0; public snapshot is baseline/welcome-source.json. No production mutation.
- Planned: opaque reading center with feathered outer edge; semantic tokens shared by portals; responsive typography and aligned continuous floors; measured native navigation offset; list scroll/focus/history restoration; digest naming; bounded Boost display; editor reliability; browser evidence and test-contract mapping.
- Deployment: BLOCKED pending a verified isolated Preview environment and specific deployment authorization. Local verification continues.
