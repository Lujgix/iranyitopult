// Timetable data: turns imported calendar events into classes grouped by subject, and answers
// "what's now / what's next". Stored in the app's local storage, so it is part of the backup file.
import * as store from '../store.js';

export const SUBJECT_COLORS = ['#2b3bd9', '#e0643a', '#1f9d8b', '#c2399a', '#d9a21b', '#6b4fd8', '#3a8fd9', '#7a8a2e', '#d6455d', '#0f8fa8'];

const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Class-type words, matched as whole words (accent-safe: boundaries are spaces/punctuation, not \b).
const W = w => new RegExp(`(^|[\\s,;:()\\[\\]/–-])(${w})(?=$|[\\s,;:()\\[\\]/–-])`, 'i');
const TYPES = [
  [W('előadás|elmélet|ea\\.?'), 'Előadás'],
  [W('gyakorlat|gyak\\.?|gy\\.?'), 'Gyakorlat'],
  [W('laboratórium|labor'), 'Labor'],
  [W('szeminárium|szem\\.?'), 'Szeminárium'],
  [W('konzultáció'), 'Konzultáció']
];

/** "Analízis I. előadás (MBNXK111E)" -> { name: 'Analízis I.', type: 'Előadás', code: 'MBNXK111E' } */
export function splitTitle(title) {
  let name = ` ${title} `;
  let code = '';
  name = name.replace(/\(([^)]*)\)/g, (m, inner) => {
    const t = inner.trim();
    if (!code && /^[A-Z0-9_.-]{5,}$/i.test(t) && /\d/.test(t)) { code = t; return ' '; }
    return m;   // keep other bracketed text for type detection below
  });
  const bare = name.match(/(?<![\p{L}\d])(?=[A-Z0-9_-]*\d)[A-Z][A-Z0-9_-]{5,}(?![\p{L}\d])/u);
  if (!code && bare) { code = bare[0]; name = name.replace(bare[0], ' '); }
  let type = '';
  for (const [re, label] of TYPES) {
    if (re.test(name)) { type = label; name = name.replace(re, '$1 '); break; }
  }
  name = name.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ')
    .replace(/^[\s,:;–-]+|[\s,:;–-]+$/g, '').trim() || title.trim();
  return { name, type, code };
}

// Neptun also exports "Szünnap" and similar entries: those are days without teaching, not subjects.
const OFF_RE = /szunnap|szunet|munkaszuneti|unnepnap|nincs oktatas|oktatasmentes|rektori nap|dekani nap/;
export const isOffDay = title => OFF_RE.test(norm(title));

const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Every calendar day an entry covers, as { date: 'YYYY-MM-DD', name } */
function offDaysOf(entries) {
  const out = new Map();
  for (const e of entries) {
    const d = new Date(e.start); d.setHours(0, 0, 0, 0);
    const last = Math.max(e.start, (e.end || e.start) - 1);
    for (let i = 0; d.getTime() <= last && i < 60; i++, d.setDate(d.getDate() + 1)) {
      const key = ymd(d);
      if (!out.has(key)) out.set(key, { date: key, name: (e.title || 'Szünnap').trim() });
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Builds classes and the subject list from parsed events. Keeps colours of subjects already known. */
export function buildImport(allEvents, oldSubjects = []) {
  const known = new Map(oldSubjects.map(s => [s.id, s]));
  const subjects = new Map();
  const events = allEvents.filter(e => !isOffDay(e.title));
  const offDays = offDaysOf(allEvents.filter(e => isOffDay(e.title)));
  const classes = events.map((e, i) => {
    const { name, type, code } = splitTitle(e.title);
    const id = norm(name);
    if (!subjects.has(id)) {
      const old = known.get(id);
      subjects.set(id, { id, name: old?.name || name, code: code || old?.code || '', color: old?.color || '' });
    }
    return { id: `c${i}`, subjectId: id, title: e.title, type, code, start: e.start, end: e.end, location: e.location, description: e.description };
  });
  // colours for new subjects: first unused from the palette
  const used = new Set([...subjects.values()].map(s => s.color).filter(Boolean));
  let k = 0;
  for (const s of subjects.values()) {
    if (s.color) continue;
    while (used.has(SUBJECT_COLORS[k % SUBJECT_COLORS.length]) && k < SUBJECT_COLORS.length) k++;
    s.color = SUBJECT_COLORS[k % SUBJECT_COLORS.length];
    used.add(s.color);
    k++;
  }
  const list = [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name, 'hu'));
  return { classes, subjects: list, offDays };
}

export async function load() {
  let [tt, subjects] = await Promise.all([store.get('timetable', null), store.get('subjects', [])]);
  // Timetables imported before "Szünnap" entries were recognised: move them out of the classes once.
  if (tt?.classes?.some(c => isOffDay(c.title))) {
    const off = tt.classes.filter(c => isOffDay(c.title));
    tt = { ...tt, classes: tt.classes.filter(c => !isOffDay(c.title)), offDays: offDaysOf([...(tt.offDays || []).map(o => ({ title: o.name, start: new Date(o.date + 'T12:00').getTime() })), ...off]) };
    const used = new Set(tt.classes.map(c => c.subjectId));
    subjects = subjects.filter(s => used.has(s.id) || !isOffDay(s.name));
    await store.set('timetable', tt);
    await store.set('subjects', subjects);
  }
  return { tt, subjects, byId: new Map(subjects.map(s => [s.id, s])) };
}

export async function save(fileName, classes, subjects, offDays = []) {
  await store.set('timetable', { fileName, importedAt: Date.now(), classes, offDays });
  await store.set('subjects', subjects);
}

export async function clear() {
  await store.set('timetable', null);
}

/** { now: class | null, next: class | null } */
export function nowAndNext(classes, t = Date.now()) {
  const now = classes.find(c => c.start <= t && t < c.end) || null;
  const next = classes.find(c => c.start > t) || null;
  return { now, next };
}

/* ---------- time helpers ---------- */
export const startOfWeek = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
export const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
export const hm = t => new Date(t).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' });
export function until(t, from = Date.now()) {
  const min = Math.max(0, Math.round((t - from) / 60000));
  if (min < 60) return `${min} perc múlva`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 24) return `${h} óra${m ? ` ${m} perc` : ''} múlva`;
  const d = Math.round(h / 24);
  return d === 1 ? 'holnap' : `${d} nap múlva`;
}
