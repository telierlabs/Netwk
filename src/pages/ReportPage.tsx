import React, { useState, useRef } from 'react';
import { X, Image as ImageIcon, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { db, auth } from '../lib/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { usePageText } from '../lib/i18n';

const TEXT = {
  id: { title: 'Laporkan Masalah', submit: 'Kirim', ph: 'Jelaskan masalah atau bug yang kamu temui...', attach: 'Lampirkan gambar', maxBtn: 'Batas maksimal 5 foto', max5: 'Maksimal 5 foto buat laporan ya.', onlyN: 'Hanya bisa menambahkan {n} foto lagi.', describe: 'Tolong deskripsikan masalahnya atau lampirkan foto dulu.', ok: 'Laporan berhasil dikirim. Terima kasih!', fail: 'Gagal mengirim laporan. Coba lagi.', alt: 'Lampiran' },
  en: { title: 'Report a Problem', submit: 'Submit', ph: 'Describe the issue or bug you encountered...', attach: 'Attach images', maxBtn: 'Maximum 5 photos', max5: 'You can attach up to 5 photos per report.', onlyN: 'You can only add {n} more photo(s).', describe: 'Please describe the problem or attach a photo first.', ok: 'Report sent. Thank you!', fail: 'Failed to send the report. Try again.', alt: 'Attachment' },
};

interface ReportPageProps {
  onBack: () => void;
  showToast: (msg: string) => void;
}

// Foto dikecilkan dulu (sisi terpanjang 1280px, JPEG) supaya 5 foto tidak melewati batas 1 MB dokumen Firestore.
function shrink(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve('');
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(src.length < 180000 ? src : '');
      img.onload = () => {
        try {
          const k = Math.min(1, 1280 / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * k));
          c.height = Math.max(1, Math.round(img.height * k));
          c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
          let q = 0.7;
          let out = c.toDataURL('image/jpeg', q);
          while (out.length > 170000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
          resolve(out);
        } catch { resolve(''); }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export const ReportPage: React.FC<ReportPageProps> = ({ onBack, showToast }) => {
  const tx = usePageText('report', TEXT);
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (fileInputRef.current) fileInputRef.current.value = ''; // supaya foto yang sama bisa dipilih lagi
    if (files.length === 0) return;

    const availableSlots = 5 - images.length;
    if (availableSlots <= 0) {
      showToast(tx.max5);
      return;
    }

    const filesToAdd = files.slice(0, availableSlots);
    if (files.length > availableSlots) {
      showToast(tx.onlyN.split('{n}').join(String(availableSlots)));
    }

    Promise.all(filesToAdd.map(shrink)).then((newImages) => {
      const ok = newImages.filter(Boolean);
      if (ok.length < newImages.length) showToast(tx.fail);
      setImages((prev) => [...prev, ...ok].slice(0, 5));
    });
  };

  const removeImage = (indexToRemove: number) => {
    setImages((prev) => prev.filter((_, index) => index !== indexToRemove));
  };

  // Laporan disimpan di Firestore (koleksi bug_reports) dan muncul otomatis di dasbor pemilik, tab "Laporan".
  const handleSubmit = async () => {
    if (isSubmitting) return;
    if (!text.trim() && images.length === 0) {
      return showToast(tx.describe);
    }

    setIsSubmitting(true);

    try {
      await addDoc(collection(db, 'bug_reports'), {
        uid: auth.currentUser?.uid || 'anonymous',
        email: auth.currentUser?.email || 'Guest',
        name: auth.currentUser?.displayName || 'Guest User',
        description: text.trim(),
        images: images,
        imageCount: images.length,
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      showToast(tx.ok);
      setTimeout(() => onBack(), 1200);
    } catch (error) {
      console.error('Gagal ngirim laporan:', error);
      showToast(tx.fail);
      setIsSubmitting(false); // buka kunci tombol kalau gagal
    }
  };

  return (
    <main className="flex-1 bg-[var(--bg)] relative z-[100] flex flex-col min-h-screen animate-[reportIn_.22s_ease-out]">
      <style>{`@keyframes reportIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}`}</style>

      {/* input file tersembunyi untuk membuka galeri */}
      <input type="file" accept="image/*" multiple ref={fileInputRef} onChange={handleImageChange} className="hidden" />

      {/* HEADER */}
      <div className="flex items-center justify-between px-4 py-3 bg-[var(--bg)] sticky top-0 z-10">
        <button onClick={onBack} disabled={isSubmitting} className="p-2 -ml-2 rounded-full hover:bg-[var(--sf)] text-[var(--text)] transition-colors active:scale-95 [-webkit-tap-highlight-color:transparent] disabled:opacity-50">
          <X size={24} strokeWidth={2.5} />
        </button>
        <h1 className="text-[16px] font-bold text-[var(--text)] tracking-tight flex-1 text-center pr-2">{tx.title}</h1>
        <button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="bg-[var(--text)] text-[var(--bg)] px-5 py-2 rounded-full text-[14px] font-bold shadow-sm active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent] disabled:opacity-50 flex items-center gap-2"
        >
          {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : tx.submit}
        </button>
      </div>

      <div className="max-w-2xl w-full mx-auto pb-10 pt-4 px-4 flex flex-col gap-4">

        {/* kotak teks: keyboard baru muncul kalau kotak disentuh (tidak langsung terbuka saat halaman dibuka) */}
        <div className="w-full h-[180px] bg-[var(--sf)] border border-[var(--bd)]/50 rounded-[24px] overflow-hidden focus-within:border-[var(--text)]/30 transition-colors shadow-sm relative">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={isSubmitting}
            placeholder={tx.ph}
            maxLength={3000}
            className="w-full h-full bg-transparent p-5 outline-none resize-none text-[15px] text-[var(--text)] placeholder:text-[var(--mu)] disabled:opacity-50"
            style={{ boxShadow: 'none' }}
          />
        </div>

        {/* PREVIEW FOTO */}
        {images.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-2" style={{ scrollbarWidth: 'none' }}>
            {images.map((src, idx) => (
              <div key={idx} className="relative flex-shrink-0 w-20 h-20 rounded-[16px] overflow-hidden border border-[var(--bd)]/50 bg-[var(--sf)]">
                <img src={src} alt={`${tx.alt} ${idx + 1}`} className="w-full h-full object-cover" />
                <button
                  onClick={() => removeImage(idx)}
                  disabled={isSubmitting}
                  className="absolute top-1 right-1 w-6 h-6 bg-black/60 backdrop-blur-md text-white rounded-full flex items-center justify-center active:scale-90 disabled:opacity-50"
                >
                  <X size={12} strokeWidth={3} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TOMBOL LAMPIRKAN */}
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={images.length >= 5 || isSubmitting}
          className={cn(
            "w-fit flex items-center gap-2 px-5 py-2.5 rounded-full text-[14px] font-medium transition-all active:scale-95 border",
            images.length >= 5 || isSubmitting
              ? "bg-[var(--sf)] text-[var(--mu)] border-[var(--bd)]/30 cursor-not-allowed"
              : "bg-[var(--sf)] hover:bg-[var(--bd)] text-[var(--text)] border-[var(--bd)]/50 shadow-sm [-webkit-tap-highlight-color:transparent]"
          )}
        >
          <ImageIcon size={18} />
          {images.length >= 5 ? tx.maxBtn : tx.attach}
        </button>

      </div>
    </main>
  );
};
