// Deskripsi suara per bahasa. Urutan nada: Kind, Mellow, Lively, Comforting, Peppy, Relaxed, Steady, Crisp, Sober, Considered. Lalu [Perempuan, Laki-laki].
const TONES = ['Kind, approachable', 'Mellow, soft-spoken', 'Lively, spirited', 'Comforting, gentle', 'Peppy, animated', 'Relaxed, casual', 'Steady, deliberate', 'Crisp, businesslike', 'Sober, poised', 'Considered, articulate'];
const T: Record<string, string[]> = {
  ms: ['Mesra dan mudah didekati', 'Lembut dan perlahan', 'Ceria dan bersemangat', 'Menenangkan dan lembut', 'Lincah dan ekspresif', 'Santai dan bersahaja', 'Mantap dan tenang', 'Tegas dan profesional', 'Serius dan berwibawa', 'Jelas dan tersusun', 'Perempuan', 'Lelaki'],
  ja: ['親しみやすく優しい', '穏やかで控えめ', '元気で活発', '安心感のある優しい声', '明るく表情豊か', 'リラックスしたカジュアル', '落ち着いて着実', 'きびきびとビジネスライク', '真面目で品がある', '丁寧で分かりやすい', '女性', '男性'],
  ko: ['친절하고 다가가기 쉬운', '차분하고 조용한', '활기차고 생기 있는', '편안하고 부드러운', '발랄하고 생동감 있는', '느긋하고 캐주얼한', '안정적이고 신중한', '또렷하고 비즈니스적인', '진중하고 품위 있는', '사려 깊고 명료한', '여성', '남성'],
  'zh-CN': ['亲切易近', '柔和轻声', '活泼有朝气', '温暖安抚', '俏皮生动', '轻松随意', '沉稳从容', '干练专业', '严肃稳重', '条理清晰', '女声', '男声'],
  'zh-TW': ['親切易近', '柔和輕聲', '活潑有朝氣', '溫暖安撫', '俏皮生動', '輕鬆隨意', '沉穩從容', '幹練專業', '嚴肅穩重', '條理清晰', '女聲', '男聲'],
  es: ['Amable y cercana', 'Suave y de voz baja', 'Viva y enérgica', 'Reconfortante y suave', 'Animada y expresiva', 'Relajada e informal', 'Firme y pausada', 'Clara y profesional', 'Seria y serena', 'Reflexiva y articulada', 'Femenina', 'Masculina'],
  pt: ['Gentil e acessível', 'Suave e de voz baixa', 'Animada e cheia de energia', 'Reconfortante e gentil', 'Animada e expressiva', 'Relaxada e casual', 'Firme e ponderada', 'Objetiva e profissional', 'Séria e elegante', 'Refletida e articulada', 'Feminina', 'Masculina'],
  fr: ['Aimable et accessible', 'Douce et posée', 'Vive et enthousiaste', 'Réconfortante et douce', 'Pétillante et expressive', 'Détendue et décontractée', 'Posée et mesurée', 'Nette et professionnelle', 'Sérieuse et distinguée', 'Réfléchie et éloquente', 'Féminine', 'Masculine'],
  de: ['Freundlich und nahbar', 'Sanft und leise', 'Lebhaft und temperamentvoll', 'Tröstlich und sanft', 'Spritzig und ausdrucksstark', 'Entspannt und locker', 'Ruhig und bedacht', 'Klar und geschäftsmäßig', 'Nüchtern und gefasst', 'Bedacht und wortgewandt', 'Weiblich', 'Männlich'],
  it: ['Gentile e alla mano', 'Morbida e sommessa', 'Vivace e briosa', 'Rassicurante e dolce', 'Brillante ed espressiva', 'Rilassata e informale', 'Salda e posata', 'Chiara e professionale', 'Seria e composta', 'Riflessiva e articolata', 'Femminile', 'Maschile'],
  nl: ['Vriendelijk en benaderbaar', 'Zacht en rustig', 'Levendig en energiek', 'Geruststellend en zacht', 'Levendig en expressief', 'Ontspannen en informeel', 'Stabiel en bedachtzaam', 'Helder en zakelijk', 'Nuchter en beheerst', 'Weloverwogen en welbespraakt', 'Vrouwelijk', 'Mannelijk'],
  ru: ['Добрый и располагающий', 'Мягкий и тихий', 'Живой и бодрый', 'Успокаивающий и мягкий', 'Задорный и выразительный', 'Расслабленный и непринуждённый', 'Уверенный и неспешный', 'Чёткий и деловой', 'Серьёзный и собранный', 'Вдумчивый и чёткий', 'Женский', 'Мужской'],
  ar: ['لطيف وودود', 'هادئ وخافت', 'حيوي ومفعم بالنشاط', 'مطمئن ولطيف', 'مرح ومعبّر', 'مسترخٍ وعفوي', 'ثابت ومتأنٍ', 'حازم ومهني', 'جاد ومتزن', 'مدروس وواضح', 'أنثى', 'ذكر'],
  hi: ['मिलनसार और सहज', 'कोमल और धीमी आवाज़', 'जोशीली और ऊर्जावान', 'सुकून देने वाली और नरम', 'चंचल और भावपूर्ण', 'आरामदायक और सहज', 'स्थिर और सोच-समझकर', 'स्पष्ट और पेशेवर', 'गंभीर और संयमित', 'सोचा-समझा और स्पष्ट', 'महिला', 'पुरुष'],
  tr: ['Sıcakkanlı ve yaklaşılabilir', 'Yumuşak ve kısık sesli', 'Canlı ve hareketli', 'Rahatlatıcı ve nazik', 'Neşeli ve etkileyici', 'Rahat ve samimi', 'Sakin ve ölçülü', 'Net ve profesyonel', 'Ciddi ve vakur', 'Düşünceli ve akıcı', 'Kadın', 'Erkek'],
  vi: ['Thân thiện, dễ gần', 'Dịu dàng, nhỏ nhẹ', 'Sôi nổi, đầy năng lượng', 'An ủi, nhẹ nhàng', 'Tươi vui, biểu cảm', 'Thoải mái, tự nhiên', 'Vững vàng, điềm đạm', 'Rành mạch, chuyên nghiệp', 'Nghiêm túc, đĩnh đạc', 'Chu đáo, rõ ràng', 'Nữ', 'Nam'],
  th: ['เป็นมิตรเข้าถึงง่าย', 'นุ่มนวลและเสียงเบา', 'ร่าเริงมีชีวิตชีวา', 'ปลอบประโลมและอ่อนโยน', 'สดใสและแสดงออกเก่ง', 'ผ่อนคลายสบาย ๆ', 'มั่นคงและรอบคอบ', 'ชัดเจนและเป็นมืออาชีพ', 'จริงจังและสง่างาม', 'รอบคอบและพูดชัดถ้อยชัดคำ', 'ผู้หญิง', 'ผู้ชาย'],
};
export function voiceDesc(lang: string | undefined, v: { gender: 'f' | 'm'; en: string; idn: string }): string {
  const l = String(lang || 'id');
  if (l === 'id' || l === 'jv' || l === 'su') return v.idn;
  const arr = T[l] || T[l.split('-')[0]];
  if (!arr) return `${v.en}.`;
  const tone = v.en.split(' · ')[1] || '';
  const i = TONES.indexOf(tone);
  if (i < 0) return `${v.en}.`;
  return `${arr[v.gender === 'f' ? 10 : 11]} · ${arr[i]}.`;
}
