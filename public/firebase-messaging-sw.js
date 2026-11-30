// public/firebase-messaging-sw.js
// Service worker notifikasi (Firebase Cloud Messaging). Config dikirim lewat query URL oleh enablePush().
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

const q = new URL(self.location.href).searchParams;
firebase.initializeApp({
  apiKey: q.get('apiKey') || '',
  authDomain: q.get('authDomain') || '',
  projectId: q.get('projectId') || '',
  messagingSenderId: q.get('messagingSenderId') || '',
  appId: q.get('appId') || '',
});
// Pesan push (notification payload) ditampilkan otomatis oleh Firebase.
firebase.messaging();

// Ketuk notifikasi LOKAL buatan app (panggilan berlangsung): fokus ke tab Cylen lalu buka zoom-nya.
// (Notifikasi push dari server ditangani Firebase sendiri lewat fcmOptions.link.)
self.addEventListener('notificationclick', (event) => {
  const d = event.notification && event.notification.data;
  if (!d || d.cylen !== 'open-call') return;
  event.stopImmediatePropagation();
  event.notification.close();
  const groupId = String(d.groupId || '');
  const zoom = d.zoom !== false;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = list.find((c) => c.url.indexOf(self.location.origin) === 0) || list[0];
    if (win) {
      try { await win.focus(); } catch (e) { /* abaikan */ }
      win.postMessage({ cylen: 'open-call', groupId, zoom });
      return;
    }
    const url = zoom ? `/?call=${encodeURIComponent(groupId)}` : `/?group=${encodeURIComponent(groupId)}`;
    await self.clients.openWindow(url);
  })());
});
