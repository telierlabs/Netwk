// Simpan sebagai: src/components/integrations/ComposioIcons.tsx
// Icon asli aplikasi (Slides, Slack, Outlook, Word, Excel, PowerPoint, Vercel, Netlify, Replit, Figma, Discord, Reddit, Instagram, TikTok, WhatsApp).
// Sumber: logo yang disajikan Composio (logos.composio.dev/api/<nama>), sama seperti icon Docs & Sheets.
// Kalau satu logo gagal dimuat, otomatis diganti kotak berisi huruf pertamanya (tidak ada gambar rusak).
import React, { useState } from 'react';

const logoUrl = (slug: string) => `https://logos.composio.dev/api/${slug}`;

const BrandLogo: React.FC<{ slug: string; letter: string; size: number }> = ({ slug, letter, size }) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        aria-hidden="true"
        style={{
          width: size, height: size, borderRadius: size * 0.25,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontWeight: 700, fontSize: size * 0.5, background: 'var(--ib)', color: 'var(--text)',
        }}
      >
        {letter}
      </div>
    );
  }
  return (
    <img
      src={logoUrl(slug)}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      onError={() => setFailed(true)}
      style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
    />
  );
};

const makeIcon = (slug: string, letter: string): React.FC<{ size?: number }> =>
  ({ size = 24 }) => <BrandLogo slug={slug} letter={letter} size={size} />;

export const GoogleSlidesIcon = makeIcon('googleslides', 'S');
export const SlackIcon = makeIcon('slack', 'S');
export const OutlookIcon = makeIcon('outlook', 'O');
export const InstagramIcon = makeIcon('instagram', 'I');
export const TikTokIcon = makeIcon('tiktok', 'T');
export const WhatsAppIcon = makeIcon('whatsapp', 'W');
export const MicrosoftWordIcon = makeIcon('microsoft_word', 'W');
export const ExcelIcon = makeIcon('excel', 'X');
export const PowerPointIcon = makeIcon('microsoft_powerpoint', 'P');
export const VercelIcon = makeIcon('vercel', 'V');
export const NetlifyIcon = makeIcon('netlify_mcp', 'N');
export const ReplitIcon = makeIcon('replit', 'R');
export const FigmaIcon = makeIcon('figma', 'F');
export const DiscordIcon = makeIcon('discord', 'D');
export const RedditIcon = makeIcon('reddit', 'R');
