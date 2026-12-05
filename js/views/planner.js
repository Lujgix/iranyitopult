// Tervező: personal tasks and programmes. List view (by date) and week view (days side by side,
// tasks can be dragged to another day; classes and zh-k can be shown alongside).
import * as T from '../planner/tasks.js';
import * as tt from '../timetable/data.js';
import * as ex from '../timetable/exams.js';
import { holidayOn, ymd } from '../calendar/cal.js';
import { esc, toast, cap } from '../ui.js';

let weekStart = null;      // Monday of the week on screen ('YYYY-MM-DD'); kept while switching tabs
let prioFilter = null;     // null = all, or 0 / 1 / 2
const DAY_NAMES = ['Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap'];

const parse = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd); };
const mondayOf = d => { const x = parse(d); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return ymd(x); };
const short = d => parse(d).toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
function dayLabel(d) {
  const now = T.today();
  if (d === now) return 'Ma';
  if (d === T.addDaysYmd(now, 1)) return 'Holnap';
  if (d === T.addDaysYmd(now, -1)) return 'Tegnap';
  const x = parse(d);
  const sameYear = x.getFullYear() === new Date().getFullYear();
  return `${cap(x.toLocaleDateString('hu-HU', { weekday: 'short' }))} ${x.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}

export async function render(el, app) {
  let tasks = await T.loadTasks();
  const data = await tt.load();
  const exams = await ex.loadExams();
  let editing = null;        // task being edited (null = new)
  let dragId = null;

  const prefs = () => ({ view: 'list', showClasses: false, ...(app.settings.planner || {}) });
  const setPref = async (k, v) => { await app.update(s => { s.planner = { ...prefs(), [k]: v }; }); draw(); };
  const save = async () => { await T.saveTasks(tasks); draw(); };
  const prioOf = t => (t.prio ?? null) === null ? null : app.settings.prio[t.prio];

  el.innerHTML = `
  <section class="page planner">
    <div class="page-head head-row">
      <div><p class="eyebrow">Tervező</p><h1>Teendők és programok</h1></div>
      <div class="row">
        <div class="seg" role="group" aria-label="Nézet" id="pl-view"></div>
        <button type="button" class="btn primary" data-new>+ Új teendő</button>
      </div>
    </div>
    <div id="pl-main"></div>
  </section>
  <dialog class="dlg" id="pl-dlg"></dialog>`;
  const $ = s => el.querySelector(s);
  const main = $('#pl-main'), dlg = $('#pl-dlg');

  /* ---------- shared bits ---------- */
  const dot = t => { const p = prioOf(t); return p ? `<i class="pdot" style="--p:${p.color}" title="${esc(p.label)}"></i>` : '<i class="pdot none"></i>'; };
  const meta = (t, d, { withDate = true } = {}) => {
    const sub = data.byId.get(t.subjectId);
    return [
      withDate && d ? `<span class="${d < T.today() ? 'late' : ''}">${dayLabel(d)}</span>` : '',
      t.time ? `<span>${t.time}${t.endTime ? '–' + t.endTime : ''}</span>` : '',
      t.repeat ? `<span title="${T.REPEATS[t.repeat]}">↻ ${T.REPEATS[t.repeat].toLowerCase()}</span>` : '',
      sub ? `<span class="subj" style="--c:${sub.color}">${esc(sub.name)}</span>` : '',
      T.subtaskInfo(t) ? `<span>☑ ${T.subtaskInfo(t)}</span>` : ''
    ].filter(Boolean).join('');
  };
  const row = (t, d, opts) => {
    const done = T.isDone(t, d);
    return `<div class="task-row${done ? ' done' : ''}" data-row="${t.id}" ${opts?.drag && !t.repeat ? 'draggable="true"' : ''}>
      <input type="checkbox" class="task-check" data-check="${t.id}" data-date="${d || ''}" ${done ? 'checked' : ''} aria-label="${esc(t.title)} kész">
      <button type="button" class="task-main" data-open="${t.id}">
        ${dot(t)}<span class="task-title">${esc(t.title)}</span>
        <span class="task-meta">${meta(t, d, opts)}</span>
      </button>
    </div>`;
  };
  const filtered = list => prioFilter === null ? list : list.filter(t => t.prio === prioFilter);

  /* ---------- list view ---------- */
  function drawList() {
    const now = T.today(), tomorrow = T.addDaysYmd(now, 1);
    const weekEnd = T.addDaysYmd(mondayOf(now), 6);
    const groups = [['late', 'Lejárt'], ['today', 'Ma'], ['tomorrow', 'Holnap'], ['week', 'A hét hátralévő részében'], ['later', 'Később'], ['nodate', 'Dátum nélkül']]
      .map(([k, l]) => ({ k, l, items: [] }));
    const g = Object.fromEntries(groups.map(x => [x.k, x]));
    const doneList = [];
    for (const t of filtered(tasks)) {
      if (!t.repeat && t.done) { doneList.push(t); continue; }
      const d = T.currentDate(t, now);
      if (t.repeat && !d) continue;
      const key = !d ? 'nodate' : d < now ? 'late' : d === now ? 'today' : d === tomorrow ? 'tomorrow' : d <= weekEnd ? 'week' : 'later';
      g[key].items.push({ t, d });
    }
    groups.forEach(x => x.items.sort((a, b) => T.sortKey(a.t, a.d).localeCompare(T.sortKey(b.t, b.d))));
    doneList.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const open = groups.reduce((n, x) => n + x.items.length, 0);

    main.innerHTML = `
      <form class="quick-add row" id="pl-quick">
        <input type="text" name="q" placeholder="Új teendő gyorsan… (Enter)" maxlength="120" aria-label="Új teendő megnevezése" autocomplete="off">
        <button class="btn">Hozzáadás</button>
      </form>
      <div class="chips pl-filter">
        <button type="button" class="chip" data-filter="" aria-pressed="${prioFilter === null}">Mind</button>
        ${app.settings.prio.map((p, i) => `<button type="button" class="chip" data-filter="${i}" aria-pressed="${prioFilter === i}"><i class="pdot" style="--p:${p.color}"></i>${esc(p.label)}</button>`).join('')}
      </div>
      ${open ? groups.filter(x => x.items.length).map(x => `
        <section class="task-group${x.k === 'late' ? ' late' : ''}">
          <h2>${x.l} <span class="muted">${x.items.length}</span></h2>
          ${x.items.map(({ t, d }) => row(t, d, { withDate: !['today', 'tomorrow'].includes(x.k) })).join('')}
        </section>`).join('')
      : `<div class="empty"><h2>${tasks.length ? 'Nincs nyitott teendő' : 'Még nincs teendő'}</h2><p class="muted">${prioFilter !== null ? 'Ezzel a jelöléssel nincs nyitott teendő.' : 'Írj be egyet fent, vagy használd az „Új teendő” gombot a részletekhez (dátum, időpont, ismétlődés, részfeladatok).'}</p></div>`}
      ${doneList.length ? `<details class="task-group done-group"><summary>Kész <span class="muted">${doneList.length}</span></summary>
        ${doneList.slice(0, 50).map(t => row(t, t.date)).join('')}
        <button type="button" class="link danger-link" id="pl-clear-done">Kész teendők törlése</button></details>` : ''}`;
  }

  /* ---------- week view ---------- */
  function drawWeek() {
    const now = T.today();
    if (!weekStart) weekStart = mondayOf(now);
    const days = Array.from({ length: 7 }, (_, i) => T.addDaysYmd(weekStart, i));
    const occ = T.occurrences(filtered(tasks), days[0], days[6]);
    const show = prefs().showClasses;

    const cols = days.map((d, i) => {
      const hol = holidayOn(parse(d)), off = data.tt?.offDays?.find(o => o.date === d);
      const items = occ.filter(o => o.date === d).map(o => ({ key: (o.t.time || '99') + 'b', html: row(o.t, d, { withDate: false, drag: true }) }));
      if (show) {
        const s = parse(d).getTime(), e = s + 864e5;
        for (const c of data.tt?.classes || []) if (c.start >= s && c.start < e) {
          const sub = data.byId.get(c.subjectId);
          items.push({ key: tt.hm(c.start) + 'a', html: `<div class="wk-info" style="--c:${sub?.color || 'var(--accent)'}"><b>${esc(sub?.name || c.title)}</b><span>${tt.hm(c.start)}–${tt.hm(c.end)}${c.type ? ' · ' + esc(c.type) : ''}</span></div>` });
        }
        for (const x of exams) if (x.date === d) {
          items.push({ key: (x.time || '00') + 'a', html: `<div class="wk-info exam k-${x.kind}" style="--c:${data.byId.get(x.subjectId)?.color || 'var(--accent)'}"><b><span class="ex-badge">${ex.KINDS[x.kind]}</span> ${esc(ex.nameOf(x, data.byId))}</b><span>${x.time || 'egész nap'}</span></div>` });
        }
      }
      items.sort((a, b) => a.key.localeCompare(b.key));
      const tag = hol && hol.kind !== 'munkanap' ? hol.name : off?.name;
      return `<section class="wk-day${d === now ? ' today' : ''}${tag ? ' c-unnep' : ''}" data-day="${d}">
        <header><b>${DAY_NAMES[i]}</b> <span class="muted">${short(d)}</span>${tag ? `<em class="tt-tag k-unnep">${esc(tag)}</em>` : ''}</header>
        <div class="wk-items">${items.map(x => x.html).join('') || '<p class="note wk-empty">–</p>'}</div>
        <button type="button" class="link wk-add" data-new-on="${d}">+ teendő</button>
      </section>`;
    }).join('');

    const isThis = weekStart === mondayOf(now);
    main.innerHTML = `
      <div class="tt-nav row">
        <button type="button" class="icon" data-week="-1" aria-label="Előző hét">‹</button>
        <strong class="tt-range">${short(days[0])} – ${short(days[6])}</strong>
        <button type="button" class="icon" data-week="1" aria-label="Következő hét">›</button>
        ${isThis ? '<span class="chip">Ez a hét</span>' : '<button type="button" class="btn" data-week="0">Ugrás erre a hétre</button>'}
        <label class="switch"><input type="checkbox" id="pl-show-classes" ${show ? 'checked' : ''}><span>Órák és zh-k mutatása</span></label>
      </div>
      <div class="chips pl-filter">
        <button type="button" class="chip" data-filter="" aria-pressed="${prioFilter === null}">Mind</button>
        ${app.settings.prio.map((p, i) => `<button type="button" class="chip" data-filter="${i}" aria-pressed="${prioFilter === i}"><i class="pdot" style="--p:${p.color}"></i>${esc(p.label)}</button>`).join('')}
      </div>
      <div class="wk-grid">${cols}</div>
      <p class="note">Az egyszeri teendőket áthúzhatod egy másik napra. Az ismétlődőket a szerkesztőben módosíthatod.</p>`;
  }

  function draw() {
    const v = prefs().view;
    $('#pl-view').innerHTML = [['list', 'Lista'], ['week', 'Hét']].map(([k, l]) => `<button type="button" data-view="${k}" aria-pressed="${v === k}">${l}</button>`).join('');
    if (v === 'week') drawWeek(); else drawList();
  }

  /* ---------- editor ---------- */
  function subRow(s) {
    return `<div class="sub-row" data-sub="${s.id}">
      <input type="checkbox" ${s.done ? 'checked' : ''} aria-label="Kész">
      <input type="text" value="${esc(s.text)}" maxlength="120" placeholder="Részfeladat" aria-label="Részfeladat">
      <button type="button" class="icon" data-del-sub="${s.id}" aria-label="Részfeladat törlése">✕</button>
    </div>`;
  }

  function showTask(id, preset = {}) {
    editing = id ? tasks.find(t => t.id === id) : null;
    const t = editing || { title: '', prio: null, subjectId: '', date: '', time: '', endTime: '', repeat: '', subtasks: [], ...preset };
    const subs = [...data.subjects].sort((a, b) => a.name.localeCompare(b.name, 'hu'));
    dlg.innerHTML = `
      <form method="dialog" class="dlg-body ex-form pl-form">
        <h2>${editing ? 'Teendő szerkesztése' : 'Új teendő'}</h2>
        <label>Megnevezés<input type="text" name="title" value="${esc(t.title)}" maxlength="120" required></label>
        <div><p class="flabel">Jelölés</p>
          <div class="seg prio-seg" role="radiogroup" aria-label="Jelölés">
            <label><input type="radio" name="prio" value=""${t.prio == null ? ' checked' : ''}><span>Nincs</span></label>
            ${app.settings.prio.map((p, i) => `<label><input type="radio" name="prio" value="${i}"${t.prio === i ? ' checked' : ''}><span><i class="pdot" style="--p:${p.color}"></i>${esc(p.label)}</span></label>`).join('')}
          </div></div>
        <label>Tárgy <span class="muted">(nem kötelező)</span>
          <select name="subjectId"><option value="">Nincs, saját program</option>
            ${subs.map(s => `<option value="${s.id}"${t.subjectId === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select></label>
        <div class="ex-when">
          <label>Dátum <span class="muted">(nem kötelező)</span><input type="date" name="date" value="${t.date}"></label>
          <label>Kezdés / határidő<input type="time" name="time" value="${t.time}"></label>
          <label>Vége<input type="time" name="endTime" value="${t.endTime}"></label>
        </div>
        <label>Ismétlődés
          <select name="repeat">${Object.entries(T.REPEATS).map(([k, l]) => `<option value="${k}"${t.repeat === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <div><p class="flabel">Részfeladatok</p>
          <div class="subs">${t.subtasks.map(subRow).join('')}</div>
          <button type="button" class="link" id="pl-add-sub">+ Részfeladat</button></div>
        <div class="row dlg-actions">
          ${editing ? '<button class="btn danger" value="delete" formnovalidate>Törlés</button>' : ''}
          <span class="grow"></span>
          <button class="btn" value="cancel" formnovalidate>Mégse</button>
          <button class="btn primary" value="save">Mentés</button>
        </div>
      </form>`;
    dlg.showModal();
    dlg.querySelector('[name="title"]').focus();
  }

  async function submitTask(action) {
    const f = dlg.querySelector('form');
    if (action === 'delete' && editing) {
      if (!confirm(`Törlöd: ${editing.title}?${editing.repeat ? ' (Minden ismétlődése törlődik.)' : ''}`)) { editing = null; return; }
      tasks = tasks.filter(t => t !== editing);
      toast('Teendő törölve');
    } else if (action === 'save') {
      const v = Object.fromEntries(new FormData(f));
      const subtasks = [...f.querySelectorAll('.sub-row')].map(r => ({ id: r.dataset.sub, text: r.querySelector('[type=text]').value.trim(), done: r.querySelector('[type=checkbox]').checked })).filter(s => s.text);
      const repeat = v.date ? v.repeat : '';
      const item = {
        ...(editing || { id: T.newId(), createdAt: Date.now(), done: false, doneDates: [] }),
        title: v.title.trim(), prio: v.prio === '' ? null : +v.prio, subjectId: v.subjectId,
        date: v.date, time: v.time, endTime: v.time ? v.endTime : '', repeat, subtasks
      };
      if (!repeat) delete item.doneDates;
      tasks = editing ? tasks.map(t => t === editing ? item : t) : [...tasks, item];
      if (v.repeat && !v.date) toast('Elmentve. Ismétlődéshez adj meg kezdő dátumot.');
      else toast(editing ? 'Teendő módosítva' : 'Teendő hozzáadva');
    } else { editing = null; return; }
    editing = null;
    await save();
  }

  /* ---------- events ---------- */
  el.onclick = async e => {
    if (e.target === dlg) { dlg.close(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.view) setPref('view', b.dataset.view);
    else if (b.hasAttribute('data-new')) showTask(null);
    else if (b.dataset.newOn) showTask(null, { date: b.dataset.newOn });
    else if (b.dataset.open) showTask(b.dataset.open);
    else if (b.dataset.filter !== undefined) { prioFilter = b.dataset.filter === '' ? null : +b.dataset.filter; draw(); }
    else if (b.dataset.week !== undefined) {
      const s = +b.dataset.week;
      weekStart = s === 0 ? mondayOf(T.today()) : T.addDaysYmd(weekStart, s * 7);
      draw();
    } else if (b.id === 'pl-add-sub') {
      const box = dlg.querySelector('.subs');
      box.insertAdjacentHTML('beforeend', subRow({ id: 's' + Date.now().toString(36), text: '', done: false }));
      box.lastElementChild.querySelector('[type=text]').focus();
    } else if (b.dataset.delSub) {
      b.closest('.sub-row').remove();
    } else if (b.id === 'pl-clear-done') {
      const n = tasks.filter(t => !t.repeat && t.done).length;
      if (!confirm(`Törlöd a ${n} kész teendőt?`)) return;
      tasks = tasks.filter(t => t.repeat || !t.done);
      await save();
      toast('Kész teendők törölve');
    }
  };

  el.onchange = async e => {
    const t = e.target;
    if (t.dataset.check) {
      const task = tasks.find(x => x.id === t.dataset.check);
      if (!task) return;
      const d = t.dataset.date || task.date;
      tasks = tasks.map(x => x === task ? { ...T.setDone(task, t.checked, d), ...(task.repeat ? {} : { doneAt: t.checked ? Date.now() : undefined }) } : x);
      await T.saveTasks(tasks);
      if (t.checked) toast(`Kész: ${task.title}`);
      // let the tick show for a moment before the row moves
      setTimeout(draw, t.checked ? 350 : 0);
    } else if (t.id === 'pl-show-classes') setPref('showClasses', t.checked);
  };

  el.onsubmit = async e => {
    if (e.target.id === 'pl-quick') {
      e.preventDefault();
      const input = e.target.q, title = input.value.trim();
      if (!title) return;
      tasks = [...tasks, { id: T.newId(), title, prio: prioFilter, subjectId: '', date: '', time: '', endTime: '', repeat: '', subtasks: [], done: false, createdAt: Date.now() }];
      await save();
      main.querySelector('#pl-quick [name=q]')?.focus();
      toast('Teendő hozzáadva. Kattints rá a részletekhez.');
    }
  };
  // dialog buttons: act while the form is still filled in
  dlg.addEventListener('submit', e => { e.stopPropagation(); submitTask(e.submitter?.value); });

  /* drag a one-off task to another day (week view) */
  el.ondragstart = e => {
    const r = e.target.closest?.('.task-row[draggable="true"]');
    if (!r) return;
    dragId = r.dataset.row;
    r.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  };
  el.ondragover = e => {
    const day = e.target.closest?.('.wk-day');
    if (!dragId || !day) return;
    e.preventDefault();
    el.querySelectorAll('.wk-day.drop').forEach(x => x !== day && x.classList.remove('drop'));
    day.classList.add('drop');
  };
  el.ondrop = async e => {
    const day = e.target.closest?.('.wk-day');
    if (!dragId || !day) return;
    e.preventDefault();
    const id = dragId; dragId = null;
    const task = tasks.find(t => t.id === id);
    if (task && task.date !== day.dataset.day) {
      tasks = tasks.map(t => t === task ? { ...t, date: day.dataset.day } : t);
      await save();
      toast(`${task.title} → ${dayLabel(day.dataset.day)}`);
    } else draw();
  };
  el.ondragend = () => { dragId = null; el.querySelectorAll('.dragging, .drop').forEach(x => x.classList.remove('dragging', 'drop')); };

  draw();
  // the day changes at midnight: keep "Ma" / "Lejárt" right
  const timer = setInterval(() => { if (!dlg.open && !dragId && !el.contains(document.activeElement)) draw(); }, 5 * 60_000);
  return () => clearInterval(timer);
}
