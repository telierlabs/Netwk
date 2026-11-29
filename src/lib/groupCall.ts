import { doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, arrayUnion, collection, query, where } from 'firebase/firestore';
import { db, auth } from './firebase';
import type { GroupSession, GroupParticipant } from '../types';

/**
 * Panggilan grup. Satu dokumen per grup: groupCalls/{groupId}.
 * Ada selama panggilan berlangsung; dihapus saat orang terakhir keluar.
 */
export interface CallAI { id: string; name: string; model?: string; isAI: true }

export interface CallDoc {
  groupId: string;
  title: string;
  startedBy: string;
  startedByName: string;
  startedAt: number;
  memberIds: string[];   // anggota grup saat panggilan dibuat (dipakai rules + listener)
  joined: string[];      // uid manusia yang sedang di panggilan
  ais: CallAI[];         // AI yang ikut panggilan (bisa sebagian dari AI di grup)
  ringFor: string[];     // siapa yang sedang "dihubungi"
  ringAt: number;        // kapan terakhir menghubungi
  beat: number;          // detak jantung: dianggap mati kalau > CALL_STALE_MS tanpa detak
}

export const CALL_STALE_MS = 60000;  // tanpa detak selama ini → panggilan dianggap sudah mati
export const RING_MS = 45000;        // lama notifikasi berdering
export const BEAT_MS = 20000;
export const MAX_CALL_PEOPLE = 5;   // maksimal manusia dalam satu panggilan (AI tidak dihitung)

const ref = (groupId: string) => doc(db, 'groupCalls', groupId);
const toCallAI = (p: GroupParticipant): CallAI => ({ id: p.id, name: p.name, ...(p.model ? { model: p.model } : {}), isAI: true });

export const isCallAlive = (c: CallDoc | undefined | null, now = Date.now()): c is CallDoc =>
  !!c && c.joined.length > 0 && now - c.beat < CALL_STALE_MS;

/** Mulai panggilan: AI yang ada di grup langsung ikut. Kalau masih ada panggilan hidup, cukup bergabung. */
export async function startCall(group: GroupSession, me: { uid: string; name: string }, existing?: CallDoc | null) {
  if (isCallAlive(existing)) { await joinCall(group.id, me.uid); return; }
  const memberIds = group.memberIds && group.memberIds.length ? group.memberIds : [me.uid];
  const now = Date.now();
  const data: CallDoc = {
    groupId: group.id,
    title: group.title,
    startedBy: me.uid,
    startedByName: me.name,
    startedAt: now,
    memberIds,
    joined: [me.uid],
    ais: group.participants.filter(p => p.isAI).map(toCallAI),
    ringFor: memberIds.filter(id => id !== me.uid),
    ringAt: now,
    beat: now,
  };
  await setDoc(ref(group.id), data);
}

/** Panggilan yang sedang kita akhiri (dipakai kartu atas supaya tidak berkedip). */
const ending = new Set<string>();
const endingSubs = new Set<() => void>();
function markEnding(groupId: string, on: boolean) {
  if (on === ending.has(groupId)) return;
  if (on) ending.add(groupId); else ending.delete(groupId);
  endingSubs.forEach(f => f());
}
export const isCallEnding = (groupId: string) => ending.has(groupId);
export function subscribeEnding(f: () => void) { endingSubs.add(f); return () => { endingSubs.delete(f); }; }

export async function joinCall(groupId: string, uid: string) {
  markEnding(groupId, false);
  const snap = await getDoc(ref(groupId));
  if (snap.exists()) {
    const j = ((snap.data() as CallDoc).joined || []);
    if (!j.includes(uid) && j.length >= MAX_CALL_PEOPLE) throw new Error('CALL_FULL');
  }
  await updateDoc(ref(groupId), { joined: arrayUnion(uid), beat: Date.now() });
}

/** Hapus sinyal suara/video milik saya yang tertinggal (sisa sambungan). */
async function clearMySignals(groupId: string, uid: string) {
  try {
    const col = collection(db, 'groupCalls', groupId, 'signals');
    for (const f of ['to', 'from'] as const) {
      const s = await getDocs(query(col, where(f, '==', uid)));
      await Promise.all(s.docs.map(d => deleteDoc(d.ref).catch(() => {})));
    }
  } catch { /* abaikan */ }
}

/** Keluar (atau mengeluarkan orang lain). Orang terakhir keluar → dokumen dihapus. */
export async function leaveCall(groupId: string, uid: string) {
  const mine = auth?.currentUser?.uid === uid;
  if (mine) markEnding(groupId, true); // kartu "panggilan berlangsung" langsung disembunyikan, tanpa menunggu Firestore
  try {
    const snap = await getDoc(ref(groupId));
    if (snap.exists()) {
      const c = snap.data() as CallDoc;
      const joined = (c.joined || []).filter(id => id !== uid);
      if (joined.length === 0) await deleteDoc(ref(groupId));
      else await updateDoc(ref(groupId), { joined, beat: Date.now() });
    }
  } catch (e) { console.error('Gagal keluar panggilan', e); }
  if (mine) window.setTimeout(() => markEnding(groupId, false), 1500);
  // sisa sinyal dibersihkan belakangan (tidak menahan tampilan)
  if (auth?.currentUser?.uid === uid) clearMySignals(groupId, uid).catch(() => {});
}

/** Hubungi satu anggota (berdering lagi di perangkatnya). */
export const ringMember = (groupId: string, uid: string) =>
  updateDoc(ref(groupId), { ringFor: [uid], ringAt: Date.now() });

export const heartbeat = (groupId: string) =>
  updateDoc(ref(groupId), { beat: Date.now() }).catch(() => {});

export async function addCallAI(groupId: string, ai: GroupParticipant) {
  const snap = await getDoc(ref(groupId));
  if (!snap.exists()) return;
  const cur = ((snap.data() as CallDoc).ais || []);
  if (cur.some(a => a.id === ai.id || a.name.toLowerCase() === ai.name.toLowerCase())) return;
  await updateDoc(ref(groupId), { ais: [...cur, toCallAI(ai)] });
}

export async function removeCallAI(groupId: string, aiId: string) {
  const snap = await getDoc(ref(groupId));
  if (!snap.exists()) return;
  const cur = ((snap.data() as CallDoc).ais || []);
  await updateDoc(ref(groupId), { ais: cur.filter(a => a.id !== aiId) });
}
