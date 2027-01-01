// Simpan sebagai: src/lib/agentActions.ts  (FILE BARU / GANTI isi file yang tadi)
// Pengganti window.confirm untuk aksi agent. Dipakai chat pribadi DAN chat grup.
// runAgentAction() menaruh satu kartu izin, menunggu user klik Izinkan / Tolak, lalu menjalankan aksinya.
// Status kartu (menunggu → memproses → selesai) dibaca komponen lewat useAgentActions().
import { useSyncExternalStore } from 'react';
import { agentT } from './agentText';
import { agentIsRisky, agentRunTool, describeAgentCall, parseAgentCall } from './agent';

export type AgentActionStatus = 'pending' | 'running' | 'done' | 'rejected' | 'error';

export interface AgentActionItem {
  id: string;
  tool: string;
  args: Record<string, any>;
  chatId: string | null;
  status: AgentActionStatus;
  description: string; // baris pertama = judul, sisanya = isi
  note?: string;       // keterangan kecil di bawah judul (mis. "hasilnya terlihat semua anggota grup")
  error?: string;
  createdAt: number;
}

export type AgentActionResult =
  | { ok: true; result: string }
  | { ok: false; reason: 'rejected' | 'error'; error?: string };

export interface RunAgentActionOptions {
  lang?: string;
  chatId?: string | null;
  forceApproval?: boolean; // true = aksi baca pun wajib disetujui (dipakai di grup)
  note?: string;
  keep?: boolean;          // true = kartu tidak hilang otomatis setelah selesai
}

let items: AgentActionItem[] = [];
const listeners = new Set<() => void>();
const waiting = new Map<string, (approved: boolean) => void>();
let seq = 0;

const emit = () => { listeners.forEach(l => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getSnapshot = () => items;
const patch = (id: string, p: Partial<AgentActionItem>) => {
  items = items.map(i => (i.id === id ? { ...i, ...p } : i));
  emit();
};
const removeLater = (id: string, ms: number) => {
  setTimeout(() => { items = items.filter(i => i.id !== id); emit(); }, ms);
};

export function useAgentActions(): AgentActionItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// true selama ada kartu izin yang menunggu / memproses / baru selesai di chat ini.
// Dipakai supaya loading "AI berpikir" disembunyikan saat kartu tampil, lalu muncul lagi setelah kartu hilang.
export function useAgentBusy(chatId?: string | null): boolean {
  const list = useAgentActions();
  return list.some(
    i => (chatId === undefined || i.chatId === chatId) && (i.status === 'pending' || i.status === 'running' || i.status === 'done'),
  );
}

// Pesan yang jelas meminta aksi di app (baca email, kirim email, lihat repo, dll) tidak perlu pencarian berita / web.
// Hanya dipakai kalau user memang sudah menyambungkan app.
const ACTION_VERB = /\b(cek|periksa|baca|lihat|tampilkan|buka|kirim|balas|teruskan|buat|bikin|cari|carikan|tulis|hapus|upload|unggah|jadwalkan|tambah|tambahkan|merge|deploy|salin|pindah)\b/i;
const APP_NOUN = /\b(e-?mail|gmail|surel|inbox|kotak masuk|draft|drive|google docs?|spreadsheet|sheets?|kalender|calendar|github|repo|repository|issue|pull request|commit|notion|canva|slack|outlook|youtube|instagram|reddit|discord|whatsapp|figma|vercel|netlify)\b/i;
export function looksLikeAgentRequest(text: string): boolean {
  return ACTION_VERB.test(text) && APP_NOUN.test(text);
}

export function approveAgentAction(id: string) {
  const r = waiting.get(id);
  if (r) { waiting.delete(id); r(true); }
}

export function rejectAgentAction(id: string) {
  const r = waiting.get(id);
  if (r) { waiting.delete(id); r(false); }
}

// Dipanggil saat user pindah chat: kartu yang masih menunggu dianggap ditolak supaya tidak menggantung.
export function cancelPendingAgentActions() {
  Array.from(waiting.keys()).forEach(id => rejectAgentAction(id));
}

export function clearAgentActions(chatId?: string | null) {
  items = chatId === undefined ? [] : items.filter(i => i.chatId !== chatId);
  emit();
}

// Sembunyikan tag [AGENT_TOOL: {...}] dari teks (yang lengkap maupun yang masih setengah ditulis)
const AGENT_TAG = '[AGENT_TOOL:';
export function hideAgentTag(text: string): string {
  let t = text;
  for (let guard = 0; guard < 4; guard++) {
    const start = t.indexOf(AGENT_TAG);
    if (start === -1) break;
    const call = parseAgentCall(t.slice(start));
    if (call) t = t.slice(0, start) + t.slice(start + call.raw.length);
    else { t = t.slice(0, start); break; }
  }
  for (let len = Math.min(AGENT_TAG.length - 1, t.length); len >= 3; len--) {
    if (t.endsWith(AGENT_TAG.slice(0, len))) return t.slice(0, t.length - len);
  }
  return t;
}

// Jalankan satu aksi agent.
// - Aksi aman (baca / draft): langsung jalan, tanpa kartu (kecuali forceApproval).
// - Aksi berisiko: muncul kartu izin, tunggu user, baru jalan.
export async function runAgentAction(
  tool: string,
  args: Record<string, any>,
  opts: RunAgentActionOptions = {},
): Promise<AgentActionResult> {
  const risky = agentIsRisky(tool);
  if (!risky && !opts.forceApproval) {
    try {
      return { ok: true, result: await agentRunTool(tool, args, false) };
    } catch (e: any) {
      console.error('[Cylen] aksi gagal', tool, e); // detail teknis hanya di console, tidak pernah ke user
      return { ok: false, reason: 'error', error: String(e?.message || e) };
    }
  }

  const id = `act_${Date.now()}_${++seq}`;
  const description = describeAgentCall(tool, args, opts.lang);
  items = [
    ...items,
    { id, tool, args, chatId: opts.chatId ?? null, status: 'pending', description, note: opts.note, createdAt: Date.now() },
  ];
  emit();

  const approved = await new Promise<boolean>(resolve => { waiting.set(id, resolve); });
  if (!approved) {
    patch(id, { status: 'rejected' });
    if (!opts.keep) removeLater(id, 600);
    return { ok: false, reason: 'rejected' };
  }

  patch(id, { status: 'running' });
  try {
    const result = await agentRunTool(tool, args, true);
    patch(id, { status: 'done' });
    if (!opts.keep) removeLater(id, 900);
    return { ok: true, result };
  } catch (e: any) {
    const msg = String(e?.message || e);
    console.error('[Cylen] aksi gagal', tool, e);
    patch(id, { status: 'error', error: opts.lang && opts.lang !== 'id' ? agentT(opts.lang, 'It did not work. Check the app before trying again.') : 'Belum berhasil. Cek dulu di app-nya sebelum coba lagi.' });
    if (!opts.keep) removeLater(id, 9000);
    return { ok: false, reason: 'error', error: msg };
  }
}
