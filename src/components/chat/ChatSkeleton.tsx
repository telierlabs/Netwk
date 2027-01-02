// Kerangka berkilau yang tampil sebentar saat isi obrolan dipasang (buka dari sidebar / riwayat),
// supaya teks, gambar, video, dan kode tidak muncul tiba-tiba. Hanya memakai .cy-sk (CSS), ringan.
import React from 'react';

const Bar: React.FC<{ w: string; h?: number }> = ({ w, h = 12 }) => (
  <div className="cy-sk rounded-full" style={{ width: w, height: h }} />
);

export const ChatSkeleton: React.FC = () => (
  <div className="max-w-3xl mx-auto flex flex-col gap-10 w-full pb-[160px] cy-fade-in" aria-hidden="true">
    <div className="flex justify-end">
      <div className="cy-sk rounded-[22px] rounded-tr-md" style={{ width: '62%', height: 46 }} />
    </div>
    <div className="flex flex-col gap-3">
      <Bar w="92%" /><Bar w="86%" /><Bar w="74%" />
      <div className="cy-sk rounded-2xl mt-2" style={{ width: '100%', height: 150 }} />
      <Bar w="58%" />
    </div>
    <div className="flex justify-end">
      <div className="cy-sk rounded-[22px] rounded-tr-md" style={{ width: '46%', height: 46 }} />
    </div>
    <div className="flex flex-col gap-3">
      <Bar w="88%" /><Bar w="70%" />
      <div className="cy-sk rounded-2xl mt-2" style={{ width: '100%', height: 96 }} />
      <Bar w="64%" />
    </div>
  </div>
);
