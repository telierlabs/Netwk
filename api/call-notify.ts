// api/call-notify.ts
// Kirim push "telepon masuk" ke anggota grup yang app-nya ditutup (token FCM yang sama dengan api/run-tasks.ts).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const db = getFirestore();

const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  // 1) Pemanggil harus login
  const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let uid = '';
  try { uid = (await getAuth().verifyIdToken(idToken)).uid; }
  catch { return res.status(401).json({ error: 'unauthorized' }); }

  const groupId = String((req.body && req.body.groupId) || '');
  if (!groupId) return res.status(400).json({ error: 'groupId' });
  const kind = String((req.body && req.body.type) || 'call');
  if (kind === 'missed') return handleMissed(uid, groupId, String(req.body.callId || ''), res);

  // 2) Pemanggil harus anggota grup, dan panggilannya benar-benar ada & baru
  const [gSnap, cSnap] = await Promise.all([db.doc(`groups/${groupId}`).get(), db.doc(`groupCalls/${groupId}`).get()]);
  if (!gSnap.exists || !cSnap.exists) return res.status(404).json({ error: 'not-found' });
  const group = gSnap.data() as any;
  const call = cSnap.data() as any;
  if (!(group.memberIds || []).includes(uid) || call.startedBy !== uid) return res.status(403).json({ error: 'forbidden' });
  if (Date.now() - Number(call.startedAt || 0) > 30000) return res.status(200).json({ sent: 0, reason: 'stale' });

  // 3) Tokens semua anggota selain pemanggil
  const targets: string[] = (call.ringFor || []).filter((id: string) => id !== uid);
  const pubSnap = await db.doc(`publicProfiles/${uid}`).get();
  const callerName = String(pubSnap.get('name') || call.startedByName || 'Seseorang');

  const entries: { ref: FirebaseFirestore.DocumentReference; token: string }[] = [];
  for (const t of targets) {
    const s = await db.collection(`users/${t}/fcmTokens`).get();
    s.docs.forEach(d => { const token = d.get('token') as string; if (token) entries.push({ ref: d.ref, token }); });
  }
  if (!entries.length) return res.status(200).json({ sent: 0 });

  const r = await getMessaging().sendEachForMulticast({
    tokens: entries.map(e => e.token),
    notification: { title: String(group.title || 'Panggilan grup'), body: `${callerName} memanggil di grup` },
    data: { type: 'call', groupId },
    webpush: {
      // Telepon basi tidak berguna: buang kalau tidak sampai dalam 45 detik
      headers: { Urgency: 'high', TTL: '45' },
      fcmOptions: { link: `https://www.cylenai.com/?call=${encodeURIComponent(groupId)}` },
      notification: {
        icon: 'https://www.cylenai.com/IMG_20260129_193319_637.webp',
        badge: 'https://www.cylenai.com/notif-badge.png',
        requireInteraction: true,
        tag: `call-${groupId}`,
      },
    },
  });
  const cleanup: Promise<unknown>[] = [];
  r.responses.forEach((x, i) => { if (!x.success && DEAD.has(x.error?.code || '')) cleanup.push(entries[i].ref.delete()); });
  await Promise.all(cleanup);
  return res.status(200).json({ sent: r.successCount });
}

// Panggilan berakhir tanpa ada yang bergabung: kirim "tak terjawab" ke yang tadi dihubungi (sekali saja).
async function handleMissed(uid: string, groupId: string, callId: string, res: VercelResponse) {
  if (!callId) return res.status(400).json({ error: 'callId' });
  const logRef = db.doc(`groupCalls/${groupId}/log/${callId}`);
  const [gSnap, lSnap] = await Promise.all([db.doc(`groups/${groupId}`).get(), logRef.get()]);
  if (!gSnap.exists || !lSnap.exists) return res.status(404).json({ error: 'not-found' });
  const group = gSnap.data() as any;
  const log = lSnap.data() as any;
  if (!(group.memberIds || []).includes(uid) || log.startedBy !== uid) return res.status(403).json({ error: 'forbidden' });
  if (log.status !== 'missed') return res.status(200).json({ sent: 0, reason: 'not-missed' });
  if (log.missedPushed) return res.status(200).json({ sent: 0, reason: 'dup' });
  await logRef.update({ missedPushed: true });

  const people: string[] = log.people || [];
  const targets: string[] = (log.ringIds || []).filter((id: string) => id !== uid && !people.includes(id) && (group.memberIds || []).includes(id));
  const callerName = String(log.startedByName || 'Seseorang');
  const entries: { ref: FirebaseFirestore.DocumentReference; token: string }[] = [];
  for (const t of targets) {
    const s = await db.collection(`users/${t}/fcmTokens`).get();
    s.docs.forEach(d => { const token = d.get('token') as string; if (token) entries.push({ ref: d.ref, token }); });
  }
  if (!entries.length) return res.status(200).json({ sent: 0 });

  let r: Awaited<ReturnType<ReturnType<typeof getMessaging>['sendEachForMulticast']>>;
  try {
  r = await getMessaging().sendEachForMulticast({
    tokens: entries.map(e => e.token),
    notification: { title: String(group.title || 'Grup'), body: `Panggilan tak terjawab dari ${callerName}` },
    data: { type: 'missed', groupId },
    webpush: {
      headers: { TTL: '86400' },
      fcmOptions: { link: `https://www.cylenai.com/?group=${encodeURIComponent(groupId)}` },
      notification: {
        icon: 'https://www.cylenai.com/IMG_20260129_193319_637.webp',
        badge: 'https://www.cylenai.com/notif-badge.png',
        tag: `missed-${callId}`,
      },
    },
  });
  } catch (e) {
    // push gagal terkirim sama sekali → buka tanda "sudah dikirim" supaya percobaan berikutnya masih bisa mengirim
    console.error('missed push gagal', (e as any)?.message);
    await logRef.update({ missedPushed: false }).catch(() => {});
    return res.status(200).json({ sent: 0, reason: 'push-failed' });
  }
  const cleanup: Promise<unknown>[] = [];
  r.responses.forEach((x, i) => { if (!x.success && DEAD.has(x.error?.code || '')) cleanup.push(entries[i].ref.delete()); });
  await Promise.all(cleanup);
  return res.status(200).json({ sent: r.successCount });
}
