// Simpan sebagai: src/components/chat/AgentActionCard.tsx  (FILE BARU)
// Kartu izin aksi agent di dalam chat (pengganti popup bawaan browser).
//  menunggu  : judul + isi aksi + tombol [Tolak] [Izinkan]
//  memproses : tombol Izinkan berputar (loading) di tempat
//  selesai   : tombol berubah jadi centang, isi aksi tetap terlihat di bawahnya
// Warna ikut tema aplikasi (--bg --sf --bd --text --mu --ac --at).
import { agentT } from '../../lib/agentText';
import React from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Loader2, ShieldCheck, X, AlertTriangle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useProfile } from '../../hooks/useProfile';
import {
  useAgentActions,
  approveAgentAction,
  rejectAgentAction,
  type AgentActionItem,
} from '../../lib/agentActions';

const GREEN = '#2fa36b';
const RED = '#e5484d';

const TXT = {
  id: {
    pending: 'Menunggu izin kamu',
    running: 'Sedang diproses',
    done: 'Selesai',
    rejected: 'Dibatalkan, tidak ada yang dijalankan',
    error: 'Gagal dijalankan',
    allow: 'Izinkan',
    deny: 'Tolak',
    processing: 'Memproses',
  },
  en: {
    pending: 'Waiting for your approval',
    running: 'Working on it',
    done: 'Done',
    rejected: 'Cancelled, nothing was run',
    error: 'Could not run',
    allow: 'Allow',
    deny: 'Deny',
    processing: 'Working',
  },
} as const;

const cardTxt = (l: string) => ({
  pending: agentT(l, 'Waiting for your approval'), running: agentT(l, 'Working on it'), done: agentT(l, 'Done'),
  rejected: agentT(l, 'Cancelled, nothing was run'), error: agentT(l, 'Could not run'), allow: agentT(l, 'Allow'),
  deny: agentT(l, 'Deny'), processing: agentT(l, 'Working'),
});

// Centang yang "tergambar" saat aksi selesai
const AnimatedCheck: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = 'currentColor' }) => {
  const reduce = useReducedMotion();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <motion.path
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: reduce ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduce ? 0 : 0.35, ease: 'easeOut' }}
      />
    </svg>
  );
};

const StatusIcon: React.FC<{ status: AgentActionItem['status'] }> = ({ status }) => {
  const base = 'w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0';
  if (status === 'done') {
    return (
      <div className={base} style={{ background: `${GREEN}22`, color: GREEN }}>
        <AnimatedCheck />
      </div>
    );
  }
  if (status === 'error') {
    return <div className={base} style={{ background: `${RED}22`, color: RED }}><AlertTriangle size={17} /></div>;
  }
  if (status === 'rejected') {
    return <div className={cn(base, 'bg-[var(--bd)] text-[var(--mu)]')}><X size={17} /></div>;
  }
  return <div className={cn(base, 'bg-[var(--bd)] text-[var(--text)]')}><ShieldCheck size={17} /></div>;
};

export const AgentActionCard: React.FC<{ item: AgentActionItem; elevated?: boolean }> = ({ item, elevated }) => {
  const { profile } = useProfile();
  const ul: string = (profile as any)?.lang || 'id';
  const t = ul === 'id' ? TXT.id : cardTxt(ul);

  const lines = item.description.split('\n');
  const title = lines[0] || item.tool;
  const body = lines.slice(1).join('\n').trim();

  const statusText =
    item.status === 'pending' ? t.pending :
    item.status === 'running' ? t.running :
    item.status === 'done' ? t.done :
    item.status === 'rejected' ? t.rejected :
    `${t.error}${item.error ? `: ${item.error}` : ''}`;

  const isPending = item.status === 'pending';
  const isRunning = item.status === 'running';
  const isDone = item.status === 'done';

  return (
    <div
      className={cn(
        'w-full rounded-2xl border border-[var(--bd)] bg-[var(--sf)] p-4 text-[var(--text)]',
        elevated && 'shadow-[0_10px_34px_rgba(0,0,0,0.28)]',
      )}
      data-status={item.status}
    >
      <div className="flex items-start gap-3">
        <StatusIcon status={item.status} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug break-words">{title}</p>
          <p
            className="mt-0.5 text-[13px] leading-snug"
            style={{ color: item.status === 'error' ? RED : item.status === 'done' ? GREEN : 'var(--mu)' }}
          >
            {statusText}
          </p>
          {item.note && (isPending || isRunning) && (
            <p className="mt-1 text-[12px] leading-snug text-[var(--mu)]">{item.note}</p>
          )}
        </div>
      </div>

      {(isPending || isRunning) && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => rejectAgentAction(item.id)}
            disabled={!isPending}
            className="h-11 flex-1 rounded-xl border border-[var(--bd)] text-[14px] font-medium text-[var(--text)] transition-opacity disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]"
          >
            {t.deny}
          </button>
          <button
            type="button"
            onClick={() => approveAgentAction(item.id)}
            disabled={!isPending}
            aria-busy={isRunning}
            className="h-11 flex-[1.6] rounded-xl bg-[var(--ac)] text-[var(--at)] text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]"
          >
            {isRunning ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {t.processing}
              </>
            ) : (
              t.allow
            )}
          </button>
        </div>
      )}

      {isDone && (
        <div
          className="mt-3 h-11 rounded-xl flex items-center justify-center gap-2 text-[14px] font-semibold"
          style={{ background: `${GREEN}22`, color: GREEN }}
        >
          <AnimatedCheck size={18} color={GREEN} />
          {t.done}
        </div>
      )}

      {body && (
        <p className="mt-3 max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--bd)] bg-[var(--bg)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--mu)]">
          {body}
        </p>
      )}
    </div>
  );
};

// Mode floating (disarankan): taruh SATU kali di App.tsx, kartu melayang di atas kolom ketik, dipakai chat pribadi dan grup.
// Mode biasa: taruh tepat setelah daftar pesan kalau mau kartu ikut menggulung bersama chat.
export const AgentActionHost: React.FC<{ chatId?: string | null; floating?: boolean; className?: string }> = ({ chatId, floating, className }) => {
  const items = useAgentActions();
  const reduce = useReducedMotion();
  const shown = chatId === undefined ? items : items.filter(i => i.chatId === chatId);

  const list = (
    <AnimatePresence initial={false}>
      {shown.map(i => (
        <motion.div
          key={i.id}
          layout={!reduce}
          initial={{ opacity: 0, y: reduce ? 0 : 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? 0 : 8 }}
          transition={{ duration: reduce ? 0 : 0.2, ease: 'easeOut' }}
        >
          <AgentActionCard item={i} elevated={floating} />
        </motion.div>
      ))}
    </AnimatePresence>
  );

  if (floating) {
    return (
      <div
        className="pointer-events-none fixed inset-x-0 z-[300] flex justify-center px-3"
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 92px)' }}
        role="region"
        aria-live="polite"
      >
        <div className="pointer-events-auto flex w-full max-w-[560px] flex-col gap-2">{list}</div>
      </div>
    );
  }

  if (shown.length === 0) return null;
  return (
    <div className={cn('mx-auto flex w-full max-w-[720px] flex-col gap-3 px-4 py-2', className)} role="region" aria-live="polite">
      {list}
    </div>
  );
};
