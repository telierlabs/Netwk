// ─────────────────────────────────────────────
// DOC USER IMAGES — src/lib/docUserImages.ts
// Foto yang dikirim user ke chat bisa dipakai di dokumen: AI menulis  src=user:1 , user:2 , ...
//   • setUserImages : dipanggil saat pesan dikirim (daftar foto pesan ini + foto sebelumnya)
//   • bindUserImages: ubah "user:N" di isi dokumen jadi "user:<kode>" yang tetap (foto disimpan kecil di Firestore),
//                     jadi dokumen tetap punya fotonya walau dibuka lagi nanti / di perangkat lain
//   • loadUserImage : ambil gambar untuk render layar / PDF / PPT
// Penyimpanan: Firestore (users/{uid}/chats/docimg/files/..., dipotong per 700 ribu karakter, sama seperti foto chat)
// sehingga foto & gambar AI dokumen muncul di semua perangkat. IndexedDB hanya cache cepat di perangkat.
// ─────────────────────────────────────────────
import { db, auth } from './firebase';
import { doc, setDoc, getDoc, increment } from 'firebase/firestore';

const CHUNK = 700_000;
const part = (uid: string, id: string, i: number) => doc(db, 'users', uid, 'chats', 'docimg', 'files', `${id}_${i}`);

/** Simpan gambar (data URL) ke Firestore. Potongan 0 ditulis terakhir supaya pembaca tidak melihat gambar setengah jadi. */
export async function cloudSaveImage(id: string, dataUrl: string): Promise<void> {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid || !dataUrl) return;
    const n = Math.ceil(dataUrl.length / CHUNK);
    for (let i = n - 1; i >= 0; i--) await setDoc(part(uid, id, i), { i, n, data: dataUrl.slice(i * CHUNK, (i + 1) * CHUNK) });
    // total ukuran foto & gambar dokumen: disimpan di dokumen profil users/{uid}/profile/data (BUKAN di koleksi chats, karena dokumen di sana dianggap chat dan bisa terhapus pembersih chat kosong)
    await setDoc(doc(db, 'users', uid, 'profile', 'data'), { docImgBytes: increment(dataUrl.length), docImgCount: increment(1) }, { merge: true }).catch(() => { /* hitungan gagal: tidak apa-apa */ });
  } catch (e) { console.error('[Cylen] gagal menyimpan gambar dokumen', e); }
}
/** Ambil gambar dari Firestore → data URL (null kalau tidak ada). */
export async function cloudLoadImage(id: string): Promise<string | null> {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    const first = await getDoc(part(uid, id, 0));
    if (!first.exists()) return null;
    const f: any = first.data();
    const n = Math.max(1, Number(f.n) || 1);
    const rest = await Promise.all(Array.from({ length: n - 1 }, (_, k) => getDoc(part(uid, id, k + 1))));
    const out = String(f.data || '') + rest.map(r => String((r.data() as any)?.data || '')).join('');
    return out.startsWith('data:') ? out : null;
  } catch { return null; }
}
const DB = 'cylen-docimg';
let current: string[] = [];
const saved = new Set<string>();

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(res => {
    try {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('i'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function dbGet(key: string): Promise<Blob | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(res => {
    try {
      const rq = db.transaction('i').objectStore('i').get(key);
      rq.onsuccess = () => res((rq.result as Blob) || null);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function dbPut(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(res => {
    try {
      const tx = db.transaction('i', 'readwrite');
      tx.objectStore('i').put(blob, key);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    } catch { res(); }
  });
}
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
const idOf = (d: string) => {
  const mid = Math.floor(d.length / 2);
  return 'u' + hash(d.length + ':' + d.slice(0, 500) + d.slice(mid, mid + 500) + d.slice(-500));
};

/** Daftar foto untuk permintaan ini. Daftar kosong tidak menghapus yang lama. */
export function setUserImages(list: (string | null | undefined)[]): number {
  const ok = (list || []).filter((x): x is string => typeof x === 'string' && x.startsWith('data:image'));
  if (ok.length) current = ok.slice(0, 20);
  return ok.length;
}
export function userImageCount(): number { return current.length; }

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = url;
  });
}
/** Perkecil gambar (maks 1800 px, JPEG) supaya hemat tempat. Hasil: data URL. */
export async function shrinkImage(dataUrl: string): Promise<string | null> {
  try {
    const im = await loadImg(dataUrl);
    if (!im) return null;
    const k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(im.naturalWidth * k));
    cv.height = Math.max(1, Math.round(im.naturalHeight * k));
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(im, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.88);
  } catch { return null; }
}
async function toBlob(u: string): Promise<Blob | null> { try { return await (await fetch(u)).blob(); } catch { return null; } }

/** "user:2" → "user:u1a2b3c" (kode tetap). Foto yang dipakai disimpan di perangkat ini. */
export function bindUserImages(source: string): string {
  if (!current.length || !/user:\d/i.test(source)) return source;
  return source.replace(/\buser:(\d{1,2})(?![0-9a-z])/gi, (m, n) => {
    const data = current[parseInt(n, 10) - 1];
    if (!data) return m;
    const id = idOf(data);
    if (!saved.has(id)) {
      saved.add(id);
      shrinkImage(data).then(async small => {
        if (!small) { saved.delete(id); return; }
        const b = await toBlob(small);
        if (b) await dbPut(id, b);
        await cloudSaveImage(id, small);
      }).catch(() => saved.delete(id));
    }
    return 'user:' + id;
  });
}

/** Ambil foto user sebagai gambar siap gambar-ke-canvas. */
export async function loadUserImage(key: string): Promise<HTMLImageElement | null> {
  const k = key.trim();
  if (/^\d{1,2}$/.test(k)) {
    const data = current[parseInt(k, 10) - 1];
    return data ? loadImg(data) : null;
  }
  let b = await dbGet(k);
  if (!b) {
    const cloud = await cloudLoadImage(k);
    if (!cloud) return null;
    b = await toBlob(cloud);
    if (!b) return null;
    await dbPut(k, b);
  }
  return loadImg(URL.createObjectURL(b));
}
