// Simpan sebagai: src/lib/agent.ts  (GANTI isi file lama)
// Sisi browser untuk fitur Agent: sambung / putuskan app, cek status, jalankan aksi, dan format perintah buat AI.
import { agentT } from './agentText';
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
  // ── BARU (izin Outlook: Calendars + Contacts) ──
  { name: 'OUTLOOK_LIST_EVENTS', toolkit: 'outlook', label: 'Lihat jadwal', risky: false, desc: 'daftar acara kalender Outlook. args: {start_datetime?, end_datetime?, top?}' },
  { name: 'OUTLOOK_CALENDAR_CREATE_EVENT', toolkit: 'outlook', label: 'Buat acara', risky: true, desc: 'bikin acara kalender Outlook. args: {subject, start_datetime, end_datetime, time_zone?}' },
  { name: 'OUTLOOK_LIST_USER_CONTACTS', toolkit: 'outlook', label: 'Daftar kontak', risky: false, desc: 'daftar kontak Outlook. args: {user_id: "me", top?}' },
  { name: 'YOUTUBE_LIST_CHANNEL_VIDEOS', toolkit: 'youtube', label: 'Daftar video', risky: false, desc: 'daftar video di satu channel. args: {channelId? atau handle?, maxResults?}' },
  { name: 'YOUTUBE_LIST_COMMENT_THREADS2', toolkit: 'youtube', label: 'Baca komentar', risky: false, desc: 'baca komentar di satu video. args: {videoId, maxResults?}' },
  { name: 'YOUTUBE_CREATE_COMMENT_REPLY', toolkit: 'youtube', label: 'Balas komentar', risky: true, desc: 'balas satu komentar. args: {parentId, textOriginal}' },
  { name: 'INSTAGRAM_GET_IG_USER_MEDIA', toolkit: 'instagram', label: 'Daftar postingan', risky: false, desc: 'daftar postingan akun. args: {ig_user_id: "me", limit?}' },
  { name: 'INSTAGRAM_GET_IG_MEDIA_COMMENTS', toolkit: 'instagram', label: 'Baca komentar', risky: false, desc: 'baca komentar satu postingan. args: {ig_media_id}' },
  { name: 'INSTAGRAM_GET_IG_MEDIA_INSIGHTS', toolkit: 'instagram', label: 'Statistik postingan', risky: false, desc: 'statistik satu postingan (jangkauan, interaksi). args: {ig_media_id, metric?}' },
  // ── BARU (izin Instagram: manage_comments + content_publish) ──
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
  // ── BARU (izin Discord: guilds.members.read) ──
  { name: 'DISCORD_GET_MY_GUILD_MEMBER', toolkit: 'discord', label: 'Info akun di server', risky: false, desc: 'info akun user di satu server (nickname, role). args: {guild_id}. ID server dari DISCORD_LIST_MY_GUILDS' },
  // ── BARU (izin Reddit: submit/send) ──
  { name: 'REDDIT_CREATE_REDDIT_POST', toolkit: 'reddit', label: 'Buat postingan', risky: true, desc: 'bikin postingan baru di satu subreddit. args: {subreddit, title, text}' },
  { name: 'REDDIT_POST_REDDIT_COMMENT', toolkit: 'reddit', label: 'Komentar', risky: true, desc: 'komentar di satu postingan. args: {thing_id, text}. thing_id diawali "t3_" untuk postingan' },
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
  // ── BARU: aksi untuk izin yang tadinya nganggur ──
  { name: 'YOUTUBE_MULTIPART_UPLOAD_VIDEO', toolkit: 'youtube', label: 'Upload video', risky: true, desc: "upload video ke channel user. args: {title, description?, tags?, categoryId?, privacyStatus? (private/unlisted/public, default private), videoFile}. videoFile = file video yang sudah diunggah user" },
  { name: 'YOUTUBE_UPDATE_VIDEO', toolkit: 'youtube', label: 'Edit video', risky: true, desc: "ubah judul / deskripsi / privasi video. args: {videoId, title?, description?, privacyStatus?}" },
  { name: 'YOUTUBE_LIST_USER_PLAYLISTS', toolkit: 'youtube', label: 'Daftar playlist', risky: false, desc: "daftar playlist milik user. args: {maxResults?}" },
  { name: 'YOUTUBE_CREATE_PLAYLIST', toolkit: 'youtube', label: 'Buat playlist', risky: true, desc: "bikin playlist baru. args: {title, description?, privacyStatus?}" },
  { name: 'YOUTUBE_GET_CHANNEL_STATISTICS', toolkit: 'youtube', label: 'Statistik channel', risky: false, desc: "statistik channel user (subscriber, views, jumlah video). args: {}" },
  { name: 'INSTAGRAM_LIST_ALL_CONVERSATIONS', toolkit: 'instagram', label: 'Daftar DM', risky: false, desc: "daftar percakapan DM Instagram. args: {ig_user_id: \"me\", limit?}" },
  { name: 'INSTAGRAM_LIST_ALL_MESSAGES', toolkit: 'instagram', label: 'Baca DM', risky: false, desc: "baca pesan di satu percakapan DM. args: {conversation_id, limit?}" },
  { name: 'INSTAGRAM_SEND_TEXT_MESSAGE', toolkit: 'instagram', label: 'Kirim DM', risky: true, desc: "kirim DM teks. args: {recipient_id, text}. Hanya bisa membalas user yang chat duluan dalam 24 jam" },
  { name: 'INSTAGRAM_GET_USER_INFO', toolkit: 'instagram', label: 'Info akun', risky: false, desc: "info akun Instagram bisnis (nama, pengikut, bio). args: {ig_user_id: \"me\"}" },
  { name: 'REDDIT_EDIT_REDDIT_COMMENT_OR_POST', toolkit: 'reddit', label: 'Edit postingan / komentar', risky: true, desc: "edit teks postingan atau komentar milik user. args: {thing_id, text}" },
  { name: 'REDDIT_DELETE_REDDIT_POST', toolkit: 'reddit', label: 'Hapus postingan', risky: true, desc: "hapus postingan milik user. args: {id} (fullname, mis. t3_xxxx)" },
  { name: 'REDDIT_GET_USER_FLAIR', toolkit: 'reddit', label: 'Flair di subreddit', risky: false, desc: "lihat flair user di satu subreddit. args: {subreddit}" },
  { name: 'DISCORD_GET_OPENID_CONNECT_USERINFO', toolkit: 'discord', label: 'Info akun (OpenID)', risky: false, desc: "info akun Discord versi OpenID (ID, username, avatar). args: {}" },
  { name: 'DISCORD_GET_MY_USER', toolkit: 'discord', label: 'Info akun Discord', risky: false, desc: "info akun Discord user (username, email). args: {}" },
  { name: 'DISCORD_LIST_MY_CONNECTIONS', toolkit: 'discord', label: 'Akun terhubung', risky: false, desc: "daftar akun lain yang terhubung ke Discord user. args: {}" },
  { name: 'OUTLOOK_REPLY_EMAIL', toolkit: 'outlook', label: 'Balas email', risky: true, desc: "balas satu email. args: {message_id, comment}" },
  { name: 'OUTLOOK_FORWARD_MESSAGE', toolkit: 'outlook', label: 'Teruskan email', risky: true, desc: "teruskan satu email. args: {message_id, to_email, comment?}" },
  { name: 'OUTLOOK_DELETE_MESSAGE', toolkit: 'outlook', label: 'Hapus email', risky: true, desc: "hapus satu email. args: {message_id}" },
  { name: 'OUTLOOK_UPDATE_CALENDAR_EVENT', toolkit: 'outlook', label: 'Ubah acara', risky: true, desc: "ubah acara kalender Outlook. args: {event_id, subject?, start_datetime?, end_datetime?, time_zone?}" },
  { name: 'OUTLOOK_DELETE_CALENDAR_EVENT', toolkit: 'outlook', label: 'Hapus acara', risky: true, desc: "hapus acara kalender Outlook. args: {event_id}" },
  { name: 'OUTLOOK_CREATE_CONTACT', toolkit: 'outlook', label: 'Buat kontak', risky: true, desc: "bikin kontak baru. args: {displayName, emailAddresses?, mobilePhone?}" },
  { name: 'OUTLOOK_GET_MAILBOX_SETTINGS', toolkit: 'outlook', label: 'Pengaturan mailbox', risky: false, desc: "baca pengaturan mailbox (zona waktu, balasan otomatis). args: {}" },
  { name: 'EXCEL_UPDATE_RANGE', toolkit: 'excel', label: 'Ubah isi range', risky: true, desc: "isi / ubah sel di satu range. args: {item_id, worksheet, address, values (array 2 dimensi)}" },
  { name: 'EXCEL_ADD_WORKSHEET', toolkit: 'excel', label: 'Tambah worksheet', risky: true, desc: "tambah worksheet baru. args: {item_id, name?}" },
  { name: 'EXCEL_CREATE_WORKBOOK', toolkit: 'excel', label: 'Buat workbook', risky: true, desc: "bikin file Excel baru di OneDrive. args: {name}" },
  { name: 'WHATSAPP_SEND_TEMPLATE_MESSAGE', toolkit: 'whatsapp', label: 'Kirim template', risky: true, desc: "kirim pesan lewat template (boleh ke penerima yang belum chat). args: {to_number, template_name, language_code?}" },
  { name: 'WHATSAPP_CREATE_MESSAGE_TEMPLATE', toolkit: 'whatsapp', label: 'Buat template', risky: true, desc: "bikin template pesan baru. args: {name, language, category, components}" },
  { name: 'WHATSAPP_GET_PHONE_NUMBERS', toolkit: 'whatsapp', label: 'Daftar nomor', risky: false, desc: "daftar nomor WhatsApp Business. args: {}" },
  { name: 'WHATSAPP_GET_BUSINESS_PROFILE', toolkit: 'whatsapp', label: 'Profil bisnis', risky: false, desc: "profil WhatsApp Business. args: {}" },
  { name: 'GOOGLEDRIVE_CREATE_FOLDER', toolkit: 'googledrive', label: 'Buat folder', risky: true, desc: "bikin folder baru. args: {name, parent_id?}" },
  { name: 'GOOGLEDRIVE_MOVE_FILE', toolkit: 'googledrive', label: 'Pindah file', risky: true, desc: "pindahkan file ke folder lain. args: {file_id, add_parents}" },
  { name: 'GOOGLEDRIVE_TRASH_FILE', toolkit: 'googledrive', label: 'Buang file ke sampah', risky: true, desc: "pindahkan file ke sampah. args: {file_id}" },
  { name: 'GOOGLESLIDES_PRESENTATIONS_CREATE', toolkit: 'googleslides', label: 'Buat presentasi kosong', risky: true, desc: "bikin presentasi baru. args: {title}" },
  { name: 'GOOGLESLIDES_PRESENTATIONS_BATCH_UPDATE', toolkit: 'googleslides', label: 'Ubah presentasi', risky: true, desc: "ubah isi presentasi (tambah slide, teks). args: {presentationId, requests}" },
  { name: 'YOUTUBE_POST_COMMENT', toolkit: 'youtube', label: 'Komentar di video', risky: true, desc: "tulis komentar baru di satu video. args: {videoId, text}" },
  { name: 'YOUTUBE_DELETE_VIDEO', toolkit: 'youtube', label: 'Hapus video', risky: true, desc: "hapus video milik user secara permanen. args: {videoId}" },
  { name: 'YOUTUBE_DELETE_COMMENT', toolkit: 'youtube', label: 'Hapus komentar', risky: true, desc: "hapus satu komentar. args: {id}" },
  { name: 'YOUTUBE_MARK_COMMENT_AS_SPAM', toolkit: 'youtube', label: 'Tandai spam', risky: true, desc: "tandai komentar sebagai spam. args: {id}" },
  { name: 'YOUTUBE_ADD_VIDEO_TO_PLAYLIST', toolkit: 'youtube', label: 'Tambah ke playlist', risky: true, desc: "masukkan video ke playlist. args: {playlistId, videoId}" },
  { name: 'YOUTUBE_DELETE_PLAYLIST', toolkit: 'youtube', label: 'Hapus playlist', risky: true, desc: "hapus playlist milik user. args: {id}" },
  { name: 'YOUTUBE_RATE_VIDEO', toolkit: 'youtube', label: 'Like / dislike video', risky: true, desc: "kasih like atau dislike. args: {id, rating (like / dislike / none)}" },
  { name: 'YOUTUBE_QUERY_ANALYTICS', toolkit: 'youtube', label: 'Analytics channel', risky: false, desc: "data analytics channel. args: {ids: \"channel==MINE\", startDate, endDate, metrics}" },
  { name: 'YOUTUBE_GET_VIDEO_DETAILS_BATCH', toolkit: 'youtube', label: 'Detail video', risky: false, desc: "detail satu atau beberapa video. args: {id (pisahkan koma)}" },
  { name: 'YOUTUBE_GET_CHANNEL_ACTIVITIES', toolkit: 'youtube', label: 'Aktivitas channel', risky: false, desc: "aktivitas terbaru channel. args: {channelId?, maxResults?}" },
  { name: 'YOUTUBE_GET_CHANNEL_ID_BY_HANDLE', toolkit: 'youtube', label: 'ID channel dari handle', risky: false, desc: "cari ID channel dari handle. args: {handle}" },
  { name: 'YOUTUBE_LIST_CAPTION_TRACK', toolkit: 'youtube', label: 'Daftar subtitle', risky: false, desc: "daftar subtitle satu video. args: {videoId}" },
  { name: 'WHATSAPP_EDIT_MESSAGE_TEMPLATE', toolkit: 'whatsapp', label: 'Edit template', risky: true, desc: "ubah template pesan yang sudah ada. args: {message_template_id, components}" },
  { name: 'WHATSAPP_DELETE_MESSAGE_TEMPLATE', toolkit: 'whatsapp', label: 'Hapus template', risky: true, desc: "hapus template pesan berdasarkan nama. args: {name}" },
  { name: 'WHATSAPP_GET_BUSINESS_PORTFOLIO', toolkit: 'whatsapp', label: 'Portofolio bisnis', risky: false, desc: "info business portfolio Meta (nama, zona waktu). args: {business_id}" },
  { name: 'WHATSAPP_GET_BUSINESS_ACCOUNT_DETAILS', toolkit: 'whatsapp', label: 'Detail akun bisnis', risky: false, desc: "detail dan status WhatsApp Business Account. args: {}" },
  { name: 'WHATSAPP_GET_ACTIVITIES', toolkit: 'whatsapp', label: 'Riwayat aktivitas', risky: false, desc: "riwayat aktivitas WhatsApp Business Account. args: {}" },
  { name: 'WHATSAPP_CREATE_QR_CODE', toolkit: 'whatsapp', label: 'Buat kode QR', risky: true, desc: "bikin kode QR dengan pesan awal. args: {prefilled_message}" },
  { name: 'REDDIT_VOTE_ON_CONTENT', toolkit: 'reddit', label: 'Vote', risky: true, desc: "upvote / downvote / batalkan vote, hanya kalau user jelas meminta. args: {thing_id (fullname t3_ atau t1_), direction (1, -1, atau 0)}" },
  { name: 'REDDIT_SEARCH_ACROSS_SUBREDDITS', toolkit: 'reddit', label: 'Cari di Reddit', risky: false, desc: "cari postingan di Reddit. args: {search_query, limit?}" },
  { name: 'REDDIT_RETRIEVE_REDDIT_POST', toolkit: 'reddit', label: 'Lihat postingan subreddit', risky: false, desc: "lihat postingan di satu subreddit. args: {subreddit, sort? (hot/new/top), max_results?}" },
  { name: 'REDDIT_RETRIEVE_POST_COMMENTS', toolkit: 'reddit', label: 'Baca komentar', risky: false, desc: "baca komentar satu postingan. args: {article (ID postingan TANPA awalan t3_), limit?}" },
  { name: 'REDDIT_DELETE_REDDIT_COMMENT', toolkit: 'reddit', label: 'Hapus komentar', risky: true, desc: "hapus komentar milik user secara permanen. args: {id (fullname t1_...)}" },
  { name: 'REDDIT_GET_REDDIT_USER_ABOUT', toolkit: 'reddit', label: 'Info user Reddit', risky: false, desc: "info akun Reddit (karma, dll). args: {username ('me' untuk akun user sendiri)}" },
  { name: 'REDDIT_LIST_SUBREDDIT_POST_FLAIRS', toolkit: 'reddit', label: 'Daftar flair subreddit', risky: false, desc: "daftar flair postingan di satu subreddit. args: {subreddit}" },
  { name: 'GOOGLEDRIVE_FIND_FILE', toolkit: 'googledrive', label: 'Cari file', risky: false, desc: "cari file / folder, atau daftar file terbaru. args: {q?: \"name contains 'kata'\", pageSize?, orderBy? (mis. modifiedTime desc)}" },
  { name: 'GOOGLEDRIVE_COPY_FILE_ADVANCED', toolkit: 'googledrive', label: 'Salin file', risky: true, desc: "salin file. args: {file_id, name?}" },
  { name: 'INSTAGRAM_POST_IG_COMMENT_REPLIES', toolkit: 'instagram', label: 'Balas komentar', risky: true, desc: "balas satu komentar (maks 300 karakter, maks 4 hashtag, 1 URL). args: {ig_comment_id, message}" },
  { name: 'INSTAGRAM_POST_IG_USER_MEDIA', toolkit: 'instagram', label: 'Siapkan postingan', risky: false, desc: "langkah 1 posting: bikin container media (belum tayang). args: {ig_user_id: \"me\", image_url (URL publik), caption?}. Hasilnya berisi creation_id" },
  { name: 'INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH', toolkit: 'instagram', label: 'Tayangkan postingan', risky: true, desc: "langkah 2 posting: tayangkan container ke Instagram. args: {ig_user_id: \"me\", creation_id}" },
  { name: 'INSTAGRAM_POST_IG_MEDIA_COMMENTS', toolkit: 'instagram', label: 'Komentar di postingan', risky: true, desc: "tulis komentar di satu postingan. args: {ig_media_id, message}" },
  { name: 'INSTAGRAM_DELETE_COMMENT', toolkit: 'instagram', label: 'Hapus komentar', risky: true, desc: "hapus komentar di postingan milik akun. args: {ig_comment_id}" },
  { name: 'INSTAGRAM_SEND_IMAGE', toolkit: 'instagram', label: 'Kirim gambar DM', risky: true, desc: "kirim gambar lewat DM. args: {recipient_id, image_url}" },
  { name: 'INSTAGRAM_GET_USER_INSIGHTS', toolkit: 'instagram', label: 'Statistik akun', risky: false, desc: "statistik akun (jangkauan, tampilan profil). args: {ig_user_id: \"me\", metric, period?}" },
  { name: 'GITHUB_LIST_REPOSITORY_WORKFLOWS', toolkit: 'github', label: 'Daftar workflow', risky: false, desc: "daftar workflow GitHub Actions di repo. args: {owner, repo}" },
  { name: 'GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT', toolkit: 'github', label: 'Jalankan workflow', risky: true, desc: "jalankan workflow secara manual (harus punya trigger workflow_dispatch). args: {owner, repo, workflow_id (ID atau nama file mis. ci.yml), ref (branch), inputs?}" },
  { name: 'GITHUB_CANCEL_A_WORKFLOW_RUN', toolkit: 'github', label: 'Batalkan workflow run', risky: true, desc: "batalkan satu workflow run yang sedang berjalan. args: {owner, repo, run_id}" },
  { name: 'GITHUB_LIST_JOBS_FOR_A_WORKFLOW_RUN', toolkit: 'github', label: 'Daftar job workflow', risky: false, desc: "daftar job dalam satu workflow run. args: {owner, repo, run_id}" },
  { name: 'GITHUB_LIST_DEPLOYMENTS', toolkit: 'github', label: 'Daftar deployment', risky: false, desc: "daftar deployment di repo. args: {owner, repo, environment?}" },
  { name: 'GITHUB_LIST_NOTIFICATIONS_FOR_THE_AUTHENTICATED_USER', toolkit: 'github', label: 'Notifikasi GitHub', risky: false, desc: "daftar notifikasi GitHub user. args: {all?, per_page?}" },
  { name: 'GITHUB_MARK_NOTIFICATIONS_AS_READ', toolkit: 'github', label: 'Tandai notifikasi dibaca', risky: true, desc: "tandai semua notifikasi GitHub sebagai sudah dibaca. args: {}" },
  { name: 'GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS', toolkit: 'github', label: 'Cari issue / PR', risky: false, desc: "cari issue dan pull request. args: {q} contoh q: \"bug repo:owner/repo is:open\"" },
  { name: 'CANVA_POST_DESIGNS_DESIGNID_COMMENTS', toolkit: 'canva', label: 'Komentar di desain', risky: true, desc: "tambah komentar di satu desain. args: {designId, message}" },
  { name: 'CANVA_FETCH_CURRENT_USER_DETAILS', toolkit: 'canva', label: 'Info akun Canva', risky: false, desc: "ID user dan ID tim Canva. args: {}" },
  { name: 'CANVA_FETCH_DESIGN_METADATA_AND_ACCESS_INFORMATION', toolkit: 'canva', label: 'Detail desain', risky: false, desc: "metadata satu desain (pemilik, URL, thumbnail). args: {designId}" },
  { name: 'CANVA_GET_DESIGNS_DESIGNID_EXPORT_FORMATS', toolkit: 'canva', label: 'Format ekspor desain', risky: false, desc: "daftar format file yang bisa dipakai untuk ekspor desain. args: {designId}" },
  { name: 'CANVA_CREATE_CANVA_DESIGN_EXPORT_JOB', toolkit: 'canva', label: 'Ekspor desain', risky: false, desc: "mulai ekspor desain ke file (PNG, PDF, dll). args: {design_id, format: {type}}" },
  { name: 'CANVA_GET_DESIGNS_DESIGNID_COMMENTS_THREADID', toolkit: 'canva', label: 'Baca utas komentar', risky: false, desc: "baca satu utas komentar di desain. args: {designId, threadId}" },
  { name: 'CANVA_GET_DESIGN_COMMENT_REPLIES', toolkit: 'canva', label: 'Balasan komentar', risky: false, desc: "daftar balasan satu utas komentar. args: {designId, threadId}" },
  { name: 'CANVA_DELETE_ASSET_BY_ID', toolkit: 'canva', label: 'Hapus aset', risky: true, desc: "hapus aset Canva milik user. args: {assetId}" },
  { name: 'CANVA_MOVE_ITEM_TO_SPECIFIED_FOLDER', toolkit: 'canva', label: 'Pindah ke folder', risky: true, desc: "pindahkan desain / aset ke folder lain. args: {item_id, to_folder_id}" },
  { name: 'GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID', toolkit: 'gmail', label: 'Buka email', risky: false, desc: "baca isi lengkap satu email. args: {message_id}" },
  { name: 'GMAIL_FETCH_MESSAGE_BY_THREAD_ID', toolkit: 'gmail', label: 'Baca percakapan', risky: false, desc: "baca semua pesan dalam satu percakapan. args: {thread_id}" },
  { name: 'GMAIL_LIST_THREADS', toolkit: 'gmail', label: 'Daftar percakapan', risky: false, desc: "daftar percakapan email. args: {query?, max_results?}" },
  { name: 'GMAIL_LIST_LABELS', toolkit: 'gmail', label: 'Daftar label', risky: false, desc: "daftar label Gmail. args: {}" },
  { name: 'GMAIL_LIST_DRAFTS', toolkit: 'gmail', label: 'Daftar draft', risky: false, desc: "daftar draft email. args: {max_results?}" },
  { name: 'GMAIL_GET_DRAFT', toolkit: 'gmail', label: 'Baca draft', risky: false, desc: "baca satu draft. args: {draft_id}" },
  { name: 'GMAIL_GET_ATTACHMENT', toolkit: 'gmail', label: 'Ambil lampiran', risky: false, desc: "ambil lampiran email. args: {message_id, attachment_id}" },
  { name: 'GMAIL_GET_CONTACTS', toolkit: 'gmail', label: 'Daftar kontak', risky: false, desc: "daftar kontak Google user. args: {}" },
  { name: 'GMAIL_SEARCH_PEOPLE', toolkit: 'gmail', label: 'Cari orang', risky: false, desc: "cari kontak berdasarkan nama atau email. args: {query}" },
  { name: 'GMAIL_LIST_FILTERS', toolkit: 'gmail', label: 'Daftar filter', risky: false, desc: "daftar filter (aturan) Gmail. args: {}" },
  { name: 'GMAIL_SEND_DRAFT', toolkit: 'gmail', label: 'Kirim draft', risky: true, desc: "kirim draft yang sudah ada ke penerimanya. args: {draft_id}" },
  { name: 'GMAIL_REPLY_TO_THREAD', toolkit: 'gmail', label: 'Balas percakapan', risky: true, desc: "balas satu percakapan email. args: {thread_id, recipient_email, message_body}" },
  { name: 'GMAIL_FORWARD_MESSAGE', toolkit: 'gmail', label: 'Teruskan email', risky: true, desc: "teruskan email ke penerima lain. args: {message_id, recipient_email}" },
  { name: 'GMAIL_ADD_LABEL_TO_EMAIL', toolkit: 'gmail', label: 'Ubah label email', risky: true, desc: "tambah / hapus label di satu email. args: {message_id, add_label_ids?, remove_label_ids?}" },
  { name: 'GMAIL_CREATE_LABEL', toolkit: 'gmail', label: 'Buat label', risky: true, desc: "bikin label baru. args: {label_name}" },
  { name: 'GMAIL_CREATE_FILTER', toolkit: 'gmail', label: 'Buat filter', risky: true, desc: "bikin filter (aturan) Gmail baru. args: {criteria, action}" },
  { name: 'GMAIL_MOVE_TO_TRASH', toolkit: 'gmail', label: 'Buang email ke sampah', risky: true, desc: "pindahkan satu email ke sampah. args: {message_id}" },
  { name: 'GMAIL_MOVE_THREAD_TO_TRASH', toolkit: 'gmail', label: 'Buang percakapan ke sampah', risky: true, desc: "pindahkan satu percakapan ke sampah. args: {thread_id}" },
  { name: 'GMAIL_DELETE_MESSAGE', toolkit: 'gmail', label: 'Hapus email permanen', risky: true, desc: "hapus email secara permanen. args: {message_id}" },
  { name: 'GMAIL_DELETE_DRAFT', toolkit: 'gmail', label: 'Hapus draft', risky: true, desc: "hapus draft secara permanen. args: {draft_id}" },
  { name: 'CANVA_POST_FOLDERS', toolkit: 'canva', label: 'Buat folder', risky: true, desc: "bikin folder baru. args: {name, parent_folder_id (\"root\" untuk folder utama)}" },
  { name: 'CANVA_RETRIEVE_FOLDER_DETAILS_BY_ID', toolkit: 'canva', label: 'Detail folder', risky: false, desc: "nama dan detail satu folder. args: {folderId}" },
  { name: 'CANVA_UPDATE_FOLDER_DETAILS_BY_ID', toolkit: 'canva', label: 'Ganti nama folder', risky: true, desc: "ubah nama folder. args: {folderId, name}" },
  { name: 'CANVA_REMOVE_FOLDER_AND_MOVE_CONTENTS_TO_TRASH', toolkit: 'canva', label: 'Hapus folder', risky: true, desc: "hapus folder, isinya dipindah ke sampah. args: {folderId}" },
  { name: 'GITHUB_LIST_GISTS_FOR_THE_AUTHENTICATED_USER', toolkit: 'github', label: 'Daftar gist', risky: false, desc: "daftar gist milik user. args: {per_page?}" },
  { name: 'GITHUB_GET_GIST', toolkit: 'github', label: 'Baca gist', risky: false, desc: "ambil satu gist beserta isi filenya. args: {gist_id}" },
  { name: 'GITHUB_CREATE_A_GIST', toolkit: 'github', label: 'Buat gist', risky: true, desc: "bikin gist baru. args: {files: {\"nama.txt\": {content}}, description?, public?}" },
  { name: 'GITHUB_UPDATE_A_GIST', toolkit: 'github', label: 'Ubah gist', risky: true, desc: "ubah deskripsi atau isi file gist. args: {gist_id, description?, files?}" },
  { name: 'GITHUB_DELETE_GIST', toolkit: 'github', label: 'Hapus gist', risky: true, desc: "hapus gist secara permanen. args: {gist_id}" },
  { name: 'GITHUB_LIST_GIST_COMMENTS', toolkit: 'github', label: 'Komentar gist', risky: false, desc: "daftar komentar satu gist. args: {gist_id}" },
  { name: 'GITHUB_CREATE_A_GIST_COMMENT', toolkit: 'github', label: 'Komentar di gist', risky: true, desc: "tulis komentar di gist. args: {gist_id, body}" },
  { name: 'GITHUB_STAR_A_GIST', toolkit: 'github', label: 'Bintangi gist', risky: true, desc: "kasih bintang ke satu gist. args: {gist_id}" },
  { name: 'GITHUB_LIST_USER_PROJECTS', toolkit: 'github', label: 'Daftar project', risky: false, desc: "daftar GitHub Projects V2 milik satu user. args: {username}" },
  { name: 'GITHUB_PROJECTS_LIST_FOR_ORG', toolkit: 'github', label: 'Project organisasi', risky: false, desc: "daftar project milik satu organisasi. args: {org}" },
  { name: 'GITHUB_PROJECTS_GET_FOR_ORG', toolkit: 'github', label: 'Detail project organisasi', risky: false, desc: "detail satu project organisasi. args: {org, project_number}" },
  { name: 'GITHUB_CREATE_A_USER_PROJECT', toolkit: 'github', label: 'Buat project', risky: true, desc: "bikin GitHub Project V2 baru untuk user. args: {title}" },
  { name: 'GITHUB_CREATE_DRAFT_ITEM_FOR_USER_PROJECT', toolkit: 'github', label: 'Tambah draft item', risky: true, desc: "tambah draft item ke project milik user. args: {username, project_number, title, body?}" },
  { name: 'GITHUB_CREATE_A_CODESPACE_IN_A_REPOSITORY', toolkit: 'github', label: 'Buat codespace', risky: true, desc: "bikin Codespace di satu repo. args: {owner, repo, ref?}" },
  { name: 'GITHUB_CREATE_A_CODESPACE_FROM_A_PULL_REQUEST', toolkit: 'github', label: 'Codespace dari PR', risky: true, desc: "bikin Codespace dari pull request yang terbuka. args: {owner, repo, pull_number}" },
  { name: 'GITHUB_CREATE_REPOSITORY', toolkit: 'github', label: 'Buat repository', risky: true, desc: "bikin repository baru milik user. args: {name, description?, private?}" },
  { name: 'GITHUB_LIST_CODESPACES_FOR_THE_AUTHENTICATED_USER', toolkit: 'github', label: 'Daftar codespace', risky: false, desc: "daftar Codespace milik user. args: {per_page?}" },
  { name: 'GITHUB_LIST_REPO_CODESPACES', toolkit: 'github', label: 'Codespace di repo', risky: false, desc: "daftar Codespace user di satu repo. args: {owner, repo}" },
  { name: 'GITHUB_LIST_AVAILABLE_MACHINE_TYPES_FOR_A_REPOSITORY', toolkit: 'github', label: 'Tipe mesin codespace', risky: false, desc: "daftar tipe mesin Codespace yang tersedia di repo. args: {owner, repo}" },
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
  // catatan tersimpan (sama dengan yang tampil di halaman Konektor): chat tidak boleh gagal hanya karena server lambat
  const known = cache?.value || agentStatusSnapshot();
  const fresh = agentStatus();
  if (known && Object.values(known).some(Boolean)) {
    fresh.catch(() => { /* diperbarui lain kali */ }); // diperbarui di belakang, pesan tidak perlu menunggu
    return known;
  }
  try {
    return await Promise.race([
      fresh,
      new Promise<Record<string, boolean>>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
  } catch {
    return known || {};
  }
}

// User minta MEMBACA app pribadinya (email / Drive / Kalender) yang belum tersambung → kembalikan nama app-nya.
// Sengaja sempit: "cara cek email" atau "buatkan email" tetap dijawab / dicari seperti biasa.
export function missingApp(text: string, connected: Record<string, boolean>): string | null {
  if (/\b(cara|gimana|bagaimana|kenapa|apa itu|how)\b/i.test(text)) return null;
  const m = /\b(cek|periksa|baca|lihat|tampilkan|buka)\b[^.?!\n]{0,40}?\b(e-?mail|gmail|surel|inbox|kotak masuk|google drive|google calendar|kalender)\b/i.exec(text);
  if (!m) return null;
  const noun = m[2].toLowerCase();
  if (noun === 'google drive') return connected.googledrive ? null : 'Google Drive';
  if (noun === 'google calendar' || noun === 'kalender') return connected.googlecalendar || connected.outlook ? null : 'Google Calendar';
  return connected.gmail || connected.outlook ? null : 'Gmail';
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
function currentLang(): string {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      const raw = localStorage.getItem(`cylen_profile_${uid}`);
      { const l = raw && JSON.parse(raw)?.lang; if (l && typeof l === 'string') return l; }
    }
  } catch { /* abaikan */ }
  return 'id';
}

// Ringkasan aksi untuk bahasa selain Indonesia/Inggris: judul + label diterjemahkan lewat agentT, isi (email, judul, dll) tetap milik user.
type Spec = { h: string; hv?: (a: any) => Record<string, string>; lines?: Array<[string, (a: any) => string]>; body?: (a: any) => string };
const cut = (v: any) => String(v || '').slice(0, 300);
const OR = (v: any, d: string) => (v ? String(v) : d);
const repoOf = (a: any) => ({ repo: `${a.owner || '?'}/${a.repo || '?'}` });
const SPECS: Record<string, Spec> = {
  GMAIL_SEND_EMAIL: { h: 'Send an email to {to}', hv: a => ({ to: OR(a.recipient_email, '?') }), lines: [['Subject', a => OR(a.subject, '-')]], body: a => cut(a.body) },
  GITHUB_CREATE_AN_ISSUE: { h: 'Create an issue in {repo}', hv: repoOf, lines: [['Title', a => OR(a.title, '-')]] },
  GITHUB_MERGE_A_PULL_REQUEST: { h: 'Merge pull request #{n}', hv: a => ({ n: OR(a.pull_number, '?') }), lines: [['Repository', a => `${a.owner || '?'}/${a.repo || '?'}`]] },
  GITHUB_CREATE_A_PULL_REQUEST: { h: 'Create a pull request in {repo}', hv: repoOf, lines: [['Title', a => OR(a.title, '-')], ['', a => `${a.head || '?'} → ${a.base || '?'}`]] },
  GITHUB_CREATE_AN_ISSUE_COMMENT: { h: 'Comment on #{n} in {repo}', hv: a => ({ n: OR(a.issue_number, '?'), ...repoOf(a) }), body: a => cut(a.body) },
  GITHUB_CREATE_A_REFERENCE: { h: 'Create a branch in {repo}', hv: repoOf, lines: [['Ref', a => OR(a.ref, '-')]] },
  SLACK_SEND_MESSAGE: { h: 'Send a Slack message', lines: [['Channel', a => OR(a.channel, '?')]], body: a => cut(a.text) },
  OUTLOOK_SEND_EMAIL: { h: 'Send an Outlook email to {to}', hv: a => ({ to: OR(a.to_email || a.recipient_email, '?') }), lines: [['Subject', a => OR(a.subject, '-')]], body: a => cut(a.body) },
  OUTLOOK_CALENDAR_CREATE_EVENT: { h: 'Create an Outlook calendar event', lines: [['Title', a => OR(a.subject, '-')], ['Start', a => OR(a.start_datetime, '-')], ['End', a => OR(a.end_datetime, '-')]] },
  REDDIT_CREATE_REDDIT_POST: { h: 'Create a Reddit post in r/{sub}', hv: a => ({ sub: OR(a.subreddit, '?') }), lines: [['Title', a => OR(a.title, '-')]], body: a => cut(a.text) },
  REDDIT_POST_REDDIT_COMMENT: { h: 'Post a Reddit comment', body: a => cut(a.text) },
  INSTAGRAM_POST_IG_COMMENT_REPLIES: { h: 'Reply to an Instagram comment', body: a => cut(a.message) },
  INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH: { h: 'Publish a post on Instagram', lines: [['Container', a => OR(a.creation_id, '-')]] },
  WHATSAPP_SEND_MESSAGE: { h: 'Send a WhatsApp message to {to}', hv: a => ({ to: OR(a.to_number, '?') }), body: a => cut(a.text) },
  YOUTUBE_CREATE_COMMENT_REPLY: { h: 'Reply to a YouTube comment', body: a => cut(a.textOriginal || a.text) },
  GOOGLESLIDES_PRESENTATIONS_COPY_FROM_TEMPLATE: { h: 'Create a presentation from a template', lines: [['Title', a => OR(a.new_title, '-')]] },
  GOOGLECALENDAR_CREATE_EVENT: { h: 'Create a calendar event', lines: [['Title', a => OR(a.summary, '-')], ['Start', a => OR(a.start_datetime, '-')]] },
  NOTION_CREATE_NOTION_PAGE: { h: 'Create a Notion page', lines: [['Title', a => OR(a.title, '-')]] },
  CANVA_POST_DESIGNS: { h: 'Create a Canva design', lines: [['Title', a => OR(a.title, '-')]] },
  GOOGLEDOCS_CREATE_DOCUMENT: { h: 'Create a Google Doc', lines: [['Title', a => OR(a.title, '-')]] },
  GOOGLESHEETS_CREATE_GOOGLE_SHEET1: { h: 'Create a Google Sheet', lines: [['Title', a => OR(a.title, '-')]] },
  YOUTUBE_MULTIPART_UPLOAD_VIDEO: { h: 'Upload a video to YouTube', lines: [['Title', a => OR(a.title, '-')], ['Visibility', a => OR(a.privacyStatus, 'private')]] },
  INSTAGRAM_SEND_TEXT_MESSAGE: { h: 'Send an Instagram DM', body: a => cut(a.text) },
  OUTLOOK_REPLY_EMAIL: { h: 'Reply to an Outlook email', lines: [['To', a => OR(a.to_email, '')]], body: a => cut(a.comment) },
  OUTLOOK_FORWARD_MESSAGE: { h: 'Forward an Outlook email', lines: [['To', a => OR(a.to_email, '')]], body: a => cut(a.comment) },
  WHATSAPP_SEND_TEMPLATE_MESSAGE: { h: 'Send a WhatsApp template to {to}', hv: a => ({ to: OR(a.to_number, '?') }), lines: [['Template', a => OR(a.template_name, '-')]] },
  EXCEL_UPDATE_RANGE: { h: 'Change cells in Excel', lines: [['Sheet', a => OR(a.worksheet, '-')], ['Range', a => OR(a.address, '-')]] },
  REDDIT_EDIT_REDDIT_COMMENT_OR_POST: { h: 'Edit a Reddit post / comment', body: a => cut(a.text) },
  GMAIL_REPLY_TO_THREAD: { h: 'Reply to a Gmail thread', lines: [['To', a => OR(a.recipient_email, '?')]], body: a => cut(a.message_body) },
  GMAIL_FORWARD_MESSAGE: { h: 'Forward a Gmail message', lines: [['To', a => OR(a.recipient_email, '?')]], body: a => cut(a.message_body) },
  GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT: { h: 'Run a workflow in {repo}', hv: repoOf, lines: [['Workflow', a => OR(a.workflow_id, '-')], ['Branch', a => OR(a.ref, '-')]] },
  CANVA_POST_DESIGNS_DESIGNID_COMMENTS: { h: 'Comment on a Canva design', body: a => cut(a.message) },
};
function describeOther(tool: string, a: any, lang: string): string | null {
  const sp = SPECS[tool];
  if (!sp) return null;
  let head = agentT(lang, sp.h);
  for (const [k, v] of Object.entries(sp.hv ? sp.hv(a) : {})) head = head.replace(`{${k}}`, v);
  let out = head;
  for (const [label, fn] of sp.lines || []) {
    const v = fn(a);
    if (!v && label) continue;
    out += '\n' + (label ? `${agentT(lang, label)}: ${v}` : v);
  }
  const b = sp.body ? sp.body(a) : '';
  if (b) out += '\n\n' + b;
  return out;
}

export function describeAgentCall(tool: string, args: Record<string, any>, lang?: string): string {
  const a = args || {};
  const lg = lang || currentLang();
  if (lg && lg !== 'id' && lg !== 'en') { const o = describeOther(tool, a, lg); if (o) return o; }
  const en = !!lg && lg !== 'id';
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
  // ── BARU ──
  if (tool === 'OUTLOOK_CALENDAR_CREATE_EVENT') {
    return en
      ? `Create an Outlook calendar event\nTitle: ${a.subject || '-'}\nStart: ${a.start_datetime || '-'}\nEnd: ${a.end_datetime || '-'}`
      : `Buat acara di kalender Outlook\nJudul: ${a.subject || '-'}\nMulai: ${a.start_datetime || '-'}\nSelesai: ${a.end_datetime || '-'}`;
  }
  if (tool === 'REDDIT_CREATE_REDDIT_POST') {
    const text = String(a.text || '').slice(0, 300);
    return en
      ? `Create a Reddit post in r/${a.subreddit || '?'}\nTitle: ${a.title || '-'}\n\n${text}`
      : `Buat postingan Reddit di r/${a.subreddit || '?'}\nJudul: ${a.title || '-'}\n\n${text}`;
  }
  if (tool === 'REDDIT_POST_REDDIT_COMMENT') {
    const text = String(a.text || '').slice(0, 300);
    return en ? `Post a Reddit comment\n\n${text}` : `Kirim komentar di Reddit\n\n${text}`;
  }
  if (tool === 'INSTAGRAM_POST_IG_COMMENT_REPLIES') {
    const text = String(a.message || '').slice(0, 300);
    return en ? `Reply to an Instagram comment\n\n${text}` : `Balas komentar Instagram\n\n${text}`;
  }
  if (tool === 'INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH') {
    return en ? `Publish a post on Instagram\nContainer: ${a.creation_id || '-'}` : `Tayangkan postingan di Instagram\nContainer: ${a.creation_id || '-'}`;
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
  if (tool === 'YOUTUBE_MULTIPART_UPLOAD_VIDEO') {
    return en
      ? `Upload a video to YouTube\nTitle: ${a.title || '-'}\nVisibility: ${a.privacyStatus || 'private'}`
      : `Upload video ke YouTube\nJudul: ${a.title || '-'}\nPrivasi: ${a.privacyStatus || 'private'}`;
  }
  if (tool === 'INSTAGRAM_SEND_TEXT_MESSAGE') {
    const text = String(a.text || '').slice(0, 300);
    return en ? `Send an Instagram DM\n\n${text}` : `Kirim DM Instagram\n\n${text}`;
  }
  if (tool === 'OUTLOOK_REPLY_EMAIL' || tool === 'OUTLOOK_FORWARD_MESSAGE') {
    const text = String(a.comment || '').slice(0, 300);
    const to = a.to_email ? ` ${a.to_email}` : '';
    return en
      ? `${tool === 'OUTLOOK_REPLY_EMAIL' ? 'Reply to' : 'Forward'} an Outlook email${to}\n\n${text}`
      : `${tool === 'OUTLOOK_REPLY_EMAIL' ? 'Balas' : 'Teruskan'} email Outlook${to}\n\n${text}`;
  }
  if (tool === 'WHATSAPP_SEND_TEMPLATE_MESSAGE') {
    return en ? `Send a WhatsApp template to ${a.to_number || '?'}\nTemplate: ${a.template_name || '-'}` : `Kirim template WhatsApp ke ${a.to_number || '?'}\nTemplate: ${a.template_name || '-'}`;
  }
  if (tool === 'EXCEL_UPDATE_RANGE') {
    return en ? `Change cells in Excel\nSheet: ${a.worksheet || '-'}\nRange: ${a.address || '-'}` : `Ubah sel di Excel\nSheet: ${a.worksheet || '-'}\nRange: ${a.address || '-'}`;
  }
  if (tool === 'REDDIT_EDIT_REDDIT_COMMENT_OR_POST') {
    const text = String(a.text || '').slice(0, 300);
    return en ? `Edit a Reddit post / comment\n\n${text}` : `Edit postingan / komentar Reddit\n\n${text}`;
  }
  if (tool === 'GMAIL_REPLY_TO_THREAD' || tool === 'GMAIL_FORWARD_MESSAGE') {
    const body = String(a.message_body || '').slice(0, 300);
    const to = a.recipient_email || '?';
    return en
      ? `${tool === 'GMAIL_REPLY_TO_THREAD' ? 'Reply to a Gmail thread' : 'Forward a Gmail message'} to ${to}\n\n${body}`
      : `${tool === 'GMAIL_REPLY_TO_THREAD' ? 'Balas percakapan Gmail' : 'Teruskan email Gmail'} ke ${to}\n\n${body}`;
  }
  if (tool === 'GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT') {
    return en
      ? `Run a workflow in ${a.owner || '?'}/${a.repo || '?'}\nWorkflow: ${a.workflow_id || '-'}\nBranch: ${a.ref || '-'}`
      : `Jalankan workflow di ${a.owner || '?'}/${a.repo || '?'}\nWorkflow: ${a.workflow_id || '-'}\nBranch: ${a.ref || '-'}`;
  }
  if (tool === 'CANVA_POST_DESIGNS_DESIGNID_COMMENTS') {
    return en ? `Comment on a Canva design\n\n${String(a.message || '').slice(0, 300)}` : `Komentar di desain Canva\n\n${String(a.message || '').slice(0, 300)}`;
  }
  // aksi tanpa dialog khusus: cukup nama aksinya (mis. "Baca email"), tanpa awalan dan tanpa kode
  return AGENT_TOOLS.find(t => t.name === tool)?.label || tool;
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
- JANGAN PERNAH menyebut nama aksi (huruf besar bergaris bawah), kode error, atau detail teknis ke user. Kalau gagal, cukup bilang belum berhasil dengan bahasa biasa.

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
