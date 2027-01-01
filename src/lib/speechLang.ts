// Kode bahasa untuk pengenalan suara browser, mengikuti bahasa yang dipilih di aplikasi.
const SPEECH: Record<string, string> = {
  id: 'id-ID', en: 'en-US', ms: 'ms-MY', jv: 'jv-ID', su: 'su-ID', fil: 'fil-PH', vi: 'vi-VN', th: 'th-TH',
  'zh-CN': 'zh-CN', 'zh-TW': 'zh-TW', ja: 'ja-JP', ko: 'ko-KR', hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN',
  mr: 'mr-IN', ur: 'ur-PK', ar: 'ar-SA', fa: 'fa-IR', he: 'he-IL', tr: 'tr-TR', es: 'es-ES', pt: 'pt-BR', fr: 'fr-FR',
  de: 'de-DE', it: 'it-IT', nl: 'nl-NL', ca: 'ca-ES', sv: 'sv-SE', no: 'nb-NO', da: 'da-DK', fi: 'fi-FI', pl: 'pl-PL',
  ru: 'ru-RU', uk: 'uk-UA',
};

export const speechLang = (lang?: string): string => SPEECH[lang || 'id'] || lang || 'id-ID';
