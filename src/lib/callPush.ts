import { auth } from './firebase';

/** Minta server mengirim push "telepon masuk" ke anggota grup (lewat FCM yang sama dengan notifikasi Automasi). */
export async function pushCall(groupId: string): Promise<void> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/call-notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ groupId }),
    });
  } catch { /* push gagal tidak boleh menggagalkan panggilan */ }
}
