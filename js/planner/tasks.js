// Tervező data: personal tasks/programmes, optionally tied to a subject.
// Task: { id, title, prio: 0 | 1 | 2 | null (index into settings.prio), subjectId, date: 'YYYY-MM-DD' | '',
//         time: 'HH:MM' | '', endTime, repeat: '' | 'daily' | 'weekly', subtasks: [{ id, text, done }],
//         done (one-off tasks), doneDates: ['YYYY-MM-DD'] (repeating tasks: which occurrences are done), createdAt }
import * as store from '../store.js';
import { ymd } from '../calendar/cal.js';

export const REPEATS = { '': 'Nem ismétlődik', daily: 'Naponta', weekly: 'Hetente' };

export const loadTasks = () => store.get('tasks', []).catch(() => []);
export const saveTasks = list => store.set('tasks', list);
export const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const parse = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd); };
export const addDaysYmd = (d, n) => { const x = parse(d); x.setDate(x.getDate() + n); return ymd(x); };
export const today = () => ymd(Date.now());

/** Does a task have an occurrence on day `d` ('YYYY-MM-DD')? */
export function occursOn(t, d) {
  if (!t.date) return false;
  if (!t.repeat) return t.date === d;
  if (d < t.date) return false;
  if (t.repeat === 'daily') return true;
  return parse(d).getDay() === parse(t.date).getDay();     // weekly: same weekday
}

/** Is the task (or its occurrence on day d) done? */
export const isDone = (t, d) => t.repeat ? (t.doneDates || []).includes(d) : !!t.done;

/** The occurrence a repeating task is "at" now: the earliest undone one from its start (catching up at most to today). */
export function currentDate(t, now = today()) {
  if (!t.repeat || !t.date) return t.date;
  // the oldest missed occurrence within the last 7 days counts as overdue; otherwise today's or the next one
  let d = t.date > addDaysYmd(now, -7) ? t.date : addDaysYmd(now, -7);
  for (let i = 0; i < 400; i++, d = addDaysYmd(d, 1)) {
    if (occursOn(t, d) && !isDone(t, d)) return d;
  }
  return '';
}

/** Mark done/undone: the whole task, or (repeating) the occurrence on day d. */
export function setDone(t, done, d) {
  if (!t.repeat) return { ...t, done };
  const set = new Set(t.doneDates || []);
  if (done) set.add(d); else set.delete(d);
  // keep the list short: occurrences older than 60 days don't matter any more
  const cut = addDaysYmd(today(), -60);
  // the next occurrence starts with its checklist unticked
  const subtasks = done ? (t.subtasks || []).map(s => ({ ...s, done: false })) : t.subtasks;
  return { ...t, subtasks, doneDates: [...set].filter(x => x >= cut).sort() };
}

/** Occurrences in a date range [from, to] (inclusive), as { t, date, done }. */
export function occurrences(list, from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDaysYmd(d, 1)) {
    for (const t of list) if (occursOn(t, d)) out.push({ t, date: d, done: isDone(t, d) });
  }
  return out;
}

export const sortKey = (t, d) => `${d || '9999-99-99'} ${t.time || '99:99'} ${t.prio ?? 9} ${t.title}`;
export const subtaskInfo = t => t.subtasks?.length ? `${t.subtasks.filter(s => s.done).length}/${t.subtasks.length}` : '';
