// Extra Kezdőlap tiles: quick links, custom countdowns, quick note, semester progress, weekly load.
// Each tile returns { name, color, body (HTML), edit? ('links' | 'countdowns'), href?, link? }.
import * as store from '../store.js';
import * as tt from '../timetable/data.js';
import * as ex from '../timetable/exams.js';
import * as T from '../planner/tasks.js';
import { ymd } from '../calendar/cal.js';
import { esc, cap } from '../ui.js';

export async function loadExtra() {
  const [links, countdowns, note] = await Promise.all([store.get('links', []), store.get('countdowns', []), store.get('note', '')]);
  return { links, countdowns, note };
}
export const saveLinks = l => store.set('links', l);
export const saveCountdowns = l => store.set('countdowns', l);
export const saveNote = s => store.set('note', s);

/** Only web addresses; "neptun.hu" becomes "https://neptun.hu". Returns '' if it isn't one. */
export function cleanUrl(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { const x = new URL(s); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch { return ''; }
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
// a steady colour per link, from its name
const LINK_COLORS = ['#2b3bd9', '#e0643a', '#1f9d8b', '#c2399a', '#d9a21b', '#6b4fd8', '#3a8fd9', '#d6455d'];
const colorOf = s => LINK_COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % LINK_COLORS.length];

/* ---------- Gyors linkek ---------- */
export function linksTile(ctx) {
  const base = { name: 'Gyors linkek', color: 'var(--accent)', edit: 'links' };
  if (!ctx.links.length) return { ...base, body: `<p class="big">Még nincs link</p><p class="muted">Add hozzá a gyakran használt oldalaidat (Neptun, CooSpace, e-mail…), és egy kattintással megnyílnak.</p>` };
  return { ...base, body: `<div class="qlinks">${ctx.links.map(l => `
    <a class="qlink" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">
      <span class="qbadge" style="--c:${colorOf(l.name)}">${esc([...l.name.trim()][0]?.toUpperCase() || '?')}</span>
      <span class="qtext"><b>${esc(l.name)}</b><small>${esc(host(l.url))}</small></span>
    </a>`).join('')}</div>` };
}

/* ---------- Egyedi visszaszámláló ---------- */
function daysTo(c, now = Date.now()) {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const [y, m, d] = c.date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - d0) / 864e5);
}
const cdEnd = c => { const [y, m, d] = c.date.split('-').map(Number); const [h, mi] = (c.time || '23:59').split(':').map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };
function cdText(c, now = Date.now()) {
  const n = daysTo(c, now);
  if (n > 0) return n === 1 ? 'holnap' : `${n} nap`;
  if (!c.time) return 'ma';
  const min = Math.round((cdEnd(c) - now) / 60000);
  return min <= 0 ? 'most' : min < 60 ? `${min} perc` : `${Math.floor(min / 60)} óra ${min % 60} perc`;
}
export const upcomingCountdowns = (list, now = Date.now()) => list.filter(c => c.date && cdEnd(c) > now).sort((a, b) => cdEnd(a) - cdEnd(b));

export function countdownTile(ctx) {
  const base = { name: 'Visszaszámláló', color: 'var(--prio2)', edit: 'countdowns' };
  const list = upcomingCountdowns(ctx.countdowns);
  if (!list.length) return { ...base, body: `<p class="big">Nincs visszaszámláló</p><p class="muted">Bármire számolhatsz vissza: születésnap, utazás, ösztöndíj-határidő, félév vége…</p>` };
  const [first, ...rest] = list;
  const when = c => { const d = new Date(cdEnd(c)); return `${d.toLocaleDateString('hu-HU', { month: 'long', day: 'numeric' })}${c.time ? ', ' + c.time : ''}`; };
  return { ...base, body: `
    <p class="cd-big"><b>${esc(cdText(first))}</b> <span class="muted">${daysTo(first) > 1 ? 'múlva' : ''}</span></p>
    <p class="cd-name">${esc(first.name)} <span class="muted">· ${when(first)}</span></p>
    ${rest.length ? `<ul class="cd-rest">${rest.slice(0, 4).map(c => `<li><span>${esc(c.name)}</span><b>${esc(cdText(c))}</b></li>`).join('')}</ul>` : ''}` };
}

/* ---------- Gyors jegyzet ---------- */
export function noteTile(ctx, editing) {
  return { name: 'Gyors jegyzet', color: 'var(--prio3)',
    body: `<textarea class="qnote" data-note aria-label="Gyors jegyzet" placeholder="Írj ide bármit, magától mentődik…" ${editing ? 'disabled' : ''}>${esc(ctx.note)}</textarea>
      <p class="note qnote-state" aria-live="polite"></p>` };
}

/* ---------- Félév állása ---------- */
const mondayMs = t => tt.startOfWeek(t);
export function semesterTile(ctx) {
  const base = { name: 'Félév állása', color: 'var(--accent)', href: '#/orarend', link: 'Órarend' };
  const classes = ctx.tt?.classes;
  if (!classes?.length) return { ...base, body: `<p class="big">Még nincs órarend</p><p class="muted">A Neptun-órarend betöltése után itt látod, hol tartasz a félévben.</p>` };
  const now = Date.now();
  const start = classes[0].start, end = classes[classes.length - 1].end;
  const weeks = Math.round((mondayMs(end) - mondayMs(start)) / (7 * 864e5)) + 1;
  const zh = ex.upcoming(ctx.exams, 'zh', now).length, vizsga = ex.upcoming(ctx.exams, 'vizsga', now).length;
  const leftClasses = classes.filter(c => c.end > now).length;
  const extra = [leftClasses ? `${leftClasses} óra` : '', zh ? `${zh} zh` : '', vizsga ? `${vizsga} vizsga` : ''].filter(Boolean).join(' · ');
  let big, pct;
  if (now < start) { big = `Kezdés: ${Math.ceil((start - now) / 864e5)} nap múlva`; pct = 0; }
  else if (now > end) { big = 'Az órák véget értek'; pct = 100; }
  else {
    const week = Math.floor((mondayMs(now) - mondayMs(start)) / (7 * 864e5)) + 1;
    big = `${week}. hét a ${weeks}-ből`; pct = Math.round((now - start) / (end - start) * 100);
  }
  const lastExam = ex.upcoming(ctx.exams, null, now).at(-1);
  return { ...base, body: `
    <p class="big">${esc(big)}</p>
    <div class="meter" role="progressbar" aria-label="Az órarendi időszak eltelt része" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    <p class="muted">${pct}% eltelt${extra ? ` · hátravan még: ${extra}` : ''}</p>
    ${lastExam ? `<p class="note">Utolsó felvett ${lastExam.kind === 'zh' ? 'zh' : 'vizsga'}: ${new Date(ex.startOf(lastExam)).toLocaleDateString('hu-HU', { month: 'long', day: 'numeric' })}</p>` : ''}` };
}

/* ---------- Heti terhelés ---------- */
const DAY_SHORT = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'];
const DAY_LONG = ['Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap'];
export function loadTile(ctx, wide = false) {
  const base = { name: 'Heti terhelés', color: 'var(--accent)', href: '#/tervezo', link: 'Tervező' };
  const mon = tt.startOfWeek(Date.now()), todayIdx = (new Date().getDay() + 6) % 7;
  const days = Array.from({ length: 7 }, (_, i) => {
    const s = tt.addDays(mon, i), e = tt.addDays(mon, i + 1), d = ymd(s);
    const classes = (ctx.tt?.classes || []).filter(c => c.start >= s && c.start < e).length;
    const tasks = T.occurrences(ctx.tasks, d, d).length;
    const exams = ctx.exams.filter(x => x.date === d).length;
    return { i, classes, tasks, exams, total: classes + tasks + exams };
  });
  const max = Math.max(1, ...days.map(d => d.total));
  const busiest = days.reduce((a, b) => b.total > a.total ? b : a);
  const sum = days.reduce((n, d) => n + d.total, 0);
  const tip = d => [`${DAY_LONG[d.i]}:`, d.classes ? `${d.classes} óra` : '', d.tasks ? `${d.tasks} teendő` : '', d.exams ? `${d.exams} zh/vizsga` : '', d.total ? '' : 'szabad'].filter(Boolean).join(' ');
  return { ...base, body: `
    <div class="load${wide ? ' wide' : ''}" role="img" aria-label="Elfoglaltságok száma a hét napjain">
      ${days.map(d => `<div class="load-col${d.i === todayIdx ? ' today' : ''}" tabindex="0" data-tip="${esc(tip(d))}" aria-label="${esc(tip(d))}">
        <span class="load-val">${d === busiest && d.total ? d.total : ''}</span>
        <span class="load-bar${d.exams ? ' has-exam' : ''}" style="height:${d.total / max * 100}%"></span>
        <span class="load-day">${wide ? DAY_LONG[d.i] : DAY_SHORT[d.i]}${wide ? `<small>${d.total ? [d.classes ? d.classes + ' óra' : '', d.tasks ? d.tasks + ' teendő' : '', d.exams ? d.exams + ' zh' : ''].filter(Boolean).join(' · ') : 'szabad'}</small>` : ''}</span>
      </div>`).join('')}
    </div>
    <p class="muted">${sum ? `${sum} elfoglaltság a héten (óra, teendő, zh). A legzsúfoltabb: ${DAY_LONG[busiest.i].toLowerCase()}.` : 'Ezen a héten még nincs semmi beírva.'}</p>` };
}

/* ---------- editor dialogs (links, countdowns) ---------- */
export function editorHtml(kind, ctx) {
  const rows = kind === 'links'
    ? (ctx.links.length ? ctx.links : [{ name: '', url: '' }]).map(l => `
      <div class="ed-row" data-row>
        <input type="text" name="name" value="${esc(l.name)}" placeholder="Név (pl. Neptun)" maxlength="40" aria-label="Név">
        <input type="text" name="url" value="${esc(l.url)}" placeholder="Webcím (https://…)" maxlength="300" aria-label="Webcím" inputmode="url">
        <span class="ed-tools"><button type="button" class="icon" data-up aria-label="Feljebb">↑</button><button type="button" class="icon" data-del-row aria-label="Törlés">✕</button></span>
      </div>`).join('')
    : (ctx.countdowns.length ? ctx.countdowns : [{ name: '', date: '', time: '' }]).map(c => `
      <div class="ed-row cd" data-row>
        <input type="text" name="name" value="${esc(c.name)}" placeholder="Mire? (pl. Utazás)" maxlength="60" aria-label="Megnevezés">
        <input type="date" name="date" value="${c.date}" aria-label="Dátum">
        <input type="time" name="time" value="${c.time || ''}" aria-label="Időpont (nem kötelező)">
        <span class="ed-tools"><button type="button" class="icon" data-del-row aria-label="Törlés">✕</button></span>
      </div>`).join('');
  return `
    <form method="dialog" class="dlg-body ed-form" data-editor="${kind}">
      <h2>${kind === 'links' ? 'Gyors linkek' : 'Visszaszámlálók'}</h2>
      <p class="muted">${kind === 'links' ? 'A linkek új lapon nyílnak meg. A sorrendet a ↑ gombbal állíthatod.' : 'Az időpont nem kötelező. Az elmúlt visszaszámlálók maguktól eltűnnek a csempéről.'}</p>
      <div class="ed-rows">${rows}</div>
      <button type="button" class="link" data-add-row>+ ${kind === 'links' ? 'Új link' : 'Új visszaszámláló'}</button>
      <div class="row dlg-actions"><button class="btn" value="cancel" formnovalidate>Mégse</button><button class="btn primary" value="save">Mentés</button></div>
    </form>`;
}

/** Reads the editor rows. Returns { list, bad } where bad counts rows that were skipped. */
export function readEditor(form) {
  const kind = form.dataset.editor;
  let bad = 0;
  const list = [...form.querySelectorAll('[data-row]')].map((r, i) => {
    const v = n => r.querySelector(`[name="${n}"]`).value.trim();
    if (kind === 'links') {
      const name = v('name'), url = cleanUrl(v('url'));
      if (!name && !v('url')) return null;
      if (!url) { bad++; return null; }
      return { id: 'l' + i + Date.now().toString(36), name: name || host(url), url };
    }
    const name = v('name'), date = v('date');
    if (!name && !date) return null;
    if (!date) { bad++; return null; }
    return { id: 'c' + i + Date.now().toString(36), name: name || 'Visszaszámláló', date, time: v('time') };
  }).filter(Boolean);
  return { kind, list, bad };
}
