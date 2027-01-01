// api/doku-notify.ts
// Webhook: DOKU manggil ini setelah user bayar. Kita aktifkan langganan di Firestore.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';

// Wajib: butuh body mentah buat cek signature
export const config = { api: { bodyParser: false } };

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// ⚠️ TES: kalau nominal yang dibayar PERSIS Rp10.000, langganan aktif cuma 1 JAM.
// Setelah harga di api/checkout.ts dibalikin, baris ini otomatis tidak kepakai (boleh dibiarkan / dihapus).
const TEST_HOUR_AMOUNT = 10000; // harus sama dengan TEST_AMOUNT di api/checkout.ts

// ── Notifikasi ke pemilik (ADMIN_EMAIL) saat ada langganan yang BENAR-BENAR lunas dan aktif ──
// Hanya order berstatus paid yang sampai ke sini (order "pending" yang ditinggalkan di halaman DOKU tidak pernah memicu apa pun).
// Sekali per order (ditandai di dokumen order lewat transaksi), jadi webhook + cek cadangan tidak mengirim dobel.
// Gagal kirim tidak boleh mengganggu aktivasi langganan: semua error ditelan dan hanya dicatat.
const PLAN_LABEL: Record<string, string> = { lite: 'Lite', plus: 'Plus', pro: 'Pro' };
async function notifyAdminPaid(invoice: string, o: { planId: string; period: string; amount: number; test: boolean }) {
  try {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (!email) return;
    const ref = db.doc(`orders/${invoice}`);
    const won = await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      if (!cur.exists || cur.get('adminNotified')) return false;
      tx.update(ref, { adminNotified: true, adminNotifiedAt: Timestamp.now() });
      return true;
    });
    if (!won) return;
    const admin = await getAuth().getUserByEmail(email);
    const snap = await db.collection(`users/${admin.uid}/fcmTokens`).get();
    const items = snap.docs.map((d) => ({ ref: d.ref, token: d.get('token') as string })).filter((x) => x.token);
    if (!items.length) { await ref.update({ adminNotifyResult: 'no-token' }).catch(() => {}); console.error('notifyAdminPaid: admin belum punya token push (buka app di HP dengan akun admin dan izinkan notifikasi)'); return; }
    const rp = 'Rp' + Math.round(o.amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const body = `${o.test ? '[TES] ' : ''}Langganan baru: ${PLAN_LABEL[o.planId] || o.planId} ${o.period === 'monthly' ? 'bulanan' : 'mingguan'} — ${rp}`;
    const res = await getMessaging().sendEachForMulticast({
      tokens: items.map((x) => x.token),
      notification: { title: 'Cylen · Langganan baru', body },
      data: { type: 'admin-sale' },
      webpush: { headers: { Urgency: 'high', TTL: '86400' }, fcmOptions: { link: 'https://www.cylenai.com/' }, notification: { icon: 'https://www.cylenai.com/IMG_20260129_193319_637.webp', badge: 'https://www.cylenai.com/notif-badge.png' } },
    });
    let delivered = 0; const cleanup: Promise<unknown>[] = [];
    res.responses.forEach((r, i) => {
      if (r.success) { delivered++; return; }
      const c = r.error?.code || '';
      if (c === 'messaging/registration-token-not-registered' || c === 'messaging/invalid-registration-token') cleanup.push(items[i].ref.delete());
    });
    await Promise.all(cleanup);
    await ref.update({ adminNotifyResult: delivered > 0 ? `ok:${delivered}` : 'gagal-kirim' }).catch(() => {});
  } catch (e) { console.error('notifyAdminPaid gagal', (e as any)?.message || e); }
}

async function readRaw(req: VercelRequest): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req as any) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const raw = await readRaw(req);
  const h = req.headers;

  // Cek signature dari DOKU
  const digest = crypto.createHash('sha256').update(raw).digest('base64');
  const toSign =
    `Client-Id:${h['client-id']}\n` +
    `Request-Id:${h['request-id']}\n` +
    `Request-Timestamp:${h['request-timestamp']}\n` +
    `Request-Target:/api/doku-notify\n` +
    `Digest:${digest}`;
  const expected =
    'HMACSHA256=' +
    crypto.createHmac('sha256', process.env.DOKU_SECRET_KEY || '').update(toSign).digest('base64');

  if (h['client-id'] !== process.env.DOKU_CLIENT_ID || h['signature'] !== expected) {
    console.error('doku-notify: signature tidak cocok');
    return res.status(401).end();
  }

  try {
    const p = JSON.parse(raw);
    const invoice = p?.order?.invoice_number;
    const status = p?.transaction?.status;

    if (invoice && status === 'SUCCESS') {
      const ref = db.doc(`orders/${invoice}`);
      const snap = await ref.get();

      if (snap.exists && snap.get('status') !== 'paid') {
        // Nominal yang dibayar harus sama dengan order kita
        if (Number(p?.order?.amount) !== Number(snap.get('amount'))) {
          console.error('doku-notify: nominal tidak cocok', invoice);
          return res.status(200).json({ ok: true });
        }

        const { uid, planId, period } = snap.data() as any;
        const paid = Number(snap.get('amount'));
        const days = period === 'weekly' ? 7 : 30;
        const durationMs = paid === TEST_HOUR_AMOUNT ? 3600 * 1000 : days * 86400000;

        await db.doc(`subscriptions/${uid}`).set(
          {
            planId,
            period,
            active: true,
            startedAt: Timestamp.now(),
            test: paid === TEST_HOUR_AMOUNT, // langganan tes (Rp10.000): jatah kecil supaya bisa dihabiskan saat uji
            expiresAt: Timestamp.fromMillis(Date.now() + durationMs),
          },
          { merge: true }
        );
        // biaya DOKU diambil dari pengaturan dasbor saat itu dan DISIMPAN di order (tidak berubah walau pengaturan diganti nanti).
        // Isi notifikasi asli dari DOKU juga disimpan mentah supaya biaya sebenarnya bisa dicocokkan dengan laporan DOKU.
        let fee = 4000;
        try { const cfg: any = (await db.doc('adminCfg/settings').get()).data(); if (Number(cfg?.dokuFee) >= 0 && cfg?.dokuFee !== undefined) fee = Number(cfg.dokuFee); } catch { /* pakai bawaan */ }
        await ref.update({
          status: 'paid', paidAt: Timestamp.now(), fee, feeSource: 'pengaturan-dasbor',
          test: paid === TEST_HOUR_AMOUNT, dokuRaw: raw.slice(0, 20000),
        });
        await notifyAdminPaid(invoice, { planId, period, amount: paid, test: paid === TEST_HOUR_AMOUNT });
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('doku-notify gagal', e);
    return res.status(500).end();
  }
}
