import type { ChartSpec } from '../lib/chartBlocks';

// 't-foryou' = tema "For You" (cream), dipakai App.tsx / AppearancePage / themePalettes
export type Theme = 't-light' | 't-dark' | 't-foryou' | 't-cream' | 't-slate' | 't-aurora-light' | 't-aurora-dark' | 't-aurora-blue' | 't-aurora-green';
export type Font = 'Modern' | 'Friendly' | 'Techy' | 'Minimal' | 'Bold' | 'Elegant' | 'Serif' | 'Literary' | 'Editorial' | 'Mono';

export type View = 'chat' | 'profile' | 'group-list' | 'group-chat' | 'saved' | 'search' | 'memory' | 'ai-settings' | 'appearance' | 'usage' | 'integrations' | 'security' | 'export';

export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  // ── FIX: TAMBAHAN senderId UNTUK MEMBEDAKAN BUBBLE KANAN/KIRI ──
  senderId?: string; 
  // 🔧 redirect/srcType ditambah: dipakai popup sumber & pil per paragraf (juga di chat grup)
  sources?: { title: string; url: string; srcType?: string; redirect?: string }[];
  // 🔧 BARU: posisi pil sumber per paragraf (hasil groundingSupports Gemini) — dipakai di chat grup
  citations?: { end: number; ids: number[] }[];
  // 🔧 BARU: grafik dari blok ```chart — dipakai di chat grup
  charts?: ChartSpec[];
  // Gambar hasil AI (satu) / daftar gambar & lampiran. Bisa link https:// atau data:
  image?: string;
  images?: string[];
  // Video hasil AI (kalau disimpan di field terpisah, bukan penanda [[video:..]] di teks)
  video?: string;
  videoUrl?: string;
  videoSrc?: string;
  // 🔧 FIX BUG PILL PDF HILANG: field ini sebelumnya gak ada, padahal
  // ChatBubble.tsx sudah render `msg.pdfs` dan useChat.ts sudah butuh
  // nyimpen attachment PDF ke sini. Tanpa field ini di type, attachment
  // PDF gak pernah nempel ke object message yang ditampilkan ke user.
  pdfs?: { data: string; name: string }[];
  senderName?: string;
  senderAvatar?: string;
  aiModel?: string;
  suggestions?: string[];
  pinned?: boolean;
  isConnectionError?: boolean;
  connectionErrorType?: 'offline' | 'timeout' | 'server' | 'empty' | 'failed' | 'limit';
  connectionErrorDetail?: string;
  isAutoReminder?: boolean;
  quotedText?: string;
  // 🎙️ BARU: penanda pesan yang berasal dari mode Cylen Voice
  source?: 'voice';
  // uid yang menanggung pemakaian AI untuk jawaban ini (catatan untuk penagihan nanti)
  chargedTo?: string;
  // Waktu kirim (ms) — dipakai chat grup untuk urutan kartu panggilan & riwayat gabung
  at?: number;
  // Foto / video / kartu link yang ditempel di dalam teks jawaban (hasil pencarian)
  media?: any;
  // Alur berpikir / pencarian ("Berpikir N dtk >")
  flow?: any;
  // Kartu jadwal ("Oke, noted! ...")
  scheduleCard?: any;
  // Dokumen buatan AI (PDF / Word / Excel / PPT)
  docs?: any[];
  doc?: any;
  docLive?: any;
  docIntro?: string;
  // Kartu gagal jawab AI di chat grup
  notice?: boolean;
  errorType?: string;
  errorDetail?: string;
  // Kartu gagal lama yang sudah disembunyikan (tidak dibuang dari Firestore, cuma tidak ditampilkan)
  dismissed?: boolean;
  // ── Pesan grup yang DIHAPUS UNTUK SEMUA: isinya dikosongkan, tinggal bekasnya ──
  deleted?: boolean;
  deletedBy?: string;        // uid yang menghapus
  deletedByName?: string;
  deletedByAdmin?: boolean;  // true = admin menghapus pesan orang lain / AI
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  date: string;
  isPinned?: boolean;
  isTemporary?: boolean;
  isArchived?: boolean; // diarsipkan (tersembunyi dari daftar utama, tampil di filter "Diarsipkan")
  isUnread?: boolean;   // ditandai belum dibaca
  fromTask?: boolean;   // chat hasil Automations (dibuat server)
  projectId?: string;   // id Project tempat chat ini dimasukkan user (kosong = tidak di project mana pun)
}

export interface GroupParticipant {
  id: string;
  name: string;
  email?: string;
  avatar?: string;
  isAI: boolean;
  model?: string;
}

// Siapa yang boleh menambah / mengeluarkan AI di sebuah Collaboration
export type AiPolicy = 'admin' | 'members';

export interface GroupSession {
  id: string;
  title: string;
  participants: GroupParticipant[];
  messages: Message[];
  date: string;
  memberIds?: string[]; 
  createdBy?: string;   
  description?: string;
  avatar?: string | null;
  cover?: string | null; // BARU: sampul lebar di halaman profil
  aiPolicy?: AiPolicy; // kosong = 'admin'
  creditMode?: 'all' | 'selected'; // mode Admin: siapa yang memakai kredit pembuat ('all' = semua anggota)
  creditUsers?: string[];          // dipakai kalau creditMode = 'selected'
  infoPolicy?: 'admin' | 'members'; // siapa yang boleh ubah foto/sampul/nama/bio grup; kosong = 'members'
  admins?: string[];   // admin tambahan (pembuat selalu admin); ala WhatsApp
}

export interface ThemeConfig {
  id: Theme;
  name: string;
  bg: string;
  accent: string;
}

export interface FontConfig {
  id: Font;
  name: string;
  family: string;
  sub: string;
}

export type SavedItemType = 'teks' | 'kode' | 'gambar' | 'video' | 'dokumen';

// Asal item Perpustakaan: 'manual' = disimpan user (icon simpan di chat), 'upload' = lampiran yang dikirim user (otomatis)
export type SavedItemSource = 'manual' | 'upload';

export interface SavedItem {
  id: string;
  type: SavedItemType;
  title: string;
  preview: string;
  content: string;
  language?: string;
  timestamp: string;
  rawDate: number;
  // Gambar: thumbnail (data:) atau link https:// langsung
  image?: string;
  // Video: link https:// atau data: (kalau cukup kecil untuk Firestore)
  videoSrc?: string;
  chatId?: string;
  source?: SavedItemSource; // kosong = 'manual' (data lama tetap aman)
  scope?: 'personal' | 'group';
  groupId?: string;
  // Upload manual lewat "+": file asli dipecah di subkoleksi chunks
  chunks?: number;
  mime?: string;
  size?: number;
  key?: string;
}

export interface MemoryItem {
  id: string;
  text: string;
  timestamp: string;
  rawDate: number;
}
