// Reads iCalendar (.ics) files, such as the Neptun timetable export, into a flat list of class times.
// Handles folded lines, escaped text, UTC / local / TZID times, weekly or daily repeats (RRULE) and EXDATE.

const MAX_OCCURRENCES = 400;
const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function unfold(text) {
  return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

const unescape = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// "DTSTART;TZID=Europe/Budapest:20260908T081500" -> { name, params, value }
function parseLine(line) {
  const i = line.indexOf(':');
  if (i < 0) return null;
  const [name, ...rest] = line.slice(0, i).split(';');
  const params = {};
  for (const p of rest) { const [k, v] = p.split('='); params[k.toUpperCase()] = v; }
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}

/** Date-time value -> epoch ms. UTC ("Z") is converted; TZID and floating times are taken as this
 *  computer's local time (the timetable is Hungarian, and so is the computer). All-day -> null. */
function toTime(value, params = {}) {
  if (params.VALUE === 'DATE' || /^\d{8}$/.test(value)) return null;
  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '0', z] = m;
  return z ? Date.UTC(+y, mo - 1, +d, +h, +mi, +s) : new Date(+y, mo - 1, +d, +h, +mi, +s).getTime();
}

function parseRule(v) {
  const r = {};
  for (const part of v.split(';')) { const [k, val] = part.split('='); r[k.toUpperCase()] = val; }
  return r;
}

// Expand one repeating event into its occurrences (local wall-clock time is kept across DST changes).
function expand(startMs, rule, exdates) {
  const freq = rule.FREQ;
  if (freq !== 'WEEKLY' && freq !== 'DAILY') return [startMs];
  const interval = Math.max(1, +(rule.INTERVAL || 1));
  const until = rule.UNTIL ? (toTime(rule.UNTIL.length === 8 ? rule.UNTIL + 'T235959' : rule.UNTIL) ?? Infinity) : Infinity;
  const count = rule.COUNT ? +rule.COUNT : Infinity;
  const first = new Date(startMs);
  const byDay = freq === 'WEEKLY' && rule.BYDAY
    ? rule.BYDAY.split(',').map(d => DAYS[d.slice(-2)]).filter(d => d !== undefined)
    : [first.getDay()];
  const out = [];
  // walk day by day from the first occurrence's week
  const weekStart = new Date(first); weekStart.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  for (let dayN = 0; out.length < Math.min(count, MAX_OCCURRENCES) && dayN < 800; dayN++) {
    const day = new Date(weekStart); day.setDate(weekStart.getDate() + dayN);
    day.setHours(first.getHours(), first.getMinutes(), first.getSeconds(), 0);
    const t = day.getTime();
    if (t < startMs) continue;
    if (t > until) break;
    const weekIndex = Math.floor(dayN / 7);
    const ok = freq === 'DAILY'
      ? Math.round((t - startMs) / 864e5) % interval === 0
      : weekIndex % interval === 0 && byDay.includes(day.getDay());
    if (!ok) continue;
    out.push(t);                                   // COUNT includes excluded dates, per the standard
  }
  return out.filter(t => !exdates.has(t));
}

/** Returns { events: [{ uid, title, start, end, location, description }], skipped } */
export function parseICS(text) {
  const lines = unfold(text);
  const events = [];
  let cur = null, skipped = 0;
  for (const raw of lines) {
    if (raw === 'BEGIN:VEVENT') { cur = { exdates: new Set() }; continue; }
    if (raw === 'END:VEVENT') {
      if (cur && cur.start != null) {
        const dur = (cur.end ?? cur.start + 90 * 60e3) - cur.start;
        const times = cur.rrule ? expand(cur.start, cur.rrule, cur.exdates) : [cur.start];
        times.forEach((t, i) => events.push({
          uid: `${cur.uid || events.length}#${i}`, title: cur.title || 'Óra', start: t, end: t + dur,
          location: cur.location || '', description: cur.description || ''
        }));
      } else if (cur) skipped++;
      cur = null;
      continue;
    }
    if (!cur) continue;
    const p = parseLine(raw);
    if (!p) continue;
    if (p.name === 'DTSTART') cur.start = toTime(p.value, p.params);
    else if (p.name === 'DTEND') cur.end = toTime(p.value, p.params);
    else if (p.name === 'SUMMARY') cur.title = unescape(p.value);
    else if (p.name === 'LOCATION') cur.location = unescape(p.value);
    else if (p.name === 'DESCRIPTION') cur.description = unescape(p.value);
    else if (p.name === 'UID') cur.uid = p.value;
    else if (p.name === 'RRULE') cur.rrule = parseRule(p.value);
    else if (p.name === 'EXDATE') p.value.split(',').forEach(v => { const t = toTime(v, p.params); if (t != null) cur.exdates.add(t); });
  }
  events.sort((a, b) => a.start - b.start);
  return { events, skipped };
}
