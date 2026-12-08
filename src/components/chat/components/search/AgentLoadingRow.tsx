// Simpan sebagai: src/components/chat/components/search/AgentLoadingRow.tsx  (FILE BARU)
// Baris loading saat AI menjalankan aksi di app user (Gmail, Calendar, GitHub, ...).
//   [logo app]  Mengecek email  >        ← kalimat berkilau, bisa diketuk → popup "Alur"
// Saat aksi berisiko menunggu izin: "Menunggu izinmu". Setelah aksi selesai: "Menyusun jawaban".
// Sebelum aksi dikenali, loading tetap helix 2 titik seperti biasa (tidak diubah). Warna dari variabel tema.
import React, { memo, useEffect, useRef, useState } from 'react';
import { useT } from '../../../../lib/i18n';
import { useAgentActions } from '../../../../lib/agentActions';
import { AGENT_TXT } from '../../../../lib/agentStatus';
import type { AgentLoadState } from '../../../../lib/agentLoadStore';
import { LOADING_CSS } from './LoadingIcons';
import { Chevron, FlowSheet } from './FlowSheet';
import { AgentLogo } from './AgentBrand';

export const AgentLoadingRow = memo(({ state }: { state: AgentLoadState }) => {
  const { lang } = useT();
  const tx = AGENT_TXT[lang === 'en' ? 'en' : 'id'];
  const items = useAgentActions();
  const waiting = items.some(i => i.chatId === state.key && i.status === 'pending');
  const [open, setOpen] = useState(false);

  const last = state.steps[state.steps.length - 1];
  const toolkit = last?.toolkit || '';
  const current = waiting ? tx.approve : state.phase === 'write' ? tx.write : (last?.title || tx.think);

  // kalimat lama memudar naik, kalimat baru masuk dari bawah (sama seperti baris loading pencarian)
  const [prev, setPrev] = useState<string | null>(null);
  const shown = useRef(current);
  useEffect(() => {
    if (current === shown.current) return;
    setPrev(shown.current);
    shown.current = current;
    const t = setTimeout(() => setPrev(null), 300);
    return () => clearTimeout(t);
  }, [current]);

  return (
    <>
      <style>{`${LOADING_CSS}
        .cy-ag { display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; padding: 10px 2px; margin: 0; border: 0; background: none; color: var(--text); font-family: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; animation: cy-fl-in .3s ease both; pointer-events: auto; }
        .cy-ag:active { opacity: .7; }
        .cy-ag-txt { position: relative; display: block; flex: 1 1 auto; min-width: 0; height: 26px; overflow: hidden; }
        .cy-ag-line { position: absolute; left: 0; top: 0; right: 0; font-size: 16px; line-height: 26px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; animation: cy-fl-in .4s ease both; }
        .cy-ag-line.out { animation: cy-fl-out .25s ease both; }
      `}</style>
      <button type="button" className="cy-ag" role="status" aria-live="polite" aria-label={`${current}. ${tx.tap}`} onClick={() => setOpen(true)}>
        <AgentLogo toolkit={toolkit} size={28} />
        <span className="cy-ag-txt">
          {prev !== null && <span key={'p' + prev} className="cy-ag-line out cy-fl-shim">{prev}</span>}
          <span key={current} className="cy-ag-line cy-fl-shim">{current}</span>
        </span>
        <Chevron size={18} style={{ color: 'var(--mu)' }} />
      </button>
      <FlowSheet open={open} onClose={() => setOpen(false)} data={{ agent: { steps: state.steps } }} stage={state.phase === 'write' ? 'write' : undefined} />
    </>
  );
});
AgentLoadingRow.displayName = 'AgentLoadingRow';
