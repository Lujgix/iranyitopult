// Beérkező: turns important e-mails into zh-k / vizsgák, teendők and jegyek automatically, and keeps a log to undo them.
// Stored under 'inbox': { seen: [messageId], log: [entry], lastCheck: ms, lastError: '' }
// entry: { id, msgId, at, from, mailSubject, kind, summary, status: 'added'|'undone'|'unmatched'|'duplicate'|'info'|'done', target }
// kind 'fontos' (status 'info'): an important mail that fits no module; it can be turned into a teendő or marked as handled ('done').
import * as store from '../store.js';
import * as P from './parse.js';
import * as gmail from './gmail.js';
import * as ex from '../timetable/exams.js';
import * as T from '../planner/tasks.js';
import * as G from '../grades/grades.js';
import * as tt from '../timetable/data.js';

export const KIND_NAMES = { zh: 'Zh', vizsga: 'Vizsga', hatarido: 'Határidő', jegy: 'Jegy', fontos: 'Fontos' };
const MAX_SEEN = 3000, MAX_LOG = 300;
export const CHECK_EVERY = 15 * 60e3;

export async function loadInbox() {
  const v = await store.get('inbox', null).catch(() => null);
  return { seen: v?.seen || [], log: v?.log || [], lastCheck: v?.lastCheck || 0, lastError: v?.lastError || '' };
}
const saveInbox = v => store.set('inbox', { ...v, seen: v.seen.slice(-MAX_SEEN), log: v.log.slice(0, MAX_LOG) });

const short = d => new Date(d + 'T12:00').toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
const clean = s => s.replace(/^\s*(re|fwd?|tov[áa]bb[íi]tva)\s*:\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 80);
const sender = f => (f.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] || f).trim();

/**
 * Puts what one e-mail says into the right module. `db` holds the loaded lists and is changed in place.
 * Returns a log entry, or null if the e-mail is not about anything the app tracks.
 */
export function apply(mail, db, today = T.today()) {
  const imp = P.importance(mail);
  if (imp.score <= -2) return null;   // newsletters and ads, even if they mention "jegy" or a date
  const a = P.analyse(mail, db.subjects);
  const subj = a.subject;
  if (!a.kind) {
    // not a zh / határidő / jegy, but the app's own rules find it important: show it, the user decides what to do with it
    if (!imp.important) return null;
    const date = P.dateOf(`${mail.subject}\n${mail.body}`, mail.sentAt);
    return { id: T.newId(), msgId: mail.id, at: Date.now(), from: sender(mail.from || ''), mailSubject: mail.subject, kind: 'fontos',
      status: 'info', summary: clean(mail.subject) || '(nincs tárgy)', reasons: imp.reasons, date, time: date ? P.timeOf(mail.body) : '',
      subjectId: subj?.id || '', preview: (mail.body || '').replace(/\s+/g, ' ').trim().slice(0, 220) };
  }
  const base = { id: T.newId(), msgId: mail.id, at: Date.now(), from: sender(mail.from || ''), mailSubject: mail.subject, kind: a.kind };
  const label = subj?.name || clean(mail.subject) || KIND_NAMES[a.kind];
  const when = a.date ? `${short(a.date)}${a.time ? ' ' + a.time : ''}` : '';

  if (a.kind === 'jegy') {
    if (!subj || !a.grade) return { ...base, status: 'unmatched', summary: !subj ? 'Jegyről szól, de nem találtam meg a tárgyat' : `${subj.name}: nem találtam meg a jegyet` };
    G.syncTimetable(db.grades, db.tt);
    let sem = db.grades.semesters.find(s => s.items.some(i => i.subjectId === subj.id));
    if (!sem) {
      sem = db.grades.semesters[0];
      if (!sem) { sem = { id: G.newId(), name: G.semesterName(Date.now()), fromTimetable: null, removed: [], items: [] }; db.grades.semesters.unshift(sem); }
      sem.items.push({ id: G.newId(), subjectId: subj.id, name: subj.name, credits: null, grade: null });
    }
    const item = sem.items.find(i => i.subjectId === subj.id);
    if (item.grade === a.grade) return { ...base, status: 'duplicate', summary: `${subj.name}: ${a.grade} – már be volt írva` };
    const prev = item.grade ?? null;
    item.grade = a.grade;
    return { ...base, status: 'added', summary: `Jegy: ${subj.name} – ${a.grade}`, target: { store: 'grades', semId: sem.id, itemId: item.id, prev, value: a.grade } };
  }

  if (!a.date) return { ...base, status: 'unmatched', summary: `${KIND_NAMES[a.kind]}: ${label} – nem találtam dátumot` };
  if (a.date < today) return null;   // already over: not worth adding

  if (a.kind === 'zh' || a.kind === 'vizsga') {
    const dup = db.exams.find(x => x.kind === a.kind && x.date === a.date && (x.subjectId || '') === (subj?.id || '') && (subj || x.title === clean(mail.subject)));
    if (dup) return { ...base, status: 'duplicate', summary: `${KIND_NAMES[a.kind]}: ${label}, ${when} – már fel volt véve` };
    const x = { id: T.newId(), kind: a.kind, subjectId: subj?.id || '', title: subj ? '' : clean(mail.subject), date: a.date, time: a.time, endTime: '',
      location: '', note: `Gmailből: ${mail.subject}`, classId: '', source: mail.id };
    db.exams.push(x);
    return { ...base, status: 'added', summary: `${KIND_NAMES[a.kind]} felvéve: ${label}, ${when}`, target: { store: 'exams', id: x.id } };
  }

  // határidő → teendő in the Tervező, marked "Fontos"
  const title = clean(mail.subject) || label;
  if (db.tasks.some(t => t.title === title && t.date === a.date)) return { ...base, status: 'duplicate', summary: `Határidő: ${title}, ${when} – már fel volt véve` };
  const t = { id: T.newId(), title, prio: 1, subjectId: subj?.id || '', date: a.date, time: a.time, endTime: '', repeat: '', subtasks: [], done: false,
    note: `Gmailből: ${sender(mail.from || '')}`, source: mail.id };
  db.tasks.push(t);
  return { ...base, status: 'added', summary: `Határidő felvéve: ${title}, ${when}`, target: { store: 'tasks', id: t.id } };
}

async function loadDb() {
  const data = await tt.load();
  return { subjects: data.subjects, tt: data, exams: await ex.loadExams(), tasks: await T.loadTasks(), grades: await G.loadGrades() };
}
const saveDb = db => Promise.all([ex.saveExams(db.exams), T.saveTasks(db.tasks), G.saveGrades(db.grades)]);

let running = null;
/**
 * Fetches new mail and applies it. Needs a valid token (see gmail.connect). Returns the new log entries.
 * Only one check runs at a time.
 */
export function check() {
  return running ||= (async () => {
    const box = await loadInbox();
    try {
      const since = box.lastCheck ? box.lastCheck - 864e5 : 0;   // a day of overlap; seen IDs prevent doubles
      const seen = new Set(box.seen);
      const ids = (await gmail.listIds(since)).filter(id => !seen.has(id)).reverse();   // oldest first
      const db = await loadDb();
      const fresh = [];
      for (const id of ids) {
        const entry = apply(await gmail.message(id), db);
        box.seen.push(id);
        if (entry) fresh.push(entry);
      }
      if (fresh.some(e => e.status === 'added')) await saveDb(db);
      box.log = [...fresh.reverse(), ...box.log];
      box.lastCheck = Date.now();
      box.lastError = '';
      await saveInbox(box);
      notify(fresh.filter(e => e.status === 'added' || e.status === 'info'));
      return fresh;
    } catch (e) {
      box.lastError = e.message || String(e);
      await saveInbox(box);
      throw e;
    } finally { running = null; }
  })();
}

/** Takes back what a log entry added. */
export async function undo(entryId) {
  const box = await loadInbox();
  const e = box.log.find(x => x.id === entryId);
  if (!e || e.status !== 'added') return false;
  const tg = e.target;
  if (tg.store === 'exams') await ex.saveExams((await ex.loadExams()).filter(x => x.id !== tg.id));
  else if (tg.store === 'tasks') await T.saveTasks((await T.loadTasks()).filter(x => x.id !== tg.id));
  else if (tg.store === 'grades') {
    const g = await G.loadGrades();
    const item = g.semesters.find(s => s.id === tg.semId)?.items.find(i => i.id === tg.itemId);
    if (item && item.grade === tg.value) item.grade = tg.prev;
    await G.saveGrades(g);
  }
  e.status = e.kind === 'fontos' ? 'info' : 'undone';   // an important mail goes back to the list
  delete e.target;
  await saveInbox(box);
  return true;
}

/** Turns an important mail into a teendő in the Tervező (with its date, if the mail has one). */
export async function toTask(entryId) {
  const box = await loadInbox();
  const e = box.log.find(x => x.id === entryId);
  if (!e || e.kind !== 'fontos' || e.status !== 'info') return null;
  const tasks = await T.loadTasks();
  const t = { id: T.newId(), title: e.summary, prio: 1, subjectId: e.subjectId || '', date: e.date && e.date >= T.today() ? e.date : '',
    time: e.date ? e.time || '' : '', endTime: '', repeat: '', subtasks: [], done: false, note: `Gmailből: ${e.from}`, source: e.msgId };
  tasks.push(t);
  await T.saveTasks(tasks);
  e.status = 'added';
  e.target = { store: 'tasks', id: t.id };
  await saveInbox(box);
  return t;
}

/** Marks an important mail as handled (or back to open). */
export async function setHandled(entryId, handled = true) {
  const box = await loadInbox();
  const e = box.log.find(x => x.id === entryId);
  if (!e || e.kind !== 'fontos' || !['info', 'done'].includes(e.status)) return false;
  e.status = handled ? 'done' : 'info';
  await saveInbox(box);
  return true;
}

function notify(added) {
  if (!added.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const body = added.slice(0, 3).map(e => (e.kind === 'fontos' ? 'Fontos levél: ' : '') + e.summary).join('\n') + (added.length > 3 ? `\n+${added.length - 3} további` : '');
  try { new Notification(`Irányítópult: ${added.length} új tétel a leveleidből`, { body, icon: 'icons/icon-192.png', tag: 'ip-inbox' }); } catch {}
}

/** Checks quietly while the app is open: now if it is due, then every 15 minutes, as long as the Gmail token is valid. */
export function startAuto(onDone) {
  const tick = async () => {
    if (!gmail.token() || document.hidden) return;
    const box = await loadInbox();
    if (Date.now() - box.lastCheck < CHECK_EVERY - 30e3) return;
    try { const fresh = await check(); onDone?.(fresh); } catch { onDone?.(null); }
  };
  tick();
  const timer = setInterval(tick, 60e3);
  document.addEventListener('visibilitychange', tick);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
}
