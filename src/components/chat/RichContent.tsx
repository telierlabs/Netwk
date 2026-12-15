// src/components/chat/RichContent.tsx
// Pembungkus MarkdownRenderer: tanda [[image:url]], [[video:url]], [[audio:url]] jadi media asli,
// dan [[loading:image:1/1]] / [[loading:video:16/9]] jadi kartu abu berkilau seukuran hasilnya.
import React, { useState } from 'react';
import { MarkdownRenderer } from './components/renderers/MarkdownRenderer';

const TAG = /\[\[(?:(image|video|audio):(https:\/\/[^\]\s]+)|loading:(image|video):(\d+\/\d+))\]\]/g;

const CSS = `
@keyframes cy-shimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
@keyframes cy-media-in { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
.cy-media { animation: cy-media-in .35s ease both }
.cy-shimmer { background: linear-gradient(100deg, rgba(128,128,128,.14) 35%, rgba(128,128,128,.30) 50%, rgba(128,128,128,.14) 65%); background-size: 200% 100%; animation: cy-shimmer 1.5s linear infinite }
`;

/** Bingkai media: ukurannya sudah pasti dari awal, hasil muncul halus di tempat yang sama (tidak loncat). */
export const MediaFrame: React.FC<{ ratio: string; kind?: 'image' | 'video'; url?: string }> = ({ ratio, kind, url }) => {
  const [ready, setReady] = useState(false);
  const show: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: ready ? 1 : 0, transition: 'opacity .45s ease' };
  return (
    <div className="cy-media w-full max-w-[420px] rounded-2xl" style={{ position: 'relative', overflow: 'hidden', aspectRatio: ratio, flexShrink: 0 }}>
      <style>{CSS}</style>
      {!ready && <div className="cy-shimmer" style={{ position: 'absolute', inset: 0 }} />}
      {url && kind === 'image' && (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt="" onLoad={() => setReady(true)} onError={() => setReady(true)} style={{ ...show, objectFit: 'cover' }} />
        </a>
      )}
      {url && kind === 'video' && (
        <video src={url} controls playsInline preload="metadata" onLoadedMetadata={() => setReady(true)} onError={() => setReady(true)} style={{ ...show, objectFit: 'contain' }} />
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
