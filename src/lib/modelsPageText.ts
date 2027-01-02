// Teks halaman "Model AI". Urutan: [judul, pengantar, tentang, kemampuan, tutup, Chat, Gambar, Video, Suara, Model chat, Model gambar, Model video, Model suara]
const T: Record<string, string[]> = {
  id: ['Model AI', 'Model AI yang digunakan Cylen.', 'Tentang model', 'Kemampuan', 'Tutup', 'Chat', 'Gambar', 'Video', 'Suara', 'Model chat', 'Model gambar', 'Model video', 'Model suara'],
  en: ['AI Models', 'The AI models Cylen uses.', 'About', 'Capabilities', 'Close', 'Chat', 'Image', 'Video', 'Voice', 'Chat model', 'Image model', 'Video model', 'Voice model'],
  ms: ['Model AI', 'Model AI yang digunakan Cylen.', 'Tentang model', 'Keupayaan', 'Tutup', 'Sembang', 'Imej', 'Video', 'Suara', 'Model sembang', 'Model imej', 'Model video', 'Model suara'],
  jv: ['Model AI', 'Model AI sing dipigunakake Cylen.', 'Babagan model', 'Kemampuan', 'Tutup', 'Chat', 'Gambar', 'Video', 'Swara', 'Model chat', 'Model gambar', 'Model video', 'Model swara'],
  su: ['Modél AI', 'Modél AI anu dipaké Cylen.', 'Ngeunaan modél', 'Kamampuh', 'Tutup', 'Chat', 'Gambar', 'Video', 'Sora', 'Modél chat', 'Modél gambar', 'Modél video', 'Modél sora'],
  ja: ['AIモデル', 'Cylenが使っているAIモデルです。', 'モデルについて', '機能', '閉じる', 'チャット', '画像', '動画', '音声', 'チャットモデル', '画像モデル', '動画モデル', '音声モデル'],
  ko: ['AI 모델', 'Cylen이 사용하는 AI 모델이에요.', '모델 소개', '기능', '닫기', '채팅', '이미지', '동영상', '음성', '채팅 모델', '이미지 모델', '동영상 모델', '음성 모델'],
  'zh-CN': ['AI 模型', 'Cylen 使用的 AI 模型。', '关于模型', '能力', '关闭', '聊天', '图片', '视频', '语音', '聊天模型', '图片模型', '视频模型', '语音模型'],
  'zh-TW': ['AI 模型', 'Cylen 使用的 AI 模型。', '關於模型', '能力', '關閉', '聊天', '圖片', '影片', '語音', '聊天模型', '圖片模型', '影片模型', '語音模型'],
  es: ['Modelos de IA', 'Los modelos de IA que usa Cylen.', 'Acerca del modelo', 'Capacidades', 'Cerrar', 'Chat', 'Imagen', 'Vídeo', 'Voz', 'Modelo de chat', 'Modelo de imagen', 'Modelo de vídeo', 'Modelo de voz'],
  pt: ['Modelos de IA', 'Os modelos de IA que o Cylen usa.', 'Sobre o modelo', 'Recursos', 'Fechar', 'Chat', 'Imagem', 'Vídeo', 'Voz', 'Modelo de chat', 'Modelo de imagem', 'Modelo de vídeo', 'Modelo de voz'],
  fr: ['Modèles d’IA', 'Les modèles d’IA utilisés par Cylen.', 'À propos du modèle', 'Capacités', 'Fermer', 'Chat', 'Image', 'Vidéo', 'Voix', 'Modèle de chat', 'Modèle d’image', 'Modèle vidéo', 'Modèle vocal'],
  de: ['KI-Modelle', 'Die KI-Modelle, die Cylen verwendet.', 'Über das Modell', 'Fähigkeiten', 'Schließen', 'Chat', 'Bild', 'Video', 'Stimme', 'Chat-Modell', 'Bildmodell', 'Videomodell', 'Stimmmodell'],
  it: ['Modelli IA', 'I modelli IA usati da Cylen.', 'Informazioni sul modello', 'Capacità', 'Chiudi', 'Chat', 'Immagine', 'Video', 'Voce', 'Modello chat', 'Modello immagine', 'Modello video', 'Modello vocale'],
  nl: ['AI-modellen', 'De AI-modellen die Cylen gebruikt.', 'Over het model', 'Mogelijkheden', 'Sluiten', 'Chat', 'Afbeelding', 'Video', 'Stem', 'Chatmodel', 'Afbeeldingsmodel', 'Videomodel', 'Stemmodel'],
  ru: ['Модели ИИ', 'Модели ИИ, которые использует Cylen.', 'О модели', 'Возможности', 'Закрыть', 'Чат', 'Изображения', 'Видео', 'Голос', 'Модель чата', 'Модель изображений', 'Модель видео', 'Модель голоса'],
  ar: ['نماذج الذكاء الاصطناعي', 'نماذج الذكاء الاصطناعي التي يستخدمها Cylen.', 'عن النموذج', 'القدرات', 'إغلاق', 'دردشة', 'صور', 'فيديو', 'صوت', 'نموذج الدردشة', 'نموذج الصور', 'نموذج الفيديو', 'نموذج الصوت'],
  hi: ['AI मॉडल', 'Cylen जिन AI मॉडल का उपयोग करता है।', 'मॉडल के बारे में', 'क्षमताएँ', 'बंद करें', 'चैट', 'इमेज', 'वीडियो', 'आवाज़', 'चैट मॉडल', 'इमेज मॉडल', 'वीडियो मॉडल', 'आवाज़ मॉडल'],
  tr: ['Yapay zeka modelleri', 'Cylen’in kullandığı yapay zeka modelleri.', 'Model hakkında', 'Yetenekler', 'Kapat', 'Sohbet', 'Görsel', 'Video', 'Ses', 'Sohbet modeli', 'Görsel modeli', 'Video modeli', 'Ses modeli'],
  vi: ['Mô hình AI', 'Các mô hình AI mà Cylen sử dụng.', 'Về mô hình', 'Khả năng', 'Đóng', 'Trò chuyện', 'Hình ảnh', 'Video', 'Giọng nói', 'Mô hình chat', 'Mô hình hình ảnh', 'Mô hình video', 'Mô hình giọng nói'],
  th: ['โมเดล AI', 'โมเดล AI ที่ Cylen ใช้', 'เกี่ยวกับโมเดล', 'ความสามารถ', 'ปิด', 'แชต', 'ภาพ', 'วิดีโอ', 'เสียง', 'โมเดลแชต', 'โมเดลภาพ', 'โมเดลวิดีโอ', 'โมเดลเสียง'],
};
export const modelsPageText = (lang: string): string[] => T[lang] || T[String(lang || '').split('-')[0]] || T.en;
export const hasModelsLoc = (lang: string): boolean => lang === 'id' || lang === 'en' || !!(T[lang] || T[String(lang || '').split('-')[0]]);
