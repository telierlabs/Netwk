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
