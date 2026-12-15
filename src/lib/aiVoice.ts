// src/lib/aiVoice.ts
// Suara AI (HeyGen lewat server). HANYA dipakai mode Voice: LiveVoiceMode (personal) dan ZoomOverlay (grup).
// Kalau HeyGen gagal / lambat / jatah habis, otomatis pakai suara bawaan HP supaya obrolan tidak macet.
import { GoogleGenAI, SERVER_KEY } from './aiClient';

const MODEL = 'heygen:voice@1.0-turbo';
const MAX_CHARS = 2000;      // lebih panjang dari ini dibaca suara HP (samakan dengan api/ai.ts)
const TIMEOUT_MS = 12000;
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

const cache = new Map<string, string>();
let audio: HTMLAudioElement | null = null;
let seq = 0;

const player = () => (audio ||= new Audio());

// HP hanya mengizinkan audio berbunyi kalau pernah disentuh user: buka kuncinya sekali di sentuhan pertama.
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    const a = player();
    if (!a.paused) return;
    a.onended = a.onerror = null;
    a.src = SILENCE;
    a.play().catch(() => { /* abaikan */ });
  }, { once: true, capture: true });
}

async function fetchUrl(text: string, voiceIndex: number): Promise<string> {
  const key = `${voiceIndex}:${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const ai = new GoogleGenAI({ apiKey: SERVER_KEY });
  const res: any = await ai.models.generateContent({
    model: MODEL, contents: [{ role: 'user', parts: [{ text: `cylen-tts:${voiceIndex}:${text}` }] }], config: {},
  } as any);
  const url = JSON.parse(res?.candidates?.[0]?.content?.parts?.[0]?.text || '{}').url;
  if (!url) throw new Error('no-audio');
  if (cache.size > 30) cache.clear();
  cache.set(key, url);
  return url;
}

/** Hentikan suara. onEnd milik ucapan yang dihentikan TIDAK akan dipanggil. */
export function stopAI(): void {
  seq++;
  if (audio) { audio.onended = audio.onerror = null; audio.pause(); }
  try { window.speechSynthesis?.cancel(); } catch { /* abaikan */ }
}

export function speakAI(text: string, o: {
  voiceIndex: number;
  rate?: number;
  fallback: () => SpeechSynthesisUtterance | null;
  onEnd?: () => void;
}): void {
  stopAI();
  const token = seq;
  let finished = false;
  let usedBackup = false;
  const done = () => { if (finished || token !== seq) return; finished = true; o.onEnd?.(); };
  const backup = () => {
    if (usedBackup || finished || token !== seq) return;
    usedBackup = true;
    if (audio) { audio.onended = audio.onerror = null; }
    try {
      const u = o.fallback();
      if (!u) { done(); return; }
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
    } catch { done(); }
  };
  if (text.length > MAX_CHARS) { backup(); return; }
  let timer = 0;
  const late = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS); });
  Promise.race([fetchUrl(text, o.voiceIndex), late])
    .then(url => {
      if (token !== seq) return undefined;
      const a = player();
      a.onended = done;
      a.onerror = backup;
      a.src = url;
      a.playbackRate = o.rate || 1;
      return a.play();
    })
    .catch(backup)
    .finally(() => window.clearTimeout(timer));
}
