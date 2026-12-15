// api/chat-gate.ts
// Gerbang jatah chat harian. Dipanggil app SEBELUM tiap pesan dikirim ke AI.
// Server yang menghitung & memutuskan; user tidak bisa mengubah angkanya (rules: quota/{uid} hanya bisa dibaca).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { randomUUID } from 'crypto';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// ─────────────────────────────────────────────
// ⚙️ ATUR BATAS DI SINI
// ─────────────────────────────────────────────
// Batas pesan per hari untuk tiap paket (ISI SESUAI KEPUTUSAN LU, ini cuma angka awal).
const LIMITS: Record<string, number> = {
  free: 20,
  lite: 100,
  plus: 300,
  pro: 1000,
};

// 🔓 SAKLAR BATAS HARIAN. false = tidak dibatasi (masa tes, masih AI gratis).
// ⚠️ SEBELUM PAKAI AI BERBAYAR: ubah jadi true, supaya angka di LIMITS di atas berlaku lagi.
const BATASI_HARIAN = false;

// Hari dihitung per zona WIB (UTC+7), jadi reset tiap 00.00 WIB buat semua user.
const wibDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, reason: 'method' });

  // 1) Cek login
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ ok: false, reason: 'auth' });
  let uid = '';
  try {
    uid = (await getAuth().verifyIdToken(token)).uid;
  } catch {
    return res.status(401).json({ ok: false, reason: 'auth' });
  }

  try {
    // 2) Paket user: langganan aktif & belum habis, kalau tidak → free
    let plan = 'free';
    const subSnap = await db.doc(`subscriptions/${uid}`).get();
    if (subSnap.exists) {
      const d: any = subSnap.data();
      const exp: number = d?.expiresAt?.toMillis ? d.expiresAt.toMillis() : 0;
      if (d?.active && exp > Date.now() && ['lite', 'plus', 'pro'].includes(d.planId)) plan = d.planId;
    }
    const limit = BATASI_HARIAN ? (LIMITS[plan] ?? LIMITS.free) : 999999;
    const day = wibDay();

    // 3) Hitung & catat secara atomik (aman walau user buka banyak tab / tekan kirim berkali-kali)
    const ref = db.doc(`quota/${uid}`);
    const result: any = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data: any = snap.data();
      const now = Date.now();
      const used = data && data.day === day ? Number(data.used) || 0 : 0;

      // tiket jawaban yang masih berlaku (maks 7 terbaru) → dipakai api/ai.ts
      const alive = Object.entries((data?.tickets || {}) as Record<string, any>)
        .filter(([, t]) => t && Number(t.exp) > now)
        .sort((a, b) => Number(b[1].exp) - Number(a[1].exp))
        .slice(0, 7);
      const tickets: Record<string, any> = Object.fromEntries(alive);

      if (used >= limit) {
        // jatah habis: tetap simpan limit & paket terbaru supaya tampilan di app akurat
        const payload = { day, used, limit, plan, tickets, updatedAt: now };
        if (snap.exists) tx.update(ref, payload); else tx.set(ref, payload);
        return { ok: false, used, limit };
      }

      const ticket = randomUUID();
      tickets[ticket] = { exp: now + 15 * 60 * 1000, uses: 0 };
      const payload = { day, used: used + 1, limit, plan, tickets, updatedAt: now };
      if (snap.exists) tx.update(ref, payload); else tx.set(ref, payload);
      return { ok: true, used: used + 1, limit, ticket };
    });

    return res.status(result.ok ? 200 : 429).json({ ...result, plan, ...(result.ok ? {} : { reason: 'limit' }) });
  } catch (e) {
    console.error('chat-gate gagal', e);
    return res.status(500).json({ ok: false, reason: 'error' });
  }
                                }
