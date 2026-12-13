// src/hooks/useDailyLimit.ts
// Baca jatah chat harian dari Firestore (quota/{uid}), realtime. Yang menulis dokumen ini cuma server (api/chat-gate.ts).
import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { useSubscription } from './useSubscription';

// 🔓 SAKLAR BATAS HARIAN di tampilan. HARUS SAMA dengan BATASI_HARIAN di api/chat-gate.ts.
// false = kartu "batas habis" tidak pernah muncul (masa tes).
const BATASI_HARIAN = false;

// Hari dihitung per WIB (UTC+7), sama dengan server
const wibDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

interface QuotaDoc { day: string; used: number; limit: number; plan: string }

export interface DailyLimitState {
  reached: boolean; // true = jatah hari ini habis (kolom ketik berubah jadi kartu batas)
  used: number;
  limit: number;
  plan: string;
}

export function useDailyLimit(): DailyLimitState {
  const sub = useSubscription();
  const [q, setQ] = useState<QuotaDoc | null>(null);
  const [today, setToday] = useState(wibDay);

  // lewat tengah malam WIB → jatah otomatis dianggap baru lagi
  useEffect(() => {
    const id = window.setInterval(() => setToday(wibDay()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let unsubSnap: (() => void) | null = null;
    const unsubAuth = auth?.onAuthStateChanged((user: any) => {
      unsubSnap?.();
      unsubSnap = null;
      setQ(null);
      if (!user) return;
      unsubSnap = onSnapshot(
        doc(db, 'quota', user.uid),
        (snap) => {
          const d: any = snap.exists() ? snap.data() : null;
          setQ(d ? { day: String(d.day), used: Number(d.used) || 0, limit: Number(d.limit) || 0, plan: String(d.plan || 'free') } : null);
        },
        () => setQ(null),
      );
    });
    return () => { unsubSnap?.(); unsubAuth?.(); };
  }, []);

  // hanya dianggap "habis" kalau datanya untuk hari ini DAN untuk paket yang sekarang
  // (kalau baru upgrade, kartu hilang dulu; server yang memutuskan lagi di pesan berikutnya)
  const valid = !!q && q.day === today && q.plan === sub.plan;
  const used = valid ? q!.used : 0;
  const limit = valid ? q!.limit : 0;
  return { reached: BATASI_HARIAN && valid && limit > 0 && used >= limit, used, limit, plan: sub.plan };
}
