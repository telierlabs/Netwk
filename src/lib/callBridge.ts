// Jembatan kecil: banner telepon masuk (global) → App.tsx pindah ke grup → GroupChatPage membuka layar zoom.
let pending: string | null = null;
export const OPEN_CALL_EVENT = 'cylen-open-call';

export function requestOpenCall(groupId: string, zoom = true) {
  if (zoom) pending = groupId; // zoom=false: cuma pindah ke grupnya (mis. dari notifikasi "panggilan tak terjawab")
  window.dispatchEvent(new CustomEvent(OPEN_CALL_EVENT, { detail: { groupId } }));
}
/** Ambil permintaan buka panggilan untuk grup ini (sekali pakai). */
export function takePendingCall(groupId: string): boolean {
  if (pending === groupId) { pending = null; return true; }
  return false;
}
