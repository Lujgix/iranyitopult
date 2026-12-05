// File access for the Könyvtár — the ONLY place that touches the computer's files.
// Today it uses the browser's File System Access API (Edge/Chrome). When the app becomes a
// Windows program (Tauri), only this file needs a new implementation with the same functions.

const DB = 'iranyitopult-konyvtar';
let dbp;
function db() {
  return dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('idx'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function op(storeName, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(storeName, mode);
    const req = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
// Small key–value helpers, also used for the search-index cache (kept out of backups: it can be rebuilt).
export const metaGet = k => op('meta', 'readonly', s => s.get(k)).catch(() => undefined);
export const metaSet = (k, v) => op('meta', 'readwrite', s => s.put(v, k)).catch(() => {});
export const idxGet = k => op('idx', 'readonly', s => s.get(k)).catch(() => undefined);
export const idxPut = (k, v) => op('idx', 'readwrite', s => s.put(v, k)).catch(() => {});
export const idxClear = () => op('idx', 'readwrite', s => s.clear()).catch(() => {});

// Two ways to read a folder:
//  'live'     — Edge/Chrome: the folder is remembered and re-read any time (new files show up by themselves)
//  'snapshot' — Brave, Firefox and others: the classic folder picker hands over the files once;
//               to see new files the folder is picked again (Frissítés does that)
export const mode = 'showDirectoryPicker' in window ? 'live'
  : ('webkitdirectory' in document.createElement('input') ? 'snapshot' : 'none');
export const supported = () => mode !== 'none';

/** Let the user pick the library folder (must be called from a click). */
export async function pickRoot() {
  if (mode === 'snapshot') return pickSnapshot();
  const handle = await window.showDirectoryPicker({ id: 'tananyag', mode: 'read' });
  await metaSet('root', handle);
  return handle;
}

function pickSnapshot() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.multiple = true;
    input.addEventListener('change', () => {
      const items = [...input.files].map(f => ({ path: f.webkitRelativePath, file: f }));
      if (!items.length) { reject(Object.assign(new Error('empty'), { name: 'AbortError' })); return; }
      resolve(snapshotRoot(items));
    });
    input.addEventListener('cancel', () => reject(Object.assign(new Error('cancel'), { name: 'AbortError' })));
    input.click();
  });
}

/** Builds folder objects that behave like the live ones, from [{ path: 'Root/a/b.txt', file }]. */
export function snapshotRoot(items) {
  const dir = name => ({
    kind: 'directory', name, children: new Map(), snapshot: true,
    async *entries() { yield* this.children; },
    async queryPermission() { return 'granted'; }
  });
  const root = dir(items[0]?.path.split('/')[0] || 'Mappa');
  for (const { path, file } of items) {
    const parts = path.split('/').slice(1);
    let d = root;
    for (const p of parts.slice(0, -1)) {
      if (!d.children.has(p)) d.children.set(p, dir(p));
      d = d.children.get(p);
    }
    const name = parts.at(-1);
    d.children.set(name, { kind: 'file', name, getFile: async () => file });
  }
  return root;
}

export const savedRoot = () => (mode === 'live' ? metaGet('root') : Promise.resolve(null));
export const forgetRoot = () => metaSet('root', null);

/** 'granted' | 'prompt' | 'denied'. With ask=true it may show the browser's permission question
 *  (only allowed right after a click). */
export async function permission(handle, ask = false) {
  const opts = { mode: 'read' };
  let st = await handle.queryPermission?.(opts) ?? 'granted';
  if (st === 'prompt' && ask) st = await handle.requestPermission(opts);
  return st;
}

const skip = n => /^(\.|~\$)/.test(n) || /^(desktop\.ini|thumbs\.db)$/i.test(n);

/** Entries of a folder: [{ name, dir: boolean, handle }] */
export async function list(dirHandle) {
  const out = [];
  try {
    for await (const [name, h] of dirHandle.entries()) {
      if (!skip(name)) out.push({ name, dir: h.kind === 'directory', handle: h });
    }
  } catch { return null; }
  return out;
}

/** The File object (size, lastModified, contents) of a file entry. */
export const fileOf = handle => handle.getFile();

/** Open a file for viewing. In the browser this can only show what the browser itself can display. */
export async function openInBrowser(handle) {
  const file = await handle.getFile();
  const url = URL.createObjectURL(file);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Whether "open in its own program" and "show in folder" exist (only in the future Windows app). */
export const canOpenNative = false;
