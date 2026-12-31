import { validateLabWork, validateLabWorkInput, type LabWork, type LabWorkInput, type LabWorkSummary } from './lab-studio-data';

const DATABASE = 'shijianus-lab-library';
const STORE = 'works';
const MAX_WORKS = 48;

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('当前浏览器无法保存作品，请下载 JSON 草稿保管。')); return; }
    let blocked = false;
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(new Error('无法打开本机作品库，请下载 JSON 草稿保管。'));
    request.onblocked = () => { blocked = true; reject(new Error('作品库正在被其他页面更新，请稍后重试。')); };
  });
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, result: (value: T) => void, fail: (message: string) => void) => void): Promise<T> {
  const database = await openLibrary();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      let result: T;
      let failure = '';
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(new Error(failure || '本机保存未完成，浏览器存储可能已满。请下载 JSON 草稿保管。'));
      tx.onabort = () => reject(new Error(failure || '本机操作已取消，请重试或下载 JSON 草稿。'));
      try { run(tx.objectStore(STORE), value => { result = value; }, message => { failure = message; tx.abort(); }); }
      catch (error) { tx.abort(); reject(error); }
    });
  } finally { database.close(); }
}

export async function listLocalStudioWorks(): Promise<LabWorkSummary[]> {
  return transaction('readonly', (store, result) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const works: LabWorkSummary[] = [];
      for (const entry of request.result) {
        const checked = validateLabWork(entry);
        if (checked.ok) {
          const { payload: _payload, ...summary } = checked.data;
          works.push(summary);
        }
      }
      result(works.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    };
  });
}

export async function readLocalStudioWork(id: string): Promise<LabWork> {
  return transaction('readonly', (store, result, fail) => {
    const request = store.get(id);
    request.onsuccess = () => {
      const checked = validateLabWork(request.result);
      if (checked.ok) result(checked.data);
      else fail('当前浏览器中找不到这件作品。请回到我的作品，或导入之前导出的作品文件。');
    };
  });
}

export async function saveLocalStudioWork(input: LabWorkInput): Promise<LabWorkSummary> {
  const checked = validateLabWorkInput(input);
  if (checked.ok === false) throw new Error(checked.error);
  const work: LabWork = { ...checked.data, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  return transaction('readwrite', (store, result, fail) => {
    const count = store.count();
    count.onsuccess = () => {
      if (count.result >= MAX_WORKS) { fail('本机展厅已保存 48 件作品，请先导出备份；当前草稿仍保留。'); return; }
      store.add(work);
      const { payload: _payload, ...summary } = work;
      result(summary);
    };
  });
}

export async function deleteLocalStudioWork(id: string): Promise<void> {
  return transaction('readwrite', (store, result) => {
    store.delete(id).onsuccess = () => result(undefined);
  });
}

/** Save an explicit, portable work record (including an embedded GLB) to a JSON backup. */
export function downloadStudioWork(input: LabWorkInput): void {
  const checked = validateLabWorkInput(input);
  if (checked.ok === false) throw new Error(checked.error);
  const url = URL.createObjectURL(new Blob([JSON.stringify(checked.data, null, 2)], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  const name = checked.data.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '').slice(0, 72) || 'shijianus-lab-work';
  link.href = url;
  link.download = `${name}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
