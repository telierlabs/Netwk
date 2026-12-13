// src/lib/loadingText.ts
// Teks loading dari TEMPLATE (tanpa panggilan AI), mengikuti bahasa pesan user.

export type Lang = 'id' | 'en' | 'es' | 'ar' | 'zh' | 'ja' | 'ko' | 'ru' | 'hi' | 'th';
export type LoadingKey = 'info' | 'news' | 'video' | 'fx' | 'code' | 'image' | 'doc' | 'chat' | 'query';

const ID_WORDS = /\b(yang|gua|gue|gw|lu|lo|aku|kamu|saya|apa|gimana|bagaimana|kenapa|cari|carikan|dong|nih|ga|gak|nggak|udah|berita|harga|buat|bikin|tolong|ini|itu|dan|jam|ingetin|ingatkan)\b/gi;
const EN_WORDS = /\b(the|is|are|what|how|why|who|where|when|please|can|you|my|me|news|price|about|make|find|search|remind|of|to|and)\b/gi;
const ES_WORDS = /\b(el|la|los|las|qué|que|cómo|como|por|para|busca|noticias|precio|dime|hazme|sobre|una|del)\b/gi;

const OTHER_LATIN = /[àâçêëîïôûùœäöüßãõ]|\b(le|les|est|je|une|des|cherche|der|das|und|ich|nicht|ist|uma|pesquisar|che|sono|het|een)\b/i;

export function detectLang(text: string): Lang {
  const t = text || '';
  if (/[\u3040-\u30ff]/.test(t)) return 'ja';
  if (/[\uac00-\ud7af]/.test(t)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(t)) return 'zh';
  if (/[\u0600-\u06ff]/.test(t)) return 'ar';
  if (/[\u0400-\u04ff]/.test(t)) return 'ru';
  if (/[\u0900-\u097f]/.test(t)) return 'hi';
  if (/[\u0e00-\u0e7f]/.test(t)) return 'th';
  const count = (re: RegExp) => (t.match(re) || []).length;
  const id = count(ID_WORDS), en = count(EN_WORDS), es = count(ES_WORDS);
  if (en > id && en >= es) return 'en';
  if (es > id && es > en) return 'es';
  if (id > 0) return 'id';
  // bahasa Latin lain yang belum punya template (Prancis, Jerman, Portugis, dll) → English
  if (OTHER_LATIN.test(t)) return 'en';
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'id').slice(0, 2).toLowerCase();
  return (['id', 'en', 'es', 'ar', 'zh', 'ja', 'ko', 'ru', 'hi', 'th'].includes(nav) ? nav : 'en') as Lang;
}

const TEXT: Record<Lang, Record<LoadingKey, string>> = {
  id: { info: 'Mencari informasi…', news: 'Mencari berita…', video: 'Mencari video…', fx: 'Mengecek kurs…', code: 'Menganalisis kode…', image: 'Mengamati gambar…', doc: 'Menyiapkan dokumen…', chat: 'Menyiapkan jawaban…', query: 'mencari' },
  en: { info: 'Searching…', news: 'Searching the news…', video: 'Finding videos…', fx: 'Checking rates…', code: 'Analyzing code…', image: 'Looking at the image…', doc: 'Preparing your document…', chat: 'Preparing an answer…', query: 'searching' },
  es: { info: 'Buscando…', news: 'Buscando noticias…', video: 'Buscando videos…', fx: 'Consultando el cambio…', code: 'Analizando el código…', image: 'Observando la imagen…', doc: 'Preparando el documento…', chat: 'Preparando la respuesta…', query: 'buscando' },
  ar: { info: 'جارٍ البحث…', news: 'جارٍ البحث عن الأخبار…', video: 'جارٍ البحث عن فيديوهات…', fx: 'جارٍ التحقق من سعر الصرف…', code: 'جارٍ تحليل الكود…', image: 'جارٍ فحص الصورة…', doc: 'جارٍ تجهيز المستند…', chat: 'جارٍ تجهيز الإجابة…', query: 'بحث' },
  zh: { info: '正在搜索…', news: '正在搜索新闻…', video: '正在查找视频…', fx: '正在查询汇率…', code: '正在分析代码…', image: '正在查看图片…', doc: '正在准备文档…', chat: '正在准备回答…', query: '搜索' },
  ja: { info: '検索中…', news: 'ニュースを検索中…', video: '動画を検索中…', fx: '為替レートを確認中…', code: 'コードを解析中…', image: '画像を確認中…', doc: '文書を準備中…', chat: '回答を準備中…', query: '検索' },
  ko: { info: '검색 중…', news: '뉴스 검색 중…', video: '동영상 검색 중…', fx: '환율 확인 중…', code: '코드 분석 중…', image: '이미지 확인 중…', doc: '문서 준비 중…', chat: '답변 준비 중…', query: '검색' },
  ru: { info: 'Ищу информацию…', news: 'Ищу новости…', video: 'Ищу видео…', fx: 'Проверяю курс…', code: 'Анализирую код…', image: 'Смотрю на изображение…', doc: 'Готовлю документ…', chat: 'Готовлю ответ…', query: 'поиск' },
  hi: { info: 'खोज रहा हूँ…', news: 'समाचार खोज रहा हूँ…', video: 'वीडियो खोज रहा हूँ…', fx: 'विनिमय दर देख रहा हूँ…', code: 'कोड जाँच रहा हूँ…', image: 'तस्वीर देख रहा हूँ…', doc: 'दस्तावेज़ तैयार कर रहा हूँ…', chat: 'जवाब तैयार कर रहा हूँ…', query: 'खोज' },
  th: { info: 'กำลังค้นหา…', news: 'กำลังค้นหาข่าว…', video: 'กำลังค้นหาวิดีโอ…', fx: 'กำลังตรวจสอบอัตราแลกเปลี่ยน…', code: 'กำลังวิเคราะห์โค้ด…', image: 'กำลังดูรูปภาพ…', doc: 'กำลังเตรียมเอกสาร…', chat: 'กำลังเตรียมคำตอบ…', query: 'ค้นหา' },
};

export function loadingText(userText: string, key: LoadingKey): string {
  return TEXT[detectLang(userText)][key];
}
