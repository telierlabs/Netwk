import React, { useRef, useEffect, useState } from 'react';
import { usePageText } from '../../lib/i18n';
import { APP_NS, APP_TEXT } from '../../lib/appText';

// ── LAYAR PRIVATE CHAT (Ghost Mode) ──
const GHOST_TEXT = {
  id: { phrases: ['Apa yang bisa saya bantu?', 'Obrolan ini tidak disimpan', 'Tanya apa saja di sini', 'Rahasia kita berdua'] },
  en: { phrases: ['What can I help with?', 'This chat isn’t saved', 'Ask me anything', 'Just between us'] },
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
[data-sidebar-open="true"] .cy-gh-float, [data-sidebar-open="true"] .cy-gh-halo { animation-play-state: paused !important; }
@media (prefers-reduced-motion: reduce) {
  .cy-gh-rise, .cy-gh-float, .cy-gh-halo-in, .cy-gh-halo, .cy-ph-in, .cy-ph-out, .cy-gh-desc { animation: none !important; }
  .cy-gh-rise { opacity: .4; }
  .cy-gh-desc { opacity: .4; }
}
`;

// kalimat yang sedang tampil (dibaca GhostFarewell)
const GHOST_STATE = { cur: 0 };

export const GhostEmptyState = () => {
  const ax = usePageText(APP_NS, APP_TEXT);
  const { phrases } = usePageText('ghost', GHOST_TEXT);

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
    tick(3800);
    return () => { alive = false; ids.forEach(clearTimeout); };
  }, [phrases.length]);

  // ── mata hidup: kedip acak + sesekali melirik ──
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
          if (r > 0.75) ids.push(window.setTimeout(() => { if (alive) blink(); }, 280));
        }
        loop();
      }, 1500 + Math.random() * 2800));
    };
    ids.push(window.setTimeout(() => { if (!alive) return; blink(); loop(); }, 1250));
    return () => { alive = false; ids.forEach(clearTimeout); };
  }, []);

  const eyeStyle: React.CSSProperties = { transformOrigin: '12px 10px' };

  return (
    <div className="flex-1 flex flex-col items-center justify-center pointer-events-none select-none" style={{ paddingBottom: '20vh' }}>
      <style>{GHOST_CSS}</style>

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
              <path d={GHOST_BODY} />
            </svg>
          </div>
        </div>
      </div>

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

// ── PERPISAHAN HANTU ('send' = kirim pesan pertama, 'exit' = keluar Ghost Mode) ──
const GHOST_PUFFS = [
  { left: 8, px: '-14px', d: 0.12 }, { left: 30, px: '10px', d: 0.2 }, { left: 52, px: '-8px', d: 0.28 },
  { left: 72, px: '16px', d: 0.18 }, { left: 92, px: '-6px', d: 0.34 }, { left: 18, px: '12px', d: 0.4 },
];
const GHOST_BODY = 'M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z';

export const GhostFarewell: React.FC<{ kind: 'send' | 'exit' }> = ({ kind }) => {
  const ax = usePageText(APP_NS, APP_TEXT);
  const { phrases } = usePageText('ghost', GHOST_TEXT);
  const phrase = phrases[GHOST_STATE.cur % phrases.length];
  const send = kind === 'send';

  const ghostSvg = (className: string, style?: React.CSSProperties, closeEyes = false, key?: number) => (
    <svg key={key} className={className} style={style} width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="var(--text)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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

        {send && GHOST_PUFFS.map((p, i) => (
          <div key={i} className="cy-puff" style={{ left: p.left, top: 70, animationDelay: `${p.d}s`, ['--px' as any]: p.px }} />
        ))}
        {send && [1, 2, 3].map(i => (
          ghostSvg('cy-wisp-c', { animationDelay: `${i * 0.075}s`, ['--r' as any]: `${-3 * i}deg`, ['--ty' as any]: `${-120 - i * 14}px` }, false, i)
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
