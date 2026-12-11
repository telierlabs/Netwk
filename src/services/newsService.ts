// Berita sekarang diambil lewat server (/api/ai, kind "news"): kunci GNews tidak ada lagi di browser.
import { auth } from '../lib/firebase';

export interface NewsArticle {
  title: string;
  description: string;
  content: string;
  url: string;
  image: string;
  publishedAt: string;
  source: {
    name: string;
    url: string;
  };
}

export async function fetchRealtimeNews(query: string = 'terkini'): Promise<NewsArticle[]> {
  try {
    const token = await auth?.currentUser?.getIdToken();
    if (!token) return [];
    const response = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ kind: 'news', query }),
    });
    if (!response.ok) throw new Error(`News Error: ${response.status}`);
    const data = await response.json();

    // Filter: pastikan semua artikel punya URL artikel langsung yang valid
    const articles = (data.articles || []).filter((a: NewsArticle) => {
      if (!a.url || !a.title) return false;
      try {
        const u = new URL(a.url);
        // Buang kalau URL-nya cuma homepage (path terlalu pendek)
        return u.pathname.length > 5;
      } catch { return false; }
    });

    console.log(`[News] Berhasil narik ${articles.length} berita untuk query: "${query}"`);
    return articles;
  } catch (error) {
    console.error('[News] Gagal narik berita:', error);
    return [];
  }
}
