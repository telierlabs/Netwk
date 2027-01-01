// api/chat-gate.ts
// Gerbang saldo. Dipanggil app SEBELUM tiap pesan dikirim ke AI.
// Server yang menghitung & memutuskan; user tidak bisa mengubah angkanya (rules: wallet/{uid} hanya bisa dibaca).
// Mengecek: masih ada saldo AI? Kalau ya → beri TIKET (wajib dibawa saat memanggil api/ai.ts).
// ⚠️ Bagian PAKET & WALLET di bawah harus SAMA dengan api/ai.ts.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { randomUUID } from 'crypto';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// 'production' (cylenai.com) atau 'preview' (link tes). Catatan link tes dipisah supaya data produksi bersih.
const ENV = process.env.VERCEL_ENV || 'development';
const IS_PROD = ENV === 'production';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let err: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { err = e; await wait(150 * (i + 1)); }
  }
  throw err;
}

// ⚙️ PENGATURAN
const SALDO_AKTIF = true; // false = MODE UKUR: tidak menolak siapa pun (harus sama dengan SALDO_AKTIF di api/ai.ts)

// ══════════════ PAKET & WALLET (SAMA DENGAN api/ai.ts) ══════════════
type PlanId = 'free' | 'lite' | 'plus' | 'pro';
const TEST_BUDGET = 0.02;
const FREE_CREDIT = 0.09;
const WEEKLY_BUDGET: Record<string, number> = { lite: 5.52, plus: 8.14, pro: 12.39 };
const MEDIA_DAILY: Record<string, number> = { lite: 0.1076, plus: 0.1666, pro: 0.2204 };
const RESERVE_FRACTION = 0.1;
const PREMIUM_DAY_FACTOR = 2.5;
const DAY_MS = 86400000;

const wibDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const wibDayNum = (ms: number) => Math.floor((ms + 7 * 3600 * 1000) / DAY_MS);

function planInfo(plan: PlanId, period: string, test = false) {
  if (plan === 'free') return { days: 1, budget: FREE_CREDIT, media: 0 };
  const days = period === 'monthly' ? 30 : 7;
  if (test) return { days, budget: TEST_BUDGET, media: 0 };
  return { days, budget: (WEEKLY_BUDGET[plan] / 7) * days, media: MEDIA_DAILY[plan] };
}

interface Sub { plan: PlanId; period: string; exp: number; start: number; test?: boolean }

async function loadSub(uid: string): Promise<Sub> {
  const out: Sub = { plan: 'free', period: 'weekly', exp: 0, start: 0 };
  const s = await db.doc(`subscriptions/${uid}`).get();
  const d: any = s.data();
  const e: number = d?.expiresAt?.toMillis ? d.expiresAt.toMillis() : 0;
  if (d?.active && e > Date.now() && ['lite', 'plus', 'pro'].includes(d.planId)) {
    out.plan = d.planId; out.period = d.period === 'monthly' ? 'monthly' : 'weekly'; out.exp = e; out.test = d.test === true;
    const st: number = d?.startedAt?.toMillis ? d.startedAt.toMillis() : 0;
    out.start = st > 0 && st < e ? st : e - (out.period === 'monthly' ? 30 : 7) * DAY_MS; // mulai langganan (dicatat doku-notify)
  }
  return out;
}

// ── AI GRUP: kalau aturan "Kelola AI" grup = 'admin' (bawaan), jatah AI anggota ditagihkan ke PEMBUAT grup.
// Server membaca grup dari Firestore (bukan dari klien): pemanggil harus anggota grup, aturan & pembuat dibaca dari dokumen grup.
// Mengembalikan uid pembuat kalau tagihan harus ke pembuat, kalau tidak ''.
export async function groupPayer(uid: string, gid: string): Promise<string> {
  if (!gid || gid.length > 128 || gid.includes('/')) return '';
  try {
    const d: any = (await db.doc(`groups/${gid}`).get()).data();
    if (!d) return '';
    const members: string[] = Array.isArray(d.memberIds) ? d.memberIds : [];
    if (!members.includes(uid)) return '';
    if (d.aiPolicy === 'members') return '';
    // Mode Admin: pembuat bisa membatasi siapa yang boleh memakai kreditnya (creditMode 'selected' + creditUsers)
    if (d.creditMode === 'selected' && !(Array.isArray(d.creditUsers) && d.creditUsers.includes(uid))) return '';
    const c = typeof d.createdBy === 'string' ? d.createdBy : '';
    return c && c !== uid && members.includes(c) ? c : '';
  } catch { return ''; }
}

const emptyDay = (d: string) => ({ d, media: 0, premium: 0, img: 0, vid: 0, voice: 0 });

// Jatah gratis HARIAN yang dipakai user berlangganan setelah jatah langganannya habis. Disimpan terpisah di wallet.fr, reset tiap hari 00.00 WIB.
function freeView(o: any): any {
  const today = wibDay();
  const f = o.fr && o.fr.day && o.fr.day.d === today ? o.fr : null;
  const base = f
    ? { ...f, day: { ...f.day }, tot: { ...(f.tot || { img: 0, vid: 0, voice: 0 }) } }
    : { spent: 0, mediaSpent: 0, tot: { img: 0, vid: 0, voice: 0 }, day: emptyDay(today) };
  return { ...base, key: 'free', plan: 'free', period: 'weekly', days: 1, budget: FREE_CREDIT, media: 0, start: 0, end: 0, tickets: o.tickets };
}

function rollWallet(w: any, sub: Sub, now: number): any {
  const key = sub.plan === 'free' ? 'free' : `${sub.plan}:${sub.exp}`;
  let o: any = { ...(w || {}) };
  if (o.key !== key) {
    const info = planInfo(sub.plan, sub.period, sub.test === true);
    o = {
      ...o, key, plan: sub.plan, period: sub.period, days: info.days, budget: info.budget, media: info.media,
      start: sub.plan === 'free' ? 0 : sub.start, end: sub.plan === 'free' ? 0 : sub.exp,
      spent: 0, mediaSpent: 0, day: emptyDay(wibDay()), tot: { img: 0, vid: 0, voice: 0 },
    };
  }
  const today = wibDay();
  if (!o.day || o.day.d !== today) {
    // paket gratis: jatah $0.09 dan batas gambar dimulai lagi tiap hari (00.00 WIB), sisa kemarin hangus
    if (sub.plan === 'free') { o.spent = 0; o.mediaSpent = 0; o.tot = { img: 0, vid: 0, voice: 0 }; }
    o.day = emptyDay(today);
  }
  if (!o.tot) o.tot = { img: 0, vid: 0, voice: 0 };
  if (!o.tickets) o.tickets = {};
  return o;
}

function pools(o: any, now: number) {
  const days = Number(o.days) || 1;
  const M = Number(o.media) || 0;
  const C = Math.max(0, Number(o.budget) - M * days);
  const idx = o.plan === 'free' ? 0 : Math.max(0, Math.min(days - 1, wibDayNum(now) - wibDayNum(Number(o.start) || now)));
  const mediaBefore = (Number(o.mediaSpent) || 0) - (Number(o.day?.media) || 0);
  const released = Math.max(0, M * idx - mediaBefore);
  const chatSpent = Math.max(0, (Number(o.spent) || 0) - (Number(o.mediaSpent) || 0));
  return { C, released, chatSpent, avail: C + released - chatSpent, reserve: C * RESERVE_FRACTION, ceiling: (PREMIUM_DAY_FACTOR * C) / days };
}
// ═════════════════════════════════════════════════════════════════════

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
    const sub = await loadSub(uid);

    // 3) Cek saldo & catat tiket secara atomik (aman walau user buka banyak tab / tekan kirim berkali-kali)
    //    Dibuat sebagai fungsi supaya bisa dijalankan untuk dompet pembuat grup (mode "Admin") lalu jatuh ke dompet sendiri.
    const today = wibDay();
    const gateTx = (wUid: string, sub: Sub, touch: boolean): Promise<any> => { const ref = db.doc(`wallet/${wUid}`); return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = Date.now();
      const o = rollWallet(snap.data(), sub, now);
      let p = pools(o, now);
      // jatah langganan habis → pakai jatah gratis harian ($0.09/hari, reset 00.00 WIB)
      let fbk = false;
      if (SALDO_AKTIF && sub.plan !== 'free' && p.avail <= 0.0003) {
        const v = freeView(o);
        const { tickets: _t, ...rest } = v;
        o.fr = rest;
        p = pools(v, now);
        fbk = true;
      }
      const pctBase = p.C + p.released;
      const pct = pctBase > 0 ? Math.max(0, Math.min(100, Math.round((p.chatSpent / pctBase) * 100))) : 100;

      // tiket jawaban yang masih berlaku (maks 7 terbaru) → dipakai api/ai.ts
      const alive = Object.entries(o.tickets as Record<string, any>)
        .filter(([, t]) => t && Number(t.exp) > now)
        .sort((a, b) => Number(b[1].exp) - Number(a[1].exp))
        .slice(0, 7);
      o.tickets = Object.fromEntries(alive);

      const first = touch && o.lastActiveDay !== today; // pesan pertama user hari ini (untuk hitungan user aktif di dasbor)
      if (touch) { o.lastActiveDay = today; o.lastSeen = now; }

      if (SALDO_AKTIF && p.avail <= 0.0003) {
        tx.set(ref, o); // saldo habis: tetap simpan paket terbaru supaya tampilan di app akurat
        return { ok: false, used: 100, limit: 100, pct: 100, first, eff: fbk ? 'free' : sub.plan };
      }

      const ticket = randomUUID();
      o.tickets[ticket] = { exp: now + 15 * 60 * 1000, uses: 0 };
      o.updatedAt = now;
      tx.set(ref, o);
      return { ok: true, used: pct, limit: 100, pct, ticket, first, eff: fbk ? 'free' : sub.plan, fallback: fbk };
    }); };

    let result: any = null;
    const gid = String(req.headers['x-cylen-group'] || '').trim();
    const payer = gid ? await groupPayer(uid, gid) : '';
    if (payer) {
      // dompet pembuat dipakai selama masih ada saldo; jatah pembuat tidak pernah dilewati (gateTx menolak kalau habis)
      const r = await gateTx(payer, await loadSub(payer), false);
      if (r.ok) {
        // pesan ini milik anggota: tandai "aktif hari ini" di dompet anggota
        let first = false;
        try {
          const cref = db.doc(`wallet/${uid}`);
          await db.runTransaction(async (tx) => {
            const o: any = (await tx.get(cref)).data() || {};
            first = o.lastActiveDay !== today;
            tx.set(cref, first ? { lastActiveDay: today, lastSeen: Date.now() } : { lastSeen: Date.now() }, { merge: true });
          });
        } catch { /* hanya statistik */ }
        result = { ...r, first, viaGroup: true };
      }
    }
    if (!result) result = await gateTx(uid, sub, true); // bukan grup / mode Anggota / jatah pembuat habis → jatah sendiri

    // statistik untuk dasbor + total pesan per user (dicoba ulang 3x; gagal mencatat tidak mengganggu user, tapi jejaknya disimpan di auditFail)
    try {
      await retry(async () => {
        const inc = (n: number) => FieldValue.increment(n);
        const st: Record<string, unknown> = { msgs: inc(result.ok ? 1 : 0), msgsByPlan: { [result.eff]: inc(result.ok ? 1 : 0) } };
        if (!result.ok) st.limitHits = inc(1);
        if (result.first) { st.active = inc(1); st.activeByPlan = { [result.eff]: inc(1) }; }
        const sfx = IS_PROD ? '' : 'Test';
        const us: Record<string, unknown> = { ['msgs' + sfx]: inc(result.ok ? 1 : 0), ['limitHits' + sfx]: inc(result.ok ? 0 : 1), plan: sub.plan, lastMsgAt: Date.now() };
        const b = db.batch();
        b.set(db.doc(`${IS_PROD ? 'stats' : 'statsTest'}/${today}`), st, { merge: true });
        b.set(db.doc(`userStats/${uid}`), us, { merge: true });
        await b.commit();
      });
    } catch (e) {
      console.error('stat gagal', e);
      try { await db.collection('auditFail').add({ at: Date.now(), what: 'gate-stat', env: ENV, info: JSON.stringify({ uid, ok: result.ok }), err: String((e as any)?.message || e).slice(0, 500) }); } catch { /* cukup log */ }
    }

    const { first: _f, eff: _e, ...out } = result;
    return res.status(result.ok ? 200 : 429).json({ ...out, plan: sub.plan, ...(result.ok ? {} : { reason: 'limit' }) });
  } catch (e) {
    console.error('chat-gate gagal', e);
    return res.status(500).json({ ok: false, reason: 'error' });
  }
}
