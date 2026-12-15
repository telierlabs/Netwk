// src/lib/webSearch.ts
// Pencarian web umum lewat mesin sendiri (api/web-tools?op=web): gratis, tanpa API key.
// Hasilnya ditempel ke pesan, jadi model AI apa pun (GPT, DeepSeek, Claude, Gemini, dll) bisa memakainya.

export interface WebHit { title: string; url: string; site: string; description?: string; date?: string }

export async function fetchWeb(query: string): Promise<WebHit[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 150);
  if (q.length < 3) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(`/api/web-tools?op=web&q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
    const d: any = r.ok ? await r.json() : null;
    return Array.isArray(d?.items) ? d.items : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function webContext(items: WebHit[]): string {
  if (items.length === 0) return '';
  return '\n\n=== HASIL PENCARIAN WEB (baru saja diambil) ===\nPakai data ini untuk fakta terbaru. Kalau jawabannya tidak ada di sini, bilang terus terang, jangan mengarang.\n\n'
    + items.slice(0, 6).map((x, i) =>
      `${i + 1}. ${x.title} — ${x.site}${x.date ? ` (${x.date})` : ''}${x.description ? `\n${x.description.slice(0, 280)}` : ''}\nURL: ${x.url}`
    ).join('\n\n');
}
