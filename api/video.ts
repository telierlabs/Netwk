// api/video.ts
// Memutar video hasil AI dari Firestore (videoStore/{id}), supaya video TIDAK hilang.
// Runware menghapus file hasil generate setelah 7 hari; api/ai.ts menyalin videonya ke Firestore saat selesai,
// dan link yang disimpan di chat menunjuk ke sini. Mendukung Range (wajib untuk iOS / Android).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

const CHUNK = 900_000;          // harus SAMA dengan VIDEO_CHUNK di api/ai.ts
const MAX_PIECE = 3_000_000;    // satu balasan maksimal ±3 MB (batas respons fungsi Vercel 4,5 MB); pemutar otomatis minta bagian berikutnya

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();

  const id = String(req.query.id || '');
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return res.status(400).end();
  try {
    const meta: any = (await db.doc(`videoStore/${id}`).get()).data();
    if (!meta || !meta.size) return res.status(404).end();
    const size = Number(meta.size);
    const type = String(meta.type || 'video/mp4');

    let start = 0, end = Math.min(size - 1, MAX_PIECE - 1), partial = false;
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
    if (m && (m[1] !== '' || m[2] !== '')) {
      if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }   // "bytes=-N" = N byte terakhir
      else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
      if (start >= size || start > end) { res.setHeader('Content-Range', `bytes */${size}`); return res.status(416).end(); }
      end = Math.min(end, start + MAX_PIECE - 1);
      partial = true;
    } else if (size > 4_000_000) {
      partial = true;   // tanpa Range tapi file besar: kirim bagian awal saja (206), pemutar melanjutkan sendiri
    }

    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Length', String(end - start + 1));
    if (partial) { res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`); res.status(206); } else res.status(200);
    if (req.method === 'HEAD') return res.end();

    const first = Math.floor(start / CHUNK), last = Math.floor(end / CHUNK);
    const snaps = await Promise.all(Array.from({ length: last - first + 1 }, (_, k) => db.doc(`videoStore/${id}/parts/${first + k}`).get()));
    const bufs: Buffer[] = [];
    for (let k = 0; k < snaps.length; k++) {
      const b: any = snaps[k].data()?.b;
      if (!b) { return res.destroy(); }   // bagian hilang: putuskan, jangan kirim video rusak
      const buf = Buffer.from(b);
      const base = (first + k) * CHUNK;
      bufs.push(buf.subarray(Math.max(0, start - base), Math.min(buf.length, end - base + 1)));
    }
    return res.end(Buffer.concat(bufs));
  } catch {
    if (!res.headersSent) return res.status(500).end();
    return res.destroy();
  }
}
