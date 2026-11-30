import { doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, arrayUnion, collection, query, where } from 'firebase/firestore';
import { db, auth } from './firebase';
import { pushMissed } from './callPush';
import type { GroupSession, GroupParticipant } from '../types';

/**
 * Panggilan grup. Satu dokumen per grup: groupCalls/{groupId}.
 * Ada selama panggilan berlangsung; dihapus saat orang terakhir keluar.
 */
export interface CallAI { id: string; name: string; model?: string; isAI: true }

export interface CallDoc {
  groupId: string;
  callId?: string;       // id catatan riwayat panggilan ini (groupCalls/{groupId}/log/{callId})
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

/** Catatan riwayat panggilan: tampil sebagai kartu di chat grup (seperti riwayat telepon WhatsApp). */
export interface CallLog {
  id: string;
  groupId: string;
  startedBy: string;
  startedByName: string;
  startedAt: number;
  afterMsgs: number;          // kartu muncul setelah pesan ke-N (urutan pesan di grup saat panggilan dimulai)
  status: 'live' | 'ended' | 'missed';
  people: string[];           // uid manusia yang pernah bergabung
  ais: string[];              // nama AI yang ikut
  rang: number;               // berapa orang yang dihubungi
  ringIds?: string[];         // siapa saja yang dihubungi (untuk notifikasi panggilan tak terjawab)
  beat?: number;              // detak terakhir (dipakai kalau panggilan mati tanpa ditutup rapi)
  endedAt?: number;
}
export const logCol = (groupId: string) => collection(db, 'groupCalls', groupId, 'log');
const logRef = (groupId: string, callId?: string) => (callId ? doc(db, 'groupCalls', groupId, 'log', callId) : null);

/** Pilihan saat memulai: siapa yang dihubungi & AI mana yang ikut. */
export interface StartOpts { ringIds?: string[]; aiIds?: string[]; afterMsgs?: number }
const toCallAI = (p: GroupParticipant): CallAI => ({ id: p.id, name: p.name, ...(p.model ? { model: p.model } : {}), isAI: true });

export const isCallAlive = (c: CallDoc | undefined | null, now = Date.now()): c is CallDoc =>
  !!c && c.joined.length > 0 && now - c.beat < CALL_STALE_MS;

/** Mulai panggilan: AI yang ada di grup langsung ikut. Kalau masih ada panggilan hidup, cukup bergabung. */
export async function startCall(group: GroupSession, me: { uid: string; name: string }, existing?: CallDoc | null, opts: StartOpts = {}) {
  if (isCallAlive(existing)) { await joinCall(group.id, me.uid); return; }
  const memberIds = group.memberIds && group.memberIds.length ? group.memberIds : [me.uid];
  const now = Date.now();
  const callId = `${now}-${me.uid.slice(0, 6)}`;
  const ringFor = (opts.ringIds ?? memberIds.filter(id => id !== me.uid))
    .filter(id => id !== me.uid && memberIds.includes(id))
    .slice(0, MAX_CALL_PEOPLE - 1);
  const ais = group.participants.filter(p => p.isAI && (!opts.aiIds || opts.aiIds.includes(p.id))).map(toCallAI);
  const data: CallDoc = {
    groupId: group.id,
    callId,
    title: group.title,
    startedBy: me.uid,
    startedByName: me.name,
    startedAt: now,
    memberIds,
    joined: [me.uid],
    ais,
    ringFor,
    ringAt: now,
    beat: now,
  };
  await setDoc(ref(group.id), data);
  const log: CallLog = {
    id: callId, groupId: group.id, startedBy: me.uid, startedByName: me.name, startedAt: now,
    afterMsgs: opts.afterMsgs ?? 0, status: 'live', people: [me.uid], ais: ais.map(a => a.name), rang: ringFor.length, ringIds: ringFor, beat: now,
  };
  setDoc(logRef(group.id, callId)!, log).catch(() => {}); // riwayat gagal tersimpan tidak boleh menggagalkan panggilan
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
  const lr = snap.exists() ? logRef(groupId, (snap.data() as CallDoc).callId) : null;
  if (lr) updateDoc(lr, { people: arrayUnion(uid) }).catch(() => {});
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
      if (joined.length === 0) {
        await deleteDoc(ref(groupId));
        await finishLog(groupId, c);
      } else await updateDoc(ref(groupId), { joined, beat: Date.now() });
    }
  } catch (e) { console.error('Gagal keluar panggilan', e); }
  if (mine) window.setTimeout(() => markEnding(groupId, false), 1500);
  // sisa sinyal dibersihkan belakangan (tidak menahan tampilan)
  if (auth?.currentUser?.uid === uid) clearMySignals(groupId, uid).catch(() => {});
}

/** Tutup catatan riwayat: selesai (ada yang bergabung) atau tak terjawab (yang dihubungi tidak ada yang datang). */
export async function finishLog(groupId: string, c: CallDoc, endedAt = Date.now()) {
  const lr = logRef(groupId, c.callId);
  if (!lr) return;
  try {
    const cur = await getDoc(lr);
    const people = cur.exists() ? ((cur.data() as CallLog).people || []) : [c.startedBy];
    if (cur.exists() && (cur.data() as CallLog).status !== 'live') return;
    const missed = people.length <= 1 && (c.ringFor || []).length > 0;
    await updateDoc(lr, { status: missed ? 'missed' : 'ended', endedAt });
    if (missed && auth?.currentUser?.uid === c.startedBy) pushMissed(groupId, c.callId!);   // yang tadi dihubungi dapat notifikasi "tak terjawab"
  } catch { /* abaikan */ }
}

/** Hubungi satu anggota (berdering lagi di perangkatnya). */
export const ringMember = (groupId: string, uid: string) =>
  updateDoc(ref(groupId), { ringFor: [uid], ringAt: Date.now() });

export const heartbeat = (groupId: string, callId?: string) => {
  const now = Date.now();
  const lr = logRef(groupId, callId);
  if (lr) updateDoc(lr, { beat: now }).catch(() => {});
  return updateDoc(ref(groupId), { beat: now }).catch(() => {});
};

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
