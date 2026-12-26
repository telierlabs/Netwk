// src/lib/loadingText.ts
// Teks loading dari TEMPLATE (tanpa panggilan AI), mengikuti bahasa tampilan (profile.lang).
// detectLang (bahasa isi pesan) masih dipakai reminderIntent untuk membalas pengingat.

export type Lang = 'id' | 'en' | 'es' | 'ar' | 'zh' | 'ja' | 'ko' | 'ru' | 'hi' | 'th';
export type LoadingKey = 'info' | 'news' | 'video' | 'fx' | 'code' | 'write' | 'image' | 'doc' | 'query' | 'tabImage' | 'tabVideo' | 'tabVoice' | 'madeWith' | 'memRead' | 'memSave';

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

// Urutan kolom: info, news, video, fx, code, write, image, doc, query, tabImage, tabVideo, tabVoice, madeWith
const ROWS: Record<string, string> = {
  'id': 'Mencari informasi…|Mencari berita…|Mencari video…|Mengecek kurs…|Menganalisis kode…|Menulis kode…|Mengamati gambar…|Menyiapkan dokumen…|mencari|Gambar|Video|Suara|Dibuat dengan {n}.',
  'en': 'Searching…|Searching the news…|Finding videos…|Checking rates…|Analyzing code…|Writing code…|Looking at the image…|Preparing your document…|searching|Image|Video|Voice|Made with {n}.',
  'ms': 'Mencari maklumat…|Mencari berita…|Mencari video…|Menyemak kadar tukaran…|Menganalisis kod…|Menulis kod…|Meneliti imej…|Menyediakan dokumen…|mencari|Imej|Video|Suara|Dibuat dengan {n}.',
  'jv': 'Nggoleki informasi…|Nggoleki kabar…|Nggoleki video…|Mriksa kurs…|Nganalisis kode…|Nulis kode…|Nyawang gambar…|Nyiapake dokumen…|nggoleki|Gambar|Video|Swara|Digawe nganggo {n}.',
  'su': 'Milarian inpormasi…|Milarian warta…|Milarian pidéo…|Mariksa kurs…|Nganalisis kode…|Nyerat kode…|Ningali gambar…|Nyiapkeun dokumén…|milarian|Gambar|Pidéo|Sora|Didamel ku {n}.',
  'fil': 'Naghahanap…|Naghahanap ng balita…|Naghahanap ng video…|Sinusuri ang palitan…|Sinusuri ang code…|Sinusulat ang code…|Tinitingnan ang larawan…|Inihahanda ang dokumento…|naghahanap|Larawan|Video|Boses|Ginawa gamit ang {n}.',
  'vi': 'Đang tìm kiếm…|Đang tìm tin tức…|Đang tìm video…|Đang kiểm tra tỷ giá…|Đang phân tích mã…|Đang viết mã…|Đang xem hình ảnh…|Đang chuẩn bị tài liệu…|đang tìm|Hình ảnh|Video|Giọng nói|Tạo bằng {n}.',
  'th': 'กำลังค้นหา…|กำลังค้นหาข่าว…|กำลังค้นหาวิดีโอ…|กำลังตรวจสอบอัตราแลกเปลี่ยน…|กำลังวิเคราะห์โค้ด…|กำลังเขียนโค้ด…|กำลังดูรูปภาพ…|กำลังเตรียมเอกสาร…|ค้นหา|รูปภาพ|วิดีโอ|เสียง|สร้างด้วย {n}',
  'zh': '正在搜索…|正在搜索新闻…|正在查找视频…|正在查询汇率…|正在分析代码…|正在编写代码…|正在查看图片…|正在准备文档…|搜索|图片|视频|语音|由 {n} 生成。',
  'zh-TW': '正在搜尋…|正在搜尋新聞…|正在尋找影片…|正在查詢匯率…|正在分析程式碼…|正在撰寫程式碼…|正在查看圖片…|正在準備文件…|搜尋|圖片|影片|語音|由 {n} 生成。',
  'ja': '検索中…|ニュースを検索中…|動画を検索中…|為替レートを確認中…|コードを解析中…|コードを作成中…|画像を確認中…|文書を準備中…|検索|画像|動画|音声|{n} で作成しました。',
  'ko': '검색 중…|뉴스 검색 중…|동영상 검색 중…|환율 확인 중…|코드 분석 중…|코드 작성 중…|이미지 확인 중…|문서 준비 중…|검색|이미지|동영상|음성|{n}(으)로 만들었습니다.',
  'hi': 'खोज रहा हूँ…|समाचार खोज रहा हूँ…|वीडियो खोज रहा हूँ…|विनिमय दर देख रहा हूँ…|कोड जाँच रहा हूँ…|कोड लिख रहा हूँ…|तस्वीर देख रहा हूँ…|दस्तावेज़ तैयार कर रहा हूँ…|खोज|चित्र|वीडियो|आवाज़|{n} से बनाया गया।',
  'bn': 'খোঁজা হচ্ছে…|খবর খোঁজা হচ্ছে…|ভিডিও খোঁজা হচ্ছে…|বিনিময় হার দেখা হচ্ছে…|কোড বিশ্লেষণ করা হচ্ছে…|কোড লেখা হচ্ছে…|ছবি দেখা হচ্ছে…|নথি তৈরি করা হচ্ছে…|খোঁজ|ছবি|ভিডিও|কণ্ঠ|{n} দিয়ে তৈরি।',
  'ta': 'தேடுகிறது…|செய்திகளைத் தேடுகிறது…|வீடியோக்களைத் தேடுகிறது…|நாணய மதிப்பைச் சரிபார்க்கிறது…|குறியீட்டை ஆய்வு செய்கிறது…|குறியீடு எழுதுகிறது…|படத்தைப் பார்க்கிறது…|ஆவணத்தைத் தயாரிக்கிறது…|தேடல்|படம்|வீடியோ|குரல்|{n} மூலம் உருவாக்கப்பட்டது.',
  'te': 'వెతుకుతోంది…|వార్తలు వెతుకుతోంది…|వీడియోలు వెతుకుతోంది…|మారకపు రేటు చూస్తోంది…|కోడ్ విశ్లేషిస్తోంది…|కోడ్ రాస్తోంది…|చిత్రాన్ని చూస్తోంది…|పత్రాన్ని సిద్ధం చేస్తోంది…|శోధన|చిత్రం|వీడియో|స్వరం|{n}తో రూపొందించబడింది.',
  'mr': 'शोधत आहे…|बातम्या शोधत आहे…|व्हिडिओ शोधत आहे…|विनिमय दर तपासत आहे…|कोड तपासत आहे…|कोड लिहीत आहे…|चित्र पाहत आहे…|दस्तऐवज तयार करत आहे…|शोध|चित्र|व्हिडिओ|आवाज|{n} वापरून तयार केले.',
  'ur': 'تلاش جاری ہے…|خبریں تلاش ہو رہی ہیں…|ویڈیوز تلاش ہو رہی ہیں…|شرح تبادلہ دیکھی جا رہی ہے…|کوڈ کا تجزیہ ہو رہا ہے…|کوڈ لکھا جا رہا ہے…|تصویر دیکھی جا رہی ہے…|دستاویز تیار ہو رہی ہے…|تلاش|تصویر|ویڈیو|آواز|{n} سے بنایا گیا۔',
  'ar': 'جارٍ البحث…|جارٍ البحث عن الأخبار…|جارٍ البحث عن فيديوهات…|جارٍ التحقق من سعر الصرف…|جارٍ تحليل الكود…|جارٍ كتابة الكود…|جارٍ فحص الصورة…|جارٍ تجهيز المستند…|بحث|صورة|فيديو|صوت|أُنشئ باستخدام {n}.',
  'fa': 'در حال جستجو…|در حال جستجوی اخبار…|در حال یافتن ویدیو…|در حال بررسی نرخ ارز…|در حال تحلیل کد…|در حال نوشتن کد…|در حال مشاهده تصویر…|در حال آماده‌سازی سند…|جستجو|تصویر|ویدیو|صدا|ساخته‌شده با {n}.',
  'he': 'מחפש…|מחפש חדשות…|מחפש סרטונים…|בודק שערי חליפין…|מנתח את הקוד…|כותב קוד…|בוחן את התמונה…|מכין את המסמך…|חיפוש|תמונה|וידאו|קול|נוצר באמצעות {n}.',
  'tr': 'Aranıyor…|Haberler aranıyor…|Videolar aranıyor…|Kurlar kontrol ediliyor…|Kod inceleniyor…|Kod yazılıyor…|Görsel inceleniyor…|Belge hazırlanıyor…|arama|Görsel|Video|Ses|{n} ile oluşturuldu.',
  'es': 'Buscando…|Buscando noticias…|Buscando videos…|Consultando el cambio…|Analizando el código…|Escribiendo el código…|Observando la imagen…|Preparando el documento…|buscando|Imagen|Video|Voz|Creado con {n}.',
  'pt': 'Pesquisando…|Pesquisando notícias…|Procurando vídeos…|Consultando o câmbio…|Analisando o código…|Escrevendo o código…|Observando a imagem…|Preparando o documento…|pesquisando|Imagem|Vídeo|Voz|Criado com {n}.',
  'fr': 'Recherche…|Recherche d’actualités…|Recherche de vidéos…|Vérification du taux…|Analyse du code…|Écriture du code…|Observation de l’image…|Préparation du document…|recherche|Image|Vidéo|Voix|Créé avec {n}.',
  'de': 'Suche läuft…|Nachrichten werden gesucht…|Videos werden gesucht…|Kurse werden geprüft…|Code wird analysiert…|Code wird geschrieben…|Bild wird angesehen…|Dokument wird vorbereitet…|Suche|Bild|Video|Stimme|Erstellt mit {n}.',
  'it': 'Ricerca in corso…|Ricerca di notizie…|Ricerca di video…|Controllo del cambio…|Analisi del codice…|Scrittura del codice…|Osservazione dell’immagine…|Preparazione del documento…|ricerca|Immagine|Video|Voce|Creato con {n}.',
  'nl': 'Zoeken…|Nieuws zoeken…|Video’s zoeken…|Koersen controleren…|Code analyseren…|Code schrijven…|Afbeelding bekijken…|Document voorbereiden…|zoeken|Afbeelding|Video|Stem|Gemaakt met {n}.',
  'ca': 'Cercant…|Cercant notícies…|Cercant vídeos…|Consultant el canvi…|Analitzant el codi…|Escrivint el codi…|Observant la imatge…|Preparant el document…|cercant|Imatge|Vídeo|Veu|Creat amb {n}.',
  'sv': 'Söker…|Söker nyheter…|Söker videor…|Kontrollerar växelkursen…|Analyserar koden…|Skriver kod…|Tittar på bilden…|Förbereder dokumentet…|söker|Bild|Video|Röst|Skapad med {n}.',
  'no': 'Søker…|Søker etter nyheter…|Søker etter videoer…|Sjekker valutakursen…|Analyserer koden…|Skriver kode…|Ser på bildet…|Forbereder dokumentet…|søker|Bilde|Video|Stemme|Laget med {n}.',
  'da': 'Søger…|Søger efter nyheder…|Søger efter videoer…|Tjekker valutakursen…|Analyserer koden…|Skriver kode…|Ser på billedet…|Forbereder dokumentet…|søger|Billede|Video|Stemme|Lavet med {n}.',
  'fi': 'Haetaan…|Haetaan uutisia…|Haetaan videoita…|Tarkistetaan kursseja…|Analysoidaan koodia…|Kirjoitetaan koodia…|Tarkastellaan kuvaa…|Valmistellaan asiakirjaa…|haku|Kuva|Video|Ääni|Tehty mallilla {n}.',
  'pl': 'Szukam…|Szukam wiadomości…|Szukam filmów…|Sprawdzam kursy…|Analizuję kod…|Piszę kod…|Oglądam obraz…|Przygotowuję dokument…|szukam|Obraz|Wideo|Głos|Utworzono za pomocą {n}.',
  'ru': 'Ищу информацию…|Ищу новости…|Ищу видео…|Проверяю курс…|Анализирую код…|Пишу код…|Смотрю на изображение…|Готовлю документ…|поиск|Изображение|Видео|Голос|Создано с помощью {n}.',
  'uk': 'Шукаю інформацію…|Шукаю новини…|Шукаю відео…|Перевіряю курс…|Аналізую код…|Пишу код…|Дивлюся на зображення…|Готую документ…|пошук|Зображення|Відео|Голос|Створено за допомогою {n}.',
};
const KEYS: LoadingKey[] = ['info', 'news', 'video', 'fx', 'code', 'write', 'image', 'doc', 'query', 'tabImage', 'tabVideo', 'tabVoice', 'madeWith'];

/** lang = bahasa tampilan (profile.lang). Bahasa yang belum ada otomatis Inggris. */
const MEM: Record<string, [string, string]> = {
  'id': ['Mengecek memori…', 'Menyimpan ke memori…'],
  'en': ['Checking memory…', 'Saving to memory…'],
  'es': ['Revisando la memoria…', 'Guardando en la memoria…'],
  'ar': ['جارٍ فحص الذاكرة…', 'جارٍ الحفظ في الذاكرة…'],
  'zh': ['正在查看记忆…', '正在保存到记忆…'],
  'ja': ['メモリを確認中…', 'メモリに保存中…'],
  'ko': ['메모리 확인 중…', '메모리에 저장 중…'],
  'ru': ['Проверяю память…', 'Сохраняю в память…'],
  'hi': ['मेमोरी देख रहा हूँ…', 'मेमोरी में सेव कर रहा हूँ…'],
  'th': ['กำลังตรวจสอบความจำ…', 'กำลังบันทึกลงความจำ…'],
  'ms': ['Menyemak memori…', 'Menyimpan ke memori…'],
  'fr': ['Vérification de la mémoire…', 'Enregistrement en mémoire…'],
  'de': ['Speicher wird geprüft…', 'Wird im Speicher abgelegt…'],
  'pt': ['Verificando a memória…', 'Salvando na memória…'],
};

export function loadingText(lang: string | undefined, key: LoadingKey): string {
  const code = lang || 'id';
  if (key === 'memRead' || key === 'memSave') { const m = MEM[code] || MEM[code.split('-')[0]] || MEM.en; return key === 'memRead' ? m[0] : m[1]; }
  const row = ROWS[code] || ROWS[code.split('-')[0]] || ROWS.en;
  return row.split('|')[KEYS.indexOf(key)];
}
