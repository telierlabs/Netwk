// src/lib/runwareMedia.ts
// Bikin gambar / video / suara lewat server (api/ai.ts). Hasilnya teks bertanda [[jenis:url]]
// yang ditampilkan oleh components/chat/RichContent.tsx.
import { GoogleGenAI, SERVER_KEY } from './aiClient';
import { findRunwareModel } from './runwareModels';
import { loadingText } from './loadingText';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

async function call(model: string, text: string): Promise<{ status: string; url?: string; id?: string }> {
  const ai = new GoogleGenAI({ apiKey: SERVER_KEY });
  const res: any = await ai.models.generateContent({ model, contents: [{ role: 'user', parts: [{ text }] }], config: {} } as any);
  const out = res?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return JSON.parse(out);
}

// ── RASIO VIDEO P-VIDEO (dipilih dari kalimat user) ──
// Ukuran bingkai harus sama dengan PVIDEO_SIZES di api/ai.ts.
const PVIDEO = 'prunaai:p-video@2-pro';
const FRAME: Record<string, string> = {
  '16/9': '832/480', '9/16': '480/832', '4/3': '640/480', '3/4': '480/640', '3/2': '704/480', '2/3': '480/704', '1/1': '480/480',
};

/** Rasio video dari pesan user: angka eksplisit (9:16, 3x4, 16/9) dulu, lalu kata kunci. Tidak disebut = 16/9. */
export function detectVideoRatio(text: string): string {
  const t = (text || '').toLowerCase();
  // angka eksplisit: hanya rasio yang didukung (jam seperti "10:30" diabaikan)
  for (const m of t.matchAll(/(?<![\d.:])(\d{1,2})\s*(?:[:x×/]|per)\s*(\d{1,2})(?![\d:])/g)) {
    const key = `${Number(m[1])}/${Number(m[2])}`;
    if (FRAME[key]) return key;
  }
  if (/\b(vertical|vertikal|tiktok|reels?|shorts|portrait (video|mode|orientation)|video portrait|video potret|layar tegak|tegak)\b/.test(t)) return '9/16';
  if (/\b(square|persegi|kotak sama sisi)\b/.test(t)) return '1/1';
  if (/\b(landscape|lanskap|horizontal|widescreen|youtube)\b/.test(t)) return '16/9';
  return '16/9';
}

// ukuran hasil (samakan dengan width/height di api/ai.ts)
const ratioOf = (modelId: string, prompt = '') =>
  modelId === PVIDEO ? FRAME[detectVideoRatio(prompt)] : findRunwareModel(modelId)?.kind === 'video' ? '16/9' : '1/1';

/** Tanda kartu loading abu seukuran hasil. Kosong kalau modelnya bukan gambar / video. */
export function mediaPlaceholder(modelId: string, prompt = ''): string {
  const kind = findRunwareModel(modelId)?.kind;
  return kind === 'image' || kind === 'video' ? `[[loading:${kind}:${ratioOf(modelId, prompt)}]]` : '';
}

/** Tidak pernah melempar error: kalau gagal, mengembalikan kalimat penjelasan. */
export async function generateMedia(modelId: string, prompt: string, lang = 'id'): Promise<string> {
  const id_ = lang === 'id'; // pesan gagal: Indonesia / Inggris
  const m = findRunwareModel(modelId);
  const name = m?.name || 'AI';
  if (!m || m.kind === 'chat') return id_ ? `${name} bukan model gambar / video / suara.` : `${name} is not an image, video or voice model.`;
  if (!prompt.trim()) return id_ ? 'Tulis dulu apa yang mau dibuat ya.' : 'Tell me what you want to create first.';
  try {
    // rasio video dikirim ke server lewat awalan "cylen-ar:<rasio>:" (dibaca & dibuang oleh api/ai.ts)
    const ar = modelId === PVIDEO ? detectVideoRatio(prompt) : '';
    let r = await call(modelId, ar ? `cylen-ar:${ar}:${prompt.trim()}` : prompt.trim());
    // video diproses di belakang layar: dicek tiap 6 detik, maksimal 6 menit
    const id = r.id;
    for (let i = 0; r.status === 'processing' && id && i < 60; i++) {
      await wait(6000);
      r = await call(modelId, `cylen-poll:${id}`);
    }
    if (r.status === 'done' && r.url) return `[[${m.kind === 'voice' ? 'audio' : m.kind}:${r.url}#ar=${ratioOf(modelId, prompt)}]]\n\n${loadingText(lang, 'madeWith').replace('{n}', name)}`;
    return id_ ? `${name} belum selesai memproses. Coba lagi sebentar ya.` : `${name} is still processing. Please try again shortly.`;
  } catch (e) {
    console.error('generateMedia gagal', e);
    return id_ ? `${name} belum bisa membuat hasilnya kali ini. Coba kirim ulang ya.` : `${name} couldn't create it this time. Please send it again.`;
  }
}
