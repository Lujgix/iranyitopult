// Gmail, read-only, straight from the browser with Google's sign-in (no server in between).
// The access token lives only in this tab's sessionStorage (about an hour), never in backups.
// Source adapter: anything that returns { id, subject, from, sentAt, body } messages can feed the inbox the same way.

export const DEFAULT_CLIENT_ID = '259275869290-ic1sh4rmuev96s3pjm64c1lgb30rvnut.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_KEY = 'ip-gmail-token';
const ACCOUNT_KEY = 'ip-gmail-account';

let gisPromise;
function loadGis() {
  return gisPromise ||= new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisPromise = null; reject(new Error('A Google-belépés nem töltődött be (nincs internet?)')); };
    document.head.append(s);
  });
}

const read = (store, k) => { try { return JSON.parse(store.getItem(k)); } catch { return null; } };
const write = (store, k, v) => { try { v === null ? store.removeItem(k) : store.setItem(k, JSON.stringify(v)); } catch {} };

/** Valid access token or null. */
export function token() {
  const t = read(sessionStorage, TOKEN_KEY);
  return t && t.exp > Date.now() + 60e3 ? t.value : null;
}
/** The account that was connected last time ({ email }) or null. */
export const account = () => read(localStorage, ACCOUNT_KEY);

/**
 * Asks Google for access. Must run from a click (it opens Google's window).
 * The first time Google asks for consent; later it usually only needs a click.
 */
export async function connect(clientId = DEFAULT_CLIENT_ID) {
  await loadGis();
  const resp = await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: r => r.error ? reject(new Error(r.error_description || r.error)) : resolve(r),
      error_callback: e => reject(new Error(e.type === 'popup_closed' ? 'A Google-ablakot bezártad' : e.message || e.type))
    });
    client.requestAccessToken({ prompt: account() ? '' : 'consent', hint: account()?.email });
  });
  if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) throw new Error('A levelek olvasására nem adtál engedélyt');
  write(sessionStorage, TOKEN_KEY, { value: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 });
  const profile = await api('/profile');
  write(localStorage, ACCOUNT_KEY, { email: profile.emailAddress });
  return profile.emailAddress;
}

/** Forget the token and the account here, and tell Google to revoke it. */
export function disconnect() {
  const t = token();
  if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
  write(sessionStorage, TOKEN_KEY, null);
  write(localStorage, ACCOUNT_KEY, null);
}

async function api(path) {
  const t = token();
  if (!t) throw Object.assign(new Error('Lejárt a Gmail-engedély, kattints a Frissítésre'), { code: 'auth' });
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${t}` } });
  if (res.status === 401) { write(sessionStorage, TOKEN_KEY, null); throw Object.assign(new Error('Lejárt a Gmail-engedély, kattints a Frissítésre'), { code: 'auth' }); }
  if (!res.ok) throw new Error(`Gmail-hiba (${res.status})`);
  return res.json();
}

// only mail that may matter: school senders or the usual words (both with and without accents)
const WORDS = ['zh', 'zárthelyi', 'zarthelyi', 'dolgozat', 'vizsga', 'kollokvium', 'beadandó', 'beadando', 'határidő', 'hatarido',
  'érdemjegy', 'erdemjegy', 'jegy', 'befizetés', 'befizetes', 'tárgyfelvétel', 'targyfelvetel', 'kurzusleadás', 'jelentkezés', 'neptun', 'coospace',
  'elmarad', 'áthelyez', 'teremváltozás', 'módosul', 'változás', 'sürgős', 'fontos', 'kötelező', 'ösztöndíj', 'tartozás', 'lejár',
  'beiratkozás', 'kérvény', 'határozat', 'kollégium', 'pótlás', 'javítás',
  'from:u-szeged.hu', 'from:szte.hu', 'from:neptun', 'from:coospace'];
export const query = since => `${since ? `after:${Math.floor(since / 1000)}` : 'newer_than:14d'} -in:chats -category:promotions -category:social {${WORDS.join(' ')}}`;

/** IDs of matching messages, newest first (at most `max`). */
export async function listIds(since, max = 100) {
  const ids = [];
  let page = '';
  do {
    const r = await api(`/messages?maxResults=50&q=${encodeURIComponent(query(since))}${page ? `&pageToken=${page}` : ''}`);
    ids.push(...(r.messages || []).map(m => m.id));
    page = r.nextPageToken;
  } while (page && ids.length < max);
  return ids.slice(0, max);
}

const b64 = s => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
};
const htmlText = h => new DOMParser().parseFromString(h, 'text/html').body.textContent || '';

function bodyOf(part) {
  let plain = '', html = '';
  (function walk(p) {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body?.data) plain += b64(p.body.data) + '\n';
    else if (p.mimeType === 'text/html' && p.body?.data) html += b64(p.body.data) + '\n';
    (p.parts || []).forEach(walk);
  })(part);
  return (plain || htmlText(html)).replace(/\s+\n/g, '\n').slice(0, 8000);
}

/** One message as { id, subject, from, sentAt, body, listed }. listed: sent to a mailing list (has an unsubscribe link). */
export async function message(id) {
  const m = await api(`/messages/${id}?format=full`);
  const h = name => m.payload?.headers?.find(x => x.name.toLowerCase() === name)?.value || '';
  return { id, subject: h('subject'), from: h('from'), sentAt: Number(m.internalDate) || Date.now(), body: bodyOf(m.payload),
    listed: !!(h('list-unsubscribe') || h('list-id') || /bulk|list/i.test(h('precedence'))) };
}

/** Link that opens the message in Gmail. */
export const openUrl = id => `https://mail.google.com/mail/u/0/#all/${id}`;
