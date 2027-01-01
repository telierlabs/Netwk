// Tombol "Lanjutkan jawaban" di bawah jawaban yang terputus (jaringan). Teks yang sama juga dikirim sebagai pesan.
const T: Record<string, string> = {
  id: 'Lanjutkan jawaban', en: 'Continue the answer', ms: 'Teruskan jawapan', jv: 'Terusna wangsulan', su: 'Lanjutkeun jawaban', fil: 'Ituloy ang sagot',
  vi: 'Tiếp tục câu trả lời', th: 'ตอบต่อ', 'zh-CN': '继续回答', 'zh-TW': '繼續回答', ja: '回答を続けて', ko: '답변 이어서 해줘', hi: 'जवाब जारी रखो', bn: 'উত্তর চালিয়ে যাও',
  ta: 'பதிலைத் தொடர்', te: 'సమాధానం కొనసాగించు', mr: 'उत्तर पुढे चालू ठेवा', ur: 'جواب جاری رکھو', ar: 'أكمل الإجابة', fa: 'پاسخ را ادامه بده', he: 'המשך את התשובה',
  tr: 'Yanıta devam et', es: 'Continúa la respuesta', pt: 'Continue a resposta', fr: 'Continue la réponse', de: 'Antwort fortsetzen', it: 'Continua la risposta', nl: 'Ga door met het antwoord',
  ca: 'Continua la resposta', sv: 'Fortsätt svaret', no: 'Fortsett svaret', da: 'Fortsæt svaret', fi: 'Jatka vastausta', pl: 'Kontynuuj odpowiedź', ro: 'Continuă răspunsul',
  ru: 'Продолжи ответ', uk: 'Продовжи відповідь',
};
T.zh = T['zh-CN'];
export const continueText = (lang: string): string => T[lang] || T[String(lang || '').split('-')[0]] || T.en;
