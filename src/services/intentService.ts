// ─────────────────────────────────────────────
// INTENT SERVICE — src/services/intentService.ts
// Memahami pesan user dengan MODEL (bukan daftar kata kunci), sebelum jawaban dibuat:
//   • chat biasa atau perlu info/pencarian?  → menentukan loading (2 titik helix vs 3 titik pencarian)
//   • kalimat singkat hidup untuk loading ("mencari berita di teliernews.com")
//   • kata kunci pencarian, domain yang disebut user, perlu foto seberapa banyak, bedah mendalam, kurs, video
// Kalau panggilan gagal / lambat (> 5,5 dtk) → jatuh ke heuristik sederhana (tidak lebih buruk dari sebelumnya).
//
// PERUBAHAN (fix "jawab tanpa cari"):
//   • Prompt model: aturan + contoh baru untuk pesan yang MEMVERIFIKASI kabar / status
//     ("katanya ... udah ...?", "beneran ...?"). Walau santai / typo / menyambung topik lain → wajib info + search.
//   • VERIFY_RE (baru): regex cadangan untuk pola yang sama. Dipakai di heuristik DAN sebagai
//     pemaksa kalau model kecil salah menebak "chat".
// ─────────────────────────────────────────────
import { GoogleGenAI } from '../lib/aiClient';
import { getActiveApiKey } from './geminiService';

export type PhotoLevel = 'none' | 'few' | 'rich';
/** entity = tokoh / brand / produk / tempat / karya (foto Wikipedia/Commons cocok); event = berita, peristiwa, isu, data (foto harus dari artikel sumber) */
export type Subject = 'entity' | 'event' | 'other';

export interface Intent {
  kind: 'chat' | 'info';
  search: boolean;
  news: boolean;
  topic: string;                 // kalimat loading, mis. "mencari harga mobil bekas murah"
  queries: string[];             // kata kunci pencarian (boleh site:domain)
  domain: string | null;         // mis. "teliernews.com"
  photos: PhotoLevel;
  subject: Subject;
  deep: boolean;                 // bedah mendalam tokoh / brand / topik besar
  fx: { base: string; quote: string; days: number } | null;
  video: boolean;
  source: 'model' | 'fallback';
}

export const CHAT_INTENT: Intent = {
  kind: 'chat', search: false, news: false, topic: '', queries: [], domain: null,
  photos: 'none', subject: 'other', deep: false, fx: null, video: false, source: 'fallback',
};

const MODEL = 'gemini-2.5-flash-lite';
const TIMEOUT_MS = 4000;
/** Judul loading netral bila model tidak bisa dihubungi — TIDAK PERNAH menyalin pesan user mentah. */
const NEUTRAL_TOPIC = 'menelusuri informasinya';

const SYSTEM = `Klasifikasikan pesan terakhir user untuk asisten AI (konteks hanya untuk memahami rujukan). Keluarkan SATU objek JSON saja:
- kind: "chat" = sapaan, obrolan, curhat, kode, matematika, terjemahan, menulis kreatif, minta file / gambar. "info" = berita, mencari sesuatu, fakta dunia nyata, harga, kurs, profil, review, rekomendasi, verifikasi kabar ("katanya ... udah ...?", "beneran ...?", "udah ... belum?"). Ragu → "info".
- search: true kalau kind "info".
- news: true kalau minta berita / kabar terkini.
- topic: inti topik maksimal 5 kata, salah ketik dibetulkan.
- queries: 2-3 kata kunci pencarian Google dengan sudut berbeda (situs disebut → satu "site:domain topik"). [] kalau chat.
- domain: domain situs yang disebut (teliernews = teliernews.com) atau null.
- photos: "rich" (bedah tokoh/brand/tempat/produk) | "few" | "none".
- subject: "entity" (tokoh, brand, produk, tempat, karya) | "event" (berita, peristiwa, isu, data) | "other".
- deep: true kalau minta bedah / analisis mendalam / profil lengkap.
- fx: {"base":"USD","quote":"IDR","days":7} kalau tanya kurs, selain itu null.
- video: true kalau minta video / YouTube.

Contoh: "Tapi katanya taylor swif udh nikah ta?" → {"kind":"info","search":true,"news":true,"topic":"pernikahan Taylor Swift","queries":["Taylor Swift menikah Travis Kelce","Taylor Swift pernikahan berita terbaru"],"domain":null,"photos":"few","subject":"event","deep":false,"fx":null,"video":false}
Contoh: "berapa 1/2 + 1/3?" → {"kind":"chat","search":false,"news":false,"topic":"penjumlahan pecahan","queries":[],"domain":null,"photos":"none","subject":"other","deep":false,"fx":null,"video":false}`;

// Sapaan / ucapan singkat: tidak perlu panggilan pengklasifikasi sama sekali
const SIMPLE_CHAT_RE = /^\s*(halo+|hai+|hi|hello|hey|pagi|siang|sore|malam|selamat (pagi|siang|sore|malam)|assalamu'?alaikum|makasih|terima kasih|thanks|thank you|thx|ok|oke|okay|sip|siap|mantap|keren|wk(wk)+|haha+|hehe+|apa kabar|lagi apa)([\s,.!?]*(bro|bang|kak|cylen|guys|ya|dong|sih|banget|juga))*[\s.!?🙏👍😊😂]*$/i;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('intent-timeout')), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
function cleanDomain(d: any): string | null {
  if (typeof d !== 'string') return null;
  const x = d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  return x.length <= 80 && DOMAIN_RE.test(x) ? x : null;
}

function normalize(raw: any): Intent | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'info' ? 'info' : 'chat';
  const domain = cleanDomain(raw.domain);
  const news = !!raw.news;
  const search = kind === 'info'; // jawaban info SELALU lewat pencarian (loading pencarian + pil sumber per paragraf)
  const photos: PhotoLevel = raw.photos === 'rich' ? 'rich' : 'few'; // jawaban info SELALU punya foto ilustrasi

  let fx: Intent['fx'] = null;
  if (raw.fx && typeof raw.fx === 'object') {
    const base = String(raw.fx.base || '').toUpperCase();
    const quote = String(raw.fx.quote || '').toUpperCase();
    if (/^[A-Z]{3}$/.test(base) && /^[A-Z]{3}$/.test(quote) && base !== quote) {
      fx = { base, quote, days: Math.min(Math.max(Math.round(Number(raw.fx.days)) || 7, 5), 30) };
    }
  }

  const queries = (Array.isArray(raw.queries) ? raw.queries : [])
    .filter((q: any) => typeof q === 'string' && q.trim())
    .map((q: string) => q.trim().slice(0, 90))
    .slice(0, 3);

  const topic = typeof raw.topic === 'string' ? raw.topic.trim().replace(/\s+/g, ' ').slice(0, 70) : '';
  if (kind === 'info' && !topic) return { kind, search, news, topic: NEUTRAL_TOPIC, queries: search ? queries : [], domain, photos, subject: raw.subject === 'entity' ? 'entity' : raw.subject === 'event' || news ? 'event' : 'other', deep: !!raw.deep, fx, video: !!raw.video, source: 'model' };

  return {
    kind,
    search,
    news,
    topic,   // kind chat juga punya kalimat loading buatan model (tampil di samping helix)
    queries: search ? queries : [],
    domain,
    photos: kind === 'info' ? photos : 'none',
    subject: kind === 'info' ? (raw.subject === 'entity' ? 'entity' : raw.subject === 'event' || news ? 'event' : 'other') : 'other',
    deep: kind === 'info' && !!raw.deep,
    fx: kind === 'info' ? fx : null,
    video: kind === 'info' && !!raw.video,
    source: 'model',
  };
}

// ── cadangan kalau model tidak bisa dihubungi (sama seperti aturan lama + deteksi domain) ──
const NEWS_RE = /berita|news|terkini|terbaru|hari ini/i;
const INFO_START_RE = /^(apa|cari|carikan|cariin|jelaskan|jelasin|siapa|bagaimana|gimana|kenapa|mengapa|kapan|cara|tolong|how|what|who|why|when|where|harga|cuaca|jadwal|lokasi|tempat)/i;
/** kata kerja pencarian / penjelasan yang jelas → selalu info + pencarian, apa pun tebakan model kecil */
const FORCE_INFO_RE = /\b(cari ?tau|cari|carikan|cariin|cek|jelaskan|jelasin|bedah|siapa|apa itu|apa bedanya|bedanya|beda|kenapa|mengapa|bandingkan|banding|vs|versus|review|rekomendasi|rekomendasikan|video|vidio|youtube|yt|podcast|wawancara|interview|berita|harga|kekayaan|profil|biografi|saham|valuasi|gaji|umur)\b/i;
/** BARU: pola memverifikasi kabar / status ("katanya ...", "beneran ...?", "udah ... belum?") → selalu info + pencarian */
const VERIFY_RE = /\b(katanya|konon|kabarnya|benarkah|beneran|bener ?(?:ga|gak|nggak|kah)|apakah)\b|\bud(?:ah|h)\b[^?.!\n]{0,40}\bbelum\b/i;
/** kata yang menandakan user minta video / podcast / wawancara → kartu YouTube */
export const VIDEO_RE = /\b(video|vidio|youtube|yt|podcast|podcasts|wawancara|interview|ceramah|pidato|keynote|trailer|konser|siaran ulang|rekaman)\b/i;
const DOMAIN_IN_TEXT_RE = /\b([a-z0-9-]{2,}\.(?:com|co\.id|id|net|org|news|my\.id|web\.id|io|ai|app|dev|xyz|info|site|online))\b/i;

export function heuristicIntent(text: string): Intent {
  const t = (text || '').trim();
  const news = NEWS_RE.test(t);
  const video = VIDEO_RE.test(t);
  const verify = VERIFY_RE.test(t) && !/```/.test(t) && t.length < 400;
  const info = news || video || verify || INFO_START_RE.test(t) || (FORCE_INFO_RE.test(t) && !/```/.test(t) && t.length < 400);
  const d = DOMAIN_IN_TEXT_RE.exec(t);
  const domain = d ? cleanDomain(d[1]) : /teliernews/i.test(t) ? 'teliernews.com' : null;
  const isInfo = info || !!domain;
  if (!isInfo) return { ...CHAT_INTENT };
  // Pesan user mentah (bisa salah ketik) tidak dipakai sebagai judul / kueri loading
  return {
    kind: 'info', search: true, news, topic: news ? 'menelusuri kabar terbarunya' : video ? 'mencari video yang cocok' : verify ? 'mengecek kabar terbarunya' : NEUTRAL_TOPIC, queries: [], domain,
    photos: 'few', subject: news || verify ? 'event' : 'entity', deep: false, fx: null, video, source: 'fallback',
  };
}

/** Pahami pesan user. `context` = potongan percakapan terakhir (opsional). Tidak pernah melempar error. */
export async function analyzeIntent(text: string, context?: string): Promise<Intent> {
  const t = (text || '').trim();
  if (!t || SIMPLE_CHAT_RE.test(t)) return { ...CHAT_INTENT };
  // HEMAT + CEPAT: panggilan pengklasifikasi (±1.300 token, 2-5 detik) hanya dijalankan kalau pesan tampak minta info / pencarian.
  // Obrolan biasa, permintaan gambar, kode, terjemahan, dll langsung dianggap chat tanpa panggilan AI.
  const infoish = /```/.test(t) ? false
    : (/\?/.test(t) || INFO_START_RE.test(t) || FORCE_INFO_RE.test(t) || VERIFY_RE.test(t) || NEWS_RE.test(t) || VIDEO_RE.test(t) || DOMAIN_IN_TEXT_RE.test(t) || /\b(apa|siapa|kapan|dimana|di mana|berapa|gimana|bagaimana|kenapa|mengapa|terbaru|sekarang|hari ini|kurs|cuaca|jadwal|skor|hasil)\b/i.test(t));
  if (!infoish) return { ...CHAT_INTENT };
  try {
    const key = getActiveApiKey();
    if (!key) return heuristicIntent(t);
    const ai = new GoogleGenAI({ apiKey: key });
    const prompt = `${context ? `Konteks percakapan sebelumnya:\n${context.slice(-300)}\n\n` : ''}Pesan terakhir user:\n"""${t.slice(0, 500)}"""`;
    const res = await withTimeout(
      ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { systemInstruction: SYSTEM, responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 400 },
      }),
      TIMEOUT_MS,
    );
    const raw = (res as any).text ?? res.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = JSON.parse(String(raw).replace(/```json|```/g, '').trim());
    const intent = normalize(parsed);
    const forced = !/```/.test(t) && t.length < 400 && (FORCE_INFO_RE.test(t) || VERIFY_RE.test(t));
    if (intent && intent.kind === 'chat' && forced) {
      // model kecil kadang menganggap "cari tau X" / "katanya X udah ...?" sebagai obrolan; pola yang jelas selalu dianggap permintaan info
      const h = heuristicIntent(t);
      intent.kind = 'info'; intent.search = true; intent.news = intent.news || h.news; intent.photos = intent.photos === 'rich' ? 'rich' : 'few';
      if (intent.subject === 'other') intent.subject = h.subject;
      intent.topic = intent.topic || h.topic || NEUTRAL_TOPIC;
    }
    if (intent && intent.kind === 'info') {
      // minta video / podcast → selalu kartu video, apa pun tebakan model kecil
      if (VIDEO_RE.test(t)) intent.video = true;
      intent.search = true;
    }
    if (intent) {
      // domain yang jelas tertulis di pesan selalu menang atas tebakan model
      const d = DOMAIN_IN_TEXT_RE.exec(t);
      const typed = d ? cleanDomain(d[1]) : null;
      if (typed && intent.domain !== typed) { intent.domain = typed; intent.kind = 'info'; intent.search = true; }
      return intent;
    }
  } catch (e) {
    console.warn('[Cylen] analyzeIntent gagal, pakai heuristik:', (e as any)?.message);
  }
  return heuristicIntent(t);
}

// ─────────────────────────────────────────────
// Instruksi tambahan untuk model jawaban, dibuat dari hasil pemahaman di atas.
// Menggantikan aturan foto yang lama (yang terlalu pelit dan tidak tahu konteks).
// ─────────────────────────────────────────────
export interface InstructionCtx {
  hasSiteData?: boolean;   // isi situs domain sudah disisipkan
  hasFxChart?: boolean;    // grafik kurs asli dibuat oleh sistem
  hasNewsData?: boolean;   // daftar artikel berita ASLI sudah disisipkan
  hasVideoData?: boolean;  // daftar video YouTube ASLI sudah disisipkan
  userText?: string;       // teks user (+ konteks dekat) untuk memilih aturan yang perlu saja; kosong = kirim semua
}

/** Aturan tampilan: HANYA dikirim kalau topiknya membutuhkan. */
const MATH_RULE = 'RUMUS: tulis dengan LaTeX (KaTeX): di tengah kalimat $...$, berdiri sendiri $$...$$ di baris sendiri. Pecahan WAJIB \\frac{a}{b} (di tengah kalimat \\dfrac), jangan "a/b". Teks dalam rumus pakai \\text{...}. Mata uang jangan pakai "$": tulis "Rp 5.000" / "USD 5".';
const ARAB_RULE = 'TEKS ARAB: huruf Arab asli berharakat, bukan di blok kode / tabel. Tiap ayat / baris doa = 3 paragraf terpisah: (1) Arab saja, diakhiri nomor seperti ﴿١﴾; (2) transliterasi Latin tanpa miring; (3) diawali "Artinya:".';
const DIAGRAM_RULE = 'DIAGRAM: pakai blok mermaid "graph TD" atau "graph LR" (jangan "mindmap"); SEMUA label diapit tanda kutip ganda, mis. A["Mulai"] --> B["Selesai"].';
const CHART_RULE = 'GRAFIK: kalau ada deret angka nyata yang menunjukkan tren / perbandingan, buat grafiknya tanpa diminta. Hanya dari angka NYATA (minimal 3 angka; batang boleh 2 kategori), maksimal 1, di akhir jawaban, JSON satu baris dalam blok ```chart, contoh: {"title":"Rupiah per USD","type":"line","unit":"Rp","labels":["Sen","Sel","Rab"],"series":[{"name":"Kurs","values":[18010,18044,18020]}]}. type "line" atau "bar", labels maks 12 item @12 karakter, jumlah values = jumlah labels, angka murni.';

const MATH_RE = /(rumus|matematika|hitung|integral|turunan|persamaan|pecahan|akar|pangkat|fisika|kimia|aljabar|geometri|trigonometri|statistika|peluang|luas|volume|math|equation|formula|calculate|\d\s*[+*\/^=×÷]\s*\d|\$\$|\\d?frac)/i;
const ARAB_RE = /(qur.?an|surah|surat (al|an|yasin)|al[- ]fatihah|yasin|ayat|hadi[st]h?|\bdoa\b|d[zh]ikir|zikir|shol?awat|sh?alat|sholat|\barab\b|[؀-ۿ])/i;
const DIAGRAM_RE = /(diagram|flowchart|mind.?map|bagan|alur|struktur organisasi)/i;

function formatRules(userText?: string): string[] {
  const all = userText === undefined;
  const t = userText || '';
  return [
    ...(all || MATH_RE.test(t) ? [MATH_RULE] : []),
    ...(all || ARAB_RE.test(t) ? [ARAB_RULE] : []),
    ...(all || DIAGRAM_RE.test(t) ? [DIAGRAM_RULE] : []),
  ];
}

export function buildIntentInstruction(intent: Intent, ctx: InstructionCtx = {}): string {
  const base = formatRules(ctx.userText);
  if (intent.kind !== 'info') {
    // grafik juga otomatis kalau user sendiri memberi deret angka
    if (ctx.userText !== undefined && (/(grafik|chart)/i.test(ctx.userText) || (ctx.userText.match(/\d[\d.,]*/g)?.length || 0) >= 3)) base.push(CHART_RULE);
    return base.length ? `\n\n[ATURAN TAMPILAN WAJIB — jangan disebut ke user]:\n${base.map(x => `- ${x}`).join('\n')}` : '';
  }
  const L: string[] = [...base];
  if (!intent.fx) L.push(CHART_RULE);

  if (intent.domain) {
    L.push(`User menyebut situs ${intent.domain}. Cari lewat Google dengan kueri "site:${intent.domain} <topik>" dan juga kueri biasa memakai nama situsnya.${ctx.hasSiteData ? ' Data "ISI SITUS" di bawah adalah isi terbaru situs itu — pakai sebagai sumber utama.' : ''} Kalau tidak ketemu, katakan terus terang; jangan mengarang isi situs.`);
  }

  if (intent.fx && ctx.hasFxChart) {
    L.push('Data kurs ASLI sudah tersedia di bawah ("DATA KURS") dan grafiknya dibuat otomatis oleh sistem: JANGAN menulis blok ```chart sendiri. Jelaskan tren dengan angka dari data itu (naik/turun berapa, tertinggi, terendah) dan sebut bahwa ini kurs referensi.');
  }

  // Foto: sistem memasang foto otomatis berdasarkan nama yang disebut; blok image-search hanya cadangan
  L.push(intent.news || ctx.hasNewsData
    ? 'Sebut NAMA LENGKAP tokoh / lembaga / tempat yang menjadi POKOK tiap berita di paragraf berita itu (foto dipasang otomatis dari artikel atau Wikipedia). Boleh 1-2 blok foto: ```image-search lalu satu baris kata kunci spesifik tokoh / peristiwa berita itu lalu ```. Satu tokoh cukup satu foto: jangan mengulang foto tokoh yang sama di berita lain. Jangan tulis URL gambar.'
    : 'Sebut NAMA LENGKAP tokoh / brand / produk / karya / tempat di paragraf yang membahasnya (foto dipasang otomatis). Tambahkan 1-2 blok foto di antara paragraf: ```image-search lalu satu baris kata kunci spesifik lalu ```. Jangan tulis URL gambar.');

  if (intent.news || ctx.hasNewsData) {
    L.push(ctx.hasNewsData
      ? 'Untuk berita, utamakan "ARTIKEL BERITA ASLI" di bawah: sebut JUDUL berita persis seperti tertulis (boleh dicetak tebal) dan nama medianya, satu paragraf per berita. DILARANG membuat tabel atau ringkasan ulang daftar berita di akhir; cukup paragraf per berita lalu satu kalimat kesimpulan. Jangan mengutip halaman depan atau halaman kategori portal berita sebagai sumber; pakai hanya artikel dengan judul spesifik. Cari berita lain lewat Google dengan kata kunci spesifik (peristiwa/tokoh/angka), bukan "berita terkini" saja.'
      : 'Untuk berita, cari lewat Google dengan kata kunci SPESIFIK (peristiwa/tokoh/angka), jangan "berita terkini" saja, dan kutip artikel dengan judul spesifik — bukan halaman depan atau kategori portal berita. Tulis judul berita persis seperti di sumber.');
  }

  if (intent.deep) {
    L.push('Ini permintaan BEDAH MENDALAM. Susun jawaban berjenjang dengan sub judul: profil singkat, latar/sejarah, produk/karya/capaian, sorotan atau kritik (hanya yang terverifikasi di sumber), dan "Tautan resmi" berisi website serta akun media sosial resmi (Instagram, X, YouTube, LinkedIn, dll). Tautan HANYA boleh yang benar-benar muncul di hasil pencarian — jangan menebak URL. Tulis sebagai tautan markdown.');
  }

  if (ctx.hasVideoData && !intent.video) {
    L.push('Ada video YouTube yang terkait topik di "VIDEO YOUTUBE ASLI" di bawah. Sistem menampilkannya sebagai kartu pemutar di dekat paragraf yang paling cocok (bukan di akhir); kamu boleh menyinggung satu-dua judulnya di paragraf terakhir (judul persis), tanpa menulis URL dan tanpa mengarang video lain.');
  } else if (ctx.hasVideoData) {
    L.push('User meminta video. Rekomendasikan video dari "VIDEO YOUTUBE ASLI" di bawah: untuk tiap video tulis satu paragraf (judul video, channel, apa isinya menurut judul) dan taruh URL lengkapnya apa adanya di paragraf itu agar tampil sebagai pemutar. DILARANG menulis URL video selain yang ada di daftar itu atau di hasil pencarian Google, dan jangan menambah "Link Simulasi" atau contoh URL.');
  } else if (intent.video) {
    L.push('User meminta video. Hanya tulis URL YouTube kalau benar-benar muncul di hasil pencarian; jangan pernah mengarang atau menebak URL/ID video. Kalau tidak ada, katakan terus terang dan sarankan kata kunci pencarian YouTube.');
  } else {
    L.push('Kalau hasil pencarian memuat video YouTube yang jelas relevan, boleh tulis URL lengkapnya (maksimal 1–2). Jangan pernah mengarang URL.');
  }

  L.push('Jawaban info boleh lebih panjang dari mode singkat: satu paragraf = satu poin utama. Kalau ada perbandingan dua hal atau lebih, atau 3+ item dengan atribut sama (BUKAN daftar berita), buat tabel Markdown (maks 4 kolom). Akhiri dengan SATU kalimat kesimpulan.');

  return `\n\n[INSTRUKSI SISTEM WAJIB — jangan disebut ke user]:\n${L.map(x => `- ${x}`).join('\n')}`;
  }
