// api/ai.ts
// Pintu tunggal ke AI. SEMUANYA lewat Runware (berbayar). Kunci AI hanya ada di server (env Vercel), TIDAK pernah dikirim ke browser.
//  • kind "stream"   → jawaban utama chat (butuh TIKET dari api/chat-gate = sudah lolos cek saldo)
//  • kind "generate" → panggilan kecil (intent, narator, pengingat, memori)
//  • kind "news"     → berita GNews (kunci GNews juga hanya di server)
//
// SISTEM SALDO: tiap user punya satu saldo dolar (dokumen wallet/{uid}). Tiap panggilan dipotong sesuai biaya ASLI dari Runware.
// Gambar / video / suara punya batas keras sendiri. Paket, harga model, dan jatah ada di bagian "SALDO" di bawah.
// ⚠️ Bagian SALDO (PLAN, WALLET) harus SAMA dengan api/chat-gate.ts.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { randomUUID } from 'crypto';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

// Lingkungan: 'production' (cylenai.com) atau 'preview' (link tes). Catatan dari link tes dipisah supaya data produksi tetap bersih.
const ENV = process.env.VERCEL_ENV || 'development';
const IS_PROD = ENV === 'production';
const DEFAULT_KURS = 18355; // dipakai kalau kurs belum diatur di dasbor

// ⚙️ PENGATURAN
const SALDO_AKTIF = true;        // false = MODE UKUR: tidak ada batas & tidak ada potongan, biaya asli cuma dicatat di log Vercel ("[biaya]")
const REQUIRE_TICKET = true;     // saklar darurat: false = jawaban chat tidak lagi wajib lolos gerbang (ikut set GATE_ENABLED=false di src/lib/chatGate.ts)
const TICKET_MAX_USES = 40;      // berapa kali satu tiket (= satu pesan) boleh memanggil AI (percobaan ulang, agent, gambar, dll)
const LITE_DAILY_CAP = 400;      // batas panggilan kecil per user per hari
// Nama model lama yang masih dikirim app → dijalankan oleh model Runware di bawah
const TEXT_MODELS = new Set(['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash']);
const IMAGE_MODELS = new Set(['gemini-3.1-flash-image']);
const DEFAULT_TEXT_MODEL = 'google:gemini@3.1-flash-lite'; // Cylen biasa, baca foto / dokumen
const DEFAULT_IMAGE_MODEL = 'runware:400@6';               // gambar baru (paling murah)
const EDIT_IMAGE_MODEL = 'runware:400@6';                  // edit foto yang dikirim user (FLUX juga)

// ══════════════════════════════════════════════════════════════════════
//  SALDO: paket, harga model, wallet
// ══════════════════════════════════════════════════════════════════════
type PlanId = 'free' | 'lite' | 'plus' | 'pro';
const PLAN_RANK: Record<PlanId, number> = { free: 0, lite: 1, plus: 2, pro: 3 };

const TEST_BUDGET = 0.02;                                   // jatah langganan TES (bayar Rp10.000): kecil supaya bisa dihabiskan saat uji
const FREE_CREDIT = 0.09;                                   // kredit gratis, TIAP HARI per akun (dolar, reset 00.00 WIB)
const WEEKLY_BUDGET: Record<string, number> = { lite: 5.52, plus: 8.14, pro: 12.39 }; // batas AI per minggu (dolar)
const MEDIA_DAILY: Record<string, number> = { lite: 0.1076, plus: 0.1666, pro: 0.2204 }; // jatah media per hari (gambar + video), tidak bisa dipakai chat di hari yang sama
const RESERVE_FRACTION = 0.1;                               // 10% terakhir hanya untuk model hemat
const PREMIUM_DAY_FACTOR = 2.5;                             // model non-hemat: maksimal 2,5x rata-rata harian
const DAY_MS = 86400000;
// batas keras gambar / video / suara, semua per hari (termasuk paket gratis)
// dimg = gambar AI di DALAM dokumen (poster, brosur, PPT): jatah terpisah dari gambar biasa, supaya membuat dokumen tidak menghabiskan jatah gambar
const CAPS: Record<PlanId, { img: number; vid: number; voice: number; dimg: number }> = {
  free: { img: 5, vid: 0, voice: 1800, dimg: 6 },
  lite: { img: 10, vid: 2, voice: 10000, dimg: 24 },
  plus: { img: 20, vid: 3, voice: 20000, dimg: 40 },
  pro: { img: 25, vid: 4, voice: 30000, dimg: 60 },
};
const VOICE_PRICE = 0.000004;                               // HeyGen per huruf
const IMAGE_COST: Record<string, number> = { 'runware:400@6': 0.00104 };
const IMAGE_COST_FALLBACK = 0.05;                           // model gambar lain: harga aman (biaya asli dibaca dari Runware lalu disesuaikan)

// Harga per 1 juta token (dolar). cheap = model hemat (boleh memakai 10% saldo terakhir). minPlan = paket paling rendah yang boleh.
interface ModelPrice { inp: number; out: number; cached: number; minPlan: PlanId; cheap: boolean }
const CHAT_PRICES: Record<string, ModelPrice> = {
  'deepseek:v4@flash': { inp: 0.076, out: 0.153, cached: 0.014, minPlan: 'free', cheap: true },
  'openai:gpt@6-luna': { inp: 0.10, out: 0.50, cached: 0.01, minPlan: 'free', cheap: true },
  'anthropic:claude@haiku-5.5': { inp: 0.10, out: 0.50, cached: 0.01, minPlan: 'free', cheap: true },
  'google:gemini@3.1-flash-lite': { inp: 0.25, out: 1.50, cached: 0.25, minPlan: 'free', cheap: true },
  'google:gemma@4-31b': { inp: 0.102, out: 0.297, cached: 0.012, minPlan: 'free', cheap: true },
  'minimax:m3.1@flash': { inp: 0.15, out: 0.60, cached: 0.015, minPlan: 'free', cheap: true },
  'zai:glm@5.3-flash': { inp: 0.15, out: 0.50, cached: 0.03, minPlan: 'free', cheap: true },
  'anthropic:claude@sonnet-5.5': { inp: 2, out: 10, cached: 0.2, minPlan: 'free', cheap: false },
  'xai:grok@4.3': { inp: 1.25, out: 2.5, cached: 0.2, minPlan: 'free', cheap: false },
  'alibaba:qwen@4-max': { inp: 1.5, out: 4.5, cached: 0.075, minPlan: 'free', cheap: false },
  'google:gemini@4-hydrogen': { inp: 1.5, out: 7.5, cached: 0.075, minPlan: 'free', cheap: false },
  'moonshotai:kimi@k3.1-pro': { inp: 2, out: 10, cached: 0.2, minPlan: 'free', cheap: false },
  'anthropic:claude@opus-5.5': { inp: 4, out: 20, cached: 0.2, minPlan: 'lite', cheap: false },
  'google:gemini@4-neon': { inp: 3, out: 15, cached: 0.15, minPlan: 'plus', cheap: false },
  'anthropic:claude@fable-5.2': { inp: 8, out: 40, cached: 0.2, minPlan: 'plus', cheap: false },
  'openai:gpt@6.3-astra': { inp: 8, out: 40, cached: 0.4, minPlan: 'plus', cheap: false },
};

const wibDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const wibDayNum = (ms: number) => Math.floor((ms + 7 * 3600 * 1000) / DAY_MS);

function planInfo(plan: PlanId, period: string, test = false) {
  if (plan === 'free') return { days: 1, budget: FREE_CREDIT, media: 0 };
  const days = period === 'monthly' ? 30 : 7;
  if (test) return { days, budget: TEST_BUDGET, media: 0 };
  return { days, budget: (WEEKLY_BUDGET[plan] / 7) * days, media: MEDIA_DAILY[plan] };
}

interface Sub { plan: PlanId; period: string; exp: number; start: number; test?: boolean }
interface Ctx { uid: string; sub: Sub; fb?: boolean; by?: string } // fb = jatah langganan habis → sedang memakai jatah gratis harian
const effPlan = (ctx: Ctx): PlanId => (ctx.fb ? 'free' : ctx.sub.plan);

// Paket user: langganan aktif & belum habis, kalau tidak → free
async function loadSub(uid: string): Promise<Sub> {
  const out: Sub = { plan: 'free', period: 'weekly', exp: 0, start: 0 };
  try {
    const s = await db.doc(`subscriptions/${uid}`).get();
    const d: any = s.data();
    const e: number = d?.expiresAt?.toMillis ? d.expiresAt.toMillis() : 0;
    if (d?.active && e > Date.now() && ['lite', 'plus', 'pro'].includes(d.planId)) {
      out.plan = d.planId; out.period = d.period === 'monthly' ? 'monthly' : 'weekly'; out.exp = e; out.test = d.test === true;
      const st: number = d?.startedAt?.toMillis ? d.startedAt.toMillis() : 0;
      out.start = st > 0 && st < e ? st : e - (out.period === 'monthly' ? 30 : 7) * DAY_MS; // mulai langganan (dicatat doku-notify)
    }
  } catch (e) { console.error('loadSub gagal', e); }
  return out;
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

// Menyamakan dokumen wallet dengan paket sekarang: ganti paket / bayar lagi → periode baru, saldo penuh. Hari baru → hitungan harian nol.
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

// Hitung sisa saldo chat. Jatah media yang tidak terpakai di hari-hari lalu mengalir ke saldo chat.
function pools(o: any, now: number) {
  const days = Number(o.days) || 1;
  const M = Number(o.media) || 0;
  const C = Math.max(0, Number(o.budget) - M * days);
  const idx = o.plan === 'free' ? 0 : Math.max(0, Math.min(days - 1, wibDayNum(now) - wibDayNum(Number(o.start) || now)));
  const mediaBefore = (Number(o.mediaSpent) || 0) - (Number(o.day?.media) || 0);
  const released = Math.max(0, M * idx - mediaBefore);
  const chatSpent = Math.max(0, (Number(o.spent) || 0) - (Number(o.mediaSpent) || 0));
  return { C, avail: C + released - chatSpent, reserve: C * RESERVE_FRACTION, ceiling: (PREMIUM_DAY_FACTOR * C) / days };
}

const walletRef = (uid: string) => db.doc(`wallet/${uid}`);

async function mutate<T>(ctx: Ctx, fn: (o: any, p: ReturnType<typeof pools>) => T): Promise<T> {
  return db.runTransaction(async (tx) => {
    const ref = walletRef(ctx.uid);
    const s = await tx.get(ref);
    const now = Date.now();
    const o = rollWallet(s.data(), ctx.sub, now);
    if (ctx.fb) {
      const v = freeView(o);
      const out = fn(v, pools(v, now));
      const { tickets: _t, ...rest } = v;
      o.fr = rest;
      tx.set(ref, o);
      return out;
    }
    const out = fn(o, pools(o, now));
    tx.set(ref, o);
    return out;
  });
}

async function readWallet(ctx: Ctx) {
  const s = await walletRef(ctx.uid).get();
  const now = Date.now();
  const o0 = rollWallet(s.data(), ctx.sub, now);
  const o = ctx.fb ? freeView(o0) : o0;
  return { o, p: pools(o, now) };
}

// ══════════════════════════════════════════════════════════════════════
//  PENCATATAN (tanpa pembulatan, tidak boleh hilang)
//  Tiap panggilan AI dicatat di tiga tempat:
//   1) ledger/{id}      satu baris per kejadian (sumber kebenaran, tidak pernah dihapus)
//   2) userStats/{uid}  total seumur hidup per user
//   3) stats/{hari} + stats/_all (produksi) atau statsTest/... (link tes) = ringkasan cepat untuk dasbor
//  Gagal mencatat → dicoba ulang 3x → kalau tetap gagal, jejaknya disimpan di auditFail (tidak hilang diam-diam).
// ══════════════════════════════════════════════════════════════════════
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let err: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { err = e; await wait(150 * (i + 1)); }
  }
  throw err;
}
async function failLog(what: string, info: unknown, e: unknown) {
  console.error('[catat-gagal]', what, String((e as any)?.message || e).slice(0, 200));
  try { await db.collection('auditFail').add({ at: Date.now(), what, env: ENV, info: JSON.stringify(info).slice(0, 4000), err: String((e as any)?.message || e).slice(0, 500) }); } catch { /* terakhir: cukup log */ }
}
let kursCache: { at: number; v: number } | null = null;
async function getKurs(): Promise<number> {
  if (kursCache && Date.now() - kursCache.at < 60000) return kursCache.v;
  let v = DEFAULT_KURS;
  try { const s: any = (await db.doc('adminCfg/settings').get()).data(); if (Number(s?.kurs) > 0) v = Number(s.kurs); } catch { /* pakai bawaan */ }
  kursCache = { at: Date.now(), v };
  return v;
}

// ── AI GRUP: kalau aturan "Kelola AI" grup = 'admin' (bawaan), jatah AI anggota ditagihkan ke PEMBUAT grup.
// Dibaca dari dokumen grup di Firestore (bukan dari klien): pemanggil harus anggota grup. Mengembalikan uid pembuat atau ''.
async function groupPayer(uid: string, gid: string): Promise<string> {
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
const wibHour = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(11, 13);
// Jenis pemakaian chat untuk dasbor: voice > dokumen > agen > pencarian > kode > chat biasa. Hanya membaca isi pesan, tidak menyimpannya.
type Feat = 'chat' | 'code' | 'doc' | 'agent' | 'search' | 'voice';
function featOf(r: any): Feat {
  try {
    const c = classify(r);
    const contents: any[] = Array.isArray(r.contents) ? r.contents : [];
    const lastIdx = contents.map((x) => x?.role).lastIndexOf('user');
    const last = lastIdx >= 0 ? textOfContent(contents[lastIdx]) : '';
    if (c.isVoice) return 'voice';
    if (c.isDoc) return 'doc';
    if (c.isAgent) return 'agent';
    if (last.includes('=== HASIL PENCARIAN WEB')) return 'search';
    if (c.strongCode || c.hasCode) return 'code';
  } catch { /* abaikan, anggap chat biasa */ }
  return 'chat';
}
// Satu penghitung per pemakaian chat (siapa yang MEMAKAI = anggota yang mengetik, bukan pembayar grup). Gagal catat tidak mengganggu user.
async function recordUse(ctx: Ctx, feat: Feat) {
  try {
    const col = IS_PROD ? 'stats' : 'statsTest';
    const sfx = IS_PROD ? '' : 'Test';
    const inc = (n: number) => FieldValue.increment(n);
    const who = (ctx as any).by || ctx.uid;
    const b = db.batch();
    b.set(db.doc(`${col}/${wibDay()}`), { feat: { [feat]: inc(1) }, hours: { [wibHour()]: inc(1) } }, { merge: true });
    b.set(db.doc(`userStats/${who}`), { ['feat' + sfx]: { [feat]: inc(1) }, lastUseAt: Date.now() }, { merge: true });
    await b.commit();
  } catch (e) { console.error('[recordUse]', String((e as any)?.message || e).slice(0, 160)); }
}

type Kind = 'chat' | 'small' | 'img' | 'vid' | 'voice';
const kindOfLabel = (label: string): Kind => (label === 'img' || label === 'vid' || label === 'voice' ? label : label === 'small' ? 'small' : 'chat');

async function recordStat(ctx: Ctx, label: string, cost: number, extra: Record<string, number> = {}, calls = 1) {
  const kind = kindOfLabel(label);
  const k = label.replace(/[^a-zA-Z0-9]+/g, '_');
  const col = IS_PROD ? 'stats' : 'statsTest';
  const sfx = IS_PROD ? '' : 'Test';
  const day = wibDay();
  try {
    await retry(async () => {
      const inc = (n: number) => FieldValue.increment(n);
      const dd: Record<string, unknown> = { cost: inc(cost), calls: inc(calls), byModel: { [k]: inc(cost) }, byModelN: { [k]: inc(calls) }, byPlan: { [effPlan(ctx)]: inc(cost) } };
      const uu: Record<string, unknown> = { ['cost' + sfx]: inc(cost), ['calls' + sfx]: inc(calls), ['byKind' + sfx]: { [kind]: inc(cost) }, ['byModel' + sfx]: { [k]: inc(cost) }, ['byModelN' + sfx]: { [k]: inc(calls) }, plan: ctx.sub.plan, lastAt: Date.now() };
      if (calls > 0 && kind !== 'chat' && kind !== 'small') {
        // pemakaian fitur media + jam pemakaian (WIB), untuk tabel "paling ramai" di dasbor
        dd.feat = { [kind]: inc(calls) };
        dd.hours = { [wibHour()]: inc(calls) };
        uu['feat' + sfx] = { [kind]: inc(calls) };
      }
      for (const [n, v] of Object.entries(extra)) {
        dd[n] = inc(v);
        if (['tokIn', 'tokOut', 'tokCached', 'img', 'vid', 'voice', 'mediaCost'].includes(n)) uu[n + sfx] = inc(v);
      }
      const b = db.batch();
      b.set(db.doc(`${col}/${day}`), dd, { merge: true });
      b.set(db.doc(`${col}/_all`), { cost: inc(cost), byModel: { [k]: inc(cost) }, byPlan: { [effPlan(ctx)]: inc(cost) } }, { merge: true });
      b.set(db.doc(`userStats/${ctx.uid}`), uu, { merge: true });
      await b.commit();
    });
  } catch (e) { await failLog('stat', { uid: ctx.uid, label, cost, extra, calls }, e); }
}

// Satu baris per kejadian. status: pending (dimulai, belum selesai) → final / failed / refunded.
interface LedgerEv {
  status: string; costReal: number | null; costSource: string; costTable: number; charged: number;
  tokIn: number; tokOut: number; tokCached: number; inChars: number; outChars: number; amount: number;
  aborts: number; flag: string; taskId: string; model: string; httpStatus: number; refundedAt: number; mediaPart: number;
}
async function ledgerOpen(ctx: Ctx, kind: Kind, model: string, ev: Partial<LedgerEv> = {}): Promise<string> {
  const ref = db.collection('ledger').doc();
  try {
    const kurs = await getKurs();
    await retry(() => ref.set({ uid: ctx.uid, ts: Date.now(), day: wibDay(), env: ENV, plan: effPlan(ctx), ...(ctx.by ? { by: ctx.by } : {}), kind, model, status: 'pending', costReal: null, costSource: 'pending', charged: 0, kurs, ...ev }));
  } catch (e) { await failLog('ledgerOpen', { uid: ctx.uid, kind, model }, e); }
  return ref.id;
}
async function ledgerSet(evId: string, patch: Partial<LedgerEv>) {
  try { await retry(() => db.doc(`ledger/${evId}`).set({ ...patch, updatedAt: Date.now() }, { merge: true })); }
  catch (e) { await failLog('ledgerSet', { evId, patch }, e); }
}

// Potong saldo chat. premium = model non-hemat (ikut batas harian premium).
// Mengembalikan true kalau saldo user benar-benar terpotong sebesar biaya itu.
async function charge(ctx: Ctx, cost: number, premium: boolean, label: string, extra: Record<string, number> = {}): Promise<boolean> {
  console.log('[biaya]', label, cost, ctx.sub.plan, ENV);
  await recordStat(ctx, label, cost, extra);
  if (!SALDO_AKTIF || !(cost > 0)) return false;
  try {
    await retry(() => mutate(ctx, (o) => {
      o.spent = (Number(o.spent) || 0) + cost;
      if (premium) o.day.premium = (Number(o.day.premium) || 0) + cost;
    }));
    return true;
  } catch (e) { await failLog('charge', { uid: ctx.uid, label, cost }, e); return false; }
}

type Refuse = 'locked' | 'balance' | 'daily' | 'cap' | 'video-locked';
const REFUSE_MSG: Record<Refuse, string> = {
  locked: 'Model ini belum tersedia di paket kamu',
  balance: 'Jatah AI kamu habis',
  daily: 'Jatah model premium hari ini habis',
  cap: 'Batas pemakaian hari ini habis',
  'video-locked': 'Video tersedia mulai paket Lite',
};
const refuse = (res: VercelResponse, err: Refuse) =>
  res.status(429).json({ error: { code: 429, message: REFUSE_MSG[err], status: 'RESOURCE_EXHAUSTED', reason: err } });

// Cek sebelum panggil model chat: paket boleh? saldo cukup? Sekalian tentukan batas panjang jawaban yang masih terjangkau saldo.
// Kalau jatah langganan habis, otomatis pindah ke jatah gratis harian (ctx.fb) dan dicek ulang dengan aturan paket gratis.
async function evalChat(ctx: Ctx, pr: ModelPrice, inChars: number, wantMax: number): Promise<{ ok: boolean; maxTokens?: number; err?: Refuse }> {
  if (PLAN_RANK[effPlan(ctx)] < PLAN_RANK[pr.minPlan]) return { ok: false, err: ctx.fb ? 'balance' : 'locked' };
  const { o, p } = await readWallet(ctx);
  const inCost = (Math.ceil(inChars / 3) * pr.inp) / 1e6;
  const minOut = (1000 * pr.out) / 1e6;
  const usable = pr.cheap ? p.avail : p.avail - p.reserve;
  if (usable < inCost + minOut) return { ok: false, err: 'balance' };
  let room = usable - inCost;
  if (!pr.cheap) {
    const left = p.ceiling - (Number(o.day.premium) || 0) - inCost;
    if (left < minOut) return { ok: false, err: 'daily' };
    room = Math.min(room, left);
  }
  const afford = Math.floor((room / pr.out) * 1e6 * 0.9);
  return { ok: true, maxTokens: Math.max(256, Math.min(wantMax, afford)) };
}
async function checkChat(ctx: Ctx, model: string, inChars: number, wantMax: number): Promise<{ ok: boolean; maxTokens?: number; err?: Refuse }> {
  const pr = CHAT_PRICES[model];
  if (!pr) return { ok: false, err: 'locked' };
  if (!SALDO_AKTIF) return { ok: true, maxTokens: wantMax };
  let r = await evalChat(ctx, pr, inChars, wantMax);
  if (!r.ok && r.err === 'balance' && ctx.sub.plan !== 'free' && !ctx.fb) { ctx.fb = true; r = await evalChat(ctx, pr, inChars, wantMax); }
  return r;
}

// Panggilan kecil (intent, narator, memori): cukup kalau saldo masih ada (kalau habis, coba jatah gratis harian)
async function checkSmall(ctx: Ctx): Promise<boolean> {
  if (!SALDO_AKTIF) return true;
  const { p } = await readWallet(ctx);
  if (p.avail > 0.0003) return true;
  if (ctx.sub.plan !== 'free' && !ctx.fb) { ctx.fb = true; return (await readWallet(ctx)).p.avail > 0.0003; }
  return false;
}

// Biaya ASLI dari Runware selalu dipakai. Hitungan dari tabel harga hanya dipakai kalau Runware tidak mengirim angka biaya,
// dan kejadiannya ditandai (costSource: 'table') supaya kelihatan di dasbor.
interface CostInfo { cost: number; source: 'runware' | 'table'; table: number; tokReal: boolean; tokIn: number; tokOut: number; tokCached: number; flag: string }
function costInfo(model: string, usage: any, inChars: number, outChars: number): CostInfo {
  const pr = CHAT_PRICES[model];
  const ptRaw = Number(usage?.prompt_tokens);
  const ctRaw = Number(usage?.completion_tokens);
  const tokReal = usage?.prompt_tokens !== undefined && Number.isFinite(ptRaw) && usage?.completion_tokens !== undefined && Number.isFinite(ctRaw);
  const tokIn = Number.isFinite(ptRaw) && usage?.prompt_tokens !== undefined ? ptRaw : Math.ceil(inChars / 3);
  const tokOut = Number.isFinite(ctRaw) && usage?.completion_tokens !== undefined ? ctRaw : Math.ceil(outChars / 3);
  const tokCached = Math.min(tokIn, Number(usage?.prompt_tokens_details?.cached_tokens) || 0);
  const table = pr ? ((tokIn - tokCached) * pr.inp + tokCached * pr.cached + tokOut * pr.out) / 1e6 : 0.01;
  const raw = usage?.cost;
  const rep = raw === undefined || raw === null || raw === '' ? NaN : Number(raw);
  const flags: string[] = [];
  if (!tokReal) flags.push('token-perkiraan');
  if (Number.isFinite(rep) && rep >= 0) {
    if (table > 0 && (rep > table * 5 || rep < table * 0.05)) flags.push('jauh-dari-tabel');
    return { cost: rep, source: 'runware', table, tokReal, tokIn, tokOut, tokCached, flag: flags.join(',') };
  }
  flags.push('runware-tidak-kirim-biaya');
  return { cost: table, source: 'table', table, tokReal, tokIn, tokOut, tokCached, flag: flags.join(',') };
}

async function settle(ctx: Ctx, model: string, usage: any, inChars: number, outChars: number, evId: string, aborts = 0) {
  try {
    const i = costInfo(model, usage, inChars, outChars);
    const extra: Record<string, number> = i.tokReal ? { tokIn: i.tokIn, tokOut: i.tokOut, tokCached: i.tokCached } : {};
    const ok = await charge(ctx, i.cost, !CHAT_PRICES[model]?.cheap, model, extra);
    const flag = [i.flag, SALDO_AKTIF && i.cost > 0 && !ok ? 'saldo-gagal-dipotong' : ''].filter(Boolean).join(',');
    await ledgerSet(evId, {
      model, status: 'final', costReal: i.cost, costSource: i.source, costTable: i.table, charged: ok ? i.cost : 0,
      ...(i.tokReal ? { tokIn: i.tokIn, tokOut: i.tokOut, tokCached: i.tokCached } : {}),
      inChars, outChars, ...(aborts > 0 ? { aborts } : {}), ...(flag ? { flag } : {}),
    });
  } catch (e) { await failLog('settle', { uid: ctx.uid, model }, e); }
}

// Gambar / video / suara: cek batas keras + potong saldo SEBELUM dikerjakan. Gagal dikerjakan → dikembalikan (refundMedia).
// Angka awal = harga tabel Runware; begitu Runware mengirim biaya asli, angkanya diganti (applyRealMedia).
type MediaKind = 'img' | 'vid' | 'voice';
interface Reservation { ctr?: string; kind: MediaKind; amount: number; cost: number; rec: number; mediaPart: number; day: string; total: boolean; ev: string }
async function reserveMedia(ctx: Ctx, kind: MediaKind, cost: number, amount: number, model: string, docImg = false): Promise<{ ok: boolean; r?: Reservation; err?: Refuse }> {
  if (!SALDO_AKTIF) {
    const c = kind === 'voice' ? amount * VOICE_PRICE : cost;
    console.log('[biaya]', kind, c, ENV);
    const ev = await ledgerOpen(ctx, kind, model, { status: 'final', costReal: c, costSource: 'table', charged: 0, amount });
    await recordStat(ctx, kind, c, { mediaCost: c, [kind]: amount });
    return { ok: true, r: { kind, amount, cost: 0, rec: c, mediaPart: 0, day: '', total: false, ev } };
  }
  const run = () => mutate(ctx, (o, p) => {
    const ctr = docImg && kind === 'img' ? 'dimg' : kind;   // penghitung jatah: gambar dokumen punya sendiri
    const cap = (CAPS[o.plan as PlanId] as any)[ctr] as number;
    if (cap <= 0) return { ok: false, err: (kind === 'vid' ? (ctx.fb ? 'balance' : 'video-locked') : 'cap') as Refuse };
    const total = false; // semua paket (juga gratis) dihitung per hari
    const c = total ? o.tot : o.day;
    let amt = amount;
    if (kind === 'voice') amt = Math.min(amount, cap - (Number(c.voice) || 0));      // suara: dipotong sesuai sisa jatah
    else if ((Number(c[ctr]) || 0) + amount > cap) return { ok: false, err: 'cap' as Refuse };
    if (kind === 'voice' && amt < 20) return { ok: false, err: 'cap' as Refuse };
    const realCost = kind === 'voice' ? amt * VOICE_PRICE : cost;
    const mediaPart = kind === 'voice' ? 0 : Math.max(0, Math.min(realCost, (Number(o.media) || 0) - (Number(o.day.media) || 0)));
    if (p.avail < realCost - mediaPart) return { ok: false, err: 'balance' as Refuse };
    o.spent = (Number(o.spent) || 0) + realCost;
    o.mediaSpent = (Number(o.mediaSpent) || 0) + mediaPart;
    o.day.media = (Number(o.day.media) || 0) + mediaPart;
    c[ctr] = (Number(c[ctr]) || 0) + amt;
    return { ok: true, r: { ctr, kind, amount: amt, cost: realCost, rec: realCost, mediaPart, day: String(o.day.d), total, ev: '' } as Reservation };
  });
  let res = await run();
  // jatah langganan habis → coba jatah gratis harian (aturan paket gratis: gambar 5/hari, tanpa video)
  if (!res.ok && res.err === 'balance' && ctx.sub.plan !== 'free' && !ctx.fb) { ctx.fb = true; res = await run(); }
  if (res.ok && res.r) {
    res.r.ev = await ledgerOpen(ctx, kind, model, { status: 'final', costReal: res.r.cost, costSource: 'table', charged: res.r.cost, amount: res.r.amount, mediaPart: res.r.mediaPart });
    await recordStat(ctx, kind, res.r.cost, { mediaCost: res.r.cost, [kind]: res.r.amount });
  }
  return res;
}

async function refundMedia(ctx: Ctx, r: Reservation) {
  if (r.ev) await ledgerSet(r.ev, { status: 'refunded', refundedAt: Date.now() });
  if (r.rec > 0) await recordStat(ctx, r.kind, -r.rec, { mediaCost: -r.rec, [r.kind]: -r.amount }, -1);
  if (!SALDO_AKTIF || !(r.cost > 0)) return;
  try {
    await retry(() => mutate(ctx, (o) => {
      o.spent = Math.max(0, (Number(o.spent) || 0) - r.cost);
      o.mediaSpent = Math.max(0, (Number(o.mediaSpent) || 0) - r.mediaPart);
      const c = r.total ? o.tot : o.day;
      if (r.total || o.day.d === r.day) {
        if (!r.total) o.day.media = Math.max(0, (Number(o.day.media) || 0) - r.mediaPart);
        const k = r.ctr || r.kind;
        c[k] = Math.max(0, (Number(c[k]) || 0) - r.amount);
      }
    }));
  } catch (e) { await failLog('refund', { uid: ctx.uid, r }, e); }
}

// Biaya asli media dari Runware (gambar & suara langsung, video saat selesai) menggantikan angka tabel. oldCost = angka yang tadi dicatat.
async function applyRealMedia(ctx: Ctx, evId: string, kind: MediaKind, oldCost: number, real: number, oldMediaPart = 0) {
  const delta = real - oldCost;
  await ledgerSet(evId, { costReal: real, costSource: 'runware', ...(SALDO_AKTIF ? { charged: real } : {}) });
  if (delta === 0) return;
  await recordStat(ctx, kind, delta, { mediaCost: delta }, 0);
  if (!SALDO_AKTIF) return;
  // selisih biaya asli vs angka awal ikut menggeser jatah media harian (bukan cuma total terpakai), supaya pembagian media/chat tetap benar
  let newPart = oldMediaPart;
  try {
    await retry(() => mutate(ctx, (o) => {
      o.spent = Math.max(0, (Number(o.spent) || 0) + delta);
      if (kind === 'voice') return;
      const room = Math.max(0, (Number(o.media) || 0) - (Number(o.day.media) || 0));
      const dm = delta < 0 ? -Math.min(-delta, oldMediaPart) : Math.min(delta, room);
      newPart = oldMediaPart + dm;
      o.mediaSpent = Math.max(0, (Number(o.mediaSpent) || 0) + dm);
      o.day.media = Math.max(0, (Number(o.day.media) || 0) + dm);
    }));
    await ledgerSet(evId, { mediaPart: newPart });
  } catch (e) { await failLog('adjust', { uid: ctx.uid, evId, delta }, e); }
}

// Video selesai: cari kejadiannya lewat taskId lalu pasang biaya asli dari Runware (kalau dikirim).
async function applyRealVideo(ctx: Ctx, taskId: string, real: number) {
  try {
    const q = await db.collection('ledger').where('taskId', '==', taskId).limit(1).get();
    if (q.empty) return;
    const d: any = q.docs[0].data();
    if (d.uid !== ctx.uid || d.costSource === 'runware' || d.status !== 'final') return;
    await applyRealMedia(ctx, q.docs[0].id, 'vid', Number(d.costReal) || 0, real, Number(d.mediaPart) || 0);
  } catch (e) { await failLog('applyRealVideo', { uid: ctx.uid, taskId }, e); }
}

// Tiket jawaban: dibuat api/chat-gate.ts saat pesan lolos cek saldo. Tiap panggilan berat memakai 1 "uses".
async function useTicket(ctx: Ctx, id: string, maxUses = TICKET_MAX_USES): Promise<boolean> {
  if (!REQUIRE_TICKET) return true;
  if (!id) return false;
  try {
    return await mutate(ctx, (o) => {
      const t = o.tickets?.[id];
      if (!t || Number(t.exp) < Date.now() || Number(t.uses) >= maxUses) return false;
      t.uses = Number(t.uses) + 1;
      return true;
    });
  } catch (e) {
    console.error('useTicket gagal', e);
    return false;
  }
}

// ══════════════════════════════════════════════════════════════════════
//  MODEL & MEDIA
// ══════════════════════════════════════════════════════════════════════
const RUNWARE_URL = 'https://api.runware.ai/v1/chat/completions';
const RUNWARE_MAX_TOKENS = 8192;          // batas panjang jawaban obrolan biasa (pengaman biaya)
const RUNWARE_BIG_TOKENS = 16384;         // kode panjang / rumit
const RUNWARE_DOC_TOKENS = 20000;         // dokumen desain (PPT / PDF) butuh banyak teks. Tetap dibatasi kemampuan saldo (evalChat)
const RUNWARE_MAX_INPUT_CHARS = 150000;  // batas total teks ke AI (±40 ribu token), pengaman biaya
const RUNWARE_CHAT_MODELS = new Set(Object.keys(CHAT_PRICES));

// Model gambar / video / suara Runware (nama lama tetap diterima dari app; SEMUA video dijalankan oleh Seedance)
const SEEDANCE = 'bytedance:2@2'; // Seedance 1.0 Pro Fast
const MEDIA_MODELS: Record<string, { kind: 'image' | 'video' | 'voice'; params?: Record<string, unknown> }> = {
  'runware:400@6': { kind: 'image' },
  'rundiffusion:300@100': { kind: 'image' },
  'klingai:kling-image@3': { kind: 'image' },
  'google:gemini-nano-banana@3': { kind: 'image' },
  [SEEDANCE]: { kind: 'video', params: { duration: 5 } }, // video dibuat pendek (5 detik) supaya biayanya terkendali
  'prunaai:p-video@2-pro': { kind: 'video' },
  'xai:grok-imagine@video-1.5-lite': { kind: 'video' },
  'google:gemini@omni-flash-1.2': { kind: 'video' },
  'heygen:voice@1.0-turbo': { kind: 'voice' },
};
// Suara HeyGen untuk mode Voice. Urutannya = urutan pilihan suara di aplikasi.
const VOICE_IDS = [
  '41f17b4ebd334ac99a91c2aada5f86d7', 'fca00394b42949c2a939acd456e3291f', '69a83c97b51a4bb5a3d0fb0ce1699431', '3195f3da04c94984a0a77a4b757c8119',
  '5f9c155f4108437f970c308c95b06e11', '6ab7f456be114a109f8c8006567f638c', '826be797681d4b1a92042b54b3c75c64', '9b71011176ac49ee8d0936c36566d665',
  '660022d4c7ff428cbb5787685e8df571', 'f415c3cd23db47c1b4fe834387d26449', '7e48c8d406b04a8089c5eb3cd057cb2e', 'd322a996ccc54505a170d5f9db7fd7dd',
  '049413e41c334753984c294d694afb5c', '880609d7e76e4360ba44e65f0774d4e6', 'aa9746e325ff46d482a54fe5bc87890f', '83548de556df48ba8c09c42a57c51d85',
  '48476d5a314943149b9522fb666b128a', '7bb4df56d7714d33bb88ed1dde8128f6', '75300849b571414c8d62693289cb6509', '8be9884ebd16499fbe0efb274e769ed5',
  '95fae2bb58b647c58ea32e6667f86b0e', 'a6752292cd204ac4a80a25fb575b1327', 'f43e55ae9fb540c6b62e23081c951748', '742d54da82fb46a8be11480d9ec6e3c3',
];
const VOICE_MAX_CHARS = 2000;                        // maksimal huruf sekali bicara
const MEDIA_PER_TICKET = 3;                          // maksimal hasil media per satu pesan
// Ukuran video Seedance 480p per rasio (sesuai dokumentasi Runware). Rasio lain dialihkan ke yang terdekat.
const VIDEO_SIZES: Record<string, [number, number]> = {
  '16/9': [864, 480], '9/16': [480, 864], '4/3': [736, 544], '3/4': [544, 736], '1/1': [640, 640],
};
const VIDEO_ALIAS: Record<string, string> = { '3/2': '4/3', '2/3': '3/4', '21/9': '16/9' };
const videoRatio = (ar: string) => (VIDEO_SIZES[ar] ? ar : VIDEO_ALIAS[ar] || '16/9');
// biaya video 5 detik (dolar per detik: 4:3 dan 3:4 = 0,00938; 1:1 = 0,0096; lainnya 0,00972)
const videoCost = (ar: string) => 5 * ({ '4/3': 0.00938, '3/4': 0.00938, '1/1': 0.0096 } as Record<string, number>)[videoRatio(ar)] || 5 * 0.00972;

function statusOf(e: any): number {
  const s = e?.status ?? e?.code;
  if (typeof s === 'number' && s >= 100 && s < 600) return s;
  const m = /"code"\s*:\s*(\d{3})/.exec(String(e?.message || ''));
  return m ? Number(m[1]) : 500;
}
function msgOf(e: any): string {
  const raw = String(e?.message || 'Upstream error');
  const i = raw.indexOf('{');
  if (i !== -1) {
    try { const j = JSON.parse(raw.slice(i)); if (j?.error?.message) return String(j.error.message).slice(0, 300); } catch { /* bukan JSON */ }
  }
  return raw.slice(0, 300);
}
function fail(res: VercelResponse, e: any) {
  const st = statusOf(e);
  console.error('ai error', st, String(e?.message || '').slice(0, 300));
  // detail soal kunci tidak dibocorkan ke browser
  const message = st === 401 || st === 403 ? 'permission_denied' : (String(e?.message) === 'NO_KEYS' ? 'NO_API_KEY' : msgOf(e));
  return res.status(st >= 400 && st < 600 ? st : 500).json({ error: { code: st, message, status: 'ERR' } });
}

// Batas panggilan kecil per hari (dicatat di dokumen terpisah liteQuota/{uid}, hanya server yang bisa menulis)
async function useLite(uid: string, coll = 'liteQuota', cap = LITE_DAILY_CAP): Promise<boolean> {
  const ref = db.doc(`${coll}/${uid}`);
  const day = wibDay();
  try {
    const s = await ref.get();
    const d: any = s.data();
    const n = d && d.day === day ? Number(d.n) || 0 : 0;
    if (n >= cap) return false;
    await ref.set({ day, n: n + 1 });
    return true;
  } catch (e) {
    console.error('useLite gagal', e);
    return false;
  }
}

// Format kiriman app (gaya Gemini) → format Runware (gaya OpenAI). Hanya teks.
function toRunwareMessages(r: any): { role: string; content: string }[] | null {
  const textOf = (parts: any[]): string | null => {
    if (parts.some((p) => typeof p?.text !== 'string')) return null; // ada foto / berkas: jalur ini belum mendukung
    return parts.map((p) => p.text).join('\n');
  };
  const out: { role: string; content: string }[] = [];
  const sys = r.config?.systemInstruction;
  if (typeof sys === 'string' && sys) out.push({ role: 'system', content: sys });
  const contents = Array.isArray(r.contents) ? r.contents : [];
  for (const c of contents) {
    const text = textOf(Array.isArray(c?.parts) ? c.parts : []);
    if (text === null) return null;
    if (text) out.push({ role: c.role === 'model' ? 'assistant' : 'user', content: text });
  }
  return out;
}
const charsOf = (msgs: { content: string }[] | null) => Math.min(RUNWARE_MAX_INPUT_CHARS, (msgs || []).reduce((n, m) => n + m.content.length, 0));

const packText = (text: string) => ({ text, candidates: [{ content: { parts: [{ text }] } }] });

// ── ROUTER "Cylen": memilih model termurah yang masih cocok dengan jenis pesan ──
const M_CHEAP = 'deepseek:v4@flash';                 // paling murah: obrolan, berita, kode ringan
const M_CODE = 'anthropic:claude@haiku-5.5';          // kode panjang / rumit, dokumen
const M_BACKUP = 'google:gemini@3.1-flash-lite';      // cadangan
// DOKUMEN (PPT / PDF / Word / Excel): selalu model lebih murah dari Haiku, apa pun model yang dipilih user.
const M_DOC = 'deepseek:v4@flash';
const M_DOC2 = 'openai:gpt@6-luna';
const FIRST_TOKEN_MS = 15000;                         // model murah belum menjawab dalam 15 detik → pindah ke cadangan

const textOfContent = (c: any) => (Array.isArray(c?.parts) ? c.parts : []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('\n');
const CODE_SIGNS = /```|<\/?(html|body|div|span|script|style|head|section|button|input|form|table|ul|li|a|img)\b|\b(import|export)\s.+\sfrom\s|\bexport\s+(default|const|function)\b|\bfunction\s+\w+\s*\(|=>\s*\{|\binterface\s+\w+|\buse(State|Effect|Ref)\b|\bdef\s+\w+\(|\bclass\s+\w+/;
const CODE_WORDS = /\b(kode|code|coding|script|bug|error|eror|fungsi|function|komponen|component|html|css|tsx?|jsx?|python|sql|api|refactor|debug|program|website|web|aplikasi|app)\b/i;
const HEAVY_WORDS = /\b(arsitektur|architecture|refactor|optimasi|optimize|algoritma|algorithm|full ?stack|aplikasi lengkap|website lengkap|sistem lengkap|buat(kan|in)? (aplikasi|website|game|sistem)|migrasi|security|keamanan)\b/i;

// Membaca jenis permintaan dari isi pesan (tanpa acak, jadi satu chat tidak ganti-ganti model).
function classify(r: any) {
  const contents: any[] = Array.isArray(r.contents) ? r.contents : [];
  const lastIdx = contents.map((c) => c?.role).lastIndexOf('user');
  const last = lastIdx >= 0 ? textOfContent(contents[lastIdx]) : '';
  // buang aturan sistem yang ditempel app di belakang pesan user
  const cut = last.search(/\n\n\[(INSTRUKSI SISTEM|ATURAN TAMPILAN|PENTING|AKSI AGENT|HASIL AKSI|INSTRUKSI PROJECT)/);
  const userText = cut > 0 ? last.slice(0, cut) : last;
  const isDoc = /ini permintaan dokumen|\[GENERATE_(?!IMAGE)[A-Z_]+/.test(last);
  const isAgent = /\[(AKSI AGENT|HASIL AKSI)/.test(last);
  const codeBlocks = (userText.match(/```/g) || []).length / 2;
  const hasCode = CODE_SIGNS.test(userText);
  const bigCode = hasCode && (userText.length > 1800 || codeBlocks >= 2);
  const heavyAsk = HEAVY_WORDS.test(userText) && (CODE_WORDS.test(userText) || hasCode);
  const recentBigCode = contents.slice(Math.max(0, lastIdx - 5), lastIdx).some((c) => { const t = textOfContent(c); return t.length > 1500 && /```/.test(t); });
  const strongCode = bigCode || heavyAsk || (recentBigCode && (hasCode || CODE_WORDS.test(userText)));
  // sapaan / ucapan singkat: jawaban pendek, tanpa "mikir" → hemat token
  const greet = !hasCode && !isDoc && !isAgent && userText.trim().length <= 40
    && /^(hai|halo|hallo|hi|hello|hey|p|oi|woi|tes|test|assalamu'?alaikum|selamat (pagi|siang|sore|malam)|makasih|terima ?kasih|thanks?|ok|oke|sip|yoi|mantap|siap|sama[- ]sama)(\s+(cylen|kak|bro|sis|ya+|dong|deh|nih|banget|gan|min|semua|pagi|siang|sore|malam|apa kabar))*[\s!.,?]*$/i.test(userText.trim());
  // mode suara (Live Voice): jawaban pendek untuk diucapkan → selalu model hemat, apa pun model pilihan user
  const isVoice = /Bicaralah natural seperti ngobrol langsung|Jawab natural seperti ngobrol, tanpa markdown berat/.test(last);
  return { isDoc, isAgent, hasCode, strongCode, greet, isVoice };
}
// model "paling berat" (Opus, Fable, Astra, Neon): tidak dipakai untuk membuat dokumen dan langkah agen, dialihkan ke model lain
const isHeavyModel = (m: string) => (CHAT_PRICES[m]?.out || 0) >= 15;
const GREET_TOKENS = 400;
const VOICE_REPLY_TOKENS = 700;   // jawaban suara: 1-4 kalimat
const isDocAsk = (r: any) => classify(r).isDoc;
// Obrolan biasa (bukan dokumen / agen / kode): mikir minimal supaya jawaban langsung keluar, lebih cepat untuk semua paket
const fastChat = (r: any) => { const c = classify(r); return c.greet || c.isVoice || (!c.isDoc && !c.isAgent && !c.hasCode); };

// Dokumen → model murah khusus dokumen (jawaban panjang). Agen & kode panjang/rumit → Claude Haiku (lebih teliti).
// Obrolan / berita / pencarian / kode ringan → DeepSeek. Kalau 6 pesan terakhir masih berisi kode panjang, tetap di model kode.
function cylenRoute(r: any): { chain: string[]; maxTokens: number } {
  const c = classify(r);
  if (c.isDoc) return { chain: [M_DOC, M_DOC2, M_BACKUP], maxTokens: RUNWARE_DOC_TOKENS };
  if (c.isVoice) return { chain: [M_CHEAP, M_CODE, M_BACKUP], maxTokens: VOICE_REPLY_TOKENS };
  if (c.strongCode) return { chain: [M_CODE, M_BACKUP, M_CHEAP], maxTokens: RUNWARE_BIG_TOKENS };
  if (c.isAgent) return { chain: [M_CODE, M_CHEAP, M_BACKUP], maxTokens: RUNWARE_MAX_TOKENS };
  if (c.greet) return { chain: [M_CHEAP, M_CODE, M_BACKUP], maxTokens: GREET_TOKENS };
  return { chain: [M_CHEAP, M_CODE, M_BACKUP], maxTokens: c.hasCode ? RUNWARE_MAX_TOKENS : 3000 };
}

async function runwareReply(res: VercelResponse, ctx: Ctx, r: any, headers: Record<string, string>, fallbacks: string[] = [], maxTokens = RUNWARE_MAX_TOKENS, light = false) {
  const key = (process.env.RUNWARE_API_KEY_CYLENAI || '').trim();
  if (!key) return res.status(500).json({ error: { code: 500, message: 'NO_API_KEY', status: 'ERR' } });

  const messages = toRunwareMessages(r);
  if (!messages) return res.status(400).json({ error: { code: 400, message: 'attachment-not-supported', status: 'ERR' } });
  // terlalu panjang: yang dibuang adalah RIWAYAT PALING LAMA (bukan isi pesan user). Pesan terakhir user tetap utuh.
  const sum = () => messages.reduce((n, m) => n + m.content.length, 0);
  while (sum() > RUNWARE_MAX_INPUT_CHARS) {
    const idx = messages.findIndex((m) => m.role !== 'system');
    if (idx === -1 || idx >= messages.length - 1) break;      // tinggal pesan terakhir
    messages.splice(idx, 1);
    // riwayat harus dimulai dari pesan user
    while (messages.length > 1) {
      const j = messages.findIndex((m) => m.role !== 'system');
      if (j !== -1 && j < messages.length - 1 && messages[j].role === 'assistant') messages.splice(j, 1); else break;
    }
  }
  // pesan terakhir saja sudah melebihi batas (sangat jarang): terpaksa dipotong di tengah, tapi batasnya jauh di atas pesan biasa
  const over = sum() - RUNWARE_MAX_INPUT_CHARS;
  if (over > 0) {
    const last = messages[messages.length - 1];
    const keep = Math.max(2000, last.content.length - over);
    const half = Math.floor(keep / 2);
    last.content = last.content.slice(0, half) + '\n…(bagian tengah dipotong karena terlalu panjang)…\n' + last.content.slice(-half);
  }
  const inChars = charsOf(messages);
  // catat dulu bahwa panggilan dimulai (kalau fungsi mati di tengah jalan, jejaknya tetap ada sebagai "pending")
  const evId = await ledgerOpen(ctx, 'chat', String(r.model), { inChars });
  void recordUse(ctx, featOf(r)); // dasbor: fitur + jam pemakaian (tanpa menunggu, tidak memperlambat jawaban)
  let aborts = 0;

  const tries = [String(r.model), ...fallbacks.filter((m) => m !== r.model)];
  let lastStatus = 502;
  for (let i = 0; i < tries.length; i++) {
    const model = tries[i];
    const isLast = i === tries.length - 1;
    const ac = new AbortController();
    // percobaan awal: kalau belum ada teks jawaban dalam 15 detik, batalkan dan pakai model cadangan
    const timer = setTimeout(() => ac.abort(), isLast ? 120000 : FIRST_TOKEN_MS);
    // "mikir" dikecilkan supaya cepat & hemat; include_usage = Runware mengirim token + biaya asli di akhir jawaban.
    // Kalau model menolak parameternya, ulangi tanpa parameter itu.
    const call = (extra: Record<string, unknown>) => fetch(RUNWARE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, max_tokens: maxTokens, ...extra }),
      signal: ac.signal,
    });
    let started = false;
    let usage: any = null;
    let outChars = 0;
    try {
      const SO = { include_usage: true };
      let up = await call({ reasoning_effort: light ? 'minimal' : 'low', stream_options: SO });
      if (light && (up.status === 400 || up.status === 422)) up = await call({ reasoning_effort: 'low', stream_options: SO });
      if (up.status === 400 || up.status === 422) up = await call({ stream_options: SO });
      if (up.status === 400 || up.status === 422) up = await call({});
      if (!up.ok || !up.body) {
        lastStatus = up.status === 402 ? 429 : up.status >= 400 ? up.status : 502; // 402 = saldo habis
        console.error('runware error', up.status, model, (await up.text().catch(() => '')).slice(0, 300));
        clearTimeout(timer);
        if (!isLast && lastStatus !== 429 && lastStatus !== 401 && lastStatus !== 403) continue;
        const message = lastStatus === 401 || lastStatus === 403 ? 'permission_denied' : lastStatus === 429 ? 'limit' : 'runware-failed';
        await ledgerSet(evId, { model, status: 'failed', costReal: 0, costSource: 'runware', charged: 0, httpStatus: lastStatus, ...(aborts > 0 ? { aborts } : {}) });
        return res.status(lastStatus).json({ error: { code: lastStatus, message, status: 'ERR' } });
      }
      const reader = up.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let json: any;
          try { json = JSON.parse(data); } catch { continue; }
          if (json?.error) throw new Error(String(json.error.message || 'runware-failed'));
          if (json?.usage) usage = json.usage;
          const piece = json?.choices?.[0]?.delta?.content;
          if (typeof piece !== 'string' || !piece) continue;
          outChars += piece.length;
          if (!started) { started = true; clearTimeout(timer); res.writeHead(200, headers); }
          res.write(JSON.stringify(packText(piece)) + '\n');
        }
      }
      clearTimeout(timer);
      if (started) { await settle(ctx, model, usage, inChars, outChars, evId, aborts); return res.end(); }
      if (!isLast) continue; // jawaban kosong: coba model berikutnya
      await ledgerSet(evId, { model, status: 'failed', costReal: 0, costSource: 'runware', charged: 0, flag: 'jawaban-kosong', ...(aborts > 0 ? { aborts } : {}) });
      res.writeHead(200, headers); // kosong di percobaan terakhir: app akan mencoba ulang
      return res.end();
    } catch (e: any) {
      clearTimeout(timer);
      console.error('runware stream putus', model, String(e?.message || '').slice(0, 300));
      if (started) {
        await settle(ctx, model, usage, inChars, outChars, evId, aborts);
        res.write(JSON.stringify({ error: { code: 502, message: 'runware-failed' } }) + '\n');
        return res.end();
      }
      aborts++; // dibatalkan / putus sebelum ada teks: Runware mungkin tetap menagih, jadi dihitung supaya terlihat di dasbor
      if (!isLast) continue;
      await ledgerSet(evId, { model, status: 'failed', costReal: 0, costSource: 'runware', charged: 0, httpStatus: 502, aborts });
      return res.status(502).json({ error: { code: 502, message: 'runware-failed', status: 'ERR' } });
    }
  }
}

async function runwareTask(task: Record<string, unknown>): Promise<any> {
  const key = (process.env.RUNWARE_API_KEY_CYLENAI || '').trim();
  if (!key) throw Object.assign(new Error('NO_KEYS'), { status: 500 });
  const up = await fetch('https://api.runware.ai/v1', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([task]),
  });
  const json: any = await up.json().catch(() => ({}));
  const err = json?.errors?.[0] || (up.ok ? null : { message: `http ${up.status}` });
  if (err) throw Object.assign(new Error(String(err.message || err.code || 'runware-failed').slice(0, 200)), { status: up.status >= 400 ? up.status : 502 });
  return json?.data?.[0] || {};
}

// ── Video disalin ke Firestore (Runware menghapus file hasil setelah 7 hari) ──
const VIDEO_CHUNK = 900_000;        // dipakai juga oleh serveVideo di bawah
const VIDEO_MAX_BYTES = 24_000_000;
async function persistVideo(id: string, url: string): Promise<string> {
  const out = `${(process.env.APP_URL || 'https://www.cylenai.com').replace(/\/+$/, '')}/api/video?id=${encodeURIComponent(id)}`;
  try {
    const meta = db.doc(`videoStore/${id}`);
    if ((await meta.get()).exists) return out;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 30000);
    const r = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return url;
    if (Number(r.headers.get('content-length') || 0) > VIDEO_MAX_BYTES) return url;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > VIDEO_MAX_BYTES) return url;
    const n = Math.ceil(buf.length / VIDEO_CHUNK);
    await Promise.all(Array.from({ length: n }, (_, i) => db.doc(`videoStore/${id}/parts/${i}`).set({ b: buf.subarray(i * VIDEO_CHUNK, (i + 1) * VIDEO_CHUNK) })));
    await meta.set({ size: buf.length, n, type: r.headers.get('content-type') || 'video/mp4', at: Date.now() });   // terakhir: video baru "ada" kalau semua bagian sudah masuk
    return out;
  } catch (e) {
    console.error('[video] gagal menyimpan, pakai link Runware', String((e as any)?.message || e).slice(0, 120));
    return url;   // gagal menyalin: tetap putar dari link Runware (berlaku 7 hari)
  }
}

async function runwareMedia(model: string, prompt: string, pollId: string, ar = '', speechChars = VOICE_MAX_CHARS) {
  const m = MEDIA_MODELS[model];
  if (pollId) {
    const d = await runwareTask({ taskType: 'getResponse', taskUUID: pollId });
    if (d.videoURL) return { status: 'done', url: await persistVideo(pollId, String(d.videoURL)), cost: Number(d.cost) };
    if (d.status === 'error') throw new Error('video-failed');
    return { status: 'processing', id: pollId };
  }
  const taskUUID = randomUUID();
  const base = { taskUUID, model };
  if (m.kind === 'image') {
    const d = await runwareTask({ ...base, taskType: 'imageInference', positivePrompt: prompt.slice(0, 2000), width: 1024, height: 1024, numberResults: 1, outputType: 'URL', includeCost: true });
    return { status: 'done', url: d.imageURL, cost: Number(d.cost) };
  }
  if (m.kind === 'voice') {
    const t = /^cylen-tts:(\d{1,2}):([\s\S]+)$/.exec(prompt); // format dari src/lib/aiVoice.ts
    const speech = { text: (t ? t[2] : prompt).slice(0, Math.min(VOICE_MAX_CHARS, speechChars)), voice: VOICE_IDS[(t ? Number(t[1]) : 0) % VOICE_IDS.length] };
    const d = await runwareTask({ ...base, taskType: 'audioInference', speech, outputType: 'URL', includeCost: true });
    return { status: 'done', url: d.audioURL, cost: Number(d.cost) };
  }
  const [w, h] = VIDEO_SIZES[videoRatio(ar)];
  await runwareTask({ ...base, ...m.params, width: w, height: h, taskType: 'videoInference', positivePrompt: prompt.slice(0, 2000), deliveryMethod: 'async', includeCost: true });
  return { status: 'processing', id: taskUUID };
}

const systemOf = (c: any): string => {
  const s = c?.systemInstruction;
  if (typeof s === 'string') return s;
  return Array.isArray(s?.parts) ? s.parts.map((p: any) => p?.text || '').join('\n') : '';
};

// Cylen biasa + foto / dokumen: semuanya Gemini 3.1 Flash Lite BERBAYAR di Runware
// Pencarian TIDAK lewat Runware: app sudah punya mesin pencarian sendiri dan menempelkan hasilnya ke pesan.
async function defaultText(ctx: Ctx, r: any) {
  const contents = Array.isArray(r.contents) ? r.contents : [{ role: 'user', parts: [{ text: String(r.contents) }] }];
  const messages: { role: string; content: string }[] = [];
  const inputs: Record<string, string[]> = {};
  for (const c of contents) {
    const parts: any[] = Array.isArray(c?.parts) ? c.parts : c?.parts ? [c.parts] : [];
    let text = parts.map((p) => p?.text || '').filter(Boolean).join('\n');
    for (const p of parts) {
      if (!p?.inlineData?.data) continue;
      const mime = String(p.inlineData.mimeType || 'image/jpeg');
      const kind = mime.startsWith('image/') ? 'images' : mime.startsWith('audio/') ? 'audios' : mime.startsWith('video/') ? 'videos' : 'documents';
      (inputs[kind] ||= []).push(`data:${mime};base64,${p.inlineData.data}`);
      if (!text) text = 'Lihat lampiran.';
    }
    if (text) messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: text });
  }
  if (messages[messages.length - 1]?.role !== 'user') messages.push({ role: 'user', content: 'Lanjutkan.' });

  let system = systemOf(r.config);
  const wantsJson = r.config?.responseMimeType === 'application/json';
  if (wantsJson) system += '\n\nBalas HANYA dengan JSON yang valid, tanpa teks lain dan tanpa pagar kode.';

  // catat dulu bahwa panggilan dimulai; kalau putus di tengah, jejaknya tetap ada sebagai "pending" di dasbor
  const preChars = messages.reduce((n, m) => n + m.content.length, 0) + system.length;
  const evId = await ledgerOpen(ctx, 'small', DEFAULT_TEXT_MODEL, { inChars: preChars });
  let d: any;
  try {
   d = await runwareTask({
    taskType: 'textInference',
    taskUUID: randomUUID(),
    model: DEFAULT_TEXT_MODEL,
    messages,
    ...(Object.keys(inputs).length ? { inputs } : {}),
    settings: {
      ...(system ? { systemPrompt: system.slice(0, 200000) } : {}),
      maxTokens: isDocAsk(r) ? 16384 : Math.min(Number(r.config?.maxOutputTokens) || 4096, 16384),
      thinkingLevel: r.config?.thinkingConfig ? 'medium' : 'low',
    },
    deliveryMethod: 'sync',
    includeCost: true,
   });
  } catch (e) {
    await ledgerSet(evId, { status: 'failed', costReal: 0, costSource: 'runware', charged: 0, flag: 'gagal-sebelum-jawaban' });
    throw e;
  }
  let text = String(d.text || '');
  if (wantsJson) text = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  const inChars = messages.reduce((n, m) => n + m.content.length, 0) + system.length;
  const rep = d.cost === undefined || d.cost === null || d.cost === '' ? NaN : Number(d.cost);
  const real = Number.isFinite(rep) && rep >= 0;
  const i = costInfo(DEFAULT_TEXT_MODEL, null, inChars, text.length);
  const cost = real ? rep : i.table;
  const ok = await charge(ctx, cost, false, 'small');
  await ledgerSet(evId, {
    model: DEFAULT_TEXT_MODEL, status: 'final', costReal: cost, costSource: real ? 'runware' : 'table', costTable: i.table, charged: ok ? cost : 0,
    inChars, outChars: text.length, ...(real ? {} : { flag: 'runware-tidak-kirim-biaya' }),
  });
  return packText(text);
}

async function defaultImage(ctx: Ctx, r: any, docImg = false) {
  const list = Array.isArray(r.contents) ? r.contents : [r.contents];
  const parts: any[] = list.flatMap((c: any) => (typeof c === 'string' ? [{ text: c }] : Array.isArray(c?.parts) ? c.parts : []));
  const prompt = parts.map((p) => p?.text || '').filter(Boolean).join('\n').slice(0, 2000);
  const refs = parts.filter((p) => p?.inlineData?.data).map((p) => `data:${p.inlineData.mimeType || 'image/jpeg'};base64,${p.inlineData.data}`);
  const model = refs.length ? EDIT_IMAGE_MODEL : DEFAULT_IMAGE_MODEL;
  const est = IMAGE_COST[model] ?? IMAGE_COST_FALLBACK;
  const rs = await reserveMedia(ctx, 'img', est, 1, model, docImg && !refs.length);
  if (!rs.ok) throw Object.assign(new Error(rs.err), { refuse: rs.err });
  try {
    const d = await runwareTask({
      taskType: 'imageInference',
      taskUUID: randomUUID(),
      model,
      positivePrompt: prompt || 'gambar',
      ...(refs.length ? { inputs: { referenceImages: refs.slice(0, 3) } } : {}),
      width: 1024, height: 1024, numberResults: 1, outputType: 'base64Data', outputFormat: 'JPG', includeCost: true,
    });
    const rep = d.cost === undefined || d.cost === null || d.cost === '' ? NaN : Number(d.cost);
    if (Number.isFinite(rep) && rep >= 0) await applyRealMedia(ctx, rs.r.ev, 'img', rs.r.rec, rep, rs.r.mediaPart);
    return { text: '', candidates: [{ content: { parts: [{ inlineData: { data: d.imageBase64Data, mimeType: 'image/jpeg' } }] } }] };
  } catch (e) {
    await refundMedia(ctx, rs.r);
    throw e;
  }
}

const MAX_PIECE = 3_000_000;    // satu balasan video maksimal ±3 MB (batas respons Vercel 4,5 MB)
async function serveVideo(req: VercelRequest, res: VercelResponse) {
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

    const CHUNK = VIDEO_CHUNK;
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


export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (String(req.query?.vid || '') === '1') return serveVideo(req, res);   // /api/video?id=… (dialihkan lewat vercel.json, supaya tidak menambah jumlah fungsi)
  if (req.method !== 'POST') return res.status(405).json({ error: { code: 405, message: 'method', status: 'ERR' } });

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: { code: 401, message: 'auth', status: 'ERR' } });
  let uid = '';
  try { uid = (await getAuth().verifyIdToken(token)).uid; }
  catch { return res.status(401).json({ error: { code: 401, message: 'auth', status: 'ERR' } }); }

  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const kind = body?.kind;

  // ── MUAT RIWAYAT CHAT lewat server (cadangan kalau pembacaan langsung dari HP gagal / kosong). Hanya BACA, tidak mengubah apa pun. ──
  if (kind === 'loadchats') {
    try {
      const snap = await db.collection(`users/${uid}/chats`).get();
      const all: any[] = [];
      snap.forEach(d => { const v: any = d.data(); if (v && Array.isArray(v.messages) && v.messages.length > 0 && v.id) all.push(v); });
      all.sort((a, b) => Number(b.id) - Number(a.id));
      let off = Math.max(0, Number(body?.offset) || 0), size = 0, i = off;
      const out: any[] = [];
      while (i < all.length) {
        const len = JSON.stringify(all[i]).length;
        if (out.length > 0 && size + len > 3_600_000) break;
        out.push(all[i]); size += len; i++;
        if (size > 3_600_000) break;
      }
      return res.status(200).json({ chats: out, next: i < all.length ? i : null, total: all.length });
    } catch (e: any) {
      return res.status(500).json({ error: { code: 500, message: 'loadchats', status: 'ERR' } });
    }
  }

  // ── BERITA ──
  if (kind === 'news') {
    if (!(await useLite(uid))) return res.status(429).json({ error: { code: 429, message: 'limit', status: 'ERR' } });
    const key = process.env.GNEWS_API_KEY || process.env.VITE_GNEWS_API_KEY || '';
    if (!key) return res.status(500).json({ error: { code: 500, message: 'NO_NEWS_KEY', status: 'ERR' } });
    try {
      const q = String(body?.query || 'terkini').slice(0, 120);
      const r = await fetch(`https://gnews.io/api/v4/search?q=${encodeURIComponent(q)}&lang=id&country=id&max=6&apikey=${key}`);
      if (!r.ok) return res.status(502).json({ error: { code: 502, message: 'news', status: 'ERR' } });
      const data: any = await r.json();
      return res.status(200).json({ articles: data.articles || [] });
    } catch (e) { return fail(res, e); }
  }

  if (kind !== 'stream' && kind !== 'generate') return res.status(400).json({ error: { code: 400, message: 'kind', status: 'ERR' } });

  const r = body?.req || {};
  const model = String(r.model || '');
  const isImage = IMAGE_MODELS.has(model);
  const isRunware = RUNWARE_CHAT_MODELS.has(model);
  const isMedia = Object.prototype.hasOwnProperty.call(MEDIA_MODELS, model);
  if (!isImage && !isRunware && !isMedia && !TEXT_MODELS.has(model)) return res.status(400).json({ error: { code: 400, message: 'model-not-allowed', status: 'ERR' } });
  if (!r.contents) return res.status(400).json({ error: { code: 400, message: 'contents', status: 'ERR' } });

  const callerCtx: Ctx = { uid, sub: await loadSub(uid) };
  let ctx: Ctx = callerCtx;
  // ── AI GRUP: mode "Admin" → pemakaian ditagihkan ke pembuat grup (diverifikasi dari dokumen grup di Firestore), jatuh ke dompet sendiri kalau tiketnya dari dompet sendiri ──
  let payerCtx: Ctx | null = null;
  const gidH = String(req.headers['x-cylen-group'] || '').trim();
  if (gidH) {
    const pu = await groupPayer(uid, gidH);
    if (pu) payerCtx = { uid: pu, sub: await loadSub(pu), by: uid };
  }
  // Tiket hanya sah di dompet tempat ia dibuat (chat-gate): dicoba di dompet pembuat dulu, lalu dompet sendiri. ctx mengikuti dompet yang tiketnya sah.
  const claimTicket = async (id: string, maxUses = TICKET_MAX_USES): Promise<boolean> => {
    if (!REQUIRE_TICKET) return true;
    if (payerCtx && (await useTicket(payerCtx, id, maxUses))) { ctx = payerCtx; return true; }
    return useTicket(callerCtx, id, maxUses);
  };

  // ── GAMBAR / VIDEO / SUARA ──
  if (isMedia) {
    const rawPrompt = String(r.contents?.[0]?.parts?.[0]?.text || '').trim();
    const arMatch = /^cylen-ar:(\d{1,2}\/\d{1,2}):([\s\S]*)$/.exec(rawPrompt); // format dari src/lib/runwareMedia.ts
    const ar = arMatch ? arMatch[1] : '';
    const prompt = (arMatch ? arMatch[2] : rawPrompt).trim();
    const pollId = /^cylen-poll:([0-9a-f-]{36})$/i.exec(prompt)?.[1] || '';
    if (!prompt) return res.status(400).json({ error: { code: 400, message: 'contents', status: 'ERR' } });
    const mkind = MEDIA_MODELS[model].kind;
    const realModel = mkind === 'video' ? SEEDANCE : mkind === 'image' ? DEFAULT_IMAGE_MODEL : model; // semua video → Seedance, semua gambar → FLUX
    // mengecek hasil video = panggilan kecil (gratis, tanpa biaya) ; membuat = wajib tiket + batas keras + potong saldo
    let rsv: Reservation | null = null;
    let speechChars = VOICE_MAX_CHARS;
    if (pollId) {
      if (!(await useLite(uid))) return refuse(res, 'cap');
    } else {
      // gambar di dalam dokumen: tanpa tiket pesan (dokumen bisa butuh >3 gambar), dibatasi jatah dokumen harian + saldo
      const docImg = mkind === 'image' && String(req.headers['x-cylen-doc'] || '') === '1';
      if (mkind !== 'voice' && !docImg && !(await claimTicket(String(req.headers['x-cylen-ticket'] || ''), MEDIA_PER_TICKET))) return refuse(res, 'cap');
      const t = /^cylen-tts:(\d{1,2}):([\s\S]+)$/.exec(prompt);
      const chars = mkind === 'voice' ? Math.min(VOICE_MAX_CHARS, (t ? t[2] : prompt).length) : 1;
      const cost = mkind === 'video' ? videoCost(ar) : mkind === 'voice' ? chars * VOICE_PRICE : IMAGE_COST[realModel] ?? IMAGE_COST_FALLBACK;
      const rs = await reserveMedia(ctx, mkind === 'video' ? 'vid' : mkind === 'voice' ? 'voice' : 'img', cost, chars, realModel, docImg);
      if (!rs.ok) return refuse(res, rs.err);
      rsv = rs.r;
      if (mkind === 'voice') speechChars = rs.r.amount;
    }
    try {
      const out: any = await runwareMedia(realModel, prompt, pollId, ar, speechChars);
      const realCost = Number(out?.cost);
      if (rsv && (mkind === 'image' || mkind === 'voice') && Number.isFinite(realCost) && realCost >= 0) await applyRealMedia(ctx, rsv.ev, rsv.kind, rsv.rec, realCost, rsv.mediaPart);
      if (rsv && mkind === 'video' && out?.id) await ledgerSet(rsv.ev, { taskId: String(out.id) });   // dipakai nanti saat video selesai
      if (pollId && mkind === 'video' && out?.status === 'done' && Number.isFinite(realCost) && realCost >= 0) await applyRealVideo(ctx, pollId, realCost);
      const text = JSON.stringify({ status: out.status, url: out.url, id: out.id });
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.write(JSON.stringify({ text, candidates: [{ content: { parts: [{ text }] } }] }) + '\n');
      return res.end();
    } catch (e) {
      if (rsv) await refundMedia(ctx, rsv);
      return fail(res, e);
    }
  }

  const heavy = kind === 'stream' || isImage || isRunware;
  if (!heavy && r.config) r.config.maxOutputTokens = Math.min(Number(r.config.maxOutputTokens) || 1024, 1500); // model berbayar selalu wajib tiket
  // gambar di dalam dokumen: jatah dokumen harian (CAPS.dimg) + saldo yang membatasi, tidak lewat tiket pesan (maks 3 per pesan)
  const docImgReq = isImage && String(req.headers['x-cylen-doc'] || '') === '1';
  const allowed = docImgReq ? true : heavy ? await claimTicket(String(req.headers['x-cylen-ticket'] || '')) : await useLite(uid);
  if (!allowed) {
    return res.status(429).json({ error: { code: 429, message: heavy ? 'Batas harian habis' : 'Terlalu banyak permintaan hari ini', status: 'RESOURCE_EXHAUSTED' } });
  }

  const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' };

  try {
    // model pilihan user (16 model chat)
    if (isRunware) {
      const plainR = toRunwareMessages(r);
      const cls = classify(r);
      // dokumen: apa pun model yang dipilih, dikerjakan model murah khusus dokumen.
      // langkah agen: model apa pun boleh, kecuali yang paling berat (Opus dst.) → dialihkan ke model agen.
      if (kind === 'stream' && plainR && (cls.isDoc || cls.isVoice || (cls.isAgent && isHeavyModel(model)))) {
        const route = cylenRoute(r);
        const chkD = await checkChat(ctx, route.chain[0], charsOf(plainR), route.maxTokens);
        if (!chkD.ok) return refuse(res, chkD.err);
        return await runwareReply(res, ctx, { ...r, model: route.chain[0] }, headers, route.chain.slice(1), chkD.maxTokens, cls.isVoice);
      }
      const want = cls.greet ? GREET_TOKENS : cls.strongCode ? RUNWARE_BIG_TOKENS : RUNWARE_MAX_TOKENS;
      const chk = await checkChat(ctx, model, charsOf(plainR), want);
      if (!chk.ok) return refuse(res, chk.err);
      return await runwareReply(res, ctx, r, headers, [], chk.maxTokens, fastChat(r));
    }

    if (!isImage) {
      // obrolan biasa: teksnya mengalir sedikit demi sedikit. Lampiran / panggilan kecil: sekali jadi.
      const plain = toRunwareMessages(r);
      if (kind === 'stream' && plain) {
        const route = cylenRoute(r);
        const chk = await checkChat(ctx, route.chain[0], charsOf(plain), route.maxTokens);
        if (!chk.ok) return refuse(res, chk.err);
        return await runwareReply(res, ctx, { ...r, model: route.chain[0] }, headers, route.chain.slice(1), chk.maxTokens, fastChat(r));
      }
      if (!(await checkSmall(ctx))) return refuse(res, 'balance');
    }
    const out = isImage ? await defaultImage(ctx, r, docImgReq) : await defaultText(ctx, r);
    res.writeHead(200, headers);
    res.write(JSON.stringify(out) + '\n');
    return res.end();
  } catch (e: any) {
    if (e?.refuse) return refuse(res, e.refuse as Refuse);
    if (res.headersSent) { try { res.end(); } catch { /* abaikan */ } return; }
    return fail(res, e);
  }
}