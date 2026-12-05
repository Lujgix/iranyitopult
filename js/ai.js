// AI-segéd settings. The AI features themselves come later; this holds the user's choice.
//  - off:  no AI at all, the app never connects anywhere
//  - copy: the app writes a request, the user pastes it into any AI and pastes the answer back
//  - key:  the user's own Anthropic API key, called straight from this browser (paid per use, by the user)

export const AI_MODES = [
  ['off', 'Ki', 'Nincs AI. Mindent te viszel fel, és az app sehova nem kapcsolódik.'],
  ['copy', 'Másolós', 'Az app összeállít egy kérést, amit bármelyik AI-ba (Claude, ChatGPT, Gemini…) beilleszthetsz, a választ pedig visszailleszted. A saját előfizetésedet vagy ingyenes keretedet használja.'],
  ['key', 'Saját API-kulcs', 'A saját Anthropic API-kulcsoddal az app közvetlenül kéri le az eredményt. Külön, használat szerinti díjas, és a te fiókodat terheli.']
];

export const AI_MODELS = [
  ['claude-opus-5-5', 'Claude Opus 5.5', 'a legerősebb, drágább'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'gyors és erős, közepes ár'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 'a leggyorsabb és legolcsóbb']
];

export const DEFAULT_AI = { mode: 'off', model: 'claude-opus-5-5' };

// The key lives only in this browser's localStorage, apart from the other data,
// so it never ends up in a "Mentés fájlba" backup file.
const KEY_STORE = 'ip-ai-key';
export const getKey = () => { try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; } };
export const setKey = k => { try { k ? localStorage.setItem(KEY_STORE, k) : localStorage.removeItem(KEY_STORE); } catch {} };
export const maskKey = k => (k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '••••');
