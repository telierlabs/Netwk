// ─────────────────────────────────────────────
// SEEN MEDIA — src/lib/seenMedia.ts  (FILE BARU)
// Cuma urusan ALUR, tidak mengubah tampilan / animasi apa pun:
//   • useFirstShow(key): true HANYA saat media itu tampil untuk pertama kali. Animasi muncul (cy-media-in)
//     yang sudah ada tetap dipakai persis seperti sekarang, tapi tidak diputar ulang saat chat dibuka lagi.
//   • getAspect / rememberAspect: rasio foto yang sudah pernah termuat diingat, jadi saat dibuka lagi
//     ruangnya langsung pas dan tidak loncat (hasil akhirnya sama persis).
// Disimpan di localStorage (dibatasi jumlahnya), jadi tetap ingat setelah refresh / app dibuka lagi.
// ─────────────────────────────────────────────
import { useEffect, useState } from 'react';

const SEEN_KEY = 'cylen-media-seen-v1';
const ASP_KEY = 'cylen-media-aspect-v1';
const MAX_SEEN = 600;
const MAX_ASP = 500;

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/** Kunci pendek dari ciri media (url / id), bukan seluruh isinya. */
export const mediaKey = (...parts: (string | number | undefined | null)[]): string =>
  hash(parts.filter(p => p !== undefined && p !== null).join('|'));

// ── sudah pernah tampil ──
let seen: Set<string> | null = null;
let seenTimer: ReturnType<typeof setTimeout> | undefined;

function loadSeen(): Set<string> {
  if (seen) return seen;
  seen = new Set<string>();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SEEN_KEY) : null;
    if (raw) (JSON.parse(raw) as string[]).forEach(k => seen!.add(k));
  } catch { /* abaikan */ }
  return seen;
}

function saveSeen() {
  if (seenTimer) clearTimeout(seenTimer);
  seenTimer = setTimeout(() => {
    try {
      const all = Array.from(loadSeen());
      const keep = all.length > MAX_SEEN ? all.slice(-MAX_SEEN) : all;
      localStorage.setItem(SEEN_KEY, JSON.stringify(keep));
    } catch { /* abaikan */ }
  }, 600);
}

/** true = baru pertama kali tampil (boleh beranimasi seperti biasa); false = sudah pernah, tampil langsung diam. */
export function useFirstShow(key: string): boolean {
  const [first] = useState(() => !loadSeen().has(key));
  useEffect(() => {
    const s = loadSeen();
    if (!s.has(key)) { s.add(key); saveSeen(); }
  }, [key]);
  return first;
}

// ── rasio foto ──
let asp: Record<string, number> | null = null;
let aspTimer: ReturnType<typeof setTimeout> | undefined;

function loadAsp(): Record<string, number> {
  if (asp) return asp;
  asp = {};
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ASP_KEY) : null;
    if (raw) asp = JSON.parse(raw) || {};
  } catch { /* abaikan */ }
  return asp!;
}

/** Rasio (lebar/tinggi) foto yang pernah termuat; 0 kalau belum diketahui. */
export const getAspect = (src: string): number => loadAsp()[src] || 0;

export function rememberAspect(src: string, ratio: number) {
  if (!src || src.startsWith('data:') || src.length > 300 || !(ratio > 0) || !isFinite(ratio)) return;
  const m = loadAsp();
  if (Math.abs((m[src] || 0) - ratio) < 0.001) return;
  m[src] = Math.round(ratio * 1000) / 1000;
  if (aspTimer) clearTimeout(aspTimer);
  aspTimer = setTimeout(() => {
    try {
      const keys = Object.keys(m);
      if (keys.length > MAX_ASP) keys.slice(0, keys.length - MAX_ASP).forEach(k => delete m[k]);
      localStorage.setItem(ASP_KEY, JSON.stringify(m));
    } catch { /* abaikan */ }
  }, 800);
}
