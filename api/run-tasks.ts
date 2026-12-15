// api/run-tasks.ts
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, DocumentReference, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { randomUUID } from 'crypto';

const BATCH_SIZE = 5;
const MODEL = 'google:gemini@3.1-flash-lite'; // model berbayar Runware (sama dengan chat biasa di api/ai.ts)
const APP = 'https://www.cylenai.com';
const MAX_RETRY = 3; // tugas AI sekali-jalan yang gagal dicoba ulang otomatis sampai 3x

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

type Frequency = 'once' | 'daily' | 'weekdays' | 'weekly';
interface TaskDoc {
  uid: string;
  title: string;
  prompt: string;
  kind?: 'reminder' | 'ai'; // reminder = cuma kirim notifikasi berisi teks, ai = AI mengerjakan perintah
  frequency: Frequency;
  time: string;
  weekday: number;
  tz: string;
  tzOffsetMin: number;
  active: boolean;
  nextRunAt: number | null;
  attempts?: number;
  notify?: boolean; // false = jangan kirim notifikasi push untuk jadwal ini
  // asal chat (diisi saat jadwal dibuat dari chat): pengingat dibalas di chat yang sama
  chatId?: string;
  groupId?: string;
  aiName?: string;
  aiModel?: string;
}
type Task = TaskDoc & { id: string };

function computeNextRun(fromMs: number, t: Pick<TaskDoc, 'time' | 'frequency' | 'weekday' | 'tzOffsetMin'>): number {
  const [h, m] = t.time.split(':').map(Number);
  const off = t.tzOffsetMin * 60000;
  const local = new Date(fromMs + off);
  let c = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m);
  const dayOk = (ms: number) => {
    const d = new Date(ms).getUTCDay();
    if (t.frequency === 'weekdays') return d >= 1 && d <= 5;
    if (t.frequency === 'weekly') return d === t.weekday;
    return true;
  };
  let guard = 0;
  while ((c - off <= fromMs || !dayOk(c)) && guard++ < 14) c += 86400000;
  return c - off;
}

async function claim(ref: DocumentReference, now: number): Promise<Task | null> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const t = snap.data() as TaskDoc | undefined;
    if (!t || !t.active || typeof t.nextRunAt !== 'number' || t.nextRunAt > now) return null;
    const isOnce = t.frequency === 'once';
    tx.update(ref, {
      nextRunAt: isOnce ? null : computeNextRun(now, t),
      active: !isOnce,
      lastRunAt: now,
      lastStatus: 'running',
      lastError: '',
    });
    return { id: ref.id, ...t };
  });
}

// ─────────────────────────────────────────────
// AI lewat Runware (kunci hanya di server: RUNWARE_API_KEY_CYLENAI)
// ─────────────────────────────────────────────
function friendlyError(e: any): string {
  // Pesan untuk USER: ramah, tanpa kode teknis. Detail asli hanya masuk log server.
  const m = String(e?.message || e || '').toLowerCase();
  if (/429|402|quota|limit|503|overload|unavailable|timeout/.test(m)) return 'AI sedang sibuk. Coba lagi sebentar lagi.';
  return 'Tugas ini belum bisa dijalankan. Coba lagi nanti.';
}

// Pencarian lewat mesin sendiri (api/web-tools). Gagal = tugas tetap jalan tanpa data web.
async function searchWeb(query: string): Promise<string> {
  try {
    const q = query.replace(/\s+/g, ' ').trim().slice(0, 150);
    const r = await fetch(`${APP}/api/web-tools?op=web&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(9000) });
    const d: any = r.ok ? await r.json() : null;
    const items: any[] = Array.isArray(d?.items) ? d.items.slice(0, 6) : [];
    if (!items.length) return '';
    return '\n\n=== HASIL PENCARIAN WEB (baru saja diambil) ===\n' + items.map((x, i) =>
      `${i + 1}. ${x.title} — ${x.site}${x.date ? ` (${x.date})` : ''}${x.description ? `\n${String(x.description).slice(0, 280)}` : ''}\nURL: ${x.url}`).join('\n\n');
  } catch { return ''; }
}

// opts.contents  = isi permintaan (default: task.prompt)
// opts.search    = false → tanpa pencarian web (dipakai untuk kalimat pengingat singkat)
async function generate(task: Task, systemInstruction: string, opts: { contents?: string; search?: boolean } = {}): Promise<{ text: string }> {
  const key = (process.env.RUNWARE_API_KEY_CYLENAI || '').trim();
  if (!key) throw new Error('NO_RUNWARE_KEY');
  const web = opts.search === false ? '' : await searchWeb(task.prompt);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const up = await fetch('https://api.runware.ai/v1', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify([{
          taskType: 'textInference',
          taskUUID: randomUUID(),
          model: MODEL,
          messages: [{ role: 'user', content: (opts.contents ?? task.prompt) + web }],
          settings: { systemPrompt: systemInstruction, maxTokens: opts.search === false ? 200 : 2048, thinkingLevel: 'low' },
          deliveryMethod: 'sync',
        }]),
        signal: AbortSignal.timeout(30000),
      });
      const json: any = await up.json().catch(() => ({}));
      const err = json?.errors?.[0] || (up.ok ? null : { message: `http ${up.status}` });
      if (err) throw new Error(`${up.status} ${err.message || err.code}`);
      return { text: String(json?.data?.[0]?.text || '') };
    } catch (e) {
      lastErr = e;
      console.error('[run-tasks] Runware gagal:', (e as any)?.message);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

const clock = (ms: number, tz: string) =>
  new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz || 'Asia/Jakarta' });

// Kirim notifikasi push ke semua HP/browser/laptop user. Mengembalikan jumlah perangkat yang berhasil dikirimi.
async function sendPush(task: Task, chatId: string, text: string, title?: string, ttlSeconds?: number): Promise<number> {
  const snap = await db.collection(`users/${task.uid}/fcmTokens`).get();
  const tokens = snap.docs.map((d) => d.get('token') as string).filter(Boolean);
  if (!tokens.length) {
    await db.collection('tasks').doc(task.id)
      .update({ lastPush: { at: Date.now(), tokens: 0, delivered: 0, errors: ['no-token'] } })
      .catch(() => {});
    console.error(`Push tidak terkirim untuk tugas ${task.id}: user belum punya token`);
    return 0;
  }

  const body = text.replace(/[#*_>\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const message = {
    notification: { title: title || task.title, body: body || 'Your task is done.' },
    data: { chatId },
    webpush: {
      // Pengingat: kalau HP offline lebih lama dari ttlSeconds, pesan dibuang (nggak datang basi). Urgency tinggi supaya cepat.
      headers: { Urgency: 'high', ...(ttlSeconds ? { TTL: String(ttlSeconds) } : {}) },
      fcmOptions: { link: 'https://www.cylenai.com/' },
      notification: {
        icon: 'https://www.cylenai.com/IMG_20260129_193319_637.webp',
        badge: 'https://www.cylenai.com/notif-badge.png',
      },
    },
  };

  const TRANSIENT = new Set(['messaging/internal-error', 'messaging/server-unavailable', 'messaging/unavailable', 'messaging/quota-exceeded']);
  const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

  let delivered = 0;
  const codes: string[] = [];
  const cleanup: Promise<unknown>[] = [];
  let pending = snap.docs.map((d) => ({ ref: d.ref, token: d.get('token') as string })).filter((x) => x.token);

  // Gagal sesaat (jaringan/FCM sibuk)? Coba lagi sekali setelah jeda singkat
  for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
    const res = await getMessaging().sendEachForMulticast({ tokens: pending.map((x) => x.token), ...message });
    const retry: typeof pending = [];
    res.responses.forEach((r, i) => {
      if (r.success) { delivered++; return; }
      const code = r.error?.code || 'unknown';
      if (DEAD.has(code)) { codes.push(code); cleanup.push(pending[i].ref.delete()); }
      else if (TRANSIENT.has(code) && attempt === 0) retry.push(pending[i]);
      else codes.push(code);
    });
    pending = retry;
    if (pending.length) await new Promise((r) => setTimeout(r, 1500));
  }
  await Promise.all(cleanup);

  // Catatan hasil kirim di dokumen tugas (bisa dicek di Firestore tanpa perlu log Vercel)
  await db.collection('tasks').doc(task.id)
    .update({ lastPush: { at: Date.now(), tokens: tokens.length, delivered, errors: codes.slice(0, 5) } })
    .catch(() => {});
  if (delivered === 0) console.error(`Push tidak terkirim untuk tugas ${task.id}: token=${tokens.length}, error=${codes.join(',') || '-'}`);
  return delivered;
}

// Simpan hasil ke riwayat chat user (muncul realtime di sidebar)
async function writeChat(task: Task, index: number, messages: { role: 'user' | 'assistant'; content: string }[]): Promise<string> {
  const tz = task.tz || 'Asia/Jakarta';
  const nowMs = Date.now();
  const chatId = String(nowMs + index); // harus angka: useChat mengurutkan chat pakai Number(id)
  const stamp = clock(nowMs, tz);
  await db.doc(`users/${task.uid}/chats/${chatId}`).set({
    id: chatId,
    title: task.title,
    date: stamp,
    isTemporary: false,
    fromTask: true,
    taskId: task.id,
    messages: messages.map((m) => ({ ...m, timestamp: stamp, suggestions: [] })),
  });
  return chatId;
}

// Balas di chat ASAL jadwal dibuat (chat pribadi atau grup). Mengembalikan id chat/grup,
// atau '' kalau chat-nya sudah tidak ada (mis. chat sementara / sudah dihapus).
async function postToThread(task: Task, text: string): Promise<string> {
  const tz = task.tz || 'Asia/Jakarta';
  const nowMs = Date.now();
  const stamp = clock(nowMs, tz);
  const rid = `rem-${task.id}-${nowMs}`; // dipakai client untuk mencegah pesan dobel

  if (task.groupId) {
    const gref = db.doc(`groups/${task.groupId}`);
    if (!(await gref.get()).exists) return '';
    await gref.update({
      messages: FieldValue.arrayUnion({
        role: 'assistant',
        content: text,
        images: [],
        timestamp: stamp,
        at: nowMs,
        senderName: task.aiName || 'Cylen',
        ...(task.aiModel ? { aiModel: task.aiModel } : {}),
        rid,
        isReminderFire: true,
      }),
    });
    return task.groupId;
  }

  if (task.chatId) {
    const cref = db.doc(`users/${task.uid}/chats/${task.chatId}`);
    if (!(await cref.get()).exists) return '';
    await cref.update({
      messages: FieldValue.arrayUnion({
        role: 'assistant',
        content: text,
        timestamp: stamp,
        suggestions: [],
        rid,
        isReminderFire: true,
      }),
      hasReminder: true, // client mendengarkan chat bertanda ini supaya balasan muncul realtime
      date: stamp,
    });
    return task.chatId;
  }

  return '';
}

// Kalimat pengingat gaya ngobrol, mis. "eh udah jam 15:49 ni katanya mau ngecas hp?"
async function casualReminder(task: Task): Promise<string> {
  const tz = task.tz || 'Asia/Jakarta';
  const hhmm = clock(Date.now(), tz);
  const fallback = `Eh udah jam ${hhmm} nih, waktunya ${task.prompt} ya!`;
  try {
    const res = await generate(
      task,
      `Kamu Cylen, teman ngobrol yang santai. Tadi user minta diingatkan: "${task.prompt}". ` +
        `Sekarang jam ${hhmm}. Tulis SATU kalimat pendek (maks 25 kata) dalam bahasa Indonesia santai ala chat, ` +
        `seperti teman yang menyapa: sebut jamnya dan hal yang mau dia lakukan. ` +
        `Contoh gaya: "eh udah jam 15:49 ni katanya mau ngecas hp?". ` +
        `Tanpa tanda kutip, tanpa pembuka seperti "Halo", jangan formal.`,
      { contents: 'Tulis kalimat pengingatnya sekarang.', search: false },
    );
    const t = String(res.text || '').replace(/^["'“”\s]+|["'“”\s]+$/g, '').replace(/\s+/g, ' ').trim();
    return t ? t.slice(0, 220) : fallback;
  } catch (e) {
    console.error('Kalimat pengingat AI gagal, pakai template:', e);
    return fallback;
  }
}

// Pengingat biasa: balas di chat asal dengan kalimat santai + kirim notifikasi dengan isi yang sama.
async function runReminder(task: Task, index: number) {
  const ref = db.collection('tasks').doc(task.id);
  const text = await casualReminder(task);

  let chatId = await postToThread(task, text).catch((e) => {
    console.error('Balas ke chat asal gagal:', e);
    return '';
  });

  // Tidak ada chat asal (dibuat dari halaman Automasi / chat sementara / chat terhapus):
  // pengingat SELALU masuk riwayat chat sebagai chat baru, bukan cuma lewat notifikasi
  if (!chatId) {
    chatId = await writeChat(task, index, [{ role: 'assistant', content: text }]).catch((e) => {
      console.error('Simpan pengingat ke riwayat chat gagal:', e);
      return '';
    });
  }

  if (task.notify !== false) {
    await sendPush(task, chatId, text, `Pengingat · ${task.title}`, 18000).catch((e) => {
      console.error('Push pengingat gagal:', e);
      return 0;
    });
  }
  await ref.update({ lastStatus: 'ok', lastChatId: chatId, lastError: '', attempts: 0 });
}

async function runAiTask(task: Task, index: number) {
  const ref = db.collection('tasks').doc(task.id);
  const tz = task.tz || 'Asia/Jakarta';
  const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short', timeZone: tz });

  const res = await generate(
    task,
    `Kamu Cylen, asisten AI. Ini tugas terjadwal otomatis bernama "${task.title}". ` +
      `Waktu sekarang: ${nowStr} (${tz}). Jawab langsung ke intinya tanpa basa-basi pembuka, ` +
      `dan jangan bertanya balik karena user tidak sedang online.`,
  );

  const text = (res.text || '').trim();
  if (!text) throw new Error('EMPTY_RESPONSE');

  const chatId = await writeChat(task, index, [
    { role: 'user', content: task.prompt },
    { role: 'assistant', content: text },
  ]);
  await ref.update({ lastStatus: 'ok', lastChatId: chatId, lastError: '', attempts: 0 });

  // Kalau push gagal, task tetap dianggap berhasil
  if (task.notify !== false) await sendPush(task, chatId, text).catch((e) => console.error('Push gagal:', e));
}

async function runTask(task: Task, index: number) {
  const ref = db.collection('tasks').doc(task.id);
  try {
    if (task.kind === 'reminder') await runReminder(task, index);
    else await runAiTask(task, index);
  } catch (e: any) {
    // Detail teknis HANYA ke log server, tidak pernah ke user
    console.error(`Task ${task.id} gagal:`, e);
    const attempts = task.attempts || 0;
    if (task.frequency === 'once' && task.kind !== 'reminder' && attempts < MAX_RETRY) {
      // Tugas sekali-jalan: coba lagi otomatis 90 detik kemudian, user tidak melihat error apa pun
      await ref
        .update({ active: true, nextRunAt: Date.now() + 90000, attempts: attempts + 1, lastStatus: 'retrying', lastError: '' })
        .catch(() => {});
    } else {
      await ref.update({ lastStatus: 'error', lastError: friendlyError(e), attempts: 0 }).catch(() => {});
    }
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const now = Date.now();
  const snap = await db.collection('tasks').where('nextRunAt', '<=', now).orderBy('nextRunAt').limit(BATCH_SIZE).get();

  const claimed: Task[] = [];
  for (const d of snap.docs) {
    const t = await claim(d.ref, now);
    if (t) claimed.push(t);
  }

  await Promise.all(claimed.map((t, i) => runTask(t, i)));
  return res.status(200).json({ due: snap.size, ran: claimed.length });
      }
