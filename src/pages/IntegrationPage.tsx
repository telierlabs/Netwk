import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Search, Check, X, ChevronRight, Lock } from 'lucide-react';
import { cn } from '../lib/utils';
import { usePageText } from '../lib/i18n';
import { agentConnect, agentDisconnect, agentStatus, agentStatusSnapshot, agentAvailableNow, agentAvailableSnapshot, agentToolsFor, peekAgentFlash, clearAgentFlash } from '../lib/agent';
import type { AgentToolkit } from '../lib/agent';
import {
  GmailIcon, GoogleCalendarIcon, GoogleDriveIcon, CanvaIcon, GitHubIcon, NotionIcon, YouTubeIcon,
} from '../components/integrations/BrandIcons';
import { GoogleDocsIcon, GoogleSheetsIcon } from '../components/integrations/GoogleWorkspaceIcons';
import {
  GoogleSlidesIcon, SlackIcon, OutlookIcon, InstagramIcon, TikTokIcon, WhatsAppIcon,
  MicrosoftWordIcon, ExcelIcon, PowerPointIcon, VercelIcon, NetlifyIcon, ReplitIcon, FigmaIcon, DiscordIcon, RedditIcon,
} from '../components/integrations/ComposioIcons';

// ─────────────────────────────────────────────
// DATA KONEKTOR — mau nambah? cukup tambah satu baris di sini.
// Logo baru: tambah komponennya di components/integrations/BrandIcons.tsx
// toolkit = konektor yang SUDAH hidup (terhubung ke Composio). Tanpa toolkit = tampil "Segera".
// ─────────────────────────────────────────────
interface Connector {
  id: string;
  name: string;
  Icon: React.FC<{ size?: number }>;
  toolkit?: AgentToolkit;
}

const ALL: Connector[] = [
  { id: 'gmail', name: 'Gmail', Icon: GmailIcon, toolkit: 'gmail' },
  { id: 'gcalendar', name: 'Google Calendar', Icon: GoogleCalendarIcon, toolkit: 'googlecalendar' },
  { id: 'gdrive', name: 'Google Drive', Icon: GoogleDriveIcon, toolkit: 'googledrive' },
  { id: 'gdocs', name: 'Google Docs', Icon: GoogleDocsIcon, toolkit: 'googledocs' },
  { id: 'gsheets', name: 'Google Sheets', Icon: GoogleSheetsIcon, toolkit: 'googlesheets' },
  { id: 'canva', name: 'Canva', Icon: CanvaIcon, toolkit: 'canva' },
  { id: 'github', name: 'GitHub', Icon: GitHubIcon, toolkit: 'github' },
  { id: 'notion', name: 'Notion', Icon: NotionIcon, toolkit: 'notion' },
  { id: 'gslides', name: 'Google Slides', Icon: GoogleSlidesIcon, toolkit: 'googleslides' },
  { id: 'outlook', name: 'Outlook', Icon: OutlookIcon, toolkit: 'outlook' },
  { id: 'slack', name: 'Slack', Icon: SlackIcon, toolkit: 'slack' },
  { id: 'youtube', name: 'YouTube', Icon: YouTubeIcon, toolkit: 'youtube' },
  { id: 'instagram', name: 'Instagram', Icon: InstagramIcon, toolkit: 'instagram' },
  { id: 'tiktok', name: 'TikTok', Icon: TikTokIcon, toolkit: 'tiktok' },
  { id: 'whatsapp', name: 'WhatsApp', Icon: WhatsAppIcon, toolkit: 'whatsapp' },
  { id: 'word', name: 'Microsoft Word', Icon: MicrosoftWordIcon, toolkit: 'microsoft_word' },
  { id: 'excel', name: 'Microsoft Excel', Icon: ExcelIcon, toolkit: 'excel' },
  { id: 'ppt', name: 'Microsoft PowerPoint', Icon: PowerPointIcon, toolkit: 'microsoft_powerpoint' },
  { id: 'vercel', name: 'Vercel', Icon: VercelIcon, toolkit: 'vercel' },
  { id: 'netlify', name: 'Netlify', Icon: NetlifyIcon, toolkit: 'netlify_mcp' },
  { id: 'replit', name: 'Replit', Icon: ReplitIcon },
  { id: 'figma', name: 'Figma', Icon: FigmaIcon, toolkit: 'figma' },
  { id: 'discord', name: 'Discord', Icon: DiscordIcon, toolkit: 'discord' },
  { id: 'reddit', name: 'Reddit', Icon: RedditIcon, toolkit: 'reddit' },
];

// Kategori konektor (urutan chip filter di halaman)
const CATEGORY_KEYS = ['office', 'dev', 'design', 'comm', 'social', 'pm'];
const CATEGORY_OF: Record<string, string> = {
  gdrive: 'office', gmail: 'office', gdocs: 'office', gsheets: 'office', gslides: 'office', gcalendar: 'office',
  outlook: 'office', word: 'office', excel: 'office', ppt: 'office',
  github: 'dev', vercel: 'dev', netlify: 'dev', replit: 'dev',
  figma: 'design', canva: 'design',
  discord: 'comm', reddit: 'comm', whatsapp: 'comm', slack: 'comm',
  tiktok: 'social', instagram: 'social', youtube: 'social',
  notion: 'pm',
};

type PageText = Record<string, string>;
const PAGE_TEXT: Record<string, PageText> = {
  id: {
    title: 'Konektor', back: 'Kembali', close: 'Tutup',
    desc: 'Konektor memungkinkan Cylen memakai alat dan sumber data eksternal.',
    search: 'Cari konektor...', clear: 'Hapus',
    empty: 'Konektor tidak ditemukan', emptyHint: 'Coba kata kunci lain.',
    connectedSection: 'Tersambung', availableSection: 'Tersedia', soonSection: 'Segera hadir',
    connecting: 'Membuka autentikasi {name}...',
    failed: 'Gagal menghubungkan {name}. Coba lagi.',
    soon: '{name} segera hadir.',
    connect: 'Hubungkan', connected: 'Terhubung', opening: 'Membuka...', soonTag: 'Segera',
    disconnect: 'Putuskan sambungan', disconnecting: 'Memutuskan...',
    disconnected: '{name} diputus.', disconnectFailed: 'Gagal memutuskan {name}. Coba lagi.',
    confirmDisconnect: 'Putuskan {name}? Cylen tidak akan bisa lagi memakai akun ini sampai kamu menghubungkannya lagi.',
    detailsTitle: 'Butiran', statusLabel: 'Status', statusOn: 'Terhubung', statusOff: 'Belum terhubung', statusSoon: 'Segera hadir',
    approvalLabel: 'Persetujuan', approvalValue: 'Aksi yang mengubah data selalu meminta persetujuanmu dulu.',
    toolsTitle: 'Aksi yang bisa dilakukan', seeAll: 'Lihat semua', showLess: 'Ringkas', needsApproval: 'butuh persetujuan',
    successTitle: '{name} tersambung', successDesc: 'Sekarang Cylen bisa memakainya saat kamu mengobrol.',
    startChat: 'Mulai mengobrol', moreApps: 'Sambung lebih banyak aplikasi',
    connectedOk: '{name} tersambung.',
    d_gmail: 'Baca email, buat draft, dan kirim email atas persetujuanmu.',
    d_gdrive: 'Cari file dan lihat daftar file terbaru di Google Drive-mu.',
    d_github: 'Baca repository, file, commit, dan pull request. Buat issue, komentar, branch, pull request, dan merge atas persetujuanmu.',
    d_gdocs: 'Cari dan baca dokumen Google Docs, serta buat dokumen baru atas persetujuanmu.',
    d_gsheets: 'Lihat tab dan isi Google Sheets, serta buat spreadsheet baru atas persetujuanmu.',
    d_gcalendar: 'Lihat jadwal, cari acara, dan buat acara baru atas persetujuanmu.',
    d_notion: 'Cari dan baca halaman Notion, serta buat halaman baru atas persetujuanmu.',
    d_canva: 'Lihat desain, folder, dan brand template Canva-mu. Buat desain, ubah ukuran, unggah aset, dan komentar atas persetujuanmu.',
    d_gslides: 'Baca isi presentasi Google Slides, dan buat presentasi dari template atas persetujuanmu.',
    d_outlook: 'Baca email, buat draft, dan kirim email Outlook atas persetujuanmu.',
    d_slack: 'Cari channel, baca pesan, dan kirim pesan Slack atas persetujuanmu.',
    d_youtube: 'Lihat video dan komentar channel-mu, dan balas komentar atas persetujuanmu.',
    d_instagram: 'Lihat postingan, komentar, dan statistik akun Instagram bisnis atau creator-mu.',
    d_tiktok: 'Lihat video, profil, dan statistik akun TikTok-mu.',
    d_whatsapp: 'Lihat template dan kirim pesan lewat WhatsApp Business atas persetujuanmu. Akun WhatsApp pribadi tidak didukung.',
    d_word: 'Baca dokumen Word di OneDrive / SharePoint, dan buat dokumen baru atas persetujuanmu.',
    d_excel: 'Lihat worksheet dan isi workbook Excel di OneDrive / SharePoint.',
    d_ppt: 'Salin presentasi PowerPoint (mis. dari template) atas persetujuanmu.',
    d_vercel: 'Lihat project dan deployment Vercel, dan jalankan deployment baru atas persetujuanmu.',
    d_netlify: 'Hubungkan Netlify. Aksinya akan ditambahkan.',
    d_replit: 'Segera hadir.',
    d_figma: 'Baca file dan komentar Figma, dan tambah komentar atas persetujuanmu.',
    d_discord: 'Lihat daftar server Discord yang kamu ikuti.',
    d_reddit: 'Cari postingan dan lihat postingan teratas di subreddit.',
    cat_all: 'Semua', cat_office: 'Produktivitas & Kantor', cat_dev: 'Pemrograman & Pengembangan', cat_design: 'Desain & Kreatif',
    cat_comm: 'Komunitas & Komunikasi', cat_social: 'Media Sosial & Konten', cat_pm: 'Proyek & Manajemen',
    d_soon: 'Segera hadir.',
    t_GMAIL_FETCH_EMAILS: 'Baca email', t_GMAIL_CREATE_EMAIL_DRAFT: 'Buat draft email', t_GMAIL_SEND_EMAIL: 'Kirim email',
    t_GITHUB_GET_A_REPOSITORY: 'Info repository', t_GITHUB_LIST_REPOSITORY_ISSUES: 'Daftar issue',
    t_GITHUB_LIST_PULL_REQUESTS: 'Daftar pull request', t_GITHUB_CREATE_AN_ISSUE: 'Buat issue',
    t_GOOGLEDRIVE_FIND_FILE: 'Cari file', t_GOOGLEDRIVE_LIST_FILES: 'Daftar file terbaru',
    t_GOOGLEDOCS_SEARCH_DOCUMENTS: 'Cari dokumen', t_GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT: 'Baca dokumen', t_GOOGLEDOCS_CREATE_DOCUMENT: 'Buat dokumen',
    t_GOOGLESHEETS_GET_SHEET_NAMES: 'Daftar tab sheet', t_GOOGLESHEETS_VALUES_GET: 'Baca isi sheet', t_GOOGLESHEETS_CREATE_GOOGLE_SHEET1: 'Buat spreadsheet',
    t_GOOGLECALENDAR_EVENTS_LIST: 'Lihat jadwal', t_GOOGLECALENDAR_FIND_EVENT: 'Cari acara', t_GOOGLECALENDAR_CREATE_EVENT: 'Buat acara',
    t_NOTION_SEARCH_NOTION_PAGE: 'Cari halaman', t_NOTION_FETCH_BLOCK_CONTENTS: 'Baca halaman', t_NOTION_CREATE_NOTION_PAGE: 'Buat halaman',
    t_CANVA_LIST_USER_DESIGNS: 'Daftar desain', t_CANVA_POST_DESIGNS: 'Buat desain',
    t_CANVA_LIST_DESIGN_PAGES_WITH_PAGINATION: 'Halaman desain', t_CANVA_LIST_FOLDER_ITEMS_BY_TYPE_WITH_SORTING: 'Isi folder', t_CANVA_ACCESS_USER_SPECIFIC_BRAND_TEMPLATES_LIST: 'Brand template',
    t_CANVA_CREATE_DESIGN_COMMENT_IN_PREVIEW_API: 'Komentar di desain', t_CANVA_CREATE_DESIGN_RESIZE_JOB: 'Ubah ukuran desain', t_CANVA_CREATE_URL_ASSET_UPLOAD_JOB: 'Unggah aset dari URL',
    t_GOOGLESLIDES_PRESENTATIONS_GET: 'Baca presentasi', t_GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE: 'Salin dari template',
    t_SLACK_FIND_CHANNELS: 'Cari channel', t_SLACK_FETCH_CONVERSATION_HISTORY: 'Baca pesan channel', t_SLACK_SEND_MESSAGE: 'Kirim pesan',
    t_OUTLOOK_QUERY_EMAILS: 'Baca email', t_OUTLOOK_GET_MESSAGE: 'Buka email', t_OUTLOOK_CREATE_DRAFT: 'Buat draft email', t_OUTLOOK_SEND_EMAIL: 'Kirim email',
    t_YOUTUBE_LIST_CHANNEL_VIDEOS: 'Daftar video', t_YOUTUBE_LIST_COMMENT_THREADS2: 'Baca komentar', t_YOUTUBE_CREATE_COMMENT_REPLY: 'Balas komentar',
    t_INSTAGRAM_GET_IG_USER_MEDIA: 'Daftar postingan', t_INSTAGRAM_GET_IG_MEDIA_COMMENTS: 'Baca komentar', t_INSTAGRAM_GET_IG_MEDIA_INSIGHTS: 'Statistik postingan',
    t_TIKTOK_LIST_VIDEOS: 'Daftar video', t_TIKTOK_GET_USER_STATS: 'Statistik akun', t_TIKTOK_GET_USER_PROFILE: 'Info profil',
    t_WHATSAPP_GET_MESSAGE_TEMPLATES: 'Daftar template', t_WHATSAPP_SEND_MESSAGE: 'Kirim pesan',
    t_EXCEL_LIST_WORKSHEETS: 'Daftar worksheet', t_EXCEL_GET_RANGE: 'Baca isi range',
    t_MICROSOFT_WORD_READ_DOCX: 'Baca dokumen', t_MICROSOFT_WORD_CREATE_DOCX: 'Buat dokumen', t_MICROSOFT_POWERPOINT_COPY_PRESENTATION: 'Salin presentasi',
    t_VERCEL_LIST_PROJECTS: 'Daftar project', t_VERCEL_LIST_DEPLOYMENTS: 'Daftar deployment', t_VERCEL_CREATE_A_NEW_DEPLOYMENT: 'Buat deployment',
    t_FIGMA_DISCOVER_FIGMA_RESOURCES: 'Baca link Figma', t_FIGMA_GET_FILE_METADATA: 'Info file', t_FIGMA_GET_COMMENTS_IN_A_FILE: 'Baca komentar', t_FIGMA_ADD_A_COMMENT_TO_A_FILE: 'Tambah komentar',
    t_DISCORD_LIST_MY_GUILDS: 'Daftar server', t_REDDIT_SEARCH_ACROSS_SUBREDDITS: 'Cari di Reddit', t_REDDIT_RETRIEVE_REDDIT_POST: 'Lihat postingan subreddit',
    t_GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: 'Daftar repository', t_GITHUB_GET_REPOSITORY_CONTENT: 'Baca file', t_GITHUB_LIST_COMMITS: 'Daftar commit',
    t_GITHUB_GET_A_PULL_REQUEST: 'Detail pull request', t_GITHUB_LIST_PULL_REQUESTS_FILES: 'File di pull request', t_GITHUB_SEARCH_CODE: 'Cari kode',
    t_GITHUB_LIST_BRANCHES: 'Daftar branch', t_GITHUB_LIST_CHECK_RUNS_FOR_A_REF: 'Status CI', t_GITHUB_CREATE_AN_ISSUE_COMMENT: 'Komentar di issue / PR',
    t_GITHUB_CREATE_A_PULL_REQUEST: 'Buat pull request', t_GITHUB_MERGE_A_PULL_REQUEST: 'Merge pull request', t_GITHUB_CREATE_A_REFERENCE: 'Buat branch',
  },
  en: {
    title: 'Connectors', back: 'Back', close: 'Close',
    desc: 'Connectors let Cylen use external tools and data sources.',
    search: 'Search connectors...', clear: 'Clear',
    empty: 'No connectors found', emptyHint: 'Try a different keyword.',
    connectedSection: 'Connected', availableSection: 'Available', soonSection: 'Coming soon',
    connecting: 'Opening {name} authentication...',
    failed: 'Could not connect {name}. Try again.',
    soon: '{name} is coming soon.',
    connect: 'Connect', connected: 'Connected', opening: 'Opening...', soonTag: 'Soon',
    disconnect: 'Disconnect', disconnecting: 'Disconnecting...',
    disconnected: '{name} disconnected.', disconnectFailed: 'Could not disconnect {name}. Try again.',
    confirmDisconnect: 'Disconnect {name}? Cylen will no longer be able to use this account until you connect it again.',
    detailsTitle: 'Details', statusLabel: 'Status', statusOn: 'Connected', statusOff: 'Not connected', statusSoon: 'Coming soon',
    approvalLabel: 'Approval', approvalValue: 'Actions that change data always ask for your approval first.',
    toolsTitle: 'What it can do', seeAll: 'See all', showLess: 'Show less', needsApproval: 'needs approval',
    successTitle: '{name} connected', successDesc: 'Cylen can now use it while you chat.',
    startChat: 'Start chatting', moreApps: 'Connect more apps',
    connectedOk: '{name} connected.',
    d_gmail: 'Read emails, create drafts, and send emails with your approval.',
    d_gdrive: 'Find files and list the latest files in your Google Drive.',
    d_github: 'Read repositories, files, commits, and pull requests. Create issues, comments, branches, pull requests, and merge with your approval.',
    d_gdocs: 'Find and read Google Docs, and create new documents with your approval.',
    d_gsheets: 'View tabs and contents of Google Sheets, and create new spreadsheets with your approval.',
    d_gcalendar: 'View your schedule, find events, and create new events with your approval.',
    d_notion: 'Find and read Notion pages, and create new pages with your approval.',
    d_canva: 'View your Canva designs, folders, and brand templates. Create designs, resize, upload assets, and comment with your approval.',
    d_gslides: 'Read Google Slides presentations, and create presentations from a template with your approval.',
    d_outlook: 'Read emails, create drafts, and send Outlook emails with your approval.',
    d_slack: 'Find channels, read messages, and send Slack messages with your approval.',
    d_youtube: 'View your channel videos and comments, and reply to comments with your approval.',
    d_instagram: 'View posts, comments, and insights for your Instagram business or creator account.',
    d_tiktok: 'View your TikTok videos, profile, and stats.',
    d_whatsapp: 'View templates and send messages through WhatsApp Business with your approval. Personal WhatsApp accounts are not supported.',
    d_word: 'Read Word documents in OneDrive / SharePoint, and create new documents with your approval.',
    d_excel: 'View worksheets and workbook contents in Excel on OneDrive / SharePoint.',
    d_ppt: 'Copy PowerPoint presentations (e.g. from a template) with your approval.',
    d_vercel: 'View Vercel projects and deployments, and trigger new deployments with your approval.',
    d_netlify: 'Connect Netlify. Actions will be added.',
    d_replit: 'Coming soon.',
    d_figma: 'Read Figma files and comments, and add comments with your approval.',
    d_discord: 'View the list of Discord servers you are in.',
    d_reddit: 'Search posts and view top posts in a subreddit.',
    cat_all: 'All', cat_office: 'Productivity & Office', cat_dev: 'Programming & Development', cat_design: 'Design & Creative',
    cat_comm: 'Community & Communication', cat_social: 'Social Media & Content', cat_pm: 'Project & Management',
    d_soon: 'Coming soon.',
    t_GMAIL_FETCH_EMAILS: 'Read emails', t_GMAIL_CREATE_EMAIL_DRAFT: 'Create email draft', t_GMAIL_SEND_EMAIL: 'Send email',
    t_GITHUB_GET_A_REPOSITORY: 'Repository info', t_GITHUB_LIST_REPOSITORY_ISSUES: 'List issues',
    t_GITHUB_LIST_PULL_REQUESTS: 'List pull requests', t_GITHUB_CREATE_AN_ISSUE: 'Create issue',
    t_GOOGLEDRIVE_FIND_FILE: 'Find files', t_GOOGLEDRIVE_LIST_FILES: 'List recent files',
    t_GOOGLEDOCS_SEARCH_DOCUMENTS: 'Find documents', t_GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT: 'Read document', t_GOOGLEDOCS_CREATE_DOCUMENT: 'Create document',
    t_GOOGLESHEETS_GET_SHEET_NAMES: 'List sheet tabs', t_GOOGLESHEETS_VALUES_GET: 'Read sheet contents', t_GOOGLESHEETS_CREATE_GOOGLE_SHEET1: 'Create spreadsheet',
    t_GOOGLECALENDAR_EVENTS_LIST: 'View schedule', t_GOOGLECALENDAR_FIND_EVENT: 'Find events', t_GOOGLECALENDAR_CREATE_EVENT: 'Create event',
    t_NOTION_SEARCH_NOTION_PAGE: 'Find pages', t_NOTION_FETCH_BLOCK_CONTENTS: 'Read page', t_NOTION_CREATE_NOTION_PAGE: 'Create page',
    t_CANVA_LIST_USER_DESIGNS: 'List designs', t_CANVA_POST_DESIGNS: 'Create design',
    t_CANVA_LIST_DESIGN_PAGES_WITH_PAGINATION: 'Design pages', t_CANVA_LIST_FOLDER_ITEMS_BY_TYPE_WITH_SORTING: 'Folder contents', t_CANVA_ACCESS_USER_SPECIFIC_BRAND_TEMPLATES_LIST: 'Brand templates',
    t_CANVA_CREATE_DESIGN_COMMENT_IN_PREVIEW_API: 'Comment on design', t_CANVA_CREATE_DESIGN_RESIZE_JOB: 'Resize design', t_CANVA_CREATE_URL_ASSET_UPLOAD_JOB: 'Upload asset from URL',
    t_GOOGLESLIDES_PRESENTATIONS_GET: 'Read presentation', t_GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE: 'Copy from template',
    t_SLACK_FIND_CHANNELS: 'Find channels', t_SLACK_FETCH_CONVERSATION_HISTORY: 'Read channel messages', t_SLACK_SEND_MESSAGE: 'Send message',
    t_OUTLOOK_QUERY_EMAILS: 'Read emails', t_OUTLOOK_GET_MESSAGE: 'Open email', t_OUTLOOK_CREATE_DRAFT: 'Create email draft', t_OUTLOOK_SEND_EMAIL: 'Send email',
    t_YOUTUBE_LIST_CHANNEL_VIDEOS: 'List videos', t_YOUTUBE_LIST_COMMENT_THREADS2: 'Read comments', t_YOUTUBE_CREATE_COMMENT_REPLY: 'Reply to comment',
    t_INSTAGRAM_GET_IG_USER_MEDIA: 'List posts', t_INSTAGRAM_GET_IG_MEDIA_COMMENTS: 'Read comments', t_INSTAGRAM_GET_IG_MEDIA_INSIGHTS: 'Post insights',
    t_TIKTOK_LIST_VIDEOS: 'List videos', t_TIKTOK_GET_USER_STATS: 'Account stats', t_TIKTOK_GET_USER_PROFILE: 'Profile info',
    t_WHATSAPP_GET_MESSAGE_TEMPLATES: 'List templates', t_WHATSAPP_SEND_MESSAGE: 'Send message',
    t_EXCEL_LIST_WORKSHEETS: 'List worksheets', t_EXCEL_GET_RANGE: 'Read range',
    t_MICROSOFT_WORD_READ_DOCX: 'Read document', t_MICROSOFT_WORD_CREATE_DOCX: 'Create document', t_MICROSOFT_POWERPOINT_COPY_PRESENTATION: 'Copy presentation',
    t_VERCEL_LIST_PROJECTS: 'List projects', t_VERCEL_LIST_DEPLOYMENTS: 'List deployments', t_VERCEL_CREATE_A_NEW_DEPLOYMENT: 'Create deployment',
    t_FIGMA_DISCOVER_FIGMA_RESOURCES: 'Read Figma link', t_FIGMA_GET_FILE_METADATA: 'File info', t_FIGMA_GET_COMMENTS_IN_A_FILE: 'Read comments', t_FIGMA_ADD_A_COMMENT_TO_A_FILE: 'Add comment',
    t_DISCORD_LIST_MY_GUILDS: 'List servers', t_REDDIT_SEARCH_ACROSS_SUBREDDITS: 'Search Reddit', t_REDDIT_RETRIEVE_REDDIT_POST: 'View subreddit posts',
    t_GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: 'List repositories', t_GITHUB_GET_REPOSITORY_CONTENT: 'Read file', t_GITHUB_LIST_COMMITS: 'List commits',
    t_GITHUB_GET_A_PULL_REQUEST: 'Pull request details', t_GITHUB_LIST_PULL_REQUESTS_FILES: 'Pull request files', t_GITHUB_SEARCH_CODE: 'Search code',
    t_GITHUB_LIST_BRANCHES: 'List branches', t_GITHUB_LIST_CHECK_RUNS_FOR_A_REF: 'CI status', t_GITHUB_CREATE_AN_ISSUE_COMMENT: 'Comment on issue / PR',
    t_GITHUB_CREATE_A_PULL_REQUEST: 'Create pull request', t_GITHUB_MERGE_A_PULL_REQUEST: 'Merge pull request', t_GITHUB_CREATE_A_REFERENCE: 'Create branch',
  },
};

// Daftar = satu blok terpotong-potong (sama persis dengan NavBlock di ProfilePage).
const ROW_BASE =
  'w-full flex items-center gap-4 bg-[var(--sf)] px-5 py-4 text-left text-[var(--text)] transition-[transform,background-color] active:scale-[0.985] active:bg-[var(--ib)]';
const blockRadius = (i: number, n: number) =>
  n === 1 ? 'rounded-[28px]'
  : i === 0 ? 'rounded-t-[28px] rounded-b-[6px]'
  : i === n - 1 ? 'rounded-t-[6px] rounded-b-[28px]'
  : 'rounded-[6px]';

// Ubah status per toolkit (dari server / penyimpanan) jadi status per id konektor
const toIdMap = (s: Record<string, boolean> | null | undefined): Record<string, boolean> => {
  const next: Record<string, boolean> = {};
  if (s) ALL.forEach((c) => { if (c.toolkit && s[c.toolkit]) next[c.id] = true; });
  return next;
};

type ViewState = { kind: 'list' } | { kind: 'detail'; id: string } | { kind: 'success'; id: string };
const TOOLS_PREVIEW = 6;

export const IntegrationPage = ({ onBack, showToast, onOpenChat }: {
  onBack: () => void;
  showToast: (msg: string) => void;
  onOpenChat?: () => void;
}) => {
  const tx = usePageText('integrations', PAGE_TEXT);
  const fill = (t: string, name: string) => t.split('{name}').join(name);

  const [view, setView] = useState<ViewState>({ kind: 'list' });
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<string>('all');
  // Status asli dari server (Composio), menurut id konektor
  // Mulai dari status terakhir yang tersimpan, jadi langsung benar saat halaman dibuka (nggak kedip).
  const [connected, setConnected] = useState<Record<string, boolean>>(() => toIdMap(agentStatusSnapshot()));
  // ready = status sudah diketahui (dari penyimpanan atau dari server). Sebelum itu daftar belum ditampilkan.
  const [ready, setReady] = useState<boolean>(() => agentStatusSnapshot() !== null && agentAvailableSnapshot() !== null);
  // Konektor mana yang sudah "hidup" di server (ID Composio-nya sudah dipasang di Vercel)
  const [avail, setAvail] = useState<Record<string, boolean>>(() => agentAvailableSnapshot() || {});
  // Konektor dianggap hidup kalau server sudah punya ID-nya (atau akunnya memang sudah tersambung)
  const live = (c: Connector) => !!c.toolkit && (!!avail[c.toolkit] || !!connected[c.id]);
  // Konektor yang lagi dibuka halaman loginnya / lagi diputus
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAllTools, setShowAllTools] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const s = await agentStatus();
      setConnected(toIdMap(s));
      const a = agentAvailableNow();
      if (a) setAvail(a);
    } catch { /* diam: kalau gagal, tetap pakai status yang ada */ }
    setReady(true);
  }, []);

  // Saat halaman dibuka: kalau baru balik dari login app, tampilkan layar sukses; lalu cek status terbaru.
  useEffect(() => {
    const flash = peekAgentFlash();
    if (flash) {
      clearAgentFlash();
      const c = flash.toolkit ? ALL.find((x) => x.toolkit === flash.toolkit) : undefined;
      if (flash.type === 'success' && c) {
        setConnected((p) => ({ ...p, [c.id]: true }));
        setView({ kind: 'success', id: c.id });
      } else if (flash.type === 'success') {
        showToast(fill(tx.connectedOk, 'App'));
      } else {
        showToast(fill(tx.failed, c?.name || 'App'));
      }
    }
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Klik konektor mana pun (tersambung, tersedia, atau segera) = buka halaman detailnya dulu.
  const handleTap = (c: Connector) => {
    setShowAllTools(false);
    setView({ kind: 'detail', id: c.id });
  };

  // Tombol "Hubungkan" di halaman detail
  const handleConnect = async (c: Connector) => {
    if (!c.toolkit || !live(c)) { showToast(fill(tx.soon, c.name)); return; }
    if (busyId) return;
    setBusyId(c.id);
    showToast(fill(tx.connecting, c.name));
    try {
      await agentConnect(c.toolkit); // pindah ke halaman login GitHub / Google
      window.setTimeout(() => setBusyId(null), 6000);
    } catch {
      setBusyId(null);
      showToast(fill(tx.failed, c.name));
    }
  };

  const handleDisconnect = async (c: Connector) => {
    if (!c.toolkit || busyId) return;
    if (!window.confirm(fill(tx.confirmDisconnect, c.name))) return;
    setBusyId(c.id);
    try {
      await agentDisconnect(c.toolkit);
      setConnected((p) => { const n = { ...p }; delete n[c.id]; return n; });
      showToast(fill(tx.disconnected, c.name));
      setView({ kind: 'list' });
    } catch {
      showToast(fill(tx.disconnectFailed, c.name));
    } finally {
      setBusyId(null);
    }
  };

  const goBack = () => {
    if (view.kind === 'list') onBack();
    else { setShowAllTools(false); setView({ kind: 'list' }); }
  };

  // ───────── LAYAR SUKSES (seperti "GitHub bersambung") ─────────
  if (view.kind === 'success') {
    const c = ALL.find((x) => x.id === view.id)!;
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)]">
        <div className="flex justify-end px-4 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
          <button
            onClick={() => setView({ kind: 'list' })}
            aria-label={tx.close}
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors"
          >
            <X size={26} />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-[108px] h-[108px] rounded-[30px] bg-[var(--sf)] flex items-center justify-center text-[var(--text)]">
            <c.Icon size={60} />
          </div>
          <h2 className="mt-6 text-[26px] font-semibold tracking-tight text-[var(--text)]">{fill(tx.successTitle, c.name)}</h2>
          <p className="mt-2 text-[17px] leading-snug text-[var(--mu)] max-w-sm">{tx.successDesc}</p>
        </div>
        <div className="px-4 flex flex-col gap-3 flex-shrink-0" style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom, 0px))' }}>
          <button
            onClick={() => (onOpenChat ? onOpenChat() : onBack())}
            className="w-full h-[56px] rounded-full bg-[var(--ac)] text-[var(--at)] text-[17px] font-semibold active:scale-[0.985] transition-transform"
          >
            {tx.startChat}
          </button>
          <button
            onClick={() => setView({ kind: 'list' })}
            className="w-full h-[56px] rounded-full bg-[var(--sf)] text-[var(--text)] text-[17px] font-semibold active:bg-[var(--ib)] transition-colors"
          >
            {tx.moreApps}
          </button>
        </div>
      </div>
    );
  }

  // ───────── HALAMAN DETAIL (seperti halaman "GitHub" di Grok) ─────────
  if (view.kind === 'detail') {
    const c = ALL.find((x) => x.id === view.id)!;
    const tools = c.toolkit ? agentToolsFor(c.toolkit) : [];
    const shown = showAllTools ? tools : tools.slice(0, TOOLS_PREVIEW);
    const busy = busyId === c.id;
    const isOn = !!connected[c.id];
    const isLive = live(c);
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)]">
        <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
          <button
            onClick={goBack}
            aria-label={tx.back}
            className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors"
          >
            <ArrowLeft size={26} strokeWidth={2} />
          </button>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{c.name}</h1>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
          <div className="max-w-2xl mx-auto pb-10">
            <div className="px-4 pt-2 flex flex-col items-center text-center">
              <div className="w-24 h-24 rounded-full bg-[var(--sf)] flex items-center justify-center text-[var(--text)]">
                <c.Icon size={52} />
              </div>
              <h2 className="mt-4 text-[24px] font-semibold tracking-tight text-[var(--text)]">{c.name}</h2>
              <p className="mt-2 text-[16px] leading-snug text-[var(--mu)] max-w-md">{tx['d_' + c.id] || tx.d_soon}</p>
              <button
                onClick={() => (isOn ? handleDisconnect(c) : handleConnect(c))}
                disabled={busy || (!isOn && !isLive)}
                className="mt-6 w-full max-w-md h-[54px] rounded-full bg-[var(--ac)] text-[var(--at)] text-[17px] font-semibold active:scale-[0.985] transition-transform disabled:opacity-60"
              >
                {isOn
                  ? (busy ? tx.disconnecting : tx.disconnect)
                  : isLive
                    ? (busy ? tx.opening : tx.connect)
                    : tx.soonTag}
              </button>
            </div>

            <div className="mx-3 mt-8">
              <div className="px-3 mb-2 text-[16px] font-medium text-[var(--mu)]">{tx.detailsTitle}</div>
              <div className="rounded-[28px] bg-[var(--sf)] px-5 py-4 flex flex-col gap-4">
                <div>
                  <div className="text-[14px] text-[var(--mu)]">{tx.statusLabel}</div>
                  <div className={cn('mt-0.5 flex items-center gap-1.5 text-[17px] font-medium', isOn ? 'text-[var(--text)]' : 'text-[var(--mu)]')}>
                    {isOn && <Check size={17} strokeWidth={2.5} />}
                    {isOn ? tx.statusOn : isLive ? tx.statusOff : tx.statusSoon}
                  </div>
                </div>
                <div>
                  <div className="text-[14px] text-[var(--mu)]">{tx.approvalLabel}</div>
                  <div className="mt-0.5 text-[16px] leading-snug text-[var(--text)]">{tx.approvalValue}</div>
                </div>
              </div>
            </div>

            {tools.length > 0 && (
              <div className="mx-3 mt-8">
                <div className="px-3 mb-3 text-[16px] font-medium text-[var(--mu)]">{tx.toolsTitle}</div>
                <div className="flex flex-wrap gap-2.5 px-1">
                  {shown.map((t) => (
                    <span key={t.name} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sf)] px-4 py-2.5 text-[15px] font-medium text-[var(--text)]">
                      {tx['t_' + t.name] || t.label}
                      {t.risky && (
                        <span className="inline-flex items-center gap-1 text-[12.5px] font-normal text-[var(--mu)]">
                          <Lock size={12} />
                          {tx.needsApproval}
                        </span>
                      )}
                    </span>
                  ))}
                  {tools.length > TOOLS_PREVIEW && (
                    <button
                      onClick={() => setShowAllTools((v) => !v)}
                      className="rounded-full bg-[var(--sf)] px-4 py-2.5 text-[15px] font-medium text-[var(--mu)] active:bg-[var(--ib)] transition-colors"
                    >
                      {showAllTools ? tx.showLess : tx.seeAll}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ───────── DAFTAR KONEKTOR (dipisah: Tersambung / Tersedia / Segera hadir) ─────────
  const q = query.trim().toLowerCase();
  const match = (c: Connector) =>
    (cat === 'all' || CATEGORY_OF[c.id] === cat) && (!q || c.name.toLowerCase().includes(q));
  const sections = (!ready ? [] : [
    { key: 'connectedSection', items: ALL.filter((c) => c.toolkit && connected[c.id] && match(c)) },
    { key: 'availableSection', items: ALL.filter((c) => live(c) && !connected[c.id] && match(c)) },
    { key: 'soonSection', items: ALL.filter((c) => !live(c) && match(c)) },
  ]).filter((s) => s.items.length > 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)]">
      <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
        <button
          onClick={goBack}
          aria-label={tx.back}
          className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors"
        >
          <ArrowLeft size={26} strokeWidth={2} />
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{tx.title}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
        <div className="max-w-2xl mx-auto pt-1 pb-10">
          <p className="px-4 text-[16px] leading-snug text-[var(--mu)]">{tx.desc}</p>

          <div className="mx-3 mt-4 h-[52px] rounded-full bg-[var(--sf)] focus-within:bg-[var(--ib)] transition-colors flex items-center gap-3 pl-4 pr-2">
            <Search size={20} className="text-[var(--mu)] flex-shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tx.search}
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="flex-1 min-w-0 bg-transparent outline-none text-[16px] text-[var(--text)] placeholder:text-[var(--mu)]"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label={tx.clear}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--mu)] active:bg-[var(--ib)] transition-colors flex-shrink-0"
              >
                <X size={18} />
              </button>
            )}
          </div>

          {/* Filter kategori */}
          <div className="mt-3 flex gap-2 overflow-x-auto px-3 pb-1" style={{ scrollbarWidth: 'none' }}>
            {['all', ...CATEGORY_KEYS].map((k) => (
              <button
                key={k}
                onClick={() => setCat(k)}
                className={cn(
                  'flex-shrink-0 rounded-full px-4 py-2 text-[14.5px] font-medium transition-colors',
                  cat === k ? 'bg-[var(--ac)] text-[var(--at)]' : 'bg-[var(--sf)] text-[var(--text)] active:bg-[var(--ib)]'
                )}
              >
                {tx['cat_' + k]}
              </button>
            ))}
          </div>

          {sections.map((section) => (
            <div key={section.key}>
              <div className="px-6 mt-6 mb-2 text-[16px] font-medium text-[var(--mu)]">{tx[section.key]}</div>
              <div className="mx-3 flex flex-col gap-[2px]">
                {section.items.map((c, i) => {
                  const on = !!connected[c.id];
                  const busy = busyId === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => handleTap(c)}
                      className={cn(ROW_BASE, blockRadius(i, section.items.length), !live(c) && 'opacity-60')}
                    >
                      <div className="w-8 h-8 flex items-center justify-center flex-shrink-0 text-[var(--text)]">
                        <c.Icon size={28} />
                      </div>
                      <span className="flex-1 min-w-0 text-[18px] font-medium truncate">{c.name}</span>
                      {on ? (
                        <span className="flex items-center gap-1.5 text-[15px] font-medium text-[var(--text)] flex-shrink-0">
                          <Check size={16} strokeWidth={2.5} />
                          {tx.connected}
                          <ChevronRight size={18} className="text-[var(--mu)] -mr-1" />
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-[15px] font-medium text-[var(--mu)] flex-shrink-0">
                          {busy ? tx.opening : live(c) ? tx.connect : tx.soonTag}
                          <ChevronRight size={18} className="text-[var(--mu)] -mr-1" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {ready && sections.length === 0 && (
            <div className="px-6 pt-20 flex flex-col items-center text-center gap-1">
              <span className="text-[18px] font-medium text-[var(--text)]">{tx.empty}</span>
              <span className="text-[15px] text-[var(--mu)]">{tx.emptyHint}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
