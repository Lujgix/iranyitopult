// Theme: turns the appearance settings into CSS variables and applies them.
import { DEFAULT_AI } from './ai.js';

export const PRESETS = {
  konyvtar: {
    name: 'Könyvtár',
    light: { bg: '#ffffff', surface: '#f4f5f9', text: '#15171c', muted: '#5d6273', line: '#e2e4ec', accent: '#2b3bd9' },
    dark:  { bg: '#101218', surface: '#181b23', text: '#eceef4', muted: '#9aa0b2', line: '#2a2e3a', accent: '#8c98ff' }
  },
  ejszaka: {
    name: 'Éjszaka',
    light: { bg: '#f3f2f8', surface: '#ffffff', text: '#1b1830', muted: '#635e7a', line: '#dedbea', accent: '#6b4fd8' },
    dark:  { bg: '#0d0b18', surface: '#17142a', text: '#ece9f7', muted: '#9d97b8', line: '#2a2542', accent: '#a993ff' }
  },
  pasztell: {
    name: 'Pasztell',
    light: { bg: '#fbf8f4', surface: '#ffffff', text: '#2d2a32', muted: '#77707f', line: '#ece6df', accent: '#c4527f' },
    dark:  { bg: '#1c1a20', surface: '#26232b', text: '#f2edf0', muted: '#a69fab', line: '#38343e', accent: '#f0a3c0' }
  },
  erdo: {
    name: 'Erdő',
    light: { bg: '#f6f8f5', surface: '#ffffff', text: '#17211b', muted: '#5b6a60', line: '#dfe6e0', accent: '#1f8a5b' },
    dark:  { bg: '#0f1512', surface: '#18201b', text: '#e7efe9', muted: '#94a69a', line: '#26322b', accent: '#5fd39a' }
  }
};

export const COLOR_FIELDS = [
  ['accent', 'Kiemelő szín'],
  ['bg', 'Háttér'],
  ['surface', 'Kártyák'],
  ['text', 'Szöveg'],
  ['muted', 'Halvány szöveg'],
  ['line', 'Vonalak']
];

export const DEFAULT_SETTINGS = {
  mode: 'auto',                 // 'light' | 'dark' | 'auto' (follows Windows)
  preset: 'konyvtar',
  overrides: { light: {}, dark: {} },   // custom colours on top of the preset, per mode
  prio: [
    { label: 'Sürgős', color: '#e5484d' },
    { label: 'Fontos', color: '#f5a524' },
    { label: 'Ráér', color: '#30a46c' }
  ],
  holidayColor: '#e5484d',      // public holidays in the timetable
  fontScale: 100,               // percent
  density: 'normal',            // 'compact' | 'normal' | 'roomy'
  radius: 12                    // px
};

export function withDefaults(s) {
  const d = { ...structuredClone(DEFAULT_SETTINGS), ai: { ...DEFAULT_AI } };
  if (!s) return d;
  const { modules, cal, ...rest } = s;   // 'modules' and 'cal' were short-lived settings; drop them
  return {
    ...d, ...rest,
    overrides: { light: { ...(s.overrides?.light) }, dark: { ...(s.overrides?.dark) } },
    prio: d.prio.map((p, i) => ({ ...p, ...(s.prio?.[i]) })),
    ai: { ...DEFAULT_AI, ...(s.ai) },
    preset: PRESETS[s.preset] ? s.preset : d.preset
  };
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');

export function effectiveMode(s) {
  return s.mode === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : s.mode;
}

export function palette(s, mode) {
  return { ...PRESETS[s.preset][mode], ...s.overrides[mode] };
}

/* readable text colour on top of a background */
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function inkOn(hex) {
  return luminance(hex) > 0.4 ? '#111318' : '#ffffff';
}

function modeVars(p) {
  return {
    '--bg': p.bg, '--surface': p.surface, '--text': p.text, '--muted': p.muted, '--line': p.line,
    '--accent': p.accent, '--accent-ink': inkOn(p.accent), '--accent-soft': p.accent + '1f'
  };
}

export function applyTheme(s) {
  const root = document.documentElement;
  const mode = effectiveMode(s);
  const common = {
    '--prio1': s.prio[0].color, '--prio2': s.prio[1].color, '--prio3': s.prio[2].color,
    '--holiday': s.holidayColor,
    '--radius': s.radius + 'px', '--fs': (16 * s.fontScale / 100) + 'px'
  };
  const light = modeVars(palette(s, 'light'));
  const dark = modeVars(palette(s, 'dark'));
  const vars = { ...common, ...(mode === 'dark' ? dark : light) };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.style.colorScheme = mode;
  root.dataset.density = s.density;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', vars['--bg']);
  try {
    localStorage.setItem('ip-theme-cache', JSON.stringify({ mode: s.mode, density: s.density, common, light, dark }));
  } catch {}
}

// Re-apply when Windows switches between light and dark.
export function followSystem(getSettings, onChange) {
  darkQuery.addEventListener('change', () => {
    const s = getSettings();
    if (s.mode === 'auto') { applyTheme(s); onChange?.(); }
  });
}
