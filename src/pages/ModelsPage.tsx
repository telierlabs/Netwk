import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';
import { useProfile } from '../hooks/useProfile';
import { AILogo } from '../components/chat/AILogo';
import { RUNWARE_MODELS, type RunwareKind, type RunwareModel } from '../lib/runwareModels';

interface ModelsPageProps {
  onBack?: () => void;
}

type L = { id: string; en: string };

// Urutan & judul bagian
const SECTIONS: { kind: RunwareKind; title: L }[] = [
  { kind: 'chat', title: { id: 'Chat', en: 'Chat' } },
  { kind: 'image', title: { id: 'Gambar', en: 'Image' } },
  { kind: 'video', title: { id: 'Video', en: 'Video' } },
  { kind: 'voice', title: { id: 'Suara', en: 'Voice' } },
];

const KIND_LABEL: Record<RunwareKind, L> = {
  chat: { id: 'Model chat', en: 'Chat model' },
  image: { id: 'Model gambar', en: 'Image model' },
  video: { id: 'Model video', en: 'Video model' },
  voice: { id: 'Model suara', en: 'Voice model' },
};

// Kemampuan umum per jenis (tampil sebagai chip di popup)
const KIND_CAPS: Record<RunwareKind, { id: string[]; en: string[] }> = {
  chat: { id: ['Obrolan', 'Penulisan', 'Coding', 'Tanya jawab'], en: ['Chat', 'Writing', 'Coding', 'Q&A'] },
  image: { id: ['Teks ke gambar', 'Ilustrasi', 'Foto realistis'], en: ['Text to image', 'Illustration', 'Realistic photos'] },
  video: { id: ['Teks ke video', 'Klip singkat'], en: ['Text to video', 'Short clips'] },
  voice: { id: ['Teks ke suara', 'Narasi'], en: ['Text to speech', 'Narration'] },
};

// Deskripsi tiap model (kunci = id model di runwareModels.ts). Edit bebas sesuai kemampuan sebenarnya.
const DESC: Record<string, L> = {
  'deepseek:v4@flash': { id: 'Cepat dan hemat untuk obrolan harian, tanya jawab, dan membantu coding.', en: 'Fast and efficient for everyday chat, Q&A, and coding help.' },
  'openai:gpt@6-luna': { id: 'Model serbaguna dari OpenAI untuk obrolan, penulisan, dan penalaran.', en: 'A versatile OpenAI model for chat, writing, and reasoning.' },
  'anthropic:claude@haiku-5.5': { id: 'Model Claude yang ringan dan cepat untuk jawaban singkat dan tugas harian.', en: 'A light, fast Claude model for quick answers and everyday tasks.' },
  'anthropic:claude@sonnet-5.5': { id: 'Seimbang antara kecepatan dan kualitas, kuat untuk menulis dan coding.', en: 'A balance of speed and quality, strong at writing and coding.' },
  'google:gemini@3.1-flash-lite': { id: 'Gemini versi ringan yang cepat dan hemat untuk tugas harian.', en: 'A light Gemini that is fast and efficient for everyday tasks.' },
  'google:gemma@4-31b': { id: 'Model terbuka dari Google (31 miliar parameter) untuk obrolan dan penalaran.', en: 'An open Google model (31B parameters) for chat and reasoning.' },
  'minimax:m3.1@flash': { id: 'Cepat dan efisien untuk obrolan dan penulisan.', en: 'Fast and efficient for chat and writing.' },
  'zai:glm@5.3-flash': { id: 'Model cepat dari Z.ai untuk obrolan dan coding.', en: 'A fast Z.ai model for chat and coding.' },
  'xai:grok@4.3': { id: 'Model dari xAI dengan penalaran kuat dan gaya jawaban santai.', en: 'An xAI model with strong reasoning and a casual style.' },
  'alibaba:qwen@4-max': { id: 'Model paling besar di seri Qwen untuk tugas kompleks dan multibahasa.', en: 'The largest model in the Qwen series for complex and multilingual tasks.' },
  'google:gemini@4-hydrogen': { id: 'Model Gemini generasi baru untuk obrolan dan pemahaman yang luas.', en: 'A new-generation Gemini model for chat and broad understanding.' },
  'moonshotai:kimi@k3.1-pro': { id: 'Model dari Moonshot AI untuk penalaran, dokumen panjang, dan coding.', en: 'A Moonshot AI model for reasoning, long documents, and coding.' },
  'anthropic:claude@opus-5.5': { id: 'Model Claude paling mampu untuk tugas rumit dan penalaran mendalam.', en: 'The most capable Claude model for complex tasks and deep reasoning.' },
  'runware:400@6': { id: 'Pembuat gambar dari teks yang cepat dengan detail bagus.', en: 'A fast text-to-image generator with good detail.' },
  'rundiffusion:300@100': { id: 'Pembuat gambar cepat dengan gaya realistis.', en: 'A fast image generator with a realistic style.' },
  'klingai:kling-image@3': { id: 'Pembuat gambar dari Kling AI untuk visual yang detail.', en: 'An image generator from Kling AI for detailed visuals.' },
  'google:gemini-nano-banana@3': { id: 'Pembuat dan pengedit gambar dari Google Gemini.', en: 'An image generator and editor from Google Gemini.' },
  'prunaai:p-video@2-pro': { id: 'Pembuat video dari teks atau gambar.', en: 'Generates video from text or images.' },
  'xai:grok-imagine@video-1.5-lite': { id: 'Pembuat video singkat dari xAI, versi ringan dan cepat.', en: 'A short-video generator from xAI, light and fast.' },
  'google:gemini@omni-flash-1.2': { id: 'Model video Gemini yang cepat.', en: 'A fast Gemini video model.' },
  'heygen:voice@1.0-turbo': { id: 'Suara AI yang natural untuk narasi dan jawaban bersuara.', en: 'Natural AI voice for narration and spoken replies.' },
};

const TEXT: Record<string, Record<string, string>> = {
  id: { title: 'Model AI', close: 'Tutup', intro: 'Model AI yang digunakan Cylen.', about: 'Kemampuan', done: 'Tutup' },
  en: { title: 'AI Models', close: 'Close', intro: 'The AI models Cylen uses.', about: 'Capabilities', done: 'Close' },
};

export const ModelsPage: React.FC<ModelsPageProps> = ({ onBack }) => {
  const { profile } = useProfile();
  const lang: 'id' | 'en' = profile.lang === 'en' ? 'en' : 'id';
  const tx = TEXT[lang];
  const [selected, setSelected] = useState<RunwareModel | null>(null);
  const all = RUNWARE_MODELS as readonly RunwareModel[];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)] relative z-50 overflow-hidden">
      <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
        <button onClick={onBack} aria-label={tx.close} className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors">
          <X size={26} strokeWidth={2} />
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{tx.title}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
        <div className="max-w-2xl mx-auto pt-1 pb-10">
          <p className="px-6 mb-1 text-[15px] text-[var(--mu)]">{tx.intro}</p>
          {SECTIONS.map(sec => {
            const list = all.filter(m => m.kind === sec.kind);
            if (!list.length) return null;
            return (
              <div key={sec.kind}>
                <div className="px-6 mt-6 mb-2 text-[16px] font-medium text-[var(--mu)]">{sec.title[lang]}</div>
                <div className="mx-3 flex flex-col gap-[2px]">
                  {list.map((m, i) => (
                    <button
                      key={m.id}
                      onClick={() => setSelected(m)}
                      className={cn(
                        'w-full flex items-center gap-4 bg-[var(--sf)] px-5 py-3.5 text-left transition-[transform,background-color] active:scale-[0.985] active:bg-[var(--ib)]',
                        list.length === 1 ? 'rounded-[28px]' : i === 0 ? 'rounded-t-[28px] rounded-b-[6px]' : i === list.length - 1 ? 'rounded-t-[6px] rounded-b-[28px]' : 'rounded-[6px]'
                      )}
                    >
                      <AILogo name={m.name} size={36} />
                      <span className="flex-1 min-w-0 text-[17px] font-medium text-[var(--text)] truncate">{m.name}</span>
                      <ChevronRight size={20} className="text-[var(--mu)] flex-shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Popup deskripsi model */}
      <AnimatePresence>
        {selected && (
          <>
            <motion.div
              key="scrim"
              initial={{ opacity: 0 }} animate={{ opacity: 0.5 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelected(null)}
              className="absolute inset-0 bg-black z-[60]"
            />
            <motion.div
              key="sheet"
              initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
              transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
              className="absolute left-0 right-0 bottom-0 z-[61] bg-[var(--bg)] border-t border-[var(--bd)] rounded-t-[28px] px-6 pt-3"
              style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))' }}
            >
              <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-[var(--bd)]" />
              <div className="flex items-center gap-4">
                <AILogo name={selected.name} size={56} />
                <div className="min-w-0">
                  <div className="text-[22px] font-semibold tracking-tight text-[var(--text)] truncate">{selected.name}</div>
                  <div className="text-[15px] text-[var(--mu)]">{KIND_LABEL[selected.kind][lang]}</div>
                </div>
              </div>
              <p className="mt-5 text-[16px] leading-relaxed text-[var(--text)]">{(DESC[selected.id] || { id: '', en: '' })[lang]}</p>
              <div className="mt-5 text-[13px] font-semibold uppercase tracking-wider text-[var(--mu)]">{tx.about}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {KIND_CAPS[selected.kind][lang].map(c => (
                  <span key={c} className="px-3.5 py-1.5 rounded-full bg-[var(--sf)] text-[14px] font-medium text-[var(--text)]">{c}</span>
                ))}
              </div>
              <button onClick={() => setSelected(null)} className="mt-7 w-full py-3.5 rounded-full bg-[var(--text)] text-[var(--bg)] text-[16px] font-bold active:scale-[0.985] transition-transform">
                {tx.done}
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
