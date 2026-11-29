import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Phone, X } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useGroupCalls } from '../../hooks/useGroupCalls';
import { usePublicProfiles } from '../../hooks/usePublicProfiles';
import { RING_MS, isCallAlive, joinCall, leaveCall } from '../../lib/groupCall';
import { requestOpenCall } from '../../lib/callBridge';

/**
 * Notifikasi telepon masuk, muncul dari atas di halaman mana pun (pasang SEKALI di App.tsx).
 * Berdering + getar selama RING_MS. Kalau tab sedang di background → notifikasi browser.
 */
const CSS = `
.ic-banner{position:fixed;left:0;right:0;top:0;z-index:10000;display:flex;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px 0;pointer-events:none;transform:translate3d(0,-130%,0);transition:transform .36s cubic-bezier(.32,.72,0,1);will-change:transform}
.ic-banner[data-show="true"]{transform:translate3d(0,0,0)}
.ic-card{pointer-events:auto;width:100%;max-width:440px;display:flex;align-items:center;gap:12px;padding:12px;border-radius:26px;background:var(--bg);color:var(--text);border:1px solid var(--bd);box-shadow:0 12px 32px rgba(0,0,0,.28)}
@keyframes ic-ring{0%,100%{transform:rotate(0)}15%{transform:rotate(-14deg)}30%{transform:rotate(12deg)}45%{transform:rotate(-8deg)}60%{transform:rotate(5deg)}}
.ic-ring{animation:ic-ring 1.4s ease-in-out infinite;transform-origin:center}
@media (prefers-reduced-motion:reduce){.ic-banner{transition-duration:.01s}.ic-ring{animation:none}}
`;

// Nada dering sederhana lewat WebAudio (tanpa file). Browser hanya mengizinkan kalau user sudah pernah menyentuh app.
const useRingtone = (on: boolean) => {
  useEffect(() => {
    if (!on) return;
    let ctx: AudioContext | null = null;
    let timer: number | undefined;
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      ctx = new AC();
      const beep = (at: number, f: number) => {
        if (!ctx) return;
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.18, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
        o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.3);
      };
      const ring = () => {
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const t = ctx.currentTime; beep(t, 880); beep(t + 0.35, 660);
        try { navigator.vibrate?.([300, 150, 300]); } catch { /* iOS tidak mendukung */ }
      };
      ring();
      timer = window.setInterval(ring, 2200);
    } catch { /* diam saja */ }
    return () => {
      if (timer) window.clearInterval(timer);
      try { ctx?.close(); } catch { /* abaikan */ }
      try { navigator.vibrate?.(0); } catch { /* abaikan */ }
    };
  }, [on]);
};

export const IncomingCallBanner: React.FC = () => {
  const calls = useGroupCalls();
  const myId = auth.currentUser?.uid;
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const notifiedRef = useRef<Set<string>>(new Set());

  // Panggilan yang sedang berdering untuk kita
  const ringing = useMemo(() => {
    if (!myId) return null;
    return Object.values(calls).find(c =>
      isCallAlive(c, now) &&
      c.ringFor?.includes(myId) && !c.joined.includes(myId) && c.startedBy !== myId &&
      now - c.ringAt < RING_MS && !dismissed.has(`${c.groupId}:${c.ringAt}`)
    ) || null;
  }, [calls, myId, now, dismissed]);

  // Detik berjalan hanya selama ada panggilan di data (supaya hemat)
  const hasAny = Object.keys(calls).length > 0;
  useEffect(() => {
    if (!hasAny) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasAny]);

  const getProfile = usePublicProfiles(ringing ? [ringing.startedBy] : []);
  const prof: any = ringing ? getProfile(ringing.startedBy) : undefined;
  const callerName = prof?.name?.trim() || ringing?.startedByName || '';
  const callerAvatar: string | undefined = prof?.avatar || undefined;

  useRingtone(!!ringing);

  // Tab di background → notifikasi browser (izin diminta saat user menekan "Mulai" panggilan)
  useEffect(() => {
    if (!ringing) return;
    const key = `${ringing.groupId}:${ringing.ringAt}`;
    if (notifiedRef.current.has(key)) return;
    if (!document.hidden || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    notifiedRef.current.add(key);
    try {
      const n = new Notification(ringing.title, {
        body: `${callerName} memanggil di grup`,
        tag: `call-${ringing.groupId}`,
        requireInteraction: true,
        ...(callerAvatar && callerAvatar.length < 200000 ? { icon: callerAvatar } : {}),
      });
      n.onclick = () => { window.focus(); n.close(); accept(ringing.groupId); };
    } catch { /* abaikan */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ringing, callerName, callerAvatar]);

  const accept = async (groupId: string) => {
    if (myId) {
      try {
        await joinCall(groupId, myId);
        // satu panggilan sekali waktu: keluar dari panggilan lain yang sedang kita ikuti
        const other = Object.values(calls).find(c => c.groupId !== groupId && isCallAlive(c) && c.joined.includes(myId));
        if (other) await leaveCall(other.groupId, myId);
      } catch (e) { console.error(e); }
    }
    requestOpenCall(groupId);
  };
  const decline = () => { if (ringing) setDismissed(s => new Set(s).add(`${ringing.groupId}:${ringing.ringAt}`)); };

  const shown = ringing;
  return (
    <div className="ic-banner" data-show={!!shown} aria-hidden={!shown} role="alert">
      <style>{CSS}</style>
      {shown && (
        <div className="ic-card">
          <div className="w-12 h-12 rounded-full bg-[var(--text)] text-[var(--bg)] flex items-center justify-center text-[18px] font-bold shrink-0 overflow-hidden">
            {callerAvatar
              ? <img src={callerAvatar} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              : (callerName[0] || '?').toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-bold truncate">{callerName}</p>
            <p className="text-[12.5px] text-[var(--mu)] truncate flex items-center gap-1.5">
              <Phone size={12} className="ic-ring shrink-0" /> Memanggil di {shown.title}
            </p>
          </div>
          <button onClick={decline} aria-label="Tutup" className="w-11 h-11 rounded-full flex items-center justify-center bg-[var(--ib)] text-[var(--text)] active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
            <X size={18} strokeWidth={2.5} />
          </button>
          <button onClick={() => accept(shown.groupId)} aria-label="Buka panggilan" className="h-11 px-5 rounded-full flex items-center justify-center gap-2 bg-[var(--ac)] text-[var(--at)] text-[13px] font-bold active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
            <Phone size={16} strokeWidth={2.5} /> Buka
          </button>
        </div>
      )}
    </div>
  );
};
