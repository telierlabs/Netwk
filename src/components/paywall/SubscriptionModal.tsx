import React, { useCallback, useEffect, useRef, useState } from 'react';
import { extraLabel, firstNoteText } from '../../lib/paywallExtra';
import {
  X,
  Zap,
  MessageSquare,
  Image as ImageIcon,
  FileText,
  Code,
  Video,
  Sparkles,
  Search,
  Mic,
  BarChart3,
  Users,
  Clock,
  SlidersHorizontal,
  Library,
  Bot,
  Brain,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { usePageText, useT } from '../../lib/i18n';
import { SUB_NS, SUB_TEXT, SubKey } from '../../lib/subText';
// ── BARU: ambil token login Firebase buat dikirim ke /api/checkout
import { auth } from '../../lib/firebase';

interface SubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Feature = { icon: React.ElementType; k: SubKey | ExtraKey };

// Teks manfaat tambahan (ditaruh di sini supaya tidak perlu mengubah subText.ts)
const EXTRA = {
  xChatMore:  { id: 'Percakapan lebih banyak',            en: 'More conversations' },
  xModelsAdv: { id: 'Akses berbagai AI lebih canggih',    en: 'Access to more advanced AIs' },
  xAgent:     { id: 'Akses ke AI agen',                   en: 'Access to AI agents' },
  xAgentMore: { id: 'AI agen lebih banyak',               en: 'More AI agent usage' },
  xMem:       { id: 'Memori',                             en: 'Memory' },
  xMemMore:   { id: 'Memori lebih besar',                 en: 'Larger memory' },
} as const;
type ExtraKey = keyof typeof EXTRA;
const isExtra = (k: string): k is ExtraKey => k in EXTRA;
type TierId = 'lite' | 'plus' | 'pro';
type Period = 'weekly' | 'monthly';

const LOGO_SRC = '/82374-removebg-preview.png';
const GAP = 12;

const TIERS: {
  id: TierId;
  name: string;
  intro: SubKey;
  big: SubKey;
  sub: SubKey;
  badge?: SubKey;
  ai: Feature[];
  more: Feature[];
  weekly: number;
  monthly: number;
}[] = [
  {
    id: 'lite',
    name: 'Lite',
    intro: 'liteIntro',
    big: 'liteBig',
    sub: 'liteSub',
    ai: [
      { icon: MessageSquare, k: 'f1' },
      { icon: ImageIcon, k: 'f2' },
      { icon: FileText, k: 'f3' },
      { icon: Code, k: 'f4' },
      { icon: Video, k: 'f5' },
      { icon: Sparkles, k: 'f6' },
      { icon: Mic, k: 'f7' },
      { icon: BarChart3, k: 'f8' },
      { icon: Search, k: 'f9' },
      { icon: Bot, k: 'xAgent' },
      { icon: Brain, k: 'xMem' },
    ],
    more: [
      { icon: BarChart3, k: 'f10' },
      { icon: Users, k: 'f11' },
      { icon: Clock, k: 'f12' },
      { icon: SlidersHorizontal, k: 'f13' },
      { icon: Library, k: 'f14' },
    ],
    weekly: 169000,
    monthly: 725000,
  },
  {
    id: 'plus',
    name: 'Plus',
    intro: 'plusIntro',
    big: 'plusBig',
    sub: 'plusSub',
    badge: 'badge',
    ai: [
      { icon: MessageSquare, k: 'xChatMore' },
      { icon: ImageIcon, k: 'f2' },
      { icon: Video, k: 'f15' },
      { icon: FileText, k: 'f16' },
      { icon: Code, k: 'f4' },
      { icon: Sparkles, k: 'xModelsAdv' },
      { icon: Mic, k: 'f17' },
      { icon: BarChart3, k: 'f18' },
      { icon: Zap, k: 'f19' },
      { icon: Search, k: 'f9' },
      { icon: Search, k: 'f20' },
      { icon: Bot, k: 'xAgentMore' },
      { icon: Brain, k: 'xMemMore' },
    ],
    more: [
      { icon: BarChart3, k: 'f10' },
      { icon: Users, k: 'f11' },
      { icon: Clock, k: 'f12' },
      { icon: SlidersHorizontal, k: 'f13' },
      { icon: Library, k: 'f14' },
    ],
    weekly: 249000,
    monthly: 1067000,
  },
  {
    id: 'pro',
    name: 'Pro',
    intro: 'proIntro',
    big: 'proBig',
    sub: 'proSub',
    ai: [
      { icon: Sparkles, k: 'f21' },
      { icon: Zap, k: 'f22' },
      { icon: Zap, k: 'f23' },
      { icon: Library, k: 'f24' },
    ],
    more: [],
    weekly: 379000,
    monthly: 1625000,
  },
];

const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID');

const stepOf = (el: HTMLDivElement) => {
  const first = el.firstElementChild as HTMLElement | null;
  return first ? first.offsetWidth + GAP : 1;
};

// ── Harga resmi dari server (termasuk diskon bulan pertama, sekali per akun). Kalau gagal diambil, harga di TIERS dipakai.
interface Quote { firstMonth: boolean; discount: number; prices: Record<string, { weekly: number; monthly: number; monthlyFirst: number }> }

async function fetchQuote(): Promise<Quote | null> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return null;
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'quote' }),
    });
    if (!res.ok) return null;
    return (await res.json()) as Quote;
  } catch {
    return null;
  }
}

// Harga diambil lebih awal (saat user sudah login) dan disimpan, jadi waktu halaman langganan dibuka harganya
// langsung benar, tidak berubah sesaat setelah muncul. Disegarkan diam-diam tiap dibuka kalau sudah lewat 2 menit.
let quoteCache: { q: Quote; at: number } | null = null;
export function prefetchQuote(): void {
  if (quoteCache && Date.now() - quoteCache.at < 120_000) return;
  fetchQuote().then((r) => { if (r) quoteCache = { q: r, at: Date.now() }; });
}

function useQuote(isOpen: boolean): Quote | null {
  const [q, setQ] = useState<Quote | null>(quoteCache ? quoteCache.q : null);
  useEffect(() => {
    if (!isOpen) return;
    let on = true;
    if (quoteCache) setQ(quoteCache.q);
    if (quoteCache && Date.now() - quoteCache.at < 120_000) return () => { on = false; };
    fetchQuote().then((r) => { if (r) quoteCache = { q: r, at: Date.now() }; if (on) setQ(r); });
    return () => { on = false; };
  }, [isOpen]);
  return q;
}

type TierLite = { id: TierId; weekly: number; monthly: number };
const normalMonthly = (t: TierLite, q: Quote | null) => q?.prices?.[t.id]?.monthly ?? t.monthly;
const isFirstMonth = (period: Period, q: Quote | null) => period === 'monthly' && !!q?.firstMonth;
function priceOf(t: TierLite, period: Period, q: Quote | null): number {
  const p = q?.prices?.[t.id];
  if (period === 'weekly') return p?.weekly ?? t.weekly;
  return isFirstMonth(period, q) ? (p?.monthlyFirst ?? t.monthly) : normalMonthly(t, q);
}
// Teks kecil di bawah harga saat diskon bulan pertama aktif
function firstNote(t: TierLite, q: Quote | null, lang: string | undefined): string {
  const pct = Math.round((q?.discount ?? 0.21) * 100);
  return firstNoteText(lang, pct, rp(normalMonthly(t, q)));
}

// ── BARU: satu fungsi checkout dipakai desktop & HP.
// Kirim token login ke server, server balikin link bayar DOKU.
async function createCheckout(planId: TierId, period: Period): Promise<{ redirect_url?: string; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { error: 'Silakan login dulu' };
  const res = await fetch('/api/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ planId, period }),
  });
  return res.json();
}

// ══════════════════════════════════════════════════════════════════════
//  VERSI DESKTOP
// ══════════════════════════════════════════════════════════════════════
const DesktopSubscriptionModal: React.FC<SubscriptionModalProps> = ({ isOpen, onClose }) => {
  const tx = usePageText(SUB_NS, SUB_TEXT);
  const { lang } = useT();
  const label = (k: SubKey | ExtraKey) => (isExtra(k) ? extraLabel(lang, k) : tx[k]);
  const [period, setPeriod] = useState<Period>('weekly');
  const [nav, setNav] = useState({ active: 0, canPrev: false, canNext: false, scrollable: false });
  const [loadingTier, setLoadingTier] = useState<string | null>(null);
  const quote = useQuote(isOpen);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ down: false, moved: false, startX: 0, startLeft: 0, dx: 0, id: 0 });
  const suppressClick = useRef(false);

  const handleUpgrade = async (planId: TierId) => {
    try {
      setLoadingTier(planId);
      const data = await createCheckout(planId, period);
      if (data.redirect_url) {
        window.location.href = data.redirect_url;
      } else {
        alert(data.error || tx.payErr);
      }
    } catch (error) {
      console.error(error);
      alert(tx.sysErr);
    } finally {
      setLoadingTier(null);
    }
  };

  const updateNav = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const scrollable = el.scrollWidth > el.clientWidth + 2;
    const canPrev = el.scrollLeft > 4;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    const raw = Math.round(el.scrollLeft / stepOf(el));
    const active = atEnd && scrollable ? TIERS.length - 1 : Math.min(TIERS.length - 1, raw);
    setNav(prev =>
      prev.active === active && prev.canPrev === canPrev && prev.canNext === (scrollable && !atEnd) && prev.scrollable === scrollable
        ? prev
        : { active, canPrev, canNext: scrollable && !atEnd, scrollable }
    );
  }, []);

  const goTo = useCallback((i: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    const idx = Math.max(0, Math.min(TIERS.length - 1, i));
    el.scrollTo({ left: idx * stepOf(el), behavior: 'smooth' });
  }, []);

  const move = useCallback((dir: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    goTo(Math.round(el.scrollLeft / stepOf(el)) + dir);
  }, [goTo]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') move(1);
      else if (e.key === 'ArrowLeft') move(-1);
    };
    window.addEventListener('keydown', onKey);
    const el = scrollerRef.current;
    let ro: ResizeObserver | undefined;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateNav);
      ro.observe(el);
    }
    updateNav();
    return () => {
      window.removeEventListener('keydown', onKey);
      ro?.disconnect();
    };
  }, [isOpen, onClose, move, updateNav]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = scrollerRef.current;
    if (!el) return;
    drag.current = { down: true, moved: false, startX: e.clientX, startLeft: el.scrollLeft, dx: 0, id: e.pointerId };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d.down) return;
    const el = scrollerRef.current;
    if (!el) return;
    d.dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(d.dx) > 5) {
      d.moved = true;
      el.style.scrollSnapType = 'none';
      el.style.cursor = 'grabbing';
      try { el.setPointerCapture(d.id); } catch { /* abaikan */ }
    }
    if (d.moved) el.scrollLeft = d.startLeft - d.dx;
  };

  const endDrag = () => {
    const d = drag.current;
    if (!d.down) return;
    d.down = false;
    const el = scrollerRef.current;
    if (!el || !d.moved) return;
    el.style.cursor = '';
    el.style.scrollSnapType = 'x mandatory';
    const base = Math.round(d.startLeft / stepOf(el));
    goTo(base + (d.dx < -50 ? 1 : d.dx > 50 ? -1 : 0));
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  };

  if (!isOpen) return null;

  const periodLabel = period === 'weekly' ? tx.perWeek : tx.perMonth;

  const renderList = (items: Feature[]) => (
    <ul className="list-none p-0 m-0">
      {items.map((f) => {
        const Icon = f.icon;
        return (
          <li key={f.k} className="flex items-start gap-3 py-[6px] text-[13.5px] leading-snug text-[var(--text)]">
            <Icon size={16} strokeWidth={1.8} className="flex-none mt-[1px] text-[var(--text)]" />
            <span>{label(f.k)}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/55 font-sans"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="presentation"
    >
      <style>{`
        @keyframes sub-pop { from { opacity: 0; transform: translateY(14px) scale(.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
        .sub-scroller::-webkit-scrollbar { display: none; }
        @media (prefers-reduced-motion: reduce) { .sub-modal { animation: none !important; } }
      `}</style>

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${tx.t1} ${tx.t2}`}
        className="sub-modal relative flex flex-col w-full max-w-[880px] max-h-[calc(100dvh-24px)] sm:max-h-[calc(100dvh-48px)] rounded-[28px] bg-[var(--bg)] text-[var(--text)] shadow-2xl border border-[var(--bd)] overflow-hidden"
        style={{ animation: 'sub-pop .28s cubic-bezier(.2,.9,.2,1)' }}
      >
        <button
          onClick={onClose}
          aria-label={tx.close}
          className="absolute top-4 right-4 z-20 w-8 h-8 rounded-full bg-[var(--sf)] text-[var(--text)] flex items-center justify-center hover:bg-[var(--ib)] transition-colors"
        >
          <X size={16} strokeWidth={2.4} />
        </button>

        <div className="flex-none flex flex-col items-center px-6 pt-7 pb-4">
          <div
            role="img"
            aria-label="Cylen"
            style={{
              width: 34,
              height: 34,
              backgroundColor: 'var(--text)',
              WebkitMaskImage: `url(${LOGO_SRC})`,
              WebkitMaskSize: 'contain',
              WebkitMaskRepeat: 'no-repeat',
              WebkitMaskPosition: 'center',
              maskImage: `url(${LOGO_SRC})`,
              maskSize: 'contain',
              maskRepeat: 'no-repeat',
              maskPosition: 'center',
            }}
          />
          <h1 className="mt-3 text-center text-[24px] sm:text-[28px] font-semibold leading-tight tracking-tight">
            {tx.t1} {tx.t2}
          </h1>

          <div role="tablist" aria-label={tx.plans} className="mt-4 flex bg-[var(--sf)] rounded-full p-[3px] gap-[2px]">
            {(['weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={period === p}
                onClick={() => setPeriod(p)}
                className={`px-4 py-[6px] rounded-full text-[13px] font-semibold transition-colors ${
                  period === p ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm' : 'text-[var(--mu)] hover:text-[var(--text)]'
                }`}
              >
                {p === 'weekly' ? tx.weekly : tx.monthly}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pb-3">
          <div className="relative">
            <div
              ref={scrollerRef}
              onScroll={updateNav}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onClickCapture={(e) => { if (suppressClick.current) { e.preventDefault(); e.stopPropagation(); } }}
              className="sub-scroller flex overflow-x-auto select-none"
              style={{
                gap: GAP,
                padding: '4px 0 8px 20px',
                scrollSnapType: 'x mandatory',
                scrollPaddingLeft: 20,
                scrollbarWidth: 'none',
                WebkitOverflowScrolling: 'touch',
                cursor: nav.scrollable ? 'grab' : 'default',
              }}
            >
              {TIERS.map((t) => {
                const price = priceOf(t, period, quote);
                const primary = !!t.badge;
                const isLoading = loadingTier === t.id;
                return (
                  <article
                    key={t.id}
                    className="flex-none w-[300px] max-w-[82%] rounded-[22px] bg-[var(--sf)] p-5 flex flex-col"
                    style={{ scrollSnapAlign: 'start' }}
                  >
                    <div className="flex items-center justify-between h-6">
                      <span className="text-[15px] font-semibold">{t.name}</span>
                      {t.badge && (
                        <span className="text-[11.5px] bg-[var(--ib)] rounded-full px-2.5 py-[3px] text-[var(--text)]">{tx[t.badge]}</span>
                      )}
                    </div>

                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="text-[32px] font-semibold tracking-tight leading-none tabular-nums">{rp(price)}</span>
                      <span className="text-[13px] text-[var(--mu)]">/{periodLabel}</span>
                    </div>
                    <p className="mt-2 mb-4 text-[12.5px] text-[var(--mu)]">
                      {isFirstMonth(period, quote) ? firstNote(t, quote, lang) : period === 'weekly' ? tx.flex : tx.save}
                    </p>

                    <button
                      onClick={() => handleUpgrade(t.id)}
                      disabled={isLoading}
                      className={`w-full py-3 rounded-full text-[14.5px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50 ${
                        primary ? 'bg-[var(--ac)] text-[var(--at)]' : 'bg-[var(--ib)] text-[var(--text)]'
                      }`}
                    >
                      {isLoading ? tx.busy : tx.get.split('{n}').join(t.name)}
                    </button>

                    <div className="mt-5 text-[12.5px] text-[var(--mu)]">{tx[t.intro]}</div>
                    <div className="mt-1 text-[22px] font-semibold leading-tight">{tx[t.big]}</div>
                    <div className="text-[13px] text-[var(--text)] mb-3">{tx[t.sub]}</div>

                    <div className="text-[12.5px] text-[var(--mu)] py-2 border-b border-[var(--bd)]">{tx.aiHead}</div>
                    {renderList(t.ai)}

                    {t.more.length > 0 && (
                      <>
                        <div className="text-[12.5px] text-[var(--mu)] py-2 border-b border-[var(--bd)] mt-2">{tx.moreHead}</div>
                        {renderList(t.more)}
                      </>
                    )}
                  </article>
                );
              })}
              <div className="flex-none w-2" aria-hidden="true" />
            </div>

            {nav.canPrev && (
              <button
                onClick={() => move(-1)}
                aria-label={tx.plans}
                className="absolute left-3 top-[42%] w-9 h-9 rounded-full bg-[var(--text)] text-[var(--bg)] flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-transform"
              >
                <ChevronLeft size={18} strokeWidth={2.6} />
              </button>
            )}
            {nav.canNext && (
              <button
                onClick={() => move(1)}
                aria-label={tx.plans}
                className="absolute right-3 top-[42%] w-9 h-9 rounded-full bg-[var(--text)] text-[var(--bg)] flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-transform"
              >
                <ChevronRight size={18} strokeWidth={2.6} />
              </button>
            )}
          </div>

          {nav.scrollable && (
            <div className="flex items-center justify-center gap-1.5 mt-2" role="tablist" aria-label={tx.plans}>
              {TIERS.map((t, i) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={nav.active === i}
                  aria-label={`${tx.plans} ${t.name}`}
                  onClick={() => goTo(i)}
                  className={`h-[6px] rounded-full transition-all ${nav.active === i ? 'w-5 bg-[var(--text)]' : 'w-[6px] bg-[var(--text)]/25 hover:bg-[var(--text)]/45'}`}
                />
              ))}
            </div>
          )}
        </div>

        <p className="flex-none px-6 py-3 text-center text-[11px] leading-snug text-[var(--mu)] border-t border-[var(--bd)]">
          {tx.tax}
        </p>
      </div>
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════
//  VERSI HP
// ══════════════════════════════════════════════════════════════════════
const MobileSubscriptionModal: React.FC<SubscriptionModalProps> = ({ isOpen, onClose }) => {
  const [tierId, setTierId] = useState<TierId>('plus');
  const [period, setPeriod] = useState<Period>('weekly');
  const [isLoading, setIsLoading] = useState(false);
  const tx = usePageText(SUB_NS, SUB_TEXT);
  const { lang } = useT();
  const label = (k: SubKey | ExtraKey) => (isExtra(k) ? extraLabel(lang, k) : tx[k]);
  const quote = useQuote(isOpen);

  if (!isOpen) return null;

  const tier = TIERS.find((t) => t.id === tierId)!;
  const price = priceOf(tier, period, quote);
  const periodLabel = period === 'weekly' ? tx.perWeek : tx.perMonth;

  const handleUpgrade = async () => {
    try {
      setIsLoading(true);
      const data = await createCheckout(tier.id, period);
      if (data.redirect_url) {
        window.location.href = data.redirect_url;
      } else {
        alert(data.error || tx.payErr);
      }
    } catch (error) {
      console.error(error);
      alert(tx.sysErr);
    } finally {
      setIsLoading(false);
    }
  };

  const renderList = (items: Feature[]) => (
    <ul className="list-none p-0 m-0">
      {items.map((f) => {
        const Icon = f.icon;
        return (
          <li key={f.k} className="flex items-center gap-3 py-[7px] text-[14px] text-[var(--text)]">
            <Icon size={17} strokeWidth={1.8} className="flex-none text-[var(--text)]" />
            <span>{label(f.k)}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="fixed inset-0 z-[9999] bg-[var(--bg)] text-[var(--text)] flex flex-col font-sans overflow-hidden">
      <div className="flex-none relative flex items-center justify-center h-12 px-3">
        <button
          onClick={onClose}
          aria-label={tx.close}
          className="absolute left-3 w-8 h-8 rounded-full bg-[var(--sf)] text-[var(--text)] flex items-center justify-center hover:bg-[var(--ib)]"
        >
          <X size={16} strokeWidth={2.4} />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex flex-col max-w-[520px] w-full mx-auto px-2 pb-3">
        <div className="flex flex-col items-center mt-6 mb-2">
          <div className="flex items-center gap-3 mb-3">
            <div
              role="img"
              aria-label="Cylen"
              style={{
                width: 30,
                height: 30,
                backgroundColor: 'var(--text)',
                WebkitMaskImage: `url(${LOGO_SRC})`,
                WebkitMaskSize: 'contain',
                WebkitMaskRepeat: 'no-repeat',
                WebkitMaskPosition: 'center',
                maskImage: `url(${LOGO_SRC})`,
                maskSize: 'contain',
                maskRepeat: 'no-repeat',
                maskPosition: 'center',
              }}
            />
            <Users size={20} strokeWidth={2} className="text-[var(--text)]" />
            <Clock size={20} strokeWidth={2} className="text-[var(--text)]" />
          </div>
          <h1 className="text-center text-[20px] font-semibold leading-tight">
            {tx.t1}
            <br />
            {tx.t2}
          </h1>
        </div>

        <div className="bg-[var(--sf)] rounded-[20px] p-2 flex-1 min-h-0 flex flex-col">
          <div className="flex bg-[var(--bg)] rounded-full p-[3px] gap-[2px] flex-none">
            {TIERS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={t.id === tierId}
                onClick={() => setTierId(t.id)}
                className={`flex-1 py-[7px] rounded-full text-[14px] font-semibold ${
                  t.id === tierId ? 'bg-[var(--ib)] text-[var(--text)]' : 'text-[var(--mu)]'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>

          <div className="px-2.5 pt-2 pb-1 flex-1 min-h-0 overflow-y-auto">
            <div className="flex justify-between items-center text-[13px] text-[var(--mu)]">
              <span>{tx[tier.intro]}</span>
              {tier.badge && (
                <span className="text-[11.5px] bg-[var(--ib)] rounded-full px-2.5 py-[3px] text-[var(--text)]">
                  {tx[tier.badge]}
                </span>
              )}
            </div>
            <div className="text-[24px] font-semibold mt-1">{tx[tier.big]}</div>
            <div className="text-[13px] mb-2">{tx[tier.sub]}</div>

            <div className="text-[12.5px] text-[var(--mu)] py-2 border-b border-[var(--bd)]">{tx.aiHead}</div>
            {renderList(tier.ai)}

            {tier.more.length > 0 && (
              <>
                <div className="text-[12.5px] text-[var(--mu)] py-2 border-b border-[var(--bd)] mt-1">
                  {tx.moreHead}
                </div>
                {renderList(tier.more)}
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-2 flex-none">
          {(['weekly', 'monthly'] as const).map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={`text-left rounded-2xl border-[1.5px] px-3 py-2.5 ${
                period === p ? 'border-[var(--text)] bg-[var(--cd)]' : 'border-[var(--bd)]'
              }`}
            >
              <div className="text-[18px] font-semibold">
                {rp(priceOf(tier, p, quote))}{' '}
                <span className="text-[12.5px] font-normal text-[var(--mu)]">
                  {p === 'weekly' ? tx.weeklyAdj : tx.monthlyAdj}
                </span>
              </div>
              <div className="text-[12px] text-[var(--mu)] mt-0.5">
                {isFirstMonth(p, quote) ? firstNote(tier, quote, lang) : p === 'weekly' ? tx.flex : tx.save}
              </div>
            </button>
          ))}
        </div>

        <p className="text-center text-[12.5px] text-[var(--mu)] mt-2 flex-none">
          {isFirstMonth(period, quote)
            ? firstNote(tier, quote, lang)
            : tx.renew.split('{p}').join(rp(price)).split('{u}').join(periodLabel)}
        </p>

        <button
          onClick={handleUpgrade}
          disabled={isLoading}
          className="flex-none mt-2 w-full py-3.5 bg-[var(--ac)] text-[var(--at)] rounded-full font-semibold text-[15.5px] disabled:opacity-50"
        >
          {isLoading ? tx.busy : tx.claim}
        </button>

        <p className="flex-none text-center text-[10.5px] text-[var(--mu)] mt-2 leading-snug">
          {tx.tax}
        </p>
      </div>
    </div>
  );
};

const isMobileDevice = (): boolean => {
  const touchScreen = window.matchMedia('(pointer: coarse)').matches;
  const smallScreen = window.matchMedia('(max-width: 768px)').matches;
  const mobileUA = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return [touchScreen, smallScreen, mobileUA].filter(Boolean).length >= 2;
};

export const SubscriptionModal: React.FC<SubscriptionModalProps> = (props) => {
  const [isDesktop] = useState(() => typeof window !== 'undefined' && !isMobileDevice());
  return isDesktop ? <DesktopSubscriptionModal {...props} /> : <MobileSubscriptionModal {...props} />;
};
