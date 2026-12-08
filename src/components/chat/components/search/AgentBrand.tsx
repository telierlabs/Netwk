// Simpan sebagai: src/components/chat/components/search/AgentBrand.tsx  (FILE BARU)
// Logo + nama app untuk loading agent dan Alur. Memakai ikon yang sama dengan halaman Konektor.
import React from 'react';
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon, CanvaIcon, GitHubIcon, NotionIcon, YouTubeIcon } from '../../../integrations/BrandIcons';
import { GoogleDocsIcon, GoogleSheetsIcon } from '../../../integrations/GoogleWorkspaceIcons';
import {
  GoogleSlidesIcon, SlackIcon, OutlookIcon, InstagramIcon, TikTokIcon, WhatsAppIcon,
  MicrosoftWordIcon, ExcelIcon, PowerPointIcon, VercelIcon, NetlifyIcon, FigmaIcon, DiscordIcon, RedditIcon,
} from '../../../integrations/ComposioIcons';
import { appName } from '../../../../lib/agentStatus';

const ICONS: Record<string, React.FC<{ size?: number }>> = {
  gmail: GmailIcon, googlecalendar: GoogleCalendarIcon, googledrive: GoogleDriveIcon, googledocs: GoogleDocsIcon, googlesheets: GoogleSheetsIcon,
  canva: CanvaIcon, github: GitHubIcon, notion: NotionIcon, googleslides: GoogleSlidesIcon, outlook: OutlookIcon, slack: SlackIcon, youtube: YouTubeIcon,
  instagram: InstagramIcon, tiktok: TikTokIcon, whatsapp: WhatsAppIcon, microsoft_word: MicrosoftWordIcon, excel: ExcelIcon, microsoft_powerpoint: PowerPointIcon,
  vercel: VercelIcon, netlify: NetlifyIcon, figma: FigmaIcon, discord: DiscordIcon, reddit: RedditIcon,
};

/** Logo app. Kalau app-nya tidak dikenal, tampil kotak bulat netral supaya baris loading tetap rapi. */
export const AgentLogo: React.FC<{ toolkit: string; size?: number }> = ({ toolkit, size = 28 }) => {
  const I = ICONS[toolkit];
  if (!I) {
    return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.3, background: 'var(--sf)', border: '1px solid var(--bd)', flexShrink: 0, display: 'inline-block' }} />;
  }
  return <span aria-hidden="true" style={{ width: size, height: size, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)' }}><I size={size} /></span>;
};

/** Pil kecil "logo + nama app" untuk Alur. */
export const AgentPill: React.FC<{ toolkit: string }> = ({ toolkit }) => {
  const name = appName(toolkit);
  if (!name) return null;
  return (
    <span className="cy-sh-pill">
      <AgentLogo toolkit={toolkit} size={14} />
      <span>{name}</span>
    </span>
  );
};
