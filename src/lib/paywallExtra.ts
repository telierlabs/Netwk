// Teks tambahan halaman langganan. Urutan: [xChatMore, xModelsAdv, xAgent, xAgentMore, xMem, xMemMore, catatan diskon ({p}=persen, {m}=harga bulanan)]
export const EXTRA_KEYS = ['xChatMore', 'xModelsAdv', 'xAgent', 'xAgentMore', 'xMem', 'xMemMore'] as const;
const T: Record<string, string[]> = {
  id: ['Percakapan lebih banyak', 'Akses berbagai AI lebih canggih', 'Akses ke AI agen', 'AI agen lebih banyak', 'Memori', 'Memori lebih besar', 'Diskon {p}% bulan pertama, lalu {m}/bulan'],
  en: ['More conversations', 'Access to more advanced AIs', 'Access to AI agents', 'More AI agent usage', 'Memory', 'Larger memory', '{p}% off your first month, then {m}/month'],
  ms: ['Lebih banyak perbualan', 'Akses kepada AI yang lebih canggih', 'Akses kepada ejen AI', 'Lebih banyak penggunaan ejen AI', 'Memori', 'Memori lebih besar', 'Diskaun {p}% bulan pertama, kemudian {m}/bulan'],
  jv: ['Obrolan luwih akeh', 'Akses menyang AI sing luwih canggih', 'Akses menyang AI agen', 'AI agen luwih akeh', 'Memori', 'Memori luwih gedhe', 'Diskon {p}% sasi kapisan, banjur {m}/sasi'],
  su: ['Paguneman leuwih loba', 'Aksés ka AI anu leuwih canggih', 'Aksés ka AI agén', 'AI agén leuwih loba', 'Mémori', 'Mémori leuwih gedé', 'Diskon {p}% bulan kahiji, terus {m}/bulan'],
  ja: ['より多くの会話', 'より高度なAIを利用可能', 'AIエージェントを利用可能', 'AIエージェントをより多く利用', 'メモリ', '大容量メモリ', '初月{p}%オフ、その後は月額{m}'],
  ko: ['더 많은 대화', '더 고급 AI 이용', 'AI 에이전트 이용', 'AI 에이전트 더 많이 이용', '메모리', '더 큰 메모리', '첫 달 {p}% 할인, 이후 월 {m}'],
  'zh-CN': ['更多对话', '使用更先进的 AI', '使用 AI 智能体', '更多 AI 智能体用量', '记忆', '更大记忆', '首月 {p}% 优惠，之后每月 {m}'],
  'zh-TW': ['更多對話', '使用更先進的 AI', '使用 AI 代理', '更多 AI 代理用量', '記憶', '更大記憶', '首月 {p}% 優惠，之後每月 {m}'],
  es: ['Más conversaciones', 'Acceso a IA más avanzadas', 'Acceso a agentes de IA', 'Más uso de agentes de IA', 'Memoria', 'Memoria más grande', '{p}% de descuento el primer mes, luego {m}/mes'],
  pt: ['Mais conversas', 'Acesso a IAs mais avançadas', 'Acesso a agentes de IA', 'Mais uso de agentes de IA', 'Memória', 'Memória maior', '{p}% de desconto no primeiro mês, depois {m}/mês'],
  fr: ['Plus de conversations', 'Accès à des IA plus avancées', 'Accès aux agents IA', 'Plus d’usage des agents IA', 'Mémoire', 'Mémoire plus grande', '{p} % de réduction le premier mois, puis {m}/mois'],
  de: ['Mehr Unterhaltungen', 'Zugang zu leistungsstärkeren KIs', 'Zugang zu KI-Agenten', 'Mehr KI-Agenten-Nutzung', 'Gedächtnis', 'Größeres Gedächtnis', '{p} % Rabatt im ersten Monat, danach {m}/Monat'],
  it: ['Più conversazioni', 'Accesso a IA più avanzate', 'Accesso agli agenti IA', 'Più utilizzo degli agenti IA', 'Memoria', 'Memoria più grande', '{p}% di sconto il primo mese, poi {m}/mese'],
  nl: ['Meer gesprekken', 'Toegang tot geavanceerdere AI’s', 'Toegang tot AI-agents', 'Meer AI-agentgebruik', 'Geheugen', 'Groter geheugen', '{p}% korting op de eerste maand, daarna {m}/maand'],
  ru: ['Больше разговоров', 'Доступ к более продвинутым ИИ', 'Доступ к ИИ-агентам', 'Больше использования ИИ-агентов', 'Память', 'Больше памяти', 'Скидка {p}% на первый месяц, затем {m}/мес.'],
  ar: ['محادثات أكثر', 'الوصول إلى ذكاء اصطناعي أكثر تقدمًا', 'الوصول إلى وكلاء الذكاء الاصطناعي', 'استخدام أكثر لوكلاء الذكاء الاصطناعي', 'الذاكرة', 'ذاكرة أكبر', 'خصم {p}% على الشهر الأول، ثم {m}/شهر'],
  hi: ['ज़्यादा बातचीत', 'ज़्यादा उन्नत AI तक पहुँच', 'AI एजेंट तक पहुँच', 'AI एजेंट का ज़्यादा उपयोग', 'मेमोरी', 'बड़ी मेमोरी', 'पहले महीने {p}% की छूट, फिर {m}/माह'],
  tr: ['Daha fazla sohbet', 'Daha gelişmiş yapay zekalara erişim', 'Yapay zeka ajanlarına erişim', 'Daha fazla ajan kullanımı', 'Hafıza', 'Daha büyük hafıza', 'İlk ay %{p} indirim, sonra ayda {m}'],
  vi: ['Nhiều cuộc trò chuyện hơn', 'Truy cập AI tiên tiến hơn', 'Truy cập tác tử AI', 'Dùng tác tử AI nhiều hơn', 'Bộ nhớ', 'Bộ nhớ lớn hơn', 'Giảm {p}% tháng đầu, sau đó {m}/tháng'],
  th: ['สนทนาได้มากขึ้น', 'เข้าถึง AI ที่ล้ำกว่า', 'เข้าถึงเอเจนต์ AI', 'ใช้เอเจนต์ AI ได้มากขึ้น', 'หน่วยความจำ', 'หน่วยความจำใหญ่ขึ้น', 'ลด {p}% เดือนแรก จากนั้น {m}/เดือน'],
};
const pick = (lang?: string): string[] => T[String(lang || 'id')] || T[String(lang || 'id').split('-')[0]] || T.en;
export const extraLabel = (lang: string | undefined, key: typeof EXTRA_KEYS[number]): string => pick(lang)[EXTRA_KEYS.indexOf(key)];
export const firstNoteText = (lang: string | undefined, pct: number, monthly: string): string =>
  pick(lang)[6].split('{p}').join(String(pct)).split('{m}').join(monthly);
