// src/hooks/useSubscription.ts  (FILE BARU)
// Baca status langganan user dari Firestore (subscriptions/{uid}), realtime.
// Yang nulis dokumen ini cuma server (api/doku-notify.ts) setelah DOKU konfirmasi bayar.
import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';

export type PlanId = 'free' | 'lite' | 'plus' | 'pro';

export interface SubscriptionState {
  plan: PlanId;          // 'free' kalau belum / sudah habis
  isActive: boolean;     // true kalau paket berbayar masih berlaku
  expiresAt: number | null; // ms
  daysLeft: number;      // sisa hari (dibulatkan ke atas)
  loading: boolean;
}

const FREE: SubscriptionState = { plan: 'free', isActive: false, expiresAt: null, daysLeft: 0, loading: false };

export function useSubscription(): SubscriptionState {
  const [state, setState] = useState<SubscriptionState>({ ...FREE, loading: true });

  useEffect(() => {
    let unsubSnap: (() => void) | null = null;

    const unsubAuth = auth?.onAuthStateChanged((user: any) => {
      unsubSnap?.();
      unsubSnap = null;

      if (!user) { setState(FREE); return; }

      // user baru masuk → tandai 'sedang memuat' sampai data langganannya benar-benar datang
      // (supaya App tidak salah menampilkan notifikasi 'paket aktif' saat login)
      setState({ ...FREE, loading: true });

      unsubSnap = onSnapshot(
        doc(db, 'subscriptions', user.uid),
        (snap) => {
          if (!snap.exists()) { setState(FREE); return; }
          const d: any = snap.data();
          const exp: number | null = d?.expiresAt?.toMillis ? d.expiresAt.toMillis() : null;
          const valid = !!d?.active && !!exp && exp > Date.now();
          if (!valid) { setState(FREE); return; }
          const plan: PlanId = ['lite', 'plus', 'pro'].includes(d.planId) ? d.planId : 'free';
          setState({
            plan,
            isActive: plan !== 'free',
            expiresAt: exp,
            daysLeft: Math.max(0, Math.ceil(((exp as number) - Date.now()) / 86400000)),
            loading: false,
          });
        },
        (err) => {
          console.error('Gagal baca langganan:', err);
          setState(FREE);
        }
      );
    });

    return () => { unsubSnap?.(); unsubAuth?.(); };
  }, []);

  return state;
}
