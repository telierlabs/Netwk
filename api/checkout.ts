// api/checkout.ts
// Bikin pembayaran DOKU Checkout, balikin link bayar ke frontend.
// Juga menjawab "action: quote" = daftar harga + apakah akun ini masih berhak diskon bulan pertama (dipakai SubscriptionModal).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// ⚠️ HARGA TES. true = Lite mingguan jadi Rp10.000 (langganan aktif cuma 1 jam, lihat TEST_HOUR_AMOUNT di api/doku-notify.ts).
//    WAJIB false sebelum launching!
const HARGA_TES = false;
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
