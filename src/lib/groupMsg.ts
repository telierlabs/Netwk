// ─────────────────────────────────────────────
// GROUP MSG — src/lib/groupMsg.ts  (FILE BARU)
// Urusan hapus pesan di chat grup:
//   • msgKey(m)  : id stabil sebuah pesan (mid / rid / waktu kirim + pengirim) — dipakai "hapus untuk saya", pin, dan hapus untuk semua
//   • deleteGroupMessageForAll : pesan DIGANTI tanda "dihapus" (bukan dibuang dari array), jadi bekasnya tampil di semua layar
//       - admin boleh menghapus pesan siapa pun (termasuk jawaban AI / pesan dari zoom)
//       - anggota biasa hanya boleh menghapus pesannya sendiri
//   • dismissGroupNotices : kartu gagal AI lama disembunyikan (ditandai dismissed), tidak lagi dibuang lewat arrayRemove
// Semua lewat transaksi supaya tidak menimpa pesan lain yang masuk bersamaan (mis. jawaban AI).
// ─────────────────────────────────────────────
import { doc, runTransaction } from 'firebase/firestore';
import { auth, db } from './firebase';

export const msgKey = (m: any): string => {
  if (!m) return '';
  if (m.mid) return String(m.mid);
  if (m.rid) return String(m.rid);
  if (typeof m.at === 'number') return `${m.at}-${m.senderId || m.role}`;
  return '';
};

/** Pesan biasa yang bisa dibuka popup-nya (bukan pesan sistem / kartu gagal / yang sudah dihapus). */
export const isRealMsg = (m: any): boolean => !!m && m.role !== 'system' && !m.notice && !m.deleted && !!msgKey(m);

export async function deleteGroupMessageForAll(groupId: string, key: string, myName: string): Promise<boolean> {
  const uid = auth.currentUser?.uid;
  if (!uid || !groupId || !key) return false;
  const ref = doc(db, 'groups', groupId);
  try {
    return await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return false;
      const data: any = snap.data();
      const msgs: any[] = Array.isArray(data.messages) ? data.messages : [];
      const idx = msgs.findIndex(m => msgKey(m) === key);
      if (idx < 0) return false;
      const m = msgs[idx];
      const isAdmin = data.createdBy === uid || (Array.isArray(data.admins) && data.admins.includes(uid));
      if (!isAdmin && m.senderId !== uid) return false; // anggota biasa: hanya pesannya sendiri
      if (m.deleted) return true;
      // Isi, foto, dokumen, sumber, dll dikosongkan. Yang tersisa cuma penanda siapa / kapan, supaya urutan & kartu panggilan tidak bergeser.
      const tomb = JSON.parse(JSON.stringify({
        role: m.role,
        content: '',
        images: [],
        timestamp: m.timestamp,
        at: m.at,
        senderId: m.senderId,
        senderName: m.senderName,
        rid: m.rid,
        deleted: true,
        deletedBy: uid,
        deletedByName: myName,
        deletedByAdmin: isAdmin && m.senderId !== uid,
      }));
      tx.update(ref, { messages: msgs.map((x, i) => (i === idx ? tomb : x)) });
      return true;
    });
  } catch (e) {
    console.error('Gagal menghapus pesan untuk semua', e);
    return false;
  }
}

export async function dismissGroupNotices(groupId: string): Promise<void> {
  if (!groupId) return;
  const ref = doc(db, 'groups', groupId);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const msgs: any[] = Array.isArray((snap.data() as any).messages) ? (snap.data() as any).messages : [];
    if (!msgs.some(m => m?.notice && !m.dismissed)) return;
    tx.update(ref, { messages: msgs.map(m => (m?.notice && !m.dismissed ? { ...m, dismissed: true } : m)) });
  });
}
