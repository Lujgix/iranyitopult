// Hungarian public holidays, computed for any year (no internet needed).

/** 'YYYY-MM-DD' in local time */
export const ymd = t => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function easter(y) {            // Gregorian Easter Sunday (anonymous algorithm)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

// Days moved by government decree (published yearly). 'munkanap' = a Saturday that is a working day,
// 'pihenonap' = a weekday that is a day off. Add new years here as they are published.
const MOVED = {
  2026: [['2026-01-02', 'pihenonap'], ['2026-01-10', 'munkanap'], ['2026-08-08', 'munkanap'], ['2026-08-21', 'pihenonap'], ['2026-12-12', 'munkanap']]
};

const cache = new Map();
/** Map 'YYYY-MM-DD' → { name, kind: 'unnep' | 'pihenonap' | 'munkanap' } */
export function holidays(y) {
  if (cache.has(y)) return cache.get(y);
  const m = new Map();
  const add = (date, name) => m.set(ymd(date), { name, kind: 'unnep' });
  const e = easter(y), plus = n => new Date(e.getFullYear(), e.getMonth(), e.getDate() + n);
  add(new Date(y, 0, 1), 'Újév');
  add(new Date(y, 2, 15), 'Nemzeti ünnep');
  add(plus(-2), 'Nagypéntek');
  add(e, 'Húsvét');
  add(plus(1), 'Húsvéthétfő');
  add(new Date(y, 4, 1), 'A munka ünnepe');
  add(plus(49), 'Pünkösd');
  add(plus(50), 'Pünkösdhétfő');
  add(new Date(y, 7, 20), 'Államalapítás ünnepe');
  add(new Date(y, 9, 23), 'Nemzeti ünnep');
  add(new Date(y, 10, 1), 'Mindenszentek');
  add(new Date(y, 11, 24), 'Szenteste');
  add(new Date(y, 11, 25), 'Karácsony');
  add(new Date(y, 11, 26), 'Karácsony');
  for (const [d, kind] of MOVED[y] || []) {
    if (!m.has(d)) m.set(d, { name: kind === 'munkanap' ? 'Áthelyezett munkanap' : 'Pihenőnap', kind });
  }
  cache.set(y, m);
  return m;
}

/** The holiday on a given day, or null. */
export const holidayOn = t => holidays(new Date(t).getFullYear()).get(ymd(t)) || null;
