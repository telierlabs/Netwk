// src/lib/modelChoice.ts
// Model yang dipilih user di popup chat. '' = Cylen (Gemini gratis).
import { findRunwareModel } from './runwareModels';

const KEY = 'cylen_model';

export function getChosenModel(): string {
  try {
    const v = localStorage.getItem(KEY) || '';
    const m = findRunwareModel(v);
    return m && m.kind !== 'voice' ? v : ''; // suara hanya untuk mode Voice
  } catch { return ''; }
}

export function setChosenModel(id: string): void {
  try { localStorage.setItem(KEY, id); } catch { /* mode privat */ }
}

// Nama @mention di grup untuk model gambar / video / suara
// Nama lama (juggernaut, kling, banana, videopro, ...) tetap ada sebagai alias supaya grup lama tidak rusak.
export const MEDIA_MENTIONS: Record<string, string> = {
  flux: 'runware:400@6',
  juggernaut: 'runware:400@6',
  kling: 'runware:400@6',
  banana: 'runware:400@6',
  nanobanana: 'runware:400@6',
  seedance: 'bytedance:2@2',
  videopro: 'bytedance:2@2',
  videogrok: 'bytedance:2@2',
  omni: 'bytedance:2@2',
};
