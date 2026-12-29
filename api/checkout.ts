// api/checkout.ts
// Bikin pembayaran DOKU Checkout, balikin link bayar ke frontend.
// Juga menjawab "action: quote" = daftar harga + apakah akun ini masih berhak diskon bulan pertama (dipakai SubscriptionModal).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// ⚠️ HARGA TES. true = Lite mingguan jadi Rp10.000 (langganan aktif cuma 1 jam, lihat TEST_HOUR_AMOUNT di api/doku-notify.ts).
//    WAJIB false sebelum launching!
const HARGA_TES = true;
const TEST_AMOUNT = 10000;

// Harga normal (rupiah). Bulanan = tarif mingguan x 30 hari, tanpa diskon.
const PLANS: Record<string, { weekly: number; monthly: number }> = {
  lite: { weekly: 169000, monthly: 725000 },
  plus: { weekly: 249000, monthly: 1067000 },
  pro: { weekly: 379000, monthly: 1625000 },
};
// Diskon bulanan hanya untuk pembelian bulanan PERTAMA tiap akun (bulan berikutnya harga normal).
const FIRST_MONTH_DISCOUNT = 0.21;

const roundK = (n: number) => Math.round(n / 1000) * 1000;
const monthlyFirst = (planId: string) => roundK(PLANS[planId].monthly * (1 - FIRST_MONTH_DISCOUNT));

function priceOf(planId: string, period: 'weekly' | 'monthly', firstMonth: boolean): number {
  if (HARGA_TES && planId === 'lite' && period === 'weekly') return TEST_AMOUNT;
  if (period === 'monthly' && firstMonth) return monthlyFirst(planId);
  return PLANS[planId][period];
}

// Sudah pernah bayar paket bulanan? (kalau sudah, tidak berhak diskon lagi)
async function hasPaidMonthly(uid: string): Promise<boolean> {
  const q = await db.collection('orders')
    .where('uid', '==', uid).where('period', '==', 'monthly').where('status', '==', 'paid')
    .limit(1).get();
  return !q.empty;
}


// ── CEK CADANGAN: tanya langsung ke DOKU apakah pesanan yang masih "pending" sudah lunas ──
// Dipakai saat user kembali dari halaman bayar / membuka aplikasi, jadi paket aktif walau notifikasi DOKU telat atau tidak sampai.
const TEST_HOUR_AMOUNT = 10000; // sama dengan TEST_AMOUNT: bayar Rp10.000 = langganan tes 1 jam

async function dokuStatus(invoice: string): Promise<{ ok: boolean; amount: number }> {
  const clientId = process.env.DOKU_CLIENT_ID || '', secret = process.env.DOKU_SECRET_KEY || '', baseUrl = process.env.DOKU_BASE_URL || '';
  if (!clientId || !secret || !baseUrl) return { ok: false, amount: 0 };
  const target = `/orders/v1/status/${invoice}`;
  const requestId = crypto.randomUUID();
  const timestamp = new Date().toISOString().slice(0, 19) + 'Z';
  const toSign = `Client-Id:${clientId}\nRequest-Id:${requestId}\nRequest-Timestamp:${timestamp}\nRequest-Target:${target}`;
  const signature = 'HMACSHA256=' + crypto.createHmac('sha256', secret).update(toSign).digest('base64');
  const r = await fetch(baseUrl + target, { method: 'GET', headers: { 'Client-Id': clientId, 'Request-Id': requestId, 'Request-Timestamp': timestamp, Signature: signature } });
  if (!r.ok) { console.error('cek status http', invoice, r.status); return { ok: false, amount: 0 }; }
  const d: any = await r.json();
  const st = String(d?.transaction?.status || d?.status || '').toUpperCase();
  if (st !== 'SUCCESS') console.log('cek status', invoice, st || JSON.stringify(d).slice(0, 300));
  return { ok: st === 'SUCCESS', amount: Number(d?.order?.amount ?? d?.amount) };
}

async function activateIfPaid(uid: string): Promise<{ activated: boolean; pending: number }> {
  const snap = await db.collection('orders').where('uid', '==', uid).where('status', '==', 'pending').get();
  const since = Date.now() - 72 * 3600 * 1000;   // 3 hari ke belakang (supaya pesanan yang sudah dibayar tapi belum aktif tetap bisa dipulihkan)
  const mine = snap.docs.filter(d => { const t: any = d.get('createdAt'); return t?.toMillis ? t.toMillis() > since : false; })
    .sort((a, b) => (b.get('createdAt').toMillis() - a.get('createdAt').toMillis())).slice(0, 5);
  let activated = false;
  for (const o of mine) {
    try {
      const st = await dokuStatus(o.id);
      if (!st.ok || st.amount !== Number(o.get('amount'))) continue;
      const ref = db.doc(`orders/${o.id}`);
      const won = await db.runTransaction(async tx => {                       // hanya satu jalur (notifikasi ATAU cek ini) yang boleh mengaktifkan
        const cur = await tx.get(ref);
        if (!cur.exists || cur.get('status') === 'paid') return false;
        tx.update(ref, { status: 'paid', paidAt: Timestamp.now(), via: 'cek-status' });
        return true;
      });
      if (!won) continue;
      const { planId, period } = o.data() as any;
      const paid = Number(o.get('amount'));
      const days = period === 'weekly' ? 7 : 30;
      const durationMs = paid === TEST_HOUR_AMOUNT ? 3600 * 1000 : days * 86400000;
      await db.doc(`subscriptions/${uid}`).set({
        planId, period, active: true, startedAt: Timestamp.now(), test: paid === TEST_HOUR_AMOUNT,
        expiresAt: Timestamp.fromMillis(Date.now() + durationMs),
      }, { merge: true });
      let fee = 4000;
      try { const cfg: any = (await db.doc('adminCfg/settings').get()).data(); if (Number(cfg?.dokuFee) >= 0 && cfg?.dokuFee !== undefined) fee = Number(cfg.dokuFee); } catch { /* pakai bawaan */ }
      await ref.update({ fee, feeSource: 'pengaturan-dasbor', test: paid === TEST_HOUR_AMOUNT });
      activated = true;
    } catch (e) { console.error('cek status gagal', o.id, e); }
  }
  return { activated, pending: mine.length };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method-not-allowed' });

  try {
    // 1) Cek user login
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Silakan login dulu' });
    const user = await getAuth().verifyIdToken(token);

    // 2) Baca body
    let body: any = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
    // 2-). Cek cadangan: pesanan pending user ini sudah lunas di DOKU? kalau ya aktifkan paketnya
    if (body?.action === 'verify') {
      const r = await activateIfPaid(user.uid);
      return res.status(200).json(r);
    }
    const firstMonth = !(await hasPaidMonthly(user.uid));

    // 2a) Minta daftar harga (untuk tampilan)
    if (body?.action === 'quote') {
      const prices: Record<string, { weekly: number; monthly: number; monthlyFirst: number }> = {};
      for (const id of Object.keys(PLANS)) {
        prices[id] = { weekly: priceOf(id, 'weekly', false), monthly: PLANS[id].monthly, monthlyFirst: monthlyFirst(id) };
      }
      return res.status(200).json({ firstMonth, discount: FIRST_MONTH_DISCOUNT, prices });
    }

    // 2b) Validasi paket
    const { planId, period } = body || {};
    if (!PLANS[planId] || !['weekly', 'monthly'].includes(period)) {
      return res.status(400).json({ error: 'Invalid plan or period' });
    }
    const amount = priceOf(planId, period as 'weekly' | 'monthly', firstMonth);
    const invoice = `CY${Date.now()}`;

    // 3) Cek env DOKU
    const clientId = process.env.DOKU_CLIENT_ID || '';
    const secret = process.env.DOKU_SECRET_KEY || '';
    const baseUrl = process.env.DOKU_BASE_URL || '';
    if (!clientId || !secret || !baseUrl) {
      return res.status(500).json({ error: 'DOKU env belum diisi di Vercel' });
    }

    // 4) Simpan order (status pending)
    await db.doc(`orders/${invoice}`).set({
      uid: user.uid,
      planId,
      period,
      amount,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
    });

    // 5) Request ke DOKU
    const target = '/checkout/v1/payment';
    const payload = JSON.stringify({
      order: {
        amount,
        invoice_number: invoice,
        callback_url: 'https://www.cylenai.com/?payment=return',
        auto_redirect: true,
      },
      payment: { payment_due_date: 60 },
      customer: {
        id: user.uid,
        name: user.name || 'Cylen User',
        email: user.email || 'user@cylenai.com',
      },
    });

    const requestId = crypto.randomUUID();
    const timestamp = new Date().toISOString().slice(0, 19) + 'Z';
    const digest = crypto.createHash('sha256').update(payload).digest('base64');
    const toSign =
      `Client-Id:${clientId}\n` +
      `Request-Id:${requestId}\n` +
      `Request-Timestamp:${timestamp}\n` +
      `Request-Target:${target}\n` +
      `Digest:${digest}`;
    const signature =
      'HMACSHA256=' + crypto.createHmac('sha256', secret).update(toSign).digest('base64');

    const r = await fetch(baseUrl + target, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Id': clientId,
        'Request-Id': requestId,
        'Request-Timestamp': timestamp,
        Signature: signature,
      },
      body: payload,
    });
    const data: any = await r.json();
    const url = data?.response?.payment?.url;

    if (!r.ok || !url) {
      console.error('DOKU error', JSON.stringify(data));
      return res.status(500).json({ error: 'Gagal membuat pembayaran' });
    }
    return res.status(200).json({ redirect_url: url });
  } catch (e) {
    console.error('checkout gagal', e);
    return res.status(500).json({ error: 'Server error' });
  }
}
