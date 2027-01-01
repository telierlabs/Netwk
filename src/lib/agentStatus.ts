// Simpan sebagai: src/lib/agentStatus.ts  (FILE BARU)
// Kalimat status untuk loading agent ("Mengecek email", "Membuat acara", ...) dan pencocokan aksi → app (toolkit).
// Aksi yang belum ada di tabel tetap dapat kalimat wajar lewat pola kata (LIST / SEARCH / CREATE / SEND ...).
import { auth } from './firebase';
import { AGENT_TOOLS } from './agent';
import { agentT } from './agentText';

type L = string;
const P: Record<string, [string, string]> = {
  // [Indonesia, English]
  GMAIL_FETCH_EMAILS: ['Mengecek email', 'Checking your email'],
  GMAIL_CREATE_EMAIL_DRAFT: ['Membuat draf email', 'Writing an email draft'],
  GMAIL_SEND_EMAIL: ['Mengirim email', 'Sending the email'],
  OUTLOOK_QUERY_EMAILS: ['Mengecek email', 'Checking your email'],
  OUTLOOK_GET_MESSAGE: ['Membuka email', 'Opening the email'],
  OUTLOOK_CREATE_DRAFT: ['Membuat draf email', 'Writing an email draft'],
  OUTLOOK_SEND_EMAIL: ['Mengirim email', 'Sending the email'],
  OUTLOOK_REPLY_EMAIL: ['Membalas email', 'Replying to the email'],
  OUTLOOK_FORWARD_MESSAGE: ['Meneruskan email', 'Forwarding the email'],
  OUTLOOK_DELETE_MESSAGE: ['Menghapus email', 'Deleting the email'],
  OUTLOOK_LIST_EVENTS: ['Memeriksa jadwal', 'Checking your schedule'],
  OUTLOOK_CALENDAR_CREATE_EVENT: ['Membuat acara', 'Creating the event'],
  OUTLOOK_UPDATE_CALENDAR_EVENT: ['Mengubah acara', 'Updating the event'],
  OUTLOOK_DELETE_CALENDAR_EVENT: ['Menghapus acara', 'Deleting the event'],
  OUTLOOK_LIST_USER_CONTACTS: ['Melihat kontak', 'Looking up contacts'],
  OUTLOOK_CREATE_CONTACT: ['Membuat kontak', 'Creating the contact'],
  GOOGLECALENDAR_EVENTS_LIST: ['Memeriksa jadwal', 'Checking your schedule'],
  GOOGLECALENDAR_FIND_EVENT: ['Mencari acara', 'Searching for events'],
  GOOGLECALENDAR_CREATE_EVENT: ['Membuat acara', 'Creating the event'],
  GOOGLEDRIVE_FIND_FILE: ['Mencari file', 'Searching your files'],
  GOOGLEDRIVE_LIST_FILES: ['Melihat file terbaru', 'Looking at recent files'],
  GOOGLEDRIVE_CREATE_FOLDER: ['Membuat folder', 'Creating the folder'],
  GOOGLEDRIVE_MOVE_FILE: ['Memindahkan file', 'Moving the file'],
  GOOGLEDRIVE_TRASH_FILE: ['Membuang file ke sampah', 'Moving the file to trash'],
  GOOGLEDOCS_SEARCH_DOCUMENTS: ['Mencari dokumen', 'Searching documents'],
  GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT: ['Membaca dokumen', 'Reading the document'],
  GOOGLEDOCS_CREATE_DOCUMENT: ['Membuat dokumen', 'Creating the document'],
  GOOGLESHEETS_GET_SHEET_NAMES: ['Melihat tab spreadsheet', 'Looking at the sheet tabs'],
  GOOGLESHEETS_VALUES_GET: ['Membaca isi spreadsheet', 'Reading the spreadsheet'],
  GOOGLESHEETS_CREATE_GOOGLE_SHEET1: ['Membuat spreadsheet', 'Creating the spreadsheet'],
  GOOGLESLIDES_PRESENTATIONS_GET: ['Membaca presentasi', 'Reading the presentation'],
  GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE: ['Menyalin template presentasi', 'Copying the presentation template'],
  GOOGLESLIDES_PRESENTATIONS_CREATE: ['Membuat presentasi', 'Creating the presentation'],
  GOOGLESLIDES_PRESENTATIONS_BATCH_UPDATE: ['Mengubah presentasi', 'Editing the presentation'],
  NOTION_SEARCH_NOTION_PAGE: ['Mencari halaman', 'Searching pages'],
  NOTION_FETCH_BLOCK_CONTENTS: ['Membaca halaman', 'Reading the page'],
  NOTION_CREATE_NOTION_PAGE: ['Membuat halaman', 'Creating the page'],
  CANVA_LIST_USER_DESIGNS: ['Melihat desain', 'Looking at your designs'],
  CANVA_POST_DESIGNS: ['Membuat desain', 'Creating the design'],
  CANVA_LIST_DESIGN_PAGES_WITH_PAGINATION: ['Melihat halaman desain', 'Looking at the design pages'],
  CANVA_LIST_FOLDER_ITEMS_BY_TYPE_WITH_SORTING: ['Membuka folder', 'Opening the folder'],
  CANVA_ACCESS_USER_SPECIFIC_BRAND_TEMPLATES_LIST: ['Melihat brand template', 'Looking at brand templates'],
  CANVA_CREATE_DESIGN_RESIZE_JOB: ['Mengubah ukuran desain', 'Resizing the design'],
  CANVA_CREATE_URL_ASSET_UPLOAD_JOB: ['Mengunggah aset', 'Uploading the asset'],
  SLACK_FIND_CHANNELS: ['Mencari channel', 'Finding channels'],
  SLACK_FETCH_CONVERSATION_HISTORY: ['Membaca pesan channel', 'Reading channel messages'],
  SLACK_SEND_MESSAGE: ['Mengirim pesan', 'Sending the message'],
  YOUTUBE_LIST_CHANNEL_VIDEOS: ['Melihat daftar video', 'Looking at the videos'],
  YOUTUBE_LIST_COMMENT_THREADS2: ['Membaca komentar', 'Reading comments'],
  YOUTUBE_CREATE_COMMENT_REPLY: ['Membalas komentar', 'Replying to the comment'],
  YOUTUBE_LIST_USER_PLAYLISTS: ['Melihat playlist', 'Looking at playlists'],
  YOUTUBE_GET_CHANNEL_STATISTICS: ['Melihat statistik channel', 'Checking channel stats'],
  YOUTUBE_QUERY_ANALYTICS: ['Membaca analytics channel', 'Reading channel analytics'],
  INSTAGRAM_GET_IG_USER_MEDIA: ['Melihat postingan', 'Looking at your posts'],
  INSTAGRAM_GET_IG_MEDIA_COMMENTS: ['Membaca komentar', 'Reading comments'],
  INSTAGRAM_GET_IG_MEDIA_INSIGHTS: ['Melihat statistik postingan', 'Checking post insights'],
  INSTAGRAM_LIST_ALL_CONVERSATIONS: ['Melihat DM', 'Looking at your DMs'],
  INSTAGRAM_LIST_ALL_MESSAGES: ['Membaca DM', 'Reading the DMs'],
  INSTAGRAM_SEND_TEXT_MESSAGE: ['Mengirim DM', 'Sending the DM'],
  TIKTOK_LIST_VIDEOS: ['Melihat daftar video', 'Looking at the videos'],
  TIKTOK_GET_USER_STATS: ['Melihat statistik akun', 'Checking account stats'],
  TIKTOK_GET_USER_PROFILE: ['Melihat profil', 'Looking at the profile'],
  WHATSAPP_GET_MESSAGE_TEMPLATES: ['Melihat template pesan', 'Looking at message templates'],
  WHATSAPP_SEND_MESSAGE: ['Mengirim pesan', 'Sending the message'],
  EXCEL_LIST_WORKSHEETS: ['Melihat worksheet', 'Looking at worksheets'],
  EXCEL_GET_RANGE: ['Membaca isi Excel', 'Reading the workbook'],
  MICROSOFT_WORD_READ_DOCX: ['Membaca dokumen', 'Reading the document'],
  MICROSOFT_WORD_CREATE_DOCX: ['Membuat dokumen', 'Creating the document'],
  MICROSOFT_POWERPOINT_COPY_PRESENTATION: ['Menyalin presentasi', 'Copying the presentation'],
  VERCEL_LIST_PROJECTS: ['Melihat project', 'Looking at projects'],
  VERCEL_LIST_DEPLOYMENTS: ['Melihat deployment', 'Looking at deployments'],
  VERCEL_CREATE_A_NEW_DEPLOYMENT: ['Menjalankan deployment', 'Starting a deployment'],
  FIGMA_DISCOVER_FIGMA_RESOURCES: ['Membaca link Figma', 'Reading the Figma link'],
  FIGMA_GET_FILE_METADATA: ['Melihat info file', 'Looking at the file info'],
  FIGMA_GET_COMMENTS_IN_A_FILE: ['Membaca komentar', 'Reading comments'],
  FIGMA_ADD_A_COMMENT_TO_A_FILE: ['Menambah komentar', 'Adding a comment'],
  DISCORD_LIST_MY_GUILDS: ['Melihat daftar server', 'Looking at your servers'],
  REDDIT_SEARCH_ACROSS_SUBREDDITS: ['Mencari di Reddit', 'Searching Reddit'],
  REDDIT_RETRIEVE_REDDIT_POST: ['Membaca postingan', 'Reading the post'],
  REDDIT_CREATE_REDDIT_POST: ['Membuat postingan', 'Creating the post'],
  GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: ['Melihat daftar repository', 'Looking at your repositories'],
  GITHUB_GET_A_REPOSITORY: ['Melihat info repository', 'Looking at the repository'],
  GITHUB_GET_REPOSITORY_CONTENT: ['Membaca file repository', 'Reading the repository file'],
  GITHUB_LIST_REPOSITORY_ISSUES: ['Melihat daftar issue', 'Looking at issues'],
  GITHUB_LIST_PULL_REQUESTS: ['Melihat daftar pull request', 'Looking at pull requests'],
  GITHUB_GET_A_PULL_REQUEST: ['Melihat detail pull request', 'Looking at the pull request'],
  GITHUB_LIST_PULL_REQUESTS_FILES: ['Melihat file pull request', 'Looking at the pull request files'],
  GITHUB_LIST_COMMITS: ['Melihat daftar commit', 'Looking at commits'],
  GITHUB_LIST_BRANCHES: ['Melihat daftar branch', 'Looking at branches'],
  GITHUB_LIST_CHECK_RUNS_FOR_A_REF: ['Mengecek status CI', 'Checking CI status'],
  GITHUB_SEARCH_CODE: ['Mencari kode', 'Searching code'],
  GITHUB_CREATE_AN_ISSUE: ['Membuat issue', 'Creating the issue'],
  GITHUB_CREATE_AN_ISSUE_COMMENT: ['Menulis komentar', 'Writing the comment'],
  GITHUB_CREATE_A_PULL_REQUEST: ['Membuat pull request', 'Creating the pull request'],
  GITHUB_MERGE_A_PULL_REQUEST: ['Menggabungkan pull request', 'Merging the pull request'],
  GITHUB_CREATE_A_REFERENCE: ['Membuat branch', 'Creating the branch'],
};

export const TOOLKITS = ['github', 'gmail', 'googledrive', 'googledocs', 'googlesheets', 'googlecalendar', 'notion', 'canva', 'googleslides', 'slack', 'outlook', 'youtube', 'instagram', 'tiktok', 'whatsapp', 'excel', 'microsoft_word', 'microsoft_powerpoint', 'vercel', 'netlify', 'figma', 'discord', 'reddit'];

/** Bahasa aktif (sama dengan cara agent.ts membacanya). */
export function agentLang(): L {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      const raw = localStorage.getItem(`cylen_profile_${uid}`);
      { const l = raw && JSON.parse(raw)?.lang; if (l && typeof l === 'string') return l; }
    }
  } catch { /* abaikan */ }
  return 'id';
}

/** Aksi → app (toolkit). Dari daftar AGENT_TOOLS, kalau tidak ada dicocokkan lewat awalan nama aksi. */
export function toolkitOf(tool: string): string {
  const hit = AGENT_TOOLS.find(t => t.name === tool);
  if (hit) return hit.toolkit === 'netlify_mcp' ? 'netlify' : hit.toolkit;
  const low = tool.toLowerCase();
  const found = [...TOOLKITS].sort((a, b) => b.length - a.length).find(k => low.startsWith(k + '_') || low.startsWith(k.replace(/_/g, '')));
  return found || '';
}

const APP_NAME: Record<string, string> = {
  github: 'GitHub', gmail: 'Gmail', googledrive: 'Google Drive', googledocs: 'Google Docs', googlesheets: 'Google Sheets', googlecalendar: 'Google Calendar',
  notion: 'Notion', canva: 'Canva', googleslides: 'Google Slides', slack: 'Slack', outlook: 'Outlook', youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok',
  whatsapp: 'WhatsApp', excel: 'Excel', microsoft_word: 'Word', microsoft_powerpoint: 'PowerPoint', vercel: 'Vercel', netlify: 'Netlify', figma: 'Figma', discord: 'Discord', reddit: 'Reddit',
};
export const appName = (toolkit: string) => APP_NAME[toolkit] || '';

/** Kalimat status satu aksi, mis. "Mengecek email". */
export function agentStatusLine(tool: string, lang: L = agentLang()): string {
  const hit = P[tool];
  const id = lang === 'id';
  if (hit) return id ? hit[0] : agentT(lang, hit[1]);
  const app = appName(toolkitOf(tool)) || (id ? 'aplikasinya' : agentT(lang, 'the app'));
  const t = tool.toUpperCase();
  const has = (...w: string[]) => w.some(x => new RegExp(`(^|_)${x}(_|$)`).test(t));
  const line = (idText: string, en: string) => (id ? idText : agentT(lang, en)).replace('{app}', app);
  if (has('SEND', 'POST_MESSAGE')) return line('Mengirim lewat {app}', 'Sending through {app}');
  if (has('DELETE', 'TRASH', 'REMOVE')) return line('Menghapus di {app}', 'Deleting in {app}');
  if (has('CREATE', 'ADD', 'POST', 'UPLOAD')) return line('Membuat sesuatu di {app}', 'Creating in {app}');
  if (has('UPDATE', 'EDIT', 'MOVE', 'REPLY', 'FORWARD', 'RESIZE', 'RATE')) return line('Mengubah di {app}', 'Updating in {app}');
  if (has('SEARCH', 'FIND', 'QUERY')) return line('Mencari di {app}', 'Searching in {app}');
  return line('Mengambil data dari {app}', 'Getting data from {app}');
}

export const AGENT_TXT = {
  id: { approve: 'Menunggu izinmu', write: 'Menyusun jawaban', think: 'Memahami permintaan', done: 'Aksi selesai', failed: 'Aksi gagal', cancelled: 'Dibatalkan', tap: 'Ketuk untuk melihat alur' },
  en: { approve: 'Waiting for your approval', write: 'Writing the answer', think: 'Understanding the request', done: 'Action done', failed: 'Action failed', cancelled: 'Cancelled', tap: 'Tap to see the flow' },
} as const;

/** Teks loading agen sesuai bahasa UI. */
export function agentTxt(lang: string) {
  if (lang === 'id') return AGENT_TXT.id;
  const e = AGENT_TXT.en;
  return {
    approve: agentT(lang, e.approve), write: agentT(lang, e.write), think: agentT(lang, e.think), done: agentT(lang, e.done),
    failed: agentT(lang, e.failed), cancelled: agentT(lang, e.cancelled), tap: agentT(lang, e.tap),
  };
}
