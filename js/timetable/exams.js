// Zh-k and vizsgák, entered by hand.
// Item: { id, kind: 'zh' | 'vizsga', subjectId, title, date: 'YYYY-MM-DD', time: 'HH:MM' | '', endTime, location, note }
import * as store from '../store.js';

export const KINDS = { zh: 'Zh', vizsga: 'Vizsga' };

export const loadExams = () => store.get('exams', []).catch(() => []);
export const saveExams = list => store.set('exams', list);

/** Start time in ms (local). Without a time of day it counts as the start of that day. */
export function startOf(x) {
  const [y, m, d] = x.date.split('-').map(Number);
  const [h, min] = (x.time || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
}
/** The moment it is over: end time, or start + 2 h, or the end of the day if there is no time. */
export function endOf(x) {
  if (!x.time) { const [y, m, d] = x.date.split('-').map(Number); return new Date(y, m - 1, d + 1).getTime(); }
  if (x.endTime && x.endTime > x.time) return startOf({ date: x.date, time: x.endTime });
  return startOf(x) + 2 * 36e5;
}

export const sorted = list => [...list].sort((a, b) => startOf(a) - startOf(b));
export const upcoming = (list, kind, t = Date.now()) => sorted(list).filter(x => (!kind || x.kind === kind) && endOf(x) > t);
export const past = (list, t = Date.now()) => sorted(list).filter(x => endOf(x) <= t).reverse();

/** Display name: "Analízis I. · 1. zh", or whichever of the two exists. */
export function nameOf(x, byId) {
  const sub = byId.get(x.subjectId)?.name;
  return [sub, x.title].filter(Boolean).join(' · ') || KINDS[x.kind];
}

/** Countdown in calendar days: "ma 10:00, 3 óra múlva", "holnap 8:00", "5 nap múlva", "3 hét múlva". */
export function countdown(x, t = Date.now()) {
  const s = startOf(x);
  const day0 = new Date(t); day0.setHours(0, 0, 0, 0);
  const [y, m, d] = x.date.split('-').map(Number);
  const days = Math.round((new Date(y, m - 1, d) - day0) / 864e5);
  const at = x.time ? ` ${x.time}` : '';
  if (days <= 0) {
    if (!x.time) return 'ma';
    if (s <= t) return 'most zajlik';
    const min = Math.round((s - t) / 60000);
    return `ma${at}, ${min < 60 ? `${min} perc` : `${Math.floor(min / 60)} óra${min % 60 ? ` ${min % 60} perc` : ''}`} múlva`;
  }
  if (days === 1) return `holnap${at}`;
  if (days < 14) return `${days} nap múlva`;
  return `${days} nap múlva (${Math.floor(days / 7)} hét)`;
}
export const daysLeft = (x, t = Date.now()) => {
  const day0 = new Date(t); day0.setHours(0, 0, 0, 0);
  const [y, m, d] = x.date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - day0) / 864e5);
};
