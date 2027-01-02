// src/lib/modelHints.ts
// Teks singkat penjelasan tiap model, supaya user tahu model mana cocok untuk apa.
// Dipakai di pilih model (ChatInput), popup AI grup, panggil @AI, dan profil grup.

type Pair = { id: string; en: string };

const HINTS: Record<string, Pair> = {
  'cylen':                        { id: 'Otomatis pilih yang paling pas untuk tugasmu', en: 'Automatically picks the best fit for your task' },
  'deepseek v4 flash':            { id: 'Cepat & hemat, bagus untuk tanya jawab dan kode ringan', en: 'Fast & efficient, great for Q&A and light coding' },
  'gpt-6 luna':                   { id: 'Serba bisa, enak untuk ngobrol dan menulis', en: 'All-rounder, great for chatting and writing' },
  'claude haiku 5.5':             { id: 'Super cepat, cocok untuk tugas ringan', en: 'Very fast, ideal for light tasks' },
  'claude sonnet 5.5':            { id: 'Seimbang, pintar untuk kode dan tulisan sehari-hari', en: 'Balanced, strong for everyday code and writing' },
  'claude opus 5.5':              { id: 'Paling pintar, untuk tugas berat dan kompleks', en: 'Most capable, for heavy and complex tasks' },
  'gemini 3.1 flash lite':        { id: 'Ringan & cepat untuk pertanyaan singkat', en: 'Light & fast for quick questions' },
  'gemma 4 31b':                  { id: 'Ringan, cukup untuk tanya jawab sederhana', en: 'Lightweight, enough for simple Q&A' },
  'minimax m3.1 flash':           { id: 'Cepat, enak untuk ngobrol dan tulisan kreatif', en: 'Fast, nice for chat and creative writing' },
  'glm-5.3 flash':                { id: 'Cepat, lumayan untuk kode dan data', en: 'Fast, decent for code and data' },
  'grok 4.3':                     { id: 'Santai dan blak-blakan, enak untuk obrolan bebas', en: 'Casual and candid, great for free-flowing chat' },
  'qwen4 max':                    { id: 'Kuat untuk logika, kode, dan banyak bahasa', en: 'Strong at logic, code and many languages' },
  'gemini 4 hydrogen':            { id: 'Canggih untuk analisis dan bahasan panjang', en: 'Advanced for analysis and long discussions' },
  'kimi k3.1 pro':                { id: 'Jago baca dokumen panjang dan riset', en: 'Great at long documents and research' },
  'flux.2 klein 9b':              { id: 'Gambar cepat dengan detail bagus', en: 'Fast images with good detail' },
  'juggernaut z fast':            { id: 'Gambar realistis dan cepat jadi', en: 'Realistic images, ready quickly' },
  'kling image 3.0':              { id: 'Gambar rapi dan detail, hasil konsisten', en: 'Clean, detailed and consistent images' },
  'gemini nano banana 3':         { id: 'Buat dan edit gambar, paling serbaguna', en: 'Create and edit images, most versatile' },
  'p-video 2 pro':                { id: 'Video berkualitas tinggi untuk hasil terbaik', en: 'High-quality video for the best result' },
  'grok imagine video 1.5 lite':  { id: 'Video singkat yang cepat jadi', en: 'Short videos, ready quickly' },
  'gemini omni flash 1.2':        { id: 'Video cepat dari teks atau gambar', en: 'Fast video from text or images' },
};

import { HINT_KEYS, HINT_LOC } from './modelHintsLoc';

// name = nama model yang tampil (mis. "Claude Opus 5.5"). Kosong kalau tidak dikenal.
// lang = kode bahasa aplikasi (mis. 'ja'). Bahasa tanpa terjemahan: Inggris. jv/su memakai Indonesia.
export function modelHint(name: string | undefined | null, lang?: string): string {
  const key = String(name || '').trim().toLowerCase();
  const h = HINTS[key];
  if (!h) return '';
  const l = String(lang || 'id');
  if (l === 'id' || l === 'jv' || l === 'su') return h.id;
  const base = l.split('-')[0];
  const arr = HINT_LOC[l] || HINT_LOC[base];
  const i = HINT_KEYS.indexOf(key);
  return (arr && i >= 0 && arr[i]) || h.en;
}
