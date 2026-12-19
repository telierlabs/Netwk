// ─────────────────────────────────────────────
// MESSAGE ACTION SHEET — src/components/chat/MessageActionSheet.tsx  (FILE BARU)
// Popup dari bawah saat bubble pesan grup diketuk:
//   Balas · Salin · Pin / Lepas pin · Edit (pesan sendiri) · Hapus
// Hapus → langkah kedua:
//   "Hapus untuk saya"  : hanya hilang di layar kita (di layar lain pesan tetap ada)
//   "Hapus untuk semua" : hanya admin (pesan siapa pun) atau pengirim (pesannya sendiri) → ada bekasnya di semua layar
// Juga mengekspor DeletedNote: pil kecil "Anda telah menghapus pesan ini" dst.
// ─────────────────────────────────────────────
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Reply, Copy, Pin, PinOff, Pencil, Trash2 } from 'lucide-react';

const CSS = `
@keyframes cy-ma-bg { from { opacity: 0; } to { opacity: 1; } }
@keyframes cy-ma-up { from { transform: translateY(100%); } to { transform: none; } }
.cy-ma-bg { position: fixed; inset: 0; z-index: 450; background: rgba(0,0,0,.45); animation: cy-ma-bg .18s ease both; display: flex; align-items: flex-end; justify-content: center; }
.cy-ma { width: 100%; max-width: 560px; background: var(--bg); color: var(--text); border: 1px solid var(--bd); border-bottom: 0;
  border-radius: 22px 22px 0 0; padding: 8px 14px calc(18px + env(safe-area-inset-bottom, 0px)); animation: cy-ma-up .24s cubic-bezier(.2,.9,.3,1) both; }
.cy-ma-row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 13px 10px; border: 0; background: none; color: var(--text); font-size: 15.5px; font-weight: 600; text-align: left; border-radius: 14px; cursor: pointer; font-family: inherit; -webkit-tap-highlight-color: transparent; }
.cy-ma-row:active { background: var(--sf); }
.cy-ma-row small { display: block; font-size: 12px; font-weight: 400; color: var(--mu); margin-top: 2px; }
.cy-ma-danger { color: #e5484d; }
`;

interface Props {
  open: boolean;
  onClose: () => void;
  hasText: boolean;
  pinned: boolean;
  canEdit: boolean;
  canDeleteAll: boolean;
  onReply: () => void;
  onCopy: () => void;
  onPin: () => void;
  onEdit: () => void;
  onDeleteMe: () => void;
  onDeleteAll: () => void;
  L: (id: string, en: string) => string;
}

export const MessageActionSheet: React.FC<Props> = ({ open, onClose, hasText, pinned, canEdit, canDeleteAll, onReply, onCopy, onPin, onEdit, onDeleteMe, onDeleteAll, L }) => {
  const [step, setStep] = useState<'actions' | 'delete'>('actions');
  useEffect(() => { if (open) setStep('actions'); }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open || typeof document === 'undefined') return null;

  const run = (fn: () => void) => () => { fn(); onClose(); };

  return createPortal(
    <div className="cy-ma-bg" onClick={onClose} role="dialog" aria-modal="true">
      <style>{CSS}</style>
      <div className="cy-ma" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0 8px' }}>
          <span style={{ width: 38, height: 4, borderRadius: 2, background: 'var(--bd)' }} />
        </div>

        {step === 'actions' ? (
          <>
            <button className="cy-ma-row" onClick={run(onReply)}><Reply size={20} strokeWidth={2.2} />{L('Balas', 'Reply')}</button>
            {hasText && <button className="cy-ma-row" onClick={run(onCopy)}><Copy size={20} strokeWidth={2.2} />{L('Salin', 'Copy')}</button>}
            <button className="cy-ma-row" onClick={run(onPin)}>
              {pinned ? <PinOff size={20} strokeWidth={2.2} /> : <Pin size={20} strokeWidth={2.2} />}
              {pinned ? L('Lepas pin', 'Unpin') : L('Pin', 'Pin')}
            </button>
            {canEdit && <button className="cy-ma-row" onClick={run(onEdit)}><Pencil size={20} strokeWidth={2.2} />{L('Edit', 'Edit')}</button>}
            <button className="cy-ma-row cy-ma-danger" onClick={() => setStep('delete')}><Trash2 size={20} strokeWidth={2.2} />{L('Hapus', 'Delete')}</button>
          </>
        ) : (
          <>
            <div style={{ fontSize: 17, fontWeight: 700, padding: '4px 10px 8px' }}>{L('Hapus pesan?', 'Delete message?')}</div>
            <button className="cy-ma-row" onClick={run(onDeleteMe)}>
              <Trash2 size={20} strokeWidth={2.2} />
              <span>{L('Hapus untuk saya', 'Delete for me')}<small>{L('Pesan hanya hilang di layarmu. Anggota lain masih melihatnya.', 'Only removed from your screen. Others can still see it.')}</small></span>
            </button>
            {canDeleteAll && (
              <button className="cy-ma-row cy-ma-danger" onClick={run(onDeleteAll)}>
                <Trash2 size={20} strokeWidth={2.2} />
                <span>{L('Hapus untuk semua', 'Delete for everyone')}<small>{L('Pesan dihapus di layar semua anggota dan tidak bisa dipulihkan.', 'Removed on every member’s screen and cannot be restored.')}</small></span>
              </button>
            )}
            <button className="cy-ma-row" style={{ justifyContent: 'center', color: 'var(--mu)' }} onClick={onClose}>{L('Batal', 'Cancel')}</button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};

/** Bekas pesan yang dihapus (menggantikan bubble). */
export const DeletedNote: React.FC<{ text: string }> = ({ text }) => (
  <div className="w-full flex justify-center py-1 select-none">
    <span className="text-[12px] italic text-[var(--mu)] px-3 py-1.5 rounded-full border border-[var(--bd)] bg-[var(--sf)]">{text}</span>
  </div>
);
