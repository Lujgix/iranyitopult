// Kreditek és jegyek: semesters with subjects, credits and grades, plus the usual Hungarian averages.
// Stored under 'grades': { dismissed: [timetable semester names deleted by the user], semesters: [{ id, name, fromTimetable, removed: [subjectId], items: [{ id, subjectId, name, credits, grade }] }] }
// grade: null (no result yet), 1–5, or 'T' (completed without a grade, e.g. a criterion subject).
import * as store from '../store.js';

export const GRADES = [
  { v: 5, label: '5 – jeles' }, { v: 4, label: '4 – jó' }, { v: 3, label: '3 – közepes' },
  { v: 2, label: '2 – elégséges' }, { v: 1, label: '1 – elégtelen' }, { v: 'T', label: 'Teljesítve (jegy nélkül)' }
];

export const newId = () => Math.random().toString(36).slice(2, 10);

export async function loadGrades() {
  const g = await store.get('grades', null);
  return { semesters: Array.isArray(g?.semesters) ? g.semesters : [], dismissed: Array.isArray(g?.dismissed) ? g.dismissed : [] };
}
export const saveGrades = g => store.set('grades', structuredClone(g));

/** Semester name from a date: autumn from August, spring otherwise, e.g. "2026/27 ősz". */
export function semesterName(t) {
  const d = new Date(t), y = d.getFullYear(), m = d.getMonth();
  const autumn = m >= 7;
  const from = autumn ? y : y - 1;
  return `${from}/${String((from + 1) % 100).padStart(2, '0')} ${autumn ? 'ősz' : 'tavasz'}`;
}

/**
 * Makes sure the semester of the imported timetable exists and lists its subjects.
 * New subjects are added with no credits; subjects the user removed stay removed. Returns true if changed.
 */
export function syncTimetable(g, data) {
  const classes = data.tt?.classes;
  if (!classes?.length || !data.subjects?.length) return false;
  const name = semesterName(classes[0].start);
  if (g.dismissed.includes(name)) return false;
  let sem = g.semesters.find(s => s.fromTimetable === name);
  let changed = false;
  if (!sem) {
    sem = { id: newId(), name, fromTimetable: name, removed: [], items: [] };
    g.semesters.unshift(sem);
    changed = true;
  }
  const have = new Set(sem.items.map(i => i.subjectId).filter(Boolean));
  for (const s of data.subjects) {
    if (have.has(s.id) || sem.removed.includes(s.id)) continue;
    sem.items.push({ id: newId(), subjectId: s.id, name: s.name, credits: null, grade: null });
    changed = true;
  }
  return changed;
}

const num = g => typeof g === 'number';
const passed = i => i.grade === 'T' || (num(i.grade) && i.grade >= 2);
const cr = i => Math.max(0, Number(i.credits) || 0);

/**
 * Averages for a list of items (one semester, or all of them).
 * - súlyozott átlag: Σ(kredit × jegy) / Σ kredit, over subjects passed with a grade
 * - kreditindex: Σ(kredit × jegy) of passed subjects / 30 (per semester: over several semesters, / 30 × their number)
 * - korrigált kreditindex: kreditindex × teljesített kredit / felvett kredit (felvett = subjects that already have a result)
 */
export function stats(items, semesters = 1) {
  let taken = 0, done = 0, weighted = 0, weightedCr = 0, pending = 0, pendingCr = 0, judged = 0;
  for (const i of items) {
    const c = cr(i);
    taken += c;
    if (i.grade === null || i.grade === undefined || i.grade === '') { pending++; pendingCr += c; continue; }
    judged += c;
    if (passed(i)) done += c;
    if (num(i.grade) && i.grade >= 2) { weighted += c * i.grade; weightedCr += c; }
  }
  const avg = weightedCr ? weighted / weightedCr : null;
  const ki = judged ? weighted / (30 * Math.max(1, semesters)) : null;
  const kki = judged && ki !== null ? ki * done / judged : null;
  return { taken, done, avg, ki, kki, pending, pendingCr, missingCredits: items.filter(i => !cr(i)).length };
}

export const fmt = (n, d = 2) => n === null || n === undefined ? '–' : n.toLocaleString('hu-HU', { minimumFractionDigits: d, maximumFractionDigits: d });
