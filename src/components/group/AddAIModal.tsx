import React, { useState } from 'react';
import { X, Plus, Minus, Lock } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../../lib/utils';
import { AILogo } from '../chat/AILogo';
import { GroupParticipant } from '../../types';
import { usePageText, useT } from '../../lib/i18n';
import { loadingText } from '../../lib/loadingText';
import { modelHint } from '../../lib/modelHints';
import { groupLibText, needPlanText } from '../../lib/groupLibText';
import { CHAT_TEXT, CHAT_NS, fillChat } from '../../lib/chatText';
import { useSubscription } from '../../hooks/useSubscription';
import { lockedPlan } from '../../lib/runwareModels';

// ─── DAFTAR AI: 18 model. `name` satu kata supaya bisa dipanggil @name ───────────

export type AIKind = 'chat' | 'image' | 'video' | 'voice';

export const AI_KINDS: { id: AIKind; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'image', label: 'Gambar' },
  { id: 'video', label: 'Video' },
];

export const AI_CONFIG: { name: string; model: string; kind: AIKind }[] = [
  { name: 'Gemini',     model: 'Gemini 3.1 Flash Lite',       kind: 'chat' },
  { name: 'ChatGPT',    model: 'GPT-6 Luna',                  kind: 'chat' },
  { name: 'Claude',     model: 'Claude Haiku 5.5',            kind: 'chat' },
  { name: 'Sonnet',     model: 'Claude Sonnet 5.5',           kind: 'chat' },
  { name: 'Opus',       model: 'Claude Opus 5.5',             kind: 'chat' },
  { name: 'DeepSeek',   model: 'DeepSeek V4 Flash',           kind: 'chat' },
  { name: 'Grok',       model: 'Grok 4.3',                    kind: 'chat' },
  { name: 'Hydrogen',   model: 'Gemini 4 Hydrogen',           kind: 'chat' },
  { name: 'Gemma',      model: 'Gemma 4 31B',                 kind: 'chat' },
  { name: 'MiniMax',    model: 'MiniMax M3.1 Flash',          kind: 'chat' },
  { name: 'GLM',        model: 'GLM-5.3 Flash',               kind: 'chat' },
  { name: 'Kimi',       model: 'Kimi K3.1 Pro',               kind: 'chat' },
  { name: 'Qwen',       model: 'Qwen4 Max',                   kind: 'chat' },
  { name: 'Neon',       model: 'Gemini 4 Neon',               kind: 'chat' },
  { name: 'Fable',      model: 'Claude Fable 5.2',            kind: 'chat' },
  { name: 'Astra',      model: 'GPT-6.3 Astra',               kind: 'chat' },
  { name: 'FLUX',       model: 'FLUX.2 Klein 9B',             kind: 'image' },
  { name: 'Seedance',   model: 'Seedance 1.0 Pro Fast',       kind: 'video' },
];

// ─── TYPES ─────────────────────────────────────────────────────────────────────

interface AddAIModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeGroupParticipants: GroupParticipant[];
  onAddParticipant: (p: GroupParticipant) => boolean | void | Promise<boolean | void>;
  onRemoveParticipant?: (id: string) => boolean | void | Promise<boolean | void>;
  canManage?: boolean;            // true = boleh tambah & keluarkan AI
  canRemove?: boolean;            // (lama) dipakai kalau canManage tidak diisi
  managedBy?: 'admin' | 'members'; // aturan yang berlaku di Collaboration ini
  showToast: (msg: string) => void;
}

const aiId = (name: string) => `ai-${name.toLowerCase().replace(/\s+/g, '-')}`;

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export const AddAIModal: React.FC<AddAIModalProps> = ({
  isOpen,
  onClose,
  activeGroupParticipants,
  onAddParticipant,
  canManage,
  canRemove,
  managedBy = 'admin',
  showToast,
}) => {
  const tx = usePageText(CHAT_NS, CHAT_TEXT);
  const { lang } = useT();
  const kindName: Record<string, string> = { chat: groupLibText(lang)[4], image: loadingText(lang, 'tabImage'), video: loadingText(lang, 'tabVideo') };
  const allowed = canManage ?? canRemove ?? true;
  const [tab, setTab] = useState<AIKind>('chat');
  const sub = useSubscription();
  const myPlan = sub.isActive ? sub.plan : 'free';

  const handleAdd = async (ai: typeof AI_CONFIG[number]) => {
    if (!allowed) {
      showToast(tx.onlyAdminAdd);
      return;
    }
    const need = lockedPlan(ai.model, myPlan);
    if (need) {
      // Indonesia hanya kalau mode-nya Indonesia; bahasa lain tampil Inggris
      showToast(needPlanText(lang, ai.name, String(need)));
      return;
    }
    const ok = await onAddParticipant({
      id: aiId(ai.name),
      name: ai.name,
      isAI: true,
      model: ai.model,
      avatar: ai.name[0],
    });
    if (ok === false) {
      showToast(tx.addFail);
      return;
    }
    showToast(fillChat(tx.joined, { n: ai.name }));
  };

  // Keluarkan AI lewat event ke useGroupChat (nggak tergantung props dari halaman induk)
  const handleRemove = (ai: typeof AI_CONFIG[number]) => {
    if (!allowed) {
      showToast(tx.onlyAdminRemove);
      return;
    }

    let settled = false;
    const done = (res: { success: boolean; message?: string }) => {
      if (settled) return;
      settled = true;
      showToast(res.success ? fillChat(tx.removed, { n: ai.name }) : (res.message || tx.removeFail));
    };

    window.dispatchEvent(new CustomEvent('group-ai-remove', {
      detail: { participantId: aiId(ai.name), name: ai.name, done },
    }));

    // Kalau nggak ada respon sama sekali, anggap gagal
    setTimeout(() => done({ success: false }), 6000);
  };

  // Anggota yang tidak boleh kelola cuma melihat AI yang aktif
  const isAdded = (name: string) => activeGroupParticipants.some((p) => p.name === name);
  const list = (allowed ? AI_CONFIG : AI_CONFIG.filter(ai => isAdded(ai.name))).filter(ai => ai.kind === tab);

  const subtitle = !allowed
    ? tx.subActive
    : managedBy === 'members'
      ? tx.subMembers
      : tx.subAdmin;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop: polos tanpa blur (backdrop-blur di atas chat yang panjang bikin lag di HP) */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 z-[200] bg-black/70"
          />

          {/* Wrapper buat center modal */}
          <div className="fixed inset-0 z-[201] flex items-center justify-center pointer-events-none px-4">
            <motion.div
              key="modal"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 14 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              style={{ willChange: 'transform, opacity' }}
              className="pointer-events-auto bg-[var(--bg)] border border-[var(--bd)] flex flex-col overflow-hidden shadow-2xl w-full max-w-[380px] max-h-[min(80vh,560px)] rounded-[24px] transform-gpu"
            >
              {/* Header */}
              <div className="p-6 pb-4 flex items-center justify-between shrink-0 border-b border-[var(--bd)]">
                <div className="min-w-0 pr-3">
                  <div className="text-[18px] font-bold text-[var(--text)] tracking-tight">
                    {allowed ? tx.manageAI : tx.activeAI}
                  </div>
                  <div className="text-[13px] text-[var(--mu)] mt-1 font-medium">
                    {subtitle}
                  </div>
                </div>
                <button
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[var(--text)]/5 flex items-center justify-center text-[var(--mu)] hover:bg-[var(--text)]/10 hover:text-[var(--text)] transition-colors shrink-0 [-webkit-tap-highlight-color:transparent]"
                >
                  <X size={16} strokeWidth={2.5} />
                </button>
              </div>

              {/* Kategori */}
              <div className="flex gap-1.5 px-4 pt-3 shrink-0">
                {AI_KINDS.map(k => (
                  <button
                    key={k.id}
                    onClick={() => setTab(k.id)}
                    className={cn(
                      "flex-1 py-2 rounded-full text-[12.5px] font-semibold [-webkit-tap-highlight-color:transparent]",
                      tab === k.id ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--text)]/6 text-[var(--text)]"
                    )}
                  >
                    {kindName[k.id] || k.label}
                  </button>
                ))}
              </div>

              {/* Daftar AI */}
              <div className="overflow-y-auto flex-1 p-4 flex flex-col gap-2" style={{ scrollbarWidth: 'none' }}>
                {list.length === 0 && (
                  <div className="py-10 text-center text-[13px] font-medium text-[var(--text)]/40">
                    {tx.noActive}
                  </div>
                )}

                {list.map((ai) => {
                  const added = isAdded(ai.name);
                  const need = lockedPlan(ai.model, myPlan);

                  return (
                    <div
                      key={ai.name}
                      className={cn(
                        "flex items-center gap-3.5 px-4 py-3 rounded-[16px] border",
                        added ? "bg-[var(--sf)] border-[var(--bd)]" : "bg-transparent border-transparent"
                      )}
                    >
                      <AILogo name={ai.name} size={34} />

                      {/* Teks */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[15px] font-semibold text-[var(--text)] leading-tight">
                            {ai.name}
                          </span>
                          {added && (
                            <span className="bg-[var(--text)]/10 px-2 py-0.5 rounded-full text-[11px] font-medium text-[var(--text)]">
                              {tx.active}
                            </span>
                          )}
                        </div>
                        <div className="text-[13px] text-[var(--mu)] mt-1">
                          {ai.model}
                        </div>
                        {modelHint(ai.model, lang) && (
                          <div className="text-[12px] leading-snug text-[var(--text)]/45 mt-0.5">
                            {modelHint(ai.model, lang)}
                          </div>
                        )}
                      </div>

                      {/* Tombol aksi: cuma muncul kalau boleh kelola */}
                      {!allowed ? null : added ? (
                        <button
                          onClick={() => handleRemove(ai)}
                          title={tx.removeTitle}
                          className="w-9 h-9 rounded-full bg-[var(--text)]/10 text-[var(--text)] flex items-center justify-center shrink-0 active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                        >
                          <Minus size={18} strokeWidth={2.5} />
                        </button>
                      ) : need ? (
                        <button
                          onClick={() => handleAdd(ai)}
                          title={need}
                          className="h-9 px-3 rounded-full bg-[var(--text)]/5 text-[var(--text)]/70 flex items-center gap-1.5 shrink-0 text-[12px] font-semibold active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                        >
                          <Lock size={14} strokeWidth={2.5} />
                          {need}
                        </button>
                      ) : (
                        <button
                          onClick={() => handleAdd(ai)}
                          title={tx.addTitle}
                          className="w-9 h-9 rounded-full bg-[var(--text)]/5 text-[var(--text)] flex items-center justify-center shrink-0 active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                        >
                          <Plus size={18} strokeWidth={2.5} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Catatan untuk anggota yang tidak boleh kelola */}
              {!allowed && (
                <div className="shrink-0 px-6 py-4 border-t border-[var(--bd)] text-[12.5px] leading-relaxed text-[var(--text)]/55 font-medium">
                  {tx.adminNote}
                </div>
              )}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
