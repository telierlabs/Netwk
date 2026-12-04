// Simpan sebagai: api/agent.ts
// Satu fungsi, empat mode (supaya jumlah fungsi Vercel tidak bertambah):
//  - "connect": bikin link login OAuth (GitHub / Gmail / Drive) untuk user yang sedang login
//  - "status" : app mana saja yang sudah tersambung
//  - "disconnect": putuskan sambungan satu app milik user itu
//  - "tool"   : jalankan SATU aksi pakai akun milik user itu. Aksi berisiko wajib confirmed: true
//
// Env di Vercel: COMPOSIO_API_KEY, COMPOSIO_AUTH_GITHUB, COMPOSIO_AUTH_GMAIL,
// COMPOSIO_AUTH_GOOGLEDRIVE, COMPOSIO_AUTH_GOOGLEDOCS, COMPOSIO_AUTH_GOOGLESHEETS,
// COMPOSIO_AUTH_GOOGLECALENDAR, COMPOSIO_AUTH_NOTION, COMPOSIO_AUTH_CANVA,
// COMPOSIO_AUTH_GOOGLESLIDES, COMPOSIO_AUTH_SLACK, COMPOSIO_AUTH_OUTLOOK, COMPOSIO_AUTH_YOUTUBE,
// COMPOSIO_AUTH_INSTAGRAM, COMPOSIO_AUTH_TIKTOK, COMPOSIO_AUTH_WHATSAPP,
// COMPOSIO_AUTH_EXCEL, COMPOSIO_AUTH_MICROSOFT_WORD, COMPOSIO_AUTH_MICROSOFT_POWERPOINT, COMPOSIO_AUTH_VERCEL,
// COMPOSIO_AUTH_NETLIFY, COMPOSIO_AUTH_FIGMA, COMPOSIO_AUTH_DISCORD, COMPOSIO_AUTH_REDDIT,
// APP_URL, FIREBASE_SERVICE_ACCOUNT (sudah ada)
// Env yang belum diisi = konektor itu tampil "Segera" di aplikasi. Begitu diisi + redeploy, otomatis jadi "Hubungkan".
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { Composio } from '@composio/core';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
}
const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY! });

const AUTH_CONFIGS: Record<string, string | undefined> = {
  github: process.env.COMPOSIO_AUTH_GITHUB,
  gmail: process.env.COMPOSIO_AUTH_GMAIL,
  googledrive: process.env.COMPOSIO_AUTH_GOOGLEDRIVE,
  googledocs: process.env.COMPOSIO_AUTH_GOOGLEDOCS,
  googlesheets: process.env.COMPOSIO_AUTH_GOOGLESHEETS,
  googlecalendar: process.env.COMPOSIO_AUTH_GOOGLECALENDAR,
  notion: process.env.COMPOSIO_AUTH_NOTION,
  canva: process.env.COMPOSIO_AUTH_CANVA,
  googleslides: process.env.COMPOSIO_AUTH_GOOGLESLIDES,
  slack: process.env.COMPOSIO_AUTH_SLACK,
  outlook: process.env.COMPOSIO_AUTH_OUTLOOK,
  youtube: process.env.COMPOSIO_AUTH_YOUTUBE,
  instagram: process.env.COMPOSIO_AUTH_INSTAGRAM,
  tiktok: process.env.COMPOSIO_AUTH_TIKTOK,
  whatsapp: process.env.COMPOSIO_AUTH_WHATSAPP,
  excel: process.env.COMPOSIO_AUTH_EXCEL,
  microsoft_word: process.env.COMPOSIO_AUTH_MICROSOFT_WORD,
  microsoft_powerpoint: process.env.COMPOSIO_AUTH_MICROSOFT_POWERPOINT,
  vercel: process.env.COMPOSIO_AUTH_VERCEL,
  netlify_mcp: process.env.COMPOSIO_AUTH_NETLIFY,
  figma: process.env.COMPOSIO_AUTH_FIGMA,
  discord: process.env.COMPOSIO_AUTH_DISCORD,
  reddit: process.env.COMPOSIO_AUTH_REDDIT,
};

// Daftar aksi yang boleh dijalankan. risky = wajib persetujuan user (confirmed: true).
// Cek nama (slug) persisnya di dashboard Composio > Toolkits, lalu tambah di sini kalau mau aksi lain.
const TOOLS: Record<string, { risky: boolean }> = {
  GMAIL_FETCH_EMAILS: { risky: false },
  GMAIL_CREATE_EMAIL_DRAFT: { risky: false },
  GMAIL_SEND_EMAIL: { risky: true },
  GITHUB_GET_A_REPOSITORY: { risky: false },
  GITHUB_LIST_REPOSITORY_ISSUES: { risky: false },
  GITHUB_LIST_PULL_REQUESTS: { risky: false },
  GITHUB_CREATE_AN_ISSUE: { risky: true },
  GOOGLEDOCS_SEARCH_DOCUMENTS: { risky: false },
  GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT: { risky: false },
  GOOGLEDOCS_CREATE_DOCUMENT: { risky: true },
  GOOGLESHEETS_GET_SHEET_NAMES: { risky: false },
  GOOGLESHEETS_VALUES_GET: { risky: false },
  GOOGLESHEETS_CREATE_GOOGLE_SHEET1: { risky: true },
  GOOGLECALENDAR_EVENTS_LIST: { risky: false },
  GOOGLECALENDAR_FIND_EVENT: { risky: false },
  GOOGLECALENDAR_CREATE_EVENT: { risky: true },
  NOTION_SEARCH_NOTION_PAGE: { risky: false },
  NOTION_FETCH_BLOCK_CONTENTS: { risky: false },
  NOTION_CREATE_NOTION_PAGE: { risky: true },
  CANVA_LIST_USER_DESIGNS: { risky: false },
  CANVA_POST_DESIGNS: { risky: true },
  CANVA_LIST_DESIGN_PAGES_WITH_PAGINATION: { risky: false },
  CANVA_LIST_FOLDER_ITEMS_BY_TYPE_WITH_SORTING: { risky: false },
  CANVA_ACCESS_USER_SPECIFIC_BRAND_TEMPLATES_LIST: { risky: false },
  CANVA_CREATE_DESIGN_RESIZE_JOB: { risky: true },
  CANVA_CREATE_URL_ASSET_UPLOAD_JOB: { risky: true },
  GOOGLESLIDES_PRESENTATIONS_GET: { risky: false },
  GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE: { risky: true },
  SLACK_FIND_CHANNELS: { risky: false },
  SLACK_FETCH_CONVERSATION_HISTORY: { risky: false },
  SLACK_SEND_MESSAGE: { risky: true },
  OUTLOOK_QUERY_EMAILS: { risky: false },
  OUTLOOK_GET_MESSAGE: { risky: false },
  OUTLOOK_CREATE_DRAFT: { risky: false },
  OUTLOOK_SEND_EMAIL: { risky: true },
  // ── BARU (izin Outlook: Calendars + Contacts) ──
  OUTLOOK_LIST_EVENTS: { risky: false },
  OUTLOOK_CALENDAR_CREATE_EVENT: { risky: true },
  OUTLOOK_LIST_USER_CONTACTS: { risky: false },
  YOUTUBE_LIST_CHANNEL_VIDEOS: { risky: false },
  YOUTUBE_LIST_COMMENT_THREADS2: { risky: false },
  YOUTUBE_CREATE_COMMENT_REPLY: { risky: true },
  INSTAGRAM_GET_IG_USER_MEDIA: { risky: false },
  INSTAGRAM_GET_IG_MEDIA_COMMENTS: { risky: false },
  INSTAGRAM_GET_IG_MEDIA_INSIGHTS: { risky: false },
  // ── BARU (izin Instagram: manage_comments + content_publish) ──
  TIKTOK_LIST_VIDEOS: { risky: false },
  TIKTOK_GET_USER_STATS: { risky: false },
  TIKTOK_GET_USER_PROFILE: { risky: false },
  WHATSAPP_GET_MESSAGE_TEMPLATES: { risky: false },
  WHATSAPP_SEND_MESSAGE: { risky: true },
  EXCEL_LIST_WORKSHEETS: { risky: false },
  EXCEL_GET_RANGE: { risky: false },
  MICROSOFT_WORD_READ_DOCX: { risky: false },
  MICROSOFT_WORD_CREATE_DOCX: { risky: true },
  MICROSOFT_POWERPOINT_COPY_PRESENTATION: { risky: true },
  VERCEL_LIST_PROJECTS: { risky: false },
  VERCEL_LIST_DEPLOYMENTS: { risky: false },
  VERCEL_CREATE_A_NEW_DEPLOYMENT: { risky: true },
  FIGMA_DISCOVER_FIGMA_RESOURCES: { risky: false },
  FIGMA_GET_FILE_METADATA: { risky: false },
  FIGMA_GET_COMMENTS_IN_A_FILE: { risky: false },
  FIGMA_ADD_A_COMMENT_TO_A_FILE: { risky: true },
  DISCORD_LIST_MY_GUILDS: { risky: false },
  // ── BARU (izin Discord: guilds.members.read) ──
  DISCORD_GET_MY_GUILD_MEMBER: { risky: false },
  DISCORD_GET_OPENID_CONNECT_USERINFO: { risky: false },
  // ── BARU (izin Reddit: submit/send) ──
  REDDIT_CREATE_REDDIT_POST: { risky: true },
  REDDIT_POST_REDDIT_COMMENT: { risky: true },
  GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: { risky: false },
  GITHUB_GET_REPOSITORY_CONTENT: { risky: false },
  GITHUB_LIST_COMMITS: { risky: false },
  GITHUB_GET_A_PULL_REQUEST: { risky: false },
  GITHUB_LIST_PULL_REQUESTS_FILES: { risky: false },
  GITHUB_SEARCH_CODE: { risky: false },
  GITHUB_LIST_BRANCHES: { risky: false },
  GITHUB_LIST_CHECK_RUNS_FOR_A_REF: { risky: false },
  GITHUB_CREATE_AN_ISSUE_COMMENT: { risky: true },
  GITHUB_CREATE_A_PULL_REQUEST: { risky: true },
  GITHUB_MERGE_A_PULL_REQUEST: { risky: true },
  GITHUB_CREATE_A_REFERENCE: { risky: true },
  // ── BARU: aksi untuk izin yang tadinya nganggur ──
  YOUTUBE_MULTIPART_UPLOAD_VIDEO: { risky: true },
  YOUTUBE_UPDATE_VIDEO: { risky: true },
  YOUTUBE_LIST_USER_PLAYLISTS: { risky: false },
  YOUTUBE_CREATE_PLAYLIST: { risky: true },
  YOUTUBE_GET_CHANNEL_STATISTICS: { risky: false },
  INSTAGRAM_LIST_ALL_CONVERSATIONS: { risky: false },
  INSTAGRAM_LIST_ALL_MESSAGES: { risky: false },
  INSTAGRAM_SEND_TEXT_MESSAGE: { risky: true },
  INSTAGRAM_GET_USER_INFO: { risky: false },
  REDDIT_EDIT_REDDIT_COMMENT_OR_POST: { risky: true },
  REDDIT_DELETE_REDDIT_POST: { risky: true },
  REDDIT_GET_USER_FLAIR: { risky: false },
  DISCORD_GET_MY_USER: { risky: false },
  DISCORD_LIST_MY_CONNECTIONS: { risky: false },
  OUTLOOK_REPLY_EMAIL: { risky: true },
  OUTLOOK_FORWARD_MESSAGE: { risky: true },
  OUTLOOK_DELETE_MESSAGE: { risky: true },
  OUTLOOK_UPDATE_CALENDAR_EVENT: { risky: true },
  OUTLOOK_DELETE_CALENDAR_EVENT: { risky: true },
  OUTLOOK_CREATE_CONTACT: { risky: true },
  OUTLOOK_GET_MAILBOX_SETTINGS: { risky: false },
  EXCEL_UPDATE_RANGE: { risky: true },
  EXCEL_ADD_WORKSHEET: { risky: true },
  EXCEL_CREATE_WORKBOOK: { risky: true },
  WHATSAPP_SEND_TEMPLATE_MESSAGE: { risky: true },
  WHATSAPP_CREATE_MESSAGE_TEMPLATE: { risky: true },
  WHATSAPP_GET_PHONE_NUMBERS: { risky: false },
  WHATSAPP_GET_BUSINESS_PROFILE: { risky: false },
  GOOGLEDRIVE_CREATE_FOLDER: { risky: true },
  GOOGLEDRIVE_MOVE_FILE: { risky: true },
  GOOGLEDRIVE_TRASH_FILE: { risky: true },
  GOOGLESLIDES_PRESENTATIONS_CREATE: { risky: true },
  GOOGLESLIDES_PRESENTATIONS_BATCH_UPDATE: { risky: true },
  YOUTUBE_POST_COMMENT: { risky: true },
  YOUTUBE_DELETE_VIDEO: { risky: true },
  YOUTUBE_DELETE_COMMENT: { risky: true },
  YOUTUBE_MARK_COMMENT_AS_SPAM: { risky: true },
  YOUTUBE_ADD_VIDEO_TO_PLAYLIST: { risky: true },
  YOUTUBE_DELETE_PLAYLIST: { risky: true },
  YOUTUBE_RATE_VIDEO: { risky: true },
  YOUTUBE_QUERY_ANALYTICS: { risky: false },
  YOUTUBE_GET_VIDEO_DETAILS_BATCH: { risky: false },
  YOUTUBE_GET_CHANNEL_ACTIVITIES: { risky: false },
  YOUTUBE_GET_CHANNEL_ID_BY_HANDLE: { risky: false },
  YOUTUBE_LIST_CAPTION_TRACK: { risky: false },
  WHATSAPP_EDIT_MESSAGE_TEMPLATE: { risky: true },
  WHATSAPP_DELETE_MESSAGE_TEMPLATE: { risky: true },
  WHATSAPP_GET_BUSINESS_PORTFOLIO: { risky: false },
  WHATSAPP_GET_BUSINESS_ACCOUNT_DETAILS: { risky: false },
  WHATSAPP_GET_ACTIVITIES: { risky: false },
  WHATSAPP_CREATE_QR_CODE: { risky: true },
  REDDIT_VOTE_ON_CONTENT: { risky: true },
  REDDIT_SEARCH_ACROSS_SUBREDDITS: { risky: false },
  REDDIT_RETRIEVE_REDDIT_POST: { risky: false },
  REDDIT_RETRIEVE_POST_COMMENTS: { risky: false },
  REDDIT_DELETE_REDDIT_COMMENT: { risky: true },
  REDDIT_GET_REDDIT_USER_ABOUT: { risky: false },
  REDDIT_LIST_SUBREDDIT_POST_FLAIRS: { risky: false },
  GOOGLEDRIVE_FIND_FILE: { risky: false },
  GOOGLEDRIVE_COPY_FILE_ADVANCED: { risky: true },
  INSTAGRAM_POST_IG_COMMENT_REPLIES: { risky: true },
  INSTAGRAM_POST_IG_USER_MEDIA: { risky: false },
  INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH: { risky: true },
  INSTAGRAM_POST_IG_MEDIA_COMMENTS: { risky: true },
  INSTAGRAM_DELETE_COMMENT: { risky: true },
  INSTAGRAM_SEND_IMAGE: { risky: true },
  INSTAGRAM_GET_USER_INSIGHTS: { risky: false },
  GITHUB_LIST_REPOSITORY_WORKFLOWS: { risky: false },
  GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT: { risky: true },
  GITHUB_CANCEL_A_WORKFLOW_RUN: { risky: true },
  GITHUB_LIST_JOBS_FOR_A_WORKFLOW_RUN: { risky: false },
  GITHUB_LIST_DEPLOYMENTS: { risky: false },
  GITHUB_LIST_NOTIFICATIONS_FOR_THE_AUTHENTICATED_USER: { risky: false },
  GITHUB_MARK_NOTIFICATIONS_AS_READ: { risky: true },
  GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS: { risky: false },
  CANVA_POST_DESIGNS_DESIGNID_COMMENTS: { risky: true },
  CANVA_FETCH_CURRENT_USER_DETAILS: { risky: false },
  CANVA_FETCH_DESIGN_METADATA_AND_ACCESS_INFORMATION: { risky: false },
  CANVA_GET_DESIGNS_DESIGNID_EXPORT_FORMATS: { risky: false },
  CANVA_CREATE_CANVA_DESIGN_EXPORT_JOB: { risky: false },
  CANVA_GET_DESIGNS_DESIGNID_COMMENTS_THREADID: { risky: false },
  CANVA_GET_DESIGN_COMMENT_REPLIES: { risky: false },
  CANVA_DELETE_ASSET_BY_ID: { risky: true },
  CANVA_MOVE_ITEM_TO_SPECIFIED_FOLDER: { risky: true },
  GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID: { risky: false },
  GMAIL_FETCH_MESSAGE_BY_THREAD_ID: { risky: false },
  GMAIL_LIST_THREADS: { risky: false },
  GMAIL_LIST_LABELS: { risky: false },
  GMAIL_LIST_DRAFTS: { risky: false },
  GMAIL_GET_DRAFT: { risky: false },
  GMAIL_GET_ATTACHMENT: { risky: false },
  GMAIL_GET_CONTACTS: { risky: false },
  GMAIL_SEARCH_PEOPLE: { risky: false },
  GMAIL_LIST_FILTERS: { risky: false },
  GMAIL_SEND_DRAFT: { risky: true },
  GMAIL_REPLY_TO_THREAD: { risky: true },
  GMAIL_FORWARD_MESSAGE: { risky: true },
  GMAIL_ADD_LABEL_TO_EMAIL: { risky: true },
  GMAIL_CREATE_LABEL: { risky: true },
  GMAIL_CREATE_FILTER: { risky: true },
  GMAIL_MOVE_TO_TRASH: { risky: true },
  GMAIL_MOVE_THREAD_TO_TRASH: { risky: true },
  GMAIL_DELETE_MESSAGE: { risky: true },
  GMAIL_DELETE_DRAFT: { risky: true },
  CANVA_POST_FOLDERS: { risky: true },
  CANVA_RETRIEVE_FOLDER_DETAILS_BY_ID: { risky: false },
  CANVA_UPDATE_FOLDER_DETAILS_BY_ID: { risky: true },
  CANVA_REMOVE_FOLDER_AND_MOVE_CONTENTS_TO_TRASH: { risky: true },
  GITHUB_LIST_GISTS_FOR_THE_AUTHENTICATED_USER: { risky: false },
  GITHUB_GET_GIST: { risky: false },
  GITHUB_CREATE_A_GIST: { risky: true },
  GITHUB_UPDATE_A_GIST: { risky: true },
  GITHUB_DELETE_GIST: { risky: true },
  GITHUB_LIST_GIST_COMMENTS: { risky: false },
  GITHUB_CREATE_A_GIST_COMMENT: { risky: true },
  GITHUB_STAR_A_GIST: { risky: true },
  GITHUB_LIST_USER_PROJECTS: { risky: false },
  GITHUB_PROJECTS_LIST_FOR_ORG: { risky: false },
  GITHUB_PROJECTS_GET_FOR_ORG: { risky: false },
  GITHUB_CREATE_A_USER_PROJECT: { risky: true },
  GITHUB_CREATE_DRAFT_ITEM_FOR_USER_PROJECT: { risky: true },
  GITHUB_CREATE_A_CODESPACE_IN_A_REPOSITORY: { risky: true },
  GITHUB_CREATE_A_CODESPACE_FROM_A_PULL_REQUEST: { risky: true },
  GITHUB_CREATE_REPOSITORY: { risky: true },
  GITHUB_LIST_CODESPACES_FOR_THE_AUTHENTICATED_USER: { risky: false },
  GITHUB_LIST_REPO_CODESPACES: { risky: false },
  GITHUB_LIST_AVAILABLE_MACHINE_TYPES_FOR_A_REPOSITORY: { risky: false },
};

// ── Rapikan hasil aksi sebelum dikirim ke browser / AI ──
// Masalah lama: JSON mentah penuh \r\n\t, teks email utuh, dan dipotong di tengah (jadi JSON rusak).
// Sekarang: spasi dirapatkan, teks panjang dipotong per-field, jumlah item dibatasi, dan hasilnya SELALU JSON utuh.
const LONG_TEXT_KEYS = /^(messageText|body|content|text|snippet|description|plaintext|preview)$/i;
function squeeze(v: any, strMax: number, longMax: number, arrMax: number, key = '', depth = 0): any {
  if (typeof v === 'string') {
    const s = v.replace(/[\r\n\t ]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const max = LONG_TEXT_KEYS.test(key) ? longMax : strMax;
    return s.length > max ? s.slice(0, max) + '…' : s;
  }
  if (Array.isArray(v)) {
    if (v.length === 0) return undefined; // array kosong (mis. attachmentList: []) dibuang
    return v.slice(0, arrMax).map((x) => squeeze(x, strMax, longMax, arrMax, key, depth + 1));
  }
  if (v && typeof v === 'object') {
    if (depth > 6) return undefined;
    const out: any = {};
    for (const [k, val] of Object.entries(v)) {
      const sv = squeeze(val, strMax, longMax, arrMax, k, depth + 1);
      if (sv !== undefined && sv !== null && sv !== '') out[k] = sv;
    }
    return out;
  }
  return v;
}
function compactResult(result: any): string {
  // makin ketat sampai muat ±6000 karakter
  const steps: [number, number, number][] = [[300, 500, 15], [200, 300, 10], [120, 180, 8], [80, 100, 5]];
  let last = '';
  for (const [s, l, a] of steps) {
    try { last = JSON.stringify(squeeze(result, s, l, a)); } catch { last = JSON.stringify({ note: 'hasil tidak bisa dibaca' }); }
    if (last.length <= 6000) return last;
  }
  return JSON.stringify({ note: 'hasil terlalu besar, sebagian dibuang', preview: last.slice(0, 1500) });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method-not-allowed' });

  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'no-token' });

  let uid = '';
  try {
    uid = (await getAuth().verifyIdToken(token)).uid;
  } catch {
    return res.status(401).json({ error: 'bad-token' });
  }

  const mode = String(body?.mode || '');
  try {
    // ── Link login OAuth ──
    if (mode === 'connect') {
      const toolkit = String(body?.toolkit || '');
      const authConfigId = AUTH_CONFIGS[toolkit];
      if (!authConfigId) return res.status(400).json({ error: 'toolkit-unknown' });
      const conn: any = await composio.connectedAccounts.link(uid, authConfigId, {
        callbackUrl: `${process.env.APP_URL || ''}/?connected=${toolkit}`,
      });
      return res.status(200).json({ redirectUrl: conn.redirectUrl });
    }

    // ── App yang sudah tersambung ──
    if (mode === 'status') {
      const list: any = await composio.connectedAccounts.list({ userIds: [uid], statuses: ['ACTIVE'] });
      const items: any[] = list?.items ?? (Array.isArray(list) ? list : []);
      const connected: Record<string, boolean> = {};
      items.forEach((a) => {
        const slug = String(a?.toolkit?.slug || '').toLowerCase();
        if (slug) connected[slug] = true;
      });
      // available = app yang ID Composio-nya sudah dipasang di env Vercel. Yang belum, tampil "Segera" di aplikasi.
      const available: Record<string, boolean> = {};
      Object.keys(AUTH_CONFIGS).forEach((k) => { if (AUTH_CONFIGS[k]) available[k] = true; });
      return res.status(200).json({ connected, available });
    }

    // ── Putuskan sambungan satu app ──
    if (mode === 'disconnect') {
      const toolkit = String(body?.toolkit || '');
      if (!AUTH_CONFIGS[toolkit]) return res.status(400).json({ error: 'toolkit-unknown' });
      const list: any = await composio.connectedAccounts.list({ userIds: [uid] });
      const items: any[] = list?.items ?? (Array.isArray(list) ? list : []);
      const mine = items.filter((a) => String(a?.toolkit?.slug || '').toLowerCase() === toolkit);
      for (const a of mine) await composio.connectedAccounts.delete(a.id);
      return res.status(200).json({ ok: true, removed: mine.length });
    }

    // ── Jalankan satu aksi ──
    if (mode === 'tool') {
      const tool = String(body?.tool || '');
      const def = TOOLS[tool];
      if (!def) return res.status(400).json({ error: 'tool-unknown' });
      if (def.risky && body?.confirmed !== true) return res.status(403).json({ error: 'needs-confirmation' });
      const args = body?.args && typeof body.args === 'object' ? body.args : {};
      // Composio mewajibkan versi toolkit saat eksekusi manual. Flag ini memakai versi terbaru.
      // (Nanti untuk produksi: kunci versinya lewat env COMPOSIO_TOOLKIT_VERSION_GITHUB / _GMAIL, flag ini tinggal dihapus.)
      const result: any = await composio.tools.execute(tool, { userId: uid, arguments: args, dangerouslySkipVersionCheck: true });
      return res.status(200).json({ ok: true, result: compactResult(result) });
    }

    return res.status(400).json({ error: 'bad-mode' });
  } catch (e: any) {
    console.error(`agent (${mode}) gagal untuk`, uid, e);
    return res.status(500).json({ error: String(e?.message || 'failed').slice(0, 200) });
  }
}
