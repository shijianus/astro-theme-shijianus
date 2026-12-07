# GESTURE-READING-V2

## Baseline and scope

2026-12-08 (Asia/Taipei). Clean main at `3e9c2ae4bfba151068f0690c1094b462fa7cd9b9`; requested reference matches. Branch `refactor/gesture-reading-v2`. Only local commits, no push, no production/Preview deployment or remote database operation.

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

## Progress

- [ ] A: browser BEFORE and audit commit.
- [ ] B/C: reading surface, tokens and continuous layout.
- [ ] D: hierarchy, digest/Boost/composer and list context.
- [ ] E/F/G: responsive geometry, revised contracts, actual checks.
- [ ] H: reviewed paired screenshots and final evidence.

Final status pending. Preview deployment **BLOCKED**: no specific authorized target and no verified production-isolated bindings. Local delivery is the priority.
