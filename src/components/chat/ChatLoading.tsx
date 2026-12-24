import React, { useRef, useEffect, useState } from 'react';
import { SearchingIndicator } from './components/search/SearchingIndicator';
import type { SearchStage } from './components/search/SearchingIndicator';
import type { LoadingVariant } from '../../services/narratorService';
import type { SourceLike } from './components/search/sourceUtils';
import { HelixNote } from './components/docs/DocViews';
import { useDocNote } from '../../lib/docNoteStore';
import { usePageText } from '../../lib/i18n';
import { NOTICE_NS, NOTICE_TEXT } from '../../lib/noticeText';
import { useAgentLoad } from '../../lib/agentLoadStore';
import { AgentLoadingRow } from './components/search/AgentLoadingRow';

// ── KARTU ERROR: menjelaskan penyebab sebenarnya, ikut bahasa yang dipilih ──
export const ConnectionErrorCard = ({ type, detail, onRetry }: { type?: string; detail?: string; onRetry?: () => void }) => {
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

// ── LOADING chat biasa: helix 2 titik tanpa teks ──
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
    <div className="flex items-center gap-3">
      <div style={{ position: 'relative', width: '36px', height: '14px', flexShrink: 0 }}>
        <div style={{ position: 'absolute', width: '7px', height: '7px', borderRadius: '50%', background: 'var(--text)', animation: 'helix-h-1 1.2s ease-in-out infinite' }} />
        <div style={{ position: 'absolute', width: '7px', height: '7px', borderRadius: '50%', background: 'var(--text)', animation: 'helix-h-2 1.2s ease-in-out infinite' }} />
      </div>
    </div>
  </div>
);

// ── Animasi: pesan baru naik dari bawah, loading muncul pelan ──
export const FLOW_CSS = `
@keyframes cySendIn { from { opacity: 0; transform: translateY(18px) scale(.95); } to { opacity: 1; transform: none; } }
.cy-send-in { transform-origin: 100% 100%; animation: cySendIn .46s cubic-bezier(.22,.8,.24,1) both; }
@keyframes cyLoadIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.cy-load-in { animation: cyLoadIn .4s cubic-bezier(.22,.8,.24,1) .36s both; }
@media (prefers-reduced-motion: reduce) { .cy-send-in, .cy-load-in { animation: none; } }
`;

/** Pembungkus loading: saat jawaban datang, loading memudar & mengecil ±0,3 dtk lalu dilepas. */
export const LoadingSlot: React.FC<{ show: boolean; children: React.ReactNode }> = ({ show, children }) => {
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

// Helix polos; kalau user minta dibuatkan dokumen → helix + kalimat singkat
const HelixLoadingSwitch: React.FC = () => {
  const note = useDocNote();
  if (note) return <HelixNote text={note.text} />;
  return <HelixLoadingLegacy />;
};

export const CylenDynamicLoading: React.FC<{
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
  // 🤖 AI sedang menjalankan aksi di app user: logo app + kalimat status + Alur
  const agent = useAgentLoad();
  // helix yang sedang "pamit" saat berganti ke loading pencarian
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
