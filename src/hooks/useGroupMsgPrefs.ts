// ─────────────────────────────────────────────
// GROUP MSG PREFS — src/hooks/useGroupMsgPrefs.ts  (FILE BARU)
// Preferensi pesan PRIBADI per akun per grup, disimpan di Firestore: users/{uid}/groupMsgPrefs/{groupId}
// (sudah tercakup rules `users/{userId}/{document=**}`, jadi tidak perlu rules baru)
//   hidden : kunci pesan yang "dihapus untuk saya" (hanya hilang di layar akun ini; di layar orang lain tetap ada)
//   pins   : kunci pesan yang di-pin (pribadi)
// Pakai arrayUnion / arrayRemove, jadi aman walau dipakai dari dua perangkat sekaligus.
// ─────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useState } from 'react';
import { arrayRemove, arrayUnion, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

const arr = (x: any): string[] => (Array.isArray(x) ? x.filter(i => typeof i === 'string') : []);

export function useGroupMsgPrefs(groupId?: string | null, uid?: string | null) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [pins, setPins] = useState<string[]>([]);

  useEffect(() => {
    setHidden([]);
    setPins([]);
    if (!uid || !groupId) return;
    const unsub = onSnapshot(
      doc(db, 'users', uid, 'groupMsgPrefs', groupId),
      snap => {
        const d: any = snap.exists() ? snap.data() : {};
        setHidden(arr(d.hidden));
        setPins(arr(d.pins));
      },
      () => { /* offline / belum ada akses: abaikan */ }
    );
    return unsub;
  }, [uid, groupId]);

  const hide = useCallback((keys: string[]) => {
    if (!uid || !groupId || keys.length === 0) return;
    setHidden(cur => Array.from(new Set([...cur, ...keys])));
    setDoc(doc(db, 'users', uid, 'groupMsgPrefs', groupId), { hidden: arrayUnion(...keys) }, { merge: true }).catch(e => console.warn('Gagal menyimpan hapus-untuk-saya', e));
  }, [uid, groupId]);

  const togglePin = useCallback((key: string) => {
    if (!uid || !groupId || !key) return;
    const on = !pins.includes(key);
    setPins(cur => (on ? [...cur, key] : cur.filter(k => k !== key)));
    setDoc(doc(db, 'users', uid, 'groupMsgPrefs', groupId), { pins: on ? arrayUnion(key) : arrayRemove(key) }, { merge: true }).catch(e => console.warn('Gagal menyimpan pin', e));
  }, [uid, groupId, pins]);

  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const pinSet = useMemo(() => new Set(pins), [pins]);

  return { hiddenSet, pinSet, hide, togglePin };
}
