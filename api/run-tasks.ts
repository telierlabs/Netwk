// api/run-tasks.ts
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, DocumentReference, FieldValue, Timestamp } from 'firebase-admin/firestore';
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

// ─────────────────────────────────────────────
// Pengingat masa langganan: paket mau habis (< 24 jam) dan paket sudah habis.
// Perpanjang SELALU manual (bayar ulang), tidak ada tagihan otomatis.
// Dicek tiap ±10 menit supaya hemat baca Firestore. Tiap pemberitahuan dikirim SEKALI per masa aktif:
// ditandai di subscriptions/{uid} (notifWarnFor / notifEndFor = waktu habis yang sudah diberi tahu).
// Paket tes (1 jam) tidak diberi peringatan "mau habis".
// ─────────────────────────────────────────────
const DAY_MS = 86400000;
const PLAN_NAME: Record<string, string> = { lite: 'Lite', plus: 'Plus', pro: 'Pro' };

// Teks notifikasi di luar aplikasi, mengikuti bahasa UI user (users/{uid}/profile/data.lang). [hampir habis, sudah berakhir]
const PUSH_TEXT: Record<string, [string, string]> = {
  "id": ["Paket {plan} kamu hampir habis. Perpanjang supaya tetap lanjut.", "Paket {plan} sudah berakhir. Kamu kembali ke paket Free. Perpanjang kapan saja."],
  "en": ["Your {plan} plan ends soon. Renew to keep going.", "Your {plan} plan has ended. You're back on Free. Renew anytime."],
  "ms": ["Pelan {plan} anda hampir tamat. Sambung semula untuk terus menggunakannya.", "Pelan {plan} anda telah tamat. Anda kembali ke pelan Percuma. Sambung bila-bila masa."],
  "jv": ["Paket {plan} sampeyan meh entek. Perpanjang supaya bisa terus.", "Paket {plan} wis rampung. Sampeyan bali menyang paket Free. Perpanjang kapan wae."],
  "su": ["Paket {plan} anjeun rék béak. Perpanjang supados tetep lanjut.", "Paket {plan} parantos réngsé. Anjeun balik ka paket Free. Perpanjang iraha waé."],
  "fil": ["Malapit nang matapos ang {plan} plan mo. I-renew para magpatuloy.", "Tapos na ang {plan} plan mo. Balik ka na sa Free. Puwede kang mag-renew anumang oras."],
  "vi": ["Gói {plan} của bạn sắp hết hạn. Hãy gia hạn để tiếp tục.", "Gói {plan} của bạn đã hết hạn. Bạn đã quay về gói Miễn phí. Có thể gia hạn bất cứ lúc nào."],
  "th": ["แพ็กเกจ {plan} ของคุณใกล้หมดอายุ ต่ออายุเพื่อใช้งานต่อ", "แพ็กเกจ {plan} ของคุณหมดอายุแล้ว คุณกลับมาใช้แพ็กเกจฟรี ต่ออายุได้ทุกเมื่อ"],
  "zh-CN": ["你的 {plan} 套餐即将到期，请续期以继续使用。", "你的 {plan} 套餐已到期，已回到免费套餐。可随时续期。"],
  "zh-TW": ["你的 {plan} 方案即將到期，請續訂以繼續使用。", "你的 {plan} 方案已到期，已回到免費方案。隨時可以續訂。"],
  "ja": ["{plan}プランがまもなく終了します。更新して引き続きご利用ください。", "{plan}プランは終了しました。無料プランに戻りました。いつでも更新できます。"],
  "ko": ["{plan} 플랜이 곧 종료됩니다. 계속 쓰려면 갱신해 주세요.", "{plan} 플랜이 종료되어 무료 플랜으로 돌아왔어요. 언제든 갱신할 수 있어요."],
  "hi": ["आपका {plan} प्लान जल्द खत्म होने वाला है। जारी रखने के लिए नवीनीकरण करें।", "आपका {plan} प्लान खत्म हो गया है। आप फिर Free प्लान पर हैं। कभी भी नवीनीकरण करें।"],
  "bn": ["আপনার {plan} প্ল্যান শিগগিরই শেষ হবে। চালিয়ে যেতে নবায়ন করুন।", "আপনার {plan} প্ল্যান শেষ হয়েছে। আপনি আবার Free প্ল্যানে আছেন। যেকোনো সময় নবায়ন করুন।"],
  "ta": ["உங்கள் {plan} திட்டம் விரைவில் முடிவடையும். தொடர புதுப்பிக்கவும்.", "உங்கள் {plan} திட்டம் முடிந்துவிட்டது. நீங்கள் மீண்டும் Free திட்டத்தில் உள்ளீர்கள். எப்போது வேண்டுமானாலும் புதுப்பிக்கலாம்."],
  "te": ["మీ {plan} ప్లాన్ త్వరలో ముగుస్తుంది. కొనసాగడానికి పునరుద్ధరించండి.", "మీ {plan} ప్లాన్ ముగిసింది. మీరు మళ్లీ Free ప్లాన్‌లో ఉన్నారు. ఎప్పుడైనా పునరుద్ధరించవచ్చు."],
  "mr": ["तुमचा {plan} प्लॅन लवकरच संपणार आहे. सुरू ठेवण्यासाठी नूतनीकरण करा.", "तुमचा {plan} प्लॅन संपला आहे. तुम्ही पुन्हा Free प्लॅनवर आहात. केव्हाही नूतनीकरण करा."],
  "ur": ["آپ کا {plan} پلان جلد ختم ہو رہا ہے۔ جاری رکھنے کے لیے تجدید کریں۔", "آپ کا {plan} پلان ختم ہو گیا ہے۔ آپ دوبارہ Free پلان پر ہیں۔ جب چاہیں تجدید کریں۔"],
  "ar": ["باقة {plan} الخاصة بك على وشك الانتهاء. جدّدها لتواصل الاستخدام.", "انتهت باقة {plan}. عدت إلى الباقة المجانية. يمكنك التجديد في أي وقت."],
  "fa": ["پلن {plan} شما به‌زودی تمام می‌شود. برای ادامه تمدید کنید.", "پلن {plan} شما تمام شد. به پلن رایگان برگشتید. هر زمان خواستید تمدید کنید."],
  "he": ["חבילת {plan} שלך עומדת להסתיים. חדש כדי להמשיך.", "חבילת {plan} שלך הסתיימה. חזרת לחבילה החינמית. אפשר לחדש בכל עת."],
  "tr": ["{plan} paketin yakında bitiyor. Devam etmek için yenile.", "{plan} paketin sona erdi. Ücretsiz pakete döndün. İstediğin zaman yenileyebilirsin."],
  "es": ["Tu plan {plan} termina pronto. Renuévalo para seguir.", "Tu plan {plan} ha terminado. Volviste al plan Free. Renueva cuando quieras."],
  "pt": ["Seu plano {plan} termina em breve. Renove para continuar.", "Seu plano {plan} terminou. Você voltou ao plano Free. Renove quando quiser."],
  "fr": ["Votre forfait {plan} se termine bientôt. Renouvelez-le pour continuer.", "Votre forfait {plan} est terminé. Vous êtes revenu au forfait Free. Renouvelez quand vous voulez."],
  "de": ["Dein Tarif {plan} läuft bald ab. Verlängere ihn, um weiterzumachen.", "Dein Tarif {plan} ist abgelaufen. Du bist wieder im Free-Tarif. Verlängern kannst du jederzeit."],
  "it": ["Il tuo piano {plan} sta per scadere. Rinnovalo per continuare.", "Il tuo piano {plan} è terminato. Sei tornato al piano Free. Rinnova quando vuoi."],
  "nl": ["Je abonnement {plan} loopt binnenkort af. Verleng om door te gaan.", "Je abonnement {plan} is afgelopen. Je zit weer op Free. Verleng wanneer je wilt."],
  "ca": ["El teu pla {plan} acaba aviat. Renova’l per continuar.", "El teu pla {plan} ha acabat. Has tornat al pla Free. Renova quan vulguis."],
  "sv": ["Din {plan}-plan tar snart slut. Förnya för att fortsätta.", "Din {plan}-plan har tagit slut. Du är tillbaka på Free. Förnya när du vill."],
  "no": ["{plan}-planen din utløper snart. Forny for å fortsette.", "{plan}-planen din er utløpt. Du er tilbake på Free. Forny når du vil."],
  "da": ["Din {plan}-plan udløber snart. Forny for at fortsætte.", "Din {plan}-plan er udløbet. Du er tilbage på Free. Forny når du vil."],
  "fi": ["{plan}-pakettisi päättyy pian. Uusi se jatkaaksesi.", "{plan}-pakettisi on päättynyt. Olet taas Free-paketissa. Voit uusia milloin tahansa."],
  "pl": ["Twój plan {plan} wkrótce się kończy. Odnów go, aby kontynuować.", "Twój plan {plan} się zakończył. Wróciłeś do planu Free. Możesz odnowić go w każdej chwili."],
  "ru": ["Ваш тариф {plan} скоро закончится. Продлите, чтобы продолжить.", "Ваш тариф {plan} закончился. Вы снова на тарифе Free. Продлить можно в любое время."],
  "uk": ["Ваш тариф {plan} невдовзі закінчиться. Подовжте, щоб продовжити.", "Ваш тариф {plan} закінчився. Ви знову на тарифі Free. Подовжити можна будь-коли."],
};

async function userLang(uid: string): Promise<string> {
  try {
    const d = await db.doc(`users/${uid}/profile/data`).get();
    const l = d.get('lang');
    return typeof l === 'string' && PUSH_TEXT[l] ? l : 'id';
  } catch { return 'id'; }
}
const pushLine = (lang: string, kind: 0 | 1, plan: string) => (PUSH_TEXT[lang] || PUSH_TEXT.id)[kind].replace('{plan}', plan);

async function pushToUser(uid: string, title: string, body: string): Promise<{ tokens: number; delivered: number }> {
  const snap = await db.collection(`users/${uid}/fcmTokens`).get();
  const items = snap.docs.map((d) => ({ ref: d.ref, token: d.get('token') as string })).filter((x) => x.token);
  if (!items.length) return { tokens: 0, delivered: 0 };
  const res = await getMessaging().sendEachForMulticast({
    tokens: items.map((x) => x.token),
    notification: { title, body },
    data: { type: 'subscription' },
    webpush: {
      headers: { Urgency: 'high', TTL: '86400' },
      fcmOptions: { link: 'https://www.cylenai.com/' },
      notification: {
        icon: 'https://www.cylenai.com/IMG_20260129_193319_637.webp',
        badge: 'https://www.cylenai.com/notif-badge.png',
      },
    },
  });
  let delivered = 0;
  const cleanup: Promise<unknown>[] = [];
  res.responses.forEach((r, i) => {
    if (r.success) { delivered++; return; }
    const code = r.error?.code || '';
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') cleanup.push(items[i].ref.delete());
  });
  await Promise.all(cleanup);
  return { tokens: items.length, delivered };
}

async function sweepSubscriptions(now: number) {
  const snap = await db.collection('subscriptions')
    .where('expiresAt', '>', Timestamp.fromMillis(now - DAY_MS))
    .where('expiresAt', '<=', Timestamp.fromMillis(now + DAY_MS))
    .get();
  for (const d of snap.docs) {
    const s: any = d.data();
    const exp: number = s?.expiresAt?.toMillis ? s.expiresAt.toMillis() : 0;
    const name = PLAN_NAME[s?.planId];
    if (!s?.active || !exp || !name) continue;
    try {
      // Kirim DULU, tandai sesudahnya. Dulu ditandai dulu: kalau push gagal sesaat (FCM sibuk), pengingat hilang selamanya.
      // Sekarang: berhasil terkirim atau user memang tidak punya perangkat terdaftar → ditandai selesai.
      // Gagal kirim padahal ada perangkat → dicoba lagi di putaran berikutnya (maksimal 4 kali, jeda ≥ 8 menit antar percobaan).
      const warn = exp > now;
      if (warn && s.test) continue;
      const doneKey = warn ? 'notifWarnFor' : 'notifEndFor';
      if (s[doneKey] === exp) continue;
      const triesKey = warn ? 'notifWarnTries' : 'notifEndTries';
      const atKey = warn ? 'notifWarnAt' : 'notifEndAt';
      const tries = s[triesKey]?.exp === exp ? Number(s[triesKey].n) || 0 : 0;
      const lastAt = s[atKey]?.exp === exp ? Number(s[atKey].t) || 0 : 0;
      if (tries >= 4 || now - lastAt < 8 * 60 * 1000) { if (tries >= 4) await d.ref.update({ [doneKey]: exp }); continue; }
      await d.ref.update({ [triesKey]: { exp, n: tries + 1 }, [atKey]: { exp, t: now } }); // jeda antar-percobaan + cegah sapuan ganda
      const r = await pushToUser(d.id, 'Cylen', pushLine(await userLang(d.id), warn ? 0 : 1, name));
      if (r.delivered > 0 || r.tokens === 0) await d.ref.update({ [doneKey]: exp });
      else console.error('Pengingat langganan belum terkirim, akan dicoba lagi:', d.id, 'token=' + r.tokens);
    } catch (e) {
      console.error('Pengingat langganan gagal:', d.id, (e as any)?.message);
    }
  }
}

// Sapuan langganan jalan paling sering tiap ±10 menit. Dulu hanya jalan kalau menit = 0, 10, 20, ... → kalau cron telat / melewati menit itu,
// sapuan hilang. Sekarang diatur lewat catatan waktu terakhir di Firestore: jalan kalau sudah ≥ 9 menit sejak sapuan terakhir.
async function claimSweep(now: number): Promise<boolean> {
  try {
    const ref = db.doc('adminCfg/sweepSubs');
    return await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      const last = Number(cur.get('at')) || 0;
      if (now - last < 9 * 60 * 1000) return false;
      tx.set(ref, { at: now });
      return true;
    });
  } catch (e) {
    console.error('claimSweep gagal, pakai jadwal menit:', (e as any)?.message);
    return new Date(now).getUTCMinutes() % 10 === 0;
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

  // Pengingat masa langganan: cukup tiap ±10 menit (menit ke-0, 10, 20, ...)
  const sweepNow = await claimSweep(now);
  await Promise.all([
    ...claimed.map((t, i) => runTask(t, i)),
    ...(sweepNow ? [sweepSubscriptions(now).catch((e) => console.error('Sweep langganan gagal:', e))] : []),
  ]);
  return res.status(200).json({ due: snap.size, ran: claimed.length, sweep: sweepNow });
      }
