// Lampiran untuk AI:
// 1) isi Word / Excel / PowerPoint / file teks dibaca di HP user (tanpa library, tanpa token tambahan untuk "membaca")
// 2) mengumpulkan lagi foto / dokumen dari chat sebelumnya, supaya AI tetap "ingat"

import { loadGroupFileBlob } from './groupFiles';

export type AiFile = { data: string; name: string };

const MAX_DOC_CHARS = 200_000;          // per dokumen teks (±50 ribu token)
const MAX_OLD_FILES = 5;                // lampiran lama yang ikut dikirim ulang (yang terbaru)
const MAX_PAYLOAD_CHARS = 3_500_000;    // lampiran lama tidak boleh membuat kiriman jadi kegedean lalu gagal

export const isPdf = (name: string) => /\.pdf$/i.test(name);

const toBytes = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

// ── baca ZIP (docx / xlsx / pptx) ──
async function unzip(bytes: Uint8Array, wanted: (n: string) => boolean): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('bukan zip');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const out = new Map<string, string>();
  const utf8 = new TextDecoder();
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const skip = view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + skip;
    if (!wanted(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.slice(start, start + size);
    if (method === 0) out.set(name, utf8.decode(raw));
    else {
      const stream = new Blob([raw]).stream().pipeThrough(new (DecompressionStream as any)('deflate-raw'));
      out.set(name, await new Response(stream as any).text());
    }
  }
  return out;
}

const decodeXml = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const xmlText = (xml: string) => decodeXml(xml
  .replace(/<(w:instrText|w:delText)\b[^>]*>[\s\S]*?<\/\1>/g, '')
  .replace(/<\/w:p>\s*<\/w:tc>/g, ' | ')
  .replace(/<\/w:tr>|<\/w:p>|<\/a:p>|<w:br\s*\/>/g, '\n')
  .replace(/<w:tab\s*\/>/g, '\t')
  .replace(/<[^>]+>/g, ''))
  .replace(/\n{3,}/g, '\n\n').trim();

const byNumber = (a: string, b: string) => Number(a.match(/(\d+)\.xml$/)?.[1]) - Number(b.match(/(\d+)\.xml$/)?.[1]);

const innerText = (xml: string) => decodeXml((xml.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join(''));

function sheetText(xml: string, shared: string[]): string {
  return (xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || []).map(row =>
    [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attr, body = '']) => {
      const ref = attr.match(/\br="([A-Z]+\d+)"/)?.[1] || '';
      const type = attr.match(/\bt="(\w+)"/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const f = body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
      const value = type === 's' ? shared[Number(v)] : type === 'inlineStr' ? innerText(body) : decodeXml(v || '');
      return value || f ? `${ref}: ${value || ''}${f ? ` (=${decodeXml(f)})` : ''}` : '';
    }).filter(Boolean).join(' | ')
  ).filter(Boolean).join('\n');
}

async function extractText(file: AiFile): Promise<string> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const bytes = toBytes(file.data);
  if (ext === 'docx') {
    const z = await unzip(bytes, n => n === 'word/document.xml');
    return xmlText(z.get('word/document.xml') || '');
  }
  if (ext === 'pptx') {
    const z = await unzip(bytes, n => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    return [...z.keys()].sort(byNumber).map((k, i) => `--- Slide ${i + 1} ---\n${xmlText(z.get(k)!)}`).join('\n');
  }
  if (ext === 'xlsx') {
    const z = await unzip(bytes, n => /^xl\/(sharedStrings|workbook|worksheets\/sheet\d+)\.xml$/.test(n));
    const shared = (z.get('xl/sharedStrings.xml')?.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || []).map(innerText);
    const names = [...(z.get('xl/workbook.xml') || '').matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map(m => decodeXml(m[1]));
    return [...z.keys()].filter(k => k.includes('worksheets/')).sort(byNumber)
      .map((k, i) => `--- Sheet ${names[i] || i + 1} ---\n${sheetText(z.get(k)!, shared)}`).join('\n');
  }
  // selain itu: coba baca sebagai file teks (txt, csv, json, kode, dll)
  const text = new TextDecoder().decode(bytes);
  const broken = (text.slice(0, 4000).match(/[\u0000-\u0008�]/g) || []).length;
  return broken > 5 ? '' : text;
}

// Bagian "parts" untuk Gemini: PDF dikirim utuh, dokumen lain dikirim sebagai teks isinya
export async function fileToPart(file: AiFile): Promise<any> {
  if (isPdf(file.name)) return { inlineData: { data: file.data, mimeType: 'application/pdf' } };
  let text = '';
  try { text = await extractText(file); } catch (e) { console.warn('Gagal baca dokumen', file.name, e); }
  if (!text.trim()) return { text: `[File "${file.name}" terlampir tapi isinya tidak bisa dibaca. Sampaikan ke user, sarankan kirim sebagai PDF atau .docx / .xlsx / .pptx.]` };
  const cut = text.length > MAX_DOC_CHARS;
  return { text: `[ISI DOKUMEN "${file.name}"]\n${text.slice(0, MAX_DOC_CHARS)}${cut ? '\n[...dipotong karena terlalu panjang]' : ''}\n[AKHIR DOKUMEN]` };
}

// ── Dokumen lama yang di pesan cuma berupa rujukan (anggota grup lain / setelah refresh): unduh dari Firestore ──
const downloaded = new Map<string, Promise<string>>(); // fid → base64, supaya tidak diunduh berulang

function downloadRef(ref: any): Promise<string> {
  let job = downloaded.get(ref.fid);
  if (!job) {
    job = loadGroupFileBlob(ref).then(blob => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    }));
    downloaded.set(ref.fid, job);
    job.catch(() => downloaded.delete(ref.fid));
  }
  return job;
}

export async function loadPastFiles(history: any[]): Promise<any[]> {
  const out = [...history];
  let count = 0;
  for (let i = out.length - 1; i >= 0 && count < MAX_OLD_FILES; i--) {
    const m = out[i];
    if (m.role !== 'user' || !m.pdfs?.some((p: any) => !p?.data && p?.fid)) continue;
    const pdfs: any[] = [];
    for (const p of m.pdfs) {
      if (p?.data || !p?.fid || count >= MAX_OLD_FILES) { pdfs.push(p); continue; }
      count++;
      try { pdfs.push({ ...p, data: await downloadRef(p) }); }
      catch (e) { console.warn('Gagal memuat dokumen lama', p.name, e); pdfs.push(p); }
    }
    out[i] = { ...m, pdfs };
  }
  return out;
}

// Gabungkan lampiran giliran ini dengan lampiran dari pesan user sebelumnya (dalam jendela riwayat)
export function withPastAttachments(history: any[], images: string[] = [], pdfs: AiFile[] = []) {
  const outImages = [...images];
  const outPdfs = [...pdfs];
  let size = images.join('').length + pdfs.reduce((n, p) => n + p.data.length, 0);
  let added = 0;
  const fits = (s: string) => added < MAX_OLD_FILES && size + s.length <= MAX_PAYLOAD_CHARS;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role !== 'user') continue;
    for (const img of (m.images?.length ? m.images : m.image ? [m.image] : []) as string[]) {
      if (typeof img !== 'string' || !img.startsWith('data:') || outImages.includes(img) || !fits(img)) continue;
      outImages.push(img); size += img.length; added++;
    }
    for (const p of (m.pdfs || []) as any[]) {
      if (!p?.data || outPdfs.some(x => x.data === p.data) || !fits(p.data)) continue;
      outPdfs.push({ data: p.data, name: p.name }); size += p.data.length; added++;
    }
  }
  const note = added > 0
    ? '\n\n[Sebagian file terlampir berasal dari pesan user sebelumnya. Pakai hanya kalau relevan dengan pertanyaan sekarang.]'
    : '';
  return { images: outImages, pdfs: outPdfs, note };
}
