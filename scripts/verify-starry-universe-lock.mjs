#!/usr/bin/env node
/**
 * 深空星海背景 · 冻结校验守卫 (Starry Universe Lock Guard)
 *
 * 作用：保证被站长锁死的星空背景代码与冻结清单（scripts/starry-universe.lock.json）逐字一致，
 *       并阻止在其它文件里新增针对星空画布 / 天空容器的样式或调用。
 *       规则全文见 AGENTS.md「深空星海背景冻结令」。
 *
 * 用法：
 *   node scripts/verify-starry-universe-lock.mjs                  校验工作区（= npm run guard:starfield）
 *   node scripts/verify-starry-universe-lock.mjs --staged --quiet 校验暂存区（.githooks/pre-commit 使用）
 *   node scripts/verify-starry-universe-lock.mjs --print          打印被冻结的代码片段，供人工复核
 *   node scripts/verify-starry-universe-lock.mjs --json           机器可读输出
 *
 * 解除 / 更新冻结（必须持有站长在当前对话中的明确指令，二缺一即拒绝执行）：
 *   node scripts/verify-starry-universe-lock.mjs --rebaseline "<原因>" --i-have-explicit-owner-instruction
 *   执行前会把旧清单备份到 scratch/starry-universe-lock-backups/，并在清单 history 中留下新旧哈希。
 *
 * 退出码：0 = 一致；1 = 冻结内容被改动 / 出现未登记触点；2 = 用法或内部错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANIFEST = path.join(__dirname, 'starry-universe.lock.json');
const SCAN_ROOT = path.join(ROOT, 'src');
const SCAN_EXT = new Set(['.ts', '.tsx', '.astro', '.css', '.js', '.mjs']);
const BACKUP_DIR = path.join(ROOT, 'scratch', 'starry-universe-lock-backups');

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const valueOf = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};
const MODE = {
  staged: has('--staged'),
  print: has('--print'),
  json: has('--json'),
  quiet: has('--quiet'),
  rebaseline: has('--rebaseline'),
  owner: has('--i-have-explicit-owner-instruction'),
};

const PATTERNS = [
  { key: 'engine-call', re: /initStarryUniverse\s*\(/, label: '调用星空引擎 initStarryUniverse()' },
  { key: 'canvas-id-selector', re: /#universe(?![\w-])/, label: '针对 #universe 画布的样式选择器' },
  { key: 'canvas-class', re: /theme-universe-canvas/, label: '针对 .theme-universe-canvas 的引用' },
  { key: 'canvas-read', re: /getElementById\(\s*(['"])universe\1\s*\)/, label: '直接读取 #universe 画布' },
  { key: 'sky-container', re: /#web_bg(?![\w-])|getElementById\(\s*(['"])web_bg\1\s*\)/, label: '操作天空容器 #web_bg' },
];

const short = (h) => (h ? h.slice(0, 12) : '(空)');
const normalize = (text) => text.replace(/\r\n/g, '\n');
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const gitBlob = (text) => crypto.createHash('sha1').update(`blob ${Buffer.byteLength(text, 'utf8')}\0`).update(text, 'utf8').digest('hex');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function fail(error) {
  if (MODE.json) console.log(JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }));
  else console.error(`\n[深空星海·冻结守卫] 无法执行：${error && error.message ? error.message : error}`);
  process.exit(2);
}

/* ------------------------------------------------------------------ */
/* 读取被冻结的内容                                                     */
/* ------------------------------------------------------------------ */
function readSource(rel, staged) {
  if (!staged) return normalize(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  try {
    return normalize(git(['show', `:${rel}`]));
  } catch {
    return null; // 暂存区里没有这个文件（被删除 / 未加入）
  }
}

/**
 * 按"起止标记 + 行偏移"截取被冻结的代码片段。
 * 起始标记必须在全文件恰好出现一次；结束标记取起始标记之后的第一处。
 */
function extractRegion(text, spec, rel) {
  const lines = text.split('\n');
  const hits = [];
  lines.forEach((line, i) => {
    if (line.includes(spec.start)) hits.push(i);
  });
  if (hits.length !== 1) throw new Error(`${rel}：起始标记出现 ${hits.length} 次（应恰好 1 次）：${spec.start}`);
  const start = hits[0] + (spec.startLineOffset || 0);
  if (start < 0 || start >= lines.length) throw new Error(`${rel}：起始行越界`);
  let endAnchor = -1;
  for (let i = hits[0]; i < lines.length; i++) {
    if (lines[i].includes(spec.end)) {
      endAnchor = i;
      break;
    }
  }
  if (endAnchor < 0) throw new Error(`${rel}：找不到结束标记：${spec.end}`);
  const end = endAnchor + (spec.endLineOffset || 0);
  if (end < start || end >= lines.length) throw new Error(`${rel}：结束行越界`);
  return { text: lines.slice(start, end + 1).join('\n'), startLine: start + 1, endLine: end + 1 };
}

function collectTargets(staged) {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const results = [];
  for (const target of manifest.targets) {
    const source = readSource(target.path, staged);
    if (source == null) {
      results.push({ target, problem: `文件不存在于${staged ? '暂存区' : '工作区'}（冻结文件被删除？）` });
      continue;
    }
    try {
      const region = target.scope === 'file' ? { text: source, startLine: 1, endLine: source.split('\n').length } : extractRegion(source, target, target.path);
      results.push({ target, ...region });
    } catch (error) {
      results.push({ target, problem: error.message });
    }
  }
  return { manifest, results };
}

/* ------------------------------------------------------------------ */
/* 触点扫描：src/ 下只允许登记过的文件引用星空画布 / 天空容器            */
/* ------------------------------------------------------------------ */
function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (SCAN_EXT.has(path.extname(entry.name))) yield full;
  }
}

function scanReferences(allowed) {
  const hits = [];
  for (const full of walk(SCAN_ROOT)) {
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    const permitted = new Set(allowed[rel] || []);
    const lines = normalize(fs.readFileSync(full, 'utf8')).split('\n');
    for (const pattern of PATTERNS) {
      if (permitted.has(pattern.key)) continue;
      lines.forEach((line, i) => {
        if (pattern.re.test(line)) hits.push({ file: rel, line: i + 1, label: pattern.label, text: line.trim().slice(0, 120) });
      });
    }
  }
  return hits;
}

/* ------------------------------------------------------------------ */
/* 校验                                                                 */
/* ------------------------------------------------------------------ */
function verify() {
  const { manifest, results } = collectTargets(MODE.staged);
  const violations = [];
  const checked = [];

  for (const item of results) {
    const { target } = item;
    if (item.problem) {
      violations.push({ id: target.id, path: target.path, message: item.problem });
      continue;
    }
    const digest = sha256(item.text);
    const record = {
      id: target.id,
      label: target.label,
      path: target.path,
      scope: target.scope,
      lines: `${item.startLine}-${item.endLine}`,
      sha256: digest,
      expected: target.sha256,
    };
    if (target.scope === 'file' && target.gitBlob) record.gitBlob = gitBlob(item.text);
    checked.push(record);
    if (!target.sha256) {
      violations.push({ id: target.id, path: target.path, message: '冻结清单尚未初始化（sha256 为空）', record });
    } else if (digest !== target.sha256) {
      violations.push({ id: target.id, path: target.path, message: '内容与冻结清单不一致', record });
    } else if (record.gitBlob && record.gitBlob !== target.gitBlob) {
      violations.push({ id: target.id, path: target.path, message: `git blob 与基线不一致（期望 ${target.gitBlob.slice(0, 7)}）`, record });
    }
  }

  const hits = scanReferences(manifest.allowedReferences || {});
  for (const hit of hits) violations.push({ id: 'reference', path: hit.file, line: hit.line, message: `未登记的触点：${hit.label}`, text: hit.text });

  return { manifest, checked, violations, referenceHits: hits.length };
}

function printResult(result) {
  const { manifest, checked, violations } = result;
  if (violations.length === 0) {
    if (MODE.quiet) return;
    console.log('🔒 深空星海背景冻结校验通过');
    for (const c of checked) {
      const where = c.scope === 'file' ? '整个文件' : `第 ${c.lines} 行`;
      const blob = c.gitBlob ? ` = 基线 blob ${c.gitBlob.slice(0, 7)}` : '';
      console.log(`   ✓ ${c.id.padEnd(20)} ${c.path.padEnd(32)} ${where}${blob}`);
    }
    console.log(`   ✓ 触点扫描：src/ 内除登记文件外，没有任何针对星空画布 / 天空容器的引用`);
    console.log(`   基线：${manifest.baseline.commit.slice(0, 7)}（${manifest.baseline.origin}）`);
    return;
  }
  console.error('\n❌ [深空星海·冻结校验失败] 以下内容偏离了冻结清单：\n');
  for (const v of violations) {
    const where = v.line ? `:${v.line}` : '';
    console.error(`   ✗ ${v.id}  ${v.path}${where}`);
    console.error(`       ${v.message}`);
    if (v.text) console.error(`       ${v.text}`);
    if (v.record) {
      console.error(`       期望 sha256 ${short(v.record.expected)}   实际 ${short(v.record.sha256)}`);
      console.error(`       查看差异：git diff ${manifest.baseline.commit.slice(0, 7)} -- ${v.path}`);
    }
  }
  console.error('\n   这段背景代码已被站长明令锁死：禁止修改、禁止"优化"、禁止以"修复可见性 / 对齐安知鱼 / 还原原版"等名义改动。');
  console.error('   遇到"星空有问题"时，冻结范围一个字都不要改，只在冻结范围之外排查（卡片不透明度、其它样式表层叠、容器背景等）。');
  console.error('   如确需变更，必须取得站长在当前对话中的明确指令，并执行：');
  console.error('     node scripts/verify-starry-universe-lock.mjs --rebaseline "<原因>" --i-have-explicit-owner-instruction\n');
}

function printRegions() {
  const { results } = collectTargets(MODE.staged);
  for (const item of results) {
    const { target } = item;
    console.log(`\n===== ${target.id} · ${target.label} =====`);
    console.log(`${target.path}  ${target.scope === 'file' ? '整个文件' : `第 ${item.startLine}-${item.endLine} 行`}`);
    if (item.problem) {
      console.log(`!! ${item.problem}`);
      continue;
    }
    item.text.split('\n').forEach((line, i) => console.log(`${String(item.startLine + i).padStart(5)}  ${line}`));
  }
}

/* ------------------------------------------------------------------ */
/* 解除 / 更新冻结（显式、留痕、先备份）                                 */
/* ------------------------------------------------------------------ */
function rebaseline() {
  const reason = valueOf('--rebaseline');
  if (!reason || !reason.trim() || !MODE.owner) {
    console.error('\n[深空星海·冻结守卫] 拒绝更新冻结清单。\n');
    console.error('   只有站长在当前对话中明确要求变更背景星空时才允许更新，并且必须写明原因：');
    console.error('     node scripts/verify-starry-universe-lock.mjs --rebaseline "<原因>" --i-have-explicit-owner-instruction\n');
    process.exit(2);
  }
  const before = fs.readFileSync(MANIFEST, 'utf8');
  const { manifest, results } = collectTargets(false);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(BACKUP_DIR, `starry-universe.lock.${stamp}.json`);
  fs.writeFileSync(backup, before);

  const changes = [];
  for (const item of results) {
    const { target } = item;
    if (item.problem) {
      console.error(`!! ${target.id} ${target.path}：${item.problem}`);
      process.exit(2);
    }
    const digest = sha256(item.text);
    const blob = target.scope === 'file' ? gitBlob(item.text) : undefined;
    if (digest === target.sha256 && (!blob || blob === target.gitBlob)) continue;
    changes.push({
      id: target.id,
      path: target.path,
      from: { sha256: target.sha256 || null, gitBlob: target.gitBlob || undefined },
      to: { sha256: digest, gitBlob: blob },
    });
    target.sha256 = digest;
    if (blob) target.gitBlob = blob;
  }

  const initial = !manifest.history || manifest.history.length === 0;
  manifest.history = manifest.history || [];
  manifest.history.push({
    at: new Date().toISOString(),
    action: initial ? 'lock' : 'rebaseline',
    reason: reason.trim(),
    head: (() => {
      try {
        return git(['rev-parse', 'HEAD']).trim();
      } catch {
        return null;
      }
    })(),
    changes,
  });
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${initial ? '🔒 已建立冻结清单' : '🔓 已更新冻结清单'}：${changes.length} 个目标`);
  for (const c of changes) console.log(`   ${c.id.padEnd(20)} ${c.path}  ${short(c.from.sha256)} -> ${short(c.to.sha256)}`);
  console.log(`   旧清单备份：${path.relative(ROOT, backup).split(path.sep).join('/')}`);
  console.log('   请把清单与原因一起提交，保持留痕完整。');
}

/* ------------------------------------------------------------------ */
try {
  if (MODE.rebaseline) {
    rebaseline();
    process.exit(0);
  }
  if (MODE.print) {
    printRegions();
    process.exit(0);
  }
  const result = verify();
  if (MODE.json) {
    console.log(JSON.stringify({ ok: result.violations.length === 0, checked: result.checked, violations: result.violations, referenceHits: result.referenceHits }, null, 2));
  } else {
    printResult(result);
  }
  process.exit(result.violations.length === 0 ? 0 : 1);
} catch (error) {
  fail(error);
}
