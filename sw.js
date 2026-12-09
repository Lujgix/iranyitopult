// Offline support: keeps a copy of the app's files. Online it always fetches the newest version first.
const CACHE = 'iranyitopult-v25';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/theme.js', 'js/ui.js', 'js/modules.js', 'js/ai.js',
  'js/views/home.js', 'js/views/planner.js', 'js/views/studies.js', 'js/grades/grades.js', 'js/views/inbox.js', 'js/inbox/inbox.js', 'js/inbox/gmail.js', 'js/inbox/parse.js', 'js/views/tiles-extra.js', 'js/planner/tasks.js', 'js/views/settings.js', 'js/views/library.js',
  'js/library/lib.js', 'js/library/fsaccess.js', 'js/library/extract.js',
  'js/views/timetable.js', 'js/timetable/ics.js', 'js/timetable/data.js', 'js/calendar/cal.js', 'js/timetable/exams.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('index.html')))
  );
});
