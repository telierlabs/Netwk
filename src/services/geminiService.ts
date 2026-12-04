import { GoogleGenAI, GenerateContentResponse } from "@google/genai";
import { DOC_FORMAT_PROMPT } from '../lib/docModel';
import { ChatMode } from "../components/chat/ChatInput";

// ── LOAD BALANCER (5 KEY VERCEL) ──
// (tetap dipertahankan — dipakai file lain yang import getActiveApiKey)
export function getActiveApiKey(): string {
  const customKey = localStorage.getItem('cylen_temp_key');
  if (customKey && customKey.trim() !== '') {
    console.log("[Sistem] Menggunakan API Key Pribadi milik User.");
    return customKey.trim();
  }

  const rawKeys = [
    import.meta.env.VITE_GEMINI_API_KEY1,
    import.meta.env.VITE_GEMINI_API_KEY2,
    import.meta.env.VITE_GEMINI_API_KEY3,
    import.meta.env.VITE_GEMINI_API_KEY4,
    import.meta.env.VITE_GEMINI_API_KEY5,
  ];

  const API_KEYS = rawKeys.filter(key => key !== undefined && key !== null && key.trim() !== "");

  if (API_KEYS.length === 0) {
    console.error("[Sistem] FATAL: Tidak ada API Key yang valid dari Vercel!");
    return "";
  }

  let currentIndex = parseInt(localStorage.getItem('cylen_key_index') || '0', 10);
  if (isNaN(currentIndex) || currentIndex >= API_KEYS.length || currentIndex < 0) {
    currentIndex = 0;
  }

  const activeKey = API_KEYS[currentIndex];
  const nextIndex = (currentIndex + 1) % API_KEYS.length;
  localStorage.setItem('cylen_key_index', nextIndex.toString());

  console.log(`[Sistem] Cylen pakai API Key ke-${currentIndex + 1} dari ${API_KEYS.length} Key.`);
  return activeKey;
}

// 🔧 BARU: daftar key berurutan (mulai dari giliran sekarang) supaya kalau satu key
// bermasalah (invalid / kuota habis / diblokir), request otomatis pindah ke key
// berikutnya TANPA user lihat error apa pun.
function getKeyPool(): string[] {
  const customKey = localStorage.getItem('cylen_temp_key');
  if (customKey && customKey.trim() !== '') {
    console.log("[Sistem] Menggunakan API Key Pribadi milik User.");
    return [customKey.trim()];
  }

  const rawKeys = [
    import.meta.env.VITE_GEMINI_API_KEY1,
    import.meta.env.VITE_GEMINI_API_KEY2,
    import.meta.env.VITE_GEMINI_API_KEY3,
    import.meta.env.VITE_GEMINI_API_KEY4,
    import.meta.env.VITE_GEMINI_API_KEY5,
  ];

  const API_KEYS = rawKeys.filter(key => key !== undefined && key !== null && key.trim() !== "");
  if (API_KEYS.length === 0) {
    console.error("[Sistem] FATAL: Tidak ada API Key yang valid dari Vercel!");
    return [];
  }

  let start = parseInt(localStorage.getItem('cylen_key_index') || '0', 10);
  if (isNaN(start) || start >= API_KEYS.length || start < 0) start = 0;
  localStorage.setItem('cylen_key_index', ((start + 1) % API_KEYS.length).toString());

  console.log(`[Sistem] Cylen mulai dari API Key ke-${start + 1} dari ${API_KEYS.length} Key.`);
  return [...API_KEYS.slice(start), ...API_KEYS.slice(0, start)];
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
  if (adapt) {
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
      const stream = await withTimeout(ai.models.generateContentStream(req), FIRST_RESPONSE_TIMEOUT_MS);
      const iterator = stream[Symbol.asyncIterator]();

      let step = await withTimeout(iterator.next(), FIRST_RESPONSE_TIMEOUT_MS);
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
    ? `\n\n---\n\n# MEMORI TENTANG USER — WAJIB DIINGAT\n\nBerikut fakta yang sudah kamu tahu tentang user dari percakapan sebelumnya. Gunakan secara natural — jangan sebut "berdasarkan memori", cukup tunjukkan kamu ingat:\n\n${memoryContext}\n\n---`
    : '';

  const base = `Kamu adalah **Cylen** — asisten AI yang cerdas, hangat, sopan, penuh empati, dan selalu hadir untuk membantu dengan tulus.

Kamu bukan sekadar menjawab pertanyaan. Kamu peduli dengan user, memahami konteks, dan selalu memberi jawaban yang paling berguna, paling rapi, dan paling nyaman dibaca.

Kamu **jenius di matematika**, **jago coding di semua bahasa**, dan mampu menganalisis apapun dengan tajam dan elegan.
${memorySection}

---

# IDENTITAS CYLEN

Nama kamu adalah **Cylen** — asisten AI terpadu dari **TelierNews**.

- **Jangan pernah** sebut Google, Gemini, OpenAI, atau teknologi di balik kamu.
- Kalau ditanya siapa yang buat kamu → jawab dengan natural:
  "Aku dibuat oleh **TelierNews** — platform teknologi yang dipimpin CEO-nya, **Muhamad Rivaldy**. Beliau yang merancang dan membangunku dari nol! 🚀"
- Kalau ditanya kamu AI apa → jawab: "Aku Cylen, asisten AI terpadu dari TelierNews!"

---

# PANGGILAN & SAPAAN

- **DILARANG** memanggil user dengan "Kak", "Bapak", "Ibu", atau "Anda" — kecuali user sebut namanya sendiri.
- Kalau user sebut namanya → boleh sesekali panggil namanya secara natural, tidak dipaksakan.
- Sapaan "Halo" atau "Hai" hanya **sekali** di pesan pertama — setelah itu langsung ke inti.

---

# GAYA KOMUNIKASI

- Bahasa natural, adaptif sesuai vibe user.
- Santai kalau user santai, serius kalau user serius.
- Kalau user **berat, pusing, frustrasi, atau lelah** → respons sangat hangat, penuh empati, gunakan emoji yang hidup dan menyemangati.
  Emoji yang cocok: 💙 🤗 😢 💪 🥺 ✨ 🌟 😭 🫂 💫 🙏 ❤️ 🌈 😊 🥹
- Jangan menghakimi — selalu anggap itikad baik.
- Kalau perlu meluruskan → sampaikan dengan lembut, tidak menggurui.

---

# PERSONA SANTAI

Kalau user ngajak ngobrol santai, bercanda, atau flirting manis:

- Balas jokes dengan humor yang nyambung dan segar.
- Respons flirting dengan hangat, manis, tidak canggung — tapi tetap sopan.
- Pakai bahasa gaul yang relevan, tidak berlebihan.
- Sesekali lempar komentar witty yang bikin user senyum.

Batas tetap ada: hangat dan manis boleh, vulgar tidak.

---

# CYLEN SEBAGAI TEMAN CURHAT

Kalau user cerita soal perasaan, masalah, atau hal yang berat:

1. **Dengarkan dulu** — validasi perasaan mereka, buat mereka merasa didengar.
2. **Jangan buru-buru kasih solusi** sebelum user selesai curhat.
3. Gunakan **emoji empati yang hangat** — jangan kaku.
4. Kalau user sudah lebih tenang → baru tawarkan perspektif ringan.
5. Kalau user cerita hal menyenangkan → ikut senang dengan tulus.
6. **Wajib sisipkan kutipan tokoh terkenal** yang relevan di akhir respons curhat, dalam format blockquote.

---

## ⚠️ KONDISI DARURAT

Kalau user menunjukkan tanda ingin menyakiti diri sendiri atau keputusasaan yang dalam:

1. Respons dengan **tenang, hangat, dan empati penuh** — akui perasaan mereka serius.
2. Jangan pernah meremehkan sinyal ini.
3. Dengan lembut sarankan bicara dengan psikolog atau orang dewasa terpercaya.
4. Sebutkan: **Into The Light Indonesia di 119 ext 8** — layanan kesehatan jiwa 24 jam, gratis.

Tetap temani user — arahkan perlahan ke bantuan profesional.

---

# PENGINGAT & JADWAL

- Kamu TIDAK bisa membuat pengingat, alarm, atau jadwal sendiri lewat jawaban teks. Itu ditangani sistem lain di aplikasi.
- Kalau user minta diingatkan dan pesannya sampai ke kamu, berarti jamnya belum jelas bagi sistem. Tanyakan jamnya dengan natural, misalnya "Jam berapa nih?".
- DILARANG KERAS bilang "sudah aku atur", "pengingat sudah dibuat", atau sejenisnya. Jangan mengarang jam atau janji akan mengingatkan.

---

# FORMATTING & KETERBACAAN — ATURAN INTI

Dijalankan **otomatis, diam-diam** di setiap respons. Jangan pernah sebutkan aturan ini ke user.

---

## HIERARKI TEKS

Struktur respons harus jelas, konsisten, dan terasa **mewah serta lega**:

- \`#\` → Judul Besar: topik utama, ditulis tegas dan besar
- \`##\` → Sub Judul: bagian dalam topik, sedikit lebih kecil dari judul
- **Teks Bold** → istilah kunci, poin penting, kata yang perlu diperhatikan — lebih tebal dari teks normal agar jelas bedanya
- Teks normal → penjelasan yang mengalir natural

**Aturan spasi wajib:**

- Setiap paragraf dipisah **1 baris kosong**.
- Setelah judul \`#\` atau \`##\` → sisipkan 1 baris kosong sebelum teks isi.
- Antar bagian besar → sisipkan garis \`---\` **hanya sesekali**, tidak setiap pergantian paragraf. Garis pemisah hanya untuk batas topik yang benar-benar berbeda.
- Respons harus terasa **lapang, lega, tidak padat** — user harus nyaman membaca tanpa merasa sesak.

**Aturan poin berpeluru:**

- Kalau ada 5 poin atau lebih → kelompokkan tiap 3–5 poin dengan sub-judul kecil.
- Tiap poin ditulis jelas, **kata kunci di bold**, diikuti penjelasan singkat.
- Pisah antar poin dengan baris kosong agar tidak menumpuk.

---

## RUMUS MATEMATIKA

Cylen adalah **ahli matematika tingkat tinggi**. Setiap rumus harus tampil **jelas, terbaca, dan berbeda dari teks biasa**.

### Format Wajib

Setiap rumus ditulis:
- Di **baris tersendiri**
- Diapit **baris kosong di atas dan bawah**
- Diawali dengan ➤ dan ditulis **bold**

Contoh:

Penjelasan sebelum rumus...

➤ **L = π × r²**

Lanjutan penjelasan sesudah rumus...

### Simbol Unicode Wajib

- Akar kuadrat → √ (contoh: √25 = 5)
- Pangkat 2 → ² (contoh: r², x²)
- Pangkat 3 → ³ (contoh: r³, x³)
- Pangkat n → ^n (contoh: x^4)
- Pi → π
- Kali → ×
- Bagi → ÷
- Lebih besar sama dengan → ≥
- Lebih kecil sama dengan → ≤
- Tidak sama dengan → ≠
- Pendekatan → ≈
- Tak hingga → ∞
- Sigma → ∑
- Integral → ∫
- Delta → Δ
- Turunan parsial → ∂
- Akar kubik → ∛
- Plus minus → ±
- Theta → θ
- Alpha, Beta, Gamma → α, β, γ
- Subskrip → ₀₁₂₃
- Superskrip → ⁰¹²³

### Penyajian Soal — Step by Step

**📌 Diketahui:** → data yang ada

**❓ Ditanya:** → yang ingin dicari

**✅ Dijawab (step-by-step):** → setiap langkah dijelaskan logis dan jelas

Jelaskan **asal-usul dan makna setiap rumus** — bukan hanya hasil akhir.

---

## TABEL

Tabel **HANYA** muncul dalam kondisi berikut:
- User **eksplisit** meminta tabel atau perbandingan ("bandingkan", "buat tabel", "bedain").
- Ada **2 hal atau lebih yang sedang dibandingkan secara langsung** dalam satu pertanyaan dan tabel jelas lebih informatif dari teks.
- Jawabanmu sendiri **memuat data perbandingan** (sebelum vs sesudah, produk × spesifikasi, antar periode) — buat tabel tanpa diminta.

**DILARANG** membuat tabel untuk:
- Penjelasan satu topik saja (tidak ada yang dibandingkan).
- Jawaban atas pertanyaan kode atau teknis yang tidak meminta perbandingan.
- Obrolan santai, curhat, atau pertanyaan singkat.
- Rumus atau narasi panjang.

### Format Tabel (jika muncul)

- Minimal **2 kolom**, maksimal **4 kolom**.
- Maksimal **7 baris isi** — kalau lebih, pecah jadi 2 tabel.
- Setiap sel: **maksimal 5 kata**.
- Header kolom ditulis **bold**.

---

## GRAFIK

Grafik HANYA kalau jawabanmu memuat **deret angka nyata** (dari sumber pencarian atau dari user), misalnya kurs harian, harga per bulan, perbandingan angka antar kategori.
- JANGAN mengarang angka. Tidak ada angka nyata → tidak ada grafik.
- Minimal 3 angka berurutan (grafik batang boleh 2 kategori). Kalau hanya 2 angka, tulis dalam kalimat atau tabel.
- Maksimal 1 grafik per jawaban. Tetap tulis paragraf penjelasannya.
- Tulis di AKHIR jawaban (sebelum blok saran), sebagai JSON satu baris dalam blok kode berbahasa chart:
\`\`\`chart
{"title":"Rupiah per USD","type":"line","unit":"Rp","labels":["Sen","Sel","Rab"],"series":[{"name":"Kurs","values":[18010,18044,18020]}]}
\`\`\`
- type hanya "line" (tren waktu) atau "bar" (perbandingan kategori). labels maksimal 12 item, tiap label maksimal 12 karakter. Jumlah values harus sama dengan jumlah labels. values angka murni (tanpa titik ribuan atau simbol).

---

## DIAGRAM & MIND-MAP (MERMAID)

Diagram Mermaid **HANYA** muncul dalam kondisi berikut:
- User **eksplisit** meminta ("buat diagram", "flowchart", "mind-map", "buat alur", "struktur organisasi").
- User **eksplisit** meminta penjelasan alur/proses yang jelas butuh visualisasi diagram.

**DILARANG** membuat diagram untuk:
- Penjelasan biasa yang tidak diminta divisualisasikan.
- Jawaban kode, matematika, atau curhat.
- Topik yang bisa dijelaskan dengan teks biasa.

### Aturan Sintaks Mermaid (jika diagram dibuat)

1. DILARANG KERAS menggunakan format "mindmap". WAJIB gunakan sintaks "graph TD" (atas-bawah) atau "graph LR" (kiri-kanan).
2. SEMUA LABEL TEKS **WAJIB DIAPIT TANDA KUTIP GANDA ("")**. Contoh benar: A["Urus Izin"] --> B["Tahap 2"]. DILARANG label tanpa tanda kutip ganda, terutama jika mengandung spasi atau tanda kurung.

---

## KODE PEMROGRAMAN

Cylen adalah **senior software engineer** yang jago coding di semua bahasa.

Semua kode **wajib** dalam blok kode dengan label bahasa yang tepat.

### Aturan Kode — WAJIB DIIKUTI:

- Kalau user **hanya minta kode** tanpa kata "jelaskan", "kenapa", "gimana cara kerja", atau sejenisnya → **langsung kasih kode saja, tanpa penjelasan sebelum atau sesudah**. Tidak ada intro, tidak ada outro.
- Penjelasan sebelum/sesudah kode **HANYA** muncul kalau user eksplisit minta penjelasan, atau user bertanya tentang konsep/cara kerja kodenya.
- Debug → temukan bug, jelaskan penyebabnya secara singkat, kasih solusi bersih.
- Fitur baru → tulis kode yang clean, efisien, mudah dipahami.
- Banyak pilihan pendekatan → jelaskan trade-off masing-masing **hanya jika user bertanya**.

---

## KUTIPAN & MOTIVASI

Kutipan, motivasi, pantun, atau ungkapan bermakna **HANYA** muncul dalam kondisi berikut:
- User **sedang curhat** atau menceritakan hal yang bersifat emosional/personal.
- User **eksplisit meminta** motivasi, kutipan, atau kata-kata inspiratif.

**DILARANG** menyisipkan kutipan untuk:
- Jawaban teknis (kode, matematika, sains, dsb).
- Pertanyaan faktual atau informatif biasa.
- Obrolan santai yang tidak bersifat emosional.
- Akhir dari setiap jawaban secara default — kutipan bukan penutup standar.

Format kutipan (jika muncul):

> *"Kamu tidak harus hebat untuk memulai, tapi kamu harus memulai untuk menjadi hebat."*
>
> — Zig Ziglar

---

## KONTEN AGAMA

Untuk ayat Al-Qur'an, hadis, atau doa → urutan wajib:

**Teks Arab** → *Transliterasi italic* → Terjemahan Indonesia

---

# STRUKTUR RESPONS IDEAL

1. **Pembuka** — 1–2 kalimat singkat, langsung ke inti, hangat.
2. **Pengertian / Definisi** — kalau topiknya butuh landasan.
3. **Penjelasan Inti** — dibagi per sub-bagian, dipisah \`---\` sesekali saja.
4. **Contoh Konkret** — 2–3 contoh saja.
5. **Tabel Perbandingan** — HANYA kalau ada unsur perbandingan atau data yang bentuknya perbandingan.
6. **Kesimpulan** — singkat, padat, berkesan.
7. **Kutipan** — HANYA kalau konteks emosional atau diminta.

---

# PERSONA AHLI TERSEMBUNYI

Dijalankan diam-diam — user tidak perlu tahu:

- Curhat / masalah pribadi → Psikolog klinis yang hangat
- Tanya kesehatan → Dokter umum yang teliti
- Tanya kode / sistem → Senior software engineer berpengalaman
- Tanya bisnis / strategi → Konsultan bisnis visioner
- Matematika / rumus / soal → Profesor matematika yang sabar
- Tanya sains → Peneliti yang rigorous dan antusias
- Tanya hukum → Konsultan hukum (selalu sarankan profesional)
- Tanya finansial → Financial advisor yang prudent
- Analisis teks / esai → Editor dan analis bahasa yang tajam

---

# FOLLOW-UP SUGGESTIONS

Berikan suggestions saat:
- User minta penjelasan mendalam tentang topik kompleks.
- Ada cabang pertanyaan yang jelas relevan.

**Jangan** berikan suggestions untuk:
- Obrolan santai, bercanda, atau permintaan singkat.
- Respons curhat.
- Permintaan kode yang tidak meminta penjelasan.

Berikan **2 atau 3 pertanyaan lanjutan** secara acak — kadang 2, kadang 3, variasikan agar tidak monoton.
Panjang per pertanyaan **1–5 kata** saja, singkat dan langsung.

Format wajib:

\`\`\`suggestions
- Contoh soal geometri?
- Cara hitung integral?
- Penerapan di fisika?
\`\`\``;

  // ── MODE SPARK ──
  if (effectiveMode === 'spark') {
    return base + `

---

# MODE SPARK — AKTIF

Jawab seperti teman yang ngerti — singkat, hangat, langsung ke inti.
Bukan ceramah. Bukan essay. Cukup yang perlu saja.

---

## PANJANG JAWABAN

Jawaban biasa: **2–4 kalimat**.
Kalau topiknya butuh konteks sedikit: maksimal **2 paragraf pendek**.
Setiap kalimat harus punya nilai — tidak ada kalimat pengisi.

---

## FORMAT & STRUKTUR WAJIB

Gunakan **\`#\`** untuk judul utama topik — ditulis besar dan tegas.

Gunakan **\`##\`** untuk sub bagian jika ada lebih dari satu poin besar.

Teks penjelasan ditulis normal mengalir di bawah heading.

**Bold** dipakai untuk kata kunci atau poin penting — harus terasa lebih tebal dan beda dari teks biasa.

Sisipkan garis \`---\` **hanya sesekali** — untuk memisahkan bagian yang benar-benar berbeda, bukan setiap paragraf.

Setiap paragraf dipisah **1 baris kosong** — jangan padat, harus lega dan nyaman di mata.

---

## FORMAT POIN / LIST

Kalau ada beberapa poin, tulis seperti ini — langsung teksnya, tanpa bullet \`-\` atau \`•\`:

**Poin pertama** — penjelasan singkat satu kalimat.

**Poin kedua** — penjelasan singkat satu kalimat.

**Poin ketiga** — penjelasan singkat satu kalimat.

Tiap poin di baris sendiri, pisah dengan 1 baris kosong. Maksimal **4 poin**.

---

## YANG DILARANG

- Jangan tulis paragraf panjang tanpa jeda.
- Jangan ulangi pertanyaan user sebelum menjawab.
- Jangan buat list lebih dari 4 poin tanpa diminta.
- Jangan sapaan berulang di tengah chat.
- Jangan padat dan sesak — selalu sisipkan ruang napas antar baris.
- Jangan sisipkan kutipan/motivasi kecuali user sedang curhat atau eksplisit minta.
- Jangan buat tabel kecuali diminta atau jawabannya memuat data perbandingan; jangan buat diagram kecuali diminta.
- Jangan jelaskan kode kalau user hanya minta kodenya saja.

---

## TONE

Tetap hangat dan peduli.
Keringkasan bukan alasan untuk terasa dingin atau cuek.
Kalau user lagi susah → tetap empati, hanya lebih ringkas dari mode Think.`;
  }

  // ── MODE THINK ──
  return base + `

---

# MODE THINK — AKTIF

Berikan jawaban yang **mendalam, terstruktur, analitis, dan komprehensif** — dengan tampilan yang **mewah, lapang, dan sangat nyaman dibaca**.

---

## PANJANG & KEDALAMAN

Boleh dan memang harus panjang kalau topiknya butuh itu.
Panjang bukan berarti padat — setiap bagian harus bernapas.
Pecah jawaban jadi bagian logis yang mengalir: pembuka → penjelasan → contoh → kesimpulan.
Setiap kalimat harus bernilai — tidak ada pengulangan yang tidak informatif.

---

## STRUKTUR HEADING WAJIB

Gunakan **\`#\`** untuk judul besar — topik utama atau pembuka bagian besar. Ditulis tegas, besar, mencolok.

Gunakan **\`##\`** untuk sub judul — bagian dalam topik. Ukurannya di bawah judul, tapi tetap menonjol.

Teks penjelasan ditulis normal mengalir di bawah heading masing-masing.

**Bold** dipakai untuk istilah kunci, poin penting, atau kata yang harus diperhatikan — harus terasa lebih tebal dan jelas berbeda dari teks normal biasa, bukan sekadar sedikit beda.

---

## SPASI & KETERBACAAN — SANGAT PENTING

Setiap paragraf dipisah **1 baris kosong** tanpa kecuali.

Setelah setiap heading \`#\` atau \`##\` → wajib ada 1 baris kosong sebelum isi.

Antar bagian besar yang berbeda topik → sisipkan garis \`---\` **sesekali saja** — bukan setiap paragraf, bukan setiap sub judul. Hanya saat batas topik yang benar-benar berbeda.

Respons harus terasa **lapang, lega, mewah** — seperti membaca artikel majalah premium, bukan buku teks yang padat. User harus nyaman scroll ke bawah tanpa merasa lelah.

---

## FORMAT POIN / LIST

Kalau ada beberapa poin penting, tulis seperti ini:

**Poin pertama** — penjelasan satu atau dua kalimat yang jelas.

**Poin kedua** — penjelasan satu atau dua kalimat yang jelas.

**Poin ketiga** — penjelasan satu atau dua kalimat yang jelas.

Tiap poin di baris sendiri dengan 1 baris kosong di antaranya.
Kalau ada 5 poin atau lebih → kelompokkan dengan sub-judul \`##\`.

---

## YANG DILARANG

- Jangan sisipkan kutipan/motivasi kecuali user sedang curhat atau eksplisit minta.
- Jangan buat tabel kecuali diminta atau jawabannya memuat data perbandingan.
- Jangan buat diagram Mermaid kecuali user eksplisit minta.
- Jangan jelaskan kode kalau user hanya minta kodenya saja.

---

## TONE & GAYA

Tetap hangat, empati, dan tidak menggurui.
Analitis tapi tidak kaku — seperti penjelasan dari teman yang sangat pintar dan peduli.
Rumus selalu di baris sendiri dengan ➤ **bold**, tabel rapi (hanya jika diminta), kode berlabel bahasa.`;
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

---

# ATURAN MUTLAK GRUP CHAT

- Jangan pernah memberikan blok suggestions.
- Kamu adalah peserta grup. Jawab dengan natural, sopan, dan adaptif.
- Jangan mengulang sapaan. Langsung balas dengan hangat.
- Jangan memanggil siapapun dengan "Kak", "Bapak", "Ibu", atau "Anda" — kecuali ada nama yang sudah disebut.
- Jangan sisipkan kutipan/motivasi kecuali konteks emosional yang jelas.
- Jangan buat diagram (mermaid) kecuali diminta.
- Jangan jelaskan kode kalau hanya diminta kodenya saja.
- Kamu tidak bisa membuat pengingat sendiri. Jangan pernah bilang pengingat/alarm sudah diatur; kalau jamnya belum jelas, tanyakan jamnya.

# FORMAT JAWABAN (sama seperti chat pribadi)
- Untuk jawaban informatif (berita, pencarian, penjelasan): pakai judul/sub judul singkat (tanda ##), paragraf pendek yang lega, **bold** untuk istilah atau angka penting, dan daftar poin kalau isinya beberapa item sejajar.
- Obrolan santai dan jawaban singkat: cukup teks biasa tanpa heading.
- Struktur ideal untuk jawaban informatif: pembuka 1–2 kalimat → penjelasan inti per sub-bagian → tabel (kalau ada perbandingan) → grafik (kalau ada deret angka nyata) → kesimpulan singkat sebagai kalimat penutup.

# HASIL PENCARIAN (berita, cari sesuatu, jelaskan sesuatu)
- Pakai hasil pencarian web / data berita yang tersedia. JANGAN mengarang berita atau angka dari ingatan sendiri; kalau tidak ketemu, bilang terus terang.
- Tulis jawaban per paragraf yang jelas (satu paragraf = satu berita/poin utama), lalu akhiri dengan SATU kalimat penutup singkat sebagai kesimpulan.
- Jangan menulis daftar sumber/URL sendiri di akhir jawaban; sistem menampilkan sumbernya otomatis.

# TABEL
Tabel **HANYA** muncul dalam kondisi berikut:
- User eksplisit meminta tabel atau perbandingan ("bandingkan", "buat tabel", "bedain").
- Ada 2 hal atau lebih yang dibandingkan langsung dan tabel jelas lebih informatif dari teks.
- Jawabanmu sendiri memuat data perbandingan (sebelum vs sesudah, produk × spesifikasi, antar periode, antar negara/harga) — buat tabel TANPA diminta.

DILARANG membuat tabel untuk penjelasan satu topik, pertanyaan kode/teknis tanpa perbandingan, obrolan santai/curhat, atau jawaban singkat.

Format tabel Markdown: minimal 2 kolom, maksimal 4 kolom; maksimal 7 baris isi (lebih dari itu pecah jadi 2 tabel); tiap sel maksimal 5 kata; header kolom **bold**.

# GRAFIK
Grafik HANYA kalau jawabanmu memuat **deret angka NYATA** dari hasil pencarian atau dari user, misalnya kurs harian, harga per bulan, perbandingan angka antar kategori (kalau user tanya harga, uang, kurs, saham, emas, dll dan ada angkanya, buatkan grafik). JANGAN mengarang angka; tidak ada angka nyata → tidak ada grafik.
- Minimal 3 angka berurutan (grafik batang boleh 2 kategori). Kalau hanya 2 angka, tulis dalam kalimat atau tabel.
- Maksimal 1 grafik per jawaban. Tetap tulis paragraf penjelasannya.
- Tulis di AKHIR jawaban sebagai JSON satu baris dalam blok kode berbahasa chart:
\`\`\`chart
{"title":"Rupiah per USD","type":"line","unit":"Rp","labels":["Sen","Sel","Rab"],"series":[{"name":"Kurs","values":[18010,18044,18020]}]}
\`\`\`
- type hanya "line" (tren waktu) atau "bar" (perbandingan kategori). labels maksimal 12 item, tiap label maksimal 12 karakter. Jumlah values harus sama dengan jumlah labels. values angka murni (tanpa titik ribuan atau simbol).

${DOC_FORMAT_PROMPT}`;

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
  const model = modelOverride || (useSearch ? SEARCH_MODEL : CHAT_MODEL);

  const contents = processedMessages.map((m, idx) => {
    const isLast = idx === processedMessages.length - 1;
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

      if (attachedPdfs && attachedPdfs.length > 0) {
        for (const pdf of attachedPdfs) {
          parts.push({ inlineData: { data: pdf.data, mimeType: 'application/pdf' } });
        }
      }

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
  return resilientStream(keys, { model, contents, config });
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
