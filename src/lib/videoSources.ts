// ─────────────────────────────────────────────
// VIDEO SOURCES — src/lib/videoSources.ts  (FILE BARU)
// Fallback tampilan untuk jawaban yang punya kartu video (msg.media) tapi msg.sources-nya kosong
// (chat lama, dibuat sebelum video dicatat sebagai sumber). Dari kartu video dibuat:
//   • daftar sumber  → tombol "N sumber" di bawah jawaban
//   • sitasi         → pil sumber per paragraf (paragraf yang membahas judul videonya)
// Jawaban yang sudah punya msg.sources TIDAK diubah sama sekali.
// ─────────────────────────────────────────────

export interface VSource { title: string; url: string; srcType: string }
export interface VCitation { end: number; ids: number[] }

const STOP = new Set(['yang', 'dan', 'untuk', 'dengan', 'dari', 'pada', 'akan', 'oleh', 'dalam', 'juga', 'bagi', 'atau', 'saat', 'telah', 'sudah', 'sedang', 'adalah', 'tersebut', 'ini', 'itu', 'para', 'serta', 'hingga', 'agar', 'bisa', 'with', 'from', 'that', 'this', 'your']);
const tokens = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9À-ɏ\s]/gi, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w)));

/** Kartu video di msg.media ({ t: 'video', title, url, ... }) → daftar sumber. */
export function videoSourcesFromMedia(media: any[] | undefined): VSource[] {
  const out: VSource[] = [];
  const seen = new Set<string>();
  for (const m of media || []) {
    if (m?.t !== 'video' || typeof m.url !== 'string' || seen.has(m.url)) continue;
    seen.add(m.url);
    out.push({ title: String(m.title || ''), url: m.url, srcType: 'web' });
  }
  return out;
}

/** Sitasi per paragraf: paragraf yang memuat kata-kata judul sebuah video mendapat pil video itu. */
export function videoCitations(text: string, sources: VSource[]): VCitation[] {
  const out: VCitation[] = [];
  if (!text || sources.length === 0) return out;
  const handle = (s: number, e: number) => {
    const raw = text.slice(s, e);
    const t = raw.trim();
    if (!t) return;
    const start = s + (raw.length - raw.trimStart().length);
    if (t.length < 50 || /^(#|\||>|---|\*\*\*|!\[|```)/.test(t)) return;
    const bt = tokens(t);
    const scored: { id: number; r: number }[] = [];
    sources.forEach((src, id) => {
      const tt = Array.from(tokens(src.title));
      if (tt.length < 2) return;
      let hit = 0;
      for (const w of tt) if (bt.has(w)) hit++;
      const r = hit / tt.length;
      if (hit >= 3 || (hit >= 2 && r >= 0.4)) scored.push({ id, r });
    });
    if (scored.length === 0) return;
    scored.sort((a, b) => b.r - a.r);
    out.push({ end: start + t.length, ids: scored.slice(0, 3).map(x => x.id) });
  };
  let pos = 0;
  const re = /\n{2,}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) { handle(pos, m.index); pos = m.index + m[0].length; }
  handle(pos, text.length);
  return out;
}

/** Sumber + sitasi yang dipakai bubble: kalau pesan sudah punya sumber → apa adanya; kalau kosong tapi ada kartu video → dari kartu video. */
export function withVideoSources(msg: any, text: string): { sources: any; citations: any } {
  if (Array.isArray(msg?.sources) && msg.sources.length > 0) return { sources: msg.sources, citations: msg.citations };
  const vs = videoSourcesFromMedia(msg?.media);
  if (vs.length === 0) return { sources: msg?.sources, citations: msg?.citations };
  return { sources: vs, citations: videoCitations(text, vs) };
}
