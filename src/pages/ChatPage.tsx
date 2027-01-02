import React, { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';
import { Pin } from 'lucide-react';
import { ChatBubble } from '../components/chat';
import { ChatInput, ChatMode } from '../components/chat/ChatInput';
import { ConnectionErrorCard, CylenDynamicLoading, LoadingSlot, FLOW_CSS } from '../components/chat/ChatLoading';
import { GhostEmptyState, GhostFarewell } from '../components/chat/GhostScreens';
import type { SearchStage } from '../components/chat/components/search/SearchingIndicator';
import type { LoadingVariant } from '../services/narratorService';
import type { SourceLike } from '../components/chat/components/search/sourceUtils';
import { Message } from '../types';
import { markSendOrigin, flyMessage } from '../lib/sendFly';
import { usePageText, useT } from '../lib/i18n';
import { continueText } from '../lib/continueText';
import { ChatSkeleton } from '../components/chat/ChatSkeleton';
import { APP_NS, APP_TEXT } from '../lib/appText';

interface ChatPageProps {
  chatKey?: string;            // id obrolan yang dibuka; berganti = tampilkan kerangka berkilau dulu
  messages: Message[];
  isSending: boolean;
  isSearching: boolean;
  webCount?: number;
  postCount?: number;
  searchSources?: SourceLike[];
  searchStage?: SearchStage;
  searchQueries?: string[];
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

// callback beridentitas stabil tapi selalu memanggil versi terbaru
function useStableCallback<T extends (...args: any[]) => any>(fn: T): T {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback(((...args: any[]) => ref.current(...args)) as T, []);
}

const MemoChatBubble = React.memo(ChatBubble as React.ComponentType<any>);

// ── FAVORIT GAMBAR / VIDEO ──
const isMediaUrl = (u: unknown): u is string => typeof u === 'string' && (/^https?:\/\//i.test(u) || /^data:(image|video)\//i.test(u));

function pickMedia(m: any): { kind: 'image' | 'video'; url: string }[] {
  const out: { kind: 'image' | 'video'; url: string }[] = [];
  if (!m) return out;
  const push = (kind: 'image' | 'video', u: unknown) => {
    if (isMediaUrl(u) && !out.some(o => o.url === u)) out.push({ kind, url: u });
  };
  const kindOf = (u: unknown) => (/^data:video\//i.test(String(u || '')) ? 'video' : 'image');
  ['video', 'videoUrl', 'videoSrc', 'generatedVideo'].forEach(k => push('video', m[k]));
  ['image', 'imageUrl', 'generatedImage', 'imageSrc'].forEach(k => push(kindOf(m[k]), m[k]));
  if (Array.isArray(m.images)) m.images.forEach((u: unknown) => push(kindOf(u), u));
  if (Array.isArray(m.videos)) m.videos.forEach((u: unknown) => push('video', u));
  return out;
}

// ── LOGO BULAN SABIT (keyboard.ts menggerakkannya lewat data-kb-logo) ──
const EmptyState: React.FC<{ fromGhost?: boolean }> = ({ fromGhost = false }) => (
  <div className="flex-1 flex flex-col items-center justify-center select-none pointer-events-none relative overflow-hidden" style={{ paddingBottom: '14vh' }}>
    <style>{`
      @keyframes logo-float { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-10px); } }
      @keyframes logo-fade-in { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }
      [data-sidebar-open="true"] .cylen-float-logo { animation-play-state: paused !important; }
      /* Waktu keyboard naik, logo mengecil halus; waktu keyboard turun, kembali ke ukuran awal.
         Memakai properti scale (terpisah dari animasi melayang), jalan di GPU. */
      .cylen-float-logo { transition: scale 0.3s cubic-bezier(0.22, 0.8, 0.28, 1); }
      html[data-kb-open] .cylen-float-logo { scale: 0.74; }
      @media (prefers-reduced-motion: reduce) { .cylen-float-logo { transition: none; } }
    `}</style>
    <div
      role="img"
      aria-label="Cylen"
      data-kb-logo
      className="cylen-float-logo"
      style={{
        width: 240,
        height: 240,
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
        willChange: 'transform, scale, translate',
        animation: 'logo-float 3.5s ease-in-out infinite, logo-fade-in 0.6s cubic-bezier(0.16, 1, 0.3, 1) ' + (fromGhost ? '.45s' : '0s') + ' both',
      }}
    />
  </div>
);

export const ChatPage: React.FC<ChatPageProps> = ({
  chatKey, messages, isSending, isSearching, webCount = 0,
  searchSources = [], searchStage, searchQueries = [], searchTopic = '', searchStartedAt = null, searchNotes = [],
  loadingVariant = null, activityStatus = 'idle', inputText, setInputText, onSend,
  attachedImage, setAttachedImage, onTogglePin, pinnedMessages, onSaveItem, onRetry,
  desktopWelcomeMode = false, mode = 'auto', onModeChange, isCanvasActive = false,
  onOpenCanvas, onCloseCanvas, onUpgradeClick, isTemporary = false,
}) => {
  const ax = usePageText(APP_NS, APP_TEXT);
  // Isi obrolan dipasang setelah kerangka berkilau sempat tampil (2 frame + jeda singkat), lalu muncul dengan fade.
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    setRevealed(false);
    let r2 = 0, t = 0;
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => { t = window.setTimeout(() => setRevealed(true), 120); }); });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); clearTimeout(t); };
  }, [chatKey]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // Begitu isi obrolan muncul, langsung berada di pesan terbaru (tanpa animasi gulir)
  useLayoutEffect(() => {
    if (!revealed) return;
    const el = scrollContainerRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'instant' as ScrollBehavior });
  }, [revealed]);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [lastUserPrompt, setLastUserPrompt] = useState('');
  const contentRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const pinnedIndexRef = useRef<number | null>(null);
  const anchorRef = useRef(false); // true = menahan posisi (keyboard menutup / loading muncul)
  const anchorTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const prevCountRef = useRef(messages.length);
  const prevFirstRef = useRef<Message | undefined>(messages[0]);
  const firstRunRef = useRef(true);
  const bottomAnchorRef = useRef(false); // true = baru buka chat lama: tahan di pesan terakhir
  const bottomTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // penanda "user baru saja menekan kirim"
  const sendPendingRef = useRef(false);
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isSendingRef = useRef(isSending);
  isSendingRef.current = isSending;
  const markSent = useCallback(() => {
    sendPendingRef.current = true;
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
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
  // pesan user yang baru dikirim dianimasikan; membuka chat lama tidak
  const prevLenRef = useRef(messages.length);
  const freshRef = useRef<Set<number>>(new Set());
  if (messages.length !== prevLenRef.current) {
    const grew = messages.length - prevLenRef.current;
    if (grew > 0 && grew <= 2 && prevLenRef.current > 0) {
      for (let k = prevLenRef.current; k < messages.length; k++) if (messages[k]?.role === 'user') freshRef.current.add(k);
    } else if (grew < 0 || grew > 2) freshRef.current.clear();
    prevLenRef.current = messages.length;
  }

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

  const holdPosition = () => {
    anchorRef.current = true;
    if (anchorTimerRef.current) clearTimeout(anchorTimerRef.current);
    anchorTimerRef.current = setTimeout(() => { anchorRef.current = false; }, 1400);
  };

  useLayoutEffect(() => {
    const prevLen = prevCountRef.current;
    const sameChat = prevLen === 0 || messages[0] === prevFirstRef.current;
    prevCountRef.current = messages.length;
    prevFirstRef.current = messages[0];

    const isFirstRun = firstRunRef.current;
    firstRunRef.current = false;

    // user baru kirim pesan → naik ke atas layar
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
        bottomAnchorRef.current = false;
        if (bottomTimerRef.current) clearTimeout(bottomTimerRef.current);
        autoScrollEnabled.current = true;
        pinnedIndexRef.current = sentIdx;
        updateSpacer();
        const c = scrollContainerRef.current;
        const before = c?.scrollTop ?? 0;
        pinToTop(sentIdx, false);
        flyMessage(document.getElementById(`message-${sentIdx}`), c, (c?.scrollTop ?? 0) - before);
        holdPosition();
        return;
      }
    }

    // chat lama dibuka: langsung ke pesan terakhir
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

        // pesan dari Cylen Voice: tanpa spacer
        if ((messages[idx] as any).source === 'voice') {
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
        holdPosition();
        return;
      }
    }
    updateSpacer();
  }, [messages, updateSpacer, pinToTop]);

  const scrollToBottom = () => {
    autoScrollEnabled.current = true;
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  const handleSendWrapper = (images?: string[], pdfs?: { data: string; name: string }[], directText?: string) => {
    const finalPrompt = directText || inputText;
    if (finalPrompt.trim() !== '') setLastUserPrompt(finalPrompt);
    markSent();
    markSendOrigin(rootRef.current);
    if (!directText) setInputText('');
    onSend(images, pdfs, finalPrompt);
  };

  const handleSuggest = useStableCallback((text: string) => handleSendWrapper(undefined, undefined, text));
  const { lang: uiLang } = useT();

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
    if (!msg && !t) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const m: any = messages[i];
        if (m.role === 'assistant' && pickMedia(m).length) { msg = m; break; }
      }
    }
    const media = pickMedia(msg).filter(x => !t.includes(x.url));
    if (!media.length) { onSaveItem(text); return; }
    const first = media[0];
    onSaveItem(`${text}\n[[${first.kind}:${first.url}]]`.trim());
  });

  const handleResend = useStableCallback((content: string) => {
    if (isSending || !content.trim()) return;
    const original: any = [...messages]
      .reverse()
      .find(m => m.role === 'user' && (m.content || '').trim() === content.trim());
    markSent();
    markSendOrigin(rootRef.current);
    onSend(original?.images, original?.pdfs, content);
  });

  const handleEditMessage = useStableCallback((content: string) => {
    setInputText(content);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLTextAreaElement>('footer textarea:not([aria-hidden="true"])');
      if (!el) return;
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(content.length, content.length); } catch { /* abaikan */ }
    });
  });

  const lastMsg = messages[messages.length - 1];
  const lastAiMsgHasContent = lastMsg && lastMsg.role === 'assistant' && ((!!lastMsg.content && lastMsg.content.trim().length > 0) || !!(lastMsg as any).docLive);
  const showLoading = isSending && !lastAiMsgHasContent && activityStatus === 'idle';
  const hasUserMessage = messages.some(m => m.role === 'user');
  const isEmptyChat = !hasUserMessage && !isSending;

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

  // perpisahan hantu: 'send' saat kirim pesan pertama, 'exit' saat keluar Ghost Mode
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

  // user scroll sendiri → lepas kunci posisi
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

  const input = (compact: boolean) => (
    <ChatInput
      inputText={inputText}
      setInputText={setInputText}
      onSend={(imgs, pdfs, txt) => handleSendWrapper(imgs, pdfs, txt)}
      isSending={isSending}
      attachedImage={attachedImage}
      setAttachedImage={setAttachedImage}
      {...(compact ? { compact: true } : {})}
      mode={mode}
      onModeChange={onModeChange}
      isCanvasActive={isCanvasActive}
      onOpenCanvas={onOpenCanvas}
      onCloseCanvas={onCloseCanvas}
      onUpgradeClick={onUpgradeClick}
    />
  );

  const loading = (
    <CylenDynamicLoading
      isSearching={isSearching}
      userPrompt={lastUserPrompt}
      webCount={webCount}
      sources={searchSources} stage={searchStage} queries={searchQueries} topic={searchTopic} startedAt={searchStartedAt} notes={searchNotes} variant={loadingVariant} mode={mode}
    />
  );

  if (desktopWelcomeMode) {
    return <div className="w-full max-w-4xl mx-auto px-4 pointer-events-auto">{input(true)}</div>;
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

      <style>{FLOW_CSS}</style>
      <main ref={scrollContainerRef} onScroll={checkScroll} className="flex-1 overflow-y-auto p-4 md:px-8 pt-6 flex flex-col relative z-10 scroll-smooth" style={{ scrollbarWidth: 'none' }}>
        {isEmptyChat ? (
          isTemporary ? <GhostEmptyState /> : <EmptyState fromGhost={farewell === 'exit'} />
        ) : (!revealed && !isSending) ? (
          <ChatSkeleton />
        ) : (
          <div ref={contentRef} className="max-w-3xl mx-auto flex flex-col gap-10 w-full pb-[160px] cy-fade-in">
            {messages.map((msg, i) => {
              const isThisLastMessage = i === messages.length - 1;
              return (
                <React.Fragment key={i}>
                  <div id={`message-${i}`} className={freshRef.current.has(i) ? 'w-full cy-send-in' : 'w-full'}>
                    {(msg as any).isConnectionError ? (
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
                        suggestions={(msg as any).suggestions}
                        onSuggest={handleSuggest}
                        onResend={handleResend}
                        onEdit={handleEditMessage}
                        onTogglePin={onTogglePin}
                        onSaveItem={onSaveItem ? handleSaveItem : undefined}
                        onRegenerate={onRetry}
                        isStreaming={false}
                      />
                    )}
                    {/* Jawaban terputus (jaringan): teks yang sudah masuk tetap ada, satu ketukan untuk melanjutkan */}
                    {(msg as any).interrupted && isThisLastMessage && !isSending && (
                      <button
                        type="button"
                        onClick={() => handleSuggest(continueText(uiLang))}
                        className="cy-fade-in mt-3 h-10 px-5 rounded-full bg-[var(--sf)] border border-[var(--bd)] text-[var(--text)] text-[14px] font-bold active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                      >
                        {continueText(uiLang)}
                      </button>
                    )}
                  </div>

                  {i === lastUserIndex && <LoadingSlot show={showLoading}>{loading}</LoadingSlot>}
                </React.Fragment>
              );
            })}

            {showLoading && lastUserIndex === -1 && (
              <div className="w-full flex flex-col items-start mb-2">{loading}</div>
            )}

            <div ref={chatEndRef} style={{ scrollMarginBottom: 150 }} />
            <div ref={spacerRef} style={{ height: 0, flexShrink: 0 }} />
          </div>
        )}
      </main>

      {farewell && <GhostFarewell kind={farewell} />}

      <div className={`absolute bottom-40 right-6 md:right-10 z-[60] transition-all duration-400 ease-out ${showScrollButton ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-8 scale-75 pointer-events-none'}`}>
        <button onClick={scrollToBottom} className="w-12 h-12 flex items-center justify-center bg-[var(--ac)] text-[var(--at)] rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.2)] hover:scale-110 active:scale-90 transition-all border border-white/10">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>

      <div className="absolute bottom-0 left-0 w-full z-[100] pointer-events-none">
        {input(false)}
      </div>
    </div>
  );
};
