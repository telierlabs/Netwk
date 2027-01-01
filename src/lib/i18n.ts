import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useProfile } from '../hooks/useProfile';
import { setAgentRows } from './agentText';
import { applyRtlStyles } from './rtlStyles';

// ─────────────────────────────────────────────
// i18n CYLEN — murni statis, tanpa AI.
// id & en ada di file ini. Bahasa lain ada di src/lib/locales*.ts.
// Teks yang belum ada terjemahannya otomatis tampil dalam bahasa Inggris.
//
// Dua cara pakai:
//  1) Kamus pusat:  const { t } = useT();  t('upgrade')
//  2) Blok TEXT per halaman:  const tx = usePageText('nama-halaman', TEXT);
// ─────────────────────────────────────────────

export type Lang = string;

// ─────────────────────────────────────────────
// MUAT BAHASA SESUAI KEBUTUHAN: tiap bahasa = satu berkas kecil (src/lib/loc/<kode>.ts).
// id & en ada di kode. Bahasa lain dimuat sekali, lalu disimpan; aplikasi cuma mengunduh bahasa yang dipakai.
// ─────────────────────────────────────────────
const LOADERS: Record<string, () => Promise<{ default: { L: Record<string, any>; A: string[] } }>> = {
  ms: () => import('./loc/ms'), jv: () => import('./loc/jv'), su: () => import('./loc/su'), fil: () => import('./loc/fil'),
  vi: () => import('./loc/vi'), th: () => import('./loc/th'), 'zh-CN': () => import('./loc/zh-CN'), 'zh-TW': () => import('./loc/zh-TW'),
  ja: () => import('./loc/ja'), ko: () => import('./loc/ko'), hi: () => import('./loc/hi'), bn: () => import('./loc/bn'),
  ta: () => import('./loc/ta'), te: () => import('./loc/te'), mr: () => import('./loc/mr'), ur: () => import('./loc/ur'),
  ar: () => import('./loc/ar'), fa: () => import('./loc/fa'), he: () => import('./loc/he'), tr: () => import('./loc/tr'),
  es: () => import('./loc/es'), pt: () => import('./loc/pt'), fr: () => import('./loc/fr'), de: () => import('./loc/de'),
  it: () => import('./loc/it'), nl: () => import('./loc/nl'), ca: () => import('./loc/ca'), sv: () => import('./loc/sv'),
  no: () => import('./loc/no'), da: () => import('./loc/da'), fi: () => import('./loc/fi'), pl: () => import('./loc/pl'),
  ru: () => import('./loc/ru'), uk: () => import('./loc/uk'),
};
const LOCALES: Record<string, Record<string, any>> = {};
const pending: Record<string, Promise<void>> = {};
const listeners = new Set<() => void>();
let loadedCount = 0;
const subscribeLocales = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const getLoadedCount = () => loadedCount;

/** Muat berkas bahasa (kalau belum). Aman dipanggil berkali-kali. */
export function ensureLocale(lang: string): Promise<void> {
  if (LOCALES[lang] || !LOADERS[lang]) return Promise.resolve();
  if (!pending[lang]) {
    pending[lang] = LOADERS[lang]()
      .then(m => {
        LOCALES[lang] = m.default.L;
        setAgentRows(lang, m.default.A);
        loadedCount++;
        listeners.forEach(f => f());
      })
      .catch(() => { delete pending[lang]; }); // gagal muat (offline) → coba lagi nanti, sementara tampil Inggris
  }
  return pending[lang];
}

const LANG_HINT = 'cylen_lang_hint';
/** Dipanggil sebelum aplikasi digambar: muat bahasa terakhir yang dipakai, supaya tidak ada kedip bahasa Inggris. */
export function preloadSavedLocale(timeoutMs = 1500): Promise<void> {
  let lang = '';
  try {
    lang = localStorage.getItem(LANG_HINT) || '';
    if (!lang) {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (/^cylen_profile_(?!avatar_)/.test(k)) { lang = JSON.parse(localStorage.getItem(k) || '{}').lang || ''; if (lang) break; }
      }
    }
  } catch { /* abaikan */ }
  if (!lang || lang === 'id' || lang === 'en' || !LOADERS[lang]) return Promise.resolve();
  return Promise.race([ensureLocale(lang), new Promise<void>(r => setTimeout(r, timeoutMs))]);
}

let lastRemembered = '';
function rememberLang(lang: string) {
  if (lang === lastRemembered) return;
  lastRemembered = lang;
  try {
    if (lang !== 'id' && lang !== 'en') localStorage.setItem(LANG_HINT, lang);
    else localStorage.removeItem(LANG_HINT);
  } catch { /* abaikan */ }
}

/** Hook kecil: render ulang komponen begitu berkas bahasa selesai dimuat. */
function useLocaleReady(lang: string) {
  useSyncExternalStore(subscribeLocales, getLoadedCount, getLoadedCount);
  useEffect(() => {
    void ensureLocale(lang);
    rememberLang(lang);
  }, [lang]);
}


const id = {
  // Profil
  premiumDesc: 'Akses Intelijen Tanpa Batas',
  upgrade: 'Upgrade',
  signInGoogle: 'Masuk dengan Google',
  guest: 'Pengguna Tamu',
  sectionGeneral: 'Umum',
  appearance: 'Tampilan',
  haptics: 'Getaran',
  language: 'Bahasa',
  usage: 'Penggunaan & Analitik',
  sectionEcosystem: 'Ekosistem',
  memory: 'Memori Cylen',
  customize: 'Kustomisasi Cylen',
  personalIntel: 'Kecerdasan Personal',
  sectionData: 'Data & Privasi',
  security: 'Keamanan',
  privacyPolicy: 'Kebijakan Privasi',
  exportData: 'Ekspor Data',
  sectionAccount: 'Akun',
  about: 'Tentang',
  reportProblem: 'Laporkan Masalah',
  signOut: 'Keluar',
  chooseLanguage: 'Pilih Bahasa',
  cancel: 'Batal',

  // Toast profil
  toastSignedIn: 'Berhasil masuk',
  toastSignInFailed: 'Gagal masuk',
  toastSignedOut: 'Berhasil keluar',
  toastSignOutFailed: 'Gagal keluar',
  toastPhotoUpdated: 'Foto profil diperbarui',
  toastPhotoSaveFailed: 'Gagal menyimpan foto',
  toastPhotoProcessFailed: 'Gagal memproses foto',
  toastPhotoDeleted: 'Foto profil dihapus',
  toastPhotoDeleteFailed: 'Gagal menghapus foto',
  toastNameEmpty: 'Nama tidak boleh kosong',
  toastNameUpdated: 'Nama diperbarui',
  toastNameSaveFailed: 'Gagal menyimpan nama',
  toastLangChanged: 'Bahasa diubah ke {name}',
  toastLangSaveFailed: 'Gagal menyimpan bahasa',

  // Toast App
  toastNewChat: 'Memulai chat baru',
  toastGhost: 'Mode Hantu diaktifkan',
  toastDark: 'Tema Gelap diaktifkan!',
  toastLight: 'Tema Terang diaktifkan!',
  toastSaved: 'Tersimpan di Perpustakaan!',
} as const;

export type TKey = keyof typeof id;

const en: Record<TKey, string> = {
  // Profile
  premiumDesc: 'Unlimited Intelligence Access',
  upgrade: 'Upgrade',
  signInGoogle: 'Sign in with Google',
  guest: 'Guest User',
  sectionGeneral: 'General',
  appearance: 'Appearance',
  haptics: 'Haptics',
  language: 'Language',
  usage: 'Usage & Analytics',
  sectionEcosystem: 'Ecosystem',
  memory: 'Cylen Memory',
  customize: 'Customize Cylen',
  personalIntel: 'Personal Intelligence',
  sectionData: 'Data & Privacy',
  security: 'Security',
  privacyPolicy: 'Privacy Policy',
  exportData: 'Export Data',
  sectionAccount: 'Account',
  about: 'About',
  reportProblem: 'Report a Problem',
  signOut: 'Sign out',
  chooseLanguage: 'Choose Language',
  cancel: 'Cancel',

  // Profile toasts
  toastSignedIn: 'Signed in',
  toastSignInFailed: 'Sign in failed',
  toastSignedOut: 'Signed out',
  toastSignOutFailed: 'Sign out failed',
  toastPhotoUpdated: 'Profile photo updated',
  toastPhotoSaveFailed: 'Failed to save photo',
  toastPhotoProcessFailed: 'Failed to process photo',
  toastPhotoDeleted: 'Profile photo removed',
  toastPhotoDeleteFailed: 'Failed to remove photo',
  toastNameEmpty: 'Name cannot be empty',
  toastNameUpdated: 'Name updated',
  toastNameSaveFailed: 'Failed to save name',
  toastLangChanged: 'Language changed to {name}',
  toastLangSaveFailed: 'Failed to save language',

  // App toasts
  toastNewChat: 'Starting a new chat',
  toastGhost: 'Ghost mode enabled',
  toastDark: 'Dark theme enabled!',
  toastLight: 'Light theme enabled!',
  toastSaved: 'Saved to Library!',
};

const RTL = new Set(['ar', 'he', 'fa', 'ur']);

export const normalizeLang = (l: unknown): Lang =>
  typeof l === 'string' && l.trim() ? l.trim() : 'id';

/** Dipertahankan supaya languages.ts versi lama tetap jalan. Tidak melakukan apa-apa (semua statis). */
export async function loadLanguage(_code?: string): Promise<boolean> {
  return true;
}

/** Terjemahan tanpa hook — buat dipakai di dalam handler/callback. */
export function translate(lang: Lang, key: TKey, vars?: Record<string, string | number>): string {
  let s =
    (lang === 'id' ? id[key] : undefined) ??
    (LOCALES[lang]?.app?.[key] as string | undefined) ??
    en[key] ??
    id[key] ??
    key;
  if (vars) for (const k of Object.keys(vars)) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

/**
 * Hook terjemahan kamus pusat. Bahasa diambil dari profile.lang, jadi begitu user ganti bahasa,
 * SEMUA komponen yang pakai useT() ikut berubah.
 */
export function useT() {
  const { profile } = useProfile();
  const lang = normalizeLang(profile.lang);
  useLocaleReady(lang);
  const ready = !!LOCALES[lang];
  useEffect(() => {
    if (typeof document !== 'undefined') applyRtlStyles(RTL.has(lang.split('-')[0]));
  }, [lang]);
  const t = useCallback(
    (key: TKey, vars?: Record<string, string | number>) => translate(lang, key, vars),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, ready]
  );
  return { t, lang };
}

// ─────────────────────────────────────────────
// TEXT PER HALAMAN
// ─────────────────────────────────────────────
const flatten = (v: any, path = '', out: Record<string, string> = {}): Record<string, string> => {
  if (typeof v === 'string') out[path] = v;
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, path ? `${path}.${i}` : String(i), out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) flatten(v[k], path ? `${path}.${k}` : k, out);
  return out;
};

const rebuild = (v: any, bundle: Record<string, string>, path = ''): any => {
  if (typeof v === 'string') return bundle[path] ?? v;
  if (Array.isArray(v)) return v.map((x, i) => rebuild(x, bundle, path ? `${path}.${i}` : String(i)));
  if (v && typeof v === 'object') {
    const o: any = {};
    for (const k of Object.keys(v)) o[k] = rebuild(v[k], bundle, path ? `${path}.${k}` : k);
    return o;
  }
  return v;
};

/**
 * const tx = usePageText('nama-halaman', TEXT);
 * - id → TEXT.id, en → TEXT.en
 * - bahasa lain → terjemahan dari locales*.ts, bagian yang belum ada tampil Inggris
 */
export function usePageText<T extends Record<string, any>>(ns: string, texts: Record<string, T>): T {
  const { profile } = useProfile();
  const lang = normalizeLang(profile.lang);
  const src = (texts.en ?? texts.id) as T;
  useLocaleReady(lang);
  const ready = !!LOCALES[lang];
  // arah tulisan (RTL untuk ar/he/fa/ur) ikut diatur juga di sini, supaya komponen yang selalu tampil (Header/Sidebar) ikut membalik
  useEffect(() => {
    if (typeof document !== 'undefined') applyRtlStyles(RTL.has(lang.split('-')[0]));
  }, [lang]);
  return useMemo(() => {
    if (lang === 'id') return (texts.id ?? src) as T;
    if (lang === 'en') return src;
    const loc = LOCALES[lang]?.[ns];
    return loc ? (rebuild(src, flatten(loc)) as T) : src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, ns, src, ready]);
}
