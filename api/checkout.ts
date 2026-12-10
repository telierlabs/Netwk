// api/checkout.ts  (GANTI api/checkout.js yang lama)
// Bikin pembayaran DOKU Checkout, balikin link bayar ke frontend.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// Harga harus sama dengan SubscriptionModal.tsx
const PLANS: Record<string, { weekly: number; monthly: number }> = {
  lite: { weekly: 5000, monthly: 349000 }, // ⚠️ HARGA TES. Balikin ke 129000 sebelum launching!
  plus: { weekly: 199000, monthly: 549000 },
  pro: { weekly: 299000, monthly: 799000 },
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method-not-allowed' });

  try {
    // 1) Cek user login
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Silakan login dulu' });
    const user = await getAuth().verifyIdToken(token);

    // 2) Baca & validasi paket
    let body: any = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
    const { planId, period } = body || {};
    if (!PLANS[planId] || !['weekly', 'monthly'].includes(period)) {
      return res.status(400).json({ error: 'Invalid plan or period' });
    }
    const amount = PLANS[planId][period as 'weekly' | 'monthly'];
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
