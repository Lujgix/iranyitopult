// Kezdőlap: the one-screen overview. Its tiles can be reordered and hidden ("Elrendezés").
import { cap, esc, toast } from '../ui.js';
import * as tt from '../timetable/data.js';
import { holidayOn } from '../calendar/cal.js';
import * as ex from '../timetable/exams.js';
import * as T from '../planner/tasks.js';
import * as X from './tiles-extra.js';
import * as G from '../grades/grades.js';
import * as I from '../inbox/inbox.js';
import { account as gmailAccount } from '../inbox/gmail.js';
import { debounce } from '../ui.js';

// "Következő óra": what's on now, or the next class, from the imported timetable.
function classTile(ctx) {
  const base = { name: 'Következő óra', color: 'var(--accent)', href: '#/orarend', link: 'Órarend' };
  const classes = ctx.tt?.classes;
  if (!classes?.length) return { ...base, big: 'Még nincs órarend', text: 'Importáld a Neptunból letöltött naptárfájlt.' };
  const { now, next } = tt.nowAndNext(classes);
  const name = c => ctx.byId.get(c.subjectId)?.name || c.title;
  const color = c => ctx.byId.get(c.subjectId)?.color || 'var(--accent)';
  const where = c => [c.type, c.location].filter(Boolean).join(' · ');
  if (now) {
    const left = Math.round((now.end - Date.now()) / 60000);
    return { ...base, name: 'Most zajlik', color: color(now), big: name(now),
      text: `${tt.hm(now.start)}–${tt.hm(now.end)}, még ${left} perc${where(now) ? ' · ' + where(now) : ''}${next ? `. Utána: ${name(next)} (${tt.hm(next.start)})` : ''}` };
  }
  if (!next) return { ...base, big: 'Nincs több óra', text: 'Ebben a félévben nincs több óra az órarendben.' };
  const sameDay = new Date(next.start).toDateString() === new Date().toDateString();
  const when = sameDay ? `ma ${tt.hm(next.start)}` : `${new Date(next.start).toLocaleDateString('hu-HU', { weekday: 'long' })} ${tt.hm(next.start)}`;
  return { ...base, color: color(next), big: name(next), text: `${cap(when)}, ${tt.until(next.start)}${where(next) ? ' · ' + where(next) : ''}` };
}

// "Következő zh" / "Következő vizsga": the nearest one with a countdown.
function examTile(kind, ctx) {
  const label = kind === 'zh' ? 'zh' : 'vizsga';
  const base = { name: `Következő ${label}`, color: kind === 'zh' ? 'var(--prio1)' : 'var(--prio2)', href: '#/orarend' };
  const list = ex.upcoming(ctx.exams, kind);
  if (!list.length) return { ...base, big: `Nincs felvett ${label}`, text: `Vedd fel az Órarend oldalon, és itt látod, mennyi idő van még hátra.`, link: `${ex.KINDS[kind]} felvétele`, newExam: kind };
  const x = list[0], sub = ctx.byId.get(x.subjectId);
  const left = ex.daysLeft(x);
  const more = list.length > 1 ? ` · utána még ${list.length - 1} ${label}` : '';
  const d = new Date(ex.startOf(x));
  const when = `${d.toLocaleDateString('hu-HU', { weekday: 'long' })}, ${d.toLocaleDateString('hu-HU', { month: 'long', day: 'numeric' })}`;
  return { ...base, color: sub?.color || base.color, big: ex.nameOf(x, ctx.byId),
    text: `${cap(ex.countdown(x))} · ${when}${x.time ? ' ' + x.time : ''}${x.location ? ', ' + x.location : ''}${more}`,
    link: 'Órarend', urgent: left <= 3 };
}

// Open tasks as { t, d }: each task at its current date (repeating ones at their next undone occurrence).
function openTasks(ctx) {
  return ctx.tasks.filter(t => t.repeat || !t.done).map(t => ({ t, d: T.currentDate(t) })).filter(x => !x.t.repeat || x.d);
}
const listText = items => items.slice(0, 3).map(({ t }) => (t.time ? t.time + ' ' : '') + t.title).join(' · ') + (items.length > 3 ? ` · +${items.length - 3}` : '');

// "Mai teendők": today's open tasks, plus how many are overdue.
function todayTile(ctx) {
  const base = { name: 'Mai teendők', color: 'var(--prio3)', href: '#/tervezo', link: 'Tervező' };
  const now = T.today(), open = openTasks(ctx);
  const todays = open.filter(x => x.d === now).sort((a, b) => T.sortKey(a.t, a.d).localeCompare(T.sortKey(b.t, b.d)));
  const late = open.filter(x => x.d && x.d < now).length;
  const lateText = late ? `${late} lejárt teendő is vár.` : '';
  if (!todays.length) return { ...base, big: late ? 'Mára nincs több' : 'Nincs mára teendő', text: lateText || 'A Tervezőben a mai dátumú teendők jelennek meg itt.', urgent: late > 0 };
  return { ...base, big: `${todays.length} teendő mára`, text: listText(todays) + (lateText ? ` · ${lateText}` : ''), urgent: late > 0 };
}

// The first marker colour ("Sürgős" by default): open tasks with that marker, soonest first.
function urgentTile(s, ctx) {
  const base = { name: s.prio[0].label, color: 'var(--prio1)', href: '#/tervezo', link: 'Tervező' };
  const items = openTasks(ctx).filter(x => x.t.prio === 0).sort((a, b) => T.sortKey(a.t, a.d).localeCompare(T.sortKey(b.t, b.d)));
  if (!items.length) return { ...base, big: `Semmi ${s.prio[0].label.toLowerCase()}`, text: `Amit „${s.prio[0].label}” jelöléssel látsz el a Tervezőben, az ide kerül.` };
  const first = items[0];
  const fd = first.d && new Date(first.d + 'T12:00');
  const when = !fd ? 'nincs dátum' : first.d === T.today() ? 'ma'
    : `${first.d < T.today() ? 'lejárt: ' : ''}${fd.toLocaleDateString('hu-HU', { weekday: 'long' })}, ${fd.toLocaleDateString('hu-HU', { month: 'long', day: 'numeric' })}`;
  return { ...base, big: first.t.title, text: `${cap(when)}${first.t.time ? ' ' + first.t.time : ''}${items.length > 1 ? ` · utána még ${items.length - 1}` : ''}`, urgent: !!first.d && first.d <= T.today() };
}

// "Tanulmányi átlag": the current semester's weighted average and credits, plus the overall figures.
function creditTile(ctx) {
  const base = { name: 'Tanulmányi átlag', color: 'var(--accent)', href: '#/tanulmanyok', link: 'Tanulmányok' };
  const sems = ctx.grades.semesters;
  const all = sems.flatMap(s => s.items);
  if (!all.length) return { ...base, big: 'Még nincs kredit', text: 'A Tanulmányok oldalon add meg a tárgyaid kreditjét és jegyét, és itt látod az átlagodat.' };
  const cur = sems[0], s = G.stats(cur.items);
  const parts = [`${s.done}/${s.taken} kredit teljesítve`, `kreditindex ${G.fmt(s.ki)}`, `korrigált ${G.fmt(s.kki)}`];
  if (s.pending) parts.push(`${s.pending} tárgy jegy nélkül`);
  if (sems.length > 1) { const t = G.stats(all); parts.push(`összesen ${t.done} kredit, átlag ${G.fmt(t.avg)}`); }
  return { ...base, big: s.avg === null ? `${cur.name}: még nincs jegy` : `${G.fmt(s.avg)} · ${cur.name}`, text: parts.join(' · ') };
}

// "Beérkező": what came in from the e-mails lately, and when Gmail was last checked.
function inboxTile(ctx) {
  const base = { name: 'Beérkező', color: 'var(--accent)', href: '#/beerkezo', link: 'Beérkező' };
  const acc = gmailAccount(), box = ctx.inbox;
  if (!acc) return { ...base, big: 'Nincs összekapcsolva', text: 'Kapcsold össze a Gmailt, és a zh-k, határidők, jegyek maguktól bekerülnek.' };
  const day = Date.now() - 864e5;
  const recent = box.log.filter(e => e.status === 'added' && e.at > day);
  const open = box.log.filter(e => e.kind === 'fontos' && e.status === 'info');
  const last = box.lastCheck ? new Date(box.lastCheck).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'még soha';
  if (box.lastError) return { ...base, big: 'Hiba a frissítésnél', text: `${box.lastError} · utoljára sikerült: ${last}`, urgent: true };
  const big = [recent.length ? `${recent.length} új tétel` : '', open.length ? `${open.length} fontos levél` : ''].filter(Boolean).join(' · ') || 'Nincs új fontos levél';
  const items = [...open.slice(0, 2).map(e => e.summary), ...recent.slice(0, 2).map(e => e.summary)];
  return { ...base, big, text: (items.length ? items.join(' · ') + ' · ' : '') + `Utoljára frissítve: ${last}`, urgent: open.length > 0 };
}

function greeting(h) {
  if (h < 5) return 'Szép estét';
  if (h < 10) return 'Jó reggelt';
  if (h < 18) return 'Szép napot';
  return 'Szép estét';
}

// Every tile the Kezdőlap can show. Content fills in as the modules are built.
const TILES = {
  ora: (s, ctx) => classTile(ctx),
  zh: (s, ctx) => examTile('zh', ctx),
  vizsga: (s, ctx) => examTile('vizsga', ctx),
  ma: (s, ctx) => todayTile(ctx),
  surgos: (s, ctx) => urgentTile(s, ctx),
  linkek: (s, ctx) => X.linksTile(ctx),
  felev: (s, ctx) => X.semesterTile(ctx),
  visszaszamlalo: (s, ctx) => X.countdownTile(ctx),
  jegyzet: (s, ctx) => X.noteTile(ctx, ctx.editing),
  terheles: (s, ctx) => X.loadTile(ctx, ctx.wide?.includes('terheles')),
  kreditek: (s, ctx) => creditTile(ctx),
  beerkezo: (s, ctx) => inboxTile(ctx)
};

// Stored layout made valid: tiles added since last time go to the end, removed ones are dropped.
function layout(s) {
  const known = Object.keys(TILES);
  const order = (s.home?.order || []).filter(k => known.includes(k));
  for (const k of known) if (!order.includes(k)) order.push(k);
  const hidden = (s.home?.hidden || []).filter(k => known.includes(k));
  // tiles that take a whole row; by default every tile does
  const wide = (s.home?.wide || known).filter(k => known.includes(k));
  return { order, hidden, wide };
}

export async function render(el, app) {
  let editing = false;
  let dragKey = null;
  const ctx = { ...(await tt.load()), exams: await ex.loadExams(), tasks: await T.loadTasks(), grades: await G.loadGrades(), inbox: await I.loadInbox(), ...(await X.loadExtra()) };     // data the tiles show
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg';
  // the quick note saves itself shortly after typing stops
  let noteDirty = false;
  const saveNote = debounce(async () => {
    noteDirty = false;
    await X.saveNote(ctx.note);
    const st = el.querySelector('.qnote-state');
    if (st) st.textContent = 'Mentve';
  }, 600);

  const save = async (mutate, focus) => {
    const l = layout(app.settings);
    mutate(l);
    await app.update(s => { s.home = l; });
    draw();
    // focus the first of the given selectors that exists and is enabled (keeps keyboard use smooth)
    for (const sel of [].concat(focus || [])) {
      const n = el.querySelector(sel);
      if (n && !n.disabled) { n.focus(); break; }
    }
  };

  const draw = () => {
    const s = app.settings;
    const { order, hidden, wide } = layout(s);
    const shown = order.filter(k => !hidden.includes(k));
    const now = new Date();
    const what = holidayOn(now)?.name || '';
    const day = `${cap(now.toLocaleDateString('hu-HU', { weekday: 'long' }))}, ${now.toLocaleDateString('hu-HU', { month: 'long', day: 'numeric' })}${what ? ' · ' + what : ''}`;

    ctx.editing = editing;
    ctx.wide = wide;
    const tile = (k, i) => {
      const t = TILES[k](s, ctx);
      const content = t.body ?? `<p class="big">${esc(t.big)}</p><p class="muted">${esc(t.text)}</p>`;
      const foot = editing ? '' : t.edit
        ? `<button type="button" class="more link" data-edit="${t.edit}">Szerkesztés →</button>`
        : t.href ? `<a class="more" href="${t.href}"${t.newExam ? ` data-new-exam="${t.newExam}"` : ''}>${esc(t.link)} →</a>` : '';
      const tools = editing ? `
        <div class="tile-tools">
          <span class="grip" aria-hidden="true">⠿</span>
          <button type="button" class="icon" data-move="-1" data-key="${k}" aria-label="${esc(t.name)} előrébb" ${i === 0 ? 'disabled' : ''}>←</button>
          <button type="button" class="icon" data-move="1" data-key="${k}" aria-label="${esc(t.name)} hátrébb" ${i === shown.length - 1 ? 'disabled' : ''}>→</button>
          <button type="button" class="icon" data-wide="${k}" aria-pressed="${wide.includes(k)}" aria-label="${esc(t.name)}: ${wide.includes(k) ? 'normál méret' : 'teljes sor'}" title="${wide.includes(k) ? 'Normál méret' : 'Teljes sor'}">⇔</button>
          <button type="button" class="icon" data-hide="${k}" aria-label="${esc(t.name)} elrejtése" title="Elrejtés">✕</button>
        </div>` : '';
      return `
        <article class="card${wide.includes(k) ? ' wide' : ''}${editing ? ' editing' : ''}${t.urgent ? ' urgent' : ''}" style="--c:${t.color}" data-tile="${k}" ${editing ? 'draggable="true"' : ''}>
          ${tools}
          <p class="label"><i></i>${esc(t.name)}</p>
          ${content}
          ${foot}
        </article>`;
    };

    el.innerHTML = `
    <section class="page">
      <div class="page-head head-row">
        <div><p class="eyebrow">${day}</p><h1>${greeting(now.getHours())}!</h1></div>
        <button type="button" class="btn${editing ? ' primary' : ''}" id="arrange">${editing ? 'Kész' : 'Elrendezés'}</button>
      </div>
      ${editing ? '<p class="note edit-hint">Húzd a csempéket a helyükre, vagy használd a nyilakat. A ⇔ teljes sorra szélesíti a csempét (vagy vissza), az ✕ elrejti, alul visszahozhatod.</p>' : ''}
      ${shown.length ? `<div class="cards">${shown.map(tile).join('')}</div>`
        : `<div class="empty"><h2>Minden csempe el van rejtve</h2><p class="muted">Az Elrendezés gombbal hozhatod vissza őket.</p></div>`}
      ${editing && hidden.length ? `
        <div class="hidden-tiles">
          <p class="note">Elrejtett csempék, kattints a visszahozáshoz:</p>
          <div class="row">${hidden.map(k => `<button type="button" class="btn" data-show="${k}">+ ${esc(TILES[k](s, ctx).name)}</button>`).join('')}</div>
        </div>` : ''}
    </section>`;
    el.appendChild(dlg);   // the editor dialog lives outside the redrawn content
  };

  draw();

  el.onclick = async e => {
    const a = e.target.closest('a[data-new-exam]');
    if (a) { sessionStorage.setItem('ip-new-exam', a.dataset.newExam); return; }   // the link itself navigates
    if (e.target === dlg) { dlg.close(); return; }   // click on the dark backdrop
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) {
      dlg.innerHTML = X.editorHtml(b.dataset.edit, ctx);
      dlg.showModal();
      dlg.querySelector('input')?.focus();
      return;
    }
    if (b.hasAttribute('data-add-row')) {
      const rows = dlg.querySelector('.ed-rows');
      const tmp = document.createElement('div');
      tmp.innerHTML = X.editorHtml(dlg.querySelector('form').dataset.editor, { links: [], countdowns: [] });
      const fresh = tmp.querySelector('[data-row]');
      rows.appendChild(fresh);
      fresh.querySelector('input').focus();
      return;
    }
    if (b.hasAttribute('data-del-row')) { b.closest('[data-row]').remove(); return; }
    if (b.hasAttribute('data-up')) {
      const r = b.closest('[data-row]');
      if (r.previousElementSibling) r.parentNode.insertBefore(r, r.previousElementSibling);
      b.focus();
      return;
    }
    if (b.id === 'arrange') {
      editing = !editing;
      draw();
      el.querySelector('#arrange').focus();
    } else if (b.dataset.move) {
      const key = b.dataset.key, step = +b.dataset.move;
      await save(l => {
        const shown = l.order.filter(k => !l.hidden.includes(k));
        const j = shown.indexOf(key) + step;
        if (j < 0 || j >= shown.length) return;
        const other = shown[j];
        const a = l.order.indexOf(key), c = l.order.indexOf(other);
        [l.order[a], l.order[c]] = [l.order[c], l.order[a]];
      }, [`[data-move="${step}"][data-key="${key}"]`, `[data-move="${-step}"][data-key="${key}"]`]);
    } else if (b.dataset.wide) {
      const k = b.dataset.wide;
      await save(l => { l.wide = l.wide.includes(k) ? l.wide.filter(x => x !== k) : [...l.wide, k]; }, `[data-wide="${k}"]`);
    } else if (b.dataset.hide) {
      const name = TILES[b.dataset.hide](app.settings, ctx).name;
      await save(l => { l.hidden.push(b.dataset.hide); }, '#arrange');
      toast(`${name}: elrejtve`);
    } else if (b.dataset.show) {
      await save(l => { l.hidden = l.hidden.filter(k => k !== b.dataset.show); }, [`[data-hide="${b.dataset.show}"]`]);
    }
  };

  /* drag and drop while arranging */
  const clearMarks = () => el.querySelectorAll('.card').forEach(c => c.classList.remove('dragging', 'drop-before', 'drop-after'));
  // In a multi-column grid "after" means right of the middle; in one column, below the middle.
  const isAfter = (e, card) => {
    const r = card.getBoundingClientRect();
    const cols = getComputedStyle(card.parentElement).gridTemplateColumns.split(' ').length;
    return cols > 1 ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
  };
  el.ondragstart = e => {
    const card = e.target.closest?.('.card[data-tile]');
    if (!editing || !card) return;
    dragKey = card.dataset.tile;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragKey);
  };
  el.ondragover = e => {
    const card = e.target.closest?.('.card[data-tile]');
    if (!dragKey || !card) return;
    e.preventDefault();
    el.querySelectorAll('.card').forEach(c => c.classList.remove('drop-before', 'drop-after'));
    if (card.dataset.tile !== dragKey) card.classList.add(isAfter(e, card) ? 'drop-after' : 'drop-before');
  };
  el.ondrop = e => {
    const card = e.target.closest?.('.card[data-tile]');
    if (!dragKey || !card) return;
    e.preventDefault();
    const key = dragKey, target = card.dataset.tile, after = isAfter(e, card);
    dragKey = null;
    if (key === target) { clearMarks(); return; }
    save(l => {
      l.order = l.order.filter(k => k !== key);
      l.order.splice(l.order.indexOf(target) + (after ? 1 : 0), 0, key);
    });
  };
  el.ondragend = () => { dragKey = null; clearMarks(); };

  // quick note: keep it in memory at once, save a moment later
  el.oninput = e => {
    if (!e.target.matches('[data-note]')) return;
    ctx.note = e.target.value;
    noteDirty = true;
    const st = el.querySelector('.qnote-state');
    if (st) st.textContent = 'Mentés…';
    saveNote();
  };

  // editor dialogs: act while the form is still filled in
  dlg.addEventListener('submit', async e => {
    if (e.submitter?.value !== 'save') return;
    const { kind, list, bad } = X.readEditor(e.target);
    if (kind === 'links') { ctx.links = list; await X.saveLinks(list); }
    else { ctx.countdowns = list; await X.saveCountdowns(list); }
    draw();
    toast(bad ? `Elmentve. ${bad} sort kihagytam, mert ${kind === 'links' ? 'nem volt érvényes webcím' : 'hiányzott a dátum'}.` : 'Elmentve');
  });

  // countdowns and the "now" parts of tiles move on; don't redraw while typing in the note
  const timer = setInterval(() => { if (!dlg.open && !editing && !el.querySelector('[data-note]:focus')) draw(); }, 60_000);
  return () => { clearInterval(timer); if (noteDirty) X.saveNote(ctx.note); };
}
