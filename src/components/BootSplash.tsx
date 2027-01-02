// Layar awal (saat web baru dibuka / cek login): logo Cylen berkilau, bukan layar kosong.
// Logo dipakai sebagai topeng, kilaunya gradien yang bergeser (CSS saja, ringan).
import React from 'react';

export const BootSplash: React.FC = () => (
  <div style={{ height: '100dvh', width: '100vw', backgroundColor: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <div className="cy-logo-sh" role="img" aria-label="Cylen" />
  </div>
);

// Kerangka halaman umum: dipakai saat halaman lazy masih diunduh / dipasang, supaya tidak kosong lalu tiba-tiba muncul.
export const PageSkeleton: React.FC = () => (
  <div className="flex-1 min-h-0 flex flex-col px-5 gap-4 cy-fade-in" style={{ paddingTop: 'max(18px, env(safe-area-inset-top, 0px))' }} aria-hidden="true">
    <div className="flex items-center gap-4">
      <div className="cy-sk rounded-full" style={{ width: 40, height: 40 }} />
      <div className="cy-sk rounded-full" style={{ width: 150, height: 20 }} />
    </div>
    <div className="flex flex-col gap-3 mt-4">
      {[0, 1, 2, 3, 4, 5].map(i => (
        <div key={i} className="cy-sk rounded-3xl" style={{ height: 64, opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  </div>
);

// Hanya deretan baris berkilau (tanpa judul): untuk daftar yang datanya masih diambil.
export const ListSkeleton: React.FC<{ rows?: number; h?: number }> = ({ rows = 4, h = 72 }) => (
  <div className="flex flex-col gap-3 cy-fade-in" aria-hidden="true">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="cy-sk rounded-3xl" style={{ height: h, opacity: 1 - i * 0.14 }} />
    ))}
  </div>
);
