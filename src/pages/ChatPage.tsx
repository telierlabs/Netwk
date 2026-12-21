import React, { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';
import { Pin } from 'lucide-react';
import { ChatBubble } from '../components/chat';
import { ChatInput, ChatMode } from '../components/chat/ChatInput';
import { SearchingIndicator } from '../components/chat/components/search/SearchingIndicator';
import type { SearchStage } from '../components/chat/components/search/SearchingIndicator';
import type { LoadingVariant } from '../services/narratorService';
import type { SourceLike } from '../components/chat/components/search/sourceUtils';
import { Message } from '../types';
import { markSendOrigin, flyMessage } from '../lib/sendFly';
import { HelixNote } from '../components/chat/components/docs/DocViews';
import { useDocNote } from '../lib/docNoteStore';
import { usePageText } from '../lib/i18n';
import { NOTICE_NS, NOTICE_TEXT } from '../lib/noticeText';
import { APP_NS, APP_TEXT } from '../lib/appText';
import { useAgentLoad } from '../lib/agentLoadStore';
import { AgentLoadingRow } from '../components/chat/components/search/AgentLoadingRow';
// ── BARU: bahasa profil (buat kalimat bergantian di layar Private Chat)
import { useProfile } from '../hooks/useProfile';

interface ChatPageProps {
  messages: Message[];
  isSending: boolean;
  isSearching: boolean;
  // 🔧 dibuat opsional: App.tsx dulu tidak pernah mengirim prop ini
  webCount?: number;
  postCount?: number;
  // 🔧 BARU: sumber pencarian yang sedang masuk (buat chip domain di loading pencarian)
  searchSources?: SourceLike[];
  // 🔧 BARU: progres loading pencarian (langkah, kata kunci, waktu mulai)
  searchStage?: SearchStage;
  searchQueries?: string[];
  // 🔧 BARU: kalimat loading dari pemahaman model (mis. "mencari berita di teliernews.com")
  searchTopic?: string;
  searchStartedAt?: number | null;
  searchNotes?: string[];
  loadingVariant?: LoadingVariant | null;
  activityStatus?: 'idle' | 'image' | 'pdf' | 'docs' | 'excel' | 'ppt' | 'ebook';
  inputText: string;
  setInputText: (text: string) => void;
  onSend: (images?: string[], pdfs?: { data: string; name: string }[], directText?: string) => void;
  attachedImage: string | null;
  setAttachedImage: (img: string | null) => void;
  onTogglePin: (index: number) => void;
  pinnedMessages: Message[];
  onSaveItem?: (text: string) => void;
  onRetry?: (index?: number) => void;
  desktopWelcomeMode?: boolean;
  mode?: ChatMode;
  onModeChange?: (mode: ChatMode) => void;
  isCanvasActive?: boolean;
  onOpenCanvas?: () => void;
  onCloseCanvas?: () => void;
  onUpgradeClick?: () => void;
  isTemporary?: boolean;
}

// ── FIX LAG: bikin callback yang identitasnya STABIL tapi selalu manggil versi terbaru ──
function useStableCallback<T extends (...args: any[]) => any>(fn: T): T {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback(((...args: any[]) => ref.current(...args)) as T, []);
}

// ── FIX LAG KETIK: ChatBubble dibungkus React.memo.
// Dulu tiap ketikan huruf (inputText berubah) SEMUA bubble + markdown-nya dirender ulang.
// Sekarang bubble yang datanya nggak berubah dilewati. ──
const MemoChatBubble = React.memo(ChatBubble as React.ComponentType<any>);

// ── FAVORIT GAMBAR / VIDEO ──
// Tombol simpan di bubble cuma mengirim TEKS pesan. Gambar / video hasil AI biasanya disimpan di field
// pesan yang terpisah (bukan di teks), jadi dulu yang masuk Perpustakaan cuma kalimatnya → kategori "Teks".
// Di sini media pesan dicari lalu ditempel ke teks sebagai penanda [[image:..]] / [[video:..]],
// supaya classifySavedContent (useSaved.ts) bisa mengenalinya sebagai Gambar / Video.
const isMediaUrl = (u: unknown): u is string => typeof u === 'string' && (/^https?:\/\//i.test(u) || /^data:(image|video)\//i.test(u));

function pickMedia(m: any): { kind: 'image' | 'video'; url: string }[] {
  const out: { kind: 'image' | 'video'; url: string }[] = [];
  if (!m) return out;
  const push = (kind: 'image' | 'video', u: unknown) => {
    if (isMediaUrl(u) && !out.some(o => o.url === u)) out.push({ kind, url: u });
  };
  const videoKeys = ['video', 'videoUrl', 'videoSrc', 'generatedVideo'];
  const imageKeys = ['image', 'imageUrl', 'generatedImage', 'imageSrc'];
  videoKeys.forEach(k => push('video', m[k]));
  imageKeys.forEach(k => push(/^data:video\//i.test(String(m[k] || '')) ? 'video' : 'image', m[k]));
  if (Array.isArray(m.images)) m.images.forEach((u: unknown) => push(/^data:video\//i.test(String(u || '')) ? 'video' : 'image', u));
  if (Array.isArray(m.videos)) m.videos.forEach((u: unknown) => push('video', u));
  return out;
}

// 🔧 Kartu error sekarang menjelaskan penyebab SEBENARNYA.
// "Connection Issue" hanya untuk offline / jaringan; masalah server AI & kesalahan
// lain punya judul dan pesan sendiri, jadi user nggak dikira internetnya yang jelek.
// Teksnya diambil dari terjemahan statis (namespace 'noticeUi'), jadi ikut bahasa yang dipilih.
const ConnectionErrorCard = ({ type, detail, onRetry }: { type?: string; detail?: string; onRetry?: () => void }) => {
  const nx = usePageText(NOTICE_NS, NOTICE_TEXT);
  const isLimit = type === 'limit';
  const ERROR_COPY: Record<string, { title: string; text: string }> = {
    offline: { title: nx.offlineTitle, text: nx.offlineText },
    timeout: { title: nx.offlineTitle, text: nx.timeoutText },
    server: { title: nx.serverTitle, text: nx.serverText },
    empty: { title: nx.emptyTitle, text: nx.emptyText },
    failed: { title: nx.failedTitle, text: nx.failedText },
    limit: { title: nx.limitTitle, text: nx.limitText },
  };
  const copy = ERROR_COPY[type || 'failed'] || ERROR_COPY.failed;
  return (
    <div className="w-full rounded-2xl border border-[var(--bd)] bg-[var(--cd)] p-5 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {isLimit ? (
          <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="#ef4444" strokeWidth={2}>
            <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        ) : (
          <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="var(--text)" strokeWidth={2}>
            <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 00-3.42 0z" />
          </svg>
        )}
        <span className={`font-bold text-[15px] ${isLimit ? 'text-red-500' : 'text-[var(--text)]'}`}>
          {copy.title}
        </span>
      </div>
      <p className="text-sm text-[var(--mu)] leading-relaxed">{copy.text}</p>
      {detail ? <p className="text-[11px] text-[var(--mu)] opacity-70 font-mono break-words">{nx.code}: {detail}</p> : null}
      {!isLimit && onRetry && (
        <button
          onClick={() => onRetry()}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-[var(--ac)] text-[var(--at)] rounded-xl font-semibold text-[15px] hover:opacity-90 active:scale-95 transition-all"
        >
          {nx.retry}
        </button>
      )}
    </div>
  );
};

// ── LAYAR PRIVATE CHAT (Ghost Mode) ──
// Hantu NAIK dari bawah (blur → tajam) dengan halo cahaya yang "bernapas", lalu melayang pelan.
// Matanya HIDUP: berkedip acak (kadang dua kali) dan sesekali melirik ke samping.
// Judul diganti kalimat pendek yang bergantian: kalimat lama naik lalu hilang, kalimat baru naik dari bawah.
// Semua animasi cuma transform + opacity (+ blur kecil), jadi ringan di HP.
const GHOST_PHRASES: Record<'id' | 'en', string[]> = {
  id: ['Apa yang bisa saya bantu?', 'Obrolan ini tidak disimpan', 'Tanya apa saja di sini', 'Rahasia kita berdua'],
  en: ['What can I help with?', 'This chat isn’t saved', 'Ask me anything', 'Just between us'],
};

const GHOST_CSS = `
@keyframes cyGhostRise {
  0%   { opacity: 0;  transform: translate3d(0, 90px, 0) scale(.65); filter: blur(12px); }
  70%  { opacity: .9; transform: translate3d(0, -10px, 0) scale(1.04); filter: blur(0); }
  100% { opacity: .4; transform: none; filter: blur(0); }
}
@keyframes cyGhostFloat { 0%, 100% { transform: translate3d(0, 0, 0); } 50% { transform: translate3d(0, -8px, 0); } }
@keyframes cyHaloIn { from { opacity: 0; transform: scale(.4); } to { opacity: .14; transform: scale(1); } }
@keyframes cyHaloBreath { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .55; transform: scale(.9); } }
@keyframes cyPhIn  { from { opacity: 0; transform: translate3d(0, 16px, 0);  filter: blur(6px); } to { opacity: 1; transform: none; filter: blur(0); } }
@keyframes cyPhOut { from { opacity: 1; transform: none; filter: blur(0); } to { opacity: 0; transform: translate3d(0, -16px, 0); filter: blur(6px); } }
@keyframes cyDescIn { from { opacity: 0; transform: translate3d(0, 10px, 0); } to { opacity: .4; transform: none; } }
.cy-gh-rise   { animation: cyGhostRise 1s cubic-bezier(.32,.72,0,1) both; will-change: transform, opacity; }
.cy-gh-float  { animation: cyGhostFloat 3.5s ease-in-out 1s infinite; }
.cy-gh-halo-in { animation: cyHaloIn 1.1s cubic-bezier(.32,.72,0,1) .1s both; }
.cy-gh-halo   { animation: cyHaloBreath 4s ease-in-out 1.2s infinite; }
.cy-ph-in     { animation: cyPhIn .5s cubic-bezier(.22,.8,.24,1) both; }
.cy-ph-first  { animation-delay: .75s; }
.cy-ph-out    { animation: cyPhOut .45s cubic-bezier(.4,0,1,1) both; }
.cy-gh-desc   { animation: cyDescIn .6s ease 1.3s both; }
/* ── PERPISAHAN HANTU: Smoke Wisp (waktu pesan dikirim) + versi pelan & mata menutup (waktu keluar Ghost Mode) ── */
@keyframes cyWisp {
  0%   { transform: none; opacity: .4; filter: blur(0); }
  40%  { transform: translate3d(0, -30px, 0) scale(.8, 1.25) rotate(-4deg); opacity: .3; filter: blur(2px); }
  100% { transform: translate3d(0, -120px, 0) scale(.3, 2) rotate(5deg); opacity: 0; filter: blur(12px); }
}
@keyframes cyWispC {
  0%   { transform: none; opacity: 0; filter: blur(0); }
  40%  { transform: translate3d(0, -30px, 0) scale(.85, 1.25) rotate(var(--r, -3deg)); opacity: .22; filter: blur(3px); }
  100% { transform: translate3d(0, var(--ty, -135px), 0) scale(.3, 2) rotate(calc(var(--r, -3deg) * -1.6)); opacity: 0; filter: blur(12px); }
}
@keyframes cyWispSoft {
  0%   { transform: none; opacity: .4; filter: blur(0); }
  100% { transform: translate3d(0, -36px, 0) scale(.92, 1.1); opacity: 0; filter: blur(6px); }
}
@keyframes cyPuff {
  0%   { transform: translate3d(0, 0, 0) scale(.6); opacity: 0; }
  30%  { opacity: .28; }
  100% { transform: translate3d(var(--px, 0px), -110px, 0) scale(2.4); opacity: 0; }
}
@keyframes cyEyesClose { to { transform: scaleY(.08); } }
@keyframes cyTxtOut { to { opacity: 0; transform: translate3d(0, 14px, 0); filter: blur(4px); } }
@keyframes cyHaloOut { from { opacity: .14; } to { opacity: 0; transform: scale(1.3); } }
.cy-wisp      { animation: cyWisp .95s cubic-bezier(.5,0,.9,.6) both; will-change: transform, opacity; }
.cy-wisp-c    { position: absolute; left: 0; top: 0; opacity: 0; animation: cyWispC .95s cubic-bezier(.5,0,.9,.6) both; will-change: transform, opacity; }
.cy-wisp-soft { animation: cyWispSoft .8s cubic-bezier(.4,0,.2,1) both; will-change: transform, opacity; }
.cy-puff      { position: absolute; width: 44px; height: 44px; border-radius: 50%; background: radial-gradient(circle, var(--text) 0%, transparent 68%); opacity: 0; animation: cyPuff 1.1s ease-out both; }
.cy-eyes-close { animation: cyEyesClose .3s ease-in-out both; }
.cy-txt-out   { animation: cyTxtOut .38s ease both; }
.cy-halo-out  { animation: cyHaloOut .7s ease both; }
/* Sidebar lagi kebuka → animasi yang berulang berhenti, biar nggak dihitung ulang di belakang blur sidebar */
[data-sidebar-open="true"] .cy-gh-float, [data-sidebar-open="true"] .cy-gh-halo { animation-play-state: paused !important; }
@media (prefers-reduced-motion: reduce) {
  .cy-gh-rise, .cy-gh-float, .cy-gh-halo-in, .cy-gh-halo, .cy-ph-in, .cy-ph-out, .cy-gh-desc { animation: none !important; }
  .cy-gh-rise { opacity: .4; }
  .cy-gh-desc { opacity: .4; }
}
`;

// kalimat yang sedang tampil (dibaca GhostFarewell supaya perpisahannya meniru layar yang barusan tampil)
const GHOST_STATE = { cur: 0 };

const GhostEmptyState = () => {
  const ax = usePageText(APP_NS, APP_TEXT);
  const { profile } = useProfile();
  const phrases = GHOST_PHRASES[profile.lang === 'en' ? 'en' : 'id'];

  // ── kalimat bergantian ──
  const [cur, setCur] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [ticks, setTicks] = useState(0);
  const curRef = useRef(0);
  useEffect(() => { GHOST_STATE.cur = cur; }, [cur]);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let alive = true;
    const ids: number[] = [];
    const tick = (wait: number) => {
      ids.push(window.setTimeout(() => {
        if (!alive) return;
        const old = curRef.current;
        const next = (old + 1) % phrases.length;
        curRef.current = next;
        setPrev(old);
        setCur(next);
        setTicks(n => n + 1);
        ids.push(window.setTimeout(() => { if (alive) setPrev(null); }, 520));
        tick(3200);
      }, wait));
    };
    tick(3800); // kalimat pertama dibiarkan tampil lebih lama
    return () => { alive = false; ids.forEach(clearTimeout); };
  }, [phrases.length]);

  // ── mata hidup: kedip acak (kadang dua kali) + sesekali melirik ke samping ──
  const lookRef = useRef<SVGGElement>(null);
  const blinkRef = useRef<SVGGElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let alive = true;
    const ids: number[] = [];
    const blink = () => {
      blinkRef.current?.animate(
        [{ transform: 'scaleY(1)' }, { transform: 'scaleY(.08)' }, { transform: 'scaleY(1)' }],
        { duration: 200, easing: 'ease-in-out' }
      );
    };
    const look = () => {
      const dir = Math.random() < 0.5 ? -1 : 1;
      lookRef.current?.animate(
        [
          { transform: 'translateX(0px)' },
          { transform: `translateX(${dir * 1.1}px)`, offset: 0.25 },
          { transform: `translateX(${dir * 1.1}px)`, offset: 0.75 },
          { transform: 'translateX(0px)' },
        ],
        { duration: 1100, easing: 'ease-in-out' }
      );
    };
    const loop = () => {
      ids.push(window.setTimeout(() => {
        if (!alive) return;
        const r = Math.random();
        if (r < 0.3) look();
        else {
          blink();
          if (r > 0.75) ids.push(window.setTimeout(() => { if (alive) blink(); }, 280)); // kedip dua kali
        }
        loop();
      }, 1500 + Math.random() * 2800));
    };
    ids.push(window.setTimeout(() => { if (!alive) return; blink(); loop(); }, 1250)); // kedip pertama pas hantu baru mendarat
    return () => { alive = false; ids.forEach(clearTimeout); };
  }, []);

  const eyeStyle: React.CSSProperties = { transformOrigin: '12px 10px' };

  return (
    <div className="flex-1 flex flex-col items-center justify-center pointer-events-none select-none" style={{ paddingBottom: '20vh' }}>
      <style>{GHOST_CSS}</style>

      {/* hantu + halo */}
      <div className="relative flex items-center justify-center" style={{ width: 120, height: 120 }}>
        <div className="cy-gh-halo-in absolute" style={{ width: 320, height: 320, left: -100, top: -100 }}>
          <div className="cy-gh-halo" style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'radial-gradient(circle, var(--text) 0%, transparent 62%)' }} />
        </div>
        <div className="cy-gh-rise relative">
          <div className="cy-gh-float">
            <svg width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="var(--text)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <g ref={lookRef} style={eyeStyle}>
                <g ref={blinkRef} style={eyeStyle}>
                  <path d="M9 10h.01" />
                  <path d="M15 10h.01" />
                </g>
              </g>
              <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
            </svg>
          </div>
        </div>
      </div>

      {/* kalimat bergantian: yang lama naik & hilang, yang baru naik dari bawah */}
      <div className="relative mt-6 w-full" style={{ height: 34, maxWidth: 340 }}>
        {prev !== null && (
          <div key={`p${prev}`} className="cy-ph-out absolute inset-0 flex items-center justify-center whitespace-nowrap text-[22px] font-bold tracking-tight text-[var(--text)]" style={{ opacity: 0.85 }}>
            {phrases[prev]}
          </div>
        )}
        <div key={`c${cur}`} className={`cy-ph-in ${ticks === 0 ? 'cy-ph-first' : ''} absolute inset-0 flex items-center justify-center whitespace-nowrap text-[22px] font-bold tracking-tight text-[var(--text)]`}>
          {phrases[cur]}
        </div>
      </div>

      <span className="cy-gh-desc text-center mt-2" style={{ fontSize: 14, color: 'var(--text)', lineHeight: 1.5, maxWidth: 260 }}>{ax.privText}</span>
    </div>
  );
};

// ── PERPISAHAN HANTU ──
// Dipasang sebagai lapisan transparan di atas layar chat selama ±1 detik, lalu dilepas sendiri.
// • 'send' : user mengirim pesan pertama → hantu jadi asap (Smoke Wisp) naik ke atas + kabut, teks memudar.
// • 'exit' : user keluar dari Ghost Mode  → mata hantu menutup pelan, lalu hantu memudar naik; logo Cylen muncul belakangan.
// Isinya meniru layar hantu yang barusan tampil (kalimat yang sedang ditampilkan ikut dibaca dari GHOST_STATE).
const GHOST_PUFFS = [
  { left: 8, px: '-14px', d: 0.12 }, { left: 30, px: '10px', d: 0.2 }, { left: 52, px: '-8px', d: 0.28 },
  { left: 72, px: '16px', d: 0.18 }, { left: 92, px: '-6px', d: 0.34 }, { left: 18, px: '12px', d: 0.4 },
];
const GHOST_BODY = 'M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z';

const GhostFarewell: React.FC<{ kind: 'send' | 'exit' }> = ({ kind }) => {
  const ax = usePageText(APP_NS, APP_TEXT);
  const { profile } = useProfile();
  const phrases = GHOST_PHRASES[profile.lang === 'en' ? 'en' : 'id'];
  const phrase = phrases[GHOST_STATE.cur % phrases.length];
  const send = kind === 'send';

  const ghostSvg = (className: string, style?: React.CSSProperties, closeEyes = false) => (
    <svg className={className} style={style} width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="var(--text)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g className={closeEyes ? 'cy-eyes-close' : undefined} style={{ transformOrigin: '12px 10px' }}>
        <path d="M9 10h.01" />
        <path d="M15 10h.01" />
      </g>
      <path d={GHOST_BODY} />
    </svg>
  );

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none select-none"
      style={{ padding: '24px 16px calc(20vh + 16px)' }}
    >
      <style>{GHOST_CSS}</style>

      <div className="relative" style={{ width: 120, height: 120 }}>
        <div className="cy-halo-out absolute" style={{ width: 320, height: 320, left: -100, top: -100 }}>
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'radial-gradient(circle, var(--text) 0%, transparent 62%)' }} />
        </div>

        {/* kabut + bayangan hanya saat pesan dikirim */}
        {send && GHOST_PUFFS.map((p, i) => (
          <div key={i} className="cy-puff" style={{ left: p.left, top: 70, animationDelay: `${p.d}s`, ['--px' as any]: p.px }} />
        ))}
        {send && [1, 2, 3].map(i => (
          ghostSvg('cy-wisp-c', { animationDelay: `${i * 0.075}s`, ['--r' as any]: `${-3 * i}deg`, ['--ty' as any]: `${-120 - i * 14}px` })
        ))}

        {ghostSvg(send ? 'cy-wisp' : 'cy-wisp-soft', send ? undefined : { animationDelay: '.25s' }, !send)}
      </div>

      <div className="cy-txt-out flex flex-col items-center w-full mt-6">
        <div className="relative w-full flex items-center justify-center whitespace-nowrap text-[22px] font-bold tracking-tight text-[var(--text)]" style={{ height: 34, maxWidth: 340 }}>
          {phrase}
        </div>
        <span className="text-center mt-2" style={{ fontSize: 14, color: 'var(--text)', opacity: 0.4, lineHeight: 1.5, maxWidth: 260 }}>{ax.privText}</span>
      </div>
    </div>
  );
};

// ── LOGO BULAN SABIT — PNG di-recolor pakai CSS mask, abu subtle, ngikut tema ──
// ★ keyboard.ts menggerakkan logo ini lewat properti CSS `scale` + `translate` (bukan `transform`),
//   jadi tidak bentrok dengan animasi melayang (logo-float) dan tidak memicu hitung ulang tata letak.
const EmptyState: React.FC<{ fromGhost?: boolean }> = ({ fromGhost = false }) => (
  <div className="flex-1 flex flex-col items-center justify-center select-none pointer-events-none relative overflow-hidden" style={{ paddingBottom: '14vh' }}>
    <style>{`
      @keyframes logo-float { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-10px); } }
      @keyframes logo-fade-in { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }
      /* Sidebar lagi kebuka → logo berhenti melayang, biar blur di belakang sidebar nggak dihitung ulang tiap frame */
      [data-sidebar-open="true"] .cylen-float-logo { animation-play-state: paused !important; }
    `}</style>
    <div
      role="img"
      aria-label="Cylen"
      data-kb-logo
      className="cylen-float-logo"
      style={{
        width: 280,
        height: 280,
        // ★ jangan sampai logo kegencet kalau ruang menyempit
        flexShrink: 0,
        backgroundColor: 'var(--mu)',
        opacity: 0.35,
        WebkitMaskImage: 'url(/82374-removebg-preview.png)',
        WebkitMaskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskImage: 'url(/82374-removebg-preview.png)',
        maskSize: 'contain',
        maskRepeat: 'no-repeat',
        maskPosition: 'center',
        // FIX LAG: kasih layer GPU sendiri biar animasi melayang nggak bikin repaint elemen lain
        willChange: 'transform',
        animation: 'logo-float 3.5s ease-in-out infinite, logo-fade-in 0.6s cubic-bezier(0.16, 1, 0.3, 1) ' + (fromGhost ? '.45s' : '0s') + ' both',
      }}
    />
  </div>
);

// ── LOADING ──
// • isSearching = true  → loading KHUSUS pencarian / penjelasan (3 titik abstrak + kalimat hidup dari pemahaman model)
// • isSearching = false → loading chat biasa (helix 2 titik, polos tanpa teks) — TIDAK diubah
// Pesan baru selalu mulai dengan helix; begitu model menilai pesannya bukan chat biasa, helix memudar halus
// lalu berganti ke loading pencarian. Loading gambar / video / dokumen dll ditangani terpisah (activityStatus di ChatBubble).
const HelixLoadingLegacy: React.FC = () => (
  <div className="flex flex-col gap-2 py-3 pl-1 select-none pointer-events-none">
    <style>{`
      @keyframes helix-h-1 {
        0%, 100% { transform: translateX(0px) scale(1); opacity: 1; }
        25% { transform: translateX(14px) scale(0.7); opacity: 0.4; }
        50% { transform: translateX(0px) scale(0.5); opacity: 0.15; }
        75% { transform: translateX(-14px) scale(0.7); opacity: 0.4; }
      }
      @keyframes helix-h-2 {
        0%, 100% { transform: translateX(0px) scale(0.5); opacity: 0.15; }
        25% { transform: translateX(-14px) scale(0.7); opacity: 0.4; }
        50% { transform: translateX(0px) scale(1); opacity: 1; }
        75% { transform: translateX(14px) scale(0.7); opacity: 0.4; }
      }
      @keyframes cy-helix-out { to { opacity: 0; transform: translateY(-4px); } }
    `}</style>

    {/* helix saja, tanpa teks apapun */}
    <div className="flex items-center gap-3">
      <div style={{ position: 'relative', width: '36px', height: '14px', flexShrink: 0 }}>
        <div style={{ position: 'absolute', width: '7px', height: '7px', borderRadius: '50%', background: 'var(--text)', animation: 'helix-h-1 1.2s ease-in-out infinite' }} />
        <div style={{ position: 'absolute', width: '7px', height: '7px', borderRadius: '50%', background: 'var(--text)', animation: 'helix-h-2 1.2s ease-in-out infinite' }} />
      </div>
    </div>
  </div>
);

// ── Animasi halus: pesan yang baru dikirim naik dari bawah, loading muncul pelan lalu menutup (mengecil) saat jawaban datang ──
const FLOW_CSS = `
@keyframes cySendIn { from { opacity: 0; transform: translateY(18px) scale(.95); } to { opacity: 1; transform: none; } }
.cy-send-in { transform-origin: 100% 100%; animation: cySendIn .46s cubic-bezier(.22,.8,.24,1) both; }
@keyframes cyLoadIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.cy-load-in { animation: cyLoadIn .4s cubic-bezier(.22,.8,.24,1) .36s both; }
@media (prefers-reduced-motion: reduce) { .cy-send-in, .cy-load-in { animation: none; } }
`;

/**
 * Pembungkus loading: muncul dengan fade + naik pelan; saat jawaban datang loading tidak hilang mendadak,
 * tapi memudar & mengecil (tinggi → 0) selama ±0,3 dtk lalu dilepas, sehingga jawaban muncul mulus tanpa lompatan.
 * Margin negatif saat menutup = jarak `gap` kolom pesan, jadi tata letak akhirnya sama persis dengan saat loading dilepas.
 */
const LoadingSlot: React.FC<{ show: boolean; children: React.ReactNode }> = ({ show, children }) => {
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) { setMounted(true); return; }
    const t = setTimeout(() => setMounted(false), 340);
    return () => clearTimeout(t);
  }, [show]);
  if (!show && !mounted) return null;
  const closing = !show;
  return (
    <div
      className="w-full"
      style={{
        display: 'grid',
        gridTemplateRows: closing ? '0fr' : '1fr',
        opacity: closing ? 0 : 1,
        marginTop: closing ? -40 : -16,
        marginBottom: closing ? 0 : 8,
        transition: 'grid-template-rows .32s cubic-bezier(.4,0,.2,1), opacity .22s ease, margin .32s cubic-bezier(.4,0,.2,1)',
      }}
    >
      <div style={{ minHeight: 0, overflow: closing ? 'hidden' : 'visible' }}>
        <div className={closing ? undefined : 'cy-load-in'} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%' }}>{children}</div>
      </div>
    </div>
  );
};

// Helix polos; kalau user minta dibuatkan dokumen → helix + kalimat singkat berkilau di SATU baris
const HelixLoadingSwitch: React.FC = () => {
  const note = useDocNote();
  if (note) return <HelixNote text={note.text} />;
  return <HelixLoadingLegacy />;
};

const CylenDynamicLoading: React.FC<{
  isSearching: boolean;
  userPrompt: string;
  webCount?: number;
  sources?: SourceLike[];
  stage?: SearchStage;
  queries?: string[];
  topic?: string;
  startedAt?: number | null;
  notes?: string[];
  variant?: LoadingVariant | null;
  mode?: string;
}> = ({ isSearching, userPrompt, sources, stage, queries, topic, startedAt, notes, variant, mode }) => {
  // 🤖 AI sedang menjalankan aksi di app user (Gmail, Calendar, ...): logo app + kalimat status + Alur
  const agent = useAgentLoad();
  // helix yang sedang "pamit" saat berganti ke loading pencarian (perpindahan mulus, tanpa lompatan)
  const [leaving, setLeaving] = useState(false);
  const wasSearching = useRef(isSearching);
  useEffect(() => {
    if (isSearching && !wasSearching.current) {
      wasSearching.current = true;
      setLeaving(true);
      const t = setTimeout(() => setLeaving(false), 280);
      return () => clearTimeout(t);
    }
    wasSearching.current = isSearching;
  }, [isSearching]);

  if (agent) return <AgentLoadingRow state={agent} />;

  if (isSearching || variant) {
    return (
      <div style={{ position: 'relative', width: '100%' }}>
        {leaving && (
          <div style={{ position: 'absolute', left: 0, top: 0, animation: 'cy-helix-out .26s ease both' }}>
            <HelixLoadingSwitch />
          </div>
        )}
        <SearchingIndicator userPrompt={userPrompt} topic={topic} sources={sources} stage={stage} queries={queries} startedAt={startedAt} notes={notes} variant={isSearching ? null : variant} mode={mode} />
      </div>
    );
  }

  return <HelixLoadingSwitch />;
};

export const ChatPage: React.FC<ChatPageProps> = ({
  messages,
  isSending,
  isSearching,
  webCount = 0,
  postCount = 0,
  searchSources = [],
  searchStage,
  searchQueries = [],
  searchTopic = '',
  searchStartedAt = null,
  searchNotes = [],
  loadingVariant = null,
  activityStatus = 'idle',
  inputText,
  setInputText,
  onSend,
  attachedImage,
  setAttachedImage,
  onTogglePin,
  pinnedMessages,
  onSaveItem,
  onRetry,
  desktopWelcomeMode = false,
  mode = 'auto',
  onModeChange,
  isCanvasActive = false,
  onOpenCanvas,
  onCloseCanvas,
  onUpgradeClick,
  isTemporary = false,
}) => {
  const ax = usePageText(APP_NS, APP_TEXT);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [lastUserPrompt, setLastUserPrompt] = useState('');
  // 🔧 FIX "pesan nyangkut di bawah": begitu user mengirim pesan, pesan itu LANGSUNG dinaikkan ke atas layar
  // (seperti ChatGPT/Claude), tidak menunggu jawaban AI. Ruang kosong di bawah (spacer) dihitung langsung
  // di DOM sebelum layar digambar, jadi scroll tidak pernah terpotong; spacer menyusut sendiri saat jawaban memanjang.
  const contentRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const pinnedIndexRef = useRef<number | null>(null);
  const anchorRef = useRef(false); // true = lagi menahan posisi (keyboard menutup / loading muncul)
  const anchorTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const prevCountRef = useRef(messages.length);
  const prevFirstRef = useRef<Message | undefined>(messages[0]);
  const firstRunRef = useRef(true);
  const bottomAnchorRef = useRef(false); // true = baru buka chat lama: tahan posisi di pesan terakhir selagi gambar memuat
  const bottomTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // ★ BARU: penanda "user BARU SAJA menekan kirim". Selama penanda ini hidup, pesan user yang masuk
  // PASTI dinaikkan ke atas layar — tidak peduli bentuk array `messages` dari parent berubah seperti apa
  // (objek pesan dibuat ulang, pesan user + placeholder AI masuk bareng, dsb).
  const sendPendingRef = useRef(false);
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isSendingRef = useRef(isSending);
  isSendingRef.current = isSending;
  const markSent = useCallback(() => {
    sendPendingRef.current = true;
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
    // kalau pesan tak kunjung masuk (gagal kirim), penanda dilepas sendiri
    sendTimerRef.current = setTimeout(() => { sendPendingRef.current = false; }, 10000);
  }, []);
  useEffect(() => () => {
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
    if (anchorTimerRef.current) clearTimeout(anchorTimerRef.current);
    if (bottomTimerRef.current) clearTimeout(bottomTimerRef.current);
  }, []);

  const autoScrollEnabled = useRef(true);

  const checkScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollHeight, scrollTop, clientHeight } = scrollContainerRef.current;
    const spacerH = spacerRef.current ? parseFloat(spacerRef.current.style.height || '0') || 0 : 0;
    const distanceToBottom = scrollHeight - scrollTop - clientHeight - spacerH;
    setShowScrollButton(messages.length > 0 && distanceToBottom >= 200);
    if (distanceToBottom <= 150) autoScrollEnabled.current = true;
    else if (distanceToBottom > 300) autoScrollEnabled.current = false;
  };

  const lastUserIndex = messages.reduce((acc, msg, i) => (msg.role === 'user' ? i : acc), -1);
  // pesan user yang BARU dikirim (bertambah 1–2 pesan sekaligus) → ditandai supaya masuknya beranimasi halus.
  // Membuka chat lama / pindah chat (jumlah pesan melonjak) tidak dianimasikan.
  const prevLenRef = useRef(messages.length);
  const freshRef = useRef<Set<number>>(new Set());
  if (messages.length !== prevLenRef.current) {
    const grew = messages.length - prevLenRef.current;
    if (grew > 0 && grew <= 2 && prevLenRef.current > 0) {
      for (let k = prevLenRef.current; k < messages.length; k++) if (messages[k]?.role === 'user') freshRef.current.add(k);
    } else if (grew < 0 || grew > 2) freshRef.current.clear();
    prevLenRef.current = messages.length;
  }

  // Ruang kosong di bawah supaya pesan yang di-pin bisa benar-benar naik ke atas.
  // Padding bawah (160 + 16) dan jarak antar-elemen (40) ikut dihitung.
  const updateSpacer = useCallback(() => {
    const c = scrollContainerRef.current;
    const sp = spacerRef.current;
    const end = chatEndRef.current;
    if (!c || !sp || !end) return;
    const idx = pinnedIndexRef.current;
    const el = idx === null ? null : document.getElementById(`message-${idx}`);
    if (!el) { sp.style.height = '0px'; return; }
    const distance = end.getBoundingClientRect().top - el.getBoundingClientRect().top;
    sp.style.height = `${Math.max(0, Math.ceil(c.clientHeight - distance - 200))}px`;
  }, []);

  const pinToTop = useCallback((idx: number, smooth: boolean) => {
    const c = scrollContainerRef.current;
    const el = document.getElementById(`message-${idx}`);
    if (!c || !el) return;
    const offset = el.getBoundingClientRect().top - c.getBoundingClientRect().top;
    c.scrollTo({ top: c.scrollTop + offset - 8, behavior: (smooth ? 'smooth' : 'instant') as ScrollBehavior });
  }, []);

  // Ada pesan baru dari user → langsung naik ke atas (sebelum layar digambar), tanpa menunggu isSending / jawaban AI.
  useLayoutEffect(() => {
    const prevLen = prevCountRef.current;
    const sameChat = prevLen === 0 || messages[0] === prevFirstRef.current;
    prevCountRef.current = messages.length;
    prevFirstRef.current = messages[0];

    const isFirstRun = firstRunRef.current;
    firstRunRef.current = false;

    // ── ★ User BARU SAJA kirim pesan → pesan itu SELALU naik ke atas layar ──
    // Cadangan: kalau ChatPage ikut ter-mount ulang tepat saat kirim (mis. pindah dari layar sambutan),
    // penandanya hilang, jadi dikenali dari isSending + chat yang baru berisi 1–2 pesan.
    const sendJustLanded =
      (sendPendingRef.current && messages.length > prevLen) ||
      (isFirstRun && isSendingRef.current && messages.length > 0 && messages.length <= 2);
    if (sendJustLanded) {
      let sentIdx = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') {
          if (i >= prevLen || !sameChat || isFirstRun) sentIdx = i;
          break;
        }
      }
      if (sentIdx !== -1) {
        sendPendingRef.current = false;
        if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
        // lepas kunci "tahan di pesan terakhir" (chat lama baru dibuka) — kalau tidak, dia menarik layar balik ke bawah
        bottomAnchorRef.current = false;
        if (bottomTimerRef.current) clearTimeout(bottomTimerRef.current);
        autoScrollEnabled.current = true;
        pinnedIndexRef.current = sentIdx;
        updateSpacer();
        // layar dipindah instan, lalu gerakannya dibuat oleh flyMessage (bubble meluncur dari kolom ketik)
        const c = scrollContainerRef.current;
        const before = c?.scrollTop ?? 0;
        pinToTop(sentIdx, false);
        flyMessage(document.getElementById(`message-${sentIdx}`), c, (c?.scrollTop ?? 0) - before);
        // Tahan posisi selagi layout berubah (keyboard menutup, loading muncul) supaya pesan tidak turun lagi
        anchorRef.current = true;
        if (anchorTimerRef.current) clearTimeout(anchorTimerRef.current);
        anchorTimerRef.current = setTimeout(() => { anchorRef.current = false; }, 1400);
        return;
      }
    }

    // Chat lama dibuka (dari riwayat / refresh): langsung ke PESAN TERAKHIR, bukan di awal
    const isLoad = messages.length > 0 && (isFirstRun || !sameChat || (prevLen === 0 && messages.length > 2));
    if (isLoad) {
      pinnedIndexRef.current = null;
      updateSpacer();
      autoScrollEnabled.current = true;
      const c = scrollContainerRef.current;
      if (c) c.scrollTo({ top: c.scrollHeight, behavior: 'instant' as ScrollBehavior });
      bottomAnchorRef.current = true;
      if (bottomTimerRef.current) clearTimeout(bottomTimerRef.current);
      bottomTimerRef.current = setTimeout(() => { bottomAnchorRef.current = false; }, 1500);
      return;
    }

    if (messages.length === 0 || !sameChat) {
      // chat kosong / pindah chat → tidak ada pesan yang di-pin
      pinnedIndexRef.current = null;
      updateSpacer();
      if (messages.length === 0) {
        setShowScrollButton(false);
        autoScrollEnabled.current = true;
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
      }
      return;
    }

    const added = messages.length - prevLen;
    if (added >= 1 && added <= 2) {
      const off = messages.slice(prevLen).findIndex(m => m.role === 'user');
      if (off !== -1) {
        const idx = prevLen + off;
        autoScrollEnabled.current = true;

        // 🎙️ Pesan dari Cylen Voice masuk langsung ke `messages`: tanpa spacer, scroll hanya kalau chat memang panjang.
        if (messages[idx].source === 'voice') {
          pinnedIndexRef.current = null;
          updateSpacer();
          window.setTimeout(() => {
            const c = scrollContainerRef.current;
            if (!c || c.scrollHeight <= c.clientHeight + 4) return;
            document.getElementById(`message-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
          return;
        }

        bottomAnchorRef.current = false;
        pinnedIndexRef.current = idx;
        updateSpacer();
        pinToTop(idx, true);
        anchorRef.current = true;
        if (anchorTimerRef.current) clearTimeout(anchorTimerRef.current);
        anchorTimerRef.current = setTimeout(() => { anchorRef.current = false; }, 1400);
        return;
      }
    }
    updateSpacer(); // isi pesan berubah (AI sedang mengetik): hitung ulang ruang kosong
  }, [messages, updateSpacer, pinToTop]);

  const scrollToBottom = () => {
    autoScrollEnabled.current = true;
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  const handleSendWrapper = (images?: string[], pdfs?: { data: string; name: string }[], directText?: string) => {
    const finalPrompt = directText || inputText;
    if (finalPrompt.trim() !== '') setLastUserPrompt(finalPrompt);
    markSent(); // ★ pesan ini nanti dinaikkan ke atas layar
    markSendOrigin(rootRef.current);
    if (!directText) { setInputText(''); onSend(images, pdfs, finalPrompt); }
    else { onSend(images, pdfs, finalPrompt); }
  };

  // FIX LAG: semua handler yang dikirim ke bubble dibikin stabil (identitas tetap, isi selalu terbaru),
  // supaya React.memo di bubble benar-benar bisa melewati render.
  const handleSuggest = useStableCallback((text: string) => handleSendWrapper(undefined, undefined, text));

  // ★ FAVORIT: cari pesan asal teks yang disimpan, ambil gambar / video-nya, tempel sebagai penanda ke teks.
  const handleSaveItem = useStableCallback((text: string) => {
    if (!onSaveItem) return;
    const t = (text || '').trim();
    let msg: any = null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m: any = messages[i];
      if (m.role !== 'assistant') continue;
      const c = (m.content || '').trim();
      if (c === t || (t && c && (c.includes(t) || t.includes(c)))) { msg = m; break; }
    }
    // Teks pesan kosong / tak cocok → pakai pesan AI terakhir yang punya media
    if (!msg && !t) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const m: any = messages[i];
        if (m.role === 'assistant' && pickMedia(m).length) { msg = m; break; }
      }
    }
    const media = pickMedia(msg).filter(x => !t.includes(x.url));
    if (!media.length) { onSaveItem(text); return; }
    // Satu item Perpustakaan = satu media (yang pertama), sisanya tetap di chat
    const first = media[0];
    onSaveItem(`${text}\n[[${first.kind}:${first.url}]]`.trim());
  });

  // 🔧 FIX "Ulangi": versi lama manggil handleSendWrapper() lewat setTimeout, tapi
  // closure-nya masih pegang `inputText` LAMA (kosong) → yang terkirim teks kosong,
  // jadi tidak terjadi apa-apa. Sekarang teks dikirim LANGSUNG sebagai pesan baru
  // (beserta gambar/PDF dari pesan aslinya kalau ada). Draft di kolom ketik tidak disentuh.
  const handleResend = useStableCallback((content: string) => {
    if (isSending || !content.trim()) return;
    const original = [...messages]
      .reverse()
      .find(m => m.role === 'user' && (m.content || '').trim() === content.trim());
    markSent(); // ★ pesan baru ini juga dinaikkan ke atas layar
    markSendOrigin(rootRef.current);
    onSend(original?.images, original?.pdfs, content);
  });

  // 🔧 "Edit": teks pesan dimasukkan lagi ke kolom ketik, lalu kolom ketik difokuskan
  // dengan kursor di akhir teks. User tinggal ubah lalu kirim.
  const handleEditMessage = useStableCallback((content: string) => {
    setInputText(content);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLTextAreaElement>('footer textarea:not([aria-hidden="true"])');
      if (!el) return;
      el.focus({ preventScroll: true }); // jangan sampai browser menggeser layar chat
      try { el.setSelectionRange(content.length, content.length); } catch { /* abaikan */ }
    });
  });

  const lastMsg = messages[messages.length - 1];
  const lastAiMsgHasContent = lastMsg && lastMsg.role === 'assistant' && ((!!lastMsg.content && lastMsg.content.trim().length > 0) || !!(lastMsg as any).docLive);
  const showLoading = isSending && !lastAiMsgHasContent && activityStatus === 'idle';
  const hasUserMessage = messages.some(m => m.role === 'user');
  const isEmptyChat = !hasUserMessage && !isSending;

  // Ukuran isi/layar berubah (jawaban AI memanjang, keyboard muncul) → hitung ulang ruang kosong,
  // dan selama masa "tahan posisi" pesan yang di-pin dijaga tetap di atas.
  useEffect(() => {
    const content = contentRef.current;
    const container = scrollContainerRef.current;
    if (!content || !container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      updateSpacer();
      if (anchorRef.current && pinnedIndexRef.current !== null) pinToTop(pinnedIndexRef.current, false);
      if (bottomAnchorRef.current) container.scrollTo({ top: container.scrollHeight, behavior: 'instant' as ScrollBehavior });
    });
    ro.observe(content);
    ro.observe(container);
    return () => ro.disconnect();
  }, [isEmptyChat, updateSpacer, pinToTop]);

  // ── PERPISAHAN HANTU ──
  // Layar hantu (Private Chat kosong) tidak langsung hilang:
  //  • isTemporary masih true + chat mulai berisi  → user baru kirim pesan  → 'send' (Smoke Wisp)
  //  • isTemporary jadi false + chat masih kosong  → user keluar Ghost Mode → 'exit' (hantu pamit pelan, logo muncul belakangan)
  // Pindah ke chat lama lewat sidebar tidak dianimasikan.
  const [farewell, setFarewell] = useState<null | 'send' | 'exit'>(null);
  const ghostPrevRef = useRef({ temp: isTemporary, empty: isEmptyChat });
  const farewellTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    const p = ghostPrevRef.current;
    ghostPrevRef.current = { temp: isTemporary, empty: isEmptyChat };
    if (!(p.temp && p.empty)) return;
    let kind: 'send' | 'exit' | null = null;
    if (isTemporary && !isEmptyChat) kind = 'send';
    else if (!isTemporary && isEmptyChat) kind = 'exit';
    if (!kind) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setFarewell(kind);
    if (farewellTimerRef.current) clearTimeout(farewellTimerRef.current);
    farewellTimerRef.current = setTimeout(() => setFarewell(null), kind === 'send' ? 1250 : 1050);
  }, [isTemporary, isEmptyChat]);
  useEffect(() => () => { if (farewellTimerRef.current) clearTimeout(farewellTimerRef.current); }, []);

  // User mulai scroll sendiri → lepas kunci posisi
  useEffect(() => {
    const c = scrollContainerRef.current;
    if (!c) return;
    const stop = () => { anchorRef.current = false; bottomAnchorRef.current = false; };
    c.addEventListener('touchstart', stop, { passive: true });
    c.addEventListener('wheel', stop, { passive: true });
    c.addEventListener('mousedown', stop);
    return () => {
      c.removeEventListener('touchstart', stop);
      c.removeEventListener('wheel', stop);
      c.removeEventListener('mousedown', stop);
    };
  }, [isEmptyChat]);

  if (desktopWelcomeMode) {
    return (
      <div className="w-full max-w-4xl mx-auto px-4 pointer-events-auto">
        <ChatInput inputText={inputText} setInputText={setInputText} onSend={(imgs, pdfs, txt) => handleSendWrapper(imgs, pdfs, txt)} isSending={isSending} attachedImage={attachedImage} setAttachedImage={setAttachedImage} compact mode={mode} onModeChange={onModeChange} isCanvasActive={isCanvasActive} onOpenCanvas={onOpenCanvas} onCloseCanvas={onCloseCanvas} onUpgradeClick={onUpgradeClick} />
      </div>
    );
  }

  return (
    <div ref={rootRef} className="flex-1 flex flex-col overflow-hidden relative bg-[var(--bg)]">

      {pinnedMessages.length > 0 && (
        <div className="px-4 py-2 flex-shrink-0 relative z-30 bg-[var(--bg)]/80 backdrop-blur-md border-b border-[var(--bd)] border-opacity-40">
          <div className="max-w-3xl mx-auto">
            <div
              onClick={() => {
                const idx = messages.indexOf(pinnedMessages[pinnedMessages.length - 1]);
                if (idx !== -1) document.getElementById(`message-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="flex items-center gap-3 bg-[var(--sf)] border border-[var(--bd)] rounded-2xl px-4 py-2.5 cursor-pointer hover:bg-[var(--bd)] transition-all active:scale-[0.98]"
            >
              <div className="w-8 h-8 bg-[var(--ac)] rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm">
                <Pin size={14} className="text-[var(--at)]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--mu)] mb-0.5">{ax.pinned}</p>
                <p className="text-[13px] text-[var(--text)] truncate font-medium">{pinnedMessages[pinnedMessages.length - 1].content.slice(0, 85)}</p>
              </div>
              {pinnedMessages.length > 1 && (
                <div className="px-2 py-1 bg-[var(--bd)] rounded-lg text-[10px] font-black text-[var(--mu)]">+{pinnedMessages.length - 1}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Layar chat DIAM saat keyboard muncul: yang naik cuma kolom ketik (data-kb-lift di <footer> ChatInput)
          dan logo layar kosong (data-kb-logo). Tidak ada lagi data-kb-pad di sini. */}
      <style>{FLOW_CSS}</style>
      <main ref={scrollContainerRef} onScroll={checkScroll} className="flex-1 overflow-y-auto p-4 md:px-8 pt-6 flex flex-col relative z-10 scroll-smooth" style={{ scrollbarWidth: 'none' }}>
        {isEmptyChat ? (
          isTemporary ? <GhostEmptyState /> : <EmptyState fromGhost={farewell === 'exit'} />
        ) : (
          <div ref={contentRef} className="max-w-3xl mx-auto flex flex-col gap-10 w-full pb-[160px]">
            {messages.map((msg, i) => {
              const isConnectionError = (msg as any).isConnectionError;
              const isThisLastMessage = i === messages.length - 1;
              const showLoadingHere = showLoading && i === lastUserIndex;

              return (
                <React.Fragment key={i}>
                  <div id={`message-${i}`} className={freshRef.current.has(i) ? 'w-full cy-send-in' : 'w-full'}>
                    {isConnectionError ? (
                      <ConnectionErrorCard
                        type={(msg as any).connectionErrorType}
                        detail={(msg as any).connectionErrorDetail}
                        onRetry={onRetry}
                      />
                    ) : (
                      <MemoChatBubble
                        msg={msg}
                        msgIndex={i}
                        isLast={isThisLastMessage}
                        activityStatus={isThisLastMessage && isSending ? activityStatus : 'idle'}
                        suggestions={msg.suggestions}
                        onSuggest={handleSuggest}
                        onResend={handleResend}
                        onEdit={handleEditMessage}
                        onTogglePin={onTogglePin}
                        onSaveItem={onSaveItem ? handleSaveItem : undefined}
                        onRegenerate={onRetry}
                        isStreaming={false}
                      />
                    )}
                  </div>

                  {i === lastUserIndex && (
                    <LoadingSlot show={showLoadingHere}>
                      <CylenDynamicLoading
                        isSearching={isSearching}
                        userPrompt={lastUserPrompt}
                        webCount={webCount}
                        sources={searchSources} stage={searchStage} queries={searchQueries} topic={searchTopic} startedAt={searchStartedAt} notes={searchNotes} variant={loadingVariant} mode={mode}
                      />
                    </LoadingSlot>
                  )}
                </React.Fragment>
              );
            })}

            {showLoading && lastUserIndex === -1 && (
              <div className="w-full flex flex-col items-start mb-2">
                <CylenDynamicLoading
                  isSearching={isSearching}
                  userPrompt={lastUserPrompt}
                  webCount={webCount}
                  sources={searchSources} stage={searchStage} queries={searchQueries} topic={searchTopic} startedAt={searchStartedAt} notes={searchNotes} variant={loadingVariant} mode={mode}
                />
              </div>
            )}

            {/* penanda ujung isi (dipakai tombol ↓ dan untuk menghitung spacer) */}
            <div ref={chatEndRef} style={{ scrollMarginBottom: 150 }} />

            {/* spacer: tingginya dihitung langsung di DOM (updateSpacer), menyusut sendiri saat jawaban AI memanjang */}
            <div ref={spacerRef} style={{ height: 0, flexShrink: 0 }} />
          </div>
        )}
      </main>

      {/* perpisahan hantu: lapisan transparan di atas layar chat selama ±1 detik */}
      {farewell && <GhostFarewell kind={farewell} />}

      <div className={`absolute bottom-40 right-6 md:right-10 z-[60] transition-all duration-400 ease-out ${showScrollButton ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-8 scale-75 pointer-events-none'}`}>
        <button onClick={scrollToBottom} className="w-12 h-12 flex items-center justify-center bg-[var(--ac)] text-[var(--at)] rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.2)] hover:scale-110 active:scale-90 transition-all border border-white/10">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>

      {/* ★ data-kb-lift ada di <footer> di dalam ChatInput */}
      <div className="absolute bottom-0 left-0 w-full z-[100] pointer-events-none">
        <ChatInput
          inputText={inputText}
          setInputText={setInputText}
          onSend={(imgs, pdfs, txt) => handleSendWrapper(imgs, pdfs, txt)}
          isSending={isSending}
          attachedImage={attachedImage}
          setAttachedImage={setAttachedImage}
          mode={mode}
          onModeChange={onModeChange}
          isCanvasActive={isCanvasActive}
          onOpenCanvas={onOpenCanvas}
          onCloseCanvas={onCloseCanvas}
          onUpgradeClick={onUpgradeClick}
        />
      </div>
    </div>
  );
};
