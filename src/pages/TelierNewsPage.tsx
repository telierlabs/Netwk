import React, { useState } from 'react';
import { X, ExternalLink, Newspaper, Sparkles, Globe } from 'lucide-react';
import { useProfile } from '../hooks/useProfile';

interface TelierNewsPageProps {
  onBack?: () => void;
}

const SITE_URL = 'https://teliernews.com';
const LOGO_SRC = '/85406-removebg-preview.png'; // logo TelierNews (public/85406-removebg-preview.png)

const TEXT: Record<string, Record<string, string>> = {
  id: {
    title: 'TelierNews', close: 'Tutup',
    tagline: 'Media berita baru dari tim Cylen',
    about: 'TelierNews adalah media berita yang dikelola langsung oleh kami. Kabar terbaru, artikel pilihan, dan cerita menarik dikumpulkan di satu tempat.',
    f1t: 'Berita terbaru', f1d: 'Update harian yang ringkas dan mudah dibaca.',
    f2t: 'Artikel pilihan', f2d: 'Tulisan yang dikurasi oleh tim redaksi.',
    f3t: 'Dari tim Cylen', f3d: 'Kabar seputar Cylen dan teknologi AI.',
    visit: 'Buka teliernews.com', hint: 'Akan dibuka di browser kamu.',
  },
  en: {
    title: 'TelierNews', close: 'Close',
    tagline: 'A new news outlet from the Cylen team',
    about: 'TelierNews is a news outlet run by us. Fresh news, curated articles, and interesting stories, all in one place.',
    f1t: 'Latest news', f1d: 'Short, easy-to-read daily updates.',
    f2t: 'Featured articles', f2d: 'Stories curated by our editorial team.',
    f3t: 'From the Cylen team', f3d: 'News about Cylen and AI technology.',
    visit: 'Open teliernews.com', hint: 'Opens in your browser.',
  },
};

export const TelierNewsPage: React.FC<TelierNewsPageProps> = ({ onBack }) => {
  const { profile } = useProfile();
  const tx = TEXT[profile.lang === 'en' ? 'en' : 'id'];
  const [logoFailed, setLogoFailed] = useState(false);
  const open = () => window.open(SITE_URL, '_blank', 'noopener,noreferrer');

  const features = [
    { icon: <Newspaper size={24} />, t: tx.f1t, d: tx.f1d },
    { icon: <Sparkles size={24} />, t: tx.f2t, d: tx.f2d },
    { icon: <Globe size={24} />, t: tx.f3t, d: tx.f3d },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)] relative z-50">
      <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
        <button onClick={onBack} aria-label={tx.close} className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors">
          <X size={26} strokeWidth={2} />
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{tx.title}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
        <div className="max-w-2xl mx-auto px-3 pt-2 pb-10">
          {/* Hero */}
          <div className="rounded-[28px] bg-[var(--sf)] p-6 flex flex-col items-center text-center">
            <div className="w-20 h-20 rounded-[22px] bg-[var(--ib)] flex items-center justify-center overflow-hidden">
              {logoFailed
                ? <span className="text-4xl font-bold text-[var(--text)]">T</span>
                : <img src={LOGO_SRC} alt="TelierNews" onError={() => setLogoFailed(true)} className="w-14 h-14 object-contain" />}
            </div>
            <div className="mt-4 text-[24px] font-semibold tracking-tight text-[var(--text)]">TelierNews</div>
            <div className="mt-1 text-[15px] text-[var(--mu)]">{tx.tagline}</div>
            <p className="mt-4 text-[15px] leading-relaxed text-[var(--text)]/90">{tx.about}</p>
          </div>

          {/* Isi */}
          <div className="mt-3 flex flex-col gap-[2px]">
            {features.map((f, i) => (
              <div key={f.t} className={`flex items-center gap-4 bg-[var(--sf)] px-5 py-4 ${i === 0 ? 'rounded-t-[28px] rounded-b-[6px]' : i === features.length - 1 ? 'rounded-t-[6px] rounded-b-[28px]' : 'rounded-[6px]'}`}>
                <div className="w-6 flex justify-center flex-shrink-0 text-[var(--text)] opacity-90">{f.icon}</div>
                <div className="flex-1 min-w-0 flex flex-col">
                  <span className="text-[18px] font-medium leading-tight text-[var(--text)]">{f.t}</span>
                  <span className="text-[15px] text-[var(--mu)] mt-0.5">{f.d}</span>
                </div>
              </div>
            ))}
          </div>

          <button onClick={open} className="mt-5 w-full py-4 rounded-full bg-[var(--text)] text-[var(--bg)] text-[16px] font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-transform">
            {tx.visit} <ExternalLink size={18} />
          </button>
          <p className="mt-3 text-[12px] text-[var(--mu)] text-center">{tx.hint}</p>
        </div>
      </div>
    </div>
  );
};
