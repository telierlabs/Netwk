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

// ukuran hasil (samakan dengan width/height di api/ai.ts)
const ratioOf = (modelId: string) => modelId.startsWith('prunaai:') ? '7/4' : findRunwareModel(modelId)?.kind === 'video' ? '16/9' : '1/1';

/** Tanda kartu loading abu seukuran hasil. Kosong kalau modelnya bukan gambar / video. */
export function mediaPlaceholder(modelId: string): string {
  const kind = findRunwareModel(modelId)?.kind;
  return kind === 'image' || kind === 'video' ? `[[loading:${kind}:${ratioOf(modelId)}]]` : '';
}

/** Tidak pernah melempar error: kalau gagal, mengembalikan kalimat penjelasan. */
export async function generateMedia(modelId: string, prompt: string, lang = 'id'): Promise<string> {
  const id_ = lang === 'id'; // pesan gagal: Indonesia / Inggris
  const m = findRunwareModel(modelId);
  const name = m?.name || 'AI';
  if (!m || m.kind === 'chat') return id_ ? `${name} bukan model gambar / video / suara.` : `${name} is not an image, video or voice model.`;
  if (!prompt.trim()) return id_ ? 'Tulis dulu apa yang mau dibuat ya.' : 'Tell me what you want to create first.';
  try {
    let r = await call(modelId, prompt.trim());
    // video diproses di belakang layar: dicek tiap 6 detik, maksimal 6 menit
    const id = r.id;
    for (let i = 0; r.status === 'processing' && id && i < 60; i++) {
      await wait(6000);
      r = await call(modelId, `cylen-poll:${id}`);
    }
    if (r.status === 'done' && r.url) return `[[${m.kind === 'voice' ? 'audio' : m.kind}:${r.url}#ar=${ratioOf(modelId)}]]\n\n${loadingText(lang, 'madeWith').replace('{n}', name)}`;
    return id_ ? `${name} belum selesai memproses. Coba lagi sebentar ya.` : `${name} is still processing. Please try again shortly.`;
  } catch (e) {
    console.error('generateMedia gagal', e);
    return id_ ? `${name} belum bisa membuat hasilnya kali ini. Coba kirim ulang ya.` : `${name} couldn't create it this time. Please send it again.`;
  }
}
