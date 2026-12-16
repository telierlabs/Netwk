// ─────────────────────────────────────────────
// SOURCE UTILS — src/components/chat/components/search/sourceUtils.ts
// Ambil domain & tampilan (judul/subjudul) dari sumber pencarian.
//
// Kenapa perlu: di useChat, link `vertexaisearch` diganti jadi link pencarian
// Google, jadi kalau domain diambil dari URL hasilnya selalu "google.com".
// Grounding Gemini biasanya mengisi `title` dengan nama domain, jadi domain
// diambil dari title dulu, baru URL.
//
// PERUBAHAN:
//   • BARU: judul bentuk "Judul artikel - detikcom" / "... - BBC" (nama media, bukan domain) sekarang
//     dikenali lewat daftar MEDIA_DOMAINS → logo & nama pada pil sumber muncul benar (dulu jadi huruf / "Sumber").
//   • BARU: getSourceName() = nama media untuk pil sumber (dipakai kalau domain tidak diketahui).
// ─────────────────────────────────────────────

export interface SourceLike {
  title?: string;
  url?: string;
  srcType?: string;
  /** Link redirect asli Gemini (vertexaisearch) — kalau diklik langsung ke artikel. */
  redirect?: string;
}

const DOMAIN_RE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

const normalize = (s: string) => s.trim().toLowerCase().replace(/^www\./, '');

export const looksLikeDomain = (s: string): boolean => DOMAIN_RE.test(normalize(s || ''));

export const isGoogleUrl = (url?: string): boolean => {
  if (!url) return false;
  try {
    return /(^|\.)google\.[a-z.]+$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

// Nama media (huruf kecil, tanpa spasi / titik) → domain. Dipakai kalau judul sumber berakhiran " - NamaMedia".
const MEDIA_DOMAINS: Record<string, string> = {
  detikcom: 'detik.com', detik: 'detik.com', kompascom: 'kompas.com', kompas: 'kompas.com', cnnindonesia: 'cnnindonesia.com',
  tempoco: 'tempo.co', tempo: 'tempo.co', antara: 'antaranews.com', antaranews: 'antaranews.com', bbc: 'bbc.com',
  bbcnewsindonesia: 'bbc.com', bbcindonesia: 'bbc.com', tvrinews: 'tvrinews.com', tvri: 'tvrinews.com', menpan: 'menpan.go.id',
  liputan6: 'liputan6.com', liputan6com: 'liputan6.com', okezone: 'okezone.com', okezonecom: 'okezone.com', suaracom: 'suara.com', suara: 'suara.com',
  kumparan: 'kumparan.com', kumparancom: 'kumparan.com', tribunnews: 'tribunnews.com', tribunnewscom: 'tribunnews.com',
  cnbcindonesia: 'cnbcindonesia.com', bisniscom: 'bisnis.com', bisnis: 'bisnis.com', kontan: 'kontan.co.id', kontanco: 'kontan.co.id',
  katadata: 'katadata.co.id', republika: 'republika.co.id', republikaonline: 'republika.co.id', mediaindonesia: 'mediaindonesia.com',
  metrotvnews: 'metrotvnews.com', metrotvnewscom: 'metrotvnews.com', sindonews: 'sindonews.com', sindonewscom: 'sindonews.com',
  jawapos: 'jawapos.com', jawaposcom: 'jawapos.com', merdeka: 'merdeka.com', merdekacom: 'merdeka.com', viva: 'viva.co.id', vivacoid: 'viva.co.id',
  idntimes: 'idntimes.com', cnn: 'cnn.com', reuters: 'reuters.com', aljazeera: 'aljazeera.com', theguardian: 'theguardian.com',
  thejakartapost: 'thejakartapost.com', jakartapost: 'thejakartapost.com', wikipedia: 'wikipedia.org', youtube: 'youtube.com',
  kemenkeu: 'kemenkeu.go.id', bps: 'bps.go.id', beritasatu: 'beritasatu.com', inews: 'inews.id', inewsid: 'inews.id', pikiranrakyat: 'pikiran-rakyat.com',
};
const mediaKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Bagian nama media di ujung judul: "Judul artikel - detikcom" → "detikcom" (kosong kalau tidak ada). */
function mediaNameFromTitle(title: string): string {
  const parts = (title || '').split(/\s[-|–—·]\s/);
  if (parts.length < 2) return '';
  const last = (parts[parts.length - 1] || '').trim();
  return last.length >= 2 && last.length <= 40 ? last : '';
}

export function getSourceDomain(src: SourceLike): string {
  const title = src.title || '';

  // 1) title berisi domain (kasus umum grounding Gemini)
  if (looksLikeDomain(title)) return normalize(title);

  // 2) URL asli (kasus GNews / sumber manual), asal bukan link Google
  if (src.url && !isGoogleUrl(src.url)) {
    try {
      const host = normalize(new URL(src.url).hostname);
      if (host) return host;
    } catch {
      /* abaikan */
    }
  }

  // 3) judul bentuk "Judul artikel - kompas.com"
  const parts = title.split(/\s[-|–]\s/);
  const last = parts[parts.length - 1] || '';
  if (parts.length > 1 && looksLikeDomain(last)) return normalize(last);

  // 4) BARU: judul bentuk "Judul artikel - detikcom" (nama media yang dikenal → domainnya)
  const name = mediaNameFromTitle(title);
  if (name) {
    const k = mediaKey(name);
    const dom = MEDIA_DOMAINS[k] || MEDIA_DOMAINS[Object.keys(MEDIA_DOMAINS).find(m => m.length >= 5 && k.startsWith(m)) || ''];
    if (dom) return dom;
    return name; // media tidak dikenal: pakai namanya (huruf awal nama media di avatar, bukan huruf awal judul)
  }

  return title.trim() || 'sumber';
}

/** Nama media untuk pil sumber kalau domain tidak diketahui ("ANTARA News Kepri"); kosong kalau tidak ada. */
export function getSourceName(src: SourceLike): string {
  return mediaNameFromTitle(src.title || '');
}

/** Domain unik, urutan kemunculan dipertahankan. */
export function uniqueDomains(sources: SourceLike[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of sources || []) {
    const d = getSourceDomain(s);
    if (!seen.has(d)) {
      seen.add(d);
      out.push(d);
    }
  }
  return out;
}

/** Tampilan satu baris sumber di popup. */
export function getSourceView(src: SourceLike): { domain: string; title: string; subtitle: string } {
  const domain = getSourceDomain(src);
  const titleIsDomain = looksLikeDomain(src.title || '');
  return {
    domain,
    title: titleIsDomain || !src.title ? domain : src.title,
    subtitle: titleIsDomain ? (isGoogleUrl(src.url) ? 'Buka lewat pencarian Google' : '') : domain,
  };
}
