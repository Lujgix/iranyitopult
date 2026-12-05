// Könyvtár logic: reads the chosen folder (semesters › subjects › files), keeps a search index,
// and notices new or changed files on rescans. Lives for the whole session, so switching tabs is instant.
import * as fsx from './fsaccess.js';
import { extract, TEXT_EXT } from './extract.js';

export { TEXT_EXT };
export const KINDS = {
  pres: ['Prezentáció', '#e0643a'], task: ['Feladatsor', '#c2399a'], pdf: ['PDF', '#2b3bd9'], doc: ['Dokumentum', '#3a8fd9'],
  sheet: ['Táblázat', '#1f9d8b'], note: ['Jegyzet', '#6b4fd8'], img: ['Kép', '#d9a21b'], other: ['Egyéb', '#7a8a2e']
};
const EXT = {
  ppt: 'pres', pptx: 'pres', odp: 'pres', key: 'pres', pps: 'pres', ppsx: 'pres', pdf: 'pdf',
  doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc', xls: 'sheet', xlsx: 'sheet', ods: 'sheet', csv: 'sheet',
  txt: 'note', md: 'note', png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img'
};
const TASK = /feladat|\bzh\b|zh[0-9_ -]|gyakorl|hazi|vizsga|teszt|exercise|homework|quiz|megold|tetel/;
export const COLORS = ['#2b3bd9', '#e0643a', '#1f9d8b', '#c2399a', '#d9a21b', '#6b4fd8', '#3a8fd9', '#7a8a2e'];
const SEMRE = /(19|20)\d\d|felev|osz\b|tavasz|semester|^\d{1,2}\.?\s*(felev|sem)?$/;

export const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const nat = (a, b) => a.name.localeCompare(b.name, 'hu', { numeric: true, sensitivity: 'base' });
const hashC = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const extOf = n => (n.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
const kindOf = (name, ext) => (TASK.test(norm(name)) && EXT[ext] !== 'img' ? 'task' : (EXT[ext] || 'other'));

export const accessMode = fsx.mode;   // 'live' | 'snapshot' | 'none'

export const state = {
  root: null, rootName: '',
  status: 'loading',          // loading | unsupported | none | nopermission | scanning | ready | error
  tree: [], flat: false, files: [],
  index: new Map(),            // path -> parts (with normalised text)
  idx: { done: 0, total: 0, run: 0 },
  lastScan: 0, scanning: false
};

const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (what, info) => listeners.forEach(fn => fn(what, info));

/* ---------- folder choice and permission ---------- */
export async function init() {
  if (state.status !== 'loading') return;
  if (!fsx.supported()) { state.status = 'unsupported'; return; }
  const h = await fsx.savedRoot();
  if (!h) { state.status = 'none'; return; }
  state.root = h; state.rootName = h.name;
  state.status = (await fsx.permission(h)) === 'granted' ? 'scanning' : 'nopermission';
  if (state.status === 'scanning') scan();
}

// Must be called from a click (the browser shows its folder dialog).
export async function choose() {
  const h = await fsx.pickRoot();
  return useRoot(h);
}
// Also used by the self-test with an in-browser folder.
export function useRoot(h) {
  const same = state.rootName === h.name;
  state.root = h; state.rootName = h.name;
  // the same folder picked again (snapshot mode refresh) keeps the old list, so new files can be announced
  if (!same) { state.index.clear(); state.files = []; state.tree = []; }
  return scan({ quiet: same && state.status === 'ready' });
}

export async function grant() {
  if ((await fsx.permission(state.root, true)) === 'granted') return scan();
  state.status = 'nopermission'; emit('status');
}

export async function forget() {
  await fsx.forgetRoot();
  Object.assign(state, { root: null, rootName: '', status: 'none', tree: [], files: [], lastScan: 0 });
  state.index.clear();
  emit('tree', { added: [] });
}

/* ---------- scanning ---------- */
const entry = (e, rel) => { const ext = extOf(e.name); return { name: e.name, handle: e.handle, rel, ext, kind: kindOf(e.name, ext), size: 0, mtime: 0 }; };

async function walk(dir, rel, depth, out) {
  const es = await fsx.list(dir);
  if (!es) return;
  for (const e of es.sort(nat)) {
    if (e.dir && depth < 5) await walk(e.handle, rel ? `${rel} › ${e.name}` : e.name, depth + 1, out);
    else if (!e.dir) out.push(entry(e, rel));
  }
}

async function subjectsOf(entries) {
  const subjects = [];
  for (const s of entries.filter(x => x.dir).sort(nat)) {
    const files = [];
    await walk(s.handle, '', 0, files);
    subjects.push({ name: s.name, color: hashC(s.name), files });
  }
  const loose = entries.filter(x => !x.dir).sort(nat).map(e => entry(e, ''));
  if (loose.length) subjects.push({ name: 'Egyéb fájlok', color: '#7a8a2e', files: loose, loose: true });
  return subjects;
}

/** Re-read the folder. quiet=true keeps the current view on screen while it runs. */
export async function scan({ quiet = false } = {}) {
  if (state.scanning || !state.root) return;
  state.scanning = true;
  if (!quiet) { state.status = 'scanning'; emit('status'); }
  try {
    const es = await fsx.list(state.root);
    if (!es) {
      state.status = (await fsx.permission(state.root)) === 'granted' ? 'error' : 'nopermission';
      emit('status');
      return;
    }
    const dirs = es.filter(e => e.dir).sort(nat);
    const flat = !dirs.some(d => SEMRE.test(norm(d.name)));
    const tree = [];
    if (flat) tree.push({ name: state.rootName || 'Tárgyaim', subjects: await subjectsOf(es) });
    else for (const d of dirs) tree.push({ name: d.name, subjects: await subjectsOf((await fsx.list(d.handle)) || []) });

    const files = tree.flatMap(s => s.subjects.flatMap(x => x.files.map(f => Object.assign(f, {
      sem: s.name, sub: x.name, path: [s.name, x.name, f.rel, f.name].filter(Boolean).join('/')
    }))));
    for (let i = 0; i < files.length; i += 24) {
      await Promise.all(files.slice(i, i + 24).map(async f => {
        try { const file = await fsx.fileOf(f.handle); f.size = file.size; f.mtime = file.lastModified; } catch {}
      }));
    }
    files.forEach((f, i) => { f.i = i; });

    const before = new Set(state.files.map(f => f.path));
    const added = state.files.length ? files.filter(f => !before.has(f.path)) : [];
    const keep = new Set(files.map(f => `${f.path}|${f.size}|${f.mtime}`));
    for (const f of state.files) if (!keep.has(`${f.path}|${f.size}|${f.mtime}`)) state.index.delete(f.path);

    Object.assign(state, { tree, flat, files, status: 'ready', lastScan: Date.now() });
    emit('tree', { added });
    runIndex();
    return added;
  } catch (err) {
    console.warn(err);
    state.status = 'error';
    emit('status');
  } finally {
    state.scanning = false;
  }
}

/* ---------- search index ---------- */
export async function partsOf(f) {
  if (state.index.has(f.path)) return state.index.get(f.path);
  const key = `${state.rootName}/${f.path}`, sig = `${f.size}-${f.mtime}`;
  const cached = await fsx.idxGet(key);
  if (cached && cached.sig === sig) { state.index.set(f.path, cached.parts); return cached.parts; }
  let parts;
  try { parts = await extract(await fsx.fileOf(f.handle), f.ext); } catch (e) { console.warn(f.name, e); parts = null; }
  if (parts) {
    parts.forEach(p => { p.n = norm(p.text); });
    state.index.set(f.path, parts);
    fsx.idxPut(key, { sig, parts });
  }
  return parts;
}

async function runIndex() {
  const run = ++state.idx.run;
  const todo = state.files.filter(f => TEXT_EXT.has(f.ext));
  state.idx.total = todo.length;
  state.idx.done = 0;
  let last = 0;
  for (const f of todo) {
    if (run !== state.idx.run) return;
    await partsOf(f);
    state.idx.done++;
    if (Date.now() - last > 400) { last = Date.now(); emit('index'); }
  }
  emit('index');
}

export function search(q) {
  const t = norm(q), res = [];
  for (const f of state.files) {
    const nameHit = norm(f.name).includes(t) || norm(f.sub).includes(t);
    const hits = [];
    for (const p of state.index.get(f.path) || []) {
      const i = p.n.indexOf(t);
      if (i >= 0) { let c = 0, j = i; while (j >= 0 && c < 99) { c++; j = p.n.indexOf(t, j + t.length); } hits.push({ p, i, c }); }
    }
    if (nameHit || hits.length) res.push({ f, nameHit, hits, score: (nameHit ? 1000 : 0) + hits.reduce((a, h) => a + h.c, 0) });
  }
  return res.sort((a, b) => b.score - a.score);
}
