// Label perpustakaan grup + beberapa kata umum model. Urutan: [Tautan, Dok, Belum ada tautan, Belum ada dokumen, Chat]. Lainnya: Inggris.
const T: Record<string, string[]> = {
  id: ['Tautan', 'Dok', 'Belum ada tautan', 'Belum ada dokumen', 'Chat'],
  en: ['Links', 'Docs', 'No links yet', 'No documents yet', 'Chat'],
  ms: ['Pautan', 'Dok', 'Belum ada pautan', 'Belum ada dokumen', 'Sembang'],
  jv: ['Tautan', 'Dok', 'Durung ana tautan', 'Durung ana dokumen', 'Chat'],
  su: ['Tautan', 'Dok', 'Acan aya tautan', 'Acan aya dokumén', 'Chat'],
  ja: ['リンク', 'ドキュメント', 'リンクはまだありません', 'ドキュメントはまだありません', 'チャット'],
  ko: ['링크', '문서', '아직 링크가 없어요', '아직 문서가 없어요', '채팅'],
  'zh-CN': ['链接', '文档', '还没有链接', '还没有文档', '聊天'],
  'zh-TW': ['連結', '文件', '還沒有連結', '還沒有文件', '聊天'],
  es: ['Enlaces', 'Docs', 'Aún no hay enlaces', 'Aún no hay documentos', 'Chat'],
  pt: ['Links', 'Docs', 'Ainda não há links', 'Ainda não há documentos', 'Chat'],
  fr: ['Liens', 'Docs', 'Aucun lien pour l’instant', 'Aucun document pour l’instant', 'Chat'],
  de: ['Links', 'Dokumente', 'Noch keine Links', 'Noch keine Dokumente', 'Chat'],
  it: ['Link', 'Documenti', 'Ancora nessun link', 'Ancora nessun documento', 'Chat'],
  nl: ['Links', 'Documenten', 'Nog geen links', 'Nog geen documenten', 'Chat'],
  ru: ['Ссылки', 'Документы', 'Ссылок пока нет', 'Документов пока нет', 'Чат'],
  ar: ['الروابط', 'المستندات', 'لا توجد روابط بعد', 'لا توجد مستندات بعد', 'دردشة'],
  hi: ['लिंक', 'दस्तावेज़', 'अभी कोई लिंक नहीं', 'अभी कोई दस्तावेज़ नहीं', 'चैट'],
  tr: ['Bağlantılar', 'Belgeler', 'Henüz bağlantı yok', 'Henüz belge yok', 'Sohbet'],
  vi: ['Liên kết', 'Tài liệu', 'Chưa có liên kết', 'Chưa có tài liệu', 'Trò chuyện'],
  th: ['ลิงก์', 'เอกสาร', 'ยังไม่มีลิงก์', 'ยังไม่มีเอกสาร', 'แชต'],
};
export const groupLibText = (lang: string): string[] => T[lang] || T[String(lang || '').split('-')[0]] || T.en;

// "{n} butuh paket {p} ke atas."
const NEED: Record<string, string> = {
  id: '{n} butuh paket {p} ke atas.', en: '{n} needs the {p} plan or higher.', ms: '{n} memerlukan pelan {p} ke atas.',
  jv: '{n} butuh paket {p} munggah.', su: '{n} butuh paket {p} ka luhur.',
  ja: '{n}には{p}プラン以上が必要です。', ko: '{n}은(는) {p} 요금제 이상이 필요해요.', 'zh-CN': '{n} 需要 {p} 或更高套餐。', 'zh-TW': '{n} 需要 {p} 或更高方案。',
  es: '{n} requiere el plan {p} o superior.', pt: '{n} precisa do plano {p} ou superior.', fr: '{n} nécessite l’offre {p} ou supérieure.',
  de: '{n} benötigt den Tarif {p} oder höher.', it: '{n} richiede il piano {p} o superiore.', nl: '{n} vereist het {p}-abonnement of hoger.',
  ru: '{n} требует тариф {p} или выше.', ar: '{n} يتطلب باقة {p} أو أعلى.', hi: '{n} के लिए {p} या उससे ऊपर का प्लान चाहिए।',
  tr: '{n} için {p} veya üzeri paket gerekir.', vi: '{n} cần gói {p} trở lên.', th: '{n} ต้องใช้แพ็กเกจ {p} ขึ้นไป',
};
export const needPlanText = (lang: string, n: string, p: string): string =>
  (NEED[lang] || NEED[String(lang || '').split('-')[0]] || NEED.en).split('{n}').join(n).split('{p}').join(p);

// Contoh pertanyaan + jawaban di pratinjau ukuran teks (halaman Tampilan)
const PREVIEW: Record<string, string[]> = {
  id: ['Apa kebenaran alam semesta?', 'Alam semesta adalah sistem luas berisi hukum dan misteri.'],
  en: ['What is the truth of the universe?', 'The universe is a vast system of laws and mysteries.'],
  ms: ['Apakah kebenaran alam semesta?', 'Alam semesta ialah sistem luas yang penuh hukum dan misteri.'],
  jv: ['Apa kasunyatan alam semesta?', 'Alam semesta iku sistem jembar sing kebak paugeran lan misteri.'],
  su: ['Naon kanyataan jagat raya?', 'Jagat raya téh sistem lega pinuh ku hukum jeung misteri.'],
  ja: ['宇宙の真理とは何ですか？', '宇宙は法則と謎に満ちた広大なシステムです。'],
  ko: ['우주의 진리는 무엇인가요?', '우주는 법칙과 신비로 가득한 거대한 체계예요.'],
  'zh-CN': ['宇宙的真相是什么？', '宇宙是一个充满规律与奥秘的浩瀚体系。'],
  'zh-TW': ['宇宙的真相是什麼？', '宇宙是一個充滿規律與奧祕的浩瀚體系。'],
  es: ['¿Cuál es la verdad del universo?', 'El universo es un vasto sistema de leyes y misterios.'],
  pt: ['Qual é a verdade do universo?', 'O universo é um vasto sistema de leis e mistérios.'],
  fr: ['Quelle est la vérité de l’univers ?', 'L’univers est un vaste système de lois et de mystères.'],
  de: ['Was ist die Wahrheit des Universums?', 'Das Universum ist ein riesiges System aus Gesetzen und Rätseln.'],
  it: ['Qual è la verità dell’universo?', 'L’universo è un vasto sistema di leggi e misteri.'],
  nl: ['Wat is de waarheid van het universum?', 'Het universum is een enorm systeem van wetten en mysteries.'],
  ru: ['В чём истина Вселенной?', 'Вселенная — это огромная система законов и тайн.'],
  ar: ['ما حقيقة الكون؟', 'الكون نظام شاسع من القوانين والألغاز.'],
  hi: ['ब्रह्मांड का सच क्या है?', 'ब्रह्मांड नियमों और रहस्यों की एक विशाल व्यवस्था है।'],
  tr: ['Evrenin gerçeği nedir?', 'Evren, yasalar ve gizemlerle dolu engin bir sistemdir.'],
  vi: ['Sự thật của vũ trụ là gì?', 'Vũ trụ là một hệ thống rộng lớn của các quy luật và bí ẩn.'],
  th: ['ความจริงของจักรวาลคืออะไร', 'จักรวาลคือระบบอันกว้างใหญ่ของกฎและความลึกลับ'],
};
export const previewText = (lang: string): string[] => PREVIEW[lang] || PREVIEW[String(lang || '').split('-')[0]] || PREVIEW.en;
