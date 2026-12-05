// Órarend: Neptun (.ics) import, weekly grid with a "now" line, class details, and the zh/vizsga list.
import { parseICS } from '../timetable/ics.js';
import * as tt from '../timetable/data.js';
import { esc, toast, cap } from '../ui.js';
import * as cal from '../calendar/cal.js';
import * as ex from '../timetable/exams.js';

let weekStart = null;            // which week is on screen; kept while switching tabs
const DAY_NAMES = ['Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap'];

const fmtDay = t => new Date(t).toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
const fmtFull = t => { const d = new Date(t); return `${cap(d.toLocaleDateString('hu-HU', { weekday: 'long' }))}, ${d.toLocaleDateString('hu-HU', { month: 'long', day: 'numeric' })}`; };

/** How a day looks: cls 'unnep' for a day off (holiday or a Neptun "Szünnap"), plus its labels. */
function dayMark(t, offDays = []) {
  const hol = cal.holidayOn(t), off = offDays.find(o => o.date === cal.ymd(t));
  const m = { cls: '', tags: [] };
  if (hol) {
    if (hol.kind !== 'munkanap') m.cls = 'unnep';
    m.tags.push({ kind: hol.kind === 'munkanap' ? 'munkanap' : 'unnep', text: hol.name });
  }
  if (off && off.name !== hol?.name) { m.cls = 'unnep'; m.tags.push({ kind: 'unnep', text: off.name }); }
  return m;
}

const fmtDate = x => { const s = ex.startOf(x); return `${fmtFull(s)}${x.time ? `, ${x.time}${x.endTime ? '–' + x.endTime : ''}` : ''}`; };

export async function render(el) {
  let data = await tt.load();
  let exams = await ex.loadExams();
  let pending = null;            // parsed file waiting for confirmation
  let dlgMode = null;            // 'import' | 'class' | 'exam'
  let editing = null;            // the zh/vizsga being edited (null = new)

  el.innerHTML = `
  <section class="page tt-page">
    <div class="page-head head-row">
      <div><p class="eyebrow">Órarend</p><h1>Heti órarend</h1></div>
      <div class="row">
        <button type="button" class="btn" data-new-exam="zh">+ Zh</button>
        <button type="button" class="btn" data-new-exam="vizsga">+ Vizsga</button>
        <button type="button" class="btn" id="tt-import">Neptun-fájl betöltése</button>
      </div>
    </div>
    <input type="file" id="tt-file" accept=".ics,text/calendar" hidden>
    <div id="tt-main"></div>
    <div id="tt-exams"></div>
  </section>
  <dialog class="dlg" id="tt-dlg"></dialog>`;
  const $ = s => el.querySelector(s);
  const main = $('#tt-main'), dlg = $('#tt-dlg'), examsEl = $('#tt-exams');

  /* ---------- empty state ---------- */
  function drawEmpty() {
    $('#tt-import').classList.add('primary');
    main.innerHTML = `
      <div class="empty drop" id="tt-drop">
        <h2>Még nincs órarend betöltve</h2>
        <p class="muted">Húzd ide a Neptunból letöltött naptárfájlt (.ics), vagy kattints a <b>Neptun-fájl betöltése</b> gombra.</p>
        <ol class="howto">
          <li>A Neptunban nyisd meg az <b>Órarend</b> oldalt.</li>
          <li>Válaszd az <b>Exportálás</b> lehetőséget, formátumnak az <b>iCalendar (.ics)</b>-t, időszaknak az egész félévet.</li>
          <li>A letöltött fájlt töltsd be ide. Félévente egyszer elég.</li>
        </ol>
        <p class="note">A fájl csak ezen a gépen kerül feldolgozásra, sehova nem töltődik fel.</p>
      </div>`;
  }

  /* ---------- week grid ---------- */
  function pickWeek(classes) {
    const thisWeek = tt.startOfWeek(Date.now());
    const has = w => classes.some(c => c.start >= w && c.start < tt.addDays(w, 7));
    if (has(thisWeek)) return thisWeek;
    const next = classes.find(c => c.start > Date.now());
    return tt.startOfWeek((next || classes[classes.length - 1]).start);
  }

  function drawWeek() {
    const classes = data.tt.classes;
    $('#tt-import').classList.remove('primary');
    if (weekStart === null) weekStart = pickWeek(classes);
    const weekEnd = tt.addDays(weekStart, 7);
    const week = classes.filter(c => c.start >= weekStart && c.start < weekEnd);
    const weekExams = exams.map(x => ({ x, start: ex.startOf(x), end: ex.endOf(x) })).filter(e => e.start >= weekStart && e.start < weekEnd);
    const weekend = [...week, ...weekExams].some(c => [0, 6].includes(new Date(c.start).getDay()));
    const nDays = weekend ? 7 : 5;

    // hour range from the whole semester, so the grid doesn't jump between weeks
    const spans = [...classes, ...exams.filter(x => x.time).map(x => ({ start: ex.startOf(x), end: ex.endOf(x) }))];
    const hours = spans.map(c => { const s = new Date(c.start), e = new Date(c.end); return [s.getHours(), e.getDate() !== s.getDate() ? 24 : e.getHours() + (e.getMinutes() ? 1 : 0)]; });
    const hStart = Math.min(8, ...hours.map(h => h[0]));
    const hEnd = Math.max(16, ...hours.map(h => h[1]));
    const rows = hEnd - hStart;

    const now = Date.now();
    const todayIdx = now >= weekStart && now < weekEnd ? (new Date(now).getDay() + 6) % 7 : -1;
    const isThisWeek = weekStart === tt.startOfWeek(now);
    const first = Math.min(classes[0].start, ...exams.map(ex.startOf));
    const last = Math.max(classes[classes.length - 1].start, ...exams.map(ex.startOf));

    const marks = Array.from({ length: nDays }, (_, d) => {
      const m = dayMark(tt.addDays(weekStart, d), data.tt.offDays);
      // zh/vizsga without a time of day: shown as a label under the day name
      const dayStart = tt.addDays(weekStart, d), dayEnd = tt.addDays(weekStart, d + 1);
      weekExams.filter(e => !e.x.time && e.start >= dayStart && e.start < dayEnd)
        .forEach(e => m.tags.push({ kind: 'ex-' + e.x.kind, text: `${ex.KINDS[e.x.kind]}: ${ex.nameOf(e.x, data.byId)}`, id: e.x.id }));
      return m;
    });
    const tagHtml = m => m.tags.map(t => t.id
      ? `<button type="button" class="tt-tag k-${t.kind}" data-exam="${t.id}">${esc(t.text)}</button>`
      : `<em class="tt-tag k-${t.kind}">${esc(t.text)}</em>`).join('');
    const examBlock = (e, style) => `<button type="button" class="tt-class tt-exam k-${e.x.kind}" data-exam="${e.x.id}" style="--c:${data.byId.get(e.x.subjectId)?.color || 'var(--accent)'};${style}">
          <b><span class="ex-badge">${ex.KINDS[e.x.kind]}</span> ${esc(ex.nameOf(e.x, data.byId))}</b>
          <span>${e.x.time}${e.x.endTime ? '–' + e.x.endTime : ''}${e.x.location ? ' · ' + esc(e.x.location) : ''}</span>
        </button>`;

    const dayCols = Array.from({ length: nDays }, (_, d) => {
      const dayStart = tt.addDays(weekStart, d), dayEnd = tt.addDays(weekStart, d + 1);
      const items = [...week, ...weekExams.filter(e => e.x.time)]
        .filter(c => c.start >= dayStart && c.start < dayEnd).sort((a, b) => a.start - b.start);
      // side-by-side lanes for overlapping classes
      const lanes = [];
      const placed = items.map(c => {
        let lane = lanes.findIndex(end => end <= c.start);
        if (lane < 0) { lane = lanes.length; lanes.push(c.end); } else lanes[lane] = c.end;
        return { c, lane };
      });
      const n = Math.max(1, lanes.length);
      const blocks = placed.map(({ c, lane }) => {
        const s = new Date(c.start), sub = data.byId.get(c.subjectId);
        const top = (s.getHours() + s.getMinutes() / 60 - hStart) / rows * 100;
        const height = (c.end - c.start) / 36e5 / rows * 100;
        if (c.x) return examBlock(c, `top:${top}%;height:${height}%;left:${lane / n * 100}%;width:calc(${100 / n}% - 4px)`);
        return `<button type="button" class="tt-class" data-class="${c.id}"
          style="--c:${sub?.color || 'var(--accent)'};top:${top}%;height:${height}%;left:${lane / n * 100}%;width:calc(${100 / n}% - 4px)">
          <b>${esc(sub?.name || c.title)}</b>
          <span>${tt.hm(c.start)}–${tt.hm(c.end)}${c.type ? ' · ' + esc(c.type) : ''}</span>
          ${c.location ? `<span>${esc(c.location)}</span>` : ''}
        </button>`;
      }).join('');
      let nowLine = '';
      if (d === todayIdx) {
        const n2 = new Date(now), pos = (n2.getHours() + n2.getMinutes() / 60 - hStart) / rows * 100;
        if (pos >= 0 && pos <= 100) nowLine = `<div class="tt-now" style="top:${pos}%"><span>${tt.hm(now)}</span></div>`;
      }
      return `<div class="tt-col${d === todayIdx ? ' today' : ''}${marks[d].cls ? ' c-' + marks[d].cls : ''}">${blocks}${nowLine}</div>`;
    }).join('');

    // narrow screens: a list per day instead of the grid
    const agenda = Array.from({ length: nDays }, (_, d) => {
      const dayStart = tt.addDays(weekStart, d), dayEnd = tt.addDays(weekStart, d + 1);
      const items = [...week, ...weekExams.filter(e => e.x.time)]
        .filter(c => c.start >= dayStart && c.start < dayEnd).sort((a, b) => a.start - b.start);
      return `<div class="ag-day${d === todayIdx ? ' today' : ''}${marks[d].cls ? ' c-' + marks[d].cls : ''}"><h3>${DAY_NAMES[d]} <span class="muted">${fmtDay(dayStart)}</span> ${tagHtml(marks[d])}</h3>
        ${items.length ? items.map(c => {
          if (c.x) return `<button type="button" class="ag-item tt-exam k-${c.x.kind}" data-exam="${c.x.id}" style="--c:${data.byId.get(c.x.subjectId)?.color || 'var(--accent)'}">
            <span class="ag-time">${c.x.time}<br>${c.x.endTime || ''}</span>
            <span><b><span class="ex-badge">${ex.KINDS[c.x.kind]}</span> ${esc(ex.nameOf(c.x, data.byId))}</b><span class="muted">${esc(c.x.location || '')}</span></span>
          </button>`;
          const sub = data.byId.get(c.subjectId), live = c.start <= now && now < c.end;
          return `<button type="button" class="ag-item${live ? ' live' : ''}" data-class="${c.id}" style="--c:${sub?.color || 'var(--accent)'}">
            <span class="ag-time">${tt.hm(c.start)}<br>${tt.hm(c.end)}</span>
            <span><b>${esc(sub?.name || c.title)}</b><span class="muted">${[c.type, c.location].filter(Boolean).map(esc).join(' · ')}</span></span>
          </button>`;
        }).join('') : '<p class="note">Nincs óra.</p>'}</div>`;
    }).join('');

    main.innerHTML = `
      <div class="tt-nav row">
        <button type="button" class="icon" data-week="-1" aria-label="Előző hét" ${weekStart <= tt.startOfWeek(first) ? 'disabled' : ''}>‹</button>
        <strong class="tt-range">${fmtDay(weekStart)} – ${fmtDay(tt.addDays(weekStart, nDays - 1))}</strong>
        <button type="button" class="icon" data-week="1" aria-label="Következő hét" ${weekStart >= tt.startOfWeek(last) ? 'disabled' : ''}>›</button>
        ${isThisWeek ? '<span class="chip">Ez a hét</span>' : '<button type="button" class="btn" data-week="0">Ugrás erre a hétre</button>'}
        <span class="muted tt-count">${week.length} óra ezen a héten${weekExams.length ? `, ${weekExams.length} zh/vizsga` : ''}</span>
      </div>
      <div class="tt-grid" style="--days:${nDays};--rows:${rows}">
        <div class="tt-head"><span></span>${Array.from({ length: nDays }, (_, d) => `<span class="${d === todayIdx ? 'today' : ''}${marks[d].cls ? ' c-' + marks[d].cls : ''}">${DAY_NAMES[d]}<small>${fmtDay(tt.addDays(weekStart, d))}</small>${tagHtml(marks[d])}</span>`).join('')}</div>
        <div class="tt-body">
          <div class="tt-hours">${Array.from({ length: rows }, (_, i) => `<span>${String(hStart + i).padStart(2, '0')}:00</span>`).join('')}</div>
          ${dayCols}
        </div>
      </div>
      <div class="agenda">${agenda}</div>
      <p class="note tt-foot">Betöltve: ${esc(data.tt.fileName)} · ${new Date(data.tt.importedAt).toLocaleDateString('hu-HU')} · ${classes.length} óra, ${data.subjects.length} tárgy.
        A tárgyak színét a Beállításokban módosíthatod. <button type="button" class="link danger-link" id="tt-clear">Órarend törlése</button></p>`;
  }

  function draw() {
    if (data.tt?.classes?.length) drawWeek(); else drawEmpty();
    drawExams();
  }

  /* ---------- import ---------- */
  async function readFile(file) {
    if (!file) return;
    if (!/\.ics$/i.test(file.name) && file.type !== 'text/calendar') { toast('Ez nem naptárfájl (.ics).'); return; }
    let parsed;
    try { parsed = parseICS(await file.text()); } catch { toast('Nem sikerült beolvasni a fájlt.'); return; }
    if (!parsed.events.length) { toast('Nem találtam órákat a fájlban.'); return; }
    const built = tt.buildImport(parsed.events, data.subjects);
    pending = { fileName: file.name, ...built };
    const counts = new Map();
    built.classes.forEach(c => {
      const x = counts.get(c.subjectId) || { n: 0, types: new Set() };
      x.n++; if (c.type) x.types.add(c.type); counts.set(c.subjectId, x);
    });
    dlg.innerHTML = `
      <form method="dialog" class="dlg-body">
        <h2>Órarend betöltése</h2>
        <p class="muted">${esc(file.name)} · ${built.classes.length} óra · ${fmtDay(built.classes[0].start)} – ${fmtDay(built.classes[built.classes.length - 1].start)}</p>
        <p><b>${built.subjects.length} tárgyat találtam:</b></p>
        <ul class="sub-list">${built.subjects.map(s => {
          const x = counts.get(s.id);
          return `<li><i style="background:${s.color}"></i><span>${esc(s.name)}</span><small>${x.n} alkalom${x.types.size ? ' · ' + [...x.types].join(', ') : ''}</small></li>`;
        }).join('')}</ul>
        ${built.offDays.length ? `<p class="note">${built.offDays.length} szünnapot is találtam. Ezek nem tárgyak, hanem csíkozott napként jelennek meg az órarendben.</p>` : ''}
        ${data.tt?.classes?.length ? '<p class="note">A mostani órarended helyére kerül. A tárgyak eddigi színei megmaradnak.</p>' : ''}
        <div class="row dlg-actions"><button class="btn" value="cancel">Mégse</button><button class="btn primary" value="ok" id="tt-ok">Betöltés</button></div>
      </form>`;
    dlg.returnValue = '';
    dlg.showModal();
    $('#tt-ok').focus();
  }

  async function confirmImport() {
    if (!pending) return;
    await tt.save(pending.fileName, pending.classes, pending.subjects, pending.offDays);
    toast(`Órarend betöltve: ${pending.classes.length} óra, ${pending.subjects.length} tárgy`);
    pending = null;
    data = await tt.load();
    weekStart = null;
    draw();
  }

  function showClass(id) {
    const c = data.tt.classes.find(x => x.id === id);
    if (!c) return;
    const sub = data.byId.get(c.subjectId);
    const same = data.tt.classes.filter(x => x.subjectId === c.subjectId && x.type === c.type);
    const nextSame = same.find(x => x.start > Date.now() && x.id !== c.id);
    dlg.innerHTML = `
      <form method="dialog" class="dlg-body">
        <p class="label" style="--c:${sub?.color}"><i></i>${esc(c.type || 'Óra')}</p>
        <h2>${esc(sub?.name || c.title)}</h2>
        <dl class="facts">
          <dt>Időpont</dt><dd>${fmtFull(c.start)}, ${tt.hm(c.start)}–${tt.hm(c.end)}</dd>
          ${c.location ? `<dt>Helyszín</dt><dd>${esc(c.location)}</dd>` : ''}
          ${c.code ? `<dt>Kurzuskód</dt><dd>${esc(c.code)}</dd>` : ''}
          ${c.description ? `<dt>Részletek</dt><dd class="pre">${esc(c.description)}</dd>` : ''}
          <dt>Alkalmak</dt><dd>${same.length} alkalom a félévben${nextSame ? `, a következő: ${fmtFull(nextSame.start)}` : ''}</dd>
          <dt>Neptunban</dt><dd>${esc(c.title)}</dd>
        </dl>
        <div class="row dlg-actions"><button class="btn primary" value="close">Bezárás</button></div>
      </form>`;
    dlg.returnValue = '';
    dlg.showModal();
  }

  /* ---------- zh-k and vizsgák ---------- */
  function drawExams() {
    const now = Date.now();
    const item = x => {
      const sub = data.byId.get(x.subjectId), left = ex.daysLeft(x, now);
      return `<button type="button" class="ex-item${left <= 3 && ex.endOf(x) > now ? ' soon' : ''}" data-exam="${x.id}" style="--c:${sub?.color || 'var(--accent)'}">
        <span class="ex-main"><b>${esc(ex.nameOf(x, data.byId))}</b>
          <span class="muted">${fmtDate(x)}${x.location ? ' · ' + esc(x.location) : ''}</span>
          ${x.note ? `<span class="ex-note">${esc(x.note)}</span>` : ''}</span>
        ${ex.endOf(x) > now ? `<span class="ex-count">${esc(ex.countdown(x, now))}</span>` : ''}
      </button>`;
    };
    const col = kind => {
      const list = ex.upcoming(exams, kind, now);
      return `<section class="ex-col">
        <header class="row"><h2>${kind === 'zh' ? 'Zh-k' : 'Vizsgák'}</h2><span class="muted">${list.length || ''}</span>
          <button type="button" class="btn" data-new-exam="${kind}">+ ${ex.KINDS[kind]}</button></header>
        ${list.length ? list.map(item).join('') : `<p class="note">Nincs felvett ${kind === 'zh' ? 'zh' : 'vizsga'}.</p>`}
      </section>`;
    };
    const old = ex.past(exams, now);
    examsEl.innerHTML = `
      <div class="ex-grid">${col('zh')}${col('vizsga')}</div>
      ${old.length ? `<details class="ex-past"><summary>Elmúlt (${old.length})</summary>${old.map(item).join('')}</details>` : ''}`;
  }

  /* A zh is usually written in one of the subject's own classes: offer those first. */
  const classesOf = subjectId => (data.tt?.classes || []).filter(c => c.subjectId === subjectId);
  const classLabel = c => `${fmtFull(c.start)} · ${tt.hm(c.start)}–${tt.hm(c.end)}${c.type ? ' · ' + c.type : ''}${c.location ? ' · ' + c.location : ''}`;

  // Keeps the "Melyik órán?" picker and the manual date fields in step with the chosen type, subject and class.
  function syncWhen(keepClass) {
    const f = dlg.querySelector('form.ex-form');
    if (!f) return;
    const kind = f.kind.value, subjectId = f.subjectId.value;
    const pick = f.querySelector('.ex-class'), sel = f.classId, when = f.querySelector('.ex-when');
    const useClasses = kind === 'zh' && data.tt?.classes?.length;
    pick.hidden = !useClasses;
    sel.required = false;
    if (useClasses) {
      const now = Date.now(), keep = keepClass ?? sel.value;
      const list = classesOf(subjectId).filter(c => c.end > now || c.id === keep);
      sel.innerHTML = !subjectId ? '<option value="">Előbb válaszd ki a tárgyat</option>'
        : `<option value="">– válassz órát –</option>
           ${list.map(c => `<option value="${c.id}">${esc(classLabel(c))}</option>`).join('')}
           <option value="manual">Másik időpont, kézzel adom meg</option>`;
      sel.value = [...sel.options].some(o => o.value === keep) ? keep : (subjectId && !list.length ? 'manual' : '');
      sel.disabled = !subjectId;
      sel.required = !!subjectId && sel.value !== 'manual';
    }
    const manual = !useClasses || sel.value === 'manual' || !subjectId;
    when.hidden = useClasses && !manual;
    f.date.required = manual;
    // a class was picked: copy its date, time and room into the fields
    const c = useClasses && data.tt.classes.find(x => x.id === sel.value);
    if (c) {
      f.date.value = cal.ymd(c.start); f.time.value = tt.hm(c.start); f.endTime.value = tt.hm(c.end);
      if (!f.location.value || f.location.dataset.auto === '1') { f.location.value = c.location || ''; f.location.dataset.auto = '1'; }
    }
  }

  function showExam(id, kind) {
    editing = id ? exams.find(x => x.id === id) : null;
    const x = editing || { kind, subjectId: '', title: '', date: cal.ymd(Date.now()), time: '', endTime: '', location: '', note: '' };
    const subs = [...data.subjects].sort((a, b) => a.name.localeCompare(b.name, 'hu'));
    // which class an existing zh belongs to: the stored one, or one at the same date and time
    const startClass = !editing ? '' : (data.tt?.classes || []).find(c => c.id === x.classId && c.subjectId === x.subjectId)?.id
      || classesOf(x.subjectId).find(c => cal.ymd(c.start) === x.date && tt.hm(c.start) === x.time)?.id || 'manual';
    dlgMode = 'exam';
    dlg.innerHTML = `
      <form method="dialog" class="dlg-body ex-form">
        <h2>${editing ? 'Szerkesztés' : 'Új ' + (x.kind === 'zh' ? 'zh' : 'vizsga')}</h2>
        <div class="seg" role="radiogroup" aria-label="Típus">
          ${Object.entries(ex.KINDS).map(([k, l]) => `<label><input type="radio" name="kind" value="${k}"${x.kind === k ? ' checked' : ''}><span>${l}</span></label>`).join('')}
        </div>
        <label>Tárgy
          <select name="subjectId">
            <option value="">${subs.length ? '– válassz –' : 'Még nincs órarend, írd a megnevezésbe'}</option>
            ${subs.map(s => `<option value="${s.id}"${x.subjectId === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select></label>
        <label>Megnevezés <span class="muted">(pl. 1. zh, pótzh, írásbeli)</span>
          <input type="text" name="title" value="${esc(x.title)}" maxlength="80"></label>
        <label class="ex-class">Melyik órán?
          <select name="classId"></select></label>
        <div class="ex-when">
          <label>Dátum<input type="date" name="date" value="${x.date}" required></label>
          <label>Kezdés <span class="muted">(nem kötelező)</span><input type="time" name="time" value="${x.time}"></label>
          <label>Vége<input type="time" name="endTime" value="${x.endTime}"></label>
        </div>
        <label>Helyszín<input type="text" name="location" value="${esc(x.location)}" maxlength="80"></label>
        <label>Megjegyzés <span class="muted">(anyag, mit kell vinni…)</span>
          <textarea name="note" rows="3" maxlength="500">${esc(x.note)}</textarea></label>
        <div class="row dlg-actions">
          ${editing ? '<button class="btn danger" value="delete" formnovalidate>Törlés</button>' : ''}
          <span class="grow"></span>
          <button class="btn" value="cancel" formnovalidate>Mégse</button>
          <button class="btn primary" value="save">Mentés</button>
        </div>
      </form>`;
    syncWhen(startClass);
    dlg.returnValue = '';
    dlg.showModal();
    dlg.querySelector(editing ? '[name="title"]' : '[name="subjectId"]').focus();
  }

  async function closeExam(action) {
    const f = dlg.querySelector('form');
    if (action === 'delete' && editing) {
      if (!confirm(`Törlöd: ${ex.nameOf(editing, data.byId)}?`)) { editing = null; return; }
      exams = exams.filter(x => x !== editing);
      toast('Törölve');
    } else if (action === 'save') {
      const v = Object.fromEntries(new FormData(f));
      const item = { id: editing?.id || 'e' + Date.now().toString(36), kind: v.kind, subjectId: v.subjectId, title: v.title.trim(),
        date: v.date, time: v.time, endTime: v.time ? v.endTime : '', location: v.location.trim(), note: v.note.trim(),
        classId: v.kind === 'zh' && v.classId && v.classId !== 'manual' ? v.classId : '' };
      exams = editing ? exams.map(x => x === editing ? item : x) : [...exams, item];
      toast(`${ex.KINDS[item.kind]} elmentve: ${ex.countdown(item)}`);
    } else { editing = null; return; }
    await ex.saveExams(exams);
    editing = null;
    draw();
  }

  /* ---------- events ---------- */
  el.onclick = async e => {
    const b = e.target.closest('button');
    if (e.target === dlg) { dlg.close(); return; }    // click on the dark backdrop
    if (!b) return;
    if (b.dataset.newExam) showExam(null, b.dataset.newExam);
    else if (b.dataset.exam && !dlg.open) showExam(b.dataset.exam);
    else if (b.id === 'tt-import') $('#tt-file').click();
    else if (b.dataset.week !== undefined) {
      const step = +b.dataset.week;
      weekStart = step === 0 ? tt.startOfWeek(Date.now()) : tt.addDays(weekStart, step * 7);
      drawWeek();
    } else if (b.dataset.class) showClass(b.dataset.class);
    else if (b.id === 'tt-clear') {
      if (!confirm('Törlöd az órarendet? (A tárgyak és színeik megmaradnak, és bármikor újra betöltheted a fájlt.)')) return;
      await tt.clear();
      data = await tt.load();
      weekStart = null;
      draw();
      toast('Órarend törölve');
    }
  };
  // Act when a dialog button is pressed (the form is still filled in at this point; the dialog closes right after).
  dlg.addEventListener('submit', e => {
    const action = e.submitter?.value, mode = dlgMode;
    dlgMode = null;
    if (mode === 'exam') closeExam(action);
    else if (action === 'ok') confirmImport();
    else pending = null;
  });
  el.onchange = e => {
    const t = e.target;
    if (t.id === 'tt-file') { readFile(t.files[0]); t.value = ''; }
    else if (t.closest('.ex-form')) {
      if (t.name === 'location') t.dataset.auto = '';          // typed by hand: keep it
      if (['kind', 'subjectId', 'classId'].includes(t.name)) syncWhen(t.name === 'classId' ? undefined : '');
    }
  };
  el.ondragover = e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); main.querySelector('.drop')?.classList.add('over'); } };
  el.ondrop = e => {
    e.preventDefault();
    main.querySelector('.drop')?.classList.remove('over');
    readFile(e.dataTransfer.files[0]);
  };

  draw();
  // the Kezdőlap's "Zh felvétele" link asks for the new-item dialog
  const ask = sessionStorage.getItem('ip-new-exam');
  if (ask) { sessionStorage.removeItem('ip-new-exam'); showExam(null, ask); }
  // keep the "now" line and the countdowns moving
  const timer = setInterval(() => { if (!dlg.open) draw(); }, 60_000);
  return () => clearInterval(timer);
}
