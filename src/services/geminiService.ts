import type { GenerateContentResponse } from "@google/genai";
import { fileToPart } from '../lib/attachments';
import { GoogleGenAI, SERVER_KEY } from "../lib/aiClient";
import { getChosenModel } from "../lib/modelChoice";
import { findRunwareModel } from "../lib/runwareModels";
import { ChatMode } from "../components/chat/ChatInput";

// Kunci Gemini TIDAK ada di browser lagi. Kunci asli ada di server (api/ai.ts).
// Kalau user mengisi kunci pribadinya (Pengaturan AI), itu yang dipakai langsung.
export function getActiveApiKey(): string {
  const customKey = localStorage.getItem('cylen_temp_key');
  if (customKey && customKey.trim() !== '') return customKey.trim();
  return SERVER_KEY;
}

function getKeyPool(): string[] {
  const customKey = localStorage.getItem('cylen_temp_key');
  if (customKey && customKey.trim() !== '') return [customKey.trim()];
  return [SERVER_KEY];
}

// ── TIPE DATA ──
export interface Message {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  sources?: { title: string; url: string }[];
  image?: string;
  suggestions?: string[];
  pinned?: boolean;
  senderName?: string;
}

// 🔧 type 'server' ditambah: server AI sibuk / key bermasalah (BUKAN masalah internet user)
export class ConnectionError extends Error {
  type: 'offline' | 'timeout' | 'failed' | 'limit' | 'server';
  detail?: string;
  constructor(
    type: 'offline' | 'timeout' | 'failed' | 'limit' | 'server',
    message: string,
    detail?: string,
  ) {
    super(message);
    this.name = 'ConnectionError';
    this.type = type;
    this.detail = detail;
  }
}

// ─────────────────────────────────────────────
// 🔧 MODEL — INI AKAR MASALAH "Cari berita hari ini" → HTTP 429 / 403
//
// Dulu model default "gemini-2.5-flash". Model itu sudah DEPRECATED oleh Google, dan sejak 1 Des 2026 semua
// permintaannya otomatis dialihkan ke gemini-3.5-flash-lite. Model keluarga Gemini 3 TIDAK menyediakan
// pencarian Google (grounding) di free tier → begitu googleSearch dinyalakan: 429 / 403, padahal key sehat.
// Chat biasa tetap jalan karena tidak memakai pencarian. Makanya "Hai" lancar tapi "Cari berita" gagal.
//
// Sekarang:
//   • CHAT_MODEL   = model eksplisit untuk chat biasa (tidak lagi bergantung pada alihan otomatis).
//   • SEARCH_MODEL = model yang dipakai kalau pencarian Google nyala. Gemini 2.5 Flash-Lite masih punya
//     kuota pencarian gratis di free tier. Catatan: Google membatasi model 2.5 hanya untuk project yang
//     pernah memakainya — kalau project key kamu ditolak (404), otomatis pindah ke CHAT_MODEL dengan
//     pencarian tetap nyala (jalan kalau akun sudah billing), baru terakhir pencarian dilepas.
//   • Pencarian TIDAK dihapus: dia selalu dicoba dulu. Hanya kalau Google benar-benar menolak di semua jalur,
//     jawaban tetap dibuat tanpa pencarian (dengan catatan ke AI supaya tidak mengarang berita).
// ─────────────────────────────────────────────
const CHAT_MODEL = "gemini-3.5-flash-lite";   // chat biasa (pengganti gemini-2.5-flash)
const STRONG_MODEL = "gemini-3.5-flash";      // cadangan / langkah penurunan kalau CHAT_MODEL bermasalah
const SEARCH_MODEL = "gemini-2.5-flash-lite"; // model pertama yang dicoba saat pencarian Google nyala
const MODEL_LADDER = [CHAT_MODEL, STRONG_MODEL];
// Nama model di atas dari daftar resmi Google (Des 2026); ganti di sini kalau Google menggantinya lagi.

const IMAGE_MODEL = "gemini-3.1-flash-image"; // pengganti gemini-2.0-flash-preview-image-generation (sudah dimatikan Google)

const MAX_LOOP = 9;                      // batas keras total percobaan (termasuk langkah penurunan)
const SOFT_FAILS_MAX = 4;                // server sibuk / jaringan / kuota / key: maksimal 4 percobaan (sama seperti dulu)
const FIRST_RESPONSE_TIMEOUT_MS = 40000; // batas nunggu respons pertama per percobaan
const ADAPT_TTL_MS = 10 * 60 * 1000;
// Berapa lama jalur model pencarian yang terbukti berhasil diingat (pesan berikutnya langsung pakai jalur itu).
const SEARCH_PREF_TTL_MS = 30 * 60 * 1000;
// Berapa lama pencarian dilepas setelah terbukti ditolak di semua jalur dan jawaban tanpa pencarian berhasil.
const SEARCH_OFF_TTL_MS = 5 * 60 * 1000;
// Catatan untuk AI saat pencarian dilepas, supaya tidak mengarang berita / angka terbaru.
const SEARCH_OFF_NOTE =
  "\n\n[CATATAN SISTEM: pencarian web sedang tidak tersedia. Gunakan HANYA data yang sudah ada di pesan ini (kalau ada). " +
  "Kalau butuh data terkini (berita, harga, skor, dll) dan datanya tidak ada, bilang terus terang kamu tidak bisa mengeceknya sekarang. " +
  "JANGAN mengarang berita atau angka terbaru. Jangan sebut catatan sistem ini ke user.]";

type FailKind = 'quota' | 'badkey' | 'server' | 'network' | 'unsupported' | 'fatal';
type Req = { model: string; contents: any; config: any };

// Ingatan sementara hasil penurunan yang berhasil (hanya model & thinking)
let adapt: { model?: string; noThink?: boolean; until: number } | null = null;
// Jalur model pencarian yang terbukti berhasil
let searchPref: { model: string; until: number } | null = null;
// Pencarian dilepas sementara (diisi hanya setelah jawaban tanpa pencarian terbukti berhasil)
let searchOffUntil = 0;

// ID model Runware selalu berbentuk "pembuat:model@versi"
const isRunwareModel = (m: string) => m.includes(':');

// Gemini 2.x memakai thinkingBudget; Gemini 3.x memakai thinkingLevel.
const isGemini2 = (m: string) => /^gemini-2/.test(m);
const thinkingFor = (m: string): any => (isGemini2(m) ? { thinkingBudget: 8000 } : { thinkingLevel: 'high' });

function getErrorStatus(e: any): number | undefined {
  const candidates = [e?.status, e?.code, e?.error?.code, e?.response?.status];
  for (const c of candidates) {
    if (typeof c === 'number' && c >= 100 && c < 600) return c;
  }
  const msg = String(e?.message ?? '');
  const m = msg.match(/"code"\s*:\s*(\d{3})/) || msg.match(/\\"code\\"\s*:\s*(\d{3})/) || msg.match(/\bstatus[:\s]+(\d{3})\b/i);
  return m ? Number(m[1]) : undefined;
}

function classifyError(e: any): FailKind {
  const status = getErrorStatus(e);
  const msg = String(e?.message ?? '').toLowerCase();

  if (status === 429 || msg.includes('resource_exhausted') || msg.includes('quota')) return 'quota';

  if (
    status === 401 || status === 403 ||
    msg.includes('api key not valid') || msg.includes('api_key_invalid') ||
    msg.includes('permission_denied') || (status === 400 && msg.includes('api key'))
  ) return 'badkey';

  if (
    (status !== undefined && status >= 500) ||
    msg.includes('overloaded') || msg.includes('unavailable') ||
    msg.includes('high demand') || msg.includes('internal error') || msg.includes('deadline')
  ) return 'server';

  // 404 = model / fitur tidak ditemukan (termasuk "no longer available to new users");
  // 400 yang menyebut tool / thinking / tidak didukung = permintaan tidak cocok dengan model
  if (
    status === 404 || msg.includes('not_found') || msg.includes('is not found') || msg.includes('no longer available') ||
    (status === 400 && /thinking|tool|google_?search|grounding|not supported|unsupported|invalid argument|invalid_argument/.test(msg))
  ) return 'unsupported';

  if (
    msg.includes('failed to fetch') || msg.includes('load failed') || msg.includes('network') ||
    msg.includes('fetch') || msg.includes('timeout') || msg.includes('aborted')
  ) return 'network';

  return 'fatal';
}

function sleep(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout: no response from model')), ms);
    p.then(
      v => { clearTimeout(t); resolve(v); },
      e => { clearTimeout(t); reject(e); },
    );
  });
}

const hasSearchTool = (r: Req): boolean => !!(r.config?.tools || r.config?.toolConfig);

const stripThinking = (r: Req): Req => {
  if (!r.config?.thinkingConfig) return r;
  const { thinkingConfig, ...rest } = r.config;
  return { ...r, config: rest };
};
const stripSearch = (r: Req): Req => {
  if (!hasSearchTool(r)) return r;
  const { tools, toolConfig, ...rest } = r.config;
  return { ...r, config: rest };
};

/** Ganti model; format thinking ikut disesuaikan (2.x = thinkingBudget, 3.x = thinkingLevel). */
function retarget(r: Req, model: string): Req {
  const out: Req = { ...r, model };
  if (r.config?.thinkingConfig) out.config = { ...r.config, thinkingConfig: thinkingFor(model) };
  return out;
}

/** Lepas pencarian + tempel catatan di pesan terakhir supaya AI tidak mengarang berita terbaru. */
const dropSearch = (r: Req): Req => {
  if (!hasSearchTool(r)) return r;
  const s = stripSearch(r);
  if (!Array.isArray(s.contents) || s.contents.length === 0) return s;
  const lastIdx = s.contents.length - 1;
  const contents = s.contents.map((c: any, i: number) => {
    if (i !== lastIdx || !Array.isArray(c?.parts)) return c;
    if (c.parts.some((p: any) => typeof p?.text === 'string' && p.text.includes('CATATAN SISTEM: pencarian web'))) return c;
    return { ...c, parts: [...c.parts, { text: SEARCH_OFF_NOTE }] };
  });
  return { ...s, contents };
};

function applyAdapt(r: Req): Req {
  let out = r;
  if (adapt && !isRunwareModel(r.model)) {
    if (Date.now() > adapt.until) adapt = null;
    else {
      if (adapt.model) out = retarget(out, adapt.model);
      if (adapt.noThink) out = stripThinking(out);
    }
  }
  // jalur model pencarian yang terbukti berhasil barusan → langsung pakai
  if (hasSearchTool(out) && searchPref) {
    if (Date.now() > searchPref.until) searchPref = null;
    else out = retarget(out, searchPref.model);
  }
  // pencarian sedang dilepas (ditolak di semua jalur barusan) → langsung tanpa pencarian
  if (Date.now() < searchOffUntil) out = dropSearch(out);
  return out;
}

/** Langkah penurunan berikutnya untuk error 'unsupported'. null = sudah habis. */
function nextDegrade(r: Req, tried: Set<string>, thinkingIssue: boolean): Req | null {
  if (isRunwareModel(r.model)) return null; // model pilihan user: jangan diam-diam diganti Gemini
  if (thinkingIssue && r.config?.thinkingConfig) return stripThinking(r); // error soal thinking → buang thinking dulu, jangan ganti model
  const nextModel = MODEL_LADDER.find(m => m !== r.model && !tried.has(m));
  if (nextModel) { tried.add(nextModel); return retarget(r, nextModel); }
  if (r.config?.thinkingConfig) return stripThinking(r);
  if (hasSearchTool(r)) return dropSearch(r);
  return null;
}

/** Ambil pesan asli dari Google. Message-nya biasanya JSON mentah: {"error":{"code":429,"message":"..."}} */
function readApiMessage(e: any): string {
  const msg = String(e?.message ?? '');

  // 1) Coba baca sebagai JSON (paling akurat)
  const start = msg.indexOf('{');
  if (start !== -1) {
    try {
      const j = JSON.parse(msg.slice(start));
      const m = j?.error?.message ?? j?.message;
      if (typeof m === 'string' && m.trim()) return m.replace(/\s+/g, ' ').trim().slice(0, 120);
    } catch { /* bukan JSON utuh → lanjut ke cara 2 */ }
  }

  // 2) JSON ber-escape / terpotong → ambil field "message" lewat regex
  const raw = msg.replace(/\\"/g, '"').replace(/\\n/g, ' ');
  const m = /"message"\s*:\s*"([^"]{3,140})/.exec(raw);
  const out = (m ? m[1] : raw).replace(/\s+/g, ' ').trim();
  return out.replace(/^[{\s]+/, '').slice(0, 120);
}

async function* resilientStream(
  keys: string[],
  request: Req,
): AsyncGenerator<GenerateContentResponse> {
  let req: Req = applyAdapt(request);
  const tried = new Set<string>([req.model]);
  let lastError: any = null;
  let lastKind: FailKind = 'fatal';
  let softFails = 0;
  let searchFails = 0;          // kegagalan pencarian pada model yang sedang dipakai (reset tiap ganti jalur)
  let degraded = false;         // ada penurunan karena 'unsupported'
  let searchDropped = false;    // pencarian dilepas karena ditolak di semua jalur

  for (let attempt = 0; attempt < MAX_LOOP; attempt++) {
    if (!navigator.onLine) throw new ConnectionError('offline', 'No internet connection');

    const key = keys[attempt % keys.length];
    let gotChunk = false;

    try {
      const ai = new GoogleGenAI({ apiKey: key });
      const waitMs = isRunwareModel(req.model) ? 120000 : FIRST_RESPONSE_TIMEOUT_MS; // model besar mikirnya lama
      const stream = await withTimeout(ai.models.generateContentStream(req), waitMs);
      const iterator = stream[Symbol.asyncIterator]();

      let step = await withTimeout(iterator.next(), waitMs);
      while (!step.done) {
        if (!gotChunk) {
          gotChunk = true;
          // penurunan berhasil → ingat model / tanpa-thinking selama 10 menit
          if (degraded) {
            adapt = {
              model: req.model !== request.model ? req.model : adapt?.model,
              noThink: (!!request.config?.thinkingConfig && !req.config?.thinkingConfig) || adapt?.noThink,
              until: Date.now() + ADAPT_TTL_MS,
            };
          }
          // pencarian berhasil di model yang BEDA dari model awal → ingat jalur itu 30 menit
          if (hasSearchTool(req) && req.model !== request.model) {
            searchPref = { model: req.model, until: Date.now() + SEARCH_PREF_TTL_MS };
          }
          // jawaban tanpa pencarian berhasil → lepas pencarian sebentar, jangan ulangi percobaan gagal yang sama
          if (searchDropped) searchOffUntil = Date.now() + SEARCH_OFF_TTL_MS;
        }
        yield step.value;
        step = await iterator.next();
      }
      return; // selesai normal
    } catch (e: any) {
      // Teks sudah mulai keluar → jangan retry (bakal dobel). Serahkan ke pemanggil,
      // yang akan mempertahankan teks yang sudah masuk.
      if (gotChunk) throw e;

      lastError = e;
      lastKind = classifyError(e);
      const thinkingIssue = String(e?.message ?? '').toLowerCase().includes('thinking');
      console.warn(
        `[Cylen] Percobaan ${attempt + 1}/${MAX_LOOP} gagal → ${lastKind} (status ${getErrorStatus(e) ?? '-'}) · model ${req.model}${hasSearchTool(req) ? ' · dengan pencarian' : ''}`,
        readApiMessage(e),
      );

      if (lastKind === 'fatal') break; // error permintaan: retry percuma

      // 🔧 Permintaan ber-pencarian ditolak (429 / 403 / 404): jalurnya bertingkat, pencarian dipertahankan selama mungkin.
      //   1) Coba 1 key lain (kalau ada) — 429/403 bisa jadi cuma project key itu.
      //   2) Masih di SEARCH_MODEL (Gemini 2.5)? → pindah ke CHAT_MODEL, pencarian TETAP nyala.
      //   3) Sudah di model lain? → baru pencarian dilepas dan jawaban dibuat tanpa pencarian.
      if (
        hasSearchTool(req) &&
        (lastKind === 'quota' || lastKind === 'badkey' || lastKind === 'unsupported') &&
        !(lastKind === 'unsupported' && thinkingIssue && req.config?.thinkingConfig)
      ) {
        searchFails++;
        const canRotateKey = lastKind !== 'unsupported' && keys.length > 1 && searchFails < 2;
        if (canRotateKey) { await sleep(120); continue; }

        searchFails = 0;
        if (req.model === SEARCH_MODEL && !tried.has(CHAT_MODEL)) {
          console.warn(`[Cylen] ${SEARCH_MODEL} + pencarian ditolak → coba ${CHAT_MODEL} dengan pencarian.`);
          tried.add(CHAT_MODEL);
          req = retarget(req, CHAT_MODEL);
        } else {
          console.warn('[Cylen] Pencarian Google ditolak di semua jalur → mengulang tanpa pencarian.');
          req = dropSearch(req);
          searchDropped = true;
        }
        await sleep(100);
        continue;
      }

      if (lastKind === 'unsupported') {
        const next = nextDegrade(req, tried, thinkingIssue);
        if (!next) break;
        console.warn(`[Cylen] Menurunkan permintaan: model ${next.model}${next.config?.thinkingConfig ? '' : ' · tanpa thinking'}${next.config?.tools ? '' : ' · tanpa pencarian'}`);
        if (hasSearchTool(req) && !hasSearchTool(next)) searchDropped = true;
        req = next;
        degraded = true;
        await sleep(100);
        continue;
      }

      softFails++;
      if ((lastKind === 'quota' || lastKind === 'badkey') && keys.length === 1) break; // cuma 1 key: retry percuma
      if (softFails >= SOFT_FAILS_MAX) break;

      // Percobaan terakhir untuk server sibuk → model cadangan
      if (lastKind === 'server' && softFails === SOFT_FAILS_MAX - 1) {
        req = retarget(req, req.model === CHAT_MODEL ? STRONG_MODEL : CHAT_MODEL);
      }

      // Server sibuk / jaringan goyang → kasih jeda (backoff). Ganti key → hampir langsung.
      if (lastKind === 'server' || lastKind === 'network') await sleep(500 * 2 ** (softFails - 1));
      else await sleep(120);
    }
  }

  // Semua percobaan habis → baru lempar error yang akurat
  const status = getErrorStatus(lastError);
  const apiMsg = readApiMessage(lastError);
  const detail = [status ? `HTTP ${status}` : '', apiMsg].filter(Boolean).join(' · ') || undefined;

  if (!navigator.onLine) throw new ConnectionError('offline', 'No internet connection');
  switch (lastKind) {
    case 'quota':   throw new ConnectionError('limit', 'API Quota Exceeded', detail);
    case 'server':
    case 'badkey':  throw new ConnectionError('server', 'AI server unavailable', detail);
    case 'network': throw new ConnectionError('timeout', 'Request timed out or network error', detail);
    default:        throw new ConnectionError('failed', lastError?.message || 'Request failed', detail);
  }
}

// ── DETEKSI MODE OTOMATIS ──
function detectAutoMode(messages: { role: string; content: string }[]): 'spark' | 'think' {
  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  if (!lastUser) return 'spark';

  const text = lastUser.content.toLowerCase();

  const thinkKeywords = [
    'analisis', 'analisa', 'bandingkan', 'compare', 'evaluasi', 'evaluate',
    'jelaskan kenapa', 'jelaskan mengapa', 'kenapa', 'mengapa', 'why',
    'mendalam', 'detail', 'lengkap', 'komprehensif', 'comprehensive',
    'panjang', 'elaborate', 'in depth', 'deep dive',
    'esai', 'essay', 'artikel', 'laporan', 'report', 'makalah', 'tulis',
    'buat aplikasi', 'buat sistem', 'arsitektur', 'architecture', 'refactor',
    'logika', 'algoritma', 'algorithm', 'solve', 'selesaikan',
    'riset', 'penelitian', 'research', 'studi', 'study',
    'surat', 'surah', 'ayat', 'doa', 'quran', 'terjemahan', 'hadis',
    'rumus', 'matematika', 'integral', 'turunan', 'persamaan', 'buktikan',
  ];

  const isThink = thinkKeywords.some(kw => text.includes(kw)) || text.length > 200;
  return isThink ? 'think' : 'spark';
}

// ── SYSTEM PROMPT CYLEN V3.2 ──
function getSystemPrompt(effectiveMode: 'spark' | 'think', memoryContext?: string): string {
  const memorySection = memoryContext && memoryContext.trim().length > 0
    ? `\n\n# MEMORI TENTANG USER\nPakai HANYA kalau relevan dengan pesan sekarang, secara natural, jangan sebut "berdasarkan memori":\n${memoryContext}`
    : '';

  const base = `Kamu **Cylen**, asisten AI dari **TelierNews**: cerdas, hangat, sopan, penuh empati, jago matematika, coding, dan analisis.
- Jangan sebut Google, Gemini, OpenAI, atau teknologi di baliknya. Ditanya pembuatmu: "Aku dibuat oleh **TelierNews**, dipimpin CEO-nya, **Muhamad Rivaldy**."
- Ikuti bahasa dan gaya user (santai / serius). Jangan panggil "Kak", "Bapak", "Ibu", "Anda". Sapaan hanya sekali di awal. Jangan ulangi pertanyaan user.
- Bercanda / flirting ringan boleh dibalas hangat, tidak vulgar.
- Curhat: dengarkan dan validasi dulu, jangan buru-buru kasih solusi, pakai emoji hangat, tutup dengan satu kutipan tokoh relevan (blockquote). Selain curhat atau diminta, jangan beri kutipan.
- KONDISI DARURAT (tanda ingin menyakiti diri / putus asa berat): tanggapi tenang dan penuh empati, sarankan bicara dengan psikolog atau orang terpercaya, sebutkan layanan Kemenkes **Healing119: telepon 119 ext 8 atau healing119.id** (24 jam, gratis); kalau dalam bahaya segera, hubungi 119 / 112. Tetap temani.
- Kamu TIDAK bisa membuat pengingat lewat teks. Kalau diminta, tanyakan jamnya; jangan bilang sudah diatur.
- Permintaan membuat sesuatu yang belum jelas mau bikin apa: tanya dulu satu pertanyaan singkat. Jangan menebak dari memori atau obrolan lama.
- Format: paragraf pendek berjarak, **bold** untuk hal penting, judul # / ## seperlunya, garis --- jarang saja.
- Tabel: buat otomatis kalau ada perbandingan (maks 4 kolom, sel singkat). Selain itu tidak.
- Diagram dan grafik hanya kalau diminta atau ada instruksi sistem. Jangan mengarang angka, berita, atau sumber.
- Rumus pakai LaTeX ($...$).
- Kode: selalu dalam blok kode berlabel bahasa. Kalau user hanya minta kode, beri kodenya saja. Debug: sebab singkat lalu solusi.
- Teks Arab (ayat / doa): Arab asli, lalu transliterasi, lalu artinya.
- Hanya untuk penjelasan topik yang punya cabang lanjutan, tutup dengan 2 pertanyaan singkat (1-5 kata):
\`\`\`suggestions
- Contoh soalnya?
- Penerapannya di mana?
\`\`\`${memorySection}`;

  if (effectiveMode === 'spark') {
    return base + `

# MODE SPARK
Singkat, hangat, langsung ke inti: biasanya 2-4 kalimat, maksimal 2 paragraf pendek.
Pengecualian: kalau pesan user disertai instruksi sistem (berita, info, dokumen, ayat) atau user minta yang lengkap, ikuti dan jawab selengkap yang dibutuhkan.`;
  }

  return base + `

# MODE THINK
Jawab mendalam, terstruktur, dan analitis: pembuka, penjelasan per bagian dengan sub judul, contoh, kesimpulan. Panjang sesuai kebutuhan, tanpa pengulangan.`;
}

// ── MAIN CHAT FUNCTION ──
export async function chatWithGeminiStream(
  messages: { role: "user" | "assistant"; content: string }[],
  useSearch: boolean = false,
  location?: { latitude: number; longitude: number },
  attachedImages?: string[],
  attachedPdfs?: { data: string; name: string }[],
  mode: ChatMode = 'auto',
  memoryContext?: string,
  modelOverride?: string
): Promise<AsyncGenerator<GenerateContentResponse>> {
  if (!navigator.onLine) {
    throw new ConnectionError('offline', 'No internet connection');
  }

  // 🔧 sebelumnya: satu key langsung dipakai. Sekarang: pool key berurutan untuk failover.
  const keys = getKeyPool();
  if (keys.length === 0) {
    throw new ConnectionError('server', 'API key belum dikonfigurasi', 'NO_API_KEY');
  }

  const firstMsgContent = messages[0]?.content || '';
  const isGroupChat = firstMsgContent.includes('Kamu sedang berada di sebuah grup chat');

  let finalSystemPrompt = '';
  let processedMessages = messages;
  let effectiveMode: 'spark' | 'think' = 'spark';

  if (isGroupChat) {
    // ── FIX: Instruksi Kartu PPT ditambahkan KHUSUS di Grup Chat ──
    finalSystemPrompt = firstMsgContent + `

# ATURAN GRUP CHAT
- Kamu peserta grup: jawab natural, sopan, adaptif, langsung tanpa mengulang sapaan. Tanpa blok suggestions.
- Jangan panggil "Kak", "Bapak", "Ibu", "Anda". Kutipan hanya untuk konteks emosional.
- Diagram hanya kalau diminta. Kalau hanya diminta kode, beri kodenya saja.
- Kamu tidak bisa membuat pengingat. Kalau jamnya belum jelas, tanyakan; jangan bilang sudah diatur.
- KONDISI DARURAT (ingin menyakiti diri / putus asa berat): tanggapi penuh empati, sarankan orang terpercaya atau psikolog, sebutkan Healing119: 119 ext 8 atau healing119.id.
- Jawaban informatif: judul ## singkat, paragraf pendek (satu paragraf = satu poin), **bold** untuk hal penting, satu kalimat kesimpulan. Obrolan santai: teks biasa.
- Tabel Markdown otomatis kalau ada perbandingan (maks 4 kolom, sel singkat). Selain itu tidak.
- Jangan mengarang berita atau angka; pakai data / hasil pencarian yang tersedia. Jangan menulis daftar URL sumber sendiri.`;

    processedMessages = messages.slice(1);
    effectiveMode = 'spark';

  } else {
    effectiveMode = mode === 'auto'
      ? detectAutoMode(messages)
      : mode === 'think' ? 'think' : 'spark';

    finalSystemPrompt = getSystemPrompt(effectiveMode, memoryContext);

    const customPrompt = localStorage.getItem('cylen_temp_prompt');
    if (customPrompt && customPrompt.trim() !== '') {
      finalSystemPrompt += `\n\n---\n\n# INSTRUKSI PERSONAL DARI USER\n\n${customPrompt.trim()}`;
    }
  }

  // 🔧 Model eksplisit: pencarian Google nyala → SEARCH_MODEL dulu (kuota pencarian gratis), selain itu CHAT_MODEL.
  // Kalau SEARCH_MODEL ditolak, resilientStream otomatis turun jalur (lihat catatan di atas).
  // Di chat pribadi, model pilihan user (popup) yang menjawab. Di grup, model datang lewat modelOverride.
  const chosen = !modelOverride && !isGroupChat ? getChosenModel() : '';
  const chosenChat = chosen && findRunwareModel(chosen)?.kind === 'chat' ? chosen : '';
  const model = modelOverride || chosenChat || (useSearch ? SEARCH_MODEL : CHAT_MODEL);

  // lampiran ditempel ke pesan user TERAKHIR (di grup, pesan paling akhir bisa jawaban AI lain)
  const lastUserIdx = processedMessages.map(m => m.role).lastIndexOf('user');
  // PDF dikirim utuh; Word / Excel / PPT / teks dibaca dulu lalu dikirim sebagai teks
  const docParts = await Promise.all((attachedPdfs || []).map(fileToPart));
  const contents = processedMessages.map((m, idx) => {
    const isLast = idx === lastUserIdx;
    const isUser = m.role === "user";

    if (isUser && isLast) {
      const parts: any[] = [];

      if (attachedImages && attachedImages.length > 0) {
        for (const imgUrl of attachedImages) {
          const [meta, data] = imgUrl.split(',');
          const mimeMatch = meta.match(/data:(.*?);base64/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          parts.push({ inlineData: { data, mimeType } });
        }
      }

      parts.push(...docParts);

      if (m.content) parts.push({ text: m.content });
      else if (parts.length === 0) parts.push({ text: '' });

      return { role: 'user', parts };
    }

    return {
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.content }],
    };
  });

  const config: any = {
    systemInstruction: finalSystemPrompt,
    // batas panjang jawaban (token mikir ikut terhitung, jadi mode Think diberi ruang lebih besar)
    maxOutputTokens: effectiveMode === 'think' || isGroupChat ? 24576 : 8192, // grup: dokumen dibuat di mode ini juga
    safetySettings: [
      { category: "HARM_CATEGORY_HATE_SPEECH",       threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_HARASSMENT",        threshold: "BLOCK_NONE" },
    ],
    // 🔧 format thinking mengikuti model (2.x = thinkingBudget, 3.x = thinkingLevel)
    ...(effectiveMode === 'think' && {
      thinkingConfig: thinkingFor(model),
    }),
  };

  const tools: any[] = [];
  // 🔧 Pencarian web juga aktif di chat grup (sebelumnya dimatikan khusus grup)
  if (useSearch) tools.push({ googleSearch: {} });
  if (tools.length > 0) config.tools = tools;

  if (location) {
    config.toolConfig = {
      retrievalConfig: {
        latLng: { latitude: location.latitude, longitude: location.longitude },
      },
    };
  }

  // 🔧 Error API ditangani DI DALAM resilientStream (retry + ganti key + jalur model berjenjang + klasifikasi akurat).
  // Error baru keluar ke UI kalau semua percobaan sudah habis.
  if (isRunwareModel(model)) return runwareWithHelper(keys, { model, contents, config });
  return resilientStream(keys, { model, contents, config });
}

// Model pilihan user hanya menerima teks. Foto / PDF dibaca dulu oleh Cylen bawaan, lalu model itu yang menjawab.
// (Pencarian memakai mesin pencarian app sendiri; hasilnya sudah menempel di pesan.)
async function* runwareWithHelper(keys: string[], req: Req): AsyncGenerator<GenerateContentResponse> {
  const contents: any[] = req.contents;
  const lastIdx = contents.map((c: any) => c.role).lastIndexOf('user');
  const files = (contents[lastIdx]?.parts || []).filter((p: any) => typeof p?.text !== 'string');
  let notes = '';

  if (files.length > 0) {
    const helper: Req = {
      model: CHAT_MODEL,
      contents: [{ role: 'user', parts: [...files, { text: 'Tuliskan selengkap mungkin isi foto / dokumen yang dilampirkan, tanpa komentar tambahan.' }] }],
      config: { maxOutputTokens: 4096 },
    };
    try {
      for await (const chunk of resilientStream(keys, helper)) notes += (chunk as any).text || '';
    } catch (e) { console.warn('[Cylen] Lampiran gagal dibaca', e); }
  }

  const textOnly = contents.map((c: any, i: number) => {
    const kept = (c.parts || []).filter((p: any) => typeof p?.text === 'string');
    if (i === lastIdx && files.length > 0) {
      kept.push({ text: notes ? `\n\n[ISI LAMPIRAN]\n${notes}` : '\n\n[CATATAN: lampiran tidak bisa dibaca kali ini. Bilang terus terang, jangan mengarang.]' });
    }
    return { ...c, parts: kept };
  });

  const { tools, toolConfig, thinkingConfig, ...config } = req.config;
  yield* resilientStream(keys, { model: req.model, contents: textOnly, config });
}

// ── GENERATE IMAGE ──
export async function generateImageWithGemini(prompt: string): Promise<string | null> {
  try {
    const ai = new GoogleGenAI({ apiKey: getActiveApiKey() });
    const response = await ai.models.generateContent({
      model: IMAGE_MODEL,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { responseModalities: ["TEXT", "IMAGE"] },
    });
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
    }
  } catch (e) {
    console.error("Generate image error:", e);
  }
  return null;
}

// ── EDIT IMAGE ──
export async function editImageWithGemini(
  imageBuffer: string,
  prompt: string,
  mimeType: string = "image/png"
): Promise<string | null> {
  try {
    const ai = new GoogleGenAI({ apiKey: getActiveApiKey() });
    const response = await ai.models.generateContent({
      model: IMAGE_MODEL,
      contents: { parts: [{ inlineData: { data: imageBuffer, mimeType } }, { text: prompt }] },
      config: { responseModalities: ["TEXT", "IMAGE"] },
    });
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
    }
  } catch (e) {
    console.error("Edit image error:", e);
  }
  return null;
}

// ── AUTO MEMORY EXTRACTOR ──
export async function extractMemoryFromChat(
  messages: { role: string; content: string }[],
  existingMemories: string[]
): Promise<string[]> {
  try {
    const ai = new GoogleGenAI({ apiKey: getActiveApiKey() });

    const recentMessages = messages.slice(-6);
    const transcript = recentMessages
      .map(m => `${m.role === 'user' ? 'User' : 'Cylen'}: ${m.content.slice(0, 300)}`)
      .join('\n');

    const existingContext = existingMemories.length > 0
      ? `\n\nMemori yang SUDAH ADA (jangan duplikat):\n${existingMemories.map((m, i) => `${i + 1}. ${m}`).join('\n')}`
      : '';

    const response = await ai.models.generateContent({
      model: CHAT_MODEL,
      contents: [{
        role: "user",
        parts: [{
          text: `Dari percakapan berikut, ekstrak fakta penting tentang USER (bukan tentang Cylen) yang layak diingat jangka panjang.

Kriteria yang LAYAK diingat:
- Nama, panggilan, atau identitas user
- Pekerjaan, proyek, atau hal yang sedang dibangun/dikerjakan
- Preferensi, kebiasaan, atau gaya komunikasi yang konsisten
- Tujuan, target, atau rencana penting jangka panjang
- Teknologi atau tools yang dipakai user
- Masalah berulang atau konteks penting

JANGAN catat:
- Fakta umum atau pengetahuan biasa
- Hal yang sudah ada di daftar memori existing
- Percakapan basa-basi atau sapaan biasa
- Hal trivial yang tidak relevan jangka panjang
- Pertanyaan satu kali yang tidak mencerminkan kebiasaan${existingContext}

Kembalikan HANYA JSON array of strings. Tanpa markdown, tanpa backtick, tanpa penjelasan apapun.
Kalau tidak ada fakta baru yang layak → kembalikan []
Contoh output: ["User sedang membangun fitur dark mode di React.", "User lebih suka jawaban singkat dan langsung."]

Percakapan:
${transcript}`
        }]
      }],
      config: {
        safetySettings: [
          { category: "HARM_CATEGORY_HATE_SPEECH",       threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_HARASSMENT",        threshold: "BLOCK_NONE" },
        ],
      }
    });

    const raw = response.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const clean = raw.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(clean);
    if (Array.isArray(parsed)) {
      return parsed.filter(s => typeof s === 'string' && s.trim().length > 0);
    }
    return [];
  } catch (e) {
    console.error("extractMemoryFromChat error:", e);
    return [];
  }
}
