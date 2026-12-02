// Simpan sebagai: src/lib/agent.ts  (GANTI isi file lama)
// Sisi browser untuk fitur Agent: sambung / putuskan app, cek status, jalankan aksi, dan format perintah buat AI.
import { auth } from './firebase';

export type AgentToolkit = 'github' | 'gmail' | 'googledrive' | 'googledocs' | 'googlesheets' | 'googlecalendar' | 'notion' | 'canva' | 'googleslides' | 'slack' | 'outlook' | 'youtube' | 'instagram' | 'tiktok' | 'whatsapp' | 'excel' | 'microsoft_word' | 'microsoft_powerpoint' | 'vercel' | 'netlify_mcp' | 'figma' | 'discord' | 'reddit';

export interface AgentToolDef {
  name: string;
  toolkit: AgentToolkit;
  label: string;  // nama singkat yang ditampilkan ke user di halaman Konektor
  risky: boolean; // true = wajib persetujuan user dulu
  desc: string;
}

// Harus sama dengan daftar TOOLS di api/agent.ts
export const AGENT_TOOLS: AgentToolDef[] = [
  { name: 'GMAIL_FETCH_EMAILS', toolkit: 'gmail', label: 'Baca email', risky: false, desc: 'baca email. args: {query?, max_results?}' },
  { name: 'GMAIL_CREATE_EMAIL_DRAFT', toolkit: 'gmail', label: 'Buat draft email', risky: false, desc: 'bikin draft email. args: {recipient_email, subject, body}' },
  { name: 'GMAIL_SEND_EMAIL', toolkit: 'gmail', label: 'Kirim email', risky: true, desc: 'kirim email. args: {recipient_email, subject, body}' },
  { name: 'GITHUB_GET_A_REPOSITORY', toolkit: 'github', label: 'Info repository', risky: false, desc: 'info satu repo. args: {owner, repo}' },
  { name: 'GITHUB_LIST_REPOSITORY_ISSUES', toolkit: 'github', label: 'Daftar issue', risky: false, desc: 'daftar issue di repo. args: {owner, repo, state?}' },
  { name: 'GITHUB_LIST_PULL_REQUESTS', toolkit: 'github', label: 'Daftar pull request', risky: false, desc: 'daftar pull request di repo. args: {owner, repo, state?}' },
  { name: 'GITHUB_CREATE_AN_ISSUE', toolkit: 'github', label: 'Buat issue', risky: true, desc: 'bikin issue. args: {owner, repo, title, body?}' },
  { name: 'GOOGLEDRIVE_FIND_FILE', toolkit: 'googledrive', label: 'Cari file', risky: false, desc: "cari file / folder. args: {q: \"name contains 'kata'\", pageSize?}" },
  { name: 'GOOGLEDRIVE_LIST_FILES', toolkit: 'googledrive', label: 'Daftar file terbaru', risky: false, desc: 'daftar file terbaru. args: {pageSize?, orderBy?}' },
  { name: 'GOOGLEDOCS_SEARCH_DOCUMENTS', toolkit: 'googledocs', label: 'Cari dokumen', risky: false, desc: 'cari dokumen Google Docs. args: {query?}' },
  { name: 'GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT', toolkit: 'googledocs', label: 'Baca dokumen', risky: false, desc: 'baca isi teks satu dokumen. args: {document_id}. ID dokumen bisa dicari dulu lewat GOOGLEDOCS_SEARCH_DOCUMENTS' },
  { name: 'GOOGLEDOCS_CREATE_DOCUMENT', toolkit: 'googledocs', label: 'Buat dokumen', risky: true, desc: 'bikin dokumen baru. args: {title, text}' },
  { name: 'GOOGLESHEETS_GET_SHEET_NAMES', toolkit: 'googlesheets', label: 'Daftar tab sheet', risky: false, desc: 'daftar nama tab di satu spreadsheet. args: {spreadsheet_id}. ID spreadsheet bisa dicari lewat GOOGLEDRIVE_FIND_FILE' },
  { name: 'GOOGLESHEETS_VALUES_GET', toolkit: 'googlesheets', label: 'Baca isi sheet', risky: false, desc: 'baca isi sel di satu range. args: {spreadsheet_id, range} contoh range "Sheet1!A1:D20"' },
  { name: 'GOOGLESHEETS_CREATE_GOOGLE_SHEET1', toolkit: 'googlesheets', label: 'Buat spreadsheet', risky: true, desc: 'bikin spreadsheet baru. args: {title}' },
  { name: 'GOOGLECALENDAR_EVENTS_LIST', toolkit: 'googlecalendar', label: 'Lihat jadwal', risky: false, desc: 'daftar acara di kalender. args: {calendarId? (default "primary"), timeMin? (RFC3339), timeMax? (RFC3339), maxResults?}' },
  { name: 'GOOGLECALENDAR_FIND_EVENT', toolkit: 'googlecalendar', label: 'Cari acara', risky: false, desc: 'cari acara lewat kata kunci. args: {query?, calendar_id?, timeMin?, timeMax?}' },
  { name: 'GOOGLECALENDAR_CREATE_EVENT', toolkit: 'googlecalendar', label: 'Buat acara', risky: true, desc: 'bikin acara baru. args: {summary, start_datetime, event_duration_hour?, event_duration_minutes?, timezone?, attendees?, description?, location?}' },
  { name: 'NOTION_SEARCH_NOTION_PAGE', toolkit: 'notion', label: 'Cari halaman', risky: false, desc: 'cari halaman / database Notion lewat judul. args: {query?}' },
  { name: 'NOTION_FETCH_BLOCK_CONTENTS', toolkit: 'notion', label: 'Baca halaman', risky: false, desc: 'baca isi satu halaman. args: {block_id} (ID halaman dari hasil pencarian)' },
  { name: 'NOTION_CREATE_NOTION_PAGE', toolkit: 'notion', label: 'Buat halaman', risky: true, desc: 'bikin halaman baru di bawah halaman / database yang sudah ada. args: {parent_id, title}' },
  { name: 'CANVA_LIST_USER_DESIGNS', toolkit: 'canva', label: 'Daftar desain', risky: false, desc: 'daftar desain Canva milik user. args: {query?}' },
  { name: 'CANVA_POST_DESIGNS', toolkit: 'canva', label: 'Buat desain', risky: true, desc: 'bikin desain Canva baru. args: {title, design_type}' },
  { name: 'CANVA_LIST_DESIGN_PAGES_WITH_PAGINATION', toolkit: 'canva', label: 'Halaman desain', risky: false, desc: 'daftar halaman di satu desain. args: {designId}' },
  { name: 'CANVA_LIST_FOLDER_ITEMS_BY_TYPE_WITH_SORTING', toolkit: 'canva', label: 'Isi folder', risky: false, desc: 'daftar isi satu folder Canva (desain, aset, folder lain). args: {folderId} ("root" untuk folder utama)' },
  { name: 'CANVA_ACCESS_USER_SPECIFIC_BRAND_TEMPLATES_LIST', toolkit: 'canva', label: 'Brand template', risky: false, desc: 'daftar brand template. args: {query?, limit?}. Butuh Canva Enterprise' },
  { name: 'CANVA_CREATE_DESIGN_COMMENT_IN_PREVIEW_API', toolkit: 'canva', label: 'Komentar di desain', risky: true, desc: 'tambah komentar di satu desain. args: {designId, message}' },
  { name: 'CANVA_CREATE_DESIGN_RESIZE_JOB', toolkit: 'canva', label: 'Ubah ukuran desain', risky: true, desc: 'bikin salinan desain dengan ukuran lain. args: {design_id, design_type}. Butuh Canva Pro / Enterprise' },
  { name: 'CANVA_CREATE_URL_ASSET_UPLOAD_JOB', toolkit: 'canva', label: 'Unggah aset dari URL', risky: true, desc: 'unggah gambar / aset ke Canva dari URL publik. args: {name, url}' },
  { name: 'GOOGLESLIDES_PRESENTATIONS_GET', toolkit: 'googleslides', label: 'Baca presentasi', risky: false, desc: "baca isi satu presentasi. args: {presentationId}. ID presentasi dicari dulu lewat GOOGLEDRIVE_FIND_FILE dengan q: \"mimeType = 'application/vnd.google-apps.presentation'\"" },
  { name: 'GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE', toolkit: 'googleslides', label: 'Salin dari template', risky: true, desc: 'bikin presentasi baru dengan menyalin template. args: {template_presentation_id, new_title?}' },
  { name: 'SLACK_FIND_CHANNELS', toolkit: 'slack', label: 'Cari channel', risky: false, desc: 'cari channel Slack. args: {query?}. Hasilnya berisi ID channel' },
  { name: 'SLACK_FETCH_CONVERSATION_HISTORY', toolkit: 'slack', label: 'Baca pesan channel', risky: false, desc: 'baca pesan terbaru di satu channel. args: {channel (ID), limit?}' },
  { name: 'SLACK_SEND_MESSAGE', toolkit: 'slack', label: 'Kirim pesan', risky: true, desc: 'kirim pesan ke channel / DM. args: {channel (ID), text}. Cari ID channel dulu lewat SLACK_FIND_CHANNELS' },
  { name: 'OUTLOOK_QUERY_EMAILS', toolkit: 'outlook', label: 'Baca email', risky: false, desc: 'baca email di satu folder. args: {folder? (default "inbox"), filter? (OData), top?}' },
  { name: 'OUTLOOK_GET_MESSAGE', toolkit: 'outlook', label: 'Buka email', risky: false, desc: 'baca isi lengkap satu email. args: {message_id}' },
  { name: 'OUTLOOK_CREATE_DRAFT', toolkit: 'outlook', label: 'Buat draft email', risky: false, desc: 'bikin draft email. args: {subject, body, to_email}' },
  { name: 'OUTLOOK_SEND_EMAIL', toolkit: 'outlook', label: 'Kirim email', risky: true, desc: 'kirim email. args: {to_email, subject, body}' },
  { name: 'YOUTUBE_LIST_CHANNEL_VIDEOS', toolkit: 'youtube', label: 'Daftar video', risky: false, desc: 'daftar video di satu channel. args: {channelId? atau handle?, maxResults?}' },
  { name: 'YOUTUBE_LIST_COMMENT_THREADS2', toolkit: 'youtube', label: 'Baca komentar', risky: false, desc: 'baca komentar di satu video. args: {videoId, maxResults?}' },
  { name: 'YOUTUBE_CREATE_COMMENT_REPLY', toolkit: 'youtube', label: 'Balas komentar', risky: true, desc: 'balas satu komentar. args: {parentId, textOriginal}' },
  { name: 'INSTAGRAM_GET_IG_USER_MEDIA', toolkit: 'instagram', label: 'Daftar postingan', risky: false, desc: 'daftar postingan akun. args: {ig_user_id: "me", limit?}' },
  { name: 'INSTAGRAM_GET_IG_MEDIA_COMMENTS', toolkit: 'instagram', label: 'Baca komentar', risky: false, desc: 'baca komentar satu postingan. args: {ig_media_id}' },
  { name: 'INSTAGRAM_GET_IG_MEDIA_INSIGHTS', toolkit: 'instagram', label: 'Statistik postingan', risky: false, desc: 'statistik satu postingan (jangkauan, interaksi). args: {ig_media_id, metric?}' },
  { name: 'TIKTOK_LIST_VIDEOS', toolkit: 'tiktok', label: 'Daftar video', risky: false, desc: 'daftar video akun TikTok user. args: {}' },
  { name: 'TIKTOK_GET_USER_STATS', toolkit: 'tiktok', label: 'Statistik akun', risky: false, desc: 'statistik akun (pengikut, suka, dll). args: {}' },
  { name: 'TIKTOK_GET_USER_PROFILE', toolkit: 'tiktok', label: 'Info profil', risky: false, desc: 'info profil akun TikTok. args: {}' },
  { name: 'WHATSAPP_GET_MESSAGE_TEMPLATES', toolkit: 'whatsapp', label: 'Daftar template', risky: false, desc: 'daftar template pesan WhatsApp Business. args: {}' },
  { name: 'WHATSAPP_SEND_MESSAGE', toolkit: 'whatsapp', label: 'Kirim pesan', risky: true, desc: 'kirim pesan teks WhatsApp. args: {to_number, text}. Hanya terkirim kalau penerima sudah chat duluan dalam 24 jam, selain itu pakai template' },
  { name: 'EXCEL_LIST_WORKSHEETS', toolkit: 'excel', label: 'Daftar worksheet', risky: false, desc: 'daftar worksheet di satu workbook Excel (OneDrive). args: {item_id}. ID file bisa dicari lewat Drive / OneDrive' },
  { name: 'EXCEL_GET_RANGE', toolkit: 'excel', label: 'Baca isi range', risky: false, desc: 'baca isi sel di satu range. args: {item_id, worksheet, address} contoh address "A1:D20"' },
  { name: 'MICROSOFT_WORD_READ_DOCX', toolkit: 'microsoft_word', label: 'Baca dokumen', risky: false, desc: 'baca isi satu dokumen Word (.docx) di OneDrive / SharePoint. args: {item_id}' },
  { name: 'MICROSOFT_WORD_CREATE_DOCX', toolkit: 'microsoft_word', label: 'Buat dokumen', risky: true, desc: 'bikin dokumen Word baru. args: {title, content}' },
  { name: 'MICROSOFT_POWERPOINT_COPY_PRESENTATION', toolkit: 'microsoft_powerpoint', label: 'Salin presentasi', risky: true, desc: 'salin satu presentasi PowerPoint (mis. dari template). args: {item_id, new_name?}' },
  { name: 'VERCEL_LIST_PROJECTS', toolkit: 'vercel', label: 'Daftar project', risky: false, desc: 'daftar project Vercel. args: {limit?}' },
  { name: 'VERCEL_LIST_DEPLOYMENTS', toolkit: 'vercel', label: 'Daftar deployment', risky: false, desc: 'daftar deployment terbaru. args: {projectId?, limit?}' },
  { name: 'VERCEL_CREATE_A_NEW_DEPLOYMENT', toolkit: 'vercel', label: 'Buat deployment', risky: true, desc: 'jalankan deployment baru untuk satu project. args: {name, target?}' },
  { name: 'FIGMA_DISCOVER_FIGMA_RESOURCES', toolkit: 'figma', label: 'Baca link Figma', risky: false, desc: 'ambil file key dari link Figma. args: {figma_url}' },
  { name: 'FIGMA_GET_FILE_METADATA', toolkit: 'figma', label: 'Info file', risky: false, desc: 'info satu file Figma (nama, pembuat, terakhir diubah). args: {file_key}' },
  { name: 'FIGMA_GET_COMMENTS_IN_A_FILE', toolkit: 'figma', label: 'Baca komentar', risky: false, desc: 'baca semua komentar di satu file Figma. args: {file_key}' },
  { name: 'FIGMA_ADD_A_COMMENT_TO_A_FILE', toolkit: 'figma', label: 'Tambah komentar', risky: true, desc: 'tambah komentar di file Figma. args: {file_key, message}' },
  { name: 'DISCORD_LIST_MY_GUILDS', toolkit: 'discord', label: 'Daftar server', risky: false, desc: 'daftar server Discord yang user ikuti. args: {}' },
  { name: 'REDDIT_SEARCH_ACROSS_SUBREDDITS', toolkit: 'reddit', label: 'Cari di Reddit', risky: false, desc: 'cari postingan di Reddit. args: {query, limit?}' },
  { name: 'REDDIT_RETRIEVE_REDDIT_POST', toolkit: 'reddit', label: 'Lihat postingan subreddit', risky: false, desc: 'lihat postingan teratas di satu subreddit. args: {subreddit, size?}' },
  { name: 'GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER', toolkit: 'github', label: 'Daftar repository', risky: false, desc: 'daftar repository milik / yang bisa diakses user. args: {per_page?}. Pakai ini kalau owner/repo belum jelas' },
  { name: 'GITHUB_GET_REPOSITORY_CONTENT', toolkit: 'github', label: 'Baca file', risky: false, desc: 'baca isi file atau daftar isi folder di repo. args: {owner, repo, path, ref?}' },
  { name: 'GITHUB_LIST_COMMITS', toolkit: 'github', label: 'Daftar commit', risky: false, desc: 'daftar commit terbaru di repo. args: {owner, repo, sha? (branch), per_page?}' },
  { name: 'GITHUB_GET_A_PULL_REQUEST', toolkit: 'github', label: 'Detail pull request', risky: false, desc: 'detail satu pull request termasuk status bisa di-merge atau tidak. args: {owner, repo, pull_number}' },
  { name: 'GITHUB_LIST_PULL_REQUESTS_FILES', toolkit: 'github', label: 'File di pull request', risky: false, desc: 'daftar file yang diubah di satu pull request. args: {owner, repo, pull_number}' },
  { name: 'GITHUB_SEARCH_CODE', toolkit: 'github', label: 'Cari kode', risky: false, desc: 'cari kode di GitHub. args: {q} contoh q: "fungsi repo:owner/repo language:ts"' },
  { name: 'GITHUB_LIST_BRANCHES', toolkit: 'github', label: 'Daftar branch', risky: false, desc: 'daftar branch di repo. args: {owner, repo}' },
  { name: 'GITHUB_LIST_CHECK_RUNS_FOR_A_REF', toolkit: 'github', label: 'Status CI', risky: false, desc: 'status CI / check untuk satu commit atau branch. args: {owner, repo, ref}' },
  { name: 'GITHUB_CREATE_AN_ISSUE_COMMENT', toolkit: 'github', label: 'Komentar di issue / PR', risky: true, desc: 'tambah komentar di issue atau pull request. args: {owner, repo, issue_number, body}' },
  { name: 'GITHUB_CREATE_A_PULL_REQUEST', toolkit: 'github', label: 'Buat pull request', risky: true, desc: 'bikin pull request dari branch yang sudah ada. args: {owner, repo, title, head, base, body?, draft?}' },
  { name: 'GITHUB_MERGE_A_PULL_REQUEST', toolkit: 'github', label: 'Merge pull request', risky: true, desc: 'merge pull request. args: {owner, repo, pull_number, merge_method?}. Cek dulu status lewat GITHUB_GET_A_PULL_REQUEST dan CI lewat GITHUB_LIST_CHECK_RUNS_FOR_A_REF' },
  { name: 'GITHUB_CREATE_A_REFERENCE', toolkit: 'github', label: 'Buat branch', risky: true, desc: 'bikin branch baru dari SHA commit. args: {owner, repo, ref ("refs/heads/nama-branch"), sha}' },
];

// Aksi yang tersedia untuk satu app (dipakai halaman detail Konektor)
export const agentToolsFor = (toolkit: AgentToolkit): AgentToolDef[] => AGENT_TOOLS.filter(t => t.toolkit === toolkit);

// Penanda "user ini sudah menyambungkan minimal satu app".
// Selama penanda ini tidak ada, chat biasa TIDAK melakukan pengecekan apa pun ke server (nol beban).
const FLAG = 'cylen_agent_any';
const setFlag = (on: boolean) => {
  try { on ? localStorage.setItem(FLAG, '1') : localStorage.removeItem(FLAG); } catch { /* abaikan */ }
};

// ── Layar "berhasil tersambung" ──
// Sebelum pindah ke halaman login app, kita catat app mana yang sedang disambungkan.
// Saat user dikembalikan ke Cylen (alamat membawa ?status=success&connected...), catatan itu berubah jadi "flash"
// yang dibaca halaman Konektor untuk menampilkan layar sukses, lalu dihapus.
const CONNECTING_KEY = 'cylen_agent_connecting';
const FLASH_KEY = 'cylen_agent_flash';
const FLASH_TTL = 15 * 60 * 1000;
const TOOLKITS: AgentToolkit[] = ['github', 'gmail', 'googledrive', 'googledocs', 'googlesheets', 'googlecalendar', 'notion', 'canva', 'googleslides', 'slack', 'outlook', 'youtube', 'instagram', 'tiktok', 'whatsapp', 'excel', 'microsoft_word', 'microsoft_powerpoint', 'vercel', 'netlify_mcp', 'figma', 'discord', 'reddit'];

export interface AgentFlash { type: 'success' | 'failed'; toolkit: AgentToolkit | null }

(() => {
  try {
    const p = new URLSearchParams(window.location.search);
    const keys = Array.from(p.keys());
    const hasConnected = keys.some(k => k.toLowerCase().startsWith('connected'));
    if (!hasConnected) return; // bukan balikan dari login app

    let toolkit: AgentToolkit | null = null;
    const fromUrl = p.get('connected');
    if (fromUrl && (TOOLKITS as string[]).includes(fromUrl)) toolkit = fromUrl as AgentToolkit;
    if (!toolkit) {
      const raw = localStorage.getItem(CONNECTING_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        if (o && Date.now() - (o.at || 0) < FLASH_TTL && (TOOLKITS as string[]).includes(o.toolkit)) toolkit = o.toolkit;
      }
    }
    const status = p.get('status');
    const ok = status ? status === 'success' : true;
    localStorage.setItem(FLASH_KEY, JSON.stringify({ type: ok ? 'success' : 'failed', toolkit, at: Date.now() }));
    localStorage.removeItem(CONNECTING_KEY);
    if (ok) setFlag(true);

    // rapikan alamat
    keys.forEach(k => { if (k.toLowerCase().startsWith('connected') || k === 'status') p.delete(k); });
    const qs = p.toString();
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
  } catch { /* abaikan */ }
})();

export function peekAgentFlash(): AgentFlash | null {
  try {
    const raw = localStorage.getItem(FLASH_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || Date.now() - (o.at || 0) > FLASH_TTL) { localStorage.removeItem(FLASH_KEY); return null; }
    return {
      type: o.type === 'failed' ? 'failed' : 'success',
      toolkit: (TOOLKITS as string[]).includes(o.toolkit) ? (o.toolkit as AgentToolkit) : null,
    };
  } catch { return null; }
}

export function clearAgentFlash() {
  try { localStorage.removeItem(FLASH_KEY); } catch { /* abaikan */ }
}

async function call(body: Record<string, any>) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('not-signed-in');
  const r = await fetch('/api/agent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || 'agent-failed');
  return data;
}

let cache: { at: number; value: Record<string, boolean> } | null = null;

// Status terakhir yang diketahui, disimpan per akun di localStorage.
// Dipakai halaman Konektor supaya langsung tampil benar saat dibuka (tanpa kedip "belum tersambung").
const SNAP_KEY = 'cylen_agent_status_';

// Daftar app yang sudah "dihidupkan" di server (ID Composio-nya sudah dipasang). Yang belum = tampil "Segera".
const AVAIL_KEY = 'cylen_agent_avail_';
let availableNow: Record<string, boolean> | null = null;
export function agentAvailableNow(): Record<string, boolean> | null { return availableNow; }
export function agentAvailableSnapshot(): Record<string, boolean> | null {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    const raw = localStorage.getItem(AVAIL_KEY + uid);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : null;
  } catch { return null; }
}
const saveAvailable = (value: Record<string, boolean>) => {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) localStorage.setItem(AVAIL_KEY + uid, JSON.stringify(value));
  } catch { /* abaikan */ }
};
export function agentStatusSnapshot(): Record<string, boolean> | null {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    const raw = localStorage.getItem(SNAP_KEY + uid);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : null;
  } catch { return null; }
}
const saveSnapshot = (value: Record<string, boolean>) => {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) localStorage.setItem(SNAP_KEY + uid, JSON.stringify(value));
  } catch { /* abaikan */ }
};

// Buka halaman login app (GitHub / Gmail / Drive). Setelah selesai user dikembalikan ke app.
export async function agentConnect(toolkit: AgentToolkit): Promise<void> {
  cache = null;
  const { redirectUrl } = await call({ mode: 'connect', toolkit });
  if (!redirectUrl) throw new Error('no-redirect');
  try { localStorage.setItem(CONNECTING_KEY, JSON.stringify({ toolkit, at: Date.now() })); } catch { /* abaikan */ }
  window.location.href = redirectUrl;
}

// Putuskan sambungan satu app. Cylen tidak bisa lagi memakai akun itu sampai dihubungkan lagi.
export async function agentDisconnect(toolkit: AgentToolkit): Promise<void> {
  await call({ mode: 'disconnect', toolkit });
  cache = null;
  try { await agentStatus(); } catch { /* abaikan: penanda diperbarui saat status berikutnya dibaca */ }
}

// App mana yang sudah tersambung, contoh: { github: true, gmail: true }
export async function agentStatus(): Promise<Record<string, boolean>> {
  const { connected, available } = await call({ mode: 'status' });
  const value: Record<string, boolean> = connected || {};
  cache = { at: Date.now(), value };
  saveSnapshot(value);
  if (available && typeof available === 'object') { availableNow = available; saveAvailable(available); }
  setFlag(Object.values(value).some(Boolean));
  return value;
}

// Versi hemat untuk chat: kosong kalau user belum pernah menyambungkan app, dan hasilnya disimpan sementara.
export async function agentConnectedCached(maxAgeMs = 120000): Promise<Record<string, boolean>> {
  try { if (localStorage.getItem(FLAG) !== '1') return {}; } catch { return {}; }
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.value;
  try {
    return await Promise.race([
      agentStatus(),
      new Promise<Record<string, boolean>>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
  } catch {
    return cache?.value || {};
  }
}

// Jalankan satu aksi. Aksi berisiko cuma boleh dengan confirmed = true (setelah user klik Setuju).
export async function agentRunTool(tool: string, args: Record<string, any>, confirmed = false): Promise<string> {
  const { result } = await call({ mode: 'tool', tool, args, confirmed });
  return String(result ?? '');
}

export const agentIsRisky = (tool: string) => !!AGENT_TOOLS.find(t => t.name === tool)?.risky;

// Ringkasan aksi buat dialog persetujuan
// Bahasa aktif: pakai parameter `lang` kalau dikirim (disarankan: profile.lang dari pemanggil),
// kalau tidak, coba baca dari profil yang tersimpan di perangkat. Default Indonesia.
function currentLang(): 'id' | 'en' {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      const raw = localStorage.getItem(`cylen_profile_${uid}`);
      if (raw && JSON.parse(raw)?.lang === 'en') return 'en';
    }
  } catch { /* abaikan */ }
  return 'id';
}

export function describeAgentCall(tool: string, args: Record<string, any>, lang?: string): string {
  const a = args || {};
  const en = (lang || currentLang()) === 'en';
  if (tool === 'GMAIL_SEND_EMAIL') {
    const body = String(a.body || '').slice(0, 300);
    return en
      ? `Send an email to ${a.recipient_email || '?'}\nSubject: ${a.subject || '-'}\n\n${body}`
      : `Kirim email ke ${a.recipient_email || '?'}\nSubjek: ${a.subject || '-'}\n\n${body}`;
  }
  if (tool === 'GITHUB_CREATE_AN_ISSUE') {
    return en
      ? `Create an issue in ${a.owner || '?'}/${a.repo || '?'}\nTitle: ${a.title || '-'}`
      : `Buat issue di ${a.owner || '?'}/${a.repo || '?'}\nJudul: ${a.title || '-'}`;
  }
  if (tool === 'GITHUB_MERGE_A_PULL_REQUEST') {
    return en
      ? `Merge pull request #${a.pull_number || '?'}\nRepository: ${a.owner || '?'}/${a.repo || '?'}`
      : `Merge pull request #${a.pull_number || '?'}\nRepository: ${a.owner || '?'}/${a.repo || '?'}`;
  }
  if (tool === 'GITHUB_CREATE_A_PULL_REQUEST') {
    return en
      ? `Create a pull request in ${a.owner || '?'}/${a.repo || '?'}\nTitle: ${a.title || '-'}\n${a.head || '?'} → ${a.base || '?'}`
      : `Buat pull request di ${a.owner || '?'}/${a.repo || '?'}\nJudul: ${a.title || '-'}\n${a.head || '?'} → ${a.base || '?'}`;
  }
  if (tool === 'GITHUB_CREATE_AN_ISSUE_COMMENT') {
    const body = String(a.body || '').slice(0, 300);
    return en
      ? `Comment on #${a.issue_number || '?'} in ${a.owner || '?'}/${a.repo || '?'}\n\n${body}`
      : `Komentar di #${a.issue_number || '?'} pada ${a.owner || '?'}/${a.repo || '?'}\n\n${body}`;
  }
  if (tool === 'GITHUB_CREATE_A_REFERENCE') {
    return en
      ? `Create a branch in ${a.owner || '?'}/${a.repo || '?'}\nRef: ${a.ref || '-'}`
      : `Buat branch di ${a.owner || '?'}/${a.repo || '?'}\nRef: ${a.ref || '-'}`;
  }
  if (tool === 'SLACK_SEND_MESSAGE') {
    const text = String(a.text || '').slice(0, 300);
    return en ? `Send a Slack message\nChannel: ${a.channel || '?'}\n\n${text}` : `Kirim pesan Slack\nChannel: ${a.channel || '?'}\n\n${text}`;
  }
  if (tool === 'OUTLOOK_SEND_EMAIL') {
    const to = a.to_email || a.recipient_email || '?';
    const body = String(a.body || '').slice(0, 300);
    return en ? `Send an Outlook email to ${to}\nSubject: ${a.subject || '-'}\n\n${body}` : `Kirim email Outlook ke ${to}\nSubjek: ${a.subject || '-'}\n\n${body}`;
  }
  if (tool === 'WHATSAPP_SEND_MESSAGE') {
    const text = String(a.text || '').slice(0, 300);
    return en ? `Send a WhatsApp message to ${a.to_number || '?'}\n\n${text}` : `Kirim pesan WhatsApp ke ${a.to_number || '?'}\n\n${text}`;
  }
  if (tool === 'YOUTUBE_CREATE_COMMENT_REPLY') {
    const text = String(a.textOriginal || a.text || '').slice(0, 300);
    return en ? `Reply to a YouTube comment\n\n${text}` : `Balas komentar YouTube\n\n${text}`;
  }
  if (tool === 'GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE') {
    return en ? `Create a presentation from a template\nTitle: ${a.new_title || '-'}` : `Buat presentasi dari template\nJudul: ${a.new_title || '-'}`;
  }
  if (tool === 'GOOGLECALENDAR_CREATE_EVENT') {
    return en
      ? `Create a calendar event\nTitle: ${a.summary || '-'}\nStart: ${a.start_datetime || '-'}`
      : `Buat acara di kalender\nJudul: ${a.summary || '-'}\nMulai: ${a.start_datetime || '-'}`;
  }
  if (tool === 'NOTION_CREATE_NOTION_PAGE') {
    return en ? `Create a Notion page\nTitle: ${a.title || '-'}` : `Buat halaman Notion\nJudul: ${a.title || '-'}`;
  }
  if (tool === 'CANVA_POST_DESIGNS') {
    return en ? `Create a Canva design\nTitle: ${a.title || '-'}` : `Buat desain Canva\nJudul: ${a.title || '-'}`;
  }
  if (tool === 'GOOGLEDOCS_CREATE_DOCUMENT') {
    return en ? `Create a Google Doc\nTitle: ${a.title || '-'}` : `Buat dokumen Google Docs\nJudul: ${a.title || '-'}`;
  }
  if (tool === 'GOOGLESHEETS_CREATE_GOOGLE_SHEET1') {
    return en ? `Create a Google Sheet\nTitle: ${a.title || '-'}` : `Buat spreadsheet Google Sheets\nJudul: ${a.title || '-'}`;
  }
  return en ? `Run action ${tool}` : `Jalankan aksi ${tool}`;
}

// Instruksi buat AI: format panggilan aksi + cara menjelaskan hasilnya, hanya untuk app yang sudah tersambung.
export function agentSystemPrompt(connected: Record<string, boolean>): string {
  const list = AGENT_TOOLS.filter(t => connected[t.toolkit]);
  if (list.length === 0) return '';
  return `\n\n[AKSI AGENT]: Kamu bisa menjalankan aksi di akun user. Kalau user meminta aksi di app-nya, tulis HANYA satu tag ini lalu berhenti:
[AGENT_TOOL: {"tool":"NAMA","args":{...}}]
Aksi tersedia:
${list.map(t => `- ${t.name}${t.risky ? ' (butuh persetujuan user)' : ''}: ${t.desc}`).join('\n')}
Aturan:
- Jangan menulis tag kalau user tidak meminta aksi di app-nya.
- Baca email: pakai max_results 5 kecuali user minta jumlah lain.
- Kirim email hanya kalau user jelas meminta KIRIM. Kalau ragu, buat draft saja.
- Jangan mengarang data. Kalau hasil aksi kosong atau gagal, bilang apa adanya.

[CARA MENJELASKAN HASIL AKSI]: Setelah menerima hasil aksi, tulis jawaban ringkas dan rapi dalam bahasa yang sama dengan yang dipakai user. JANGAN menampilkan JSON, ID internal, atau kode mentah.
- Daftar email: satu blok per email (maksimal 5): **subjek**, lalu pengirim dan tanggal, lalu satu kalimat ringkasan isinya. Tulis semua label dalam bahasa user.
- Daftar issue / pull request: **#nomor judul**, status, lalu tautannya.
- Daftar file Drive: **Nama file**, jenis, terakhir diubah, lalu tautannya.
- Aksi yang mengubah sesuatu (bikin issue, draft, kirim email): satu kalimat konfirmasi + detail penting (judul, penerima) + tautan kalau ada.
- Kalau hasilnya kosong, cukup bilang tidak ada, dengan singkat.`;
}

// Cari tag [AGENT_TOOL: {...}] di jawaban AI. Balikin { tool, args, raw } atau null.
export function parseAgentCall(text: string): { tool: string; args: Record<string, any>; raw: string } | null {
  const start = text.indexOf('[AGENT_TOOL:');
  if (start === -1) return null;
  const open = text.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) return null;
  const close = text.indexOf(']', end);
  if (close === -1) return null;
  try {
    const j = JSON.parse(text.slice(open, end + 1));
    if (!j?.tool || !AGENT_TOOLS.some(t => t.name === j.tool)) return null;
    return { tool: String(j.tool), args: j.args && typeof j.args === 'object' ? j.args : {}, raw: text.slice(start, close + 1) };
  } catch {
    return null;
  }
}
