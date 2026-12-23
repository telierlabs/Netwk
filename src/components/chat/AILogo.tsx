// src/components/chat/AILogo.tsx
// Logo tiap AI, diambil dari koleksi ikon @lobehub/icons-static-svg (CDN unpkg).
// Tanpa latar putih. Logo hitam/putih (satu warna) mengikuti warna teks tema, jadi terlihat di mode gelap maupun terang.
// Logo dicek & dimuat SEKALI (disimpan di memori, dan dimuat lebih awal saat aplikasi dibuka), jadi tidak berkedip tiap popup dibuka.
// Kalau logonya tidak ada / gagal dimuat, yang tampil huruf awal.
import React, { useEffect, useState } from 'react';

const BASE = 'https://unpkg.com/@lobehub/icons-static-svg@latest/icons/';

// Urutan penting: yang lebih spesifik di atas. Cocok dengan nama @mention maupun nama model.
const LOGOS: [RegExp, string[]][] = [
  [/gemma/, ['gemma-color', 'gemma']],
  [/banana/, ['nanobanana-color', 'nanobanana', 'gemini-color']],
  [/seedance|bytedance/, ['seedance-color', 'seedance', 'bytedance-color', 'bytedance']],
  [/gemini|hydrogen|omni|neon/, ['gemini-color', 'gemini']],
  [/chatgpt|gpt|luna|astra/, ['openai']],
  [/claude|sonnet|opus|haiku|fable/, ['claude-color', 'claude']],
  [/deepseek/, ['deepseek-color', 'deepseek']],
  [/grok/, ['grok']],
  [/minimax/, ['minimax-color', 'minimax']],
  [/glm/, ['zhipu-color', 'zhipu', 'chatglm-color']],
  [/kimi/, ['kimi-color', 'kimi', 'moonshot']],
  [/qwen/, ['qwen-color', 'qwen']],
  [/flux/, ['flux', 'bfl']],
  [/juggernaut/, ['rundiffusion-color', 'rundiffusion']],
  [/kling/, ['kling-color', 'kling']],
  [/video ?pro|p-video/, ['pruna-color', 'pruna']],
  [/suara|heygen/, ['heygen-color', 'heygen']],
];

interface Found { url: string; mask: boolean }

// hasil pengecekan per daftar logo (null = tidak ada yang bisa dimuat)
const found = new Map<string, Found | null>();
const pending = new Map<string, Promise<Found | null>>();

const tryLoad = (url: string, cors: boolean) => new Promise<boolean>(resolve => {
  const img = new Image();
  if (cors) img.crossOrigin = 'anonymous';
  img.onload = () => resolve(true);
  img.onerror = () => resolve(false);
  img.src = url;
});

// Logo satu warna (tanpa "-color") dipakai sebagai MASK berwarna teks tema. Itu butuh izin CORS; kalau ditolak, tampil apa adanya.
async function probe(slugs: string[]): Promise<Found | null> {
  for (const slug of slugs) {
    const url = `${BASE}${slug}.svg`;
    const colored = slug.endsWith('-color');
    if (colored) { if (await tryLoad(url, false)) return { url, mask: false }; continue; }
    if (await tryLoad(url, true)) return { url, mask: true };
    if (await tryLoad(url, false)) return { url, mask: false };
  }
  return null;
}

function resolveLogo(slugs: string[]): Promise<Found | null> {
  const k = slugs.join('|');
  let p = pending.get(k);
  if (!p) {
    p = probe(slugs).then(r => { found.set(k, r); return r; });
    pending.set(k, p);
  }
  return p;
}

// muat semua logo lebih awal (sekali, di latar belakang) supaya popup pertama sudah langsung lengkap
if (typeof window !== 'undefined') {
  setTimeout(() => { LOGOS.forEach(([, slugs]) => { void resolveLogo(slugs); }); }, 0);
}

export const AILogo: React.FC<{ name?: string; size?: number }> = ({ name = '', size = 28 }) => {
  const key = name.toLowerCase();
  const slugs = LOGOS.find(([re]) => re.test(key))?.[1] || [];
  const k = slugs.join('|');
  const [res, setRes] = useState<Found | null | undefined>(() => (slugs.length ? found.get(k) : null));

  useEffect(() => {
    if (!slugs.length) { setRes(null); return; }
    if (found.has(k)) { setRes(found.get(k)); return; }
    let alive = true;
    resolveLogo(slugs).then(r => { if (alive) setRes(r); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);

  const box = { width: size, height: size, fontSize: size * 0.45 };
  const base = 'flex-shrink-0 inline-flex items-center justify-center';

  // belum selesai dicek: tempat kosong seukuran logo (tidak ada huruf yang berganti jadi logo)
  if (res === undefined) return <span className={base} style={box} />;

  if (res) {
    const s = Math.round(size * 0.82);
    return (
      <span className={base} style={box}>
        {res.mask ? (
          <span
            style={{
              width: s, height: s, backgroundColor: 'var(--text)',
              WebkitMask: `url(${res.url}) center / contain no-repeat`,
              mask: `url(${res.url}) center / contain no-repeat`,
            }}
          />
        ) : (
          <img src={res.url} alt="" width={s} height={s} decoding="sync" draggable={false} />
        )}
      </span>
    );
  }

  return (
    <span className={`${base} rounded-full bg-[var(--text)]/10 font-bold text-[var(--text)]`} style={box}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  );
};
