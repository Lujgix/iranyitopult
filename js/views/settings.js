// Beállítások: appearance (mode, presets, colours, sizes) and data backup.
import * as store from '../store.js';
import { PRESETS, COLOR_FIELDS, DEFAULT_SETTINGS, effectiveMode, palette } from '../theme.js';
import { AI_MODES, AI_MODELS, getKey, setKey, maskKey } from '../ai.js';
import { esc, toast } from '../ui.js';
import { load as loadTimetable } from '../timetable/data.js';

const MODES = [['light', 'Világos'], ['dark', 'Sötét'], ['auto', 'Windows szerint']];
const DENSITIES = [['compact', 'Kompakt'], ['normal', 'Normál'], ['roomy', 'Tágas']];

export async function render(el, app) {
  const { subjects } = await loadTimetable();   // also tidies up old imports

  const draw = () => {
    const s = app.settings;
    const mode = effectiveMode(s);
    const pal = palette(s, mode);
    const modeName = mode === 'dark' ? 'sötét' : 'világos';

    el.innerHTML = `
    <section class="page">
      <div class="page-head"><p class="eyebrow">Beállítások</p><h1>Kinézet és adatok</h1></div>
      <div class="settings">

        <section class="section">
          <header><h2>Mód</h2><p>Világos, sötét, vagy kövesse a Windows beállítását.</p></header>
          <div class="seg" role="group" aria-label="Mód">
            ${MODES.map(([v, l]) => `<button type="button" data-mode="${v}" aria-pressed="${s.mode === v}">${l}</button>`).join('')}
          </div>
        </section>

        <section class="section">
          <header><h2>Kész témák</h2><p>Kiindulópont egy kattintással. Témaváltáskor az egyedi színek alaphelyzetbe állnak.</p></header>
          <div class="presets">
            ${Object.entries(PRESETS).map(([key, p]) => {
              const c = p[mode];
              return `<button type="button" class="preset" data-preset="${key}" aria-pressed="${s.preset === key}">
                <span class="sw"><span style="background:${c.bg}"></span><span style="background:${c.surface}"></span><span style="background:${c.accent}"></span><span style="background:${c.text}"></span></span>
                <b>${esc(p.name)}</b></button>`;
            }).join('')}
          </div>
        </section>

        <section class="section">
          <header><h2>Egyedi színek</h2><p>Most a <b>${modeName}</b> mód színeit szerkeszted. A másik módot akkor állíthatod, ha átváltasz rá.</p></header>
          <div class="fields">
            ${COLOR_FIELDS.map(([k, label]) => `
              <div class="field">
                <input type="color" id="c-${k}" data-color="${k}" value="${pal[k]}">
                <label for="c-${k}">${label}</label>
                ${s.overrides[mode][k] ? `<button type="button" class="reset" data-reset="${k}">alap</button>` : ''}
              </div>`).join('')}
          </div>
        </section>

        <section class="section">
          <header><h2>Jelölőszínek</h2><p>A tervező 3 jelölése. A színt és a nevét is átírhatod.</p></header>
          ${s.prio.map((p, i) => `
            <div class="prio-row">
              <input type="color" data-prio-color="${i}" value="${p.color}" aria-label="${i + 1}. jelölő színe">
              <input type="text" data-prio-label="${i}" value="${esc(p.label)}" maxlength="24" aria-label="${i + 1}. jelölő neve">
            </div>`).join('')}
        </section>

        <section class="section">
          <header><h2>Tárgyszínek</h2><p>Minden tárgy saját színt kap, ez jelenik meg az órarendben és a tervezőben.</p></header>
          ${subjects.length ? subjects.map((t, i) => `
            <div class="subject-row">
              <input type="color" data-subject="${i}" value="${t.color}" aria-label="${esc(t.name)} színe">
              <span>${esc(t.name)}</span>
            </div>`).join('') : `<p class="note">Még nincsenek tárgyak. A Neptun-órarend importálása után itt jelennek meg.</p>`}
        </section>

        <section class="section" id="sec-cal">
          <header><h2>Ünnepnapok</h2><p>A nemzeti ünnepeket és munkaszüneti napokat az app magától tudja, ezeket csíkozva jelöli az órarendben.</p></header>
          <div class="fields">
            <div class="field">
              <input type="color" id="holiday-color" data-holiday-color value="${s.holidayColor}">
              <label for="holiday-color">Ünnepnapok színe</label>
            </div>
          </div>
        </section>

        <section class="section">
          <header><h2>Méret és elrendezés</h2></header>
          <div class="slider">
            <div class="top"><label for="fs">Betűméret</label><output id="fs-out">${s.fontScale}%</output></div>
            <input type="range" id="fs" min="85" max="130" step="5" value="${s.fontScale}">
          </div>
          <div class="slider">
            <div class="top"><span>Sűrűség</span></div>
            <div class="seg" role="group" aria-label="Sűrűség">
              ${DENSITIES.map(([v, l]) => `<button type="button" data-density="${v}" aria-pressed="${s.density === v}">${l}</button>`).join('')}
            </div>
          </div>
          <div class="slider">
            <div class="top"><label for="rad">Lekerekítés</label><output id="rad-out">${s.radius} px</output></div>
            <input type="range" id="rad" min="0" max="24" step="1" value="${s.radius}">
          </div>
          <div class="row"><button type="button" class="btn danger" id="reset-look">Kinézet visszaállítása alapra</button></div>
        </section>

        <section class="section">
          <header><h2>AI-segéd</h2><p>Csak akkor fut, ha te elindítod. A tesztek, vezetett példák és kártyák később érkeznek, itt választod ki, hogyan készüljenek.</p></header>
          <div class="seg" role="group" aria-label="AI mód">
            ${AI_MODES.map(([v, l]) => `<button type="button" data-ai-mode="${v}" aria-pressed="${s.ai.mode === v}">${l}</button>`).join('')}
          </div>
          <p class="note">${esc(AI_MODES.find(([v]) => v === s.ai.mode)[2])}</p>
          ${s.ai.mode === 'key' ? (() => {
            const key = getKey();
            return `
            <div class="ai-key">
              <label for="ai-key"><b>API-kulcs</b></label>
              ${key
                ? `<div class="row"><code class="keychip">${esc(maskKey(key))}</code><button type="button" class="btn danger" id="ai-clear">Kulcs törlése</button></div>`
                : `<div class="row"><input type="password" id="ai-key" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"><button type="button" class="btn primary" id="ai-save">Mentés</button></div>`}
              <p class="note">A kulcs csak ezen a gépen tárolódik, és nem kerül bele a mentésfájlba. Kulcsot a console.anthropic.com oldalon kérhetsz. A díj a te Anthropic-fiókodat terheli, a Claude-előfizetéstől függetlenül.</p>
              <p><b>Modell</b></p>
              <div class="choices">
                ${AI_MODELS.map(([id, name, desc]) => `<button type="button" class="choice" data-ai-model="${id}" aria-pressed="${s.ai.model === id}"><b>${esc(name)}</b><span>${esc(desc)}</span></button>`).join('')}
              </div>
            </div>`;
          })() : ''}
        </section>

        <section class="section">
          <header><h2>Adatok</h2><p>Minden adat ezen a gépen, a böngészőben tárolódik. Időnként ments fájlba, hogy semmi ne vesszen el.</p></header>
          <div class="row">
            <button type="button" class="btn primary" id="export">Mentés fájlba</button>
            <button type="button" class="btn" id="import">Visszatöltés fájlból</button>
            <input type="file" id="import-file" accept=".json,application/json" hidden>
          </div>
        </section>

      </div>
    </section>`;
  };

  draw();

  /* ---------- events (delegated, so they survive redraws) ---------- */
  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    const mode = effectiveMode(app.settings);

    if (t.dataset.aiMode) {
      await app.update(s => { s.ai.mode = t.dataset.aiMode; });
      draw();
      el.querySelector(`[data-ai-mode="${t.dataset.aiMode}"]`)?.focus();
    } else if (t.dataset.aiModel) {
      await app.update(s => { s.ai.model = t.dataset.aiModel; });
      draw();
      el.querySelector(`[data-ai-model="${t.dataset.aiModel}"]`)?.focus();
    } else if (t.id === 'ai-save') {
      const v = el.querySelector('#ai-key').value.trim();
      if (!v.startsWith('sk-ant-')) { toast('Ez nem tűnik Anthropic API-kulcsnak (sk-ant- kezdetű).'); return; }
      setKey(v);
      draw();
      toast('API-kulcs elmentve ezen a gépen');
    } else if (t.id === 'ai-clear') {
      if (!confirm('Törlöd az API-kulcsot erről a gépről?')) return;
      setKey('');
      draw();
      toast('API-kulcs törölve');
    } else if (t.dataset.mode) {
      await app.update(s => { s.mode = t.dataset.mode; });
      draw();
    } else if (t.dataset.preset) {
      await app.update(s => { s.preset = t.dataset.preset; s.overrides = { light: {}, dark: {} }; });
      draw();
      toast(`Téma: ${PRESETS[t.dataset.preset].name}`);
    } else if (t.dataset.reset) {
      await app.update(s => { delete s.overrides[mode][t.dataset.reset]; });
      draw();
    } else if (t.dataset.density) {
      await app.update(s => { s.density = t.dataset.density; });
      draw();
    } else if (t.id === 'reset-look') {
      if (!confirm('Visszaállítod a kinézet minden beállítását alapra? (Az órarendet és a teendőket nem érinti.)')) return;
      await app.update(s => Object.assign(s, structuredClone(DEFAULT_SETTINGS)));
      draw();
      toast('A kinézet visszaállt alapra');
    } else if (t.id === 'export') {
      await store.exportBackup();
      toast('Mentés letöltve');
    } else if (t.id === 'import') {
      el.querySelector('#import-file').click();
    }
  };

  el.oninput = e => {
    const t = e.target;
    const mode = effectiveMode(app.settings);
    if (t.dataset.color) {
      app.update(s => { s.overrides[mode][t.dataset.color] = t.value; }, { live: true });
    } else if (t.dataset.prioColor) {
      app.update(s => { s.prio[+t.dataset.prioColor].color = t.value; }, { live: true });
    } else if (t.dataset.prioLabel) {
      app.update(s => { s.prio[+t.dataset.prioLabel].label = t.value.trim() || DEFAULT_SETTINGS.prio[+t.dataset.prioLabel].label; }, { live: true });
    } else if (t.id === 'fs') {
      el.querySelector('#fs-out').textContent = t.value + '%';
      app.update(s => { s.fontScale = +t.value; }, { live: true });
    } else if (t.id === 'rad') {
      el.querySelector('#rad-out').textContent = t.value + ' px';
      app.update(s => { s.radius = +t.value; }, { live: true });
    } else if (t.dataset.holidayColor !== undefined) {
      app.update(s => { s.holidayColor = t.value; }, { live: true });
    } else if (t.dataset.subject) {
      subjects[+t.dataset.subject].color = t.value;
      store.set('subjects', subjects);
    }
  };

  // After a colour pick is finished, redraw so the "alap" (reset) links appear.
  el.onchange = async e => {
    const t = e.target;
    if (t.dataset.color) { await app.flush(); draw(); }
    if (t.id === 'import-file' && t.files[0]) {
      try {
        const backup = await store.readBackup(t.files[0]);
        const when = new Date(backup.exportedAt).toLocaleString('hu-HU');
        if (!confirm(`Visszatöltöd a mentést (${when})? Ez felülírja a jelenlegi adatokat.`)) return;
        await store.replaceAll(backup.data);
        location.reload();
      } catch (err) {
        toast(err.message);
      } finally {
        t.value = '';
      }
    }
  };
}
