// ─────────────────────────────────────────────
// MEDIA BLOCKS — src/components/chat/components/media/MediaBlocks.tsx
// Menampilkan foto sumber, kartu video (bisa diputar di tempat), dan kartu link di DALAM jawaban,
// tepat setelah paragraf yang relevan. Cara kerjanya sama dengan pil sumber (citations.tsx):
//   1) ChatBubble / GroupChatBubble membungkus teks dengan <MediaProvider media={msg.media} text={...}>
//   2) MarkdownRenderer memasang plugin remarkMediaInserts → sisipkan <media-block> setelah blok yang dituju
//   3) <media-block> dirender oleh MediaBlockView
// Hanya aktif kalau teks yang dirender SAMA PERSIS dengan teks saat posisi media dihitung (jadi tidak ada
// media yang nyasar selama teks masih diketik). Warna seluruhnya dari variabel tema.
//
// PERUBAHAN (hanya alur, tampilan & animasi TIDAK diubah):
//   • Animasi muncul (cy-media-in) cuma diputar saat media tampil untuk PERTAMA kali. Dibuka lagi → langsung diam.
//   • Rasio foto yang pernah termuat diingat, jadi saat dibuka lagi ruangnya langsung pas (tidak loncat).
// ─────────────────────────────────────────────
import React, { createContext, memo, useContext, useMemo, useState } from 'react';
import type { LinkCard, MediaItem, PhotoItem, ThumbItem, VideoItem } from '../../../../lib/media';
import { getAspect, mediaKey, rememberAspect, useFirstShow } from '../../../../lib/seenMedia';
import { ChatChart } from './ChatChart';
import { PhotoLayout } from './PhotoLayouts';
import { usePhotoViewer } from './PhotoViewer';

interface MediaCtx { media: MediaItem[]; text: string }
export const MediaContext = createContext<MediaCtx | null>(null);

export const MediaProvider = ({ media, text, children }: { media?: MediaItem[]; text: string; children: React.ReactNode }) => {
  const value = useMemo<MediaCtx | null>(
    () => (Array.isArray(media) && media.length > 0 ? { media, text } : null),
    [media, text],
  );
  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
};

// ── Plugin remark: sisipkan <media-block> setelah blok tingkat-atas yang memuat posisi `after` ──
export function remarkMediaInserts(media: MediaItem[]) {
  return (tree: any) => {
    const kids: any[] = Array.isArray(tree.children) ? tree.children : [];
    if (kids.length === 0) return;

    const byChild = new Map<any, number[]>();
    const tail: number[] = [];
    media.forEach((m, i) => {
      if (m.t === 'thumb') return; // foto samping butir daftar dirender oleh <li> (lihat ListItemWithThumb)
      if (m.after < 0) { tail.push(i); return; }
      const pos = Math.max(0, m.after - 1);
      const target = kids.find(k => k.position && k.position.start.offset <= pos && pos < k.position.end.offset);
      if (!target) { tail.push(i); return; }
      const arr = byChild.get(target) || [];
      arr.push(i);
      byChild.set(target, arr);
    });

    const make = (idx: number[]) => ({
      type: 'mediaBlock',
      data: { hName: 'media-block' },
      children: [{ type: 'text', value: idx.join(',') }],
    });

    const out: any[] = [];
    for (const k of kids) {
      out.push(k);
      const idx = byChild.get(k);
      if (idx) out.push(make(idx));
    }
    if (tail.length) out.push(make(tail));
    tree.children = out;
  };
}

// ── tampilan ──
const FADE = `@keyframes cy-media-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.cy-media { white-space: normal; font-family: inherit; }
.cy-media-in { animation: cy-media-in .35s ease both; }
.cy-media-row::-webkit-scrollbar { display: none; }
.cy-media a { text-decoration: none; }`;

const clamp = (lines: number): React.CSSProperties => ({
  display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden',
});

/** Pembungkus: animasi cy-media-in yang SAMA, tapi hanya di kemunculan pertama. */
const Fade = ({ k, className, style, children }: { k: string; className?: string; style?: React.CSSProperties; children: React.ReactNode }) => {
  const first = useFirstShow(k);
  const cls = [className, first ? 'cy-media-in' : ''].filter(Boolean).join(' ');
  return <div className={cls || undefined} style={style}>{children}</div>;
};

/** Satu foto (mis. foto artikel berita): rasio ASLI, ketuk → penampil foto di dalam aplikasi (bukan situs sumber); tautan keterangan membuka sumbernya. */
const PhotoCard = memo(({ it }: { it: PhotoItem }) => {
  const [ok, setOk] = useState(true);
  const [aspect, setAspect] = useState(() => getAspect(it.src));
  const first = useFirstShow(mediaKey('ph', it.src));
  const { open, node } = usePhotoViewer();
  if (!ok) return null;
  const trusted = !!it.logo || !!it.entity; // foto tokoh / brand dari Wikipedia: pasti nyambung, tidak disaring ukuran
  const portrait = aspect > 0 && aspect < 0.95;
  return (
    <figure className={first ? 'cy-media-in' : undefined} style={{ margin: '12px 0 16px' }}>
      <button type="button" onClick={() => open([{ src: it.src, title: it.label || it.title, site: it.site, url: it.url, logo: it.logo }], 0)}
        aria-label={`Buka foto: ${it.title}`}
        style={{ display: 'flex', justifyContent: 'center', width: portrait ? 'auto' : '100%', maxWidth: '100%', margin: portrait ? '0 auto' : 0, padding: 0, font: 'inherit', cursor: 'zoom-in', borderRadius: 16, overflow: 'hidden', border: '1px solid var(--bd)', background: it.logo || !portrait ? 'var(--sf)' : 'transparent' }}>
        <img src={it.src} alt={it.title} loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setOk(false)}
          onLoad={e => {
            const im = e.currentTarget;
            const w = im.naturalWidth, h = Math.max(1, im.naturalHeight);
            if (w > 0) { setAspect(w / h); rememberAspect(it.src, w / h); }
            // gambar default portal (kecil / kotak) bukan foto berita → disembunyikan; foto tokoh / logo dikecualikan
            if (!trusted && w > 0 && (w < 300 || (!/wikimedia\.org/.test(it.src) && w / h < 1.2 && w / h > 0.95))) setOk(false);
            if (trusted && w > 0 && w < 80) setOk(false);
          }}
          style={it.logo
            ? { display: 'block', width: '100%', maxHeight: 240, objectFit: 'contain', padding: 14, boxSizing: 'border-box' }
            : portrait
              ? { display: 'block', width: 'auto', maxWidth: '100%', maxHeight: 440, height: 'auto', objectFit: 'contain' }
              : { display: 'block', width: '100%', height: 'auto', maxHeight: 440, objectFit: 'cover' }} />
      </button>
      <figcaption style={{ margin: '5px 2px 0', fontSize: 11.5, lineHeight: 1.5, color: 'var(--mu)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: portrait ? 'center' : 'left' }}>
        Foto: <a href={it.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--mu)', textDecoration: 'underline', textUnderlineOffset: 2 }}>{it.site}</a>
        {it.label ? ` — ${it.label}` : it.title ? ` — ${it.title}` : ''}
      </figcaption>
      {node}
    </figure>
  );
});
PhotoCard.displayName = 'PhotoCard';

/** Foto kecil di samping butir daftar. Ketuk → penampil (semua foto samping daftar yang sama bisa digeser). */
export const ListItemWithThumb = ({ thumb, group, children }: { thumb: ThumbItem; group: ThumbItem[]; children?: React.ReactNode }) => {
  const [ok, setOk] = useState(true);
  const { open, node } = usePhotoViewer();
  const p = thumb.item;
  const vp = group.map(g => ({ src: g.item.src, title: g.item.label || g.item.title, site: g.item.site, url: g.item.url, logo: g.item.logo }));
  return (
    <li style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
      {ok && (
        <button type="button" onClick={() => open(vp, Math.max(0, group.indexOf(thumb)))} aria-label={`Buka foto: ${p.label || p.title}`}
          style={{ flexShrink: 0, width: 88, height: 88, padding: 0, marginTop: 2, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--bd)', background: 'var(--sf)', cursor: 'zoom-in' }}>
          <img src={p.src} alt={p.label || p.title} loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setOk(false)}
            style={{ display: 'block', width: '100%', height: '100%', objectFit: p.logo ? 'contain' : 'cover', ...(p.logo ? { padding: 8, boxSizing: 'border-box' } : {}) }} />
        </button>
      )}
      {node}
    </li>
  );
};

const PlayIcon = () => (
  <span aria-hidden="true" style={{
    position: 'absolute', left: '50%', top: '50%', width: 58, height: 58, marginLeft: -29, marginTop: -29, borderRadius: '50%',
    background: 'rgba(0,0,0,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 4px 18px rgba(0,0,0,.35)', backdropFilter: 'blur(2px)',
  }}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" /></svg>
  </span>
);

const VideoCard = memo(({ it, flat }: { it: VideoItem; flat?: boolean }) => {
  const [playing, setPlaying] = useState(false);
  const [thumbOk, setThumbOk] = useState(true);
  const first = useFirstShow(mediaKey('vd', it.provider, it.id));
  const embed = it.provider === 'youtube'
    ? `https://www.youtube-nocookie.com/embed/${it.id}?autoplay=1&rel=0&playsinline=1`
    : `https://player.vimeo.com/video/${it.id}?autoplay=1`;
  const label = it.provider === 'youtube' ? 'YouTube' : 'Vimeo';

  return (
    <div className={flat || !first ? undefined : 'cy-media-in'} style={{ margin: flat ? 0 : '12px 0 16px', borderRadius: 16, overflow: 'hidden', border: '1px solid var(--bd)', background: 'var(--sf)' }}>
      <div style={{ position: 'relative', aspectRatio: '16 / 9', background: '#000' }}>
        {playing ? (
          <iframe
            src={embed}
            title={it.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
          />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`Putar video: ${it.title}`}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 0, border: 0, background: 'none', cursor: 'pointer' }}>
            {thumbOk && it.thumb && (
              <img src={it.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setThumbOk(false)}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            )}
            <PlayIcon />
          </button>
        )}
      </div>
      <div style={{ padding: '10px 14px 12px' }}>
        <div style={{ ...clamp(2), fontSize: 14, fontWeight: 650, lineHeight: 1.4, color: 'var(--text)' }}>{it.title}</div>
        <div style={{ marginTop: 3, fontSize: 12, color: 'var(--mu)', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {it.channel && <span>{it.channel} ·</span>}
          <a href={it.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--mu)', textDecoration: 'underline', textUnderlineOffset: 2 }}>Buka di {label}</a>
        </div>
      </div>
    </div>
  );
});
VideoCard.displayName = 'VideoCard';

const LinkCardView = memo(({ c }: { c: LinkCard }) => {
  const [imgOk, setImgOk] = useState(!!c.image);
  const [logoOk, setLogoOk] = useState(!!c.logo);
  return (
    <a href={c.url} target="_blank" rel="noopener noreferrer"
      style={{ flexShrink: 0, width: 232, scrollSnapAlign: 'start', borderRadius: 16, overflow: 'hidden', border: '1px solid var(--bd)', background: 'var(--sf)', color: 'var(--text)', display: 'flex', flexDirection: 'column' }}>
      {imgOk && c.image && (
        <img src={c.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgOk(false)}
          style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'cover' }} />
      )}
      <div style={{ padding: '10px 12px 12px' }}>
        <div style={{ fontSize: 11, color: 'var(--mu)', marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
          {logoOk && c.logo && (
            <img src={c.logo} alt="" width={16} height={16} loading="lazy" referrerPolicy="no-referrer" onError={() => setLogoOk(false)}
              style={{ width: 16, height: 16, borderRadius: 4, flexShrink: 0 }} />
          )}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.site}</span>
        </div>
        <div style={{ ...clamp(3), fontSize: 13.5, fontWeight: 620, lineHeight: 1.4 }}>{c.title}</div>
      </div>
    </a>
  );
});
LinkCardView.displayName = 'LinkCardView';

const LinksRow = memo(({ items }: { items: LinkCard[] }) => (
  <Fade k={mediaKey('lk', items.length, items[0]?.url)} className="cy-media-row"
    style={{ margin: '12px 0 16px', display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x proximity', scrollbarWidth: 'none' }}>
    {items.map((c, i) => <LinkCardView key={c.url + i} c={c} />)}
  </Fade>
));
LinksRow.displayName = 'LinksRow';

export const MediaBlockView = ({ children }: { children?: React.ReactNode }) => {
  const ctx = useContext(MediaContext);
  const raw = Array.isArray(children) ? children.join('') : String(children ?? '');
  const idx = raw.split(',').map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n));
  if (!ctx || idx.length === 0) return null;
  const vids = idx.filter(i => ctx.media[i]?.t === 'video');
  const carousel = vids.length >= 2; // beberapa video di satu tempat → baris geser (tidak memanjang ke bawah)
  return (
    <div className="cy-media">
      <style>{FADE}</style>
      {carousel && (
        <Fade k={mediaKey('vc', ...vids.map(i => (ctx.media[i] as VideoItem).id))} className="cy-media-row"
          style={{ margin: '12px 0 16px', display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none', alignItems: 'flex-start' }}>
          {vids.map(i => (
            <div key={i} style={{ flex: '0 0 86%', maxWidth: 420, scrollSnapAlign: 'start' }}>
              <VideoCard it={ctx.media[i] as VideoItem} flat />
            </div>
          ))}
        </Fade>
      )}
      {idx.map(i => {
        const m = ctx.media[i];
        if (!m) return null;
        if (m.t === 'photo') return <PhotoCard key={i} it={m} />;
        if (m.t === 'gallery') return <PhotoLayout key={i} items={m.items} layout={m.layout || 'auto'} total={m.total} />;
        if (m.t === 'video') return carousel ? null : <VideoCard key={i} it={m} />;
        if (m.t === 'links') return <LinksRow key={i} items={m.items} />;
        if (m.t === 'chart') return <Fade key={i} k={mediaKey('ch', JSON.stringify(m.spec).slice(0, 240))} style={{ margin: '12px 0 16px' }}><ChatChart spec={m.spec} /></Fade>;
        return null;
      })}
    </div>
  );
};
