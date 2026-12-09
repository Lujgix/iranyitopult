// Tanulmányok: credits and grades per semester, with weighted average and credit indexes.
// The current semester's subjects come from the imported timetable; earlier semesters are added by hand.
import * as G from '../grades/grades.js';
import * as tt from '../timetable/data.js';
import { esc, toast, debounce } from '../ui.js';

export async function render(el) {
  const g = await G.loadGrades();
  const data = await tt.load();
  if (G.syncTimetable(g, data)) await G.saveGrades(g);

  let dirty = false;
  const write = () => { dirty = false; return G.saveGrades(g).catch(() => toast('Nem sikerült menteni')); };
  const later = debounce(() => { if (dirty) write(); }, 400);
  const saveSoon = () => { dirty = true; later(); };
  const semOf = id => g.semesters.find(s => s.id === id);
  const colorOf = i => data.byId.get(i.subjectId)?.color || 'var(--muted)';

  el.innerHTML = `
  <section class="page studies">
    <div class="page-head head-row">
      <div><p class="eyebrow">Tanulmányok</p><h1>Kreditek és jegyek</h1></div>
      <div class="row"><button type="button" class="btn primary" data-add-sem>+ Félév</button></div>
    </div>
    <div id="st-total"></div>
    <div id="st-list"></div>
    <p class="muted st-help">Súlyozott átlag: Σ(kredit × jegy) / Σ kredit a jeggyel teljesített tárgyakból.
      Kreditindex: Σ(kredit × jegy) / 30 (az összesítésben 30 × a félévek száma). Korrigált kreditindex: kreditindex × teljesített kredit / felvett kredit,
      ahol felvettnek azok a tárgyak számítanak, amelyeknek már van eredménye. A pontos szabályt az egyetemed TVSZ-e adja meg.</p>
  </section>`;
  const $ = s => el.querySelector(s);

  const statsHtml = (s, label) => `
    <div class="stats st-stats" aria-label="${esc(label)}">
      <div><b>${G.fmt(s.avg)}</b>súlyozott átlag</div>
      <div><b>${s.done}</b>teljesített kredit${s.taken ? ` / ${s.taken}` : ''}</div>
      <div><b>${G.fmt(s.ki)}</b>kreditindex</div>
      <div><b>${G.fmt(s.kki)}</b>korrigált kreditindex</div>
    </div>`;

  const drawTotal = () => {
    const all = g.semesters.flatMap(s => s.items);
    $('#st-total').innerHTML = g.semesters.length > 1 && all.length
      ? `<div class="card st-total"><p class="label"><i></i>Összesen (${g.semesters.length} félév)</p>${statsHtml(G.stats(all, g.semesters.length), 'Összesítés')}</div>` : '';
  };

  const gradeSelect = i => `<select data-grade="${i.id}" aria-label="${esc(i.name)} jegye">
      <option value="">Még nincs</option>
      ${G.GRADES.map(o => `<option value="${o.v}"${String(i.grade) === String(o.v) ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
    </select>`;

  const semHtml = sem => {
    const s = G.stats(sem.items);
    const notes = [
      s.pending ? `${s.pending} tárgynak még nincs eredménye (${s.pendingCr} kredit)` : '',
      s.missingCredits ? `${s.missingCredits} tárgynál hiányzik a kredit` : ''
    ].filter(Boolean).join(' · ');
    return `
    <article class="card st-sem" data-sem="${sem.id}">
      <div class="st-sem-head">
        <input type="text" class="st-sem-name" data-sem-name value="${esc(sem.name)}" aria-label="Félév neve">
        ${sem.fromTimetable ? '<span class="badge">Órarendből</span>' : ''}
        <button type="button" class="btn danger" data-del-sem>Félév törlése</button>
      </div>
      ${sem.items.length ? `
      <div class="st-table" role="table" aria-label="${esc(sem.name)} tárgyai">
        <div class="st-row st-headrow" role="row"><span role="columnheader">Tárgy</span><span role="columnheader">Kredit</span><span role="columnheader">Jegy</span><span></span></div>
        ${sem.items.map(i => `
        <div class="st-row" role="row" data-item="${i.id}">
          <span role="cell" class="st-name">${i.subjectId
            ? `<i class="st-dot" style="--c:${colorOf(i)}"></i><span>${esc(i.name)}</span>`
            : `<input type="text" data-name="${i.id}" value="${esc(i.name)}" placeholder="Tárgy neve" aria-label="Tárgy neve">`}</span>
          <span role="cell"><input type="number" min="0" max="60" step="1" inputmode="numeric" data-credits="${i.id}" value="${i.credits ?? ''}" placeholder="–" aria-label="${esc(i.name)} kreditje"></span>
          <span role="cell">${gradeSelect(i)}</span>
          <span role="cell"><button type="button" class="icon" data-del-item="${i.id}" aria-label="${esc(i.name)} eltávolítása" title="Eltávolítás">×</button></span>
        </div>`).join('')}
      </div>` : '<p class="muted">Még nincs tárgy ebben a félévben.</p>'}
      <button type="button" class="btn" data-add-item>+ Tárgy</button>
      ${statsHtml(s, sem.name + ' összesítése')}
      ${notes ? `<p class="note">${esc(notes)}</p>` : ''}
    </article>`;
  };

  const draw = () => {
    $('#st-list').innerHTML = g.semesters.length ? g.semesters.map(semHtml).join('') : `
      <div class="empty"><p><b>Még nincs félév.</b></p>
        <p class="muted">Ha betöltöd a Neptun-órarendet, az aktuális félév tárgyai maguktól megjelennek itt.
        Korábbi félévet a „+ Félév” gombbal vehetsz fel.</p></div>`;
    drawTotal();
  };

  // refresh only one semester's numbers while typing, so the focus stays in the field
  const refreshStats = semId => {
    const card = el.querySelector(`[data-sem="${semId}"]`);
    if (!card) return;
    const fresh = document.createElement('div');
    fresh.innerHTML = semHtml(semOf(semId));
    const newCard = fresh.firstElementChild;
    card.querySelector('.st-stats').replaceWith(newCard.querySelector('.st-stats'));
    card.querySelector('.note')?.remove();
    const note = newCard.querySelector('.note');
    if (note) card.append(note);
    drawTotal();
  };

  const itemAt = node => {
    const sem = semOf(node.closest('[data-sem]')?.dataset.sem);
    return { sem, item: sem?.items.find(i => i.id === node.closest('[data-item]')?.dataset.item) };
  };

  el.oninput = e => {
    const n = e.target;
    if (n.matches('[data-sem-name]')) {
      const sem = semOf(n.closest('[data-sem]').dataset.sem);
      sem.name = n.value; saveSoon(); return;
    }
    const { sem, item } = itemAt(n);
    if (!item) return;
    if (n.dataset.credits !== undefined) {
      const v = n.value === '' ? null : Math.max(0, Math.min(60, Math.round(Number(n.value))));
      item.credits = Number.isFinite(v) ? v : null;
    } else if (n.dataset.name !== undefined) item.name = n.value;
    else return;
    saveSoon(); refreshStats(sem.id);
  };

  el.onchange = e => {
    const n = e.target;
    if (n.dataset.grade === undefined) return;
    const { sem, item } = itemAt(n);
    if (!item) return;
    item.grade = n.value === '' ? null : n.value === 'T' ? 'T' : Number(n.value);
    saveSoon(); refreshStats(sem.id);
  };

  el.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.matches('[data-add-sem]')) {
      const name = g.semesters.length ? 'Korábbi félév' : G.semesterName(Date.now());
      g.semesters.push({ id: G.newId(), name, fromTimetable: null, removed: [], items: [] });
      await G.saveGrades(g); draw();
      el.querySelector(`[data-sem="${g.semesters.at(-1).id}"] [data-sem-name]`)?.select();
      return;
    }
    const sem = semOf(b.closest('[data-sem]')?.dataset.sem);
    if (!sem) return;
    if (b.matches('[data-add-item]')) {
      const item = { id: G.newId(), subjectId: null, name: '', credits: null, grade: null };
      sem.items.push(item);
      await G.saveGrades(g); draw();
      el.querySelector(`[data-name="${item.id}"]`)?.focus();
    } else if (b.dataset.delItem) {
      const item = sem.items.find(i => i.id === b.dataset.delItem);
      if (!item) return;
      sem.items = sem.items.filter(i => i !== item);
      if (item.subjectId && !sem.removed.includes(item.subjectId)) sem.removed.push(item.subjectId);
      await G.saveGrades(g); draw();
      toast(`${item.name || 'Tárgy'} eltávolítva`);
    } else if (b.matches('[data-del-sem]')) {
      if (!confirm(`Biztosan törlöd: ${sem.name}? A tárgyai és jegyei is törlődnek.`)) return;
      g.semesters = g.semesters.filter(s => s !== sem);
      // a timetable semester would come straight back on the next visit, so remember it was deleted
      if (sem.fromTimetable && !g.dismissed.includes(sem.fromTimetable)) g.dismissed.push(sem.fromTimetable);
      await G.saveGrades(g); draw();
    }
  };

  draw();
  return () => { if (dirty) write(); };
}
