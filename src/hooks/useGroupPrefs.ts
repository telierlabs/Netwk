import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { GroupSession } from '../types';

// Preferensi daftar Collaboration per akun, disimpan di Firestore: groupPrefs/{uid}
// → sinkron di semua perangkat. localStorage dipakai sebagai cache supaya tampil instan / saat offline.
// fav / pin / arch : id grup
// read             : id grup → waktu terakhir dibaca (ms)
// flag             : id grup yang ditandai "belum dibaca" manual
// cleared          : id grup → batas "bersihkan obrolan" (pesan sebelum waktu ini disembunyikan untuk akun ini)
interface Prefs {
  fav: string[];
  pin: string[];
  arch: string[];
  read: Record<string, number>;
  flag: string[];
  cleared: Record<string, number>;
}

const EMPTY: Prefs = { fav: [], pin: [], arch: [], read: {}, flag: [], cleared: {} };
const keyOf = (uid: string) => `cylen_group_prefs_${uid}`;

const load = (uid?: string | null): Prefs => {
  if (!uid) return EMPTY;
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(keyOf(uid)) || '{}') };
  } catch {
    return EMPTY;
  }
};

const persistLocal = (uid: string, p: Prefs) => {
  try { localStorage.setItem(keyOf(uid), JSON.stringify(p)); } catch { /* abaikan */ }
};

// Cache batas "bersihkan obrolan", dibaca useGroupChat (limitToJoin) tanpa lewat React
const cache = { uid: '', cleared: {} as Record<string, number> };
const setCache = (uid: string, cleared: Record<string, number>) => { cache.uid = uid; cache.cleared = cleared; };
export const getClearedAt = (uid: string, groupId: string): number =>
  cache.uid === uid ? Number(cache.cleared[groupId] || 0) : Number(load(uid).cleared[groupId] || 0);

const asArr = (x: any): string[] => (Array.isArray(x) ? x.filter(i => typeof i === 'string') : []);
const maxMap = (a: Record<string, number>, b: Record<string, number>) => {
  const out = { ...a };
  Object.keys(b).forEach(k => { out[k] = Math.max(out[k] || 0, Number(b[k]) || 0); });
  return out;
};
const toArr = (x: string | string[]) => (Array.isArray(x) ? x : [x]);
const setIn = (list: string[], ids: string[], on: boolean) =>
  on ? Array.from(new Set([...list, ...ids])) : list.filter(x => !ids.includes(x));

export function useGroupPrefs(groups: GroupSession[], uid?: string | null, openGroupId?: string | null) {
  const [prefs, setPrefs] = useState<Prefs>(() => load(uid));
  const [ready, setReady] = useState(false);
  const ref = useRef(prefs);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Kirim ke Firestore (ditunda supaya tidak menulis tiap pesan masuk)
  const flush = useCallback(() => {
    if (!uid || !dirty.current) return;
    dirty.current = false;
    setDoc(doc(db, 'groupPrefs', uid), ref.current, { merge: true }).catch(e => {
      dirty.current = true;
      console.warn('Gagal menyimpan preferensi Collaboration', e);
    });
  }, [uid]);

  const commit = useCallback((fn: (p: Prefs) => Prefs) => {
    const next = fn(ref.current);
    ref.current = next;
    setPrefs(next);
    if (uid) {
      persistLocal(uid, next);
      setCache(uid, next.cleared);
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 1200);
    }
  }, [uid, flush]);

  // Sinkron realtime dengan Firestore
  useEffect(() => {
    setReady(false);
    if (!uid) return;
    const local = load(uid);
    ref.current = local;
    setPrefs(local);
    setCache(uid, local.cleared);

    const unsub = onSnapshot(
      doc(db, 'groupPrefs', uid),
      snap => {
        if (snap.metadata.hasPendingWrites) return; // gema dari tulisan kita sendiri
        const cur = ref.current;
        let next = cur;
        if (snap.exists()) {
          const d: any = snap.data();
          const keep = dirty.current; // ada perubahan lokal yang belum terkirim → daftar lokal menang
          next = {
            fav: keep ? cur.fav : asArr(d.fav),
            pin: keep ? cur.pin : asArr(d.pin),
            arch: keep ? cur.arch : asArr(d.arch),
            flag: keep ? cur.flag : asArr(d.flag),
            read: maxMap(cur.read, d.read || {}),
            cleared: maxMap(cur.cleared, d.cleared || {}),
          };
        }
        const changed = Object.keys(next.cleared).filter(id => (next.cleared[id] || 0) > (cur.cleared[id] || 0));
        ref.current = next;
        setPrefs(next);
        persistLocal(uid, next);
        setCache(uid, next.cleared);
        // batas bersihkan obrolan berubah dari perangkat lain → saring ulang pesan grup itu
        changed.forEach(id => window.dispatchEvent(new CustomEvent('group-cleared', { detail: { id } })));
        setReady(true);
      },
      err => {
        console.warn('Preferensi Collaboration tidak bisa disinkron', err);
        setReady(true); // tetap jalan secara lokal
      }
    );

    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onHide);
      if (timer.current) clearTimeout(timer.current);
      flush();
    };
  }, [uid, flush]);

  // Grup yang baru pertama kali terlihat: anggap semua pesan lama sudah dibaca (patokan = sekarang).
  // Menunggu snapshot pertama supaya tidak menimpa data dari perangkat lain.
  useEffect(() => {
    if (!uid || !ready) return;
    const missing = groups.filter(g => prefs.read[g.id] === undefined);
    if (missing.length === 0) return;
    commit(p => {
      const read = { ...p.read };
      missing.forEach(g => { if (read[g.id] === undefined) read[g.id] = Date.now(); });
      return { ...p, read };
    });
  }, [groups, prefs.read, uid, ready, commit]);

  // Jumlah pesan masuk (dari orang lain / AI) sejak terakhir dibaca
  const unread = useMemo(() => {
    const out: Record<string, number> = {};
    for (const g of groups) {
      const since = prefs.read[g.id];
      let n = 0;
      if (since !== undefined) {
        const msgs = g.messages || [];
        for (let i = msgs.length - 1; i >= 0; i--) {
          const m: any = msgs[i];
          if (typeof m.at !== 'number') continue;
          if (m.at <= since) break;
          if (m.role === 'system' || m.notice) continue;
          if (m.senderId && m.senderId === uid) continue;
          if (m.role === 'user' && !m.senderId) continue;
          n++;
        }
      }
      if (!n && prefs.flag.includes(g.id)) n = 1;
      if (n) out[g.id] = n;
    }
    return out;
  }, [groups, prefs.read, prefs.flag, uid]);

  const favorites = useMemo(() => new Set(prefs.fav), [prefs.fav]);
  const pinned = useMemo(() => new Set(prefs.pin), [prefs.pin]);
  const archived = useMemo(() => new Set(prefs.arch), [prefs.arch]);

  const markRead = useCallback((ids: string | string[]) => {
    const list = toArr(ids);
    const now = Date.now();
    commit(p => ({
      ...p,
      read: { ...p.read, ...Object.fromEntries(list.map(id => [id, now])) },
      flag: p.flag.filter(f => !list.includes(f)),
    }));
  }, [commit]);

  const markUnread = useCallback((ids: string | string[]) => {
    const list = toArr(ids);
    commit(p => ({ ...p, flag: setIn(p.flag, list, true) }));
  }, [commit]);

  const setFavorite = useCallback((ids: string | string[], on: boolean) => {
    commit(p => ({ ...p, fav: setIn(p.fav, toArr(ids), on) }));
  }, [commit]);

  const setPinned = useCallback((ids: string | string[], on: boolean) => {
    commit(p => ({ ...p, pin: setIn(p.pin, toArr(ids), on) }));
  }, [commit]);

  const setArchived = useCallback((ids: string | string[], on: boolean) => {
    const list = toArr(ids);
    // grup yang diarsipkan otomatis dilepas dari pin
    commit(p => ({ ...p, arch: setIn(p.arch, list, on), pin: on ? setIn(p.pin, list, false) : p.pin }));
  }, [commit]);

  // +3000: limitToJoin memberi toleransi 3 detik ke belakang, jadi batasnya digeser supaya pesan terakhir ikut hilang
  const clearChat = useCallback((ids: string | string[]) => {
    const list = toArr(ids);
    const now = Date.now();
    commit(p => ({
      ...p,
      cleared: { ...p.cleared, ...Object.fromEntries(list.map(id => [id, now + 3000])) },
      read: { ...p.read, ...Object.fromEntries(list.map(id => [id, now])) },
      flag: p.flag.filter(f => !list.includes(f)),
    }));
    list.forEach(id => window.dispatchEvent(new CustomEvent('group-cleared', { detail: { id } })));
  }, [commit]);

  // Chat grup sedang dibuka: semua pesan dianggap sudah dibaca, termasuk yang masuk selagi dibuka
  const openCount = openGroupId ? (groups.find(g => g.id === openGroupId)?.messages.length ?? 0) : 0;
  useEffect(() => {
    if (openGroupId && ready) markRead(openGroupId);
  }, [openGroupId, openCount, ready, markRead]);
  // ...dan sekali lagi saat chat ditutup (jawaban AI yang masih mengalir)
  useEffect(() => {
    if (!openGroupId) return;
    return () => { markRead(openGroupId); };
  }, [openGroupId, markRead]);

  return { unread, favorites, pinned, archived, markRead, markUnread, setFavorite, setPinned, setArchived, clearChat };
}

export type GroupPrefs = ReturnType<typeof useGroupPrefs>;
