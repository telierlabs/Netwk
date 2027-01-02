import React, { useState, useCallback, memo } from 'react';
import { X, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';
import { useProfile } from '../hooks/useProfile';
import { AILogo } from '../components/chat/AILogo';
import { modelsPageText } from '../lib/modelsPageText';
import { modelHint } from '../lib/modelHints';
import { RUNWARE_MODELS, type RunwareKind, type RunwareModel } from '../lib/runwareModels';

interface ModelsPageProps {
  onBack?: () => void;
}

type Lang = 'id' | 'en';
type L = { id: string; en: string };
type LL = { id: string[]; en: string[] };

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

// ── DESKRIPSI & KEMAMPUAN TIAP MODEL (kunci = id di runwareModels.ts). Edit bebas. ──
interface Info { desc: L; caps: LL }
const INFO: Record<string, Info> = {
  'deepseek:v4@flash': {
    desc: {
      id: 'Model cepat dan hemat dari DeepSeek. Respons keluar dengan cepat tapi tetap rapi, jadi enak dipakai untuk ngobrol sehari-hari, bertanya apa saja, merangkum teks, dan membantu menulis atau memperbaiki kode.',
      en: 'A fast, efficient model from DeepSeek. Replies come quickly yet stay tidy, great for daily chat, asking anything, summarizing text, and helping write or fix code.',
    },
    caps: { id: ['Obrolan harian', 'Coding', 'Ringkasan', 'Respons cepat', 'Hemat'], en: ['Daily chat', 'Coding', 'Summaries', 'Fast replies', 'Efficient'] },
  },
  'openai:gpt@6-luna': {
    desc: {
      id: 'Model serbaguna dari OpenAI. Kuat untuk percakapan natural, menulis berbagai jenis teks, menjelaskan konsep, dan menyelesaikan masalah yang butuh beberapa langkah berpikir.',
      en: 'A versatile model from OpenAI. Strong at natural conversation, writing many kinds of text, explaining concepts, and solving problems that take several steps of thinking.',
    },
    caps: { id: ['Percakapan natural', 'Penulisan', 'Penjelasan', 'Penalaran', 'Coding'], en: ['Natural chat', 'Writing', 'Explanations', 'Reasoning', 'Coding'] },
  },
  'anthropic:claude@haiku-5.5': {
    desc: {
      id: 'Model Claude yang paling ringan dan cepat. Cocok untuk jawaban singkat, tugas berulang, dan obrolan santai ketika kamu butuh balasan instan tanpa menunggu lama.',
      en: 'The lightest, fastest Claude model. Suited for short answers, repetitive tasks, and casual chat when you need an instant reply without waiting.',
    },
    caps: { id: ['Respons instan', 'Jawaban singkat', 'Tugas harian', 'Penulisan ringan'], en: ['Instant replies', 'Short answers', 'Daily tasks', 'Light writing'] },
  },
  'anthropic:claude@sonnet-5.5': {
    desc: {
      id: 'Model Claude yang seimbang antara kecepatan dan kualitas. Bagus untuk menulis panjang, menganalisis dokumen, dan coding, dengan jawaban yang rapi dan mudah dipahami.',
      en: 'A Claude model that balances speed and quality. Good for long-form writing, analyzing documents, and coding, with clear and easy-to-follow answers.',
    },
    caps: { id: ['Penulisan panjang', 'Analisis dokumen', 'Coding', 'Penalaran', 'Seimbang'], en: ['Long-form writing', 'Document analysis', 'Coding', 'Reasoning', 'Balanced'] },
  },
  'google:gemini@3.1-flash-lite': {
    desc: {
      id: 'Versi paling ringan dari Gemini. Sangat cepat dan hemat, pas untuk pertanyaan sehari-hari, terjemahan, dan merapikan tulisan.',
      en: 'The lightest version of Gemini. Very fast and efficient, ideal for everyday questions, translation, and polishing writing.',
    },
    caps: { id: ['Sangat cepat', 'Terjemahan', 'Tanya jawab', 'Multibahasa'], en: ['Very fast', 'Translation', 'Q&A', 'Multilingual'] },
  },
  'google:gemma@4-31b': {
    desc: {
      id: 'Model terbuka dari Google dengan 31 miliar parameter. Ukurannya cukup besar untuk menjawab dengan baik, menalar, dan membantu coding, sambil tetap efisien.',
      en: 'An open model from Google with 31 billion parameters. Large enough to answer well, reason, and help with code while staying efficient.',
    },
    caps: { id: ['Penalaran', 'Coding', 'Obrolan', 'Model terbuka'], en: ['Reasoning', 'Coding', 'Chat', 'Open model'] },
  },
  'minimax:m3.1@flash': {
    desc: {
      id: 'Model cepat dari MiniMax untuk obrolan dan penulisan. Gayanya luwes, enak dipakai untuk brainstorming ide, membuat caption, dan menulis cerita singkat.',
      en: 'A fast model from MiniMax for chat and writing. Flexible in style, nice for brainstorming ideas, writing captions, and short stories.',
    },
    caps: { id: ['Brainstorming', 'Penulisan kreatif', 'Obrolan', 'Respons cepat'], en: ['Brainstorming', 'Creative writing', 'Chat', 'Fast replies'] },
  },
  'zai:glm@5.3-flash': {
    desc: {
      id: 'Model cepat dari Z.ai. Seimbang untuk menjawab pertanyaan, menulis, dan membantu pekerjaan coding dengan respons yang ringkas.',
      en: 'A fast model from Z.ai. Well-rounded for answering questions, writing, and helping with coding, with concise responses.',
    },
    caps: { id: ['Tanya jawab', 'Coding', 'Penulisan', 'Respons cepat'], en: ['Q&A', 'Coding', 'Writing', 'Fast replies'] },
  },
  'xai:grok@4.3': {
    desc: {
      id: 'Model dari xAI dengan penalaran kuat dan gaya jawaban yang santai serta to the point. Cocok untuk diskusi, analisis, dan pertanyaan yang butuh sudut pandang berbeda.',
      en: 'A model from xAI with strong reasoning and a casual, to-the-point style. Great for discussion, analysis, and questions that call for a different angle.',
    },
    caps: { id: ['Penalaran', 'Diskusi', 'Analisis', 'Gaya santai'], en: ['Reasoning', 'Discussion', 'Analysis', 'Casual style'] },
  },
  'alibaba:qwen@4-max': {
    desc: {
      id: 'Model paling besar di seri Qwen dari Alibaba. Dirancang untuk tugas kompleks, dengan dukungan banyak bahasa dan kemampuan coding yang kuat.',
      en: "The largest model in Alibaba's Qwen series. Built for complex tasks, with broad multilingual support and strong coding ability.",
    },
    caps: { id: ['Tugas kompleks', 'Multibahasa', 'Coding', 'Penalaran'], en: ['Complex tasks', 'Multilingual', 'Coding', 'Reasoning'] },
  },
  'google:gemini@4-hydrogen': {
    desc: {
      id: 'Model Gemini generasi baru dari Google. Punya pemahaman luas untuk obrolan, penjelasan topik rumit, dan membantu menyusun tulisan maupun kode.',
      en: 'A new-generation Gemini model from Google. Broad understanding for chat, explaining tricky topics, and helping draft writing or code.',
    },
    caps: { id: ['Pemahaman luas', 'Penjelasan', 'Penulisan', 'Coding'], en: ['Broad understanding', 'Explanations', 'Writing', 'Coding'] },
  },
  'moonshotai:kimi@k3.1-pro': {
    desc: {
      id: 'Model Pro dari Moonshot AI. Unggul membaca teks panjang, menalar langkah demi langkah, dan membantu pekerjaan coding yang lebih rumit.',
      en: 'The Pro model from Moonshot AI. Excels at reading long text, reasoning step by step, and helping with more involved coding work.',
    },
    caps: { id: ['Teks panjang', 'Penalaran', 'Coding', 'Analisis'], en: ['Long text', 'Reasoning', 'Coding', 'Analysis'] },
  },
  'anthropic:claude@opus-5.5': {
    desc: {
      id: 'Model Claude paling mampu. Dipakai untuk pekerjaan yang rumit: riset mendalam, analisis panjang, coding besar, dan masalah yang butuh penalaran teliti.',
      en: 'The most capable Claude model. Used for demanding work: deep research, long analysis, large coding tasks, and problems that need careful reasoning.',
    },
    caps: { id: ['Penalaran mendalam', 'Riset', 'Coding besar', 'Analisis panjang'], en: ['Deep reasoning', 'Research', 'Large coding', 'Long analysis'] },
  },
  'runware:400@6': {
    desc: {
      id: 'Pembuat gambar dari teks yang cepat. Menghasilkan gambar dengan detail bagus dalam hitungan detik, cocok untuk ide visual, ilustrasi, dan konsep desain.',
      en: 'A fast text-to-image generator. Produces nicely detailed images in seconds, great for visual ideas, illustrations, and design concepts.',
    },
    caps: { id: ['Teks ke gambar', 'Detail bagus', 'Cepat', 'Ilustrasi'], en: ['Text to image', 'Good detail', 'Fast', 'Illustration'] },
  },
  'rundiffusion:300@100': {
    desc: {
      id: 'Pembuat gambar cepat dengan gaya realistis. Cocok untuk foto produk, potret, dan pemandangan yang terlihat seperti foto asli.',
      en: 'A fast image generator with a realistic style. Good for product shots, portraits, and scenery that looks like real photos.',
    },
    caps: { id: ['Foto realistis', 'Potret', 'Pemandangan', 'Cepat'], en: ['Realistic photos', 'Portraits', 'Scenery', 'Fast'] },
  },
  'klingai:kling-image@3': {
    desc: {
      id: 'Pembuat gambar dari Kling AI. Menghasilkan visual yang detail dan kaya warna, bagus untuk poster, konsep karakter, dan gambar bertema.',
      en: 'An image generator from Kling AI. Produces detailed, colorful visuals, good for posters, character concepts, and themed images.',
    },
    caps: { id: ['Visual detail', 'Poster', 'Konsep karakter', 'Teks ke gambar'], en: ['Detailed visuals', 'Posters', 'Character concepts', 'Text to image'] },
  },
  'google:gemini-nano-banana@3': {
    desc: {
      id: 'Pembuat sekaligus pengedit gambar dari Google Gemini. Bisa membuat gambar dari deskripsi dan mengubah gambar yang ada sesuai perintahmu.',
      en: 'An image generator and editor from Google Gemini. Can create images from a description and change existing images based on your instructions.',
    },
    caps: { id: ['Teks ke gambar', 'Edit gambar', 'Ikuti perintah detail'], en: ['Text to image', 'Image editing', 'Follows detailed prompts'] },
  },
  'prunaai:p-video@2-pro': {
    desc: {
      id: 'Pembuat video versi Pro. Mengubah deskripsi teks menjadi klip video pendek, cocok untuk konten sosial media dan animasi ide.',
      en: 'The Pro video generator. Turns a text description into a short video clip, suited for social media content and bringing ideas to life.',
    },
    caps: { id: ['Teks ke video', 'Klip singkat', 'Konten sosmed'], en: ['Text to video', 'Short clips', 'Social content'] },
  },
  'xai:grok-imagine@video-1.5-lite': {
    desc: {
      id: 'Versi ringan dari Grok Imagine untuk video. Lebih cepat jadi, pas untuk mencoba ide dan membuat klip singkat dengan cepat.',
      en: 'The light version of Grok Imagine for video. Finishes faster, ideal for trying ideas and making quick short clips.',
    },
    caps: { id: ['Teks ke video', 'Cepat jadi', 'Klip singkat'], en: ['Text to video', 'Quick results', 'Short clips'] },
  },
  'google:gemini@omni-flash-1.2': {
    desc: {
      id: 'Model video cepat dari Gemini. Membuat klip video dari deskripsi dengan proses yang ringan dan hasil yang cepat.',
      en: 'A fast video model from Gemini. Creates video clips from a description with a light process and quick results.',
    },
    caps: { id: ['Teks ke video', 'Cepat', 'Klip singkat'], en: ['Text to video', 'Fast', 'Short clips'] },
  },
  'heygen:voice@1.0-turbo': {
    desc: {
      id: 'Suara AI dari HeyGen yang terdengar natural. Dipakai untuk membacakan jawaban, narasi video, dan konten audio dengan intonasi yang enak didengar.',
      en: 'A natural-sounding AI voice from HeyGen. Used to read answers aloud, narrate videos, and make audio content with pleasant intonation.',
    },
    caps: { id: ['Teks ke suara', 'Narasi', 'Intonasi natural'], en: ['Text to speech', 'Narration', 'Natural intonation'] },
  },
};

const FALLBACK_CAPS: Record<RunwareKind, LL> = {
  chat: { id: ['Obrolan', 'Penulisan', 'Coding'], en: ['Chat', 'Writing', 'Coding'] },
  image: { id: ['Teks ke gambar'], en: ['Text to image'] },
  video: { id: ['Teks ke video'], en: ['Text to video'] },
  voice: { id: ['Teks ke suara'], en: ['Text to speech'] },
};

const TEXT: Record<Lang, Record<string, string>> = {
  id: { title: 'Model AI', close: 'Tutup', intro: 'Model AI yang digunakan Cylen.', about: 'Tentang model', caps: 'Kemampuan', done: 'Tutup' },
  en: { title: 'AI Models', close: 'Close', intro: 'The AI models Cylen uses.', about: 'About', caps: 'Capabilities', done: 'Close' },
};

// CSS popup: pakai transform (GPU) + elemen selalu terpasang, jadi buka/tutup mulus tanpa membangun ulang daftar.
const SHEET_CSS = `
.mdl-scrim{position:absolute;inset:0;z-index:60;background:#000;opacity:0;pointer-events:none;transition:opacity .28s cubic-bezier(.32,.72,0,1)}
.mdl-scrim[data-open="true"]{opacity:.5;pointer-events:auto}
.mdl-sheet{position:absolute;left:0;right:0;bottom:0;z-index:61;max-height:86%;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;
  transform:translate3d(0,100%,0);visibility:hidden;will-change:transform;backface-visibility:hidden;
  transition:transform .3s cubic-bezier(.32,.72,0,1),visibility 0s linear .3s}
.mdl-sheet[data-open="true"]{transform:translate3d(0,0,0);visibility:visible;transition:transform .36s cubic-bezier(.32,.72,0,1),visibility 0s}
@media (prefers-reduced-motion:reduce){.mdl-scrim,.mdl-sheet{transition-duration:.01s!important}}
`;

// Baris model: memo, jadi tidak dirender ulang waktu popup dibuka
const ModelRow = memo(({ m, pos, onSelect }: { m: RunwareModel; pos: 'only' | 'first' | 'last' | 'mid'; onSelect: (m: RunwareModel) => void }) => (
  <button
    onClick={() => onSelect(m)}
    className={cn(
      'w-full flex items-center gap-4 bg-[var(--sf)] px-5 py-3.5 text-left transition-[transform,background-color] active:scale-[0.985] active:bg-[var(--ib)]',
      pos === 'only' ? 'rounded-[28px]' : pos === 'first' ? 'rounded-t-[28px] rounded-b-[6px]' : pos === 'last' ? 'rounded-t-[6px] rounded-b-[28px]' : 'rounded-[6px]'
    )}
  >
    <AILogo name={m.name} size={36} />
    <span className="flex-1 min-w-0 text-[17px] font-medium text-[var(--text)] truncate">{m.name}</span>
    <ChevronRight size={20} className="text-[var(--mu)] flex-shrink-0" />
  </button>
));

const ModelList = memo(({ titles, intro, onSelect }: { titles: string[]; intro: string; onSelect: (m: RunwareModel) => void }) => {
  const all = RUNWARE_MODELS as readonly RunwareModel[];
  return (
    <div className="max-w-2xl mx-auto pt-1 pb-10">
      <p className="px-6 mb-1 text-[15px] text-[var(--mu)]">{intro}</p>
      {SECTIONS.map(sec => {
        const list = all.filter(m => m.kind === sec.kind);
        if (!list.length) return null;
        return (
          <div key={sec.kind}>
            <div className="px-6 mt-6 mb-2 text-[16px] font-medium text-[var(--mu)]">{titles[SECTIONS.findIndex(x => x.kind === sec.kind)]}</div>
            <div className="mx-3 flex flex-col gap-[2px]">
              {list.map((m, i) => (
                <ModelRow key={m.id} m={m} onSelect={onSelect}
                  pos={list.length === 1 ? 'only' : i === 0 ? 'first' : i === list.length - 1 ? 'last' : 'mid'} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
});

export const ModelsPage: React.FC<ModelsPageProps> = ({ onBack }) => {
  const { profile } = useProfile();
  // Indonesia hanya kalau mode-nya Indonesia; bahasa lain tampil Inggris
  const lang: Lang = (profile.lang || 'id') === 'id' ? 'id' : 'en';
  const tx = TEXT[lang];
  const uiLang = String(profile.lang || 'id');
  const ui = modelsPageText(uiLang);
  const fullLoc = uiLang === 'id' || uiLang === 'en' || uiLang.startsWith('en-'); // deskripsi panjang + kemampuan hanya ada di id/en
  // selected tetap disimpan saat popup menutup, supaya isinya tidak hilang di tengah animasi turun
  const [selected, setSelected] = useState<RunwareModel | null>(null);
  const [open, setOpen] = useState(false);
  const onSelect = useCallback((m: RunwareModel) => { setSelected(m); setOpen(true); }, []);
  const close = useCallback(() => setOpen(false), []);
  const info = selected ? INFO[selected.id] : undefined;
  const caps = selected && fullLoc ? (info?.caps || FALLBACK_CAPS[selected.kind])[lang] : [];
  const kindLabel = selected ? ui[9 + ['chat', 'image', 'video', 'voice'].indexOf(selected.kind)] : '';
  const descText = selected ? (fullLoc ? (info ? info.desc[lang] : '') : (modelHint(selected.name, uiLang) || (info ? info.desc.en : ''))) : '';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)] relative z-50 overflow-hidden">
      <style>{SHEET_CSS}</style>
      <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
        <button onClick={onBack} aria-label={ui[4]} className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors">
          <X size={26} strokeWidth={2} />
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{ui[0]}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
        <ModelList titles={[ui[5], ui[6], ui[7], ui[8]]} intro={ui[1]} onSelect={onSelect} />
      </div>

      {/* Popup deskripsi model: selalu terpasang, digerakkan lewat transform */}
      <div className="mdl-scrim" data-open={open} onClick={close} />
      <div className="mdl-sheet bg-[var(--bg)] border-t border-[var(--bd)] rounded-t-[28px] px-6 pt-3" data-open={open} style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))' }}>
        <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-[var(--bd)]" />
        {selected && (
          <>
            <div className="flex items-center gap-4">
              <AILogo name={selected.name} size={56} />
              <div className="min-w-0">
                <div className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{selected.name}</div>
                <div className="text-[15px] text-[var(--mu)]">{kindLabel}</div>
              </div>
            </div>
            <div className="mt-5 text-[13px] font-semibold uppercase tracking-wider text-[var(--mu)]">{ui[2]}</div>
            <p className="mt-2 text-[16px] leading-relaxed text-[var(--text)]">{descText}</p>
            <div className="mt-5 text-[13px] font-semibold uppercase tracking-wider text-[var(--mu)]">{caps.length > 0 ? ui[3] : ''}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {caps.map(c => (
                <span key={c} className="px-3.5 py-1.5 rounded-full bg-[var(--sf)] text-[14px] font-medium text-[var(--text)]">{c}</span>
              ))}
            </div>
          </>
        )}
        <button onClick={close} className="mt-7 w-full py-3.5 rounded-full bg-[var(--text)] text-[var(--bg)] text-[16px] font-bold active:scale-[0.985] transition-transform">
          {ui[4]}
        </button>
      </div>
    </div>
  );
};
