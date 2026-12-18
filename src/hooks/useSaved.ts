import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { auth, db } from '../lib/firebase';
import { collection, doc, addDoc, setDoc, deleteDoc, getDocs, onSnapshot, query, orderBy, where } from 'firebase/firestore';
import { SavedItem, SavedItemType } from '../types';

const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];

export function formatSavedTimestamp(date = new Date()): string {
  const d = DAYS[date.getDay()];
  const day = String(date.getDate()).padStart(2, '0');
  const mon = MONTHS[date.getMonth()];
  const yr = date.getFullYear();
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${d} ${day} ${mon} ${yr}, ${h}:${m}`;
}

// Label yang tampil di badge kartu dokumen
const DOC_LABELS: Record<string, string> = {
  PDF: 'PDF',
  DOCS: 'WORD',
  DOCX: 'WORD',
  EXCEL: 'EXCEL',
  XLSX: 'EXCEL',
  PPT: 'PPT',
  PPTX: 'PPT',
  EBOOK: 'EBOOK',
};

// Tag hasil generate dari useChat: [PDF_FILE: "nama.pdf"](data:...)
// Pakai [A-Z]+ supaya tipe file baru nanti otomatis ikut kebaca.
const FILE_TAG_REGEX = /\[([A-Z]+)_FILE:\s*"([^"]*)"\]\([^)]*\)/;
// Tag mentah sebelum diproses: [GENERATE_PDF: Judul.pdf]
const GENERATE_TAG_REGEX = /\[GENERATE_(PDF|DOCS|EXCEL|PPT|EBOOK):\s*([^\]]*)\]/;

const cleanText = (s: string) => s.replace(/[*#`]/g, '').replace(/\s+/g, ' ').trim();
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n).trimEnd() + '...' : s);

interface SavedMeta {
  type: SavedItemType;
  language: string;
  title: string;
  preview: string;
  // URL media (https:// atau data:) kalau pesan berisi gambar / video hasil AI
  mediaUrl?: string;
}

// ───────────── MEDIA di dalam pesan AI ─────────────
// Format yang dikenali:
//   [[video:https://...]]  [[image:https://...]]  [[img:...]]  [[gambar:...]]
//   ![alt](url)            data:image/...;base64,...   data:video/...;base64,...
const MARK_RE = /\[\[(video|image|img|gambar):\s*([^\]\s]+)\s*\]\]/i;
const MARK_RE_G = /\[\[(?:video|image|img|gambar):\s*[^\]\s]+\s*\]\]/gi;
const MD_IMAGE_RE = /!\[[^\]]*\]\(\s*([^)\s]+)\s*\)/;
const MD_IMAGE_RE_G = /!\[[^\]]*\]\([^)]*\)/g;
const DATA_IMAGE_RE = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/i;
const DATA_VIDEO_RE = /data:video\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/i;

export function extractMedia(content: string, withMarkdown = true): { kind: 'gambar' | 'video'; url: string } | null {
  const m = content.match(MARK_RE);
  if (m) return { kind: m[1].toLowerCase() === 'video' ? 'video' : 'gambar', url: m[2] };
  const dv = content.match(DATA_VIDEO_RE);
  if (dv) return { kind: 'video', url: dv[0] };
  const di = content.match(DATA_IMAGE_RE);
  if (di) return { kind: 'gambar', url: di[0] };
  if (withMarkdown) {
    const md = content.match(MD_IMAGE_RE);
    if (md) return { kind: 'gambar', url: md[1] };
  }
  return null;
}

export const stripMedia = (s: string) =>
  s.replace(MARK_RE_G, '')
    .replace(MD_IMAGE_RE_G, '')
    .replace(new RegExp(DATA_IMAGE_RE.source, 'gi'), '')
    .replace(new RegExp(DATA_VIDEO_RE.source, 'gi'), '')
    .trim();

// Urutan penting: DOKUMEN dulu, lalu video/gambar, kode, teks.
export function classifySavedContent(content: string): SavedMeta {
  // Blok foto (```image-search) bukan kode → dibuang dulu sebelum menentukan jenis item,
  // supaya jawaban yang berisi foto tidak salah masuk tab "Kode".
  content = content.replace(/```image-search\n[\s\S]*?```/g, '').trim();

  // 1. DOKUMEN (PDF, Word, Excel, PPT, Ebook, apa pun)
  const fileTag = content.match(FILE_TAG_REGEX);
  const genTag = fileTag ? null : content.match(GENERATE_TAG_REGEX);

  if (fileTag || genTag) {
    const kind = (fileTag ? fileTag[1] : genTag![1]).toUpperCase();
    const label = DOC_LABELS[kind] || kind;
    const rawName = (fileTag ? fileTag[2] : genTag![2]).trim();
    const rest = cleanText(content.replace(fileTag ? fileTag[0] : genTag![0], ''));

    return {
      type: 'dokumen',
      language: label,
      title: rawName || `Dokumen ${label}`,
      preview: rest ? short(rest, 80) : `File ${label}`,
    };
  }

  // 2. VIDEO / GAMBAR hasil AI (marker [[video:..]] / [[image:..]] atau data:)
  const media = extractMedia(content, false);
  if (media) {
    const caption = cleanText(stripMedia(content));
    return {
      type: media.kind,
      language: '',
      title: media.kind === 'video' ? 'Video AI' : 'Gambar AI',
      preview: caption ? short(caption, 60) : '',
      mediaUrl: media.url,
    };
  }

  // 3. KODE
  const codeBlockMatch = content.match(/```(\w+)?\n([\s\S]*?)```/);
  if (codeBlockMatch) {
    return {
      type: 'kode',
      language: codeBlockMatch[1] || 'code',
      title: 'Snippet Kode',
      preview: short(cleanText(content), 60),
    };
  }

  // 4. GAMBAR (markdown ![](url) / [GENERATE_IMAGE)
  if (content.includes('![') || content.includes('[GENERATE_IMAGE')) {
    const md = extractMedia(content, true);
    const caption = cleanText(stripMedia(content));
    return {
      type: md?.kind === 'video' ? 'video' : 'gambar',
      language: '',
      title: md?.kind === 'video' ? 'Video AI' : 'Gambar AI',
      preview: caption ? short(caption, 60) : '',
      mediaUrl: md?.url,
    };
  }

  // 5. TEKS
  return {
    type: 'teks',
    language: '',
    title: content.split(' ').slice(0, 5).join(' ').replace(/[^a-zA-Z0-9 ]/g, '') || 'Catatan',
    preview: short(cleanText(content), 60),
  };
}

// ───────────── LAMPIRAN YANG DIKIRIM USER (otomatis masuk Perpustakaan) ─────────────

// Ekstensi yang dianggap file kode. Selain ini dianggap dokumen.
const CODE_EXT = new Set([
  'js', 'jsx', 'ts', 'tsx', 'py', 'html', 'css', 'json', 'java', 'kt', 'c', 'cpp', 'h', 'cs',
  'go', 'rs', 'php', 'rb', 'swift', 'sql', 'sh', 'xml', 'yml', 'yaml', 'vue', 'dart',
]);

// Tentukan jenis item dari nama file lampiran
export function classifyFileName(name: string): { type: SavedItemType; language: string } {
  const ext = name.includes('.') ? (name.split('.').pop() || '').toLowerCase() : '';
  if (CODE_EXT.has(ext)) return { type: 'kode', language: ext.toUpperCase() };
  const up = ext.toUpperCase();
  return { type: 'dokumen', language: DOC_LABELS[up] || up || 'FILE' };
}

// Sidik jari singkat sebuah teks (panjang + hash). Dipakai supaya kode tempelan yang sama
// (misal dikirim ulang lewat tombol "Ulangi") tidak tersimpan dobel di Perpustakaan.
export function hashText(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length.toString(36)}-${(h >>> 0).toString(36)}`;
}

// Perkecil foto jadi thumbnail JPEG supaya dokumen Firestore tetap kecil (bukan foto asli)
export function makeImageThumb(src: string, max = 420): Promise<string | undefined> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * r));
        c.height = Math.max(1, Math.round(img.height * r));
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.6));
      } catch { resolve(undefined); }
    };
    img.onerror = () => resolve(undefined);
    img.src = src;
  });
}

export interface UploadInput {
  type: SavedItemType;
  title: string;
  preview?: string;
  language?: string;
  image?: string;
  // Kunci anti-dobel (opsional). Kalau diisi, dipakai menggantikan aturan nama/thumbnail.
  key?: string;
}

// Batas ukuran thumbnail yang disimpan (dokumen Firestore maksimal 1 MB)
const MAX_THUMB_CHARS = 700000;

// ───────────── UPLOAD MANUAL LEWAT TOMBOL "+" (tanpa Firebase Storage) ─────────────
// File asli dipecah jadi potongan teks base64 dan disimpan di subkoleksi
// users/{uid}/library/{id}/chunks. Dokumen utamanya tetap kecil (thumbnail + info).
const CHUNK_CHARS = 450000;                 // < 1 MB per dokumen Firestore
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // batas file non-foto (foto dikompres dulu)

const readAsDataURL = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

// Foto: perkecil sisi terpanjang + JPEG supaya muat di Firestore
async function compressPhoto(file: File): Promise<string | null> {
  const src = await readAsDataURL(file);
  const img = await new Promise<HTMLImageElement | null>(res => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
  if (!img) return null;
  const steps: [number, number][] = [[1600, 0.82], [1280, 0.72], [960, 0.65]];
  for (const [max, q] of steps) {
    const r = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * r));
    c.height = Math.max(1, Math.round(img.height * r));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', q);
    if (out.length < 3_000_000) return out;
  }
  return null;
}

export interface UploadResult { ok: number; failed: string[]; tooBig: string[] }

export async function uploadLibraryFiles(files: File[]): Promise<UploadResult> {
  const result: UploadResult = { ok: 0, failed: [], tooBig: [] };
  const user = auth.currentUser;
  if (!user) { result.failed = files.map(f => f.name); return result; }
  const col = collection(db, 'users', user.uid, 'library');

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      const isImg = f.type.startsWith('image/');
      const isVid = f.type.startsWith('video/');
      let dataUrl: string | null;
      let type: SavedItemType;
      let language = '';
      let preview = '';
      let thumb: string | undefined;
      let title = f.name || `file-${Date.now()}`;
      let mime = f.type || 'application/octet-stream';

      if (isImg) {
        dataUrl = await compressPhoto(f);
        if (!dataUrl) { result.failed.push(f.name); continue; }
        type = 'gambar';
        mime = 'image/jpeg';
        thumb = await makeImageThumb(dataUrl);
        if (!/\.(jpe?g)$/i.test(title)) title = title.replace(/\.[^.]+$/, '') + '.jpg';
      } else {
        if (f.size > MAX_UPLOAD_BYTES) { result.tooBig.push(f.name); continue; }
        dataUrl = await readAsDataURL(f);
        if (isVid) {
          type = 'video';
        } else {
          const c = classifyFileName(title);
          type = c.type;
          language = c.language;
          preview = c.language;
          if (type === 'kode') {
            try {
              const txt = (await f.text()).replace(/\s+/g, ' ').trim();
              preview = txt.length > 100 ? txt.slice(0, 100).trimEnd() + '...' : txt;
            } catch { /* abaikan */ }
          }
        }
      }

      const chunks: string[] = [];
      for (let p = 0; p < dataUrl.length; p += CHUNK_CHARS) chunks.push(dataUrl.slice(p, p + CHUNK_CHARS));

      const ref = doc(col);
      const now = Date.now() - i;
      const payload: any = {
        title, preview, type, language,
        chatId: '',
        content: '',
        source: 'upload',
        scope: 'personal',
        mime,
        size: f.size,
        chunks: chunks.length,
        timestamp: formatSavedTimestamp(new Date(now)),
        rawDate: now,
      };
      if (thumb && thumb.length < MAX_THUMB_CHARS) payload.image = thumb;

      // Potongan ditulis dulu; dokumen utama terakhir, jadi item tidak muncul setengah jadi
      try {
        await Promise.all(chunks.map((data, idx) => setDoc(doc(db, 'users', user.uid, 'library', ref.id, 'chunks', String(idx).padStart(4, '0')), { i: idx, data })));
        await setDoc(ref, payload);
      } catch (e) {
        await deleteLibraryChunks(ref.id).catch(() => {});
        throw e;
      }
      result.ok++;
    } catch (e) {
      console.error('Gagal upload ke Perpustakaan:', e);
      result.failed.push(f.name);
    }
  }
  return result;
}

async function deleteLibraryChunks(itemId: string) {
  const user = auth.currentUser;
  if (!user) return;
  const snap = await getDocs(collection(db, 'users', user.uid, 'library', itemId, 'chunks'));
  await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
}

const fetchBlob = async (url: string): Promise<Blob | null> => {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return await r.blob();
  } catch { return null; }
};

// Ambil isi file sebuah item sebagai Blob (untuk lihat penuh / unduh / bagikan).
// null = isi aslinya tidak bisa diambil (cuma catatan, atau link luar yang diblokir CORS).
export async function loadItemBlob(item: SavedItem): Promise<Blob | null> {
  const it: any = item;
  try {
    if (it.chunks > 0 && auth.currentUser) {
      const snap = await getDocs(query(collection(db, 'users', auth.currentUser.uid, 'library', it.id, 'chunks'), orderBy('i')));
      const url = snap.docs.map(d => String(d.data().data || '')).join('');
      if (url) { const b = await fetchBlob(url); if (b) return b; }
    }
  } catch (e) {
    console.error('Gagal memuat file Perpustakaan:', e);
  }
  if (it.videoSrc) { const b = await fetchBlob(it.videoSrc); if (b) return b; }
  if (it.type === 'dokumen' && typeof it.content === 'string') {
    const m = it.content.match(/\]\((data:[^)]+)\)/);
    if (m) { const b = await fetchBlob(m[1]); if (b) return b; }
  }
  if (it.type === 'gambar' && typeof it.image === 'string' && it.image) {
    const b = await fetchBlob(it.image); // data: atau https://
    if (b) return b;
  }
  return null;
}

// Ubah satu dokumen Firestore jadi SavedItem.
// Pengecekan cepat dulu: classifySavedContent (beberapa regex di teks yang bisa sangat panjang, mis. PDF base64)
// cuma dijalankan kalau isinya memang memuat tag dokumen / penanda media.
const buildPersonalItem = (id: string, data: any): SavedItem => {
  const item: any = { id, scope: 'personal', ...data };
  const c = data.content;
  if (typeof c === 'string') {
    if (c.includes('_FILE:') || c.includes('GENERATE_')) {
      const meta = classifySavedContent(c);
      // Item lama yang salah kategori otomatis dibenerin saat dibaca:
      // kalau isinya ternyata dokumen, paksa jadi 'dokumen'.
      if (meta.type === 'dokumen') Object.assign(item, meta);
    } else if (!item.image && !item.videoSrc && (c.includes('[[') || c.includes('![') || c.includes('data:'))) {
      // Item lama yang isinya gambar / video tapi tersimpan sebagai 'teks' → dibenerin otomatis
      const meta = classifySavedContent(c);
      if (meta.type === 'video' || meta.type === 'gambar') {
        const { mediaUrl, ...rest } = meta;
        Object.assign(item, rest);
        if (mediaUrl) {
          if (meta.type === 'video') item.videoSrc = mediaUrl;
          else item.image = mediaUrl;
        }
      }
    }
  }
  return item as SavedItem;
};

const byNewest = (a: SavedItem, b: SavedItem) => (b.rawDate || 0) - (a.rawDate || 0);

export function useSaved() {
  const [personalItems, setPersonalItems] = useState<SavedItem[]>([]);
  const [groupItems, setGroupItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(true);
  // Salinan terbaru daftar item, dipakai untuk cek duplikat tanpa bikin fungsi berubah-ubah
  const itemsRef = useRef<SavedItem[]>([]);
  itemsRef.current = personalItems;
  // Item pribadi per id: tiap snapshot Firestore cuma membangun ulang item yang BERUBAH,
  // item lain tetap objek yang sama → kartu di halaman Perpustakaan (React.memo) tidak digambar ulang.
  const personalMapRef = useRef<Map<string, SavedItem>>(new Map());
  // Item grup per grup: grup yang tidak berubah tidak dipindai ulang
  const groupCacheRef = useRef<Map<string, { sig: string; items: SavedItem[] }>>(new Map());

  useEffect(() => {
    let unsubSnap: (() => void) | null = null;
    let unsubGrp: (() => void) | null = null;

    const unsubAuth = auth.onAuthStateChanged((user) => {
      if (unsubSnap) { unsubSnap(); unsubSnap = null; }
      if (unsubGrp) { unsubGrp(); unsubGrp = null; }
      personalMapRef.current.clear();
      groupCacheRef.current.clear();

      if (user) {
        const q = query(collection(db, 'users', user.uid, 'library'), orderBy('rawDate', 'desc'));
        unsubSnap = onSnapshot(q, (snapshot) => {
          const map = personalMapRef.current;
          snapshot.docChanges().forEach((ch) => {
            if (ch.type === 'removed') { map.delete(ch.doc.id); return; }
            map.set(ch.doc.id, buildPersonalItem(ch.doc.id, ch.doc.data()));
          });
          setPersonalItems(Array.from(map.values()).sort(byNewest));
          setLoading(false);
        });

        // Pustaka GRUP: foto / video / dokumen yang dikirim di chat grup milik user.
        // Tidak ditulis ke Firestore, cukup dibaca dari pesan grup (tidak ada data ganda).
        const gq = query(collection(db, 'groups'), where('memberIds', 'array-contains', user.uid));
        unsubGrp = onSnapshot(gq, (snap) => {
          const cache = groupCacheRef.current;
          const seen = new Set<string>();
          const out: SavedItem[] = [];
          let changed = false;

          snap.forEach(gd => {
            const g: any = gd.data();
            seen.add(gd.id);
            const msgs: any[] = g.messages || [];
            const me = (g.participants || []).find((p: any) => !p.isAI && p.id === user.uid);
            const joinedAt = Number(me?.joinedAt || 0);

            // Tanda perubahan murah: jumlah pesan + waktu pesan terakhir + waktu gabung + judul.
            // Kalau sama, hasil pindai sebelumnya dipakai lagi (pesan grup berisi foto base64 besar, mahal dipindai).
            const last = msgs[msgs.length - 1];
            const sig = `${msgs.length}|${last?.at || 0}|${joinedAt}|${g.title || ''}`;
            const hit = cache.get(gd.id);
            if (hit && hit.sig === sig) { out.push(...hit.items); return; }

            changed = true;
            const items: SavedItem[] = [];
            msgs.forEach((m: any) => {
              if (m.role !== 'user' || m.notice) return;
              const at = typeof m.at === 'number' ? m.at : 0;
              if (!at) return; // pesan lama tanpa waktu: dilewati
              if (joinedAt && at < joinedAt - 3000) return; // anggota baru hanya melihat sejak bergabung
              const d = new Date(at);
              const p2 = (n: number) => String(n).padStart(2, '0');
              const stamp = `${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
              const imgs: string[] = Array.isArray(m.images) ? m.images : [];
              const base = {
                source: 'upload', scope: 'group', groupId: g.id, chatId: g.id,
                content: '', language: '',
                preview: `${m.senderName || ''}${m.senderName ? ' · ' : ''}${g.title || ''}`,
                timestamp: formatSavedTimestamp(d), rawDate: at,
              };
              imgs.forEach((src, j) => {
                if (typeof src !== 'string') return;
                const n = imgs.length > 1 ? `-${j + 1}` : '';
                if (src.startsWith('data:video')) {
                  items.push({ ...base, id: `grp-${g.id}-${at}-${j}`, type: 'video', title: `video-${stamp}${n}.mp4`, videoSrc: src } as any);
                } else {
                  items.push({ ...base, id: `grp-${g.id}-${at}-${j}`, type: 'gambar', title: `foto-${stamp}${n}.jpg`, image: src } as any);
                }
              });
              (Array.isArray(m.pdfs) ? m.pdfs : []).forEach((f: any, j: number) => {
                if (!f?.name) return;
                const c = classifyFileName(String(f.name));
                items.push({ ...base, id: `grp-${g.id}-${at}-d${j}`, type: c.type, title: String(f.name), language: c.language, preview: `${c.language} · ${base.preview}` } as any);
              });
            });
            cache.set(gd.id, { sig, items });
            out.push(...items);
          });

          // grup yang sudah tidak ada (keluar / dihapus) dibuang dari cache
          for (const k of Array.from(cache.keys())) {
            if (!seen.has(k)) { cache.delete(k); changed = true; }
          }
          if (changed) setGroupItems(out);
        }, () => { /* abaikan error izin */ });
      } else {
        setPersonalItems([]);
        setGroupItems([]);
        setLoading(false);
      }
    });

    return () => {
      if (unsubSnap) unsubSnap();
      if (unsubGrp) unsubGrp();
      unsubAuth();
    };
  }, []);

  const savedItems = useMemo(
    () => [...personalItems, ...groupItems].sort(byNewest),
    [personalItems, groupItems]
  );

  // saveItem & deleteItem identitasnya stabil, jadi halaman Perpustakaan nggak ikut dirender ulang.
  const saveItem = useCallback(async (content: string, chatId?: string) => {
    if (!auth.currentUser) return;

    const { type, language, title, preview, mediaUrl } = classifySavedContent(content);

    const now = new Date();
    const payload: any = {
      title, preview, type, language,
      chatId: chatId || '',
      // Kalau ada media, teks disimpan tanpa penanda/base64 supaya dokumen tetap kecil (batas Firestore 1 MB)
      content: mediaUrl ? stripMedia(content) : content,
      source: 'manual',
      scope: 'personal',
      timestamp: formatSavedTimestamp(now),
      rawDate: now.getTime(),
    };

    if (mediaUrl) {
      if (type === 'video') {
        // Video link luar (https) kecil → simpan langsung. Video base64 yang kegedean tidak muat di Firestore.
        if (mediaUrl.length < 900000) payload.videoSrc = mediaUrl;
      } else if (mediaUrl.startsWith('data:')) {
        const thumb = await makeImageThumb(mediaUrl, 800);
        if (thumb && thumb.length < MAX_THUMB_CHARS) payload.image = thumb;
      } else {
        payload.image = mediaUrl; // link https langsung dipakai
      }
    }

    try {
      await addDoc(collection(db, 'users', auth.currentUser.uid, 'library'), payload);
    } catch (e) {
      console.error("Gagal menyimpan ke Perpustakaan:", e);
    }
  }, []);

  // Simpan lampiran yang dikirim user (foto, video, dokumen, kode) → source: 'upload'
  const saveUploads = useCallback(async (list: UploadInput[], chatId?: string | null) => {
    const user = auth.currentUser;
    if (!user || !list.length) return;
    const col = collection(db, 'users', user.uid, 'library');
    const base = Date.now();
    const cid = chatId || '';

    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      const thumb = u.image && u.image.length < MAX_THUMB_CHARS ? u.image : undefined;

      // Anti-dobel (misal tombol "Ulangi" mengirim ulang lampiran yang sama di chat yang sama):
      // pakai key kalau ada; file → nama + jenis sama; foto → thumbnail sama.
      const isFile = u.type === 'dokumen' || u.type === 'kode';
      const duplicate = itemsRef.current.some(x =>
        x.source === 'upload' && x.chatId === cid && (
          u.key
            ? (x as any).key === u.key
            : isFile
              ? x.type === u.type && x.title === u.title
              : !!thumb && x.image === thumb
        )
      );
      if (duplicate) continue;

      const payload: any = {
        title: u.title,
        preview: u.preview || '',
        type: u.type,
        language: u.language || '',
        chatId: cid,
        content: '',
        source: 'upload',
        scope: 'personal',
        timestamp: formatSavedTimestamp(new Date(base)),
        rawDate: base - i, // urutan lampiran dalam satu pesan tetap sama
      };
      // Firestore menolak nilai undefined
      if (thumb) payload.image = thumb;
      if (u.key) payload.key = u.key;

      try {
        await addDoc(col, payload);
      } catch (e) {
        console.error("Gagal menyimpan lampiran ke Perpustakaan:", e);
      }
    }
  }, []);

  const deleteItem = useCallback(async (id: string) => {
    if (!auth.currentUser) return;
    const target: any = itemsRef.current.find(x => x.id === id);
    if (!target) return; // item grup tidak bisa dihapus dari sini
    // Optimistic: hapus dari local state dulu biar ga glitch
    personalMapRef.current.delete(id);
    setPersonalItems(prev => prev.filter(item => item.id !== id));
    try {
      if (target.chunks > 0) await deleteLibraryChunks(id);
      await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'library', id));
    } catch (e) {
      console.error("Gagal menghapus item:", e);
    }
  }, []);

  return { savedItems, saveItem, saveUploads, deleteItem, loading };
}
