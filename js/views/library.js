// Könyvtár: semesters › subjects › files as tiles, search inside files, and a side panel with the contents.
import * as lib from '../library/lib.js';
import { KINDS, COLORS, TEXT_EXT, norm, state, accessMode } from '../library/lib.js';
import { openInBrowser, canOpenNative } from '../library/fsaccess.js';
import { esc, toast } from '../ui.js';

// Where the user is, kept while switching tabs.
const view = { sem: null, sub: null, kind: 'all', q: '' };
const RESCAN_MS = 60_000;              // while open, look for new files every minute
const BROWSER_VIEWABLE = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'md', 'csv']);

const fmtSize = b => (b > 1e6 ? (b / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
const fmtDate = ms => (ms ? new Date(ms).toLocaleDateString('hu-HU', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const extLabel = f => esc((f.ext || '?').slice(0, 4).toUpperCase());
const kindCounts = files => {
  const c = {};
  files.forEach(f => { c[f.kind] = (c[f.kind] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
};
const kbar = files => `<span class="kbar">${kindCounts(files).map(([k, v]) => `<i style="width:${v / files.length * 100}%;background:${KINDS[k][1]}"></i>`).join('')}</span>`;
const chips = (files, max = 4) => kindCounts(files).slice(0, max)
  .map(([k, v]) => `<span class="chip" style="--c:${KINDS[k][1]}"><i></i>${v} ${esc(KINDS[k][0].toLowerCase())}</span>`).join('');

export async function render(el) {
  el.innerHTML = `
  <section class="page lib">
    <div class="lib-top">
      <div class="page-head"><p class="eyebrow">Könyvtár</p><h1 id="lib-title">Tananyagok</h1></div>
      <div class="row lib-actions">
        <input type="search" id="lib-q" placeholder="Keresés a fájlnevekben és a fájlok tartalmában…" aria-label="Keresés a könyvtárban" value="${esc(view.q)}">
        <button type="button" class="btn" id="lib-refresh">Frissítés</button>
        <button type="button" class="btn" id="lib-folder">Mappa</button>
      </div>
      <p class="note lib-status" id="lib-status"></p>
    </div>
    <div id="lib-main"></div>
  </section>
  <div class="scrim" id="lib-scrim"></div>
  <aside class="drawer" id="lib-drawer" aria-label="Fájl tartalma">
    <header>
      <div class="l1"><span class="doc" id="d-icon"></span><div style="flex:1"><h3 id="d-title"></h3><p class="note" id="d-meta"></p></div>
        <button type="button" class="icon" id="d-close" aria-label="Bezárás">✕</button></div>
      <div class="row" id="d-acts"></div>
      <input type="search" id="d-q" placeholder="Keresés ebben a fájlban…" aria-label="Keresés a fájlban">
    </header>
    <div class="dbody" id="d-body"></div>
  </aside>`;

  const $ = s => el.querySelector(s);
  const main = $('#lib-main');
  let cur = null, curParts;

  /* ---------- status line ---------- */
  function drawStatus() {
    const s = $('#lib-status');
    const ready = state.status === 'ready';
    $('#lib-q').disabled = !ready;
    $('#lib-refresh').hidden = !state.root || state.status === 'nopermission';
    $('#lib-folder').hidden = !state.root;
    if (state.status === 'scanning') { s.textContent = 'Mappák beolvasása…'; return; }
    if (!ready) { s.textContent = ''; return; }
    const { done, total } = state.idx;
    s.innerHTML = `<span>📁 ${esc(state.rootName)} · ${state.files.length} fájl</span>` +
      (total && done < total
        ? `<span>Tartalom indexelése: ${done}/${total}</span><span class="pbar"><i style="width:${done / total * 100}%"></i></span>`
        : total ? '<span>Minden fájl tartalma kereshető</span>' : '') +
      (accessMode === 'snapshot' ? '<span>Új fájlokhoz nyomd meg a Frissítést, és válaszd ki újra a mappát.</span>' : '');
  }

  /* ---------- screens before the library is ready ---------- */
  const setupTree = `
    <div class="tree">
      <span>📁 Egyetem <span class="note" style="display:inline">← ezt válaszd ki</span></span>
      <span class="d1">📁 2026-27 ősz</span><span class="d2">📁 Analízis I</span>
      <span class="d3">eloadas_01.pptx, zh1_feladatsor.pdf …</span><span class="d2">📁 Programozás</span>
      <span class="d1">📁 2027 tavasz</span>
    </div>`;

  function drawGate() {
    const st = state.status;
    if (st === 'unsupported') {
      main.innerHTML = `<div class="empty"><h2>Ez a böngésző nem tud mappát olvasni</h2><p class="muted">Nyisd meg az Irányítópultot Microsoft Edge-ben vagy Google Chrome-ban.</p></div>`;
    } else if (st === 'none') {
      main.innerHTML = `<div class="setup">
        <h2>Hol vannak a tananyagaid?</h2>
        <p>Válaszd ki azt a mappát, amelyben a félévek mappái vannak. Az app csak olvassa a fájlokat: semmit nem módosít, és semmit nem tölt fel.</p>
        ${setupTree}
        <p><button type="button" class="btn primary" id="lib-pick">Mappa kiválasztása</button></p>
        <p class="note">Ha nincsenek félév-mappáid, a tárgyak mappáit tartalmazó mappát is kiválaszthatod.</p>
        ${accessMode === 'snapshot' ? `<p class="note"><b>Ebben a böngészőben (például Brave-ben)</b> a böngésző azt kérdezi majd, hogy „feltöltöd-e” a fájlokat. Ez csak a szokásos megfogalmazása: a fájlok nem kerülnek fel az internetre, csak ez az oldal olvassa be őket a gépeden. Itt minden indításkor újra ki kell választani a mappát.<br>
          Tipp Brave-hez: a <code>brave://flags/#file-system-access-api</code> beállítás bekapcsolásával a böngésző megjegyzi a mappát, és az új fájlokat is magától észreveszi.</p>` : ''}</div>`;
    } else if (st === 'nopermission') {
      main.innerHTML = `<div class="empty"><h2>Engedély kell a mappához</h2>
        <p class="muted">A böngésző biztonsági okból újra megkérdezi, hogy olvashatja-e a(z) „${esc(state.rootName)}” mappát.</p>
        <p><button type="button" class="btn primary" id="lib-grant">Hozzáférés megadása</button></p></div>`;
    } else if (st === 'error') {
      main.innerHTML = `<div class="empty"><h2>Nem sikerült beolvasni a mappát</h2>
        <p class="muted">Lehet, hogy áthelyezted vagy átnevezted. Válaszd ki újra.</p>
        <p><button type="button" class="btn primary" id="lib-pick">Mappa kiválasztása</button></p></div>`;
    } else {
      main.innerHTML = '<p class="muted">Betöltés…</p>';
    }
  }

  /* ---------- library views ---------- */
  const crumbs = () => {
    const t = state.tree;
    if (state.flat) return view.sub !== null
      ? `<nav class="crumbs"><button type="button" class="link" data-go="root">Tárgyak</button> › <span>${esc(t[0].subjects[view.sub].name)}</span></nav>` : '';
    return `<nav class="crumbs"><button type="button" class="link" data-go="root">Félévek</button>${
      view.sem !== null ? ` › <button type="button" class="link" data-go="sem">${esc(t[view.sem].name)}</button>` : ''}${
      view.sub !== null ? ` › <span>${esc(t[view.sem].subjects[view.sub].name)}</span>` : ''}</nav>`;
  };

  const fileTile = f => `
    <button type="button" class="ltile ftile" data-file="${f.i}">
      <span class="top2"><span class="doc" style="background:${KINDS[f.kind][1]}">${extLabel(f)}</span><strong>${esc(f.name.replace(/\.[^.]+$/, ''))}</strong></span>
      ${f.rel ? `<span class="meta">${esc(f.rel)}</span>` : ''}
      <span class="meta">${esc(KINDS[f.kind][0])} · ${fmtSize(f.size)}${f.mtime ? ' · ' + fmtDate(f.mtime) : ''}</span>
    </button>`;

  function snippet(text, ntext, pos, len) {
    if (ntext.length !== text.length) return esc(text.slice(0, 160));
    const a = Math.max(0, pos - 70), b = Math.min(text.length, pos + len + 90);
    return (a ? '…' : '') + esc(text.slice(a, pos)) + '<mark>' + esc(text.slice(pos, pos + len)) + '</mark>' + esc(text.slice(pos + len, b)) + (b < text.length ? '…' : '');
  }

  function drawSearch() {
    const res = lib.search(view.q), t = norm(view.q);
    const pending = state.idx.total && state.idx.done < state.idx.total;
    main.innerHTML = `
      <div class="lhead"><div><h2>„${esc(view.q)}”</h2>
        <div class="stats"><span><b>${res.length}</b>fájlban</span><span><b>${res.reduce((a, r) => a + r.hits.reduce((x, h) => x + h.c, 0), 0)}</b>előfordulás a tartalomban</span></div>
        ${pending ? `<p class="note">Az indexelés még tart (${state.idx.done}/${state.idx.total}), a találatok bővülnek.</p>` : ''}</div></div>
      ${res.length ? `<ul class="results">${res.slice(0, 200).map(r => `
        <li class="res"><button type="button" data-file="${r.f.i}" data-withq="1">
          <span class="doc" style="background:${KINDS[r.f.kind][1]}">${extLabel(r.f)}</span>
          <span style="flex:1"><strong>${esc(r.f.name)}</strong>
            <span class="where">${esc(r.f.sem)} › ${esc(r.f.sub)}${r.f.rel ? ' › ' + esc(r.f.rel) : ''}</span>
            ${r.hits.slice(0, 3).map(h => `<span class="snip">${h.p.label ? `<b>${esc(h.p.label)}:</b> ` : ''}${snippet(h.p.text, h.p.n, h.i, t.length)}</span>`).join('')}
            ${r.hits.length > 3 ? `<span class="snip">+ még ${r.hits.length - 3} helyen</span>` : ''}
          </span></button></li>`).join('')}</ul>`
      : `<div class="empty"><h2>Nincs találat</h2><p class="muted">${pending ? 'Várj egy kicsit, amíg az indexelés befejeződik, vagy próbálj' : 'Próbálj'} más kulcsszót.</p></div>`}`;
  }

  function drawLibrary() {
    if (view.q) { drawSearch(); return; }
    const tree = state.tree;
    if (view.sem !== null && !tree[view.sem]) view.sem = null;
    if (state.flat && tree.length) view.sem = 0;

    if (view.sem === null) {
      view.sub = null;
      main.innerHTML = tree.length ? `
        <div class="lhead"><div><h2>Félévek</h2><div class="stats">
          <span><b>${tree.length}</b>félév</span><span><b>${tree.reduce((a, s) => a + s.subjects.filter(x => !x.loose).length, 0)}</b>tárgy</span><span><b>${state.files.length}</b>fájl</span></div></div></div>
        <div class="lgrid big">${tree.map((s, i) => {
          const fs = s.subjects.flatMap(x => x.files);
          return `<button type="button" class="ltile" style="--c:${COLORS[i % COLORS.length]}" data-sem="${i}"><span class="tabmark"></span>
            <h3>${esc(s.name)}</h3><span class="meta">${s.subjects.filter(x => !x.loose).length} tárgy · ${fs.length} fájl</span>
            <span class="chips">${chips(fs)}</span>${fs.length ? kbar(fs) : ''}</button>`;
        }).join('')}</div>`
        : `<div class="empty"><h2>Üres a mappa</h2><p class="muted">Hozz létre benne egy mappát minden félévnek, azokban pedig egyet minden tárgynak, majd nyomd meg a Frissítés gombot.</p></div>`;
      return;
    }

    const sem = tree[view.sem];
    if (view.sub === null || !sem.subjects[view.sub]) {
      view.sub = null;
      const fs = sem.subjects.flatMap(x => x.files);
      main.innerHTML = crumbs() + `
        <div class="lhead"><div><h2>${esc(sem.name)}</h2><div class="stats">
          <span><b>${sem.subjects.filter(x => !x.loose).length}</b>tárgy</span><span><b>${fs.length}</b>fájl</span>
          ${kindCounts(fs).slice(0, 3).map(([k, v]) => `<span><b>${v}</b>${esc(KINDS[k][0].toLowerCase())}</span>`).join('')}</div></div></div>
        <div class="lgrid">${sem.subjects.map((s, i) => {
          const last = Math.max(0, ...s.files.map(f => f.mtime));
          return `<button type="button" class="ltile" style="--c:${s.color}" data-sub="${i}"><span class="tabmark"></span>
            <h3>${esc(s.name)}</h3><span class="meta">${s.files.length} fájl${last ? ' · frissítve ' + fmtDate(last) : ''}</span>
            <span class="chips">${chips(s.files) || '<span class="chip">üres mappa</span>'}</span>${s.files.length ? kbar(s.files) : ''}</button>`;
        }).join('') || '<div class="empty"><h2>Nincs tárgy-mappa</h2><p class="muted">Hozz létre almappákat a tárgyaidnak ebben a félévben.</p></div>'}</div>
        ${state.flat ? '<p class="note" style="margin-top:28px;max-width:70ch">Tipp: ha a tárgyak mappáit félév-mappákba teszed (például „2026-27 ősz” vagy „1. félév”), a könyvtár félévenként, külön csempéken mutatja őket.</p>' : ''}`;
      return;
    }

    const sub = sem.subjects[view.sub], kinds = kindCounts(sub.files);
    if (view.kind !== 'all' && !kinds.some(k => k[0] === view.kind)) view.kind = 'all';
    const shown = sub.files.filter(f => view.kind === 'all' || f.kind === view.kind)
      .sort((a, b) => `${a.rel}/${a.name}`.localeCompare(`${b.rel}/${b.name}`, 'hu', { numeric: true }));
    main.innerHTML = crumbs() + `
      <div class="lhead" style="border-left:8px solid ${sub.color};padding-left:18px"><div><h2>${esc(sub.name)}</h2><div class="stats">
        <span><b>${sub.files.length}</b>fájl</span>${kinds.map(([k, v]) => `<span><b>${v}</b>${esc(KINDS[k][0].toLowerCase())}</span>`).join('')}</div></div></div>
      ${kinds.length > 1 ? `<div class="filters">${[['all', 'Mind'], ...kinds.map(([k, v]) => [k, `${KINDS[k][0]} (${v})`])]
        .map(([k, v]) => `<button type="button" data-kind="${k}" aria-pressed="${view.kind === k}">${esc(v)}</button>`).join('')}</div>` : ''}
      ${shown.length ? `<div class="lgrid">${shown.map(fileTile).join('')}</div>`
        : '<div class="empty"><h2>Üres mappa</h2><p class="muted">Tegyél fájlokat ebbe a tárgy-mappába; az app magától észreveszi őket.</p></div>'}`;
  }

  function draw() {
    drawStatus();
    if (state.status === 'ready') drawLibrary();
    else drawGate();
  }

  /* ---------- side panel ---------- */
  async function openFile(f, withQ) {
    cur = f; curParts = undefined;
    $('#d-icon').textContent = (f.ext || '?').slice(0, 4).toUpperCase();
    $('#d-icon').style.background = KINDS[f.kind][1];
    $('#d-title').textContent = f.name;
    $('#d-meta').textContent = [`${f.sem} › ${f.sub}${f.rel ? ' › ' + f.rel : ''}`, KINDS[f.kind][0], fmtSize(f.size), fmtDate(f.mtime)].filter(Boolean).join(' · ');
    $('#d-acts').innerHTML = BROWSER_VIEWABLE.has(f.ext)
      ? '<button type="button" class="btn primary" id="d-open">Megnyitás új lapon</button>'
      : `<p class="note">${canOpenNative ? '' : 'Saját programjában (például PowerPointban) majd a Windows-programos változatban lehet megnyitni.'}</p>`;
    $('#d-q').value = withQ ? view.q : '';
    $('#lib-drawer').classList.add('on');
    $('#lib-scrim').classList.add('on');
    $('#d-close').focus();

    const body = $('#d-body');
    if (f.kind === 'img') {
      body.innerHTML = '<p class="note">Kép betöltése…</p>';
      try {
        const file = await f.handle.getFile();
        if (cur !== f) return;
        const url = URL.createObjectURL(file);
        body.innerHTML = `<div class="prev"><img src="${url}" alt="${esc(f.name)}"></div>`;
      } catch { body.innerHTML = '<p class="note">A képet nem sikerült betölteni.</p>'; }
      return;
    }
    if (!TEXT_EXT.has(f.ext)) {
      body.innerHTML = `<div class="empty"><h2>Nincs előnézet</h2><p class="muted">${['ppt', 'doc', 'xls'].includes(f.ext)
        ? `A régi Office-formátum (.${esc(f.ext)}) tartalmát nem tudom kiolvasni. Mentsd el .${esc(f.ext)}x formátumban, és kereshető lesz.`
        : 'Ennek a fájltípusnak a tartalmát nem tudom megjeleníteni.'}</p></div>`;
      return;
    }
    body.innerHTML = '<p class="note">Tartalom beolvasása…</p>';
    const parts = await lib.partsOf(f);
    if (cur !== f) return;
    curParts = parts;
    drawParts(true);
  }

  function drawParts(scroll) {
    const body = $('#d-body'), parts = curParts, t = norm($('#d-q').value.trim());
    if (parts === null) { body.innerHTML = '<div class="empty"><h2>Nem olvasható</h2><p class="muted">A fájl tartalmát nem sikerült kiolvasni (lehet sérült vagy jelszavas), vagy nincs internet a kiolvasó betöltéséhez.</p></div>'; return; }
    if (!parts?.length) { body.innerHTML = `<div class="empty"><h2>Nincs szöveg</h2><p class="muted">${cur.ext === 'pdf' ? 'Ez a PDF valószínűleg szkennelt kép, nincs benne kereshető szöveg.' : 'Nem találtam szöveget a fájlban.'}</p></div>`; return; }
    let hitN = 0;
    body.innerHTML = '<p class="note" id="hit-info"></p>' + parts.map((p, k) => {
      let html = esc(p.text), hit = false;
      if (t && p.n.length === p.text.length && p.n.includes(t)) {
        hit = true;
        let out = '', i = 0, j;
        while ((j = p.n.indexOf(t, i)) >= 0) { out += esc(p.text.slice(i, j)) + '<mark>' + esc(p.text.slice(j, j + t.length)) + '</mark>'; i = j + t.length; hitN++; }
        html = out + esc(p.text.slice(i));
      } else if (t && p.n.includes(t)) { hit = true; hitN++; }
      return `<div class="part${hit ? ' hit' : ''}">${p.label ? `<h4>${esc(p.label)}</h4>` : ''}<p>${html}</p></div>`;
    }).join('');
    $('#hit-info').textContent = t ? (hitN ? `${hitN} találat` : 'Nincs találat ebben a fájlban')
      : `${parts.length} ${cur.ext === 'pptx' ? 'dia' : cur.ext === 'pdf' ? 'oldal' : 'rész'}`;
    if (scroll && t) body.querySelector('.part.hit')?.scrollIntoView({ block: 'start' });
  }

  function closeDrawer() {
    $('#lib-drawer').classList.remove('on');
    $('#lib-scrim').classList.remove('on');
    cur = null;
  }

  /* ---------- events ---------- */
  el.onclick = async e => {
    const b = e.target.closest('button');
    if (e.target.id === 'lib-scrim') { closeDrawer(); return; }
    if (!b) return;
    if (b.id === 'd-close') closeDrawer();
    else if (b.id === 'd-open' && cur) openInBrowser(cur.handle).catch(() => toast('Nem sikerült megnyitni'));
    else if (b.id === 'lib-pick' || b.id === 'lib-folder') {
      try { await lib.choose(); view.sem = view.sub = null; view.kind = 'all'; }
      catch (err) { if (err.name !== 'AbortError') toast('Nem sikerült megnyitni a mappát'); }
    } else if (b.id === 'lib-grant') lib.grant();
    else if (b.id === 'lib-refresh') {
      let added;
      if (accessMode === 'snapshot') {
        try { added = await lib.choose(); } catch (err) { if (err.name !== 'AbortError') toast('Nem sikerült beolvasni a mappát'); return; }
      } else added = await lib.scan({ quiet: true });
      if (added && !added.length) toast('Frissítve, nincs új fájl');
    }
    else if (b.dataset.sem !== undefined) { view.sem = +b.dataset.sem; view.sub = null; drawLibrary(); scrollTo(0, 0); }
    else if (b.dataset.sub !== undefined) { view.sub = +b.dataset.sub; view.kind = 'all'; drawLibrary(); scrollTo(0, 0); }
    else if (b.dataset.kind) { view.kind = b.dataset.kind; drawLibrary(); }
    else if (b.dataset.file !== undefined) { const f = state.files[+b.dataset.file]; if (f) openFile(f, !!b.dataset.withq); }
    else if (b.dataset.go) { if (b.dataset.go === 'root') view.sem = null; view.sub = null; drawLibrary(); }
  };

  let qTimer;
  el.oninput = e => {
    if (e.target.id === 'lib-q') {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { view.q = e.target.value.trim(); drawLibrary(); }, 150);
    } else if (e.target.id === 'd-q' && cur && curParts !== undefined) drawParts(true);
  };

  const onKey = e => { if (e.key === 'Escape' && cur) closeDrawer(); };
  document.addEventListener('keydown', onKey);

  /* ---------- keep up to date ---------- */
  const off = lib.onChange((what, info) => {
    if (what === 'index') { drawStatus(); if (view.q) drawSearch(); return; }
    if (what === 'tree' && info?.added?.length) {
      const n = info.added.length;
      toast(n === 1 ? `Új fájl: ${info.added[0].name}` : `${n} új fájl érkezett`);
    }
    if (!cur) draw(); else drawStatus();
  });
  const fresh = () => {
    if (accessMode === 'live' && state.status === 'ready' && document.visibilityState === 'visible') lib.scan({ quiet: true });
  };
  const timer = setInterval(fresh, RESCAN_MS);
  const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - state.lastScan > 15_000) fresh(); };
  document.addEventListener('visibilitychange', onVisible);

  await lib.init();
  draw();
  if (state.status === 'ready' && Date.now() - state.lastScan > 15_000) fresh();

  // called by the app when leaving this tab
  return () => {
    off();
    clearInterval(timer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
