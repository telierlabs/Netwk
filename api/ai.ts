// api/ai.ts  (FILE BARU)
// Pintu tunggal ke Gemini. Kunci AI hanya ada di server (env Vercel), TIDAK pernah dikirim ke browser.
//  • kind "stream"   → jawaban utama chat (butuh TIKET dari api/chat-gate = sudah lolos jatah harian)
//  • kind "generate" → panggilan kecil (intent, narator, pengingat, memori) dengan batas harian ringan.
//                      Model gambar dianggap "berat" dan juga butuh tiket.
//  • kind "news"     → berita GNews (kunci GNews juga hanya di server)
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// ⚙️ PENGATURAN
const REQUIRE_TICKET = true;     // saklar darurat: false = jawaban chat tidak lagi wajib lolos gerbang (ikut set GATE_ENABLED=false di src/lib/chatGate.ts)
const TICKET_MAX_USES = 40;      // berapa kali satu tiket (= satu pesan) boleh memanggil AI (percobaan ulang, agent, gambar, dll)
const LITE_DAILY_CAP = 400;      // batas panggilan kecil per user per hari
// Hanya model ini yang boleh dipanggil. Kalau Google mengganti nama model, tambahkan di sini.
const TEXT_MODELS = new Set(['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash']);
const IMAGE_MODELS = new Set(['gemini-3.1-flash-image']);

const wibDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

function getKeys(): string[] {
  const env = process.env;
  const names = Object.keys(env).filter((k) => /^(VITE_)?GEMINI_API_KEY\d*$/i.test(k) && env[k]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const n of names) {
    const v = String(env[n]).trim();
    if (v && !seen.has(v)) { seen.add(v); out.push(v); }
  }
  if (out.length === 0) return out;
  const start = Math.floor(Math.random() * out.length);
  return [...out.slice(start), ...out.slice(0, start)];
}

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

// Coba kunci satu per satu kalau kena kuota / kunci bermasalah
async function withKeys<T>(fn: (ai: GoogleGenAI) => Promise<T>): Promise<T> {
  const keys = getKeys();
  if (keys.length === 0) throw Object.assign(new Error('NO_KEYS'), { status: 500 });
  let last: any = null;
  for (const k of keys) {
    try {
      return await fn(new GoogleGenAI({ apiKey: k }));
    } catch (e: any) {
      last = e;
      const st = statusOf(e);
      const m = String(e?.message || '').toLowerCase();
      if (!(st === 401 || st === 403 || st === 429 || m.includes('api key'))) break; // error permintaan / server: ganti kunci tidak membantu
    }
  }
  throw last;
}

// Hanya bagian config yang aman yang diteruskan (alat lain seperti code-execution dibuang)
function cleanConfig(c: any, light: boolean): any {
  const out: any = {};
  if (!c || typeof c !== 'object') return out;
  for (const k of ['systemInstruction', 'safetySettings', 'thinkingConfig', 'temperature', 'maxOutputTokens', 'responseMimeType', 'responseModalities', 'toolConfig']) {
    if (c[k] !== undefined) out[k] = c[k];
  }
  if (Array.isArray(c.tools) && c.tools.some((t: any) => t && typeof t === 'object' && t.googleSearch)) out.tools = [{ googleSearch: {} }];
  if (light) out.maxOutputTokens = Math.min(Number(out.maxOutputTokens) || 1024, 1500);
  return out;
}

// Tiket jawaban: dibuat api/chat-gate.ts saat pesan lolos jatah. Tiap panggilan berat memakai 1 "uses".
async function useTicket(uid: string, id: string): Promise<boolean> {
  if (!REQUIRE_TICKET) return true;
  if (!id) return false;
  const ref = db.doc(`quota/${uid}`);
  try {
    return await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const t = (s.data() as any)?.tickets?.[id];
      if (!t || Number(t.exp) < Date.now() || Number(t.uses) >= TICKET_MAX_USES) return false;
      tx.update(ref, new FieldPath('tickets', id, 'uses'), Number(t.uses) + 1);
      return true;
    });
  } catch (e) {
    console.error('useTicket gagal', e);
    return false;
  }
}

// Batas panggilan kecil per hari (dicatat di dokumen terpisah liteQuota/{uid}, hanya server yang bisa menulis)
async function useLite(uid: string): Promise<boolean> {
  const ref = db.doc(`liteQuota/${uid}`);
  const day = wibDay();
  try {
    const s = await ref.get();
    const d: any = s.data();
    const n = d && d.day === day ? Number(d.n) || 0 : 0;
    if (n >= LITE_DAILY_CAP) return false;
    await ref.set({ day, n: n + 1 });
    return true;
  } catch (e) {
    console.error('useLite gagal', e);
    return false;
  }
}

const pack = (c: any) => {
  let text = '';
  try { text = c?.text ?? ''; } catch { text = ''; }
  return { text, candidates: c?.candidates };
};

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
  if (!isImage && !TEXT_MODELS.has(model)) return res.status(400).json({ error: { code: 400, message: 'model-not-allowed', status: 'ERR' } });
  if (!r.contents) return res.status(400).json({ error: { code: 400, message: 'contents', status: 'ERR' } });

  const heavy = kind === 'stream' || isImage;
  const allowed = heavy ? await useTicket(uid, String(req.headers['x-cylen-ticket'] || '')) : await useLite(uid);
  if (!allowed) {
    return res.status(429).json({ error: { code: 429, message: heavy ? 'Batas harian habis' : 'Terlalu banyak permintaan hari ini', status: 'RESOURCE_EXHAUSTED' } });
  }

  const cfg = { model, contents: r.contents, config: cleanConfig(r.config, !heavy) };
  const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' };

  try {
    if (kind === 'generate') {
      const out: any = await withKeys((ai) => ai.models.generateContent(cfg as any));
      res.writeHead(200, headers);
      res.write(JSON.stringify(pack(out)) + '\n');
      return res.end();
    }

    // stream: tunggu potongan pertama dulu (supaya kegagalan kunci / kuota bisa pindah kunci sebelum respons dimulai)
    const started: any = await withKeys(async (ai) => {
      const stream: any = await ai.models.generateContentStream(cfg as any);
      const it = stream[Symbol.asyncIterator]();
      const first = await it.next();
      return { it, first };
    });
    res.writeHead(200, headers);
    try {
      let step = started.first;
      while (!step.done) {
        res.write(JSON.stringify(pack(step.value)) + '\n');
        step = await started.it.next();
      }
    } catch (e: any) {
      try { res.write(JSON.stringify({ error: { code: statusOf(e), message: statusOf(e) === 403 ? 'permission_denied' : msgOf(e) } }) + '\n'); } catch { /* koneksi sudah putus */ }
    }
    return res.end();
  } catch (e) {
    if (res.headersSent) { try { res.end(); } catch { /* abaikan */ } return; }
    return fail(res, e);
  }
}
