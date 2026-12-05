// Local storage for all app data: one IndexedDB key–value store on this computer.
const DB_NAME = 'iranyitopult';
const STORE = 'kv';
let dbPromise;

function db() {
  return dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, work) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const result = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function get(key, fallback) {
  let req;
  await run('readonly', s => { req = s.get(key); });
  return req.result === undefined ? fallback : req.result;
}

export function set(key, value) {
  return run('readwrite', s => { s.put(value, key); });
}

export async function all() {
  const out = {};
  await run('readonly', s => {
    s.openCursor().onsuccess = e => {
      const c = e.target.result;
      if (c) { out[c.key] = c.value; c.continue(); }
    };
  });
  return out;
}

export function replaceAll(data) {
  return run('readwrite', s => {
    s.clear();
    for (const [k, v] of Object.entries(data)) s.put(v, k);
  });
}

// Ask the browser not to clear our data when disk space runs low.
export function askPersistent() {
  return navigator.storage?.persist?.().catch(() => false);
}

/* ---------- backup to / restore from a file ---------- */
const BACKUP_APP = 'iranyitopult';

export async function exportBackup() {
  const payload = { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), data: await all() };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  a.href = URL.createObjectURL(blob);
  a.download = `iranyitopult-mentes-${stamp}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readBackup(file) {
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch { throw new Error('Ez nem olvasható mentésfájl.'); }
  if (!parsed || parsed.app !== BACKUP_APP || typeof parsed.data !== 'object') {
    throw new Error('Ez a fájl nem az Irányítópult mentése.');
  }
  return parsed;
}
