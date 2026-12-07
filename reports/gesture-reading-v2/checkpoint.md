# GESTURE-READING-V2 checkpoint

- Repository is `repo/` below the supplied workspace root.
- Clean starting branch: main. Baseline HEAD: 3e9c2ae4bfba151068f0690c1094b462fa7cd9b9 (matches requested baseline).
- Working branch: refactor/gesture-reading-v2. Remote: origin, https://github.com/shijianus/astro-theme-shijianus.git. No external writes authorized or attempted.
- [x] A: audit and 30 real browser BEFORE captures committed as `c5f6e57` / `c5f6e57cfdd428095b7381b818219538a7bfb49e`.
- [x] B/C and detail interaction hierarchy: `46d1ac7` / `46d1ac720b79674f518862a0f89a083a1bdbbc26`. Includes surface/tokens/typography, measured navigation, Boost folding, digest naming, draft/error handling and mobile drawer lock/focus.
- Typecheck: exit 0, 0 errors; first AFTER build: exit 0, 330 pages. Logs: check-first.log and after-build-first.log.
- D Board navigation integration implemented separately; browser regression in progress.
- Baseline `npm run pages:build` executed using Git Bash as npm script shell on Windows: exit 127. Content version synchronization creates duplicate frontmatter keys on CRLF files. All resulting unrelated tracked changes restored.
- Direct Astro baseline build initially failed: existing node_modules missing declared quickjs-emscripten. Restoring declared dependencies without lockfile changes.
- Production welcome saved with GET /api/gestures?id=pinned_welcome_official&trackView=0; public snapshot is baseline/welcome-source.json. No production mutation.
- Planned: opaque reading center with feathered outer edge; semantic tokens shared by portals; responsive typography and aligned continuous floors; measured native navigation offset; list scroll/focus/history restoration; digest naming; bounded Boost display; editor reliability; browser evidence and test-contract mapping.
- Deployment: BLOCKED pending a verified isolated Preview environment and specific deployment authorization. Local verification continues.
