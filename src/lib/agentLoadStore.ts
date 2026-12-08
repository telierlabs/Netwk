// Simpan sebagai: src/lib/agentLoadStore.ts  (FILE BARU)
// Status loading KHUSUS jawaban agent (AI menjalankan aksi di app user: Gmail, Calendar, GitHub, ...).
// Dipakai chat pribadi (key = chatId) dan grup (key = groupId, ai = nama AI yang bekerja).
// begin() saat aksi mulai → end() saat selesai → clear() di akhir pengiriman. steps() dipakai untuk menyimpan "Alur" di pesan.
import { useSyncExternalStore } from 'react';
import { agentLang, agentStatusLine, toolkitOf } from './agentStatus';

export interface AgentStep { title: string; toolkit: string; ok: boolean }
export interface AgentLoadState {
  key: string;
  ai?: string;
  phase: 'run' | 'write';
  steps: AgentStep[];
  startedAt: number;
}

let states: Record<string, AgentLoadState> = {};
const listeners = new Set<() => void>();
const emit = () => { listeners.forEach(l => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getSnapshot = () => states;

export const agentLoad = {
  /** Aksi mulai dijalankan: baris loading berubah jadi logo app + kalimat status. */
  begin(key: string, tool: string, ai?: string) {
    const prev = states[key];
    const step: AgentStep = { title: agentStatusLine(tool, agentLang()), toolkit: toolkitOf(tool), ok: false };
    states = { ...states, [key]: { key, ai: ai ?? prev?.ai, phase: 'run', steps: [...(prev?.steps || []), step], startedAt: prev?.startedAt || Date.now() } };
    emit();
  },
  /** Aksi selesai (ok = berhasil): kalimat berganti ke "Menyusun jawaban" selagi AI menjelaskan hasilnya. */
  end(key: string, ok: boolean) {
    const s = states[key];
    if (!s) return;
    const steps = s.steps.map((x, i) => (i === s.steps.length - 1 ? { ...x, ok } : x));
    states = { ...states, [key]: { ...s, phase: 'write', steps } };
    emit();
  },
  /** Daftar langkah untuk disimpan di pesan (Alur). */
  steps(key: string): AgentStep[] {
    return (states[key]?.steps || []).map(x => ({ ...x }));
  },
  clear(key: string) {
    if (!states[key]) return;
    const next = { ...states };
    delete next[key];
    states = next;
    emit();
  },
};

/** Loading agent yang sedang aktif (yang terbaru). `ai` dipakai di grup supaya tiap AI hanya melihat miliknya. */
export function useAgentLoad(ai?: string): AgentLoadState | null {
  const all = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  let best: AgentLoadState | null = null;
  for (const k of Object.keys(all)) {
    const s = all[k];
    if (ai ? s.ai !== ai : !!s.ai) continue; // chat pribadi (tanpa ai) tidak melihat milik grup, dan sebaliknya
    if (!best || s.startedAt > best.startedAt) best = s;
  }
  return best;
}
