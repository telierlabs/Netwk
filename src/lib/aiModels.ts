// ─────────────────────────────────────────────
// AI MODELS — src/lib/aiModels.ts
// Daftar model AI yang bisa di-@mention di grup + adapter penyedia (provider).
// Model Runware dipanggil lewat api/ai.ts di server (API key tidak pernah ke browser).
// ─────────────────────────────────────────────
import type { GenerateContentResponse } from '@google/genai';
import { chatWithGeminiStream } from '../services/geminiService';

export type Provider = 'gemini' | 'runware';

export interface AiModelDef {
  id: string;
  names: string[];          // nama @mention yang cocok (huruf kecil, tanpa spasi)
  label: string;
  provider: Provider;
  model: string;            // id model di penyedia (Gemini sekarang, Runware nanti)
  geminiFallback: string;   // model Gemini yang dipakai selama penyedia aslinya belum tersambung
  strengths: string;        // keunggulan — masuk ke prompt supaya jawabannya khas
  role: string;             // peran bawaan kalau user tidak memberi tugas jelas
}

// Model Runware dipakai untuk obrolan teks. false = semua kembali ke Gemini.
export const RUNWARE_ENABLED = true;

export const AI_MODELS: AiModelDef[] = [
  { id: 'gemini', names: ['gemini', 'cylen', 'geminilite', 'flashlite'], label: 'Gemini', provider: 'runware', model: 'google:gemini@3.1-flash-lite', geminiFallback: 'gemini-2.5-flash',
    strengths: 'rapi menyusun dokumen, presentasi, tabel, dan rangkuman terstruktur',
    role: 'menyusun hasil akhir yang rapi dan siap pakai' },
  { id: 'grok', names: ['grok', 'xai'], label: 'Grok', provider: 'runware', model: 'xai:grok@4.3', geminiFallback: 'gemini-2.5-flash',
    strengths: 'riset, berita, dan opini yang lugas apa adanya',
    role: 'mencari dan merangkum informasi' },
  { id: 'chatgpt', names: ['chatgpt', 'gpt', 'openai', 'luna'], label: 'ChatGPT', provider: 'runware', model: 'openai:gpt@6-luna', geminiFallback: 'gemini-2.5-flash',
    strengths: 'menulis materi, penjelasan runtut, struktur argumen, dan bahasa yang enak dibaca',
    role: 'menulis materi / naskah yang runtut' },
  { id: 'claude', names: ['claude', 'haiku', 'claudehaiku', 'anthropic'], label: 'Claude', provider: 'runware', model: 'anthropic:claude@haiku-5.5', geminiFallback: 'gemini-2.5-flash',
    strengths: 'jawaban cepat dan teliti untuk pekerjaan harian',
    role: 'membantu pekerjaan harian dengan teliti' },
  { id: 'sonnet', names: ['sonnet', 'claudesonnet'], label: 'Claude Sonnet', provider: 'runware', model: 'anthropic:claude@sonnet-5.5', geminiFallback: 'gemini-2.5-flash',
    strengths: 'analisis, kode, dan tulisan yang rapi untuk pekerjaan menengah sampai berat',
    role: 'mengerjakan tugas menengah sampai berat' },
  { id: 'opus', names: ['opus', 'claudeopus'], label: 'Claude Opus', provider: 'runware', model: 'anthropic:claude@opus-5.5', geminiFallback: 'gemini-2.5-flash',
    strengths: 'analisis mendalam, penalaran hati-hati, kode, dan tulisan panjang yang teliti',
    role: 'menyelesaikan pekerjaan kompleks dan berat' },
  { id: 'deepseek', names: ['deepseek'], label: 'DeepSeek', provider: 'runware', model: 'deepseek:v4@flash', geminiFallback: 'gemini-2.5-flash',
    strengths: 'penalaran logika, matematika, dan kode',
    role: 'memecahkan logika dan kode' },
  { id: 'hydrogen', names: ['hydrogen', 'geminihydrogen'], label: 'Gemini Hydrogen', provider: 'runware', model: 'google:gemini@4-hydrogen', geminiFallback: 'gemini-2.5-flash',
    strengths: 'penalaran dan analisis untuk tugas berat',
    role: 'menganalisis tugas berat' },
  { id: 'gemma', names: ['gemma'], label: 'Gemma', provider: 'runware', model: 'google:gemma@4-31b', geminiFallback: 'gemini-2.5-flash',
    strengths: 'jawaban umum yang ringkas',
    role: 'menjawab pertanyaan umum' },
  { id: 'minimax', names: ['minimax'], label: 'MiniMax', provider: 'runware', model: 'minimax:m3.1@flash', geminiFallback: 'gemini-2.5-flash',
    strengths: 'jawaban cepat untuk tugas harian',
    role: 'membantu tugas harian' },
  { id: 'glm', names: ['glm', 'zai'], label: 'GLM', provider: 'runware', model: 'zai:glm@5.3-flash', geminiFallback: 'gemini-2.5-flash',
    strengths: 'jawaban cepat, logika, dan kode ringan',
    role: 'membantu logika dan kode ringan' },
  { id: 'kimi', names: ['kimi', 'moonshot'], label: 'Kimi', provider: 'runware', model: 'moonshotai:kimi@k3.1-pro', geminiFallback: 'gemini-2.5-flash',
    strengths: 'mengolah bahan yang panjang dan tugas berat',
    role: 'menelaah bahan panjang' },
  { id: 'qwen', names: ['qwen', 'alibaba'], label: 'Qwen', provider: 'runware', model: 'alibaba:qwen@4-max', geminiFallback: 'gemini-2.5-flash',
    strengths: 'penalaran, matematika, dan tugas berat',
    role: 'memecahkan tugas berat' },
];

/** Cari definisi model dari nama AI di grup (mis. "Grok", "Claude Opus", "Gemini"). */
export function resolveModel(aiName: string): AiModelDef {
  const n = (aiName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const exact = AI_MODELS.find(m => m.names.includes(n));
  if (exact) return exact;
  // cocok sebagian: nama terpanjang menang, supaya "Claude Opus" tidak terbaca "Claude"
  let best = AI_MODELS[0];
  let len = 0;
  for (const m of AI_MODELS) for (const x of m.names) if (x.length > len && n.includes(x)) { best = m; len = x.length; }
  return best;
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const errType = (e: any): string => String(e?.type || '');
// Gagal yang masih wajar dicoba lagi (kuota per menit, server sibuk, timeout). Offline / key salah tidak.
const retryable = (e: any) => ['limit', 'server', 'timeout', 'failed', 'empty'].includes(errType(e));

/** Kalimat gagal yang tenang untuk user: tanpa kode error, tanpa nada panik. */
export function friendlyAiError(name: string, e: any): string {
  const t = errType(e);
  if (t === 'offline' || (typeof navigator !== 'undefined' && !navigator.onLine))
    return `Koneksimu lagi putus, jadi ${name} belum bisa menjawab. Sambungkan internet, lalu kirim ulang pesannya.`;
  if (t === 'limit')
    return `${name} lagi kebanyakan permintaan, jadi perlu istirahat sebentar. Coba kirim ulang dalam satu menit ya.`;
  if (t === 'timeout')
    return `${name} butuh waktu terlalu lama untuk menjawab. Coba kirim ulang ya.`;
  if (t === 'empty')
    return `${name} tidak mengeluarkan jawaban kali ini. Coba kirim ulang pesannya ya.`;
  if (t === 'server')
    return `Server AI untuk ${name} lagi sibuk. Coba kirim ulang sebentar lagi.`;
  if (e?.detail === 'NO_API_KEY')
    return `${name} belum bisa dipakai karena kunci AI-nya belum diatur.`;
  return `${name} belum bisa menjawab kali ini. Coba kirim ulang ya.`;
}

// Mencoba ulang otomatis (maksimal 3 kali, jeda bertambah) selama BELUM ada teks yang keluar.
// Kalau sudah ada teks yang tampil, error dilempar apa adanya supaya jawaban tidak dobel.
async function* withRetry(factory: () => Promise<AsyncGenerator<GenerateContentResponse>>): AsyncGenerator<GenerateContentResponse> {
  for (let attempt = 0; ; attempt++) {
    let got = false;   // sudah ada teks yang keluar
    let seen = false;  // sudah ada chunk apa pun
    try {
      const s = await factory();
      for await (const c of s) {
        seen = true;
        if (((c as any)?.text ?? '').trim()) got = true;
        yield c;
      }
      if (got) return;
      // selesai tapi tidak ada teks sama sekali (diblokir / kosong) → coba ulang, jangan biarkan hilang diam-diam
      throw Object.assign(new Error('empty'), { type: 'empty' });
    } catch (e) {
      if (got || attempt >= 2 || !retryable(e)) throw e;
      void seen;
      await wait([2500, 6000][attempt] || 6000);
    }
  }
}

/** Satu pintu untuk memanggil model mana pun. Bentuk keluarannya sama dengan chatWithGeminiStream. */
export async function streamAi(
  def: AiModelDef,
  messages: { role: 'user' | 'assistant'; content: string }[],
  useSearch: boolean,
  location?: { latitude: number; longitude: number },
  attachments?: { images?: string[]; pdfs?: { data: string; name: string }[] },
): Promise<AsyncGenerator<GenerateContentResponse>> {
  return withRetry(() => {
    // Model Runware selalu dipakai; pencarian Google & lampiran dibantu Gemini di geminiService.
    const id = def.provider === 'runware' && RUNWARE_ENABLED ? def.model : def.geminiFallback;
    return chatWithGeminiStream(messages, useSearch, location, attachments?.images, attachments?.pdfs, 'auto', undefined, id);
  });
}
