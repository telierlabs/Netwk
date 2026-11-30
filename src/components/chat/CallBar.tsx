import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PhoneOff } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useGroupCalls } from '../../hooks/useGroupCalls';
import { clearOngoingCall, showOngoingCall } from '../../lib/callNotify';
import { BEAT_MS, heartbeat, isCallAlive, isCallEnding, leaveCall, subscribeEnding, type CallDoc } from '../../lib/groupCall';

/**
 * Kartu "Panggilan berlangsung" (gaya WhatsApp): muncul di ATAS header halaman mana pun selama kita masih di panggilan
 * tetapi layar zoom sedang diperkecil. Pasang SEKALI di App.tsx. Ketuk kartu = kembali ke zoom, tombol telepon = akhiri.
 */

/** Panggilan hidup yang SEDANG kita ikuti (null = tidak sedang di panggilan). */
export function useMyCall(): CallDoc | null {
  const calls = useGroupCalls();
  const [now, setNow] = useState(() => Date.now());
  const any = Object.keys(calls).length > 0;
  useEffect(() => {
    if (!any) return;
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [any]);
  const [endTick, setEndTick] = useState(0);
  useEffect(() => subscribeEnding(() => setEndTick(t => t + 1)), []);
  const myId = auth.currentUser?.uid;
  return useMemo(
    () => (myId ? Object.values(calls).find(c => isCallAlive(c, now) && c.joined.includes(myId) && !isCallEnding(c.groupId)) ?? null : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calls, myId, now, endTick]
  );
}

const Timer: React.FC<{ startedAt: number }> = ({ startedAt }) => {
  const [, setT] = useState(0);
  useEffect(() => { const id = window.setInterval(() => setT(t => t + 1), 1000); return () => window.clearInterval(id); }, []);
  const s = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return <>{h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`}</>;
};

const CSS = `
.cb-wrap{flex:none;overflow:hidden;max-height:0;position:relative;z-index:400;transition:none;background:var(--bg)}
.cb-wrap[data-show="true"]{max-height:76px;transition:max-height .3s cubic-bezier(.32,.72,0,1) .38s}
.cb-card{margin:6px 10px 4px;height:58px;border-radius:20px;background:var(--ac);color:var(--at);display:flex;align-items:center;gap:11px;padding:0 8px 0 10px;cursor:pointer;transform:translate3d(0,-8px,0);opacity:0;transition:none}
.cb-wrap[data-show="true"] .cb-card{transform:none;opacity:1;transition:transform .3s cubic-bezier(.32,.72,0,1) .38s,opacity .25s .38s}
.cb-card:active{transform:scale(.985)}
.cb-av{width:38px;height:38px;border-radius:50%;background:var(--at);color:var(--ac);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex:none;position:relative;overflow:visible}
.cb-av img{width:100%;height:100%;border-radius:50%;object-fit:cover}
.cb-av i{position:absolute;right:-1px;bottom:-1px;width:11px;height:11px;border-radius:50%;background:var(--ac);border:2px solid var(--at);display:block;animation:cb-pulse 1.6s infinite}
@keyframes cb-pulse{50%{transform:scale(.7);opacity:.6}}
.cb-tx{flex:1;min-width:0}
.cb-tx b{display:block;font-size:14px;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cb-tx span{display:flex;align-items:center;gap:6px;font-size:12px;opacity:.7;margin-top:2px;white-space:nowrap}
.cb-eq{display:inline-flex;gap:2px;align-items:center;height:11px}
.cb-eq u{display:block;width:2.5px;height:100%;background:currentColor;border-radius:2px;animation:cb-eq 1s ease-in-out infinite}
.cb-eq u:nth-child(2){animation-delay:.15s}.cb-eq u:nth-child(3){animation-delay:.3s}
@keyframes cb-eq{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}
.cb-back{height:38px;padding:0 14px;border-radius:999px;background:var(--at);color:var(--ac);font:700 12.5px inherit;font-family:inherit;display:flex;align-items:center;border:0;flex:none}
.cb-end{width:38px;height:38px;border-radius:50%;background:rgba(127,127,127,.22);color:inherit;border:0;display:flex;align-items:center;justify-content:center;flex:none}
@media (prefers-reduced-motion:reduce){.cb-wrap,.cb-card,.cb-eq u,.cb-av i{transition-duration:.01s!important;animation:none!important}}
`;

export const CallBar: React.FC<{
  groups: { id: string; avatar?: string | null }[];
  /** true = layar zoom sedang terbuka (kartu disembunyikan) */
  zoomOpen: boolean;
  onReturn: (groupId: string) => void;
}> = ({ groups, zoomOpen, onReturn }) => {
  const call = useMyCall();
  const lastRef = useRef<CallDoc | null>(null);
  if (call) lastRef.current = call;
  const c = call ?? lastRef.current;
  const show = !!call && !zoomOpen;

  // Detak jantung: panggilan tetap hidup selama kita di dalamnya, apa pun halaman yang sedang dibuka
  const gid = call?.groupId;
  useEffect(() => {
    if (!gid) return;
    const cid = call?.callId;
    const id = window.setInterval(() => heartbeat(gid, cid), BEAT_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gid, call?.callId]);

  // Notifikasi sistem "panggilan berlangsung" selama app di latar belakang (hilang saat kembali / panggilan berakhir)
  const nTitle = call?.title;
  const nCount = call ? (call.joined?.length || 0) + (call.ais?.length || 0) : 0;
  const nStart = call?.startedAt;
  useEffect(() => {
    if (!gid || !nStart) { clearOngoingCall(); return; }
    const sync = () => {
      if (document.visibilityState === 'hidden') showOngoingCall({ groupId: gid, title: nTitle || '', count: nCount, startedAt: nStart });
      else clearOngoingCall();
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => { document.removeEventListener('visibilitychange', sync); };
  }, [gid, nTitle, nCount, nStart]);
  useEffect(() => () => { clearOngoingCall(); }, []);

  if (!c) return null;
  const avatar = groups.find(g => g.id === c.groupId)?.avatar || '';
  const count = (c.joined?.length || 0) + (c.ais?.length || 0);

  return (
    <div className="cb-wrap" data-show={show} aria-hidden={!show}>
      <style>{CSS}</style>
      <div
        className="cb-card"
        role="button"
        tabIndex={show ? 0 : -1}
        onClick={() => { if (show) onReturn(c.groupId); }}
      >
        <div className="cb-av">
          {avatar ? <img src={avatar} alt="" /> : (c.title?.[0] || 'C').toUpperCase()}
          <i />
        </div>
        <div className="cb-tx">
          <b>{c.title}</b>
          <span><span className="cb-eq"><u /><u /><u /></span><Timer startedAt={c.startedAt} /> · {count} peserta</span>
        </div>
        <button className="cb-back" onClick={e => { e.stopPropagation(); if (show) onReturn(c.groupId); }}>Kembali</button>
        <button
          className="cb-end"
          aria-label="Akhiri panggilan"
          onClick={e => { e.stopPropagation(); const me = auth.currentUser?.uid; if (me) leaveCall(c.groupId, me); }}
        >
          <PhoneOff size={18} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
};
