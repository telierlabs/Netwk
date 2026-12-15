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
export const MEDIA_MENTIONS: Record<string, string> = {
  flux: 'runware:400@6',
  juggernaut: 'rundiffusion:300@100',
  kling: 'klingai:kling-image@3',
  banana: 'google:gemini-nano-banana@3',
  nanobanana: 'google:gemini-nano-banana@3',
  videopro: 'prunaai:p-video@2-pro',
  videogrok: 'xai:grok-imagine@video-1.5-lite',
  omni: 'google:gemini@omni-flash-1.2',
};
