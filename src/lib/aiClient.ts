// src/lib/aiClient.ts  (FILE BARU)
// Pengganti `GoogleGenAI` dari @google/genai untuk dipakai di browser.
// Bentuknya sama (new GoogleGenAI({ apiKey }).models.generateContent / generateContentStream), tapi permintaan
// dikirim ke server (/api/ai) yang memegang kunci. Kunci Gemini tidak pernah ada di browser.
// Kalau user mengisi kunci pribadinya sendiri (Pengaturan AI), kunci itu dipakai langsung ke Google seperti dulu.
import { GoogleGenAI as RealGenAI } from '@google/genai';
import { auth } from './firebase';
import { getTicket, getGateGroup, isDocImgMode } from './chatGate';

export const SERVER_KEY = 'cylen-server';

const toError = (code: number, message: string) =>
  Object.assign(new Error(JSON.stringify({ error: { code, message } })), { status: Number(code) || 500 });

async function post(kind: 'stream' | 'generate', req: any): Promise<Response> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) throw toError(401, 'auth');
  const body = JSON.stringify({ kind, req });
  // batas isi permintaan di Vercel ±4,5 MB (lampiran besar tidak muat)
  if (body.length > 4_300_000) throw Object.assign(toError(413, 'FILE_TOO_LARGE'), { detail: 'FILE_TOO_LARGE' });
  const ticket = getTicket();
  const gateGroup = ticket ? getGateGroup() : '';
  const res = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(ticket ? { 'X-Cylen-Ticket': ticket } : {}), ...(gateGroup ? { 'X-Cylen-Group': gateGroup } : {}), ...(kind === 'generate' && isDocImgMode() ? { 'X-Cylen-Doc': '1' } : {}) },
    body,
  });
  if (!res.ok) {
    const j: any = await res.json().catch(() => ({}));
    throw toError(res.status, j?.error?.message || `HTTP ${res.status}`);
  }
  return res;
}

async function* readNdjson(res: Response): AsyncGenerator<any> {
  const reader = res.body?.getReader();
  if (!reader) {
    for (const line of (await res.text()).split('\n')) {
      if (!line.trim()) continue;
      const o = JSON.parse(line);
      if (o?.error) throw toError(o.error.code, o.error.message);
      yield o;
    }
    return;
  }
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        const o = JSON.parse(line);
        if (o?.error) throw toError(o.error.code, o.error.message);
        yield o;
      }
    }
    const rest = buf.trim();
    if (rest) {
      const o = JSON.parse(rest);
      if (o?.error) throw toError(o.error.code, o.error.message);
      yield o;
    }
  } finally {
    try { reader.releaseLock(); } catch { /* abaikan */ }
  }
}

export class GoogleGenAI {
  models: any;
  constructor(opts: { apiKey?: string } = {}) {
    const k = opts.apiKey;
    if (k && k !== SERVER_KEY) {
      // kunci pribadi user → langsung ke Google
      this.models = new RealGenAI({ apiKey: k }).models;
      return;
    }
    this.models = {
      generateContent: async (req: any) => {
        const res = await post('generate', req);
        let last: any = null;
        for await (const o of readNdjson(res)) last = o;
        if (!last) throw toError(500, 'empty');
        return last;
      },
      generateContentStream: async (req: any) => readNdjson(await post('stream', req)),
    };
  }
  }
