// Reading an e-mail with simple rules (no AI): what kind of thing it is, its date and time, the subject and the grade.
// Everything here is plain functions, so it can be tested with sample texts.

/** Lower case without accents: "Zárthelyi" → "zarthelyi". */
export const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// What the e-mail is about, checked in this order. Everything is matched on the accent-free text.
const KIND_RULES = [
  { kind: 'jegy', re: /\b(erdemjegy|jegybeiras|uj jegy|jegyet kapott|jegyet rogzitett|bejegyzett jegy|vizsgajegy|gyakorlati jegy|osztalyzat|ertekelest kapott)/ },
  { kind: 'hatarido', re: /\b(vizsgajelentkezes|vizsgara jelentkez|jelentkezesi hatarido)/ },
  { kind: 'vizsga', re: /\b(vizsga|kollokvium|szobeli|irasbeli vizsga)/ },
  { kind: 'zh', re: /\b(zh|zarthelyi|evkozi dolgozat|dolgozat|teszt iras|kiszh|nagyzh|pot ?zh)\b/ },
  { kind: 'hatarido', re: /\b(hatarido|beadand|befizet|targyfelvetel|kurzusfelvetel|kurzusleadas|leadasi|jelentkezes|hazi ?feladat|hf\b|projekt leadas|dijfizet|szamla)/ }
];

/** 'jegy' | 'zh' | 'vizsga' | 'hatarido' | null */
export function kindOf(text) {
  const t = norm(text);
  for (const r of KIND_RULES) if (r.re.test(t)) return r.kind;
  return null;
}

const GRADE_WORDS = { jeles: 5, jo: 4, kozepes: 3, elegseges: 2, elegtelen: 1 };

/** Grade 1–5 from "Érdemjegy: Jó (4)", "jegy: 5", "eredmény: jeles". null if none. */
export function gradeOf(text) {
  const t = norm(text);
  const m = t.match(/(erdemjegy|jegy|eredmeny|ertekeles|osztalyzat)[^\n\w]{0,6}(jeles|jo|kozepes|elegseges|elegtelen|[1-5])\b/);
  if (m) return GRADE_WORDS[m[2]] ?? Number(m[2]);
  const w = t.match(/\b(jeles|kozepes|elegseges|elegtelen)\b|\bjo \((4)\)/);
  if (w) return GRADE_WORDS[w[1]] ?? 4;
  return null;
}

const MONTHS = [
  ['januar', 'jan'], ['februar', 'febr', 'feb'], ['marcius', 'marc', 'mar'], ['aprilis', 'apr'], ['majus', 'maj'], ['junius', 'jun'],
  ['julius', 'jul'], ['augusztus', 'aug'], ['szeptember', 'szept', 'szep'], ['oktober', 'okt'], ['november', 'nov'], ['december', 'dec']
];
const MONTH_RE = MONTHS.flat().sort((a, b) => b.length - a.length).join('|');
const monthNo = w => MONTHS.findIndex(names => names.includes(w)) + 1;
const pad = n => String(n).padStart(2, '0');

/**
 * First date in the text that is not in the past compared with when the e-mail arrived.
 * Understands "2026. december 12.", "dec. 12", "2026.12.12", "12.12." and "december 12-én".
 * A date without a year gets the e-mail's year (or the next one if it would be long past). Returns 'YYYY-MM-DD' or null.
 */
export function dateOf(text, sentAt = Date.now()) {
  const t = norm(text);
  const sent = new Date(sentAt);
  const found = [];
  const add = (y, m, d, index) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return;
    let year = y;
    if (!year) {
      year = sent.getFullYear();
      if (new Date(year, m - 1, d) < new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() - 30)) year++;
    }
    const dt = new Date(year, m - 1, d);
    if (dt.getMonth() !== m - 1) return;   // e.g. 31 November
    found.push({ index, ymd: `${year}-${pad(m)}-${pad(d)}`, dt });
  };
  let m;
  const full = /\b(20\d\d)\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\b/g;
  while ((m = full.exec(t))) add(+m[1], +m[2], +m[3], m.index);
  const named = new RegExp(`\\b(?:(20\\d\\d)\\.?\\s*)?(${MONTH_RE})\\.?\\s*(\\d{1,2})\\b`, 'g');
  while ((m = named.exec(t))) add(m[1] ? +m[1] : 0, monthNo(m[2]), +m[3], m.index);
  const short = /(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.(?!\d)/g;
  while ((m = short.exec(t))) add(0, +m[1], +m[2], m.index);
  const dayStart = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() - 1);
  const ok = found.filter(f => f.dt >= dayStart).sort((a, b) => a.index - b.index);
  return ok[0]?.ymd || null;
}

/** First time of day ("10:00", "8.15 óra", "14h") → 'HH:MM', or ''. */
export function timeOf(text) {
  const t = norm(text);
  const m = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/) || t.match(/\b([01]?\d|2[0-3])\.([0-5]\d)\s*(?:ora|orakor|-kor|kor)\b/) || t.match(/\b([01]?\d|2[0-3])\s*(?:ora|orakor|h)\b(?!\w)/);
  return m ? `${pad(+m[1])}:${m[2] && /^\d\d$/.test(m[2]) ? m[2] : '00'}` : '';
}

const STOP = new Set(['alapjai', 'bevezetes', 'gyakorlat', 'eloadas', 'szeminarium', 'labor', 'es', 'a', 'az']);
const words = s => norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);

/**
 * The subject the text is about, from the known subjects, or null.
 * Matches the whole name, the subject code, or most of the name's longer words (also abbreviated: "anal" → "analízis").
 */
export function subjectOf(text, subjects) {
  const t = norm(text);
  const tokens = words(text);
  let best = null, bestScore = 0, tie = false;
  for (const s of subjects) {
    let score = 0;
    const name = norm(s.name).trim();
    if (name && t.includes(name)) score = 2;
    else if (s.code && t.includes(norm(s.code))) score = 1.9;
    else {
      const key = words(s.name).filter(w => w.length >= 4 && !STOP.has(w) && !/^[ivx]+$/.test(w));
      if (key.length) {
        const hit = key.filter(w => tokens.some(tok => tok.length >= 4 && (w.startsWith(tok) || tok.startsWith(w.slice(0, 5))))).length;
        score = hit / key.length;
      }
    }
    if (score > bestScore) { best = s; bestScore = score; tie = false; }
    else if (score === bestScore && score > 0) tie = true;
  }
  return bestScore >= 0.75 && !tie ? best : null;
}

// Own importance rules (not Gmail's "important" marker): points for school senders, serious words and personal mail,
// minus points for newsletters and ads. A mail with 3 or more points counts as important.
const SCHOOL_SENDER = /neptun|coospace|u-szeged\.hu|szte\.hu|etr\.u-szeged/;
const IMPORTANT_WORDS = [
  ['elmarad', 'elmarad'], ['athelyez', 'áthelyezés'], ['teremvaltoz|terem valtoz|mas teremben', 'teremváltozás'], ['modosul|modositas|valtozas', 'változás'],
  ['surgos', 'sürgős'], ['fontos', '„fontos”'], ['kotelezo', 'kötelező'], ['hatarido|lejar', 'határidő'], ['figyelem', '„figyelem”'],
  ['osztondij', 'ösztöndíj'], ['befizet|tartozas|dijfizet|szamla|felszolit', 'befizetés'], ['beiratkoz|bejelentkez|regisztracio', 'beiratkozás'],
  ['kervenyt?|hatarozat|dontes', 'kérvény / határozat'], ['kollegium', 'kollégium'], ['visszajelzes|valaszod|valaszat', 'választ vár'],
  ['potlas|javitas|ujra(irasi)?', 'pótlás / javítás'], ['elfogad|jovahagy|elutasit', 'döntés']
].map(([re, why]) => ({ re: new RegExp(`\\b(${re})`), why }));
const SPAM_WORDS = /\b(hirlevel|akcio|kedvezmeny|kupon|leiratkoz|unsubscribe|webinar|nyeremeny|black friday|ajanlat)/;

/** { score, important, reasons: [why] } for one mail ({ subject, body, from, listed }). */
export function importance({ subject = '', body = '', from = '', listed = false }) {
  const t = norm(`${subject}\n${body.slice(0, 3000)}`), f = norm(from);
  let score = 0;
  const reasons = [];
  if (SCHOOL_SENDER.test(f)) { score += 3; reasons.push('egyetemi feladó'); }
  const head = norm(subject);
  for (const w of IMPORTANT_WORDS) {
    if (w.re.test(head)) { score += 2; reasons.push(w.why); }
    else if (w.re.test(t)) { score += 1; reasons.push(w.why); }
  }
  if (!listed && !/no-?reply|noreply|nevalaszolj|donotreply/.test(f)) { score += 1; reasons.push('személyesen neked szól'); }
  if (listed) score -= 2;
  if (SPAM_WORDS.test(t)) { score -= 3; reasons.push('hírlevélnek tűnik'); }
  return { score, important: score >= 3, reasons: [...new Set(reasons)].filter(r => r !== 'hírlevélnek tűnik' || score >= 3) };
}

/** Everything found in one e-mail. */
export function analyse({ subject = '', body = '', sentAt = Date.now() }, subjects = []) {
  const head = subject, all = `${subject}\n${body}`;
  const kind = kindOf(head) || kindOf(body);
  if (!kind) return { kind: null };
  return {
    kind,
    date: dateOf(head, sentAt) || dateOf(body, sentAt),
    time: timeOf(head) || timeOf(body),
    subject: subjectOf(head, subjects) || subjectOf(all, subjects),
    grade: kind === 'jegy' ? gradeOf(all) : null
  };
}
