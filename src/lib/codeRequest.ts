// src/lib/codeRequest.ts
// Membedakan: minta DIBUATKAN kode ("Menulis kode…"), minta kode DIPERIKSA ("Menganalisis kode…"),
// atau permintaan yang belum jelas mau bikin apa (AI bertanya dulu). Tanpa panggilan AI.

export type CodeKind = 'write' | 'analyze' | null;
type Msg = { role: string; content?: string };

const MAKE = /\b(buat(in|kan|lah)?|bikin(in|kan)?|tulis(in|kan)?|susun(kan)?|rancang(kan)?|lanjut(in|kan)|desain(in|kan)?|koding(in)?|kodein|create|make|write|build|generate|code)\b/i;
const NOUN = /\b(kode(?!\s+(pos|promo|referral|otp|etik|voucher))(nya)?|kodingan|code|coding|script|skrip|html|css|javascript|typescript|python|react|sql|php|java|website|web|situs|landing ?page|aplikasi|app|fungsi|function|komponen|component|bot|game|simulasi|prototipe|mockup|animasi)\b/i;
const STRONG_DEBUG = /\b(bug|debug|refactor|stack ?trace|syntax ?error|typeerror|referenceerror|compile error)\b/i;
const SOFT_DEBUG = /\b(error|eror|crash|gagal|(ga|gak|nggak|tidak) (jalan|bisa|muncul)|benerin|perbaiki|fix|cek|review|analisis|analisa|jelasin|jelaskan)\b/i;
const PASTED = /```|<\/?(html|head|body|div|span|script|style|button|input)\b[^>]*>|(^|\n)\s*(const|let|var|function|import|def|class|public|SELECT)\b.*[({=;:]/;

// kata yang tidak menjelaskan MAU BIKIN APA
const FILLER = new Set(('kode kodingan code coding script skrip program html css javascript typescript js ts python react sql php java website web situs aplikasi app ' +
  'dong donk ya yah deh nih sih aja saja tolong coba bisa ga gak nggak gua gue gw aku saya kamu lu lo untuk bantu bantuin mau pengen pingin ingin bang kak min bro ' +
  'sebuah satu yang dan pake pakai pakek please pls plis can could you me my a an some the for i want need to with new baru').split(' '));
const REFERS_BACK = /\b(itu|ini|tadi|tersebut|it|that|this)\b|\w{3,}nya\b/i;

function isVague(text: string, history: Msg[]): boolean {
  // merujuk obrolan sebelumnya ("buatin kodenya dong") = sudah jelas
  if (history.some(m => m.role === 'assistant') && REFERS_BACK.test(text)) return false;
  const rest = text.toLowerCase().replace(new RegExp(MAKE.source, 'gi'), ' ').split(/[^\p{L}\p{N}]+/u).filter(w => w && !FILLER.has(w));
  return rest.length === 0;
}

/** history = pesan SEBELUM pesan ini di chat yang sama. */
export function classifyCode(text: string, history: Msg[] = []): { kind: CodeKind; vague: boolean } {
  const t = (text || '').replace(/@[a-zA-Z0-9_]+/g, ' ').trim();
  const make = MAKE.test(t), noun = NOUN.test(t);
  if (STRONG_DEBUG.test(t) || (SOFT_DEBUG.test(t) && noun)) return { kind: 'analyze', vague: false };
  if (PASTED.test(t)) return { kind: make ? 'write' : 'analyze', vague: false };
  if (make && noun) return isVague(t, history) ? { kind: null, vague: true } : { kind: 'write', vague: false };
  // jawaban atas pertanyaan AI "mau bikin apa?" → sekarang menulis kode
  const lastAi = [...history].reverse().find(m => m.role === 'assistant')?.content || '';
  const lastUser = [...history].reverse().find(m => m.role === 'user')?.content || '';
  if (t && lastAi.includes('?') && !lastAi.includes('```') && MAKE.test(lastUser) && NOUN.test(lastUser)) return { kind: 'write', vague: false };
  return { kind: null, vague: false };
}

export const ASK_FIRST_RULE = '\n\n[INSTRUKSI SISTEM: permintaan ini belum menyebut mau dibuat apa. Kalau obrolan DI CHAT INI sudah jelas apa yang dimaksud, langsung kerjakan. Kalau belum, JANGAN tulis kode dan JANGAN menebak dari memori atau kebiasaan user: tanyakan dulu satu pertanyaan singkat mau bikin apa, boleh sertakan 2-3 contoh pilihan.]';
