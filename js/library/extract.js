// Reads the text out of documents so the Könyvtár can search inside them.
// Returns parts: [{ label, text }] — slides, pages or chunks. Libraries load only when first needed.

const libs = {};
const script = src => new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => no(new Error('load ' + src));
  document.head.appendChild(s);
});
const PDF = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const need = n => libs[n] ||= (n === 'zip'
  ? script('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js')
  : script(PDF + 'pdf.min.js').then(() => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF + 'pdf.worker.min.js'; }));

export const TEXT_EXT = new Set(['pptx', 'docx', 'xlsx', 'odp', 'odt', 'ods', 'pdf', 'txt', 'md', 'csv']);

const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const xmlText = (xml, para, run) => {
  const re = new RegExp(`<${run}(?:\\s[^>]*)?>([^<]*)</${run}>`, 'g');
  return xml.split(`</${para}>`).map(p => unxml([...p.matchAll(re)].map(m => m[1]).join('')).trim()).filter(Boolean).join('\n');
};
const stripXml = xml => unxml(xml.replace(/<\/text:p>|<\/text:h>/g, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();

function chunk(t) {
  const out = [];
  let buf = [], n = 1;
  for (const p of t.split('\n')) {
    buf.push(p);
    if (buf.join('\n').length > 1800) { out.push({ label: `${n++}. rész`, text: buf.join('\n').trim() }); buf = []; }
  }
  if (buf.join('').trim()) out.push({ label: out.length ? `${n}. rész` : '', text: buf.join('\n').trim() });
  return out;
}

export async function extract(file, ext) {
  if (file.size > 80e6) return [];
  if (['txt', 'md', 'csv'].includes(ext)) return [{ label: '', text: (await file.text()).slice(0, 400000) }];
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (ext === 'pdf') {
    await need('pdf');
    const doc = await window.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    const out = [];
    for (let p = 1; p <= Math.min(doc.numPages, 400); p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      let t = '', y = null;
      for (const it of tc.items) {
        if (y !== null && it.transform && Math.abs(it.transform[5] - y) > 2) t += '\n';
        t += it.str + (it.hasEOL ? '\n' : '');
        if (it.transform) y = it.transform[5];
      }
      t = t.replace(/\n{2,}/g, '\n').trim();
      if (t) out.push({ label: `${p}. oldal`, text: t });
    }
    doc.destroy();
    return out;
  }

  await need('zip');
  const z = await window.JSZip.loadAsync(bytes);
  const rd = n => z.file(n)?.async('string');
  if (ext === 'pptx') {
    const nums = Object.keys(z.files).map(n => (n.match(/^ppt\/slides\/slide(\d+)\.xml$/) || [])[1])
      .filter(Boolean).map(Number).sort((a, b) => a - b);
    const out = [];
    for (const n of nums) {
      const t = xmlText(await rd(`ppt/slides/slide${n}.xml`), 'a:p', 'a:t');
      if (t) out.push({ label: `${n}. dia`, text: t });
    }
    return out;
  }
  if (ext === 'docx') return chunk(xmlText(await rd('word/document.xml') || '', 'w:p', 'w:t'));
  if (ext === 'xlsx') { const s = await rd('xl/sharedStrings.xml'); return s ? chunk(xmlText(s, 'si', 't')) : []; }
  const c = await rd('content.xml');   // odp, odt, ods
  return c ? chunk(stripXml(c)) : [];
}
