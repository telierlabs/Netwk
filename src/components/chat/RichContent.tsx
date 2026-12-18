// src/components/chat/RichContent.tsx
// Pembungkus MarkdownRenderer: tanda [[image:url]], [[video:url]], [[audio:url]] jadi media asli,
// dan [[loading:image:1/1]] / [[loading:video:16/9]] jadi kartu abu berkilau seukuran hasilnya.
import React, { useEffect, useRef, useState } from 'react';
import { MarkdownRenderer } from './components/renderers/MarkdownRenderer';

const TAG = /\[\[(?:(image|video|audio):(https:\/\/[^\]\s]+)|loading:(image|video):(\d+\/\d+))\]\]/g;

const CSS = `
@keyframes cy-shimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
@keyframes cy-media-in { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
.cy-media { animation: cy-media-in .35s ease both }
.cy-shimmer { background: linear-gradient(100deg, rgba(128,128,128,.14) 35%, rgba(128,128,128,.30) 50%, rgba(128,128,128,.14) 65%); background-size: 200% 100%; animation: cy-shimmer 1.5s linear infinite }
`;

/** Tombol titik tiga di pojok video. Isinya cuma "Download". */
const DownloadMenu: React.FC<{ url: string }> = ({ url }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // tap di luar menu → tutup
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const download = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(url.split('#')[0]);
      if (!res.ok) throw new Error(String(res.status));
      const blobUrl = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `cylen-video-${Date.now()}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      setOpen(false);
    } catch (e) {
      console.error('Download video gagal:', e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={ref} style={{ position: 'absolute', top: 8, right: 8, zIndex: 2 }}>
      <button type="button" aria-label="Menu video" aria-expanded={open} onClick={() => setOpen(o => !o)}
        style={{ display: 'block', marginLeft: 'auto', width: 36, height: 36, borderRadius: 18, border: 0, background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 20 }}>
        ⋮
      </button>
      {open && (
        <button type="button" onClick={download} disabled={busy}
          style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 10, padding: '12px 18px', borderRadius: 12, border: 0, background: '#2a2a2a', color: '#fff', fontSize: 14, boxShadow: '0 8px 24px rgba(0,0,0,.4)', whiteSpace: 'nowrap' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
          </svg>
          {busy ? 'Mengunduh…' : failed ? 'Gagal, coba lagi' : 'Download'}
        </button>
      )}
    </div>
  );
};

/** Bingkai media: ukurannya sudah pasti dari awal, hasil muncul halus di tempat yang sama (tidak loncat). */
export const MediaFrame: React.FC<{ ratio: string; kind?: 'image' | 'video'; url?: string }> = ({ ratio, kind, url }) => {
  const [ready, setReady] = useState(false);
  const [rw, rh] = ratio.split('/').map(Number);
  const portrait = rh > rw; // video tegak: dipersempit supaya tidak terlalu tinggi di HP
  const show: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: ready ? 1 : 0, transition: 'opacity .45s ease' };
  return (
    <div className="cy-media w-full rounded-2xl" style={{ position: 'relative', overflow: 'hidden', aspectRatio: ratio, flexShrink: 0, maxWidth: portrait ? 280 : 420 }}>
      <style>{CSS}</style>
      {!ready && <div className="cy-shimmer" style={{ position: 'absolute', inset: 0 }} />}
      {url && kind === 'image' && (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt="" onLoad={() => setReady(true)} onError={() => setReady(true)} style={{ ...show, objectFit: 'cover' }} />
        </a>
      )}
      {url && kind === 'video' && (
        <>
          {/* tiga pengaturan ini mematikan menu titik tiga bawaan Chrome */}
          <video src={url} controls controlsList="nodownload noplaybackrate" disablePictureInPicture playsInline preload="metadata"
            onContextMenu={e => e.preventDefault()}
            onLoadedMetadata={() => setReady(true)} onError={() => setReady(true)} style={{ ...show, objectFit: 'contain' }} />
          <DownloadMenu url={url} />
        </>
      )}
    </div>
  );
};

export const RichContent: React.FC<{ content: string }> = ({ content }) => {
  if (!content.includes('[[')) return <MarkdownRenderer content={content} />;
  const parts = content.split(TAG); // [teks, jenis, url, jenisLoading, ukuran, teks, ...]
  const out: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 5) {
    if (parts[i].trim()) out.push(<MarkdownRenderer key={`t${i}`} content={parts[i]} />);
    const [kind, url, waitKind, ratio] = [parts[i + 1], parts[i + 2], parts[i + 3], parts[i + 4]];
    if (waitKind) out.push(<MediaFrame key={`m${i}`} ratio={ratio} />);
    else if (kind === 'audio') out.push(<audio key={`m${i}`} src={url} controls className="w-full max-w-[420px]" />);
    else if (kind) {
      const ar = /#ar=(\d+\/\d+)$/.exec(url)?.[1] || (kind === 'video' ? '16/9' : '1/1');
      out.push(<MediaFrame key={`m${i}`} ratio={ar} kind={kind as 'image' | 'video'} url={url} />);
    }
  }
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>{out}</div>;
};
