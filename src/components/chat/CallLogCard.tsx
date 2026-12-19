import React, { memo, useEffect, useState } from 'react';
import { Phone, PhoneMissed } from 'lucide-react';
import type { CallLog } from '../../lib/groupCall';
import { usePageText } from '../../lib/i18n';
import { CALLUI_NS, CALLUI_TEXT, fill } from '../../lib/callUiText';

/**
 * Kartu riwayat panggilan di chat grup (gaya riwayat telepon WhatsApp). Satu kartu per panggilan:
 * berlangsung → selesai / tak terjawab. Hanya angka timernya yang bergerak, sisanya statis supaya chat tetap mulus.
 * Semua teks ikut bahasa aplikasi (profile.lang) lewat namespace 'callui'.
 */
export interface CallLogProfile { name: string; avatar?: string | null }

const pad = (n: number) => String(n).padStart(2, '0');
export const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
};
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const LiveTimer = memo(({ startedAt }: { startedAt: number }) => {
  const [, setT] = useState(0);
  useEffect(() => { const id = window.setInterval(() => setT(t => t + 1), 1000); return () => window.clearInterval(id); }, []);
  return <>{fmtDuration(Date.now() - startedAt)}</>;
});

const Dot: React.FC<{ label: string; src?: string | null; tone?: 'me' | 'ai' }> = ({ label, src, tone }) => (
  <span
    className={
      'w-[26px] h-[26px] -ml-2 first:ml-0 rounded-full overflow-hidden flex items-center justify-center text-[11px] font-bold border-2 border-[var(--sf)] shrink-0 ' +
      (tone === 'ai' ? 'bg-[var(--ib)] text-[var(--text)]' : 'bg-[var(--text)] text-[var(--bg)]')
    }
  >
    {src ? <img src={src} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" /> : (label?.[0] || '?').toUpperCase()}
  </span>
);

interface Props {
  log: CallLog;
  /** panggilan ini masih hidup sekarang (dokumen panggilan ada & berdetak) */
  alive: boolean;
  /** uid yang sedang di panggilan (hanya dipakai saat berlangsung) */
  liveIds?: string[];
  iAmIn: boolean;
  resolve: (uid: string) => CallLogProfile;
  onJoin: () => void;
  onOpen: () => void;
  onRecall: () => void;
  /** tombol "Panggil lagi" hanya muncul kalau tidak ada panggilan lain yang sedang berjalan */
  canRecall: boolean;
  /** tidak dipakai lagi (teks sekarang ikut bahasa aplikasi); dibiarkan opsional supaya pemanggil lama tidak error */
  L?: (id: string, en: string) => string;
}

const BTN = 'h-[34px] px-4 rounded-full text-[12.5px] font-bold shrink-0 active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none [-webkit-tap-highlight-color:transparent]';

export const CallLogCard: React.FC<Props> = memo(({ log, alive, liveIds, iAmIn, resolve, onJoin, onOpen, onRecall, canRecall }) => {
  const cu = usePageText(CALLUI_NS, CALLUI_TEXT);
  const live = log.status === 'live' && alive;
  const missed = log.status === 'missed';
  const endedAt = log.endedAt ?? (log.status === 'live' ? (log.beat ?? log.startedAt) : log.startedAt);
  const ids = (live && liveIds && liveIds.length ? liveIds : log.people) || [];
  const profiles = ids.map(id => ({ id, ...resolve(id) }));
  const shown = profiles.slice(0, 4);
  const extra = Math.max(0, profiles.length - shown.length);
  const names = [...profiles.map(p => p.name), ...(log.ais || [])].filter(Boolean).join(', ');
  const starter = resolve(log.startedBy).name || log.startedByName;

  const title = live ? cu.clProgress
    : missed ? cu.clMissed
    : cu.clEnded;
  const sub = live ? <>{cu.clStarted} {starter} · <LiveTimer startedAt={log.startedAt} /></>
    : missed ? <>{cu.clFrom} {starter}</>
    : <>{cu.duration} {fmtDuration(endedAt - log.startedAt)}</>;

  return (
    <div className="w-full flex justify-center" style={{ contain: 'layout paint' }}>
      <div className="w-full max-w-[340px] rounded-[22px] bg-[var(--sf)] border border-[var(--bd)] px-3.5 py-3 flex flex-col gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className={'relative w-[38px] h-[38px] rounded-full flex items-center justify-center shrink-0 ' + (live ? 'bg-[var(--ac)] text-[var(--at)]' : 'bg-[var(--ib)] text-[var(--text)]')}>
            {missed ? <PhoneMissed size={18} strokeWidth={2} /> : <Phone size={18} strokeWidth={2} />}
            {live && <span className="absolute -right-px -bottom-px w-2.5 h-2.5 rounded-full bg-[var(--ac)] border-2 border-[var(--sf)]" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold text-[var(--text)] truncate leading-tight">{title}</div>
            <div className="text-[12px] text-[var(--mu)] truncate mt-0.5">{sub}</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center shrink-0">
            {shown.map(p => <Dot key={p.id} label={p.name} src={p.avatar} />)}
            {extra > 0 && <Dot label={'+'} tone="ai" />}
            {!missed && (log.ais || []).slice(0, 2).map(a => <Dot key={a} label={a} tone="ai" />)}
          </div>
          <div className="text-[12px] text-[var(--mu)] truncate flex-1 min-w-0">
            {missed ? cu.clNobody : names}
          </div>
          {live
            ? <button onClick={iAmIn ? onOpen : onJoin} className={BTN + ' bg-[var(--ac)] text-[var(--at)]'}>{iAmIn ? cu.clOpen : cu.clJoin}</button>
            : canRecall && <button onClick={onRecall} className={BTN + ' bg-[var(--ib)] text-[var(--text)]'}>{cu.clCallAgain}</button>}
        </div>

        {!live && (
          <div className="flex justify-between text-[11px] font-mono text-[var(--mu)]">
            <span>{missed ? clock(log.startedAt) : `${clock(log.startedAt)} – ${clock(endedAt)}`}</span>
            {!missed && <span>{fill(cu.clJoinedN, { n: profiles.length + (log.ais?.length || 0) })}</span>}
          </div>
        )}
      </div>
    </div>
  );
});
