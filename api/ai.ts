// api/ai.ts
// Pintu tunggal ke AI. SEMUANYA lewat Runware (berbayar), tidak ada lagi Gemini gratis. Kunci AI hanya ada di server (env Vercel), TIDAK pernah dikirim ke browser.
//  • kind "stream"   → jawaban utama chat (butuh TIKET dari api/chat-gate = sudah lolos jatah harian)
//  • kind "generate" → panggilan kecil (intent, narator, pengingat, memori) dengan batas harian ringan.
//                      Model gambar dianggap "berat" dan juga butuh tiket.
//  • kind "news"     → berita GNews (kunci GNews juga hanya di server)
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { randomUUID } from 'crypto';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// ⚙️ PENGATURAN
const REQUIRE_TICKET = true;     // saklar darurat: false = jawaban chat tidak lagi wajib lolos gerbang (ikut set GATE_ENABLED=false di src/lib/chatGate.ts)
const TICKET_MAX_USES = 40;      // berapa kali satu tiket (= satu pesan) boleh memanggil AI (percobaan ulang, agent, gambar, dll)
const LITE_DAILY_CAP = 400;      // batas panggilan kecil per user per hari
// Nama model lama yang masih dikirim app → dijalankan oleh model Runware di bawah
const TEXT_MODELS = new Set(['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash']);
const IMAGE_MODELS = new Set(['gemini-3.1-flash-image']);
const DEFAULT_TEXT_MODEL = 'google:gemini@3.1-flash-lite'; // Cylen biasa, baca foto / dokumen
const DEFAULT_IMAGE_MODEL = 'runware:400@6';               // gambar baru (paling murah)
const EDIT_IMAGE_MODEL = 'google:gemini-nano-banana@3';    // edit foto yang dikirim user

// Model chat Runware (berbayar) yang boleh dipanggil. Samakan dengan src/lib/runwareModels.ts.
const RUNWARE_URL = 'https://api.runware.ai/v1/chat/completions';
const RUNWARE_MAX_TOKENS = 8192;          // batas panjang jawaban (pengaman biaya)
const RUNWARE_MAX_INPUT_CHARS = 60000;   // batas total teks ke AI (±15 ribu token), pengaman biaya
const RUNWARE_CHAT_MODELS = new Set([
  'deepseek:v4@flash', 'openai:gpt@6-luna', 'anthropic:claude@haiku-5.5', 'anthropic:claude@sonnet-5.5', 'google:gemini@3.1-flash-lite',
  'google:gemma@4-31b', 'minimax:m3.1@flash', 'zai:glm@5.3-flash', 'xai:grok@4.3', 'alibaba:qwen@4-max',
  'google:gemini@4-hydrogen', 'moonshotai:kimi@k3.1-pro', 'anthropic:claude@opus-5.5',
]);

// Model gambar / video / suara Runware
const MEDIA_MODELS: Record<string, { kind: 'image' | 'video' | 'voice'; params?: Record<string, unknown> }> = {
  'runware:400@6': { kind: 'image' },
  'rundiffusion:300@100': { kind: 'image' },
  'klingai:kling-image@3': { kind: 'image' },
  'google:gemini-nano-banana@3': { kind: 'image' },
  // video dibuat pendek (5 detik) supaya biayanya terkendali. P-Video: 480p mode cost (paling murah), lainnya sekitar 720p
  'prunaai:p-video@2-pro': { kind: 'video', params: { width: 832, height: 480, duration: 5, settings: { mode: 'cost' } } },
  'xai:grok-imagine@video-1.5-lite': { kind: 'video', params: { width: 1280, height: 720, duration: 5 } },
  'google:gemini@omni-flash-1.2': { kind: 'video', params: { width: 1280, height: 720, duration: 5 } },
  'heygen:voice@1.0-turbo': { kind: 'voice' },
};
// Suara HeyGen untuk mode Voice. Urutannya = urutan pilihan suara di aplikasi.
const VOICE_IDS = [
  '41f17b4ebd334ac99a91c2aada5f86d7', 'fca00394b42949c2a939acd456e3291f', '69a83c97b51a4bb5a3d0fb0ce1699431', '3195f3da04c94984a0a77a4b757c8119',
  '5f9c155f4108437f970c308c95b06e11', '6ab7f456be114a109f8c8006567f638c', '826be797681d4b1a92042b54b3c75c64', '9b71011176ac49ee8d0936c36566d665',
  '660022d4c7ff428cbb5787685e8df571', 'f415c3cd23db47c1b4fe834387d26449', '7e48c8d406b04a8089c5eb3cd057cb2e', 'd322a996ccc54505a170d5f9db7fd7dd',
  '049413e41c334753984c294d694afb5c', '880609d7e76e4360ba44e65f0774d4e6', 'aa9746e325ff46d482a54fe5bc87890f', '83548de556df48ba8c09c42a57c51d85',
  '48476d5a314943149b9522fb666b128a', '7bb4df56d7714d33bb88ed1dde8128f6', '75300849b571414c8d62693289cb6509', '8be9884ebd16499fbe0efb274e769ed5',
  '95fae2bb58b647c58ea32e6667f86b0e', 'a6752292cd204ac4a80a25fb575b1327', 'f43e55ae9fb540c6b62e23081c951748', '742d54da82fb46a8be11480d9ec6e3c3',
];
const VOICE_MAX_CHARS = 2000;                        // maksimal huruf sekali bicara
const VOICE_DAILY_CAP = 200;                         // maksimal jawaban bersuara per user per hari
const MEDIA_PER_TICKET = 3;                          // maksimal hasil media per satu pesan
// Ukuran video P-Video 480p per rasio. Lebar x tinggi HARUS persis seperti ini (sesuai dokumentasi Runware).
const PVIDEO_MODEL = 'prunaai:p-video@2-pro';
const PVIDEO_SIZES: Record<string, [number, number]> = {
  '16/9': [832, 480], '9/16': [480, 832], '4/3': [640, 480], '3/4': [480, 640], '3/2': [704, 480], '2/3': [480, 704], '1/1': [480, 480],
};

const wibDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

function statusOf(e: any): number {
  const s = e?.status ?? e?.code;
  if (typeof s === 'number' && s >= 100 && s < 600) return s;
  const m = /"code"\s*:\s*(\d{3})/.exec(String(e?.message || ''));
  return m ? Number(m[1]) : 500;
}
function msgOf(e: any): string {
  const raw = String(e?.message || 'Upstream error');
  const i = raw.indexOf('{');
  if (i !== -1) {
    try { const j = JSON.parse(raw.slice(i)); if (j?.error?.message) return String(j.error.message).slice(0, 300); } catch { /* bukan JSON */ }
  }
  return raw.slice(0, 300);
}
function fail(res: VercelResponse, e: any) {
  const st = statusOf(e);
  console.error('ai error', st, String(e?.message || '').slice(0, 300));
  // detail soal kunci tidak dibocorkan ke browser
  const message = st === 401 || st === 403 ? 'permission_denied' : (String(e?.message) === 'NO_KEYS' ? 'NO_API_KEY' : msgOf(e));
  return res.status(st >= 400 && st < 600 ? st : 500).json({ error: { code: st, message, status: 'ERR' } });
}

// Tiket jawaban: dibuat api/chat-gate.ts saat pesan lolos jatah. Tiap panggilan berat memakai 1 "uses".
async function useTicket(uid: string, id: string, maxUses = TICKET_MAX_USES): Promise<boolean> {
  if (!REQUIRE_TICKET) return true;
  if (!id) return false;
  const ref = db.doc(`quota/${uid}`);
  try {
    return await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const t = (s.data() as any)?.tickets?.[id];
      if (!t || Number(t.exp) < Date.now() || Number(t.uses) >= maxUses) return false;
      tx.update(ref, new FieldPath('tickets', id, 'uses'), Number(t.uses) + 1);
      return true;
    });
  } catch (e) {
    console.error('useTicket gagal', e);
    return false;
  }
}

// Batas panggilan kecil per hari (dicatat di dokumen terpisah liteQuota/{uid}, hanya server yang bisa menulis)
async function useLite(uid: string, coll = 'liteQuota', cap = LITE_DAILY_CAP): Promise<boolean> {
  const ref = db.doc(`${coll}/${uid}`);
  const day = wibDay();
  try {
    const s = await ref.get();
    const d: any = s.data();
    const n = d && d.day === day ? Number(d.n) || 0 : 0;
    if (n >= cap) return false;
    await ref.set({ day, n: n + 1 });
    return true;
  } catch (e) {
    console.error('useLite gagal', e);
    return false;
  }
}

// Format kiriman app (gaya Gemini) → format Runware (gaya OpenAI). Hanya teks.
function toRunwareMessages(r: any): { role: string; content: string }[] | null {
  const textOf = (parts: any[]): string | null => {
    if (parts.some((p) => typeof p?.text !== 'string')) return null; // ada foto / berkas: jalur ini belum mendukung
    return parts.map((p) => p.text).join('\n');
  };
  const out: { role: string; content: string }[] = [];
  const sys = r.config?.systemInstruction;
  if (typeof sys === 'string' && sys) out.push({ role: 'system', content: sys });
  const contents = Array.isArray(r.contents) ? r.contents : [];
  for (const c of contents) {
    const text = textOf(Array.isArray(c?.parts) ? c.parts : []);
    if (text === null) return null;
    if (text) out.push({ role: c.role === 'model' ? 'assistant' : 'user', content: text });
  }
  return out;
}

const packText = (text: string) => ({ text, candidates: [{ content: { parts: [{ text }] } }] });

// ── ROUTER "Cylen": memilih model termurah yang masih cocok dengan jenis pesan ──
const M_CHEAP = 'deepseek:v4@flash';                 // paling murah: obrolan, berita, kode ringan
const M_CODE = 'anthropic:claude@haiku-5.5';          // kode panjang / rumit, dokumen
const M_BACKUP = 'google:gemini@3.1-flash-lite';      // cadangan
const FIRST_TOKEN_MS = 15000;                         // model murah belum menjawab dalam 15 detik → pindah ke cadangan

const textOfContent = (c: any) => (Array.isArray(c?.parts) ? c.parts : []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('\n');
const CODE_SIGNS = /```|<\/?(html|body|div|span|script|style|head|section|button|input|form|table|ul|li|a|img)\b|\b(import|export)\s.+\sfrom\s|\bexport\s+(default|const|function)\b|\bfunction\s+\w+\s*\(|=>\s*\{|\binterface\s+\w+|\buse(State|Effect|Ref)\b|\bdef\s+\w+\(|\bclass\s+\w+/;
const CODE_WORDS = /\b(kode|code|coding|script|bug|error|eror|fungsi|function|komponen|component|html|css|tsx?|jsx?|python|sql|api|refactor|debug|program|website|web|aplikasi|app)\b/i;
const HEAVY_WORDS = /\b(arsitektur|architecture|refactor|optimasi|optimize|algoritma|algorithm|full ?stack|aplikasi lengkap|website lengkap|sistem lengkap|buat(kan|in)? (aplikasi|website|game|sistem)|migrasi|security|keamanan)\b/i;

// Keputusan dibuat dari isi pesan saja (tanpa acak), jadi satu chat tidak ganti-ganti model:
// obrolan / berita / pencarian / kode ringan → DeepSeek. Kode panjang atau rumit, dan dokumen → Claude Haiku.
// Kalau 6 pesan terakhir masih berisi kode panjang, tetap di model kode (tidak balik-balik).
function cylenRoute(r: any): { chain: string[]; maxTokens: number } {
  const contents: any[] = Array.isArray(r.contents) ? r.contents : [];
  const lastIdx = contents.map((c) => c?.role).lastIndexOf('user');
  const last = lastIdx >= 0 ? textOfContent(contents[lastIdx]) : '';
  // buang aturan sistem yang ditempel app di belakang pesan user
  const cut = last.search(/\n\n\[(INSTRUKSI SISTEM|ATURAN TAMPILAN|PENTING|AKSI AGENT|HASIL AKSI|INSTRUKSI PROJECT)/);
  const userText = cut > 0 ? last.slice(0, cut) : last;
  const isDoc = /ini permintaan dokumen|\[GENERATE_(?!IMAGE)[A-Z_]+/.test(last);
  const codeBlocks = (userText.match(/```/g) || []).length / 2;
  const hasCode = CODE_SIGNS.test(userText);
  const bigCode = hasCode && (userText.length > 1800 || codeBlocks >= 2);
  const heavyAsk = HEAVY_WORDS.test(userText) && (CODE_WORDS.test(userText) || hasCode);
  const recentBigCode = contents.slice(Math.max(0, lastIdx - 5), lastIdx).some((c) => { const t = textOfContent(c); return t.length > 1500 && /```/.test(t); });
  const strong = isDoc || bigCode || heavyAsk || (recentBigCode && (hasCode || CODE_WORDS.test(userText)));
  if (strong) return { chain: [M_CODE, M_BACKUP, M_CHEAP], maxTokens: RUNWARE_MAX_TOKENS };
  return { chain: [M_CHEAP, M_CODE, M_BACKUP], maxTokens: hasCode ? RUNWARE_MAX_TOKENS : 3000 };
}

async function runwareReply(res: VercelResponse, r: any, headers: Record<string, string>, fallbacks: string[] = [], maxTokens = RUNWARE_MAX_TOKENS) {
  const key = (process.env.RUNWARE_API_KEY_CYLENAI || '').trim();
  if (!key) return res.status(500).json({ error: { code: 500, message: 'NO_API_KEY', status: 'ERR' } });

  const messages = toRunwareMessages(r);
  if (!messages) return res.status(400).json({ error: { code: 400, message: 'attachment-not-supported', status: 'ERR' } });
  // terlalu panjang: pesan terakhir dipotong di tengah (awal + akhir tetap ada), bukan ditolak, supaya user tidak melihat error
  const total = messages.reduce((n, m) => n + m.content.length, 0);
  if (total > RUNWARE_MAX_INPUT_CHARS) {
    const last = messages[messages.length - 1];
    const keep = Math.max(2000, last.content.length - (total - RUNWARE_MAX_INPUT_CHARS));
    const half = Math.floor(keep / 2);
    last.content = last.content.slice(0, half) + '\n…(bagian tengah dipotong karena terlalu panjang)…\n' + last.content.slice(-half);
  }

  const tries = [String(r.model), ...fallbacks.filter((m) => m !== r.model)];
  let lastStatus = 502;
  for (let i = 0; i < tries.length; i++) {
    const model = tries[i];
    const isLast = i === tries.length - 1;
    const ac = new AbortController();
    // percobaan awal: kalau belum ada teks jawaban dalam 15 detik, batalkan dan pakai model cadangan
    const timer = setTimeout(() => ac.abort(), isLast ? 120000 : FIRST_TOKEN_MS);
    // "mikir" dikecilkan supaya cepat & hemat; kalau model menolak parameternya, ulangi tanpa parameter itu
    const call = (extra: Record<string, unknown>) => fetch(RUNWARE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, max_tokens: maxTokens, ...extra }),
      signal: ac.signal,
    });
    let started = false;
    try {
      let up = await call({ reasoning_effort: 'low' });
      if (up.status === 400 || up.status === 422) up = await call({});
      if (!up.ok || !up.body) {
        lastStatus = up.status === 402 ? 429 : up.status >= 400 ? up.status : 502; // 402 = saldo habis
        console.error('runware error', up.status, model, (await up.text().catch(() => '')).slice(0, 300));
        clearTimeout(timer);
        if (!isLast && lastStatus !== 429 && lastStatus !== 401 && lastStatus !== 403) continue;
        const message = lastStatus === 401 || lastStatus === 403 ? 'permission_denied' : lastStatus === 429 ? 'limit' : 'runware-failed';
        return res.status(lastStatus).json({ error: { code: lastStatus, message, status: 'ERR' } });
      }
      const reader = up.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let json: any;
          try { json = JSON.parse(data); } catch { continue; }
          if (json?.error) throw new Error(String(json.error.message || 'runware-failed'));
          const piece = json?.choices?.[0]?.delta?.content;
          if (typeof piece !== 'string' || !piece) continue;
          if (!started) { started = true; clearTimeout(timer); res.writeHead(200, headers); }
          res.write(JSON.stringify(packText(piece)) + '\n');
        }
      }
      clearTimeout(timer);
      if (started) return res.end();
      if (!isLast) continue; // jawaban kosong: coba model berikutnya
      res.writeHead(200, headers); // kosong di percobaan terakhir: app akan mencoba ulang
      return res.end();
    } catch (e: any) {
      clearTimeout(timer);
      console.error('runware stream putus', model, String(e?.message || '').slice(0, 300));
      if (started) {
        res.write(JSON.stringify({ error: { code: 502, message: 'runware-failed' } }) + '\n');
        return res.end();
      }
      if (!isLast) continue;
      return res.status(502).json({ error: { code: 502, message: 'runware-failed', status: 'ERR' } });
    }
  }
}

async function runwareTask(task: Record<string, unknown>): Promise<any> {
  const key = (process.env.RUNWARE_API_KEY_CYLENAI || '').trim();
  if (!key) throw Object.assign(new Error('NO_KEYS'), { status: 500 });
  const up = await fetch('https://api.runware.ai/v1', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([task]),
  });
  const json: any = await up.json().catch(() => ({}));
  const err = json?.errors?.[0] || (up.ok ? null : { message: `http ${up.status}` });
  if (err) throw Object.assign(new Error(String(err.message || err.code || 'runware-failed').slice(0, 200)), { status: up.status >= 400 ? up.status : 502 });
  return json?.data?.[0] || {};
}

async function runwareMedia(model: string, prompt: string, pollId: string, ar = '') {
  const m = MEDIA_MODELS[model];
  if (pollId) {
    const d = await runwareTask({ taskType: 'getResponse', taskUUID: pollId });
    if (d.videoURL) return { status: 'done', url: d.videoURL };
    if (d.status === 'error') throw new Error('video-failed');
    return { status: 'processing', id: pollId };
  }
  const taskUUID = randomUUID();
  const base = { taskUUID, model };
  if (m.kind === 'image') {
    const d = await runwareTask({ ...base, taskType: 'imageInference', positivePrompt: prompt.slice(0, 2000), width: 1024, height: 1024, numberResults: 1, outputType: 'URL' });
    return { status: 'done', url: d.imageURL };
  }
  if (m.kind === 'voice') {
    const t = /^cylen-tts:(\d{1,2}):([\s\S]+)$/.exec(prompt); // format dari src/lib/aiVoice.ts
    const speech = { text: (t ? t[2] : prompt).slice(0, VOICE_MAX_CHARS), voice: VOICE_IDS[(t ? Number(t[1]) : 0) % VOICE_IDS.length] };
    const d = await runwareTask({ ...base, taskType: 'audioInference', speech, outputType: 'URL' });
    return { status: 'done', url: d.audioURL };
  }
  const size = model === PVIDEO_MODEL ? PVIDEO_SIZES[ar] : undefined; // rasio dipilih user (tidak dikenal = bawaan 16:9)
  await runwareTask({ ...base, ...m.params, ...(size ? { width: size[0], height: size[1] } : {}), taskType: 'videoInference', positivePrompt: prompt.slice(0, 2000), deliveryMethod: 'async' });
  return { status: 'processing', id: taskUUID };
}

const systemOf = (c: any): string => {
  const s = c?.systemInstruction;
  if (typeof s === 'string') return s;
  return Array.isArray(s?.parts) ? s.parts.map((p: any) => p?.text || '').join('\n') : '';
};

// Cylen biasa + foto / dokumen: semuanya Gemini 3.1 Flash Lite BERBAYAR di Runware
// Pencarian TIDAK lewat Runware: app sudah punya mesin pencarian sendiri dan menempelkan hasilnya ke pesan.
async function defaultText(r: any) {
  const contents = Array.isArray(r.contents) ? r.contents : [{ role: 'user', parts: [{ text: String(r.contents) }] }];
  const messages: { role: string; content: string }[] = [];
  const inputs: Record<string, string[]> = {};
  for (const c of contents) {
    const parts: any[] = Array.isArray(c?.parts) ? c.parts : c?.parts ? [c.parts] : [];
    let text = parts.map((p) => p?.text || '').filter(Boolean).join('\n');
    for (const p of parts) {
      if (!p?.inlineData?.data) continue;
      const mime = String(p.inlineData.mimeType || 'image/jpeg');
      const kind = mime.startsWith('image/') ? 'images' : mime.startsWith('audio/') ? 'audios' : mime.startsWith('video/') ? 'videos' : 'documents';
      (inputs[kind] ||= []).push(`data:${mime};base64,${p.inlineData.data}`);
      if (!text) text = 'Lihat lampiran.';
    }
    if (text) messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: text });
  }
  if (messages[messages.length - 1]?.role !== 'user') messages.push({ role: 'user', content: 'Lanjutkan.' });

  let system = systemOf(r.config);
  const wantsJson = r.config?.responseMimeType === 'application/json';
  if (wantsJson) system += '\n\nBalas HANYA dengan JSON yang valid, tanpa teks lain dan tanpa pagar kode.';

  const d = await runwareTask({
    taskType: 'textInference',
    taskUUID: randomUUID(),
    model: DEFAULT_TEXT_MODEL,
    messages,
    ...(Object.keys(inputs).length ? { inputs } : {}),
    settings: {
      ...(system ? { systemPrompt: system.slice(0, 200000) } : {}),
      maxTokens: Math.min(Number(r.config?.maxOutputTokens) || 4096, 16384),
      thinkingLevel: r.config?.thinkingConfig ? 'medium' : 'low',
    },
    deliveryMethod: 'sync',
  });
  let text = String(d.text || '');
  if (wantsJson) text = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  return packText(text);
}

async function defaultImage(r: any) {
  const list = Array.isArray(r.contents) ? r.contents : [r.contents];
  const parts: any[] = list.flatMap((c: any) => (typeof c === 'string' ? [{ text: c }] : Array.isArray(c?.parts) ? c.parts : []));
  const prompt = parts.map((p) => p?.text || '').filter(Boolean).join('\n').slice(0, 2000);
  const refs = parts.filter((p) => p?.inlineData?.data).map((p) => `data:${p.inlineData.mimeType || 'image/jpeg'};base64,${p.inlineData.data}`);
  const d = await runwareTask({
    taskType: 'imageInference',
    taskUUID: randomUUID(),
    model: refs.length ? EDIT_IMAGE_MODEL : DEFAULT_IMAGE_MODEL,
    positivePrompt: prompt || 'gambar',
    ...(refs.length ? { inputs: { referenceImages: refs.slice(0, 3) } } : {}),
    width: 1024, height: 1024, numberResults: 1, outputType: 'base64Data', outputFormat: 'JPG',
  });
  return { text: '', candidates: [{ content: { parts: [{ inlineData: { data: d.imageBase64Data, mimeType: 'image/jpeg' } }] } }] };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: { code: 405, message: 'method', status: 'ERR' } });

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: { code: 401, message: 'auth', status: 'ERR' } });
  let uid = '';
  try { uid = (await getAuth().verifyIdToken(token)).uid; }
  catch { return res.status(401).json({ error: { code: 401, message: 'auth', status: 'ERR' } }); }

  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const kind = body?.kind;

  // ── BERITA ──
  if (kind === 'news') {
    if (!(await useLite(uid))) return res.status(429).json({ error: { code: 429, message: 'limit', status: 'ERR' } });
    const key = process.env.GNEWS_API_KEY || process.env.VITE_GNEWS_API_KEY || '';
    if (!key) return res.status(500).json({ error: { code: 500, message: 'NO_NEWS_KEY', status: 'ERR' } });
    try {
      const q = String(body?.query || 'terkini').slice(0, 120);
      const r = await fetch(`https://gnews.io/api/v4/search?q=${encodeURIComponent(q)}&lang=id&country=id&max=6&apikey=${key}`);
      if (!r.ok) return res.status(502).json({ error: { code: 502, message: 'news', status: 'ERR' } });
      const data: any = await r.json();
      return res.status(200).json({ articles: data.articles || [] });
    } catch (e) { return fail(res, e); }
  }

  if (kind !== 'stream' && kind !== 'generate') return res.status(400).json({ error: { code: 400, message: 'kind', status: 'ERR' } });

  const r = body?.req || {};
  const model = String(r.model || '');
  const isImage = IMAGE_MODELS.has(model);
  const isRunware = RUNWARE_CHAT_MODELS.has(model);
  const isMedia = Object.prototype.hasOwnProperty.call(MEDIA_MODELS, model);
  if (!isImage && !isRunware && !isMedia && !TEXT_MODELS.has(model)) return res.status(400).json({ error: { code: 400, message: 'model-not-allowed', status: 'ERR' } });
  if (!r.contents) return res.status(400).json({ error: { code: 400, message: 'contents', status: 'ERR' } });

  // ── GAMBAR / VIDEO / SUARA ──
  if (isMedia) {
    const rawPrompt = String(r.contents?.[0]?.parts?.[0]?.text || '').trim();
    const arMatch = /^cylen-ar:(\d{1,2}\/\d{1,2}):([\s\S]*)$/.exec(rawPrompt); // format dari src/lib/runwareMedia.ts
    const ar = arMatch ? arMatch[1] : '';
    const prompt = (arMatch ? arMatch[2] : rawPrompt).trim();
    const pollId = /^cylen-poll:([0-9a-f-]{36})$/i.exec(prompt)?.[1] || '';
    if (!prompt) return res.status(400).json({ error: { code: 400, message: 'contents', status: 'ERR' } });
    // membuat = wajib tiket; mengecek hasil video = panggilan kecil; suara mode Voice = jatah suara sendiri
    const ok = MEDIA_MODELS[model].kind === 'voice' ? await useLite(uid, 'voiceQuota', VOICE_DAILY_CAP)
      : pollId ? await useLite(uid)
      : await useTicket(uid, String(req.headers['x-cylen-ticket'] || ''), MEDIA_PER_TICKET);
    if (!ok) return res.status(429).json({ error: { code: 429, message: 'Batas harian habis', status: 'RESOURCE_EXHAUSTED' } });
    try {
      const text = JSON.stringify(await runwareMedia(model, prompt, pollId, ar));
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.write(JSON.stringify({ text, candidates: [{ content: { parts: [{ text }] } }] }) + '\n');
      return res.end();
    } catch (e) { return fail(res, e); }
  }

  const heavy = kind === 'stream' || isImage || isRunware;
  if (!heavy && r.config) r.config.maxOutputTokens = Math.min(Number(r.config.maxOutputTokens) || 1024, 1500); // model berbayar selalu wajib tiket
  const allowed = heavy ? await useTicket(uid, String(req.headers['x-cylen-ticket'] || '')) : await useLite(uid);
  if (!allowed) {
    return res.status(429).json({ error: { code: 429, message: heavy ? 'Batas harian habis' : 'Terlalu banyak permintaan hari ini', status: 'RESOURCE_EXHAUSTED' } });
  }

  const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' };

  try {
    // model pilihan user (13 model chat)
    if (isRunware) return await runwareReply(res, r, headers);

    if (!isImage) {
      // obrolan biasa: teksnya mengalir sedikit demi sedikit. Lampiran / panggilan kecil: sekali jadi.
      const plain = toRunwareMessages(r);
      if (kind === 'stream' && plain) {
        const route = cylenRoute(r);
        return await runwareReply(res, { ...r, model: route.chain[0] }, headers, route.chain.slice(1), route.maxTokens);
      }
    }
    const out = isImage ? await defaultImage(r) : await defaultText(r);
    res.writeHead(200, headers);
    res.write(JSON.stringify(out) + '\n');
    return res.end();
  } catch (e) {
    if (res.headersSent) { try { res.end(); } catch { /* abaikan */ } return; }
    return fail(res, e);
  }
}
