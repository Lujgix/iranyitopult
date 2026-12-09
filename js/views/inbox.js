// Beérkező: connect Gmail, check now, and see (and undo) what the app added from your e-mails.
import * as gmail from '../inbox/gmail.js';
import * as I from '../inbox/inbox.js';
import { esc, toast } from '../ui.js';

const ago = t => {
  if (!t) return 'még soha';
  const min = Math.round((Date.now() - t) / 60e3);
  if (min < 1) return 'az imént';
  if (min < 60) return `${min} perce`;
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? `ma ${d.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const STATUS = { added: '', undone: 'Visszavonva', unmatched: 'Nem sikerült besorolni', duplicate: 'Már megvolt', done: 'Elintézve' };

export async function render(el) {
  let busy = false;
  el.innerHTML = `
  <section class="page inbox">
    <div class="page-head head-row">
      <div><p class="eyebrow">Beérkező</p><h1>Fontos dolgok a leveleidből</h1></div>
      <div class="row" id="ib-actions"></div>
    </div>
    <div id="ib-status"></div>
    <div id="ib-log"></div>
  </section>`;
  const $ = s => el.querySelector(s);

  const draw = async () => {
    const box = await I.loadInbox();
    const acc = gmail.account(), live = !!gmail.token();
    $('#ib-actions').innerHTML = !acc
      ? `<button type="button" class="btn primary" data-connect ${busy ? 'disabled' : ''}>Gmail összekapcsolása</button>`
      : `<button type="button" class="btn primary" data-check ${busy ? 'disabled' : ''}>${busy ? 'Frissítés…' : 'Frissítés most'}</button>
         <button type="button" class="btn" data-disconnect>Leválasztás</button>`;
    $('#ib-status').innerHTML = !acc ? `
      <div class="empty ib-intro">
        <p><b>Kapcsold össze a Gmail-fiókodat</b>, és az app kiszűri a fontos leveleket: zh, vizsga, beadandó, befizetés, új jegy.</p>
        <ul>
          <li>A zh-k és vizsgák az Órarendbe, a határidők a Tervezőbe, a jegyek a Tanulmányokhoz kerülnek maguktól.</li>
          <li>Az app csak olvassa a leveleket, ebben a böngészőben; nem megy el semmi más szerverre.</li>
          <li>Amíg az app nyitva van, 15 percenként magától is ránéz. Ha valamit rosszul vett fel, itt visszavonhatod.</li>
        </ul>
      </div>` : `
      <div class="card ib-state">
        <p class="label"><i style="--c:${box.lastError ? 'var(--prio1)' : live ? 'var(--prio3)' : 'var(--prio2)'}"></i>Gmail · ${esc(acc.email)}</p>
        <p>Utoljára frissítve: <b>${ago(box.lastCheck)}</b>${live ? ' · amíg nyitva van, 15 percenként magától is ránéz' : ''}</p>
        ${box.lastError ? `<p class="ib-error" role="alert">Hiba: ${esc(box.lastError)}</p>` : ''}
        ${!live ? `<p class="note">A Google kb. óránként újra megerősítést kér: a „Frissítés most” gombbal folytathatod.</p>` : ''}
      </div>`;
    const open = box.log.filter(e => e.kind === 'fontos' && e.status === 'info');
    const log = box.log.filter(e => !(e.kind === 'fontos' && e.status === 'info'));
    const fmtDate = d => new Date(d + 'T12:00').toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
    $('#ib-log').innerHTML = (!box.log.length ? (acc ? '<p class="muted">Még nem került be semmi a leveleidből.</p>' : '') : '') + (open.length ? `
      <h2 class="ib-h">Fontos levelek <span class="ib-count">${open.length}</span></h2>
      <p class="note">Ezek nem zh-k, határidők vagy jegyek, de a szabályok alapján fontosnak tűnnek. Te döntöd el, mi legyen velük.</p>
      <ul class="ib-list">${open.map(e => `
        <li class="ib-item ib-important">
          <span class="ib-kind k-fontos">Fontos</span>
          <div class="ib-text">
            <b>${esc(e.summary)}</b>
            <small>${esc(e.from)} · ${ago(e.at)}${e.date ? ` · dátum a levélben: ${fmtDate(e.date)}${e.time ? ' ' + e.time : ''}` : ''}</small>
            ${e.preview ? `<span class="ib-preview">${esc(e.preview)}…</span>` : ''}
            ${e.reasons?.length ? `<span class="ib-why">Miért fontos: ${esc(e.reasons.join(', '))}</span>` : ''}
          </div>
          <div class="ib-btns">
            <a class="btn" href="${gmail.openUrl(e.msgId)}" target="_blank" rel="noopener noreferrer">Megnyitás</a>
            <button type="button" class="btn" data-task="${e.id}">Teendő lesz belőle</button>
            <button type="button" class="btn" data-handled="${e.id}">Elintézve</button>
          </div>
        </li>`).join('')}
      </ul>` : '') + (!log.length ? '' : `
      <h2 class="ib-h">Napló</h2>
      <ul class="ib-list">${log.map(e => `
        <li class="ib-item ${e.status}">
          <span class="ib-kind k-${e.kind}">${I.KIND_NAMES[e.kind] || e.kind}</span>
          <div class="ib-text">
            <b>${esc(e.summary)}</b>
            <small>${esc(e.from)} · „${esc(e.mailSubject)}” · ${ago(e.at)}</small>
          </div>
          ${e.status === 'added' ? `<button type="button" class="btn" data-undo="${e.id}">Visszavonás</button>`
            : e.status === 'done' ? `<button type="button" class="btn" data-reopen="${e.id}">Vissza a fontosakhoz</button>`
            : `<span class="ib-st">${STATUS[e.status] || ''}</span>`}
        </li>`).join('')}
      </ul>`);
  };

  const run = async fn => {
    if (busy) return;
    busy = true; await draw();
    try { await fn(); }
    catch (e) { toast(e.message || 'Nem sikerült'); }
    finally { busy = false; await draw(); }
  };

  const doCheck = async () => {
    const fresh = await I.check();
    const added = fresh.filter(e => e.status === 'added').length, important = fresh.filter(e => e.status === 'info').length;
    toast(added || important ? [added ? `${added} új tétel került be` : '', important ? `${important} fontos levél` : ''].filter(Boolean).join(', ') : 'Nincs új fontos levél');
  };

  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.matches('[data-connect]')) run(async () => {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      const email = await gmail.connect();
      toast(`Összekapcsolva: ${email}`);
      await doCheck();
    });
    else if (b.matches('[data-check]')) run(async () => {
      if (!gmail.token()) await gmail.connect();
      await doCheck();
    });
    else if (b.matches('[data-disconnect]')) {
      if (!confirm('Leválasztod a Gmailt? A már felvett tételek megmaradnak.')) return;
      gmail.disconnect(); draw(); toast('Gmail leválasztva');
    } else if (b.dataset.undo) run(async () => { if (await I.undo(b.dataset.undo)) toast('Visszavonva'); });
    else if (b.dataset.task) run(async () => { if (await I.toTask(b.dataset.task)) toast('Felvéve a Tervezőbe'); });
    else if (b.dataset.handled) run(async () => { if (await I.setHandled(b.dataset.handled)) toast('Elintézve'); });
    else if (b.dataset.reopen) run(async () => { await I.setHandled(b.dataset.reopen, false); });
  };

  await draw();
  const timer = setInterval(() => { if (!busy) draw(); }, 60e3);
  return () => clearInterval(timer);
}
