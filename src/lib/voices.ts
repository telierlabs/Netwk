// ─────────────────────────────────────────────
// DAFTAR SUARA — 24 suara HeyGen Voice 1.0 Turbo (lewat Runware).
// `idx` = nomor urut suara di api/ai.ts (VOICE_IDS). JANGAN diubah urutannya.
// Pilihan user disimpan di profile.voice (pakai nama).
// Catatan: HeyGen tidak menyebut gender; tanda Cewek/Cowok di sini diambil dari nama suaranya.
// ─────────────────────────────────────────────
export interface VoiceInfo {
  id: string;            // nama suara (disimpan di profil)
  idx: number;           // urutan di VOICE_IDS (server)
  gender: 'f' | 'm';
  en: string;            // deskripsi Inggris (ditampilkan + ".")
  idn: string;           // deskripsi Indonesia
}

const v = (id: string, idx: number, gender: 'f' | 'm', en: string, idn: string): VoiceInfo => ({
  id, idx, gender,
  en: `${gender === 'f' ? 'Female' : 'Male'} · ${en}`,
  idn: `${gender === 'f' ? 'Cewek' : 'Cowok'} · ${idn}.`,
});

export const DEFAULT_VOICE = 'Cecily';

export const VOICES: VoiceInfo[] = [
  v('Cecily',   0,  'f', 'Kind, approachable',   'Ramah dan mudah akrab'),
  v('Bram',     1,  'm', 'Mellow, soft-spoken',  'Lembut dan pelan'),
  v('Corinne',  2,  'f', 'Lively, spirited',     'Ceria dan penuh semangat'),
  v('Elowen',   3,  'f', 'Comforting, gentle',   'Menenangkan dan lembut'),
  v('Ewan',     4,  'm', 'Lively, spirited',     'Ceria dan bersemangat'),
  v('Felicity', 5,  'f', 'Peppy, animated',      'Lincah dan ekspresif'),
  v('Gareth',   6,  'm', 'Relaxed, casual',      'Santai dan kasual'),
  v('Hugh',     7,  'm', 'Steady, deliberate',   'Mantap dan tenang'),
  v('Iona',     8,  'f', 'Lively, spirited',     'Ceria dan penuh semangat'),
  v('Jocelyn',  9,  'f', 'Lively, spirited',     'Ceria dan penuh semangat'),
  v('Jonah',    10, 'm', 'Crisp, businesslike',  'Tegas dan profesional'),
  v('Kieran',   11, 'm', 'Kind, approachable',   'Ramah dan mudah akrab'),
  v('Lucian',   12, 'm', 'Relaxed, casual',      'Santai dan kasual'),
  v('Marielle', 13, 'f', 'Peppy, animated',      'Lincah dan ekspresif'),
  v('Meredith', 14, 'f', 'Sober, poised',        'Serius dan berwibawa'),
  v('Nadine',   15, 'f', 'Mellow, soft-spoken',  'Lembut dan pelan'),
  v('Noelle',   16, 'f', 'Comforting, gentle',   'Menenangkan dan lembut'),
  v('Rory',     17, 'm', 'Peppy, animated',      'Lincah dan ekspresif'),
  v('Sabrina',  18, 'f', 'Peppy, animated',      'Lincah dan ekspresif'),
  v('Simon',    19, 'm', 'Mellow, soft-spoken',  'Lembut dan pelan'),
  v('Soren',    20, 'm', 'Steady, deliberate',   'Mantap dan terukur'),
  v('Tabitha',  21, 'f', 'Relaxed, casual',      'Santai dan kasual'),
  v('Vincent',  22, 'm', 'Considered, articulate', 'Jelas dan runtut'),
  v('Weston',   23, 'm', 'Kind, approachable',   'Ramah dan mudah akrab'),
];

// Nama lama (Zephyr, Puck, dst) otomatis jatuh ke suara bawaan.
export const getVoice = (id?: string) => VOICES.find((x) => x.id === id) || VOICES[0];

// Suara tetap tiap AI di Zoom grup: semua beda, ada cewek dan cowok.
const AI_VOICE_BY_NAME: Record<string, string> = {
  gemini: 'Corinne',   // cewek, ceria
  chatgpt: 'Weston',   // cowok, ramah
  claude: 'Elowen',    // cewek, lembut
  sonnet: 'Kieran',    // cowok, ramah
  opus: 'Vincent',     // cowok, jelas dan runtut
  deepseek: 'Jonah',   // cowok, tegas
  grok: 'Rory',        // cowok, lincah
  hydrogen: 'Iona',    // cewek, ceria
  gemma: 'Felicity',   // cewek, lincah
  minimax: 'Marielle', // cewek, lincah
  glm: 'Gareth',       // cowok, santai
  kimi: 'Nadine',      // cewek, lembut
  qwen: 'Meredith',    // cewek, serius
};

/** Nomor suara (idx VOICE_IDS) untuk AI tertentu di grup. */
export const aiVoiceIndex = (aiName: string): number => {
  const name = AI_VOICE_BY_NAME[String(aiName || '').trim().toLowerCase()];
  if (name) return getVoice(name).idx;
  return [...String(aiName || '')].reduce((n, c) => n + c.charCodeAt(0), 0) % VOICES.length;
};
