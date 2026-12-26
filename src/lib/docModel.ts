// ─────────────────────────────────────────────
// DOC MODEL — src/lib/docModel.ts
// Format dokumen "Cylen Doc Markdown" (CDM) yang ditulis AI di dalam tag [GENERATE_PDF/DOCS/EXCEL/PPT],
// dipakai bareng oleh chat pribadi, chat grup, popup preview, dan pembuat file (PDF/Word/PPT/Excel).
//
//   # Judul besar            ## Subjudul           ### Sub-subjudul
//   teks biasa (**tebal**)   - poin / 1. nomor     > kutipan
//   @stat 12,5 jt | Pendapatan     (angka besar, baris berurutan = satu deret kartu angka)
//   | Kolom | Kolom |        (tabel)
//   ```chart {"title":..,"type":"bar","labels":[..],"series":[{"name":..,"values":[..]}]} ```
//   --- (PPT: pemisah slide)  (PDF/Word: garis pemisah)
//   Excel: baris "A | B | C"; sheet baru dengan "## Nama Sheet"
// ─────────────────────────────────────────────
import { parseChartBlocks } from './chartBlocks';
import type { ChartSpec } from './chartBlocks';
import { parseDesign, designText } from './docCanvas';
import type { Design } from './docCanvas';
import { bindUserImages } from './docUserImages';

export type DocKind = 'PDF' | 'DOCS' | 'EXCEL' | 'PPT' | 'ZIP';

export type Block =
  | { t: 'h1' | 'h2' | 'h3' | 'p' | 'quote'; text: string }
  | { t: 'ul' | 'ol'; items: string[] }
  | { t: 'table'; rows: string[][] }
  | { t: 'chart'; spec: ChartSpec }
  | { t: 'stats'; items: { value: string; label: string }[] }
  | { t: 'image'; src: string; caption: string }   // src = kata kunci foto ATAU URL gambar
  | { t: 'hr' };

export interface Slide { title: string; cover?: boolean; subtitle?: string; image?: { src: string; caption: string }; blocks: Block[] }
export interface Sheet { name: string; rows: string[][] }
export interface ParsedDoc {
  kind: DocKind;
  title: string;
  theme: Theme;
  slides?: Slide[];
  blocks?: Block[];
  sheets?: Sheet[];
  design?: Design;   // PPT / PDF desain bebas (format @page …), digambar oleh docCanvas.ts
}

export const DOC_EXT: Record<DocKind, string> = { PDF: 'pdf', DOCS: 'docx', EXCEL: 'xlsx', PPT: 'pptx', ZIP: 'zip' };
export const DOC_LABEL: Record<DocKind, string> = { PDF: 'Dokumen PDF', DOCS: 'Dokumen Word', EXCEL: 'Spreadsheet', PPT: 'Presentasi', ZIP: 'Arsip ZIP' };
export const DOC_MIME: Record<DocKind, string> = {
  PDF: 'application/pdf',
  DOCS: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  EXCEL: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  PPT: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ZIP: 'application/zip',
};

/** ZIP: isi tag = rangkaian file. Tiap file diawali baris "@file path/nama.ext", lalu isinya apa adanya. */
export function parseZipFiles(source: string): { path: string; content: string }[] {
  const out: { path: string; content: string }[] = [];
  let cur: { path: string; lines: string[] } | null = null;
  const push = () => { if (cur && cur.path) out.push({ path: cur.path, content: cur.lines.join('\n').replace(/^\n+|\s+$/g, '') + '\n' }); };
  for (const line of (source || '').split('\n')) {
    const m = /^[ \t]*@file[ \t]+(\S.*?)[ \t]*$/i.exec(line);
    if (m) { push(); cur = { path: m[1].replace(/^[\/.]+/, '').replace(/\.\.+\//g, '').replace(/\\/g, '/'), lines: [] }; }
    else if (cur) cur.lines.push(line);
  }
  push();
  return out.filter(f => f.path);
}

/** Info dokumen yang disimpan di pesan (chat pribadi & grup). */
export interface DocInfo { kind: DocKind; name: string; source: string; intro?: string }

export const stripExt = (name: string) =>
  name.replace(/(\.(pdf|docx?|xlsx?|csv|pptx?|excel|docs|ppt|zip))+$/i, '').trim();

// ── Cari tag dokumen di teks mentah AI (boleh belum selesai) ──
const TAG_RE = /\[GENERATE_(PDF|DOCS|EXCEL|PPT|ZIP):\s*([^\]\n]*)\]/;

export interface ExtractedDoc {
  kind: DocKind;
  name: string;
  source: string;     // isi di antara tag (belum tentu lengkap)
  before: string;     // kalimat pembuka (sebelum tag)
  after: string;      // kalimat penutup (setelah tag penutup)
  complete: boolean;  // tag penutup sudah ada
  endPos?: number;    // posisi akhir dokumen ini di teks
}

export function extractDocFromText(text: string): ExtractedDoc | null {
  const m = TAG_RE.exec(text || '');
  if (!m) return null;
  const kind = m[1] as DocKind;
  const bodyStart = m.index + m[0].length;
  const closeTag = `[/GENERATE_${kind}]`;
  let closeIdx = text.indexOf(closeTag, bodyStart);
  // AI lupa menutup tag lalu langsung membuka dokumen berikutnya → anggap dokumen pertama selesai di situ
  const nextOpen = TAG_RE.exec(text.slice(bodyStart));
  let implicit = false;
  if (nextOpen && (closeIdx === -1 || bodyStart + nextOpen.index < closeIdx)) { closeIdx = bodyStart + nextOpen.index; implicit = true; }
  const complete = closeIdx !== -1;
  const source = (complete ? text.slice(bodyStart, closeIdx) : text.slice(bodyStart)).replace(/^\s*\n/, '');
  const name = stripExt(m[2].trim()) || 'Dokumen';
  return {
    kind, name, source,
    before: text.slice(0, m.index).trim(),
    after: complete && !implicit ? text.slice(closeIdx + closeTag.length).trim() : '',
    complete,
    endPos: complete ? (implicit ? closeIdx : closeIdx + closeTag.length) : text.length,
  };
}

type DocItem = { kind: DocKind; name: string; source: string; complete: boolean };

/** Sumber desain bebas (format @page …) — dipakai PPT dan PDF. */
export const isDesignSrc = (src: string) => /^[ \t]*@page\b/im.test(src || '');

function designFrom(kind: DocKind, src: string): Design | null {
  const m = /^[ \t]*@doc\b[^\n]*$/im.exec(src);
  const head = kind === 'PPT' ? '@doc slide' : (m ? m[0].trim() : '@doc a4');
  const body = src.replace(/^[ \t]*@doc\b[^\n]*\n?/gim, '');
  return parseDesign(head + '\n' + body);
}

/** Satu tag berisi dua dokumen sekaligus (tiap dokumen punya baris @theme sendiri) → pecah jadi dokumen terpisah. */
function splitMulti(d: DocItem): DocItem[] {
  if (d.kind === 'EXCEL' || d.kind === 'ZIP') return [d];
  const lines = d.source.split('\n');
  const at: number[] = [];
  lines.forEach((l, i) => { if (/^\s*@(theme|doc)\s/i.test(l)) at.push(i); });
  if (at.length < 2) return [d];
  const out: DocItem[] = [];
  at.forEach((start, k) => {
    const end = k + 1 < at.length ? at[k + 1] : lines.length;
    let chunk = lines.slice(k === 0 ? 0 : start, end).join('\n').trim();
    // PPT: pemisah slide di ujung bagian sebelumnya dibuang
    chunk = chunk.replace(/\n-{3,}\s*$/, '').trim();
    const h1 = /^#\s+(.*)$/m.exec(chunk);
    out.push({ kind: d.kind, name: k === 0 ? d.name : (h1 ? plain(h1[1]).slice(0, 60) : `${d.name} ${k + 1}`), source: chunk, complete: k + 1 < at.length ? true : d.complete });
  });
  return out;
}

/** Beberapa dokumen dalam satu jawaban (maks 3): pembuka, daftar dokumen, penutup (setelah dokumen terakhir). */
export function extractDocsFromText(text: string): { before: string; docs: DocItem[]; after: string } | null {
  const t = text || '';
  const first = TAG_RE.exec(t);
  if (!first) return null;
  const docs: DocItem[] = [];
  let pos = first.index;
  let after = '';
  while (docs.length < 3) {
    const rest = t.slice(pos);
    const ex = extractDocFromText(rest);
    if (!ex) break;
    splitMulti({ kind: ex.kind, name: ex.name, source: bindUserImages(ex.source), complete: ex.complete }).forEach(x => { if (docs.length < 3) docs.push(x); });
    if (!ex.complete) { after = ''; break; }
    pos += ex.endPos ?? rest.length;
    after = t.slice(pos).replace(/^\s*\[\/GENERATE_[A-Z]+\]/, '').trim();
    const nx = TAG_RE.exec(t.slice(pos));
    if (!nx) break;
    pos += nx.index; // lewati teks di antara dokumen
  }
  // Buang dokumen "hantu": kosong / hanya 1 slide / isi kembar dengan dokumen lain (AI kadang menyisakan tag setengah jadi).
  const norm = (x: string) => x.replace(/^[ \t]*@theme[^\n]*\n?/gim, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const trivial = (d: DocItem) => {
    if (!d.complete) return false;
    const body = norm(d.source);
    if (body.length < 60) return true;
    if (isDesignSrc(d.source)) return d.kind === 'PPT' && (d.source.match(/^[ \t]*@page\b/gim) || []).length < 2;
    if (d.kind === 'PPT') return splitSlides(d.source.replace(/^[ \t]*@theme[^\n]*\n?/gim, '')).length < 2;
    return false;
  };
  const seen = new Set<string>();
  const kept = docs.length < 2 ? docs : docs.filter(d => {
    const key = d.kind + '|' + norm(d.source);
    if (seen.has(key) || trivial(d)) return false;
    seen.add(key);
    return true;
  });
  const finalDocs = kept.length ? kept : docs.slice(0, 1);
  return { before: t.slice(0, first.index).trim(), docs: finalDocs, after: finalDocs.length && finalDocs[finalDocs.length - 1].complete ? after : '' };
}

/** Berapa dokumen yang diminta user ("2 ppt", "dua pdf", "3 desain berbeda"). 1 kalau tidak disebut. */
export function detectDocCount(text: string): number {
  const t = (text || '').toLowerCase();
  const m = /\b(2|3|dua|tiga)\s*(buah\s*|file\s*|macam\s*|jenis\s*)?(ppt|pptx|powerpoint|presentasi|slide|pdf|word|docx|dokumen|excel|xlsx|spreadsheet|versi|desain|design|pilihan|model)\b/.exec(t);
  if (m) return /^(3|tiga)$/.test(m[1]) ? 3 : 2;
  if (/\b(beberapa|banyak)\s+(versi|desain|pilihan|dokumen)\b|\bbeda\s+(desain|gaya|tema)\b|\bdua\s+versi\b/.test(t)) return 2;
  return 1;
}

/** Pengingat jumlah dokumen yang ditempel ke pesan user supaya model benar-benar membuat tag terpisah. */
export function docRequestHint(text: string): string {
  const n = detectDocCount(text);
  if (n < 2 || !detectDocRequest(text)) return '';
  return `\n\n[PENTING: user meminta ${n} dokumen. Tulis ${n} blok tag TERPISAH berurutan, masing-masing diawali [GENERATE_XXX: Judul] dan DITUTUP [/GENERATE_XXX] sebelum blok berikutnya dimulai. Tiap dokumen punya judul, isi, dan desain yang BERBEDA (palet warna, font, tata letak, gaya). Jangan menggabungkan dua dokumen dalam satu tag.]`;
};

// ── Tema desain (warna / font / gaya sampul) yang bebas diatur AI lewat baris "@theme ..." ──
export interface Theme {
  accent: string; ink: string; soft: string; slideBg: string; coverBg: string;
  cover: 'dark' | 'light' | 'accent'; font: 'sans' | 'serif' | 'mono'; palette: string[]; // hex 6 digit TANPA '#'
}
export const DEFAULT_THEME: Theme = { accent: '374151', ink: '111827', soft: 'F3F4F6', slideBg: 'FFFFFF', coverBg: '111827', cover: 'dark', font: 'sans', palette: ['374151', '0F766E', 'B45309'] };
const hx = (v?: string) => { const m = /^#?([0-9a-f]{6})$/i.exec((v || '').trim()); return m ? m[1].toUpperCase() : null; };
const rgbOf = (h: string) => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
export const mixHex = (a: string, b: string, t: number) => { const x = rgbOf(a), y = rgbOf(b); return x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase(); };
export const isDarkHex = (h: string) => { const [r, g, b] = rgbOf(h); return (0.299 * r + 0.587 * g + 0.114 * b) < 150; };
export const FONT_STACK: Record<Theme['font'], string> = {
  sans: "Inter, 'Segoe UI', Roboto, Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'SFMono-Regular', Menlo, Consolas, monospace",
};
export const OFFICE_FONT: Record<Theme['font'], string> = { sans: 'Calibri', serif: 'Georgia', mono: 'Courier New' };

/** Warna sampul PPT: latar + teks + subteks (teks otomatis kontras dengan latarnya). */
export function coverColors(t: Theme) {
  const bg = t.cover === 'accent' ? t.accent : t.cover === 'light' ? 'FFFFFF' : t.coverBg;
  const dark = isDarkHex(bg);
  return { bg, fg: dark ? 'FFFFFF' : t.ink, sub: dark ? mixHex(bg, 'FFFFFF', 0.7) : '6B7280', bar: t.cover === 'accent' ? 'FFFFFF' : t.accent, dark };
}

export function parseTheme(src: string): { theme: Theme; rest: string } {
  const t: Theme = { ...DEFAULT_THEME, palette: [...DEFAULT_THEME.palette] };
  let colors: string[] | null = null;
  const rest = (src || '').replace(/^[ \t]*@theme[ \t]+(.*)$/gim, (_m, body: string) => {
    body.split(/\s+/).forEach(tok => {
      const [k, ...vs] = tok.split('=');
      const v = vs.join('=');
      const key = (k || '').toLowerCase();
      if (key === 'accent') t.accent = hx(v) || t.accent;
      else if (key === 'ink') t.ink = hx(v) || t.ink;
      else if (key === 'bg') t.slideBg = hx(v) || t.slideBg;
      else if (key === 'coverbg' || key === 'dark') t.coverBg = hx(v) || t.coverBg;
      else if (key === 'cover' && /^(dark|light|accent)$/i.test(v)) t.cover = v.toLowerCase() as Theme['cover'];
      else if (key === 'font' && /^(sans|serif|mono)$/i.test(v)) t.font = v.toLowerCase() as Theme['font'];
      else if (key === 'colors') colors = v.split(',').map(hx).filter((x): x is string => !!x).slice(0, 4);
    });
    return '';
  });
  t.soft = mixHex(t.accent, 'FFFFFF', 0.92);
  t.palette = colors && colors.length ? colors : [t.accent, ...DEFAULT_THEME.palette.filter(c => c !== t.accent).slice(0, 2)];
  return { theme: t, rest: rest.replace(/^\s*\n/, '') };
}

// ── Parser blok ──
const clean = (s: string) => s.replace(/\s+$/g, '').trim();
const isSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const splitRow = (l: string) => {
  let t = l.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map(c => c.trim());
};

export function parseBlocks(src: string): Block[] {
  const lines = (src || '').replace(/\r/g, '').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { para.forEach(x => out.push({ t: 'p', text: x })); para = []; } }; // tiap baris = satu paragraf (alamat / kontak tidak menyatu)

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const l = raw.trim();
    if (!l) { flush(); continue; }

    // blok chart (satu baris / beberapa baris)
    if (l.startsWith('```chart')) {
      flush();
      const body: string[] = [];
      const rest = l.slice(8).trim();
      let closedSameLine = false;
      if (rest) {
        if (rest.endsWith('```')) { body.push(rest.slice(0, -3)); closedSameLine = true; } else body.push(rest);
      }
      let j = i + 1;
      if (!closedSameLine) {
        for (; j < lines.length; j++) {
          if (lines[j].trim().startsWith('```')) break;
          body.push(lines[j]);
        }
        i = j;
      }
      const spec = parseChartBlocks('```chart\n' + body.join('\n') + '\n```').charts[0];
      if (spec) out.push({ t: 'chart', spec });
      continue;
    }

    if (/^-{3,}$|^\*{3,}$/.test(l)) { flush(); out.push({ t: 'hr' }); continue; }

    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    if (h) { flush(); out.push({ t: (`h${h[1].length}`) as 'h1' | 'h2' | 'h3', text: clean(h[2]) }); continue; }

    if (/^@img\s/i.test(l)) {
      flush();
      const [srcPart, ...cap] = l.replace(/^@img\s+/i, '').split('|');
      const src = clean(srcPart);
      if (src) out.push({ t: 'image', src, caption: clean(cap.join('|')) });
      continue;
    }

    if (/^@stat\s/i.test(l)) {
      flush();
      const items: { value: string; label: string }[] = [];
      let j = i;
      for (; j < lines.length; j++) {
        const sl = lines[j].trim();
        const sm = /^@stat\s+(.*)$/i.exec(sl);
        if (!sm) break;
        const [v, ...lab] = sm[1].split('|');
        items.push({ value: clean(v), label: clean(lab.join('|')) });
      }
      i = j - 1;
      out.push({ t: 'stats', items: items.slice(0, 4) });
      continue;
    }

    if (l.startsWith('>')) {
      flush();
      const q: string[] = [];
      let j = i;
      for (; j < lines.length && lines[j].trim().startsWith('>'); j++) q.push(lines[j].trim().replace(/^>\s?/, ''));
      i = j - 1;
      out.push({ t: 'quote', text: q.join(' ') });
      continue;
    }

    if (l.includes('|') && (l.startsWith('|') || (lines[i + 1] && isSep(lines[i + 1])) || (lines[i + 1] || '').includes('|'))) {
      flush();
      const rows: string[][] = [];
      let j = i;
      for (; j < lines.length && lines[j].includes('|'); j++) {
        if (isSep(lines[j])) continue;
        rows.push(splitRow(lines[j]));
      }
      i = j - 1;
      if (rows.length) out.push({ t: 'table', rows });
      continue;
    }

    if (/^([-*•])\s+/.test(l)) {
      flush();
      const items: string[] = [];
      let j = i;
      for (; j < lines.length && /^\s*([-*•])\s+/.test(lines[j]); j++) items.push(clean(lines[j].replace(/^\s*([-*•])\s+/, '')));
      i = j - 1;
      out.push({ t: 'ul', items });
      continue;
    }
    if (/^\d+[.)]\s+/.test(l)) {
      flush();
      const items: string[] = [];
      let j = i;
      for (; j < lines.length && /^\s*\d+[.)]\s+/.test(lines[j]); j++) items.push(clean(lines[j].replace(/^\s*\d+[.)]\s+/, '')));
      i = j - 1;
      out.push({ t: 'ol', items });
      continue;
    }

    para.push(l);
  }
  flush();
  return out;
}

// ── PPT: pisah slide pakai --- ──
function splitSlides(src: string): string[] {
  const parts: string[] = [];
  let cur: string[] = [];
  let inFence = false;
  for (const line of (src || '').replace(/\r/g, '').split('\n')) {
    if (line.trim().startsWith('```')) inFence = !inFence;
    if (!inFence && /^\s*-{3,}\s*$/.test(line)) { parts.push(cur.join('\n')); cur = []; continue; }
    cur.push(line);
  }
  parts.push(cur.join('\n'));
  return parts.map(p => p.trim()).filter(Boolean);
}

function toSlide(chunk: string, index: number, deckTitle: string): Slide {
  let blocks = parseBlocks(chunk);
  let title = '';
  const hi = blocks.findIndex(b => b.t === 'h1' || b.t === 'h2' || b.t === 'h3');
  if (hi !== -1 && hi <= 1) {
    title = (blocks[hi] as any).text;
    blocks = blocks.filter((_, i) => i !== hi);
  } else if (blocks[0] && blocks[0].t === 'p' && (blocks[0] as any).text.length <= 70) {
    // format lama: baris pertama = judul slide
    title = (blocks[0] as any).text.replace(/^slide\s*\d+\s*[:.-]\s*/i, '');
    blocks = blocks.slice(1);
  }
  if (!title) title = index === 0 ? deckTitle : `Slide ${index + 1}`;
  const textual = blocks.filter(b => b.t === 'p');
  const isCover = index === 0 && blocks.every(b => b.t === 'p' || b.t === 'image') && textual.length <= 2;
  if (isCover) {
    const im = blocks.find(b => b.t === 'image') as Extract<Block, { t: 'image' }> | undefined;
    return { title, cover: true, subtitle: textual.map(b => (b as any).text).join(' · '), image: im ? { src: im.src, caption: im.caption } : undefined, blocks: [] };
  }
  return { title, blocks };
}

function parseSheets(src: string): Sheet[] {
  const sheets: Sheet[] = [];
  let cur: Sheet = { name: 'Data', rows: [] };
  const push = () => { if (cur.rows.length) sheets.push(cur); };
  for (const raw of (src || '').replace(/\r/g, '').split('\n')) {
    const l = raw.trim();
    if (!l) continue;
    const h = /^#{1,3}\s+(.*)$/.exec(l);
    if (h) { push(); cur = { name: clean(h[1]).slice(0, 28) || `Sheet${sheets.length + 1}`, rows: [] }; continue; }
    if (isSep(l)) continue;
    if (l.includes('|')) cur.rows.push(splitRow(l));
    else if (l.includes('\t')) cur.rows.push(l.split('\t').map(c => c.trim()));
    else if ((l.match(/,/g) || []).length >= 1) cur.rows.push(l.split(',').map(c => c.trim()));
    else cur.rows.push([l]);
  }
  push();
  return sheets.length ? sheets : [{ name: 'Data', rows: [['(kosong)']] }];
}

export function parseDoc(kind: DocKind, title: string, rawSource: string): ParsedDoc {
  if ((kind === 'PPT' || kind === 'PDF') && isDesignSrc(rawSource)) {
    const design = designFrom(kind, rawSource);
    if (design) return { kind, title, theme: DEFAULT_THEME, design };
  }
  if (kind === 'ZIP') {
    const files = parseZipFiles(rawSource);
    return { kind, title, theme: DEFAULT_THEME, blocks: [{ t: 'h1', text: title }, { t: 'ul', items: files.map(f => f.path) }] };
  }
  const { theme, rest: source } = parseTheme(rawSource);
  if (kind === 'PPT') {
    const chunks = splitSlides(source);
    return { kind, title, theme, slides: (chunks.length ? chunks : [title]).map((c, i) => toSlide(c, i, title)) };
  }
  if (kind === 'EXCEL') return { kind, title, theme, sheets: parseSheets(source) };
  return { kind, title, theme, blocks: parseBlocks(source) };
}

// ── Inline **tebal** / *miring* ──
export interface Run { text: string; b?: boolean; i?: boolean }
export function inlineRuns(text: string): Run[] {
  const runs: Run[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index) });
    const t = m[0];
    if (t.startsWith('**')) runs.push({ text: t.slice(2, -2), b: true });
    else if (t.startsWith('`')) runs.push({ text: t.slice(1, -1) });
    else runs.push({ text: t.slice(1, -1), i: true });
    last = m.index + t.length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs.length ? runs : [{ text }];
}
export const plain = (text: string) => inlineRuns(text).map(r => r.text).join('');

// ── Langkah loading ASLI dari isi dokumen yang sedang ditulis ──
export function liveSteps(kind: DocKind, source: string): string[] {
  if (kind === 'ZIP') return (source.match(/^[ \t]*@file[ \t]+\S.*$/gim) || []).map(l => 'File · ' + l.replace(/^[ \t]*@file[ \t]+/i, '').slice(0, 44));
  if (isDesignSrc(source)) {
    const out: string[] = [];
    const chunks = source.split(/^[ \t]*@page\b/im).slice(1);
    chunks.forEach((c, i) => {
      let best = '', bs = -1;
      for (const line of c.split('\n')) {
        const m = /^\s*@text\b([^|]*)\|\s*(.+)$/i.exec(line);
        if (!m) continue;
        const sz = parseFloat((/\bsize=([\d.]+)/.exec(m[1]) || [])[1] || '4');
        if (sz > bs) { bs = sz; best = m[2]; }
      }
      const t = plain(best.replace(/\\n/g, ' ').replace(/\{#[0-9a-fA-F]{3,8}(?:~\d+)?\|([^}]*)\}/g, '$1')).slice(0, 46);
      out.push(`${kind === 'PPT' ? 'Slide' : 'Halaman'} ${i + 1}${t ? ' · ' + t : ''}`);
    });
    return out;
  }
  // buang blok chart yang belum tertutup
  let src = (source || '').replace(/^[ \t]*@theme[^\n]*\n?/gim, '');
  const open = src.lastIndexOf('```chart');
  if (open !== -1 && !/```/.test(src.slice(open + 8))) src = src.slice(0, open);
  const steps: string[] = [];
  if (kind === 'PPT') {
    const chunks = splitSlides(src);
    chunks.forEach((c, i) => {
      const hm = /^#{1,3}\s+(.*)$/m.exec(c);
      let t = hm ? hm[1] : (c.split('\n').find(x => x.trim()) || '').replace(/^slide\s*\d+\s*[:.-]\s*/i, '');
      t = plain(t).slice(0, 46);
      if (t) steps.push(`Slide ${i + 1} · ${t}`);
    });
    return steps;
  }
  if (kind === 'EXCEL') {
    let rows = 0;
    for (const raw of src.split('\n')) {
      const l = raw.trim();
      if (!l) continue;
      const h = /^#{1,3}\s+(.*)$/.exec(l);
      if (h) { steps.push(`Sheet · ${plain(h[1]).slice(0, 36)}`); rows = 0; continue; }
      if (isSep(l)) continue;
      rows++;
      if (rows === 1) steps.push(`Kolom · ${l.split('|').map(c => c.trim()).filter(Boolean).slice(0, 4).join(', ').slice(0, 44)}`);
      else if (rows % 5 === 0) steps.push(`Baris data · ${rows} terisi`);
    }
    return steps;
  }
  for (const b of parseBlocks(src)) {
    if (b.t === 'h1') steps.push(plain(b.text).slice(0, 46));
    else if (b.t === 'h2') steps.push(plain(b.text).slice(0, 46));
    else if (b.t === 'h3') steps.push(plain(b.text).slice(0, 46));
    else if (b.t === 'table') steps.push(`Tabel · ${b.rows[0]?.slice(0, 3).join(', ').slice(0, 40) || 'data'}`);
    else if (b.t === 'chart') steps.push(`Grafik · ${(b.spec.title || 'data').slice(0, 40)}`);
    else if (b.t === 'stats') steps.push(`Angka kunci · ${b.items.map(s => s.label).filter(Boolean).slice(0, 2).join(', ')}`);
    else if (b.t === 'quote') steps.push('Kutipan');
    else if (b.t === 'image') steps.push(`Foto · ${(b.caption || b.src).slice(0, 40)}`);
  }
  return steps;
}

/** Perkiraan progres 0–0.95 dari panjang teks yang sudah ditulis. */
export function liveProgress(kind: DocKind, source: string): number {
  if (kind === 'ZIP') return Math.min(0.95, 1 - Math.exp(-(source || '').length / 9000));
  const expect = isDesignSrc(source) ? (kind === 'PPT' ? 9000 : 7000) : kind === 'PPT' ? 3200 : kind === 'EXCEL' ? 1500 : 4200;
  return Math.min(0.95, 1 - Math.exp(-(source || '').length / expect));
}

/** Teks cadangan untuk dokumen lama (format tag lama / user tanpa struktur): tetap jadi blok rapi. */
export function sourceStats(d: ParsedDoc): string {
  if (d.kind === 'ZIP') { const ul = (d.blocks || []).find(b => b.t === 'ul') as any; return `${ul ? ul.items.length : 0} file`; }
  if (d.design) return `${d.design.pages.length} ${d.design.kind === 'slide' ? 'slide' : 'halaman'}`;
  if (d.slides) return `${d.slides.length} slide`;
  if (d.sheets) return `${d.sheets.length} sheet · ${d.sheets.reduce((a, s) => a + s.rows.length, 0)} baris`;
  const pages = Math.max(1, Math.round((d.blocks || []).reduce((a, b) => a + (b.t === 'p' ? 1.2 : b.t === 'table' || b.t === 'chart' ? 5 : b.t === 'ul' || b.t === 'ol' ? 3 : 1), 0) / 14) || 1);
  return `${pages} halaman`;
}

/** Deteksi permintaan membuat dokumen dari pesan user (untuk kalimat loading awal). */
const DOC_REQ = /\b(buat(?:kan|in)?|bikin(?:in)?|susun(?:kan)?|generate|create|tulis(?:kan)?|rancang)\b[^.\n]{0,60}\b(ppt|pptx|powerpoint|presentasi|slide|pdf|word|docx|dokumen|excel|xlsx|spreadsheet|csv)\b/i;
export function detectDocRequest(text: string): string | null {
  if (/\bzip\b/i.test(text || '') && /\b(buat(?:kan|in)?|bikin(?:in)?|kirim(?:kan|in)?|kasih|jadi(?:kan|in)?|bungkus|minta|mau|pakai|pake|make|send|create|give|export|download|unduh)\b/i.test(text || '') && !/\b(ekstrak|extract|unzip|buka)\b/i.test(text || '')) return 'file ZIP';
  const m = DOC_REQ.exec(text || '');
  if (!m) return null;
  const w = m[2].toLowerCase();
  if (/ppt|powerpoint|presentasi|slide/.test(w)) return 'presentasi';
  if (/pdf/.test(w)) return 'dokumen PDF';
  if (/word|docx|dokumen/.test(w)) return 'dokumen Word';
  return 'spreadsheet';
}

/** Ubah PPT JSON lama grup ({title, slides:[{title,content}]}) jadi sumber CDM. */
export function legacyPptToSource(data: any): string {
  const slides: any[] = Array.isArray(data?.slides) ? data.slides : [];
  const parts = [`# ${data?.title || 'Presentasi'}`];
  slides.forEach(s => parts.push(`## ${String(s?.title || '').replace(/^slide\s*\d+\s*[:.-]\s*/i, '')}\n${String(s?.content || '')}`));
  return parts.join('\n---\n');
}

/** Bentuk kartu & halaman menurut jenis dokumen: PPT 16:9, PDF / Word tegak (A4), Excel landscape. */
export const CARD_SHAPE: Record<DocKind, { width: string; ratio: string }> = {
  PPT: { width: 'min(330px, 88%)', ratio: '16 / 9' },
  PDF: { width: 'min(235px, 68%)', ratio: '1 / 1.3' },
  DOCS: { width: 'min(235px, 68%)', ratio: '1 / 1.3' },
  EXCEL: { width: 'min(310px, 84%)', ratio: '4 / 3' },
  ZIP: { width: 'min(235px, 68%)', ratio: '1 / 1' },
};

/** Ringkasan teks dokumen — dipakai tombol Bagikan kalau HP tidak bisa membagikan file jenis ini. */
export function docTextOutline(d: ParsedDoc): string {
  if (d.design) return `${d.title}\n\n${designText(d.design)}`.trim();
  const out: string[] = [d.title, ''];
  const blk = (b: Block) => {
    if (b.t === 'h1' || b.t === 'h2' || b.t === 'h3') out.push('', plain(b.text).toUpperCase());
    else if (b.t === 'p' || b.t === 'quote') out.push(plain(b.text));
    else if (b.t === 'ul' || b.t === 'ol') b.items.forEach((x, i) => out.push(`${b.t === 'ul' ? '•' : i + 1 + '.'} ${plain(x)}`));
    else if (b.t === 'table') b.rows.forEach(r => out.push(r.map(plain).join(' | ')));
    else if (b.t === 'stats') b.items.forEach(x => out.push(`${x.value} — ${x.label}`));
    else if (b.t === 'chart') out.push(`[Grafik] ${b.spec.title}`);
  };
  if (d.slides) d.slides.forEach((s, i) => { out.push('', `— Slide ${i + 1}: ${s.title} —`); if (s.subtitle) out.push(s.subtitle); s.blocks.forEach(blk); });
  else if (d.sheets) d.sheets.forEach(sh => { out.push('', `— ${sh.name} —`); sh.rows.slice(0, 40).forEach(r => out.push(r.join(' | '))); });
  else (d.blocks || []).forEach(blk);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const CDM_RULES = `Khusus Word (DOCS) dan Excel — format teks:
@theme accent=#E11D48 font=serif   (baris pertama; opsional; font = sans | serif | mono)
@img kata kunci foto atau URL | keterangan singkat   (foto sungguhan dari Wikipedia / Wikimedia, kata kunci bahasa Inggris, hanya untuk hal nyata; maksimal 1 per bagian)
Jangan menulis placeholder seperti "[Silakan masukkan ...]"; kalau data tidak diberikan user, tulis isi yang masuk akal atau lewati bagian itu.`;

const DOC_COUNT_RULE = `Jumlah dokumen: minimal 1. Kalau user minta lebih dari satu, atau minta beberapa pilihan / versi / desain, buat 2-3 dokumen (maksimal 3), masing-masing dengan tag sendiri berurutan, judul berbeda, dan desain berbeda (palet warna, font, tata letak, gaya) supaya benar-benar beda. Jangan tulis teks apa pun di antara tag dokumen. SETIAP dokumen WAJIB ditutup tag penutupnya sendiri sebelum dokumen berikutnya dimulai.`;

const DESIGN_PROMPT = `## PPT dan PDF = DESAIN BEBAS. Kamu desainer kelas atas, bukan pengisi template.
Tiap halaman kamu rancang dari nol sesuai topik, lalu tulis sebagai elemen dengan posisi bebas. Satu elemen = satu baris:
@jenis kunci=nilai kunci=nilai | isi      (nilai tanpa spasi; isi teks ditulis setelah tanda |)
Kanvas: PPT = 16:9 berukuran 160 x 90 satuan. PDF = kertas tegak 120 x 170 satuan. x ke kanan, y ke bawah, titik 0,0 di kiri atas.
Baris pertama: "@doc slide" (PPT) atau "@doc a4" (PDF). Tiap halaman diawali "@page bg=WARNA". Opsional sebelum halaman pertama: "@master" lalu elemen yang diulang di setiap halaman (header, footer, nomor halaman {n} dari {N}); tambah top=1 pada elemen master yang harus di atas foto.
Elemen:
@rect x y w h r=3 fill stroke sw op rot shadow=blur,dy,#warna~30   (r = sudut, boleh "3,3,0,0"; r=99 = pil)
@ellipse x y w h fill stroke sw op     @poly pts=x,y;x,y;x,y fill stroke     @line x y x2 y2 stroke sw dash=2,1
@text x y w h size weight color align=left|center|right valign=top|middle|bottom font lh ls caps=1 italic=1 op list=dot|num | isi
   (\\n = baris baru, **tebal**, {#E11D48|kata berwarna}. Beri h supaya teks otomatis mengecil kalau tidak muat. size dalam satuan kanvas.)
@img x y w h src fit=cover|contain r mask=circle gray=1 tint=#warna~40 blend=multiply overlay=GRADIEN fallback=WARNA pos=50,50 shadow
   (src: ai:deskripsi bahasa Inggris yang visual dan spesifik, tanpa teks di dalam gambar = gambar buatan AI | wiki:kata kunci Inggris = foto asli tempat / benda / tokoh | URL. Spasi di src ditulis _ , contoh src=ai:aerial_view_of_solar_farm)
@icon x y size name color bg=WARNA pad sw   (name: check plus x arrow-right arrow-up arrow-up-right star heart user users mail phone globe pin clock calendar chart trend bulb rocket shield lock gear cart dollar bolt play target camera code leaf fire flag link building doc search home cap pie)
@chart type=bar|hbar|line|donut|ring x y w h colors=#a,#b ink=#warna vals=0|1 unit=% grid=1 area=1 legend=1 center=72% sub=teks | Seri=Label:nilai,Label:nilai ;; Seri2=...   (satu seri boleh tanpa nama; ring = satu nilai 0-100; spasi di center/sub ditulis _)
@table x y w h cols=2,1,1 head=#warna headink=#warna zebra=#warna line=#warna ink fs numeric=1 | Kolom // Kolom ;; isi // isi
Warna: #rrggbb, transparan #rrggbb~40, gradien #a>#b/135 (derajat, 180 = atas ke bawah) atau #a>#b>#c/90, radial r:#a~50>#a~0@80,20, none.
Font: display (judul kondensed raksasa) | sans | grotesk | serif | mono | round.
Ukuran teks PPT: judul raksasa 12-20, judul halaman 6-9, isi 2.8-3.6 (jangan di bawah 2.4), label kecil 1.8-2.2. PDF: judul 5-8, isi 2.2-2.6, catatan 1.6.
Aturan desain:
- Rancang tiap halaman berbeda sesuai isinya; jangan semua "judul + poin". Gunakan: foto penuh + overlay gradien, kartu bento beda ukuran, angka raksasa, label pil, penomoran, garis waktu dengan ikon, grafik ring / donut / bar, potongan miring (poly), foto membulat, bentuk dekoratif, kontras kuat, ruang kosong yang disengaja.
- Rapi dan presisi: hitung koordinat supaya tidak ada yang tumpang tindih tanpa sengaja, margin konsisten (minimal 8 di PPT, 10 di PDF), teks tidak keluar kotak, kontras terbaca, hierarki jelas. Teks di atas foto wajib diberi overlay gradien gelap atau terang.
- Foto dari user: kalau ada baris [FOTO USER: N ...] di pesan, foto yang user kirim untuk DIPAKAI di dokumen ditulis src=user:1 … src=user:N (nomor sesuai urutan). Pakai fit=cover dan mask/r bila perlu; jangan dipakai lagi sebagai ai:/wiki:. Foto yang user kirim sebagai CONTOH desain bukan untuk dipasang: tiru gayanya saja.
- Gambar: ai: untuk suasana / ilustrasi / produk, wiki: untuk hal nyata. Maksimal gambar ai: per dokumen: 3 kalau dokumen sampai 4 halaman (poster, brosur, flyer), 5 kalau lebih panjang (mahal, pakai untuk gambar utama / sampul saja). Selebihnya pakai wiki: (gratis), foto user, bentuk, ikon, gradasi, grafik. Halaman tanpa foto tetap harus terlihat mewah. Selalu beri fallback=warna.
- Warna: PPT dibuat berwarna dan visual dengan palet khas topik (maksimal 3 warna utama + netral). PDF formal (investor, laporan, kontrak, surat, CV) mengikuti kebiasaan jenis dokumen itu dan TIDAK dipaksa warna-warni; kalau kamu tidak yakin kebiasaan jenis dokumen itu, pakai hasil pencarian yang tersedia, jangan mengarang format.
- Kalau user menyebut gaya atau mengirim contoh desain: analisis lalu tiru persis (warna, font, tata letak, bentuk) dan ubah hanya yang diminta. Kalau bebas: rancang seperti desainer kelas atas.
- Isi nyata dan spesifik, bukan placeholder. Angka yang tidak diberikan user jangan dikarang sebagai fakta; tulis sebagai contoh atau cari dulu.
- Jumlah halaman: PPT 8-13 kecuali diminta lain; patuhi [BATAS HALAMAN: N] kalau ada. Maksimal sekitar 25 elemen per halaman.
Contoh bentuk (hanya format, rancang desainmu sendiri):
@doc slide
@master
@text x=8 y=4 w=60 size=1.8 weight=600 color=#ffffff~80 ls=0.15 caps=1 top=1 | NAMA PERUSAHAAN 2026
@page bg=#0b0b0f
@img x=0 y=0 w=160 h=90 src=ai:aerial_view_of_solar_farm_at_dusk fit=cover fallback=#14161c
@rect x=0 y=0 w=160 h=90 fill=#b3001b~55>#0b0b0f~92/200
@text x=8 y=30 w=110 h=38 font=display size=17 color=#fff lh=0.98 caps=1 | Energi bersih untuk {#ff5a5f|seribu} desa
@page bg=#f5c518
@rect x=8 y=28 w=48 h=54 r=5 fill=#111
@text x=14 y=48 w=36 h=14 font=display size=11 color=#f5c518 | 3,2x
@chart type=ring x=66 y=30 w=20 h=22 colors=#e11d2e | 72`;

export const ZIP_FORMAT_PROMPT = `# MEMBUAT FILE ZIP
User minta kode / proyek dalam ZIP. Urutan WAJIB: (a) satu kalimat pembuka natural, (b) satu tag [GENERATE_ZIP: nama-proyek.zip] ... [/GENERATE_ZIP], (c) 1-2 kalimat penutup (cara menjalankan).
Di dalam tag, tiap file diawali satu baris "@file path/nama.ext" lalu isi file LENGKAP apa adanya (tanpa pagar \`\`\`, tanpa "..." atau potongan). Sertakan semua file yang dibutuhkan agar proyek langsung jalan (misal package.json, README singkat). Jangan pakai tag dokumen lain dan jangan [GENERATE_IMAGE].
`;

export const DOC_FORMAT_PROMPT = `# MEMBUAT DOKUMEN (PDF, Word, Excel, PowerPoint)
Jika pengguna meminta dibuatkan dokumen, pakai urutan WAJIB ini:
(a) tulis SATU kalimat pembuka natural (sebut topik dokumennya, bukan kalimat template),
(b) lalu tag dokumen berisi isinya,
(c) setelah tag penutup (terakhir) tulis 1-2 kalimat penutup (apa yang sudah dibuat, tawarkan revisi).
Tag: [GENERATE_PDF: Judul.pdf] ... [/GENERATE_PDF] | [GENERATE_DOCS: Judul.docx] ... [/GENERATE_DOCS] | [GENERATE_EXCEL: Judul.xlsx] ... [/GENERATE_EXCEL] | [GENERATE_PPT: Judul.pptx] ... [/GENERATE_PPT]
${DOC_COUNT_RULE}
${DESIGN_PROMPT}
## Word (DOCS) dan Excel — format teks
# Judul besar   ## Subjudul   ### Sub-subjudul
teks paragraf biasa (boleh **tebal** dan *miring*)
- poin   atau   1. daftar bernomor
> kutipan penting
@stat 12,5 jt | Pendapatan   (angka besar; maksimal 4 baris @stat berurutan)
| Kolom A | Kolom B |   (tabel; baris pertama = header, tanpa baris pemisah ---)
\`\`\`chart
{"title":"Judul grafik","type":"bar","unit":"Rp","labels":["Q1","Q2","Q3"],"series":[{"name":"Penjualan","values":[10,20,30]}]}
\`\`\`  (grafik: JSON satu baris, type "bar" atau "line", angka murni, maksimal 12 label)
${CDM_RULES}
- Word: struktur # / ## / ###, paragraf substansial, sertakan tabel / grafik / @stat / @img bila cocok.
- Excel: tiap baris "A | B | C", baris pertama header; beberapa sheet diawali "## Nama Sheet"; angka tulis murni (12000000).
Jangan taruh penjelasan di luar format ini di dalam tag.
`;
