// api/cy-ops.ts
// API untuk dasbor pemilik (halaman public/cy-xxxx.html). Login: email + PIN dari Vercel (ADMIN_EMAIL, ADMIN_PIN).
// Semua angka dihitung di server. Browser cuma menerima hasil jadi. Pengguna biasa tidak bisa membuka ini.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

const KURS = 18355;          // rupiah per 1 dolar
const DOKU_FEE = 4000;       // biaya DOKU per transaksi (rupiah)
const DAY = 86400000;
const WIB = 7 * 3600 * 1000;
const SESSION_MS = 12 * 3600 * 1000;   // login dasbor berlaku 12 jam
const MAX_FAILS = 5;                   // salah PIN 5x → dikunci 30 menit (per alamat IP)
const LOCK_MS = 30 * 60 * 1000;

const sha = (s: string) => crypto.createHash('sha256').update(s).digest();
const same = (a: string, b: string) => crypto.timingSafeEqual(sha(a), sha(b));
const dayKey = (ms: number) => new Date(ms + WIB).toISOString().slice(0, 10);

function secretKey() {
  return sha('cy-ops|' + (process.env.ADMIN_PIN || '') + '|' + (process.env.FIREBASE_SERVICE_ACCOUNT || ''));
}
function makeToken(): string {
  const exp = Date.now() + SESSION_MS;
  const sig = crypto.createHmac('sha256', secretKey()).update(String(exp)).digest('hex');
  return `${exp}.${sig}`;
}
function tokenOk(t: string): boolean {
  const [exp, sig] = String(t || '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = crypto.createHmac('sha256', secretKey()).update(exp).digest('hex');
  return same(sig, good);
}

const ipOf = (req: VercelRequest) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
const lockRef = (req: VercelRequest) => db.doc(`adminLock/${sha(ipOf(req)).toString('hex').slice(0, 32)}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── cache singkat supaya dasbor yang terbuka terus tidak membebani Firebase ──
let dataCache: { at: number; v: any } | null = null;
let usersCache: { at: number; v: any } | null = null;

async function loadUsers() {
  if (usersCache && Date.now() - usersCache.at < 5 * 60 * 1000) return usersCache.v;
  const created: number[] = [];
  const last: number[] = [];
  const emails: Record<string, string> = {};
  let pageToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await getAuth().listUsers(1000, pageToken);
    for (const u of r.users) {
      created.push(Date.parse(u.metadata.creationTime) || 0);
      last.push(Date.parse(u.metadata.lastSignInTime) || 0);
      emails[u.uid] = u.email || '';
    }
    pageToken = r.pageToken;
    if (!pageToken) break;
  }
  const v = { created, last, emails };
  usersCache = { at: Date.now(), v };
  return v;
}

const num = (x: any) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const sumMap = (target: Record<string, number>, src: any) => {
  for (const [k, v] of Object.entries(src || {})) target[k] = (target[k] || 0) + num(v);
};

async function buildData() {
  if (dataCache && Date.now() - dataCache.at < 15000) return dataCache.v;
  const now = Date.now();
  const today = dayKey(now);
  const days: string[] = [];
  for (let i = 29; i >= 0; i--) days.push(dayKey(now - i * DAY));

  const [users, subsSnap, ordersSnap, topSnap, docs] = await Promise.all([
    loadUsers(),
    db.collection('subscriptions').get(),
    db.collection('orders').where('status', '==', 'paid').get(),
    db.collection('wallet').orderBy('spent', 'desc').limit(10).get(),
    db.getAll(...days.map((d) => db.doc(`stats/${d}`)), db.doc('stats/_all'), db.doc('adminCfg/runware')),
  ]);

  const stat: Record<string, any> = {};
  days.forEach((d, i) => { stat[d] = docs[i].data() || {}; });
  const all: any = docs[days.length].data() || {};
  const cfg: any = docs[days.length + 1].data() || {};

  // ── user ──
  const total = users.created.length;
  const startToday = Date.parse(today + 'T00:00:00Z') - WIB;
  const newIn = (d: number) => users.created.filter((c: number) => c >= startToday - (d - 1) * DAY).length;
  const loginIn = (d: number) => users.last.filter((c: number) => c >= startToday - (d - 1) * DAY).length;

  // ── langganan ──
  const subs: Record<string, { weekly: number; monthly: number }> = { lite: { weekly: 0, monthly: 0 }, plus: { weekly: 0, monthly: 0 }, pro: { weekly: 0, monthly: 0 } };
  let activeSubs = 0;
  let expiringSoon = 0;
  let ended = 0;
  subsSnap.forEach((s) => {
    const d: any = s.data();
    const e = d?.expiresAt?.toMillis ? d.expiresAt.toMillis() : 0;
    if (d?.active && e > now && subs[d.planId]) {
      subs[d.planId][d.period === 'monthly' ? 'monthly' : 'weekly']++;
      activeSubs++;
      if (e - now < 3 * DAY) expiringSoon++;
    } else if (subs[d?.planId]) ended++;
  });

  // ── uang masuk (dari order yang sudah dibayar) ──
  const revDay: Record<string, number> = {};
  const revPlan30: Record<string, number> = {};
  const feeDay: Record<string, number> = {};
  const payers = new Set<string>();
  let ordersAll = 0;
  let revAll = 0;
  ordersSnap.forEach((o) => {
    const d: any = o.data();
    const ms = d?.paidAt?.toMillis ? d.paidAt.toMillis() : d?.createdAt?.toMillis ? d.createdAt.toMillis() : 0;
    const amt = num(d.amount);
    const k = dayKey(ms);
    revDay[k] = (revDay[k] || 0) + amt;
    feeDay[k] = (feeDay[k] || 0) + DOKU_FEE;
    ordersAll++;
    revAll += amt;
    if (d.uid) payers.add(String(d.uid));
    if (days.includes(k) && d.planId) revPlan30[d.planId] = (revPlan30[d.planId] || 0) + amt;
  });
  const feeAll = ordersAll * DOKU_FEE;

  // ── biaya AI (dolar) ──
  const costDay = (d: string) => num(stat[d]?.cost);
  const sumDays = (n: number, f: (d: string) => number) => days.slice(-n).reduce((s, d) => s + f(d), 0);
  const aiAllUsd = num(all.cost);
  const byModel30: Record<string, number> = {};
  const byPlan30: Record<string, number> = {};
  const msgsByPlan30: Record<string, number> = {};
  const activeByPlan30: Record<string, number> = {};
  let media30 = 0, calls30 = 0, msgs30 = 0, limitHits30 = 0, img30 = 0, vid30 = 0, voice30 = 0;
  for (const d of days) {
    const s = stat[d];
    sumMap(byModel30, s.byModel); sumMap(byPlan30, s.byPlan); sumMap(msgsByPlan30, s.msgsByPlan); sumMap(activeByPlan30, s.activeByPlan);
    media30 += num(s.mediaCost); calls30 += num(s.calls); msgs30 += num(s.msgs); limitHits30 += num(s.limitHits);
    img30 += num(s.img); vid30 += num(s.vid); voice30 += num(s.voice);
  }

  const idr = (usd: number) => Math.round(usd * KURS);
  const mk = (rev: number, fee: number, usd: number) => ({ rev, fee, net: rev - fee, ai: idr(usd), profit: rev - fee - idr(usd) });
  const money = {
    today: mk(revDay[today] || 0, feeDay[today] || 0, costDay(today)),
    d7: mk(sumDays(7, (d) => revDay[d] || 0), sumDays(7, (d) => feeDay[d] || 0), sumDays(7, costDay)),
    d30: mk(sumDays(30, (d) => revDay[d] || 0), sumDays(30, (d) => feeDay[d] || 0), sumDays(30, costDay)),
    all: mk(revAll, feeAll, aiAllUsd),
  };

  // ── saldo Runware (diisi manual di dasbor, lalu dikurangi biaya yang tercatat sesudahnya) ──
  const spentSince = Math.max(0, aiAllUsd - num(cfg.totalAtSet));
  const avg7 = sumDays(7, costDay) / 7;
  const runware = {
    set: cfg.balance !== undefined,
    balance: num(cfg.balance),
    at: num(cfg.at),
    spentSince,
    remaining: cfg.balance !== undefined ? Math.max(0, num(cfg.balance) - spentSince) : null,
    avgDaily7: avg7,
    daysLeft: cfg.balance !== undefined && avg7 > 0 ? Math.max(0, num(cfg.balance) - spentSince) / avg7 : null,
  };

  // ── per paket ──
  const planRows = (['free', 'lite', 'plus', 'pro'] as const).map((id) => {
    const subsN = id === 'free' ? Math.max(0, total - activeSubs) : subs[id].weekly + subs[id].monthly;
    const rev = id === 'free' ? 0 : revPlan30[id] || 0;
    const usd = num(byPlan30[id]);
    const msgs = num(msgsByPlan30[id]);
    return {
      id, users: subsN, weekly: id === 'free' ? 0 : subs[id].weekly, monthly: id === 'free' ? 0 : subs[id].monthly,
      rev30: rev, ai30: idr(usd), aiAll: idr(num(all.byPlan?.[id])), msgs30: msgs,
      costPerMsg: msgs > 0 ? Math.round((usd * KURS) / msgs) : 0, activeDays30: num(activeByPlan30[id]),
    };
  });

  // ── grafik 30 hari ──
  const chart = days.map((d) => ({
    d, rev: revDay[d] || 0, ai: idr(costDay(d)), active: num(stat[d].active), msgs: num(stat[d].msgs),
    signups: users.created.filter((c: number) => dayKey(c) === d).length,
  }));

  // ── user paling boros (periode berjalan) ──
  const top = topSnap.docs.map((s) => {
    const w: any = s.data();
    const budget = num(w.budget);
    return { email: users.emails[s.id] || s.id.slice(0, 8), plan: w.plan || 'free', usd: num(w.spent), pct: budget > 0 ? Math.round((num(w.spent) / budget) * 100) : 0 };
  });

  // ── peringatan ──
  const alerts: { level: 'bad' | 'warn'; text: string }[] = [];
  if (runware.set && runware.daysLeft !== null && runware.daysLeft < 7) alerts.push({ level: 'bad', text: `Saldo Runware tinggal sekitar ${Math.floor(runware.daysLeft)} hari. Segera top up.` });
  if (!runware.set) alerts.push({ level: 'warn', text: 'Saldo Runware belum diisi. Isi di kartu "Saldo Runware" biar sisa hari kelihatan.' });
  if (money.today.profit < 0) alerts.push({ level: 'warn', text: 'Hari ini biaya lebih besar dari pemasukan.' });
  const freeUsd = num(all.byPlan?.free);
  if (revAll > 0 && idr(freeUsd) > revAll * 0.3) alerts.push({ level: 'warn', text: 'Biaya user gratis sudah lebih dari 30% pemasukan total.' });
  if (limitHits30 > 0) alerts.push({ level: 'warn', text: `${limitHits30} kali user kena batas jatah dalam 30 hari (peluang jualan atau jatah terlalu ketat).` });

  const v = {
    now, today, kurs: KURS, dokuFee: DOKU_FEE,
    users: {
      total, newToday: newIn(1), new7: newIn(7), new30: newIn(30), loginToday: loginIn(1), login7: loginIn(7),
      activeToday: num(stat[today].active), msgsToday: num(stat[today].msgs), msgs30,
    },
    subs: { byPlan: subs, active: activeSubs, expiringSoon, ended, payersEver: payers.size, orders: ordersAll, conversion: total > 0 ? (payers.size / total) * 100 : 0 },
    money, runware, plans: planRows,
    ai: {
      todayUsd: costDay(today), todayIdr: idr(costDay(today)), allIdr: idr(aiAllUsd), mediaIdr30: idr(media30), calls30,
      byModel: Object.entries(byModel30).map(([k, v]) => ({ k, idr: idr(v) })).filter((x) => x.idr > 0).sort((a, b) => b.idr - a.idr),
      media: { img: img30, vid: vid30, voice: voice30 },
    },
    free: { users: Math.max(0, total - activeSubs), allIdr: idr(freeUsd), perUserIdr: total - activeSubs > 0 ? Math.round(idr(freeUsd) / Math.max(1, total - activeSubs)) : 0 },
    chart, top, alerts,
  };
  dataCache = { at: Date.now(), v };
  return v;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const action = body?.action;

  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPin = (process.env.ADMIN_PIN || '').trim();
  if (!adminEmail || !adminPin) return res.status(500).json({ error: 'ADMIN_EMAIL / ADMIN_PIN belum diisi di Vercel' });

  // ── LOGIN ──
  if (action === 'login') {
    try {
      const lref = lockRef(req);
      const ls: any = (await lref.get()).data() || {};
      if (num(ls.until) > Date.now()) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
      const ok = same(String(body?.email || '').trim().toLowerCase(), adminEmail) && same(String(body?.pin || '').trim(), adminPin);
      if (!ok) {
        const fails = num(ls.fails) + 1;
        await lref.set({ fails: fails >= MAX_FAILS ? 0 : fails, until: fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
        await wait(900);
        return res.status(401).json({ error: 'Email atau PIN salah' });
      }
      await lref.set({ fails: 0, until: 0 });
      return res.status(200).json({ token: makeToken(), exp: Date.now() + SESSION_MS });
    } catch (e) {
      console.error('cy-ops login gagal', e);
      return res.status(500).json({ error: 'Server error' });
    }
  }

  // ── semua yang lain wajib token ──
  if (!tokenOk(String(req.headers['x-ops-token'] || ''))) return res.status(401).json({ error: 'auth' });

  try {
    if (action === 'data') return res.status(200).json(await buildData());

    // Isi saldo Runware sekarang (dolar) sesuai yang tertulis di dasbor Runware
    if (action === 'setBalance') {
      const balance = Number(body?.balance);
      if (!Number.isFinite(balance) || balance < 0 || balance > 100000) return res.status(400).json({ error: 'Angka tidak valid' });
      const all: any = (await db.doc('stats/_all').get()).data() || {};
      await db.doc('adminCfg/runware').set({ balance, at: Date.now(), totalAtSet: num(all.cost) });
      dataCache = null;
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'action' });
  } catch (e) {
    console.error('cy-ops gagal', e);
    return res.status(500).json({ error: 'Server error' });
  }
}
