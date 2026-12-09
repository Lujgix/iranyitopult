// App shell: loads settings, applies the theme, builds the menu and switches between tabs.
import * as store from './store.js';
import { applyTheme, followSystem, withDefaults } from './theme.js';
import { MODULES, START } from './modules.js';
import { debounce, esc, toast } from './ui.js';
import * as home from './views/home.js';
import * as planner from './views/planner.js';
import * as studies from './views/studies.js';
import * as inboxView from './views/inbox.js';
import { startAuto } from './inbox/inbox.js';
import * as settingsView from './views/settings.js';
import * as library from './views/library.js';
import * as timetable from './views/timetable.js';

const VIEWS = { kezdolap: home, orarend: timetable, tervezo: planner, tanulmanyok: studies, beerkezo: inboxView, konyvtar: library, beallitasok: settingsView };
let leaveView = null;   // cleanup returned by the current view (timers, listeners)

const view = document.getElementById('view');
const nav = document.querySelector('.tabs');
let dirty = false;   // settings changed but not yet written to storage

const app = {
  settings: withDefaults(await store.get('settings').catch(() => null)),

  // Change settings: the look updates at once; saving waits a moment while sliders are dragged.
  async update(mutate, { live = false } = {}) {
    mutate(app.settings);
    applyTheme(app.settings);
    if (live) { dirty = true; saveSoon(); return; }
    await save();
  },

  flush: () => (dirty ? save() : Promise.resolve())
};

async function save() {
  dirty = false;
  try { await store.set('settings', structuredClone(app.settings)); }
  catch { toast('Nem sikerült menteni a beállításokat'); }
}
const saveSoon = debounce(() => { if (dirty) save(); }, 350);

const currentRoute = () => {
  const want = location.hash.replace(/^#\/?/, '');
  return VIEWS[want] ? want : START;
};

async function show() {
  const route = currentRoute();
  if (location.hash !== `#/${route}`) history.replaceState(null, '', `#/${route}`);
  nav.innerHTML = Object.entries(MODULES).map(([k, name]) =>
    `<a href="#/${k}"${k === route ? ' aria-current="page"' : ''}>${esc(name)}</a>`).join('');
  for (const ev of ['onclick', 'oninput', 'onchange', 'ondragstart', 'ondragover', 'ondrop', 'ondragend', 'onsubmit']) view[ev] = null;
  if (leaveView) { leaveView(); leaveView = null; }
  const cleanup = await VIEWS[route].render(view, app, route);
  if (typeof cleanup === 'function') leaveView = cleanup;
  document.title = route === START ? 'Irányítópult' : `${MODULES[route]} · Irányítópult`;
}

applyTheme(app.settings);
followSystem(() => app.settings, () => { if (currentRoute() === 'beallitasok') show(); });
addEventListener('hashchange', show);
addEventListener('pagehide', () => { if (dirty) save(); });
store.askPersistent();
await show();
// new mail is checked quietly while the app is open; redraw the page if something came in
startAuto(fresh => { if (fresh?.length && ['kezdolap', 'beerkezo', 'orarend', 'tervezo', 'tanulmanyok'].includes(currentRoute())) show(); });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
