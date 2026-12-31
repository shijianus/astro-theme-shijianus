// Opened only by the Astro dev middleware. Importing a Worker handler in a script or test must
// never open (or save over) a developer's comments in the current working directory.
import { constants, copyFileSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { memoryFallbackStore, memoryBoostsStore } from '../functions/_lib/gesture-shared.ts';
import { validLocalComment, validLocalBoost } from '../functions/_lib/guestbook-startup.ts';

function readFile(file) {
  try { return readFileSync(file); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function openFile(file, store, valid) {
  let original;
  let damaged = false;
  let saved = [];
  try {
    original = readFile(file);
    if (original !== null) {
      const rows = JSON.parse(original.toString('utf8').replace(/^\uFEFF/, ''));
      if (!Array.isArray(rows)) throw new Error('expected an array');
      const seen = new Set();
      for (const row of rows) {
        if (!valid(row) || seen.has(row.id)) {
          damaged = true;
          continue;
        }
        seen.add(row.id);
        saved.push(row);
      }
    }
  } catch (error) {
    damaged = true;
    console.warn(`[guestbook] Failed to load ${file}: ${error.message}`);
  }
  if (damaged) console.warn(`[guestbook] Using valid rows only; preserving the original ${file}.`);

  // Store rows are mutable. The last committed snapshot must not alias them, even on a failed save.
  function restore() {
    store.clear();
    for (const row of saved) store.set(row.id, { ...row });
  }
  restore();

  function save() {
    const temp = `${file}.${randomUUID()}.tmp`;
    let staged = false;
    try {
      const current = readFile(file);
      const unchanged = current === null ? original === null : original && current.equals(original);
      if (!unchanged) {
        throw new Error('File unavailable or changed outside this server; refusing to overwrite it');
      }
      if (damaged && original !== null) {
        const backup = `${file}.${randomUUID()}.corrupt`;
        copyFileSync(file, backup, constants.COPYFILE_EXCL);
        console.warn(`[guestbook] Original data preserved in ${backup}`);
      }
      const data = Buffer.from(JSON.stringify([...store.values()], null, 2));
      writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true });
      staged = true;
      renameSync(temp, file);
      original = data;
      saved = JSON.parse(data.toString('utf8'));
      damaged = false;
    } catch (error) {
      if (staged) {
        try { unlinkSync(temp); } catch { /* Keep the original error. */ }
      }
      restore();
      console.error(`[guestbook] Could not save ${file}: ${error.message}`);
      throw new Error('本地数据保存失败，未覆盖原文件。请检查文件或重启开发服务。');
    }
  }
  return { save, refill: () => { if (!store.size && saved.length) restore(); } };
}

export function openGuestbookStore(directory) {
  const comments = openFile(join(directory, '.comments-dev.json'), memoryFallbackStore, validLocalComment);
  const boosts = openFile(join(directory, '.boosts-dev.json'), memoryBoostsStore, validLocalBoost);
  return {
    refill() { comments.refill(); boosts.refill(); },
    saveDevStore(kind) { (kind === 'comments' ? comments : boosts).save(); },
  };
}
