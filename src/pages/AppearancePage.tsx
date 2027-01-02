import React, { useState, useEffect, useRef, memo } from 'react';
import { ArrowLeft, Check, Heart, Moon, Sun, Settings } from 'lucide-react';
import { FONTS } from '../constants';
import { cn } from '../lib/utils';
import { useProfile } from '../hooks/useProfile';
import { previewText } from '../lib/groupLibText';
// Palet warna satu sumber (sama dengan App.tsx & useProfile.ts). Dulu halaman ini punya salinan palet sendiri.
import { paintTheme } from '../lib/themePalettes';
import { usePageText } from '../lib/i18n';

const TEXT = {
  id: { title: 'Tampilan', system: 'Sistem', forYou: 'For You', dark: 'Gelap', light: 'Terang', textSize: 'Ukuran teks', small: 'Kecil', normal: 'Normal', large: 'Besar', xl: 'Sangat Besar', reset: 'Reset ke Default', fontStyle: 'Gaya Font', toastTheme: 'Tema diterapkan', toastFont: 'Font {f} diterapkan' },
  en: { title: 'Appearance', system: 'System', forYou: 'For You', dark: 'Dark', light: 'Light', textSize: 'Text size', small: 'Small', normal: 'Normal', large: 'Large', xl: 'Extra Large', reset: 'Reset to Default', fontStyle: 'Font Style', toastTheme: 'Theme applied', toastFont: '{f} font applied' },
};

// Ubah ukuran teks seluruh app. Ini memaksa browser menghitung ulang tata letak SEMUA halaman (karena satuan rem),
// jadi hanya disentuh kalau nilainya memang beda dari yang sudah terpasang.
const applyRootSize = (px: number) => {
  const target = `${(px / 16) * 100}%`;
  if (document.documentElement.style.fontSize !== target) document.documentElement.style.fontSize = target;
};

const AppearancePageImpl = ({ onBack, showToast, setTheme }: any) => {
  const { profile, updateProfile } = useProfile();
  const pvLang = String((profile as any).lang || 'id');
  const tx = usePageText('appearance', TEXT);

  // Langsung mulai dari ukuran tersimpan (bukan 16 lalu loncat ke ukuran asli) → tidak ada dua kali hitung ulang layout saat halaman dibuka.
  const [localTextSize, setLocalTextSize] = useState<number>(() => profile.textSize || 16);
  const sizeSyncedRef = useRef<boolean>(!!profile.textSize);

  // Profil baru selesai dimuat setelah halaman terbuka → ambil ukuran tersimpan SEKALI saja
  // (supaya geseran slider nggak ditarik balik oleh data lama yang telat datang).
  useEffect(() => {
    if (!sizeSyncedRef.current && profile.textSize) {
      sizeSyncedRef.current = true;
      setLocalTextSize(profile.textSize);
    }
  }, [profile.textSize]);

  // ── Tema: App.tsx sudah memasang tema tersimpan. Di sini cuma dicat ulang kalau temanya BENAR-BENAR berubah
  // (paintTheme menyentuh variabel warna di root → seluruh app dihitung ulang, jadi jangan dipanggil sia-sia saat halaman dibuka).
  const paintedThemeRef = useRef<string | undefined>(profile.theme);
  useEffect(() => {
    if (!profile.theme || profile.theme === paintedThemeRef.current) return;
    paintedThemeRef.current = profile.theme;
    paintTheme(profile.theme);
  }, [profile.theme]);

  // ── Mode "System": ikut berubah saat HP ganti dark/light ──
  useEffect(() => {
    if (profile.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => paintTheme('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [profile.theme]);

  // ── Font tersimpan: hanya diterapkan kalau belum terpasang (ganti font = seluruh app dihitung ulang) ──
  useEffect(() => {
    if (!profile.font) return;
    const fontObj = FONTS.find(f => f.name === profile.font);
    if (!fontObj) return;
    const root = document.documentElement;
    if (root.style.getPropertyValue('--font-primary').trim() === fontObj.family && document.body.style.fontFamily) return;
    root.style.setProperty('--font-primary', fontObj.family);
    document.body.style.fontFamily = fontObj.family;
  }, [profile.font]);

  const UI_THEMES = [
    { id: 'system', label: tx.system, icon: Settings },
    { id: 't-foryou', label: tx.forYou, icon: Heart },
    { id: 't-dark', label: tx.dark, icon: Moon },
    { id: 't-light', label: tx.light, icon: Sun },
  ];

  const applyTheme = async (id: string) => {
    paintedThemeRef.current = id; // tandai sudah dicat, supaya effect di atas tidak mengecat ulang
    paintTheme(id);
    // Sinkronkan ke state tema di App.tsx (status bar, color-scheme, dll ikut benar)
    if (setTheme) {
      setTheme(id === 'system'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 't-dark' : 't-light')
        : id);
    }
    showToast(tx.toastTheme);
    localStorage.setItem('cylen_theme', id);
    await updateProfile({ theme: id });
  };

  // Ukuran teks seluruh app diterapkan setelah slider berhenti digeser (bukan di tiap langkah).
  // Selama menggeser, yang berubah cuma kotak pratinjau → slider ringan, tidak ada hitung ulang layout seluruh app.
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      applyRootSize(localTextSize);
      if (profile.textSize !== localTextSize) {
        updateProfile({ textSize: localTextSize });
      }
    }, 250);
    return () => clearTimeout(timeoutId);
  }, [localTextSize]);

  const applyFont = async (newFont: string) => {
    const fontObj = FONTS.find(f => f.name === newFont);
    if (fontObj) {
      // 1. Variabel CSS global
      document.documentElement.style.setProperty('--font-primary', fontObj.family);
      // 2. Inline style body (spesifisitas tertinggi)
      document.body.style.fontFamily = fontObj.family;
      showToast(tx.toastFont.split('{f}').join(newFont));
      // 3. Simpan ke profil (Firestore)
      await updateProfile({ font: newFont });
    }
  };

  const sliderPercentage = ((localTextSize - 12) / (24 - 12)) * 100;

  const getSizeLabel = (size: number) => {
    if (size <= 14) return tx.small;
    if (size <= 18) return tx.normal;
    if (size <= 21) return tx.large;
    return tx.xl;
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg)] overflow-y-auto pb-12" style={{ minHeight: 0, scrollbarWidth: 'none' }}>
      <style>{`
        .custom-slider { -webkit-appearance: none; appearance: none; width: 100%; height: 8px; border-radius: 999px; outline: none; }
        .custom-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 6px; height: 24px; background: var(--text); cursor: pointer; border-radius: 999px; box-shadow: 0 1px 4px rgba(0,0,0,0.15); transition: transform 0.1s ease; }
        .custom-slider::-webkit-slider-thumb:active { transform: scaleY(1.2); }
        .custom-slider::-moz-range-thumb { width: 6px; height: 24px; background: var(--text); cursor: pointer; border-radius: 999px; border: none; }
      `}</style>

      <header className="flex items-center px-4 py-4 gap-4 flex-shrink-0 sticky top-0 bg-[var(--bg)] z-10 border-b border-[var(--bd)]">
        <button onClick={onBack} className="p-2 -ml-2 rounded-xl text-[var(--text)] hover:bg-[var(--sf)] transition-colors">
          <ArrowLeft size={24} strokeWidth={2.5} />
        </button>
        <h1 className="font-bold text-[18px] text-[var(--text)] tracking-tight">{tx.title}</h1>
      </header>

      <div className="px-4 mt-6">
        <div className="flex gap-2 overflow-x-auto pb-2" style={{ scrollbarWidth: 'none' }}>
          {UI_THEMES.map((t) => {
            const isActive = profile.theme === t.id;
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => applyTheme(t.id)} className="flex flex-col items-center gap-2 flex-shrink-0 flex-1 min-w-[76px]">
                <div className={cn(
                  "w-full h-[48px] rounded-3xl flex items-center justify-center transition-[transform,background-color,color,box-shadow] duration-200",
                  isActive ? "bg-[var(--ac)] text-[var(--at)] shadow-md scale-105" : "bg-[var(--sf)] text-[var(--text)] border border-[var(--bd)] hover:bg-[var(--ib)]"
                )}>
                  <Icon size={20} strokeWidth={isActive ? 2.5 : 2} />
                </div>
                <span className={cn("text-[13px] mt-1 transition-colors", isActive ? "font-bold text-[var(--text)]" : "font-medium text-[var(--mu)]")}>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-4 mt-8">
        <h2 className="text-[13px] font-bold uppercase tracking-widest text-[var(--mu)] mb-3 px-2">{tx.textSize}</h2>
        <div className="bg-[var(--sf)] rounded-[24px] p-5 border border-[var(--bd)]">
          <div className="flex justify-between items-center px-1 mb-4 text-[var(--mu)] font-bold text-[13px]">
            <span>A</span>
            <span className="text-[14px] bg-[var(--ib)] px-3 py-1 rounded-full text-[var(--text)]">{getSizeLabel(localTextSize)} ({localTextSize}px)</span>
            <span className="text-[18px]">A</span>
          </div>

          <div className="flex items-center gap-4 mb-8 pt-2">
            <input
              type="range" min="12" max="24" step="1" value={localTextSize}
              onChange={(e) => setLocalTextSize(Number(e.target.value))}
              className="custom-slider cursor-pointer"
              style={{ background: `linear-gradient(to right, var(--ac) ${sliderPercentage}%, var(--ib) ${sliderPercentage}%)` }}
            />
          </div>

          <div className="flex flex-col gap-4">
            <div className="self-end bg-[var(--cd)] text-[var(--text)] px-4 py-3 rounded-[20px] rounded-tr-sm shadow-sm border border-[var(--bd)]" style={{ fontSize: `${localTextSize}px` }}>{previewText(pvLang)[0]}</div>
            <div className="text-[var(--text)] leading-relaxed px-2 opacity-90" style={{ fontSize: `${localTextSize}px` }}>{previewText(pvLang)[1]}</div>
            <button onClick={() => setLocalTextSize(16)} className="mt-6 font-bold text-[14px] text-[var(--text)] hover:opacity-70 w-full text-center py-2 transition-opacity">{tx.reset}</button>
          </div>
        </div>
      </div>

      <div className="px-4 mt-8 mb-8">
        <h2 className="text-[13px] font-bold uppercase tracking-widest text-[var(--mu)] mb-3 px-2">{tx.fontStyle}</h2>
        <div className="flex flex-col gap-2">
          {FONTS.map(f => {
            const isActive = profile.font === f.name;
            return (
              <button
                key={f.id}
                onClick={() => applyFont(f.name)}
                // content-visibility:auto → font yang belum terlihat di layar tidak digambar / dimuat dulu (halaman buka lebih ringan)
                className={cn(
                  "flex items-center gap-4 p-4 rounded-3xl text-left border [content-visibility:auto] [contain-intrinsic-size:auto_62px]",
                  isActive
                    ? "bg-[var(--ac)] text-[var(--at)] border-transparent shadow-md"
                    : "bg-[var(--sf)] text-[var(--text)] border-[var(--bd)] hover:bg-[var(--ib)]"
                )}
              >
                <div className="text-[20px] font-bold w-6" style={{ fontFamily: f.family }}>Ag</div>
                <span className="flex-1 font-medium text-[15px]">{f.name}</span>
                {isActive && <Check size={18} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// memo: halaman nggak dirender ulang kalau props dari App.tsx tidak berubah
export const AppearancePage = memo(AppearancePageImpl);
