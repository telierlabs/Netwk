// Popup "Kelola AI" grup: pilih Admin / Anggota, dan (mode Admin) siapa saja yang boleh memakai kredit pembuat grup.
// Dipakai di halaman buat grup dan profil grup, jadi tampilannya sama di dua tempat. Animasi hanya opacity + transform (GPU).
import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import { groupAdminText, groupAiText } from '../../lib/groupAdminText';

export type AiPolicyValue = 'admin' | 'members';
export interface AiSheetValue { aiPolicy: AiPolicyValue; creditMode: 'all' | 'selected'; creditUsers: string[] }
export interface SheetMember { id: string; name: string; avatar?: string | null }

// Ringkasan satu baris untuk baris "Kelola AI"
export const aiSummary = (lang: string, v: AiSheetValue, polAdmin: string, polMembers: string): string => {
  const a = groupAiText(lang);
  if (v.aiPolicy === 'members') return polMembers;
  return `${polAdmin} · ${v.creditMode === 'selected' ? `${a[2]} (${v.creditUsers.length})` : a[1]}`;
};

interface Props {
  open: boolean;
  onClose: () => void;
  lang: string;
  title: string;
  polAdmin: string;
  polMembers: string;
  saveLabel: string;
  cancelLabel: string;
  canEdit: boolean;
  allowPick?: boolean;            // false di halaman buat grup (belum ada anggota yang bisa dipilih)
  value: AiSheetValue;
  members: SheetMember[];         // anggota selain pembuat (kosong di halaman buat grup)
  onSave: (v: AiSheetValue) => void;
}

export const GroupAiSheet: React.FC<Props> = ({ open, onClose, lang, title, polAdmin, polMembers, saveLabel, cancelLabel, canEdit, allowPick = true, value, members, onSave }) => {
  const ga = groupAdminText(lang);
  const a = groupAiText(lang);
  const [v, setV] = useState<AiSheetValue>(value);
  useEffect(() => { if (open) setV(value); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const Radio = ({ on }: { on: boolean }) => (
    <span className={cn('mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors', on ? 'border-[var(--text)]' : 'border-[var(--text)]/25')}>
      {on && <span className="w-2.5 h-2.5 rounded-full bg-[var(--text)]" />}
    </span>
  );
  const Opt = ({ id, label, desc }: { id: AiPolicyValue; label: string; desc: string }) => (
    <button type="button" disabled={!canEdit} onClick={() => setV(p => ({ ...p, aiPolicy: id }))}
      className={cn('w-full text-left rounded-2xl border p-4 flex items-start gap-3.5 transition-colors [-webkit-tap-highlight-color:transparent]', v.aiPolicy === id ? 'border-[var(--text)] bg-[var(--sf)]' : 'border-[var(--bd)]')}>
      <Radio on={v.aiPolicy === id} />
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-[var(--text)]">{label}</span>
        <span className="block mt-1 text-[13px] leading-relaxed text-[var(--text)]/55">{desc}</span>
      </span>
    </button>
  );
  const toggleUser = (id: string) => setV(p => ({ ...p, creditUsers: p.creditUsers.includes(id) ? p.creditUsers.filter(x => x !== id) : [...p.creditUsers, id] }));

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="ai-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} className="fixed inset-0 bg-black/60 z-[300]" />
          <motion.div key="ai-sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', bounce: 0, duration: 0.32 }}
            className="fixed bottom-0 left-0 right-0 z-[301] bg-[var(--bg)] rounded-t-[26px] border-t border-[var(--bd)]/20 flex flex-col will-change-transform"
            style={{ maxHeight: '86dvh', paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <div className="w-12 h-1.5 bg-[var(--bd)]/30 rounded-full mx-auto mt-3 mb-4 shrink-0" />
            <h3 className="text-[18px] font-bold text-[var(--text)] px-5 mb-3 shrink-0">{title}</h3>
            <div className="overflow-y-auto px-5 flex flex-col gap-2.5 pb-3" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
              <Opt id="admin" label={polAdmin} desc={ga[9]} />
              {v.aiPolicy === 'admin' && allowPick && (
                <div className="rounded-2xl bg-[var(--sf)]/60 border border-[var(--bd)]/40 p-4 flex flex-col gap-3">
                  <span className="text-[13px] font-semibold text-[var(--text)]/70">{a[0]}</span>
                  <div className="flex gap-2">
                    {(['all', 'selected'] as const).map(m => (
                      <button key={m} type="button" disabled={!canEdit} onClick={() => setV(p => ({ ...p, creditMode: m }))}
                        className={cn('flex-1 h-10 rounded-xl text-[14px] font-bold border transition-colors', v.creditMode === m ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]' : 'bg-transparent text-[var(--text)] border-[var(--bd)]')}>
                        {m === 'all' ? a[1] : a[2]}
                      </button>
                    ))}
                  </div>
                  {v.creditMode === 'selected' && (
                    <div className="flex flex-col max-h-[30dvh] overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
                      {members.length === 0 && <span className="text-[13px] text-[var(--text)]/45 py-2">—</span>}
                      {members.map(m => {
                        const on = v.creditUsers.includes(m.id);
                        return (
                          <button key={m.id} type="button" disabled={!canEdit} onClick={() => toggleUser(m.id)} className="flex items-center gap-3 py-2.5 text-left [-webkit-tap-highlight-color:transparent]">
                            <span className="w-9 h-9 rounded-full bg-[var(--text)] text-[var(--bg)] flex items-center justify-center text-[14px] font-bold overflow-hidden shrink-0">
                              {m.avatar ? <img src={m.avatar} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" /> : (m.name?.[0] || '?').toUpperCase()}
                            </span>
                            <span className="flex-1 min-w-0 truncate text-[15px] font-semibold text-[var(--text)]">{m.name}</span>
                            <span className={cn('w-6 h-6 rounded-md border-2 flex items-center justify-center transition-colors', on ? 'bg-[var(--text)] border-[var(--text)]' : 'border-[var(--text)]/25')}>
                              {on && <Check size={15} strokeWidth={3} className="text-[var(--bg)]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <Opt id="members" label={polMembers} desc={ga[10]} />
            </div>
            <div className="px-5 pt-2 flex gap-2 shrink-0">
              <button onClick={onClose} className="flex-1 h-12 rounded-full font-bold text-[15px] text-[var(--text)]/70 bg-[var(--sf)] active:scale-[0.98] transition-transform">{cancelLabel}</button>
              {canEdit && (
                <button onClick={() => { onSave(v); onClose(); }} className="flex-1 h-12 rounded-full font-bold text-[15px] bg-[var(--ac)] text-[var(--at)] active:scale-[0.98] transition-transform">{saveLabel}</button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
