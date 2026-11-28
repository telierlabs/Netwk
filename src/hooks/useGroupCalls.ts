import { useSyncExternalStore } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { CallDoc } from '../lib/groupCall';

// Satu listener untuk seluruh app: panggilan aktif di semua grup tempat kita jadi anggota.
// (tanpa filter status di query → tidak perlu index gabungan; dokumen dihapus saat panggilan selesai)
let calls: Record<string, CallDoc> = {};
const listeners = new Set<() => void>();
let unsub: (() => void) | null = null;
let started = false;

const emit = () => listeners.forEach(l => l());

const attach = (uid: string) => {
  unsub?.();
  unsub = onSnapshot(
    query(collection(db, 'groupCalls'), where('memberIds', 'array-contains', uid)),
    (snap) => {
      const next: Record<string, CallDoc> = {};
      snap.forEach(d => { const c = d.data() as CallDoc; next[c.groupId || d.id] = c; });
      calls = next;
      emit();
    },
    () => { /* rules belum dipublish / offline: abaikan */ }
  );
};

const start = () => {
  if (started) return;
  started = true;
  auth.onAuthStateChanged(user => {
    unsub?.(); unsub = null; calls = {}; emit();
    if (user) attach(user.uid);
  });
};

const subscribe = (cb: () => void) => { start(); listeners.add(cb); return () => { listeners.delete(cb); }; };
const getSnapshot = () => calls;

export function useGroupCalls() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
