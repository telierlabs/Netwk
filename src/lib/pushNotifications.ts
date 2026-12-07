// src/lib/pushNotifications.ts
// Mengaktifkan / mematikan notifikasi push (Firebase Cloud Messaging) di browser ini.
// Token HP/browser disimpan di Firestore: users/{uid}/fcmTokens/{token}
// (sudah tercakup rules "users/{userId}/{document=**}", jadi nggak perlu ubah rules).
import { getMessaging, getToken, deleteToken, isSupported, onMessage } from 'firebase/messaging';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { app, auth, db } from './firebase';

export type PushStatus = 'unsupported' | 'off' | 'on' | 'denied';

// Scope khusus supaya service worker notifikasi TIDAK menimpa service worker PWA lo (vite-plugin-pwa)
const SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const flagKey = (uid?: string | null) => `cylen_push_${uid || 'anon'}`;

// Promise yang menggantung (jaringan lambat / offline) nggak boleh bikin tombol "Mengaktifkan…" nyangkut selamanya.
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(id); resolve(v); }, (e) => { clearTimeout(id); reject(e); });
  });

export function getPushStatus(uid?: string | null): PushStatus {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  try {
    if (Notification.permission === 'granted' && localStorage.getItem(flagKey(uid)) === '1') return 'on';
  } catch { /* abaikan */ }
  return 'off';
}

async function waitForActive(reg: ServiceWorkerRegistration) {
  if (reg.active) return;
  const sw = reg.installing || reg.waiting;
  if (!sw) return;
  await new Promise<void>((resolve) => {
    sw.addEventListener('statechange', () => { if (sw.state === 'activated') resolve(); });
    setTimeout(resolve, 8000); // jaring pengaman
  });
}

// Saat web Cylen sedang TERBUKA di layar, Firebase tidak menampilkan notifikasi sendiri.
// Fungsi ini menampilkannya secara manual. Aman dipanggil berkali-kali (cuma jalan sekali).
let foregroundStarted = false;
export async function startForegroundPush(): Promise<void> {
  if (foregroundStarted) return;
  try {
    if (!app || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (!(await isSupported())) return;
    const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
    if (!reg) return;
    foregroundStarted = true;
    onMessage(getMessaging(app), (payload) => {
      const n = payload.notification;
      if (!n) return;
      // Telepon grup masuk: sudah ditampilkan banner di dalam app (IncomingCallBanner), jangan dobel dengan notifikasi sistem
      if ((payload.data as any)?.type === 'call') return;
      reg
        .showNotification(n.title || 'Cylen', {
          body: n.body || '',
          icon: 'https://www.cylenai.com/IMG_20260129_193319_637.webp',
          badge: 'https://www.cylenai.com/notif-badge.png',
        })
        .catch(() => {});
    });
  } catch (e) {
    console.warn('startForegroundPush gagal:', e);
  }
}

// Kalau enablePush dipanggil dua kali bersamaan (mis. penyembuhan otomatis saat login + saklar di halaman izin),
// keduanya berbagi satu proses yang sama, jadi service worker & token tidak didaftarkan dobel.
let enabling: Promise<{ status: PushStatus; message?: string }> | null = null;

export function enablePush(): Promise<{ status: PushStatus; message?: string }> {
  if (!enabling) {
    enabling = doEnablePush().finally(() => { enabling = null; });
  }
  return enabling;
}

async function doEnablePush(): Promise<{ status: PushStatus; message?: string }> {
  const uid = auth?.currentUser?.uid;
  if (!uid || !app) return { status: 'off', message: 'Masuk dulu ya.' };

  try {
    if (!(await isSupported())) {
      return { status: 'unsupported', message: 'Browser ini belum mendukung notifikasi.' };
    }
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
    if (!vapidKey) return { status: 'off', message: 'Notifikasi belum bisa diaktifkan saat ini.' };

    // Config Firebase dikirim lewat URL, karena service worker nggak bisa baca variabel VITE
    const params = new URLSearchParams({
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
    });

    // ⚡ Lebih cepat: service worker didaftarkan SELAGI popup izin tampil (jalan paralel)
    const permissionPromise = Notification.requestPermission();
    const registerPromise = navigator.serviceWorker
      .register(`/firebase-messaging-sw.js?${params.toString()}`, { scope: SW_SCOPE })
      .then(async (reg) => { await waitForActive(reg); return reg; });
    registerPromise.catch(() => {}); // cegah error "unhandled" kalau izin ditolak

    const perm = await permissionPromise;
    if (perm !== 'granted') {
      return { status: perm === 'denied' ? 'denied' : 'off', message: 'Izin notifikasi belum diberikan.' };
    }

    const reg = await registerPromise;
    const token = await withTimeout(
      getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: reg }),
      15000,
    );
    if (!token) return { status: 'off', message: 'Notifikasi belum bisa diaktifkan. Coba lagi nanti.' };

    // Token HARUS tersimpan di server dulu (1x coba ulang). Baru setelah itu perangkat ditandai aktif,
    // supaya tidak ada kondisi "terlihat aktif" padahal server tidak punya tujuan kirim.
    // Dikasih batas waktu: tulisan Firestore baru selesai kalau server membalas, jadi di jaringan buruk
    // dulu bisa menggantung tanpa akhir.
    const saveToken = () =>
      withTimeout(
        setDoc(doc(db, 'users', uid, 'fcmTokens', token), {
          token,
          createdAt: Date.now(),
          userAgent: navigator.userAgent.slice(0, 200),
        }),
        10000,
      );
    try { await saveToken(); }
    catch { await new Promise((r) => setTimeout(r, 1500)); await saveToken(); }

    try { localStorage.setItem(flagKey(uid), '1'); } catch { /* abaikan */ }
    startForegroundPush();
    return { status: 'on' };
  } catch (e) {
    console.error('enablePush gagal:', e);
    return { status: 'off', message: 'Notifikasi belum bisa diaktifkan. Coba lagi nanti.' };
  }
}

// Izin notifikasi sudah diberikan (mis. dari pengaturan profil / browser) tapi penanda lokal hilang atau
// token belum terdaftar di perangkat ini? Daftarkan diam-diam (tanpa popup), supaya user tidak diminta mengaktifkan dua kali.
const OFF_KEY = 'cylen_perm_off'; // sama dengan PermissionsPage: user mematikan notifikasi lewat saklar di Cylen
const userTurnedOff = (): boolean => {
  try { return !!JSON.parse(localStorage.getItem(OFF_KEY) || '{}').notifications; } catch { return false; }
};

// Sekali per sesi (selama izin ada dan user tidak mematikannya di Cylen), pastikan token perangkat ini
// benar-benar ada di server. Penanda lokal saja tidak cukup: server menghapus token yang sudah basi,
// sehingga perangkat bisa terlihat aktif padahal tidak ada tujuan kirim notifikasi.
let syncing: Promise<PushStatus> | null = null;
let syncedFor = '';
export async function ensurePush(uid?: string | null): Promise<PushStatus> {
  const s = getPushStatus(uid);
  if (s === 'unsupported' || s === 'denied') return s;
  if (userTurnedOff()) return s;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return s;
  if (uid && syncedFor === uid && s === 'on') return 'on';
  if (!syncing) {
    syncing = enablePush()
      .then((r) => { if (r.status === 'on' && uid) syncedFor = uid; return r.status; })
      .catch(() => 'off' as PushStatus)
      .finally(() => { syncing = null; });
  }
  return syncing;
}

export async function disablePush(): Promise<void> {
  const uid = auth?.currentUser?.uid;
  try {
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
    const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
    if (app && reg && vapidKey) {
      const messaging = getMessaging(app);
      const token = await withTimeout(
        getToken(messaging, { vapidKey, serviceWorkerRegistration: reg }),
        10000,
      ).catch(() => null);
      if (token && uid) await withTimeout(deleteDoc(doc(db, 'users', uid, 'fcmTokens', token)), 8000).catch(() => {});
      await deleteToken(messaging).catch(() => {});
    }
  } catch (e) {
    console.error('disablePush gagal:', e);
  } finally {
    try { localStorage.removeItem(flagKey(uid)); } catch { /* abaikan */ }
    syncedFor = '';
  }
}
// Otomatis: begitu user login dan izin notifikasi sudah diberikan, pastikan token push terdaftar
// di perangkat ini (tanpa popup). Jalan sekali per login, jadi pengingat selalu punya tujuan kirim.
// Dijalankan saat browser idle supaya tidak bertabrakan dengan animasi / ketikan user.
if (typeof window !== 'undefined' && auth) {
  let healedFor = '';
  auth.onAuthStateChanged((u) => {
    if (!u || healedFor === u.uid) return;
    healedFor = u.uid;
    setTimeout(() => {
      const run = () => { ensurePush(u.uid).then((st) => { if (st === 'on') startForegroundPush(); }).catch(() => {}); };
      const w = window as any;
      if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 5000 });
      else run();
    }, 2500);
  });
}
