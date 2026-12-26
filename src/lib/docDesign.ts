// ─────────────────────────────────────────────
// DOC DESIGN — src/lib/docDesign.ts
// Penghubung mesin desain bebas (docCanvas.ts) dengan foto, PDF, dan PowerPoint.
//   • loadDesignImage : ambil gambar desain  wiki:kata kunci | ai:deskripsi | https://… | data:…
//                       (gambar AI disimpan di Firestore + cache IndexedDB supaya buka ulang / unduh / pindah perangkat tidak bikin ulang & tidak bayar lagi)
//   • renderDesignPage: gambar satu halaman ke canvas (sama persis dengan yang dipakai layar, PDF, dan PPT)
//   • designPdf       : PDF = tiap halaman jadi gambar tajam (+ teks tak terlihat supaya bisa dicari / disalin)
//   • designPptx      : PPT = latar/gambar/bentuk jadi gambar, TEKS jadi kotak teks asli yang bisa diedit
// ─────────────────────────────────────────────
import { jsPDF } from 'jspdf';
import PptxGenJS from 'pptxgenjs';
import { renderPage, ensureFonts, allImageSrcs, FONTS, solidHex } from './docCanvas';
import type { Design, TextBox } from './docCanvas';
import { searchPhoto } from './docImages';
import { DOC_MIME } from './docModel';
import { loadUserImage, cloudLoadImage, cloudSaveImage, shrinkImage } from './docUserImages';

const MAX_AI_IMAGES = 5;       // batas gambar AI per dokumen (cadangan; aturan utama ada di prompt)
const memo = new Map<string, Promise<CanvasImageSource | null>>();

// ── IndexedDB kecil untuk gambar AI ──
const DB = 'cylen-docimg';
function openDb(): Promise<IDBDatabase | null> {
  return new Promise(res => {
    try {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('i'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function dbGet(key: string): Promise<Blob | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(res => {
    try {
      const rq = db.transaction('i').objectStore('i').get(key);
      rq.onsuccess = () => res((rq.result as Blob) || null);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function dbPut(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(res => {
    try {
      const tx = db.transaction('i', 'readwrite');
      tx.objectStore('i').put(blob, key);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    } catch { res(); }
  });
}
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  new Promise(res => { const t = setTimeout(() => res(null), ms); p.then(v => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); }); });

function imgFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const u = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = u;
  });
}
async function fromUrl(url: string): Promise<CanvasImageSource | null> {
  try {
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) return null;
    return await imgFromBlob(await r.blob());
  } catch { return null; }
}
async function dataUrlToBlob(u: string): Promise<Blob | null> {
  try { return await (await fetch(u)).blob(); } catch { return null; }
}

async function loadAi(prompt: string): Promise<CanvasImageSource | null> {
  const key = 'ai:' + hash(prompt.trim().toLowerCase());
  const saved = await dbGet(key);
  if (saved) { const im = await imgFromBlob(saved); if (im) return im; }
  // belum ada di perangkat ini: cek Firestore (gambar yang sama tidak dibuat & dibayar ulang)
  const cloud = await cloudLoadImage(key);
  if (cloud) {
    const b = await dataUrlToBlob(cloud);
    if (b) { await dbPut(key, b); const im = await imgFromBlob(b); if (im) return im; }
  }
  try {
    const { generateImageWithGemini } = await import('../services/geminiService');
    const { withDocImages } = await import('./chatGate');
    const url = await withDocImages(() => generateImageWithGemini(prompt));
    if (!url) return null;
    const blob = await dataUrlToBlob(url);
    if (!blob) return null;
    await dbPut(key, blob);
    shrinkImage(url).then(small => { if (small) cloudSaveImage(key, small); }).catch(() => { /* gagal simpan ke cloud: tidak apa-apa */ });
    return await imgFromBlob(blob);
  } catch { return null; }
}

function loadRaw(src: string): Promise<CanvasImageSource | null> {
  const s = src.trim();
  if (/^data:image\//i.test(s) || /^https?:\/\//i.test(s)) return fromUrl(s);
  if (/^ai:/i.test(s)) return loadAi(s.slice(3).replace(/_/g, ' '));
  if (/^user:/i.test(s)) return loadUserImage(s.slice(5));
  const kw = s.replace(/^wiki:/i, '').replace(/_/g, ' ');
  return (async () => {
    const ph = await searchPhoto(kw);
    return ph ? fromUrl(ph.src) : null;
  })();
}

/** Pengambil gambar untuk satu dokumen (gambar AI dibatasi jumlahnya). */
export function makeGetter(d: Design): (src: string) => Promise<CanvasImageSource | null> {
  const allowed = new Set<string>();
  for (const s of allImageSrcs(d)) if (/^ai:/i.test(s.trim()) && allowed.size < (d.pages.length <= 4 ? 3 : MAX_AI_IMAGES)) allowed.add(s);
  return (src: string) => {
    if (/^ai:/i.test(src.trim()) && !allowed.has(src)) return Promise.resolve(null);
    let p = memo.get(src);
    if (!p) { p = loadRaw(src); memo.set(src, p); p.then(v => { if (!v) memo.delete(src); }); }
    return withTimeout(p, /^ai:/i.test(src.trim()) ? 45000 : 12000);
  };
}

/** Siapkan font + semua gambar dokumen (paralel). */
export async function prepareDesign(d: Design): Promise<void> {
  const get = makeGetter(d);
  await Promise.all([ensureFonts(), ...allImageSrcs(d).map(s => get(s).catch(() => null))]);
}

export async function renderDesignPage(d: Design, i: number, cv: HTMLCanvasElement, scale: number, withText = true): Promise<TextBox[]> {
  await ensureFonts();
  return renderPage(d, i, cv, { scale, getImage: makeGetter(d), text: withText ? 'draw' : 'skip' });
}

const jpeg = (cv: HTMLCanvasElement, q = 0.9) => cv.toDataURL('image/jpeg', q);

// ── PDF ──
export async function designPdf(d: Design): Promise<Blob> {
  await prepareDesign(d);
  const slide = d.kind === 'slide';
  const W = slide ? 960 : 595.28, H = slide ? 540 : 841.89;
  const doc = new jsPDF({ unit: 'pt', format: [W, H], orientation: slide ? 'landscape' : 'portrait', compress: true });
  const k = W / d.w;
  for (let i = 0; i < d.pages.length; i++) {
    if (i > 0) doc.addPage([W, H], slide ? 'landscape' : 'portrait');
    const cv = document.createElement('canvas');
    const boxes = await renderDesignPage(d, i, cv, slide ? 10 : 12, true);
    doc.addImage(jpeg(cv, 0.92), 'JPEG', 0, 0, W, H, undefined, 'FAST');
    // teks tak terlihat di atas gambar: bisa dicari & disalin
    try {
      doc.setFontSize(8);
      for (const b of boxes) {
        const t = b.paras.map(p => p.map(r => r.t).join('')).join('\n').replace(/[^\x20-\x7E\u00A0-\u00FF\n]/g, ' ');
        if (t.trim()) doc.text(t, b.x * k, b.y * k + 8, { renderingMode: 'invisible', maxWidth: Math.max(20, b.w * k) } as any);
      }
    } catch { /* teks tak terlihat gagal: abaikan */ }
  }
  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' });
}

// ── PPT: gambar untuk latar, teks asli untuk diedit ──
const PPT_SIZE_FIX: Record<string, number> = { display: 0.94, serif: 0.97, sans: 1, grotesk: 1, mono: 1, round: 0.97 };

export async function designPptx(d: Design): Promise<Blob> {
  await prepareDesign(d);
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 inci
  const IN = 13.3333 / d.w;
  for (let i = 0; i < d.pages.length; i++) {
    const slide = p.addSlide();
    const cv = document.createElement('canvas');
    const boxes = await renderDesignPage(d, i, cv, 10, false);
    slide.background = { data: jpeg(cv, 0.92).replace(/^data:/, '') } as any;
    for (const b of boxes) {
      const f = FONTS[b.font] || FONTS.sans;
      const fixed = !!f.fixed;
      // tiap baris mengikuti pemotongan baris di layar (jeda baris dikunci) → tampilan PPT sama dengan layar
      const runs: any[] = [];
      const lines = b.lines && b.lines.length ? b.lines : [];
      if (!lines.length) continue;
      lines.forEach((ln, li) => {
        const items = ln.runs.length ? ln.runs : [{ t: ' ' }];
        items.forEach((r, ri) => {
          const o: any = { color: solidHex((r as any).color || b.color) };
          if ((r as any).bold && !fixed) o.bold = true;
          if (ri === 0 && ln.bullet) o.bullet = ln.bullet === 'num' ? { type: 'number' } : true;
          if (ri === items.length - 1 && li < lines.length - 1) o.breakLine = true;
          runs.push({ text: r.t, options: o });
        });
      });
      const fs = Math.max(6, Math.round(b.size * (13.3333 / d.w) * 72 * (PPT_SIZE_FIX[b.font] || 1) * 10) / 10);
      const opts: any = {
        x: b.x * IN, y: b.y * IN, w: b.w * IN, h: Math.max(b.h, b.size * b.lh * lines.length) * IN,
        fontFace: f.ppt,
        fontSize: fs,
        color: solidHex(b.color),
        bold: !fixed && b.weight >= 600,
        italic: b.italic,
        align: b.align, valign: b.valign,
        margin: 0, wrap: false, fit: 'none',
        lineSpacing: Math.round(fs * b.lh * 10) / 10,
        charSpacing: b.ls ? Math.round(b.ls * b.size * (13.3333 / d.w) * 72 * 10) / 10 : undefined,
        transparency: b.op < 1 ? Math.round((1 - b.op) * 100) : undefined,
        rotate: b.rot || undefined,
      };
      try { slide.addText(runs, opts); } catch { /* satu kotak teks gagal tidak boleh menggagalkan file */ }
    }
  }
  const raw: any = await p.write({ outputType: 'blob' } as any);
  return new Blob([raw], { type: DOC_MIME.PPT });
}
