// api/cy-ops.ts
// API untuk dasbor pemilik (halaman public/cy-xxxx.html). Login: email + PIN dari Vercel (ADMIN_EMAIL, ADMIN_PIN).
// Semua angka dihitung di server TANPA PEMBULATAN. Browser cuma menerima hasil jadi. Pengguna biasa tidak bisa membuka ini.
//
// Sumber data:
//  • Runware (asli): saldo + pemakaian lewat API resmi "accountManagement" (getDetails, getUsageActivity)
//  • Catatan kita: ledger (satu baris per kejadian), userStats (total per user), stats / statsTest (ringkasan harian)
//  • DOKU: orders yang sudah dibayar (isi notifikasi asli disimpan di order)
//  • Firebase Auth: daftar user
import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

const DEFAULT_KURS = 18355;      // dipakai kalau kurs belum diatur di dasbor
const DEFAULT_DOKU_FEE = 4000;   // biaya resmi DOKU Rp4.000 per transaksi; tiap order menyimpan angkanya sendiri saat dibayar
const DAY = 86400000;
const TOL = 1e-5; // selisih di bawah ini dianggap cocok (Runware membulatkan ringkasannya)
const PRICES: Record<string, { weekly: number; monthly: number; budgetWeekly: number }> = {
  lite: { weekly: 169000, monthly: 725000, budgetWeekly: 5.52 },
  plus: { weekly: 249000, monthly: 1067000, budgetWeekly: 8.14 },
  pro: { weekly: 379000, monthly: 1625000, budgetWeekly: 12.39 },
};
const WIB = 7 * 3600 * 1000;
const SESSION_MS = 12 * 3600 * 1000;   // login dasbor berlaku 12 jam
const MAX_FAILS = 5;                   // salah PIN 5x → dikunci 30 menit (per alamat IP)
const LOCK_MS = 30 * 60 * 1000;
const PENDING_STALE_MS = 5 * 60 * 1000; // kejadian "pending" lebih dari 5 menit = dianggap tidak selesai dicatat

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

const num = (x: any) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const sumMap = (target: Record<string, number>, src: any) => {
  for (const [k, v] of Object.entries(src || {})) target[k] = (target[k] || 0) + num(v);
};

// ── cache singkat supaya dasbor yang terbuka terus tidak membebani Firebase / Runware ──
let dataCache: { at: number; v: any } | null = null;
let usersCache: { at: number; v: any } | null = null;
let heavyCache: { at: number; v: any } | null = null;
let repCache: { at: number; v: any } | null = null;
let userRowsCache: { at: number; rows: any[] } | null = null;

// Ringkasan laporan masalah per pelapor (hanya kolom kecil, tanpa foto). Dipakai kolom "Laporan" di daftar user dan tab Laporan.
async function loadReportMeta() {
  if (repCache && Date.now() - repCache.at < 30000) return repCache.v;
  const rows: any[] = [];
  try {
    const q = await db.collection('bug_reports').orderBy('createdAt', 'desc').limit(2000).select('uid', 'email', 'name', 'status', 'createdAt').get();
    q.docs.forEach((d) => rows.push({ id: d.id, ...(d.data() as any) }));
  } catch { /* koleksi belum ada */ }
  const byUid: Record<string, { n: number; pending: number; last: number }> = {};
  const byWho: Record<string, { email: string; name: string; n: number; pending: number; last: number }> = {};
  for (const r of rows) {
    const at = r?.createdAt?.toMillis ? r.createdAt.toMillis() : 0;
    const pend = r.status === 'done' ? 0 : 1;
    const uid = r.uid && r.uid !== 'anonymous' ? String(r.uid) : '';
    if (uid) { const x = (byUid[uid] ||= { n: 0, pending: 0, last: 0 }); x.n++; x.pending += pend; x.last = Math.max(x.last, at); }
    const key = uid || 'e:' + String(r.email || '');
    const w = (byWho[key] ||= { email: String(r.email || ''), name: String(r.name || ''), n: 0, pending: 0, last: 0 });
    w.n++; w.pending += pend; w.last = Math.max(w.last, at);
  }
  const v = { byUid, who: Object.values(byWho).sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 200), total: rows.length };
  repCache = { at: Date.now(), v };
  return v;
}

async function loadSettings() {
  const s: any = (await db.doc('adminCfg/settings').get()).data() || {};
  const kursSet = Number(s.kurs) > 0;
  const feeSet = s.dokuFee !== undefined && Number(s.dokuFee) >= 0;
  return { kurs: kursSet ? Number(s.kurs) : DEFAULT_KURS, dokuFee: feeSet ? Number(s.dokuFee) : DEFAULT_DOKU_FEE, kursSet, feeSet };
}

async function loadUsers() {
  if (usersCache && Date.now() - usersCache.at < 5 * 60 * 1000) return usersCache.v;
  const list: { uid: string; email: string; created: number; last: number }[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 50; i++) {
    const r = await getAuth().listUsers(1000, pageToken);
    for (const u of r.users) {
      list.push({ uid: u.uid, email: u.email || u.providerData?.[0]?.email || '(tanpa email)', created: Date.parse(u.metadata.creationTime) || 0, last: Date.parse(u.metadata.lastSignInTime) || 0 });
    }
    pageToken = r.pageToken;
    if (!pageToken) break;
  }
  const v = { list, emails: Object.fromEntries(list.map((u) => [u.uid, u.email])) as Record<string, string> };
  usersCache = { at: Date.now(), v };
  return v;
}

// Data yang berat dibaca (semua langganan, semua order, semua statistik user) → di-cache 60 detik
// Baca SEMUA dokumen satu koleksi, per halaman 1000 (tanpa batas jumlah user; berhenti hanya di 200.000 sebagai pengaman)
async function readAllDocs(coll: string, maxDocs = 200000) {
  const out: any[] = [];
  let last: any = null;
  while (out.length < maxDocs) {
    let q: any = db.collection(coll).orderBy('__name__').limit(1000);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < 1000) break;
    last = snap.docs[snap.docs.length - 1];
  }
  return out;
}

async function loadHeavy() {
  if (heavyCache && Date.now() - heavyCache.at < 60000) return heavyCache.v;
  const [subsSnap, ordersSnap, usSnap] = await Promise.all([
    db.collection('subscriptions').get(),
    db.collection('orders').where('status', '==', 'paid').get(),
    readAllDocs('userStats'),
  ]);
  const v = {
    subs: subsSnap.docs.map((s) => ({ id: s.id, ...(s.data() as any) })),
    orders: ordersSnap.docs.map((o) => ({ id: o.id, ...(o.data() as any) })),
    us: usSnap.map((u: any) => ({ id: u.id, ...(u.data() as any) })),
  };
  heavyCache = { at: Date.now(), v };
  return v;
}

// ── Runware asli: saldo + pemakaian lewat API resmi accountManagement ──
async function rwTask(task: Record<string, unknown>): Promise<any> {
  const key = (process.env.RUNWARE_API_KEY_CYLENAI || '').trim();
  if (!key) throw new Error('RUNWARE_API_KEY_CYLENAI belum diisi di Vercel');
  const r = await fetch('https://api.runware.ai/v1', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ taskType: 'accountManagement', taskUUID: crypto.randomUUID(), ...task }]),
  });
  const j: any = await r.json().catch(() => ({}));
  const e = j?.errors?.[0];
  if (e || !r.ok) throw new Error(String(e?.message || e?.code || `http ${r.status}`).slice(0, 200));
  return j?.data?.[0] || {};
}

let rwDetCache: { at: number; v: any } | null = null;
const rwActCache: Record<string, { at: number; v: any }> = {};
async function rwDetails() {
  if (rwDetCache && Date.now() - rwDetCache.at < 30000) return rwDetCache.v;
  let v: any;
  try {
    const det = await rwTask({ operation: 'getDetails' });
    const u = det.usage || {};
    const win = (x: any) => ({ credits: num(x?.credits), requests: num(x?.requests) });
    v = { ok: true, balance: num(det.balance), hasBalance: det.balance !== undefined, usage: { today: win(u.today), d7: win(u.last7Days), d30: win(u.last30Days), total: win(u.total) } };
  } catch (e: any) { v = { ok: false, err: String(e?.message || e).slice(0, 200) }; }
  rwDetCache = { at: Date.now(), v };
  return v;
}
async function rwActivity(start: string, end: string) {
  const key = start + end;
  const c = rwActCache[key];
  if (c && Date.now() - c.at < 60000) return c.v;
  let v: any;
  try {
    const act = await rwTask({ operation: 'getUsageActivity', startDate: start, endDate: end, groupBy: ['date', 'model'], timezone: 'Asia/Jakarta' });
    const daily: Record<string, { spend: number; count: number }> = {};
    for (const r of act?.usage?.timeseries?.data || []) daily[String(r.date).slice(0, 10)] = { spend: num(r.spend), count: num(r.count) };
    const models: Record<string, { spend: number; count: number; name: string }> = {};
    for (const r of act?.usage?.model?.data || []) {
      const k = String(r.model || '').replace(/[^a-zA-Z0-9]+/g, '_');
      if (!models[k]) models[k] = { spend: 0, count: 0, name: String(r.modelName || r.model || k) };
      models[k].spend += num(r.spend); models[k].count += num(r.count);
    }
    v = { ok: true, daily, models };
  } catch (e: any) { v = { ok: false, err: String(e?.message || e).slice(0, 200) }; }
  rwActCache[key] = { at: Date.now(), v };
  return v;
}

// Nama kunci kita (img, vid, voice, small) → kunci model Runware, supaya bisa dibandingkan per model
const ALIAS: Record<string, string> = { img: 'runware_400_6', vid: 'bytedance_2_2', voice: 'heygen_voice_1_0_turbo', small: 'google_gemini_3_1_flash_lite' };

async function buildData() {
  if (dataCache && Date.now() - dataCache.at < 15000) return dataCache.v;
  const now = Date.now();
  const today = dayKey(now);
  const days: string[] = [];
  for (let i = 29; i >= 0; i--) days.push(dayKey(now - i * DAY));

  const [users, heavy, settings, docs, docsT, pendSnap, failSnap] = await Promise.all([
    loadUsers(),
    loadHeavy(),
    loadSettings(),
    db.getAll(...days.map((d) => db.doc(`stats/${d}`)), db.doc('stats/_all'), db.doc('adminCfg/runware')),
    db.getAll(...days.map((d) => db.doc(`statsTest/${d}`)), db.doc('statsTest/_all')),
    db.collection('ledger').where('status', '==', 'pending').limit(200).get(),
    db.collection('auditFail').orderBy('at', 'desc').limit(20).get(),
  ]);
  const KURS = settings.kurs;
  let reportsPending = 0;
  try { reportsPending = (await db.collection('bug_reports').where('status', '==', 'pending').count().get()).data().count; } catch { /* abaikan */ }

  const stat: Record<string, any> = {};
  const statT: Record<string, any> = {};
  days.forEach((d, i) => { stat[d] = docs[i].data() || {}; statT[d] = docsT[i].data() || {}; });
  const all: any = docs[days.length].data() || {};
  const cfg: any = docs[days.length + 1].data() || {};
  const allT: any = docsT[days.length].data() || {};

  // hari pertama ada catatan kita. Hari sebelumnya = data lama (sebelum pencatatan) dan tidak dibandingkan.
  const recStart: string | null = days.find((d) => num(stat[d]?.cost) !== 0 || num(statT[d]?.cost) !== 0) || null;
  const [rwD, rwA] = await Promise.all([rwDetails(), rwActivity(days[0], today)]);
  const rwM = recStart && recStart !== days[0] ? await rwActivity(recStart, today) : rwA;
  const rw: any = {
    ok: !!(rwD.ok && rwA.ok && rwM.ok), err: rwD.err || rwA.err || rwM.err || '',
    balance: rwD.balance, hasBalance: rwD.hasBalance, usage: rwD.usage, daily: rwA.daily || {}, models: rwM.models || {},
  };

  // ── user ──
  const total = users.list.length;
  const startToday = Date.parse(today + 'T00:00:00Z') - WIB;
  const newIn = (d: number) => users.list.filter((u: any) => u.created >= startToday - (d - 1) * DAY).length;
  const loginIn = (d: number) => users.list.filter((u: any) => u.last >= startToday - (d - 1) * DAY).length;

  // ── langganan ──
  const subs: Record<string, { weekly: number; monthly: number }> = { lite: { weekly: 0, monthly: 0 }, plus: { weekly: 0, monthly: 0 }, pro: { weekly: 0, monthly: 0 } };
  let activeSubs = 0, expiringSoon = 0, ended = 0;
  const planOf: Record<string, string> = {};
  const subOf: Record<string, { period: string; exp: number; test: boolean }> = {};
  const subList: any[] = [];
  for (const d of heavy.subs) {
    const e = d?.expiresAt?.toMillis ? d.expiresAt.toMillis() : 0;
    if (d?.active && e > now && subs[d.planId]) {
      planOf[d.id] = d.planId;
      subOf[d.id] = { period: d.period === 'monthly' ? 'monthly' : 'weekly', exp: e, test: d.test === true };
      subs[d.planId][d.period === 'monthly' ? 'monthly' : 'weekly']++;
      activeSubs++;
      if (e - now < 3 * DAY) expiringSoon++;
      subList.push({ email: users.emails[d.id] || d.id, plan: d.planId, period: d.period === 'monthly' ? 'monthly' : 'weekly', start: d?.startedAt?.toMillis ? d.startedAt.toMillis() : 0, exp: e, test: d.test === true });
    } else if (subs[d?.planId]) ended++;
  }
  subList.sort((a, b) => a.exp - b.exp);

  // ── uang masuk: order yang sudah dibayar. Order TES (nominal tes) dipisah dan TIDAK dihitung sebagai pemasukan. ──
  const revDay: Record<string, number> = {};
  const testRevDay: Record<string, number> = {};
  const feeDay: Record<string, number> = {};
  const payers = new Set<string>();
  const revByUser: Record<string, { rev: number; fee: number; n: number }> = {};
  const revPlan30: Record<string, number> = {};
  let ordersAll = 0, revAll = 0, feeAll = 0, testRevAll = 0, testOrders = 0;
  const orderRows: any[] = [];
  for (const o of heavy.orders) {
    const ms = o?.paidAt?.toMillis ? o.paidAt.toMillis() : o?.createdAt?.toMillis ? o.createdAt.toMillis() : 0;
    const amt = num(o.amount);
    const isTest = o.test === true || (o.test === undefined && amt === 10000);
    const hasFee = o.fee !== undefined && Number(o.fee) >= 0;
    const fee = hasFee ? Number(o.fee) : settings.dokuFee;
    const k = dayKey(ms);
    orderRows.push({ id: o.id, email: users.emails[o.uid] || String(o.uid || '').slice(0, 8), plan: o.planId, period: o.period, amount: amt, fee, test: isTest, at: ms });
    if (isTest) { testRevDay[k] = (testRevDay[k] || 0) + amt; testRevAll += amt; testOrders++; continue; }
    revDay[k] = (revDay[k] || 0) + amt;
    feeDay[k] = (feeDay[k] || 0) + fee;
    ordersAll++; revAll += amt; feeAll += fee;
    if (o.uid) {
      payers.add(String(o.uid));
      const r = (revByUser[o.uid] ||= { rev: 0, fee: 0, n: 0 });
      r.rev += amt; r.fee += fee; r.n++;
    }
    if (days.includes(k) && o.planId) revPlan30[o.planId] = (revPlan30[o.planId] || 0) + amt;
  }
  orderRows.sort((a, b) => b.at - a.at);

  // ── biaya AI (dolar), produksi vs tes ──
  const costDay = (d: string) => num(stat[d]?.cost);
  const testDay = (d: string) => num(statT[d]?.cost);
  const sumDays = (n: number, f: (d: string) => number) => days.slice(-n).reduce((s, d) => s + f(d), 0);
  const aiAllUsd = num(all.cost);
  const byModel30: Record<string, number> = {};
  const byModelT30: Record<string, number> = {};
  const byPlan30: Record<string, number> = {};
  const msgsByPlan30: Record<string, number> = {};
  const activeByPlan30: Record<string, number> = {};
  let media30 = 0, calls30 = 0, msgs30 = 0, limitHits30 = 0, img30 = 0, vid30 = 0, voice30 = 0, tokIn30 = 0, tokOut30 = 0, tokCached30 = 0;
  for (const d of days) {
    const s = stat[d];
    sumMap(byModel30, s.byModel); sumMap(byModelT30, statT[d].byModel); sumMap(byPlan30, s.byPlan); sumMap(msgsByPlan30, s.msgsByPlan); sumMap(activeByPlan30, s.activeByPlan);
    media30 += num(s.mediaCost); calls30 += num(s.calls); msgs30 += num(s.msgs); limitHits30 += num(s.limitHits);
    img30 += num(s.img); vid30 += num(s.vid); voice30 += num(s.voice);
    tokIn30 += num(s.tokIn); tokOut30 += num(s.tokOut); tokCached30 += num(s.tokCached);
  }

  const mk = (rev: number, fee: number, usd: number, testRev: number, testUsd: number) => ({
    rev, testRev, fee, net: rev - fee, aiUsd: usd, ai: usd * KURS, profit: rev - fee - usd * KURS, testUsd,
  });
  const money = {
    today: mk(revDay[today] || 0, feeDay[today] || 0, costDay(today), testRevDay[today] || 0, testDay(today)),
    d7: mk(sumDays(7, (d) => revDay[d] || 0), sumDays(7, (d) => feeDay[d] || 0), sumDays(7, costDay), sumDays(7, (d) => testRevDay[d] || 0), sumDays(7, testDay)),
    d30: mk(sumDays(30, (d) => revDay[d] || 0), sumDays(30, (d) => feeDay[d] || 0), sumDays(30, costDay), sumDays(30, (d) => testRevDay[d] || 0), sumDays(30, testDay)),
    all: mk(revAll, feeAll, aiAllUsd, testRevAll, num(allT.cost)),
  };

  // ── Runware asli vs catatan kita, per hari dan per model ──
  const recon = days.map((d) => {
    const r = rw.ok ? rw.daily[d] : undefined;
    const ours = costDay(d), tst = testDay(d);
    const pre = !recStart || d < recStart;
    return { d, pre, rw: r ? r.spend : (rw.ok ? 0 : null), rwCount: r ? r.count : (rw.ok ? 0 : null), ours, test: tst, diff: rw.ok && !pre ? (r ? r.spend : 0) - (ours + tst) : null };
  });
  const ourModels: Record<string, number> = {};
  for (const [k, v] of Object.entries(byModel30)) { const kk = ALIAS[k] || k; ourModels[kk] = (ourModels[kk] || 0) + v; }
  for (const [k, v] of Object.entries(byModelT30)) { const kk = ALIAS[k] || k; ourModels[kk] = (ourModels[kk] || 0) + v; }
  const modelKeys = new Set<string>([...Object.keys(ourModels), ...(rw.ok ? Object.keys(rw.models) : [])]);
  const reconModels = [...modelKeys].map((k) => {
    const r = rw.ok ? rw.models[k]?.spend ?? 0 : null;
    const o = ourModels[k] || 0;
    return { k, name: rw.ok ? rw.models[k]?.name || k : k, rw: r, ours: o, diff: r === null ? null : r - o };
  }).filter((x) => x.ours !== 0 || (x.rw || 0) !== 0).sort((a, b) => Math.max(b.ours, b.rw || 0) - Math.max(a.ours, a.rw || 0));

  // ── saldo Runware: pakai angka ASLI dari Runware; isian manual hanya cadangan kalau API-nya tidak bisa dibaca ──
  const spentSince = Math.max(0, aiAllUsd + num(allT.cost) - num(cfg.totalAtSet));
  // rata-rata harian = pemakaian dibagi jumlah hari yang BENAR-BENAR tercatat (bukan dibagi 7 kalau baru tercatat 1-2 hari).
  // Hari ini belum penuh, jadi dihitung hanya kalau belum ada hari penuh yang tercatat.
  const rec7 = days.slice(-7).filter((d) => recStart !== null && d >= recStart);
  const full7 = rec7.filter((d) => d < today);
  const basis = full7.length ? full7 : rec7;
  const avg7 = basis.length ? basis.reduce((sm, d) => sm + costDay(d) + testDay(d), 0) / basis.length : 0;
  const balance = rw.ok && rw.hasBalance ? rw.balance : cfg.balance !== undefined ? Math.max(0, num(cfg.balance) - spentSince) : null;
  const runware = {
    ok: rw.ok, err: rw.err || '', fromApi: !!(rw.ok && rw.hasBalance), balance, avgDaily7: avg7, avgDays: basis.length, avgPartial: full7.length === 0 && basis.length > 0,
    daysLeft: balance !== null && avg7 > 0 ? balance / avg7 : null,
    usage: rw.ok ? rw.usage : null, manualSet: cfg.balance !== undefined, manualBalance: num(cfg.balance), manualAt: num(cfg.at),
  };

  // ── per user (seumur hidup) ──
  const usById: Record<string, any> = {};
  for (const u of heavy.us) usById[u.id] = u;
  const repMeta = await loadReportMeta();
  const FEATS = ['chat', 'code', 'doc', 'agent', 'search', 'voice', 'img', 'vid'] as const;
  const featOfUser = (s: any) => {
    const f = s.feat || {};
    return {
      chat: num(s.msgs), code: num(f.code), doc: num(f.doc), agent: num(f.agent), search: num(f.search),
      voice: Math.max(num(f.voice), num(s.voice) > 0 ? 1 : 0), img: Math.max(num(f.img), num(s.img)), vid: Math.max(num(f.vid), num(s.vid)),
    } as Record<string, number>;
  };
  const allRows = users.list.map((u: any) => {
    const s = usById[u.uid] || {};
    const r = revByUser[u.uid] || { rev: 0, fee: 0, n: 0 };
    const usd = num(s.cost);
    const rep = repMeta.byUid[u.uid];
    return {
      id: u.uid, e: u.email, p: planOf[u.uid] || 'free', sp: subOf[u.uid]?.period || '', se: subOf[u.uid]?.exp || 0, st: subOf[u.uid]?.test || false,
      c: u.created, l: u.last, lu: Math.max(num(s.lastMsgAt), num(s.lastAt), num(s.lastUseAt)),
      m: num(s.msgs), k: num(s.calls), u: usd, a: usd * KURS, pd: r.rev, fee: r.fee, pr: r.rev - r.fee - usd * KURS,
      f: featOfUser(s), r: rep ? rep.n : 0, rp: rep ? rep.pending : 0,
    };
  });
  userRowsCache = { at: Date.now(), rows: allRows };
  const chatters = heavy.us.filter((u: any) => num(u.msgs) > 0).length;

  // ── bukti traction: user aktif, konversi gratis→bayar, pemasukan per pelanggan, pelanggan yang beli lagi ──
  // "Aktif" = user yang memakai AI (aktivitas terakhirnya jatuh dalam jangka itu). Hanya pemakaian produksi.
  const usedProd = heavy.us.filter((u: any) => num(u.cost) > 0 || num(u.msgs) > 0 || num(u.lastUseAt) > 0 || num(u.img) > 0 || num(u.vid) > 0 || num(u.voice) > 0);
  const lastUse = (u: any) => Math.max(num(u.lastMsgAt), num(u.lastAt), num(u.lastUseAt));
  const activeIn = (n: number) => usedProd.filter((u: any) => lastUse(u) >= startToday - (n - 1) * DAY).length;
  const dauToday = activeIn(1), wau = activeIn(7), mau = activeIn(30);
  const fullDays = days.filter((d) => recStart !== null && d >= recStart && d < today);
  const avgDau = fullDays.length ? fullDays.reduce((sm, d) => sm + num(stat[d]?.active), 0) / fullDays.length : null;
  const payerIds = [...payers];
  const nPayers = payerIds.length;
  const repeatBuyers = payerIds.filter((id) => (revByUser[id]?.n || 0) >= 2).length;
  const payersChat = payerIds.filter((id) => num(usById[id]?.msgs) > 0).length;
  const payerAiIdr = payerIds.reduce((sm, id) => sm + num(usById[id]?.cost) * KURS, 0);
  const growth = {
    dau: dauToday, wau, mau, avgDau, avgDauDays: fullDays.length, stickiness: mau > 0 ? dauToday / mau : null,
    payers: nPayers, convTotal: total > 0 ? nPayers / total : null, convChat: chatters > 0 ? payersChat / chatters : null, payersChat,
    paidOrders: ordersAll, ordersPerPayer: nPayers > 0 ? ordersAll / nPayers : null,
    repeatBuyers, repeatRate: nPayers > 0 ? repeatBuyers / nPayers : null,
    arppu: nPayers > 0 ? revAll / nPayers : null, arpu: total > 0 ? revAll / total : null,
    netPerPayer: nPayers > 0 ? (revAll - feeAll) / nPayers : null,
    profitPerPayer: nPayers > 0 ? (revAll - feeAll - payerAiIdr) / nPayers : null,
    usersTruncated: heavy.us.length >= 200000,
  };

  // ── pemakaian: fitur, jam ramai, model favorit, aktif / tidak aktif ──
  const featTot: Record<string, number> = {}, feat30: Record<string, number> = {}, featToday: Record<string, number> = {}, featUsers: Record<string, number> = {};
  FEATS.forEach((f) => { featTot[f] = 0; feat30[f] = 0; featToday[f] = 0; featUsers[f] = 0; });
  const hours30 = new Array(24).fill(0), hoursToday = new Array(24).fill(0);
  const modelN30: Record<string, number> = {};
  let hourDays = 0;
  for (const d of days) {
    const sd = stat[d] || {};
    let any = false;
    for (const f of FEATS) { const n = num(sd.feat?.[f]); feat30[f] += n; if (d === today) featToday[f] = n; }
    for (let h = 0; h < 24; h++) { const n = num(sd.hours?.[String(h).padStart(2, '0')]); hours30[h] += n; if (d === today) hoursToday[h] = n; if (n > 0) any = true; }
    if (any) hourDays++;
    sumMap(modelN30, sd.byModelN);
  }
  const modelUsers: Record<string, number> = {};
  for (const u of heavy.us) {
    const fu = featOfUser(u);
    for (const f of FEATS) if (fu[f] > 0) { featUsers[f]++; featTot[f] += fu[f]; }
    for (const [m, c] of Object.entries(u.byModel || {})) if (num(c) !== 0) modelUsers[m] = (modelUsers[m] || 0) + 1;
  }
  const modelKeys2 = new Set<string>([...Object.keys(modelN30), ...Object.keys(modelUsers), ...Object.keys(byModel30)]);
  const modelRows = [...modelKeys2].map((k) => ({ k, n30: num(modelN30[k]), users: num(modelUsers[k]), usd30: num(byModel30[k]) }))
    .filter((x) => x.n30 > 0 || x.users > 0 || x.usd30 !== 0).sort((a, b) => b.n30 - a.n30 || b.users - a.users || b.usd30 - a.usd30).slice(0, 30);
  const usedEver = usedProd.length;
  const usage = {
    users: { total, usedEver, active7: wau, active30: mau, inactive: Math.max(0, usedEver - wau), never: Math.max(0, total - usedEver), loginToday: loginIn(1), login7: loginIn(7), login30: loginIn(30), newToday: newIn(1), new7: newIn(7) },
    feats: FEATS.map((f) => ({ f, users: featUsers[f], total: featTot[f], d30: feat30[f], today: featToday[f] })),
    hours30, hoursToday, hourDays,
    models: modelRows,
    plans: { free: Math.max(0, total - activeSubs), lite: subs.lite.weekly + subs.lite.monthly, plus: subs.plus.weekly + subs.plus.monthly, pro: subs.pro.weekly + subs.pro.monthly },
  };

  // ── per paket ──
  const planRows = (['free', 'lite', 'plus', 'pro'] as const).map((id) => {
    const n = id === 'free' ? Math.max(0, total - activeSubs) : subs[id].weekly + subs[id].monthly;
    const rev = id === 'free' ? 0 : revPlan30[id] || 0;
    const usd = num(byPlan30[id]);
    const msgs = num(msgsByPlan30[id]);
    return {
      id, users: n, weekly: id === 'free' ? 0 : subs[id].weekly, monthly: id === 'free' ? 0 : subs[id].monthly,
      rev30: rev, aiUsd30: usd, ai30: usd * KURS, aiAll: num(all.byPlan?.[id]) * KURS, msgs30: msgs,
      costPerMsg: msgs > 0 ? (usd * KURS) / msgs : null, activeDays30: num(activeByPlan30[id]),
    };
  });

  // ── grafik 30 hari ──
  const chart = days.map((d) => ({
    d, rev: revDay[d] || 0, ai: costDay(d) * KURS, active: num(stat[d].active), msgs: num(stat[d].msgs),
    signups: users.list.filter((u: any) => dayKey(u.created) === d).length,
  }));

  // ── kejadian yang tidak selesai dicatat ──
  const pend = pendSnap.docs.map((p) => ({ id: p.id, ...(p.data() as any) })).filter((p: any) => num(p.ts) < now - PENDING_STALE_MS);
  const pending = {
    n: pend.length,
    rows: pend.sort((a: any, b: any) => b.ts - a.ts).slice(0, 15).map((p: any) => ({ ts: p.ts, email: users.emails[p.uid] || String(p.uid).slice(0, 8), kind: p.kind, model: p.model, inChars: num(p.inChars), env: p.env })),
  };
  const fails = failSnap.docs.map((f) => { const x: any = f.data(); return { at: num(x.at), what: String(x.what || ''), err: String(x.err || '').slice(0, 120), env: x.env || '' }; });

  // ── peringatan ──
  const alerts: { level: 'bad' | 'warn'; text: string }[] = [];
  if (!rw.ok) alerts.push({ level: 'bad', text: `Tidak bisa membaca data asli dari Runware: ${rw.err}. Angka di bawah belum bisa dicocokkan.` });
  if (rw.ok) {
    const bad = recon.filter((r) => r.diff !== null && Math.abs(r.diff) > TOL);
    if (bad.length) alerts.push({ level: 'warn', text: `Ada ${bad.length} hari sejak pencatatan yang pemakaian di Runware beda dengan catatan kita. Lihat tab Biaya & Runware.` });
  }
  if (runware.balance !== null && runware.daysLeft !== null && runware.daysLeft < 7) alerts.push({ level: 'bad', text: `Saldo Runware tinggal sekitar ${Math.floor(runware.daysLeft)} hari. Segera top up.` });
  if (pending.n > 0) alerts.push({ level: 'warn', text: `${pending.n} panggilan AI dimulai tapi tidak tercatat selesai (mungkin terputus). Biayanya bisa tidak tercatat.` });
  if (fails.length > 0) alerts.push({ level: 'bad', text: `${fails.length} pencatatan gagal tersimpan (lihat bagian "Kegagalan pencatatan").` });
  if (reportsPending > 0) alerts.push({ level: 'warn', text: `${reportsPending} laporan masalah dari user belum ditangani (tab Laporan).` });
  if (money.today.profit < 0) alerts.push({ level: 'warn', text: 'Hari ini biaya lebih besar dari pemasukan.' });
  if (limitHits30 > 0) alerts.push({ level: 'warn', text: `${limitHits30} kali user kena batas jatah dalam 30 hari.` });

  const v = {
    now, today, settings, recStart, tol: TOL, prices: PRICES, reportsPending, testPrice: 10000,
    users: {
      total, newToday: newIn(1), new7: newIn(7), new30: newIn(30), loginToday: loginIn(1), login7: loginIn(7),
      activeToday: num(stat[today].active), msgsToday: num(stat[today].msgs), msgs30, // = pesan masuk (tiket jawaban), bukan jumlah jawaban selesai
      chatters,
    },
    subs: { byPlan: subs, active: activeSubs, expiringSoon, ended, payersEver: payers.size, orders: ordersAll, testOrders, list: subList.slice(0, 200) },
    orders: orderRows.slice(0, 100),
    money, runware, recon, reconModels, plans: planRows,
    ai: {
      todayUsd: costDay(today), todayIdr: costDay(today) * KURS, allUsd: aiAllUsd, allIdr: aiAllUsd * KURS, mediaUsd30: media30, calls30,
      tokIn30, tokOut30, tokCached30,
      byModel: Object.entries(byModel30).map(([k, v]) => ({ k, usd: v, idr: v * KURS })).filter((x) => x.usd !== 0).sort((a, b) => b.usd - a.usd),
      media: { img: img30, vid: vid30, voice: voice30 },
    },
    test: { usdAll: num(allT.cost), usd30: sumDays(30, testDay), idr30: sumDays(30, testDay) * KURS },
    free: {
      users: Math.max(0, total - activeSubs), allUsd: num(all.byPlan?.free), allIdr: num(all.byPlan?.free) * KURS,
      perUserIdr: total - activeSubs > 0 ? (num(all.byPlan?.free) * KURS) / (total - activeSubs) : null,
      // biaya per user gratis yang BENAR: hanya hitung user gratis yang memang chat, per hari aktif (30 hari terakhir)
      usd30: planRows[0].aiUsd30, idr30: planRows[0].ai30, activeDays30: planRows[0].activeDays30,
      perActiveDayUsd: planRows[0].activeDays30 > 0 ? planRows[0].aiUsd30 / planRows[0].activeDays30 : null,
      perActiveDayIdr: planRows[0].activeDays30 > 0 ? planRows[0].ai30 / planRows[0].activeDays30 : null,
      capUsd: 0.09,
    },
    chart, usage, pending, fails, alerts, growth,
  };
  dataCache = { at: Date.now(), v };
  return v;
}

// ── Verifikasi: hitung ulang SEMUANYA dari ledger (satu baris per kejadian) lalu bandingkan dengan ringkasan ──
async function verify() {
  const MAX_PAGES = 25; // 25.000 kejadian per pemeriksaan
  const sums = { prod: 0, test: 0 };
  const idrProd = { v: 0 };
  const byUser: Record<string, { prod: number; test: number }> = {};
  const byModel: Record<string, { n: number; real: number; table: number; nReal: number }> = {};
  const byStatus: Record<string, number> = {};
  const byEnv: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const flags: Record<string, number> = {};
  let events = 0, aborts = 0, truncated = false, first = 0, last = 0;
  let cursor: any = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    let q: any = db.collection('ledger').orderBy('ts').limit(1000);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    if (snap.empty) break;
    for (const d of snap.docs) {
      const x: any = d.data();
      events++;
      if (!first) first = num(x.ts);
      last = num(x.ts);
      byStatus[x.status] = (byStatus[x.status] || 0) + 1;
      byEnv[x.env] = (byEnv[x.env] || 0) + 1;
      bySource[x.costSource] = (bySource[x.costSource] || 0) + 1;
      aborts += num(x.aborts);
      for (const f of String(x.flag || '').split(',').filter(Boolean)) flags[f] = (flags[f] || 0) + 1;
      if (x.status !== 'final') continue;
      const c = num(x.costReal);
      const isProd = x.env === 'production';
      (isProd ? sums : sums).prod += isProd ? c : 0;
      sums.test += isProd ? 0 : c;
      if (isProd) idrProd.v += c * (num(x.kurs) || DEFAULT_KURS);
      const u = (byUser[x.uid] ||= { prod: 0, test: 0 });
      if (isProd) u.prod += c; else u.test += c;
      const m = (byModel[x.model] ||= { n: 0, real: 0, table: 0, nReal: 0 });
      m.n++; m.real += c; if (x.costTable !== undefined) m.table += num(x.costTable); if (x.costSource === 'runware') m.nReal++;
    }
    cursor = snap.docs[snap.docs.length - 1];
    if (snap.size < 1000) break;
    if (i === MAX_PAGES - 1) truncated = true;
  }

  const [allDoc, allT, us] = await Promise.all([db.doc('stats/_all').get(), db.doc('statsTest/_all').get(), readAllDocs('userStats')]);
  const cntProd = num((allDoc.data() as any)?.cost);
  const cntTest = num((allT.data() as any)?.cost);
  const mism: { uid: string; ledger: number; counter: number; kind: string }[] = [];
  const usMap: Record<string, any> = {};
  us.forEach((d: any) => { usMap[d.id] = d.data(); });
  const uids = new Set<string>([...Object.keys(byUser), ...Object.keys(usMap)]);
  for (const uid of uids) {
    const l = byUser[uid] || { prod: 0, test: 0 };
    const c = usMap[uid] || {};
    if (Math.abs(l.prod - num(c.cost)) > 1e-9) mism.push({ uid, ledger: l.prod, counter: num(c.cost), kind: 'produksi' });
    if (Math.abs(l.test - num(c.costTest)) > 1e-9) mism.push({ uid, ledger: l.test, counter: num(c.costTest), kind: 'tes' });
  }
  const users = await loadUsers();
  return {
    at: Date.now(), events, truncated, first, last, byStatus, byEnv, bySource, flags, aborts,
    ledger: { prod: sums.prod, test: sums.test, prodIdr: idrProd.v },
    counter: { prod: cntProd, test: cntTest },
    diff: { prod: sums.prod - cntProd, test: sums.test - cntTest },
    userMismatch: { n: mism.length, rows: mism.slice(0, 10).map((m) => ({ ...m, email: users.emails[m.uid] || m.uid.slice(0, 8) })) },
    byModel: Object.entries(byModel).map(([k, v]) => ({ k, ...v })).sort((a, b) => b.real - a.real),
  };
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
    if (action === 'verify') return res.status(200).json(await verify());

    // Pengaturan: kurs (rupiah per dolar) dan biaya DOKU per transaksi. Berlaku untuk catatan BARU; catatan lama tetap pakai angkanya sendiri.
    if (action === 'setSettings') {
      const patch: Record<string, number> = {};
      if (body?.kurs !== undefined) { const k = Number(body.kurs); if (!(k > 0) || k > 1e6) return res.status(400).json({ error: 'Kurs tidak valid' }); patch.kurs = k; }
      if (body?.dokuFee !== undefined) { const f = Number(body.dokuFee); if (!(f >= 0) || f > 1e6) return res.status(400).json({ error: 'Biaya DOKU tidak valid' }); patch.dokuFee = f; }
      if (!Object.keys(patch).length) return res.status(400).json({ error: 'Tidak ada yang diubah' });
      await db.doc('adminCfg/settings').set(patch, { merge: true });
      dataCache = null;
      return res.status(200).json({ ok: true });
    }

    // Cadangan: isi saldo Runware manual (dipakai hanya kalau API Runware tidak bisa dibaca)
    if (action === 'setBalance') {
      const balance = Number(String(body?.balance ?? '').replace(/[$\s]/g, '').replace(',', '.'));
      if (!Number.isFinite(balance) || balance < 0 || balance > 1e7) return res.status(400).json({ error: 'Angka tidak valid' });
      const all: any = (await db.doc('stats/_all').get()).data() || {};
      const allT: any = (await db.doc('statsTest/_all').get()).data() || {};
      await db.doc('adminCfg/runware').set({ balance, at: Date.now(), totalAtSet: num(all.cost) + num(allT.cost) });
      dataCache = null;
      return res.status(200).json({ ok: true });
    }
    // Daftar user per halaman (dibaca dari ringkasan yang sama dengan "data", jadi ringan). Pencarian, filter, urutan dikerjakan di server.
    if (action === 'users') {
      await buildData();
      const rows: any[] = userRowsCache?.rows || [];
      const now = Date.now();
      const q = String(body?.q || '').trim().toLowerCase().slice(0, 80);
      const filter = String(body?.filter || 'all');
      const sort = String(body?.sort || 'recent');
      const lim = Math.max(1, Math.min(200, Number(body?.limit) || 100));
      const off = Math.max(0, Number(body?.offset) || 0);
      const WEEK = 7 * DAY;
      const pick = (r: any) => {
        if (q && !String(r.e).toLowerCase().includes(q)) return false;
        if (filter === 'active') return r.lu > 0 && now - r.lu <= WEEK;
        if (filter === 'inactive') return r.lu > 0 && now - r.lu > WEEK;
        if (filter === 'never') return !(r.lu > 0 || r.m > 0 || r.u > 0);
        if (filter === 'paid') return r.p !== 'free';
        if (filter === 'free') return r.p === 'free';
        if (filter === 'reporters') return r.r > 0;
        return true;
      };
      const keyOf: Record<string, (r: any) => number> = {
        recent: (r) => Math.max(r.lu, r.l), cost: (r) => r.u, msgs: (r) => r.m, created: (r) => r.c, reports: (r) => r.r, login: (r) => r.l,
      };
      const kf = keyOf[sort] || keyOf.recent;
      const list = rows.filter(pick).sort((a, b) => kf(b) - kf(a));
      return res.status(200).json({ total: list.length, all: rows.length, rows: list.slice(off, off + lim) });
    }
    // Laporan masalah (bug_reports): siapa yang melapor, kapan, status. Foto diambil terpisah (reportImages) supaya ringan.
    if (action === 'reports') {
      const q = await db.collection('bug_reports').orderBy('createdAt', 'desc').limit(300).select('uid', 'email', 'name', 'description', 'status', 'createdAt', 'imageCount').get();
      const rows = q.docs.map((d) => {
        const x: any = d.data();
        return { id: d.id, uid: String(x.uid || ''), email: String(x.email || ''), name: String(x.name || ''), text: String(x.description || '').slice(0, 3000), status: x.status === 'done' ? 'done' : 'pending', at: x?.createdAt?.toMillis ? x.createdAt.toMillis() : 0, images: num(x.imageCount) };
      });
      const meta = await loadReportMeta();
      return res.status(200).json({ rows, who: meta.who, total: meta.total });
    }
    // Penilaian pengguna: kartu "Bagus / Lumayan / Tidak bagus" (pribadi + grup) dan jempol atas/bawah di jawaban AI
    if (action === 'feedback') {
      const users = await loadUsers();
      const ratings: any[] = [];
      try {
        const g = await db.collectionGroup('feedback').limit(5000).get();
        g.docs.forEach((d) => {
          if (d.id !== 'rating' && d.id !== 'rating_group') return;
          const x: any = d.data();
          const uid = d.ref.parent.parent?.id || '';
          ratings.push({ uid, email: users.emails[uid] || uid.slice(0, 8), kind: d.id === 'rating_group' ? 'group' : 'chat', choice: String(x.choice || ''), n: num(x.messages), lang: String(x.lang || ''), at: x?.at?.toMillis ? x.at.toMillis() : 0 });
        });
      } catch (e) { console.error('feedback rating gagal dibaca', e); }
      ratings.sort((a, b) => b.at - a.at);
      const cnt = { chat: { great: 0, okay: 0, poor: 0 } as Record<string, number>, group: { great: 0, okay: 0, poor: 0 } as Record<string, number> };
      for (const r of ratings) if (cnt[r.kind as 'chat' | 'group'][r.choice] !== undefined) cnt[r.kind as 'chat' | 'group'][r.choice]++;
      let up = 0, down = 0; const thumbs: any[] = [];
      try {
        const [u1, d1, last] = await Promise.all([
          db.collection('ai_feedback').where('rating', '==', 'up').count().get(),
          db.collection('ai_feedback').where('rating', '==', 'down').count().get(),
          db.collection('ai_feedback').orderBy('createdAt', 'desc').limit(60).select('email', 'rating', 'contentPreview', 'createdAt').get(),
        ]);
        up = u1.data().count; down = d1.data().count;
        last.docs.forEach((d) => { const x: any = d.data(); thumbs.push({ email: String(x.email || ''), rating: x.rating === 'down' ? 'down' : 'up', text: String(x.contentPreview || '').slice(0, 160), at: x?.createdAt?.toMillis ? x.createdAt.toMillis() : 0 }); });
      } catch (e) { console.error('ai_feedback gagal dibaca', e); }
      return res.status(200).json({ counts: cnt, ratings: ratings.slice(0, 100), thumbs: { up, down, rows: thumbs } });
    }
    if (action === 'reportImages') {
      const id = String(body?.id || '');
      if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'id' });
      const x: any = (await db.doc(`bug_reports/${id}`).get()).data() || {};
      const images = (Array.isArray(x.images) ? x.images : []).filter((i: any) => typeof i === 'string' && i.startsWith('data:image/')).slice(0, 5);
      return res.status(200).json({ images });
    }
    if (action === 'reportStatus') {
      const id = String(body?.id || '');
      if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'id' });
      await db.doc(`bug_reports/${id}`).update({ status: body?.status === 'done' ? 'done' : 'pending' });
      dataCache = null;
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'action' });
  } catch (e) {
    console.error('cy-ops gagal', e);
    return res.status(500).json({ error: 'Server error' });
  }
}
