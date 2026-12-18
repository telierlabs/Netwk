// ─────────────────────────────────────────────
// IMAGE STRIP — src/components/chat/components/renderers/ImageStrip.tsx
// Dirender dari blok ```image-search ... ``` di jawaban AI (lihat MarkdownRenderer).
// Isi blok = kata kunci foto. Komponen ini minta foto ke /api/image-search lalu
// menampilkannya pakai PhotoLayout (baris geser / kolase + penampil) + keterangan sumber.
//   • 2–5 foto per blok; tata letak bervariasi; ketuk foto → penampil di dalam aplikasi; sumber foto beragam
//     (Wikipedia, Wikimedia Commons, Openverse). Judul foto disaring supaya nyambung dengan kata kunci.
//   • kalau foto tidak ketemu / gagal → tidak menampilkan apa-apa (tidak ada kotak kosong)
//   • kueri ditunda 600ms (debounce) supaya tidak menembak API saat kata kuncinya masih diketik
//   • foto baru diminta saat strip-nya mendekati layar (IntersectionObserver)
//
// PERUBAHAN:
//   • Hasil foto disimpan juga di localStorage (maks 60 kata kunci), bukan cuma di memori.
//     Chat dibuka lagi / halaman di-refresh → foto langsung tampil tanpa cari ulang ke server.
//   • TIDAK ada lagi 3 kotak abu-abu berkedip. Saat foto belum siap, strip tidak menampilkan apa-apa;
//     begitu fotonya datang, muncul pelan-pelan (fade). Kalau gagal / kosong → tetap tidak ada apa-apa.
//   • Permintaan ke server diberi batas waktu 8 detik (dulu bisa menggantung selamanya → kotak abu-abu tidak pernah hilang).
//   • Cache cadangan di IndexedDB (kuota besar). Kalau localStorage penuh / diblok browser, foto yang sudah pernah dimuat
//     tetap langsung tampil saat chat dibuka lagi (tidak cari ulang ke server).
//   • Foto lebih banyak: kalau setelah disaring tinggal < 3, ditambah foto Wikipedia lain yang judulnya masih memuat
//     minimal satu kata kunci (foto yang jelas tidak nyambung tetap dibuang).
// ─────────────────────────────────────────────
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PhotoLayout } from '../media/PhotoLayouts';
import type { LayoutKind, LayoutPhoto } from '../media/PhotoLayouts';

interface ApiImage {
  src: string;
  title: string;
  pageUrl: string;
  credit: string;
  w?: number;
  h?: number;
}

/** Judul foto harus nyambung dengan kata kunci (foto nyasar dibuang): semua kata judul ada di kueri, atau ≥60% kata kueri ada di judul. */
const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ');
function relevantTitle(title: string, q: string): boolean {
  const qs = Array.from(new Set(norm(q).split(/\s+/).filter(w => w.length >= 3)));
  const ts = Array.from(new Set(norm(title).split(/\s+/).filter(w => w.length >= 3)));
  if (qs.length === 0 || ts.length === 0) return true;
  const inTitle = qs.filter(w => ts.some(t => t.includes(w) || w.includes(t))).length;
  const titleInQ = ts.filter(t => qs.some(w => w.includes(t) || t.includes(w))).length;
  return titleInQ === ts.length || inTitle >= Math.ceil(qs.length * 0.6);
}
const hash = (x: string) => { let h = 0; for (let i = 0; i < x.length; i++) h = (h * 31 + x.charCodeAt(i)) >>> 0; return h; };
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'sumber'; } };

const keyOf = (src: string) => decodeURIComponent(src.split('/').pop() || src).replace(/^\d+px-/, '').replace(/\.[a-z0-9]+$/i, '').toLowerCase();

// Foto yang sudah dipakai strip lain (kata kunci berbeda) tidak dipakai lagi → foto tidak kembar antar strip / antar jawaban.
// Kalau setelah disaring tinggal < 2 foto, dipakai apa adanya (lebih baik ada foto daripada kosong).
const claimed = new Map<string, string>();

// ── Cache hasil foto: memori + localStorage (tahan refresh) ──
const LS_KEY = 'cylen-imgstrip-v1';
const LS_MAX = 60;
const cache = new Map<string, ApiImage[]>();

// ── Cache cadangan di IndexedDB (tahan walau localStorage penuh / diblok) ──
const IDB_NAME = 'cylen-imgstrip';
function idbOpen(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore('q'); } catch { /* abaikan */ } };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function idbGet(key: string): Promise<ApiImage[] | null> {
  const db = await idbOpen();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const r = db.transaction('q', 'readonly').objectStore('q').get(key);
      r.onsuccess = () => { const v = r.result; resolve(Array.isArray(v) && v.length > 0 ? v : null); };
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function idbSet(key: string, val: ApiImage[]): Promise<void> {
  const db = await idbOpen();
  if (!db) return;
  try { db.transaction('q', 'readwrite').objectStore('q').put(val, key); } catch { /* abaikan */ }
}

/** fetch JSON dengan batas waktu: gagal / lambat → null (tidak menggantung) */
async function getJson(url: string, ms = 8000): Promise<any | null> {
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    const r = await fetch(url, { signal: ctrl?.signal });
    if (t) clearTimeout(t);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
try {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_KEY) : null;
  if (raw) {
    const obj = JSON.parse(raw) as Record<string, ApiImage[]>;
    Object.entries(obj).forEach(([q, list]) => {
      if (!Array.isArray(list) || list.length === 0) return;
      cache.set(q, list);
      list.forEach(i => { if (!claimed.has(keyOf(i.src))) claimed.set(keyOf(i.src), q); });
    });
  }
} catch { /* abaikan */ }

let persistTimer: ReturnType<typeof setTimeout> | undefined;
function persistCache() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      const entries = Array.from(cache.entries()).filter(([, v]) => v.length > 0).slice(-LS_MAX);
      localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch { /* abaikan */ }
  }, 800);
}

function claimImages(q: string, list: ApiImage[]): ApiImage[] {
  const fresh = list.filter(i => { const owner = claimed.get(keyOf(i.src)); return !owner || owner === q; });
  const out = fresh.length >= 2 ? fresh : list;
  if (claimed.size > 400) claimed.clear();
  out.forEach(i => { if (!claimed.has(keyOf(i.src))) claimed.set(keyOf(i.src), q); });
  return out;
}

export const ImageStrip = memo(({ query }: { query: string }) => {
  const q = query.trim().replace(/\s+/g, ' ').slice(0, 80);
  const [images, setImages] = useState<ApiImage[] | null>(() => cache.get(q) ?? null);
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(() => cache.has(q));
  const holderRef = useRef<HTMLDivElement | null>(null);

  // Tunggu sampai strip mendekati layar (300px sebelum kelihatan)
  useEffect(() => {
    if (near) return;
    const el = holderRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); }
    }, { rootMargin: '300px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near, images, failed]);

  useEffect(() => {
    if (q.length < 2 || !near) return;
    const cached = cache.get(q);
    if (cached) { setImages(cached); setFailed(false); return; }

    let cancelled = false;
    setFailed(false);
    // cadangan: hasil lama di IndexedDB (cepat, tanpa ke server)
    let fromDb = false;
    idbGet(q).then(v => {
      if (!v || cancelled || cache.has(q)) return;
      fromDb = true;
      cache.set(q, v);
      setImages(v);
    });
    const t = setTimeout(async () => {
      if (fromDb || cache.has(q)) return;
      try {
        // Gabungan: foto utama artikel Wikipedia (relevan, terbukti jalan) + foto beragam dari Wikimedia Commons (tambahan, tidak itu-itu saja)
        const [wiki, commons] = await Promise.all([
          getJson(`/api/image-search?q=${encodeURIComponent(q)}`),
          getJson(`/api/web-tools?op=photos&q=${encodeURIComponent(q)}&n=8`),
        ]);
        const w: ApiImage[] = (Array.isArray(wiki?.images) ? wiki.images : []).filter((i: ApiImage) => i?.src && relevantTitle(String(i.title || ''), q));
        const c: ApiImage[] = Array.isArray(commons?.images) ? commons.images : [];
        // tambahan kalau foto kurang: foto Wikipedia yang judulnya memuat minimal satu kata kunci
        const qWords = Array.from(new Set(norm(q).split(/\s+/).filter(x => x.length >= 3)));
        const looseW: ApiImage[] = (Array.isArray(wiki?.images) ? wiki.images : []).filter((i: ApiImage) => i?.src && !w.includes(i) && qWords.some(x => norm(String(i.title || '')).includes(x)));
        if (w.length === 0 && c.length === 0 && !wiki && !commons) throw new Error('no-photo-api');
        const seenKey = new Set<string>();
        let list: ApiImage[] = [];
        for (const img of [...w.slice(0, 2), ...c, ...w.slice(2), ...looseW]) {
          const k = keyOf(img.src);
          if (seenKey.has(k)) continue;
          seenKey.add(k);
          list.push(img);
          if (list.length >= 5) break; // satu blok = 2–5 foto; foto lain datang dari blok kata kunci berikutnya (tersebar di jawaban)
        }
        list = claimImages(q, list);
        cache.set(q, list);
        persistCache();
        if (list.length > 0) idbSet(q, list);
        if (!cancelled) setImages(list);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }, 600);

    return () => { cancelled = true; clearTimeout(t); };
  }, [q, near]);

  const items = useMemo<LayoutPhoto[]>(() => (images || []).map(i => ({ src: i.src, title: i.title, site: hostOf(i.pageUrl), url: i.pageUrl, w: i.w, h: i.h })), [images]);
  // variasi tata letak antar blok: 4–5 foto bisa kolase (1 besar + 2 kecil + lencana jumlah) atau baris geser
  const layout: LayoutKind = items.length >= 4 && hash(q) % 2 === 0 ? 'collage' : 'auto';

  if (q.length < 2 || failed) return null;
  if (images && images.length === 0) return null;

  // Wrapper: blok kode markdown biasanya monospace + pre → dinormalkan di sini
  const wrap: React.CSSProperties = { margin: '4px 0 6px', whiteSpace: 'normal', fontFamily: 'inherit' };

  // Belum siap: tidak menampilkan apa-apa (tanpa kotak abu-abu). Elemen 1px hanya penanda untuk IntersectionObserver.
  if (!images) return <div ref={holderRef} style={{ height: 1, margin: 0 }} aria-hidden="true" />;

  return (
    <div style={{ ...wrap, animation: 'cy-img-fade .35s ease-out' }}>
      <style>{`@keyframes cy-img-fade { from { opacity: 0; } to { opacity: 1; } }`}</style>
      <PhotoLayout items={items} layout={layout} total={items.length} />
    </div>
  );
});
