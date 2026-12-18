import { auth, db } from './firebase';
import { collection, addDoc } from 'firebase/firestore';
import { classifySavedContent, stripMedia, makeImageThumb, formatSavedTimestamp } from '../hooks/useSaved';

// Batas thumbnail yang disimpan (dokumen Firestore maksimal 1 MB)
const MAX_THUMB_CHARS = 700000;

const isMediaUrl = (u: unknown): u is string =>
  typeof u === 'string' && (/^https?:\/\//i.test(u) || /^data:(image|video)\//i.test(u));

const isVideoUrl = (u: string) => /^data:video\//i.test(u) || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u);

const HAS_MARKER = /\[\[(video|image|img|gambar):\s*[^\]\s]+\s*\]\]/i;

/**
 * Susun teks yang dikirim ke Perpustakaan untuk SATU pesan AI.
 * Gambar / video hasil AI disimpan di field pesan (image, images, video, ...) atau sebagai penanda
 * [[image:..]] / [[video:..]] di dalam teks. Kalau ada di field, ditempel ke teks sebagai penanda,
 * supaya classifySavedContent mengenalinya sebagai Gambar / Video (bukan Teks).
 * Foto hasil pencarian web (msg.media) sengaja tidak ikut: itu bukan gambar buatan AI.
 */
export function buildSaveText(msg: any): string {
  const text = String(msg?.content || '');
  if (!msg || HAS_MARKER.test(text)) return text; // penanda sudah ada di teks

  const urls: { kind: 'image' | 'video'; url: string }[] = [];
  const push = (u: unknown, forceVideo = false) => {
    if (!isMediaUrl(u) || urls.some(x => x.url === u) || text.includes(u)) return;
    urls.push({ kind: forceVideo || isVideoUrl(u) ? 'video' : 'image', url: u });
  };

  ['video', 'videoUrl', 'videoSrc', 'generatedVideo'].forEach(k => push(msg[k], true));
  ['image', 'imageUrl', 'generatedImage', 'imageSrc'].forEach(k => push(msg[k]));
  if (Array.isArray(msg.images)) msg.images.forEach((u: unknown) => push(u));
  if (Array.isArray(msg.videos)) msg.videos.forEach((u: unknown) => push(u, true));

  if (!urls.length) return text;
  // Satu item Perpustakaan = satu media (yang pertama)
  const first = urls[0];
  return `${text}\n[[${first.kind}:${first.url}]]`.trim();
}

/**
 * Simpan satu pesan ke Perpustakaan tanpa lewat hook useSaved (tidak membuka listener Firestore baru).
 * Dipakai chat grup, yang tidak punya handler simpan dari parent.
 */
export async function saveLibraryItem(content: string, chatId?: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;

  const { type, language, title, preview, mediaUrl } = classifySavedContent(content);
  const now = new Date();
  const payload: any = {
    title, preview, type, language,
    chatId: chatId || '',
    content: mediaUrl ? stripMedia(content) : content,
    source: 'manual',
    scope: 'personal',
    timestamp: formatSavedTimestamp(now),
    rawDate: now.getTime(),
  };

  if (mediaUrl) {
    if (type === 'video') {
      if (mediaUrl.length < 900000) payload.videoSrc = mediaUrl;
    } else if (mediaUrl.startsWith('data:')) {
      const thumb = await makeImageThumb(mediaUrl, 800);
      if (thumb && thumb.length < MAX_THUMB_CHARS) payload.image = thumb;
    } else {
      payload.image = mediaUrl;
    }
  }

  try {
    await addDoc(collection(db, 'users', user.uid, 'library'), payload);
    return true;
  } catch (e) {
    console.error('Gagal menyimpan ke Perpustakaan:', e);
    return false;
  }
}
