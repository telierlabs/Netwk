// Notifikasi sistem (bar notifikasi HP) untuk panggilan yang sedang berlangsung.
// Muncul saat app berpindah ke latar belakang / user keluar dari Chrome, hilang saat kembali atau panggilan berakhir.
// Memakai service worker notifikasi yang sama dengan push (scope khusus), jadi izin & ikonnya sama.
const SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const TAG = 'cylen-call-ongoing';
const ICON = 'https://www.cylenai.com/IMG_20260129_193319_637.webp';
const BADGE = 'https://www.cylenai.com/notif-badge.png';

// sama dengan pushNotifications.ts: user bisa mematikan notifikasi lewat saklar di Cylen
const userTurnedOff = (): boolean => {
  try { return !!JSON.parse(localStorage.getItem('cylen_perm_off') || '{}').notifications; } catch { return false; }
};

async function getReg(): Promise<ServiceWorkerRegistration | null> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    return (await navigator.serviceWorker.getRegistration(SW_SCOPE)) ?? null;
  } catch { return null; }
}

export async function showOngoingCall(o: { groupId: string; title: string; count: number; startedAt: number }): Promise<void> {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || userTurnedOff()) return;
    const reg = await getReg();
    if (!reg) return;
    await reg.showNotification(o.title || 'Panggilan grup', {
      body: `Panggilan berlangsung · ${o.count} peserta · ketuk untuk kembali`,
      icon: ICON,
      badge: BADGE,
      tag: TAG,
      requireInteraction: true,
      silent: true,
      renotify: false,
      timestamp: o.startedAt,
      data: { cylen: 'open-call', groupId: o.groupId, zoom: true },
    } as NotificationOptions);
  } catch { /* notifikasi gagal tidak boleh mengganggu panggilan */ }
}

export async function clearOngoingCall(): Promise<void> {
  try {
    const reg = await getReg();
    if (!reg) return;
    (await reg.getNotifications({ tag: TAG })).forEach(n => n.close());
  } catch { /* abaikan */ }
}
