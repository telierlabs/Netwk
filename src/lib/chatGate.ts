// src/lib/chatGate.ts
// Minta izin ke server (api/chat-gate) sebelum kirim pesan ke AI. Server yang menghitung jatah harian
// dan memberi TIKET; tiket itu wajib dibawa saat memanggil AI lewat /api/ai.
import { auth } from './firebase';

// Saklar darurat: false = lewati gerbang. Kalau dimatikan, set juga REQUIRE_TICKET = false di api/ai.ts.
export const GATE_ENABLED = true;

let currentTicket = '';
// Grup yang sedang memakai tiket ini (kosong = chat pribadi). Berpindah bersama tiket; server yang memverifikasi anggota & aturan Kelola AI.
let currentGroup = '';
export const getGateGroup = () => currentGroup;
// Penanda: gambar yang diminta sedang untuk DOKUMEN (jatah gambar dokumen terpisah dari gambar biasa)
let docImgDepth = 0;
export const isDocImgMode = () => docImgDepth > 0;
export async function withDocImages<T>(fn: () => Promise<T>): Promise<T> { docImgDepth++; try { return await fn(); } finally { docImgDepth--; } }
export const getTicket = () => currentTicket;

export interface GateResult {
  ok: boolean;
  reason?: 'limit' | 'error' | 'auth';
  used?: number;
  limit?: number;
  plan?: string;
  ticket?: string;
}

export async function consumeQuota(groupId?: string): Promise<GateResult> {
  if (!GATE_ENABLED) return { ok: true };
  try {
    const token = await auth?.currentUser?.getIdToken();
    if (!token) return { ok: false, reason: 'auth' };
    const r = await fetch('/api/chat-gate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, ...(groupId ? { 'X-Cylen-Group': groupId } : {}) },
    });
    const j: any = await r.json().catch(() => ({}));
    if (r.ok && j?.ok) {
      if (j.ticket) { currentTicket = String(j.ticket); currentGroup = groupId || ''; }
      return j as GateResult;
    }
    if (r.status === 429) return { ...j, ok: false, reason: 'limit' };
    return { ok: false, reason: 'error' };
  } catch {
    // gagal menghubungi server → ditolak (bukan dibiarkan lolos)
    return { ok: false, reason: 'error' };
  }
}
