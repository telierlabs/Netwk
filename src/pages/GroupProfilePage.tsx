import React, { useMemo, useState, useRef } from 'react';
import { ArrowLeft, MoreHorizontal, Users, MessageSquare, Share2, UserPlus, Image as ImageIcon, ChevronRight, Download, Trash2, X, Check, Edit2, Play, Link2, FileText, Presentation, FileSpreadsheet } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GroupSession, AiPolicy } from '../types';
import { cn } from '../lib/utils';
import { auth, db } from '../lib/firebase';
import { doc, updateDoc, arrayRemove, arrayUnion } from 'firebase/firestore';
import { isGroupAdmin } from '../lib/groupAdmin';
import { groupAdminText, fmtN } from '../lib/groupAdminText';
import { groupInfoText } from '../lib/groupInfoText';
import { useProfile } from '../hooks/useProfile';
import { GroupAiSheet, aiSummary } from '../components/group/GroupAiSheet';
import type { AiSheetValue } from '../components/group/GroupAiSheet';
import { usePublicProfiles } from '../hooks/usePublicProfiles';
import { GroupHero } from '../components/group/GroupHero';
import { compressToSquare, compressToCover, readFileAsDataUrl } from '../lib/imageTools';
import { usePageText } from '../lib/i18n';
import { modelHint } from '../lib/modelHints';
import { GROUP_TEXT } from '../lib/groupText';
import { collectGroupMedia } from '../lib/groupMedia';
import type { MediaEntry, DocEntry } from '../lib/groupMedia';
import { DOC_LABEL } from '../lib/docModel';
import { DocPreviewSheet } from '../components/chat/components/docs/DocViews';
import { FileViewerSheet } from '../components/chat/components/docs/FileViewerSheet';
import { AILogo } from '../components/chat/AILogo';
import { AI_CONFIG } from '../components/group/AddAIModal';

// Gaya tombol bulat yang melayang di atas sampul
const heroBtn =
  'w-10 h-10 rounded-full bg-black/40 text-white backdrop-blur-md flex items-center justify-center active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]';

// Kurva & durasi yang sama dengan halaman lain di App.tsx (naik dari bawah)
const SLIDE_UP = { duration: 0.36, ease: [0.32, 0.72, 0, 1] as [number, number, number, number] };

interface GroupProfilePageProps {
  activeGroup: GroupSession;
  onBack: () => void;
  showToast: (msg: string) => void;
  onLeaveGroup?: (id: string) => Promise<{success: boolean, message?: string}>;
  onDeleteGroup?: (id: string) => Promise<{success: boolean, message?: string}>;
}

// ── Custom Confirm Modal ──
interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDestructive?: boolean;
}

const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open, title, message, confirmLabel, cancelLabel, onConfirm, onCancel, isDestructive
}) => (
  <AnimatePresence>
    {open && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[500] bg-black/60 flex items-center justify-center p-5 backdrop-blur-sm"
      >
        <motion.div
          initial={{ scale: 0.92, opacity: 0, y: 10 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.92, opacity: 0, y: 10 }}
          transition={{ type: 'spring', bounce: 0.2, duration: 0.3 }}
          className="w-full max-w-[320px] bg-[var(--bg)] rounded-3xl shadow-2xl border border-[var(--bd)]/10 overflow-hidden"
        >
          <div className="flex flex-col items-center pt-8 pb-5 px-6">
            <div className="w-14 h-14 rounded-2xl bg-[var(--sf)] flex items-center justify-center mb-4 border border-[var(--bd)]/10">
              {isDestructive ? (
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--text)]">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
                  <path d="M10 11v6M14 11v6"/>
                  <path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
                </svg>
              ) : (
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--text)]">
                  <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/>
                  <polyline points="16 17 21 12 16 7"/>
                  <line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
              )}
            </div>
            <h3 className="text-[17px] font-bold text-[var(--text)] text-center mb-2">{title}</h3>
            <p className="text-[13px] text-[var(--text)]/55 text-center leading-relaxed font-medium">{message}</p>
          </div>

          <div className="h-px bg-[var(--bd)]/10 mx-0" />

          <div className="flex">
            <button
              onClick={onCancel}
              className="flex-1 py-4 text-[15px] font-semibold text-[var(--text)]/60 hover:bg-[var(--sf)]/60 transition-colors active:scale-95"
            >
              {cancelLabel}
            </button>
            <div className="w-px bg-[var(--bd)]/10" />
            <button
              onClick={onConfirm}
              className="flex-1 py-4 text-[15px] font-bold text-[var(--text)] hover:bg-[var(--sf)]/60 transition-colors active:scale-95"
            >
              {confirmLabel}
            </button>
          </div>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

type LibTab = 'media' | 'links' | 'docs';

const docIcon = (d: DocEntry) => {
  if (d.type === 'ai') return d.kind === 'PPT' ? <Presentation size={22} strokeWidth={1.8} /> : d.kind === 'EXCEL' ? <FileSpreadsheet size={22} strokeWidth={1.8} /> : <FileText size={22} strokeWidth={1.8} />;
  return <FileText size={22} strokeWidth={1.8} />;
};

export const GroupProfilePage: React.FC<GroupProfilePageProps> = ({
  activeGroup, onBack, showToast, onLeaveGroup, onDeleteGroup
}) => {
  const tx = usePageText('group', GROUP_TEXT);
  const { profile: myProfile } = useProfile();
  const lang = String(myProfile.lang || 'id');
  const ga = groupAdminText(lang);
  const isId = typeof document === 'undefined' || !document.documentElement.lang || document.documentElement.lang === 'id';
  const L = (id: string, en: string) => (isId ? id : en);

  // main = halaman profil; library = halaman Media/Tautan/Dok (naik dari bawah); detail = tampilan penuh satu media
  const [view, setView] = useState<'main' | 'library' | 'detail'>('main');
  const [libTab, setLibTab] = useState<LibTab>('media');
  const [selectedMedia, setSelectedMedia] = useState<MediaEntry | null>(null);
  const [openDoc, setOpenDoc] = useState<DocEntry | null>(null);
  const [activeTab, setActiveTab] = useState<'user' | 'ai'>('user');

  // Foto + sampul Collaboration ada di dokumen grup (Firestore) → kelihatan semua anggota
  const groupAvatar: string | null = activeGroup.avatar ?? null;
  const cover: string | null = activeGroup.cover ?? null;
  const [showFullAvatar, setShowFullAvatar] = useState(false);
  const [showMenu, setShowMenu] = useState(false);           // menu foto profil (tombol kamera)
  const [showCoverMenu, setShowCoverMenu] = useState(false); // menu "..." di kanan atas
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const [showEditInfo, setShowEditInfo] = useState(false);
  const [editTitle, setEditTitle] = useState(activeGroup.title);
  const [editDesc, setEditDesc] = useState(activeGroup.description || '');

  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    isDestructive?: boolean;
    onConfirm: () => void;
  }>({ open: false, title: '', message: '', confirmLabel: '', onConfirm: () => {} });

  // ── Anggota ──
  const users = activeGroup.participants.filter(p => !p.isAI);
  const ais = activeGroup.participants.filter(p => p.isAI);

  // ── ambil nama & foto TERBARU tiap anggota dari profil publik (realtime) ──
  // Asumsi: participant.id untuk manusia = uid Firebase mereka.
  const getProfile = usePublicProfiles(users.map(u => u.id));

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const constraintsRef = useRef(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setPreviewImg(event.target?.result as string);
        setShowMenu(false);
        setShowFullAvatar(false);
      };
      reader.readAsDataURL(file);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveAvatar = async () => {
    if (!previewImg) return;
    try {
      const small = await compressToSquare(previewImg);
      window.dispatchEvent(new CustomEvent('group-avatar-updated', { detail: { id: activeGroup.id, avatar: small } }));
      setPreviewImg(null);
      showToast(tx.photoUpdated);
    } catch {
      showToast(tx.procFail);
    }
  };

  const handleDeleteAvatar = () => {
    window.dispatchEvent(new CustomEvent('group-avatar-updated', { detail: { id: activeGroup.id, avatar: null } }));
    setShowMenu(false);
    setShowFullAvatar(false);
    showToast(tx.photoDeleted);
  };

  // ── Sampul ──
  const handleCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (coverInputRef.current) coverInputRef.current.value = '';
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const small = await compressToCover(dataUrl);
      window.dispatchEvent(new CustomEvent('group-cover-updated', { detail: { id: activeGroup.id, cover: small } }));
      showToast(tx.coverUpdated);
    } catch {
      showToast(tx.imgFail);
    }
  };

  const handleDeleteCover = () => {
    window.dispatchEvent(new CustomEvent('group-cover-updated', { detail: { id: activeGroup.id, cover: null } }));
    setShowCoverMenu(false);
    showToast(tx.coverDeleted);
  };

  const openEditInfo = () => {
    // Isi form dengan data terbaru setiap kali dibuka
    setEditTitle(activeGroup.title);
    setEditDesc(activeGroup.description || '');
    setShowEditInfo(true);
  };

  const handleSaveInfo = () => {
    if (!editTitle.trim()) return showToast(tx.nameEmpty);
    window.dispatchEvent(new CustomEvent('group-profile-updated', {
      detail: { id: activeGroup.id, title: editTitle.trim(), description: editDesc.trim() }
    }));
    setShowEditInfo(false);
    showToast(tx.profileSaved);
  };

  // Salin link undangan beneran
  const handleShare = async () => {
    const link = `${window.location.origin}/join/${activeGroup.id}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast(tx.linkCopied);
    } catch {
      showToast(tx.linkFail);
    }
  };

  const myUid = auth.currentUser?.uid;
  const isCreator = activeGroup.createdBy === myUid;          // hanya pembuat yang bisa menghapus grup
  const isAdmin = isGroupAdmin(activeGroup, myUid);            // pembuat + admin yang ditunjuk
  // Menu anggota (ketuk nama): jadikan admin / cabut admin / keluarkan. Hanya admin yang bisa; pembuat tidak bisa diubah.
  const [memberSheet, setMemberSheet] = useState<{ id: string; name: string } | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);
  const failToast = (e: any) => {
    console.error(e);
    showToast(ga[8]);
  };
  const setMemberAdmin = async (uid: string, name: string, make: boolean) => {
    if (memberBusy) return;
    setMemberBusy(true); setMemberSheet(null);
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id), { admins: make ? arrayUnion(uid) : arrayRemove(uid) });
      showToast(fmtN(make ? ga[5] : ga[6], name));
    } catch (e) { failToast(e); } finally { setMemberBusy(false); }
  };
  const kickMember = async (uid: string, name: string) => {
    if (memberBusy) return;
    setMemberBusy(true);
    try {
      const part = activeGroup.participants.find(p => p.id === uid && !p.isAI);
      const patch: Record<string, any> = { memberIds: arrayRemove(uid) };
      if (part) patch.participants = arrayRemove(part);
      if ((activeGroup.admins || []).includes(uid)) patch.admins = arrayRemove(uid);
      await updateDoc(doc(db, 'groups', activeGroup.id), patch);
      showToast(fmtN(ga[7], name));
    } catch (e) { failToast(e); } finally { setMemberBusy(false); }
  };
  const askKick = (uid: string, name: string) => {
    setMemberSheet(null);
    setConfirmModal({
      open: true, title: fmtN(ga[3], name), message: fmtN(ga[4], name), confirmLabel: ga[2], isDestructive: true,
      onConfirm: () => { setConfirmModal(prev => ({ ...prev, open: false })); void kickMember(uid, name); },
    });
  };
  const aiPolicy: AiPolicy = activeGroup.aiPolicy === 'members' ? 'members' : 'admin';

  // Siapa yang boleh mengubah info grup (foto, sampul, nama, deskripsi). Default: semua anggota.
  const gi = groupInfoText(lang);
  const infoPolicy: 'admin' | 'members' = activeGroup.infoPolicy === 'admin' ? 'admin' : 'members';
  const canEditInfo = isAdmin || infoPolicy === 'members';
  const [infoSheet, setInfoSheet] = useState(false);
  const saveInfoPolicy = async (v: 'admin' | 'members') => {
    setInfoSheet(false);
    if (!isAdmin || v === infoPolicy) return;
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id), { infoPolicy: v });
      showToast(gi[6]);
    } catch (e) { console.error(e); showToast(gi[7]); }
  };

  // Kelola AI: popup. Disimpan ke dokumen grup (aiPolicy + siapa yang memakai kredit pembuat)
  const [aiSheet, setAiSheet] = useState(false);
  const sheetValue: AiSheetValue = {
    aiPolicy,
    creditMode: activeGroup.creditMode === 'selected' ? 'selected' : 'all',
    creditUsers: Array.isArray(activeGroup.creditUsers) ? activeGroup.creditUsers : [],
  };
  const saveAiSheet = (v: AiSheetValue) => {
    if (!isAdmin) return;
    let settled = false;
    const done = (res: { success: boolean; message?: string }) => {
      if (settled) return;
      settled = true;
      showToast(res.success ? tx.policyOk : (res.message || tx.policyFail));
    };
    window.dispatchEvent(new CustomEvent('group-ai-policy-updated', {
      detail: { id: activeGroup.id, aiPolicy: v.aiPolicy, creditMode: v.creditMode, creditUsers: v.creditUsers, done },
    }));
    setTimeout(() => done({ success: false }), 6000);
  };

  const handleLeaveOrDelete = () => {
    if (isCreator) {
      setConfirmModal({
        open: true,
        title: tx.delTitle,
        message: tx.delMsg,
        confirmLabel: tx.delBtn,
        isDestructive: true,
        onConfirm: async () => {
          setConfirmModal(prev => ({ ...prev, open: false }));
          if (!onDeleteGroup) return showToast(tx.delNotWired);
          const res = await onDeleteGroup(activeGroup.id);
          showToast(res.success ? tx.delOk : (res.message || tx.delFail));
        }
      });
    } else {
      setConfirmModal({
        open: true,
        title: tx.leaveTitle,
        message: tx.leaveMsg,
        confirmLabel: tx.leaveBtn,
        isDestructive: false,
        onConfirm: async () => {
          setConfirmModal(prev => ({ ...prev, open: false }));
          if (!onLeaveGroup) return showToast(tx.leaveNotWired);
          const res = await onLeaveGroup(activeGroup.id);
          showToast(res.success ? tx.leaveOk : (res.message || tx.leaveFail));
        }
      });
    }
  };

  // ── Media, tautan, dok: gabungan SEMUA pesan (kita, teman, AI) ──
  const library = useMemo(() => collectGroupMedia(activeGroup.messages || []), [activeGroup.messages]);
  const totalLib = library.media.length + library.links.length + library.docs.length;

  const openLibrary = (tab: LibTab) => { setLibTab(tab); setView('library'); };

  const handleDownload = () => {
    if (!selectedMedia) return;
    if (/^https?:/i.test(selectedMedia.src)) { window.open(selectedMedia.src, '_blank', 'noopener'); return; }
    const link = document.createElement('a');
    link.href = selectedMedia.src;
    link.download = `Cylen_Media_${Date.now()}.${selectedMedia.kind === 'video' ? 'mp4' : 'jpg'}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(tx.imgDownloaded);
  };

  const menuItemClass =
    'w-full flex items-center gap-3 px-4 py-3 text-[14px] font-medium text-[var(--text)] text-left hover:bg-[var(--sf)] active:bg-[var(--sf)] transition-colors';

  const MediaTile: React.FC<{ m: MediaEntry; className?: string }> = ({ m, className }) => (
    <button
      type="button"
      onClick={() => { setSelectedMedia(m); setView('detail'); }}
      className={cn('relative bg-[var(--sf)] overflow-hidden active:opacity-80 transition-opacity [-webkit-tap-highlight-color:transparent]', className)}
    >
      {m.kind === 'video'
        ? <video src={`${m.src}#t=0.1`} muted playsInline preload="metadata" className="w-full h-full object-cover pointer-events-none" />
        : <img src={m.src} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />}
      {m.kind === 'video' && (
        <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="w-9 h-9 rounded-full bg-black/55 flex items-center justify-center"><Play size={16} fill="#fff" color="#fff" /></span>
        </span>
      )}
    </button>
  );

  const libTabs: { id: LibTab; label: string; count: number }[] = [
    { id: 'media', label: 'Media', count: library.media.length },
    { id: 'links', label: L('Tautan', 'Links'), count: library.links.length },
    { id: 'docs', label: L('Dok', 'Docs'), count: library.docs.length },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[var(--bg)] overflow-hidden relative z-50">
      <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
      <input type="file" ref={coverInputRef} onChange={handleCoverFile} accept="image/*" className="hidden" />

      <ConfirmModal
        open={confirmModal.open}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmLabel={confirmModal.confirmLabel}
        cancelLabel={tx.cancel}
        isDestructive={confirmModal.isDestructive}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal(prev => ({ ...prev, open: false }))}
      />

      {/* ───────── Halaman profil (selalu terpasang; library & detail menutupinya) ───────── */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none' }}>

        {/* Sampul + foto di kiri + nama di kanan */}
        <GroupHero
          cover={cover}
          avatar={groupAvatar}
          coverHeight={240}
          onAvatarClick={() => setShowFullAvatar(true)}
          onCameraClick={canEditInfo ? () => setShowMenu(true) : undefined}
          topLeft={
            <button onClick={onBack} aria-label={tx.back} className={heroBtn}>
              <ArrowLeft size={22} strokeWidth={2.5} />
            </button>
          }
          topRight={canEditInfo ? (
            <button onClick={() => setShowCoverMenu(true)} aria-label={tx.menu} className={heroBtn}>
              <MoreHorizontal size={22} strokeWidth={2.5} />
            </button>
          ) : undefined}
          below={
            activeGroup.description ? (
              <p className="mt-4 text-left text-[14px] italic text-[var(--text)]/60 leading-relaxed break-words">
                {activeGroup.description}
              </p>
            ) : undefined
          }
        >
          <h1
            onClick={openEditInfo}
            className="text-[22px] leading-tight font-bold tracking-tight text-[var(--text)] line-clamp-2 break-words cursor-pointer"
          >
            {activeGroup.title}
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--text)]/55 font-medium truncate">
            {tx.collab} · {tx.members.split('{u}').join(String(users.length)).split('{a}').join(String(ais.length))}
          </p>
        </GroupHero>

        {/* Tombol aksi */}
        <div className="grid grid-cols-3 gap-3 px-5 mt-7 pb-7 border-b border-[var(--bd)]/10">
          <button onClick={onBack} className="flex flex-col items-center gap-2 group">
            <div className="w-full h-16 rounded-2xl bg-[var(--sf)] border border-[var(--bd)]/40 flex items-center justify-center text-[var(--text)] group-hover:bg-[var(--text)] group-hover:text-[var(--bg)] transition-all active:scale-95"><MessageSquare size={22} strokeWidth={1.8} /></div>
            <span className="text-[12px] font-medium text-[var(--text)]/70">{tx.actMsg}</span>
          </button>
          <button onClick={handleShare} className="flex flex-col items-center gap-2 group">
            <div className="w-full h-16 rounded-2xl bg-[var(--sf)] border border-[var(--bd)]/40 flex items-center justify-center text-[var(--text)] group-hover:bg-[var(--text)] group-hover:text-[var(--bg)] transition-all active:scale-95"><Share2 size={22} strokeWidth={1.8} /></div>
            <span className="text-[12px] font-medium text-[var(--text)]/70">{tx.actShare}</span>
          </button>
          <button onClick={() => showToast(tx.addToast)} className="flex flex-col items-center gap-2 group">
            <div className="w-full h-16 rounded-2xl bg-[var(--sf)] border border-[var(--bd)]/40 flex items-center justify-center text-[var(--text)] group-hover:bg-[var(--text)] group-hover:text-[var(--bg)] transition-all active:scale-95"><UserPlus size={22} strokeWidth={1.8} /></div>
            <span className="text-[12px] font-medium text-[var(--text)]/70">{tx.actAdd}</span>
          </button>
        </div>

        {/* Media, tautan, dan dok */}
        <div className="py-5 border-b border-[var(--bd)]/10">
          <div className="flex items-center justify-between px-5 mb-3 cursor-pointer group" onClick={() => openLibrary('media')}>
            <h3 className="text-[14px] font-semibold text-[var(--text)]/70 group-hover:text-[var(--text)] transition-colors">{tx.mediaTitle}</h3>
            <div className="flex items-center gap-1 text-[var(--text)]/40 group-hover:text-[var(--text)] transition-colors">
              <span className="text-[13px] font-medium">{totalLib}</span>
              <ChevronRight size={16} />
            </div>
          </div>

          {totalLib > 0 ? (
            <>
              {library.media.length > 0 && (
                <div className="flex gap-2.5 px-5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
                  {library.media.slice(0, 4).map(m => (
                    <MediaTile key={m.id} m={m} className="w-20 h-20 rounded-xl border border-[var(--bd)]/10 shrink-0" />
                  ))}
                </div>
              )}
              <div className="flex gap-2 px-5 mt-3 flex-wrap">
                {libTabs.map(t => (
                  <button key={t.id} type="button" onClick={() => openLibrary(t.id)} className="px-3.5 py-1.5 rounded-full bg-[var(--sf)] border border-[var(--bd)]/30 text-[12.5px] font-semibold text-[var(--text)]/80 active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
                    {t.label} · {t.count}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="mx-5 py-8 flex flex-col items-center justify-center text-[var(--text)]/30 bg-[var(--sf)] border border-[var(--bd)]/40 rounded-[22px]">
              <ImageIcon size={30} strokeWidth={1.6} className="mb-2 opacity-60" />
              <span className="text-[12.5px] font-medium">{tx.noMedia}</span>
            </div>
          )}
        </div>

        {/* Kelola AI: satu baris, buka popup (Admin / Anggota + siapa yang boleh memakai kredit pembuat) */}
        <div className="py-4 border-b border-[var(--bd)]/10 px-5">
          <button
            type="button"
            onClick={() => setAiSheet(true)}
            className="w-full flex items-center gap-3 rounded-2xl bg-[var(--sf)] border border-[var(--bd)]/30 px-4 py-3.5 text-left active:scale-[0.99] transition-transform [-webkit-tap-highlight-color:transparent]"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-semibold text-[var(--text)]">{tx.aiMgmt}</span>
              <span className="block mt-0.5 text-[13px] text-[var(--text)]/50 truncate">{aiSummary(lang, sheetValue, tx.polAdmin, tx.polMembers)}</span>
            </span>
            <ChevronRight size={20} className="text-[var(--text)]/35 shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => setInfoSheet(true)}
            className="mt-3 w-full flex items-center gap-3 rounded-2xl bg-[var(--sf)] border border-[var(--bd)]/30 px-4 py-3.5 text-left active:scale-[0.99] transition-transform [-webkit-tap-highlight-color:transparent]"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-semibold text-[var(--text)]">{gi[0]}</span>
              <span className="block mt-0.5 text-[13px] text-[var(--text)]/50 truncate">{infoPolicy === 'admin' ? gi[1] : gi[2]}</span>
            </span>
            <ChevronRight size={20} className="text-[var(--text)]/35 shrink-0" />
          </button>
        </div>

        {/* Daftar anggota */}
        <div className="pt-5 flex flex-col pb-8">
          <h3 className="px-5 text-[14px] font-semibold text-[var(--text)]/70 mb-3">{tx.membersHead}</h3>
          <div className="mx-5 mb-4 p-1 bg-[var(--sf)] rounded-xl flex gap-1 border border-[var(--bd)]/10">
            <button onClick={() => setActiveTab('user')} className={cn("flex-1 py-2.5 text-[13px] font-bold rounded-lg transition-all", activeTab === 'user' ? "bg-[var(--bg)] text-[var(--text)] shadow-sm" : "text-[var(--text)]/40 hover:text-[var(--text)]/60")}>{tx.tabHumans.split('{n}').join(String(users.length))}</button>
            <button onClick={() => setActiveTab('ai')} className={cn("flex-1 py-2.5 text-[13px] font-bold rounded-lg transition-all", activeTab === 'ai' ? "bg-[var(--bg)] text-[var(--text)] shadow-sm" : "text-[var(--text)]/40 hover:text-[var(--text)]/60")}>{tx.tabAI.split('{n}').join(String(ais.length))}</button>
          </div>

          <AnimatePresence mode="wait">
            {activeTab === 'user' ? (
              <motion.div key="user" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.15 }} className="flex flex-col">
                {users.map(u => {
                  // Profil publik menang atas data lama yang tersimpan di grup
                  const p = getProfile(u.id);
                  const name = p?.name?.trim() || u.name;
                  const avatar = p && p.avatar !== undefined ? p.avatar : u.avatar;
                  return (
                    <div key={u.id} onClick={() => setMemberSheet({ id: u.id, name })} className="flex items-center gap-4 px-5 py-3 hover:bg-[var(--sf)]/50 transition-colors cursor-pointer [-webkit-tap-highlight-color:transparent]">
                      <div className="w-12 h-12 bg-[var(--text)] rounded-full flex items-center justify-center text-[var(--bg)] text-[18px] font-bold shrink-0 overflow-hidden">
                        {avatar
                          ? <img src={avatar} alt={name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          : (name?.[0] || '?').toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-[15px] font-bold text-[var(--text)] truncate">{name}</p>
                          {isGroupAdmin(activeGroup, u.id) && <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-[var(--ac)] text-[var(--at)]">{tx.adminBadge}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            ) : (
              <motion.div key="ai" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} transition={{ duration: 0.15 }} className="flex flex-col">
                {ais.length === 0 ? (
                  <div className="py-8 text-center text-[13px] font-medium text-[var(--text)]/40">{tx.noAI}</div>
                ) : ais.map(ai => {
                  // nama model terbaru dari daftar resmi (data grup lama bisa masih menyimpan nama model lama)
                  const model = AI_CONFIG.find(c => c.name.toLowerCase() === String(ai.name).toLowerCase())?.model || ai.model;
                  return (
                    <div key={ai.id} className="flex items-center gap-4 px-5 py-3 hover:bg-[var(--sf)]/50 transition-colors cursor-pointer">
                      <AILogo name={ai.name} size={40} />
                      <div className="flex-1 min-w-0">
                        <h4 className="text-[15px] font-bold text-[var(--text)] truncate">{ai.name}</h4>
                        <p className="text-[13px] text-[var(--text)]/50 mt-0.5 truncate font-medium">{model}</p>
                        {modelHint(model, isId ? 'id' : 'en') && <p className="text-[12px] text-[var(--text)]/40 mt-0.5 leading-snug">{modelHint(model, isId ? 'id' : 'en')}</p>}
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="mt-6 px-5">
            <button
              onClick={handleLeaveOrDelete}
              className="w-full flex items-center gap-3 px-5 py-4 bg-[var(--sf)] hover:bg-[var(--bd)]/20 text-[var(--text)] rounded-full font-bold transition-all active:scale-[0.98] justify-center border border-[var(--bd)]/15 shadow-sm"
            >
              {isCreator ? (
                <>
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6"/>
                    <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
                    <path d="M10 11v6M14 11v6"/>
                    <path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
                  </svg>
                  <span>{tx.delBtnFull}</span>
                </>
              ) : (
                <>
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/>
                    <polyline points="16 17 21 12 16 7"/>
                    <line x1="21" y1="12" x2="9" y2="12"/>
                  </svg>
                  <span>{tx.leaveBtnFull}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ───────── Media, tautan, dok: naik dari bawah (sama seperti halaman lain) ───────── */}
      <AnimatePresence>
        {(view === 'library' || view === 'detail') && (
          <motion.div
            key="library"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={SLIDE_UP}
            className="absolute inset-0 z-30 flex flex-col bg-[var(--bg)] will-change-transform"
          >
            <div className="px-4 py-3 flex items-center gap-4 border-b border-[var(--bd)]/10 shrink-0 bg-[var(--bg)]">
              <button onClick={() => setView('main')} className="p-2 -ml-2 rounded-full hover:bg-[var(--sf)] text-[var(--text)] transition-colors active:scale-90 [-webkit-tap-highlight-color:transparent]"><ArrowLeft size={24} strokeWidth={2.5} /></button>
              <h3 className="text-[18px] font-bold text-[var(--text)]">{tx.mediaTitle}</h3>
            </div>

            <div className="px-4 pt-3 pb-2 shrink-0">
              <div className="p-1 bg-[var(--sf)] rounded-xl flex gap-1 border border-[var(--bd)]/10">
                {libTabs.map(t => (
                  <button key={t.id} onClick={() => setLibTab(t.id)} className={cn('flex-1 py-2.5 text-[13px] font-bold rounded-lg transition-all [-webkit-tap-highlight-color:transparent]', libTab === t.id ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm' : 'text-[var(--text)]/40 hover:text-[var(--text)]/60')}>
                    {t.label} <span className="opacity-60 font-semibold">{t.count}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
              {/* ── MEDIA ── */}
              {libTab === 'media' && (
                library.media.length > 0 ? (
                  <div className="p-1 grid grid-cols-3 gap-1 content-start">
                    {library.media.map(m => <MediaTile key={m.id} m={m} className="aspect-square" />)}
                  </div>
                ) : (
                  <div className="text-center py-20 text-[var(--text)]/40 text-[14px] font-medium">{tx.noMediaGallery}</div>
                )
              )}

              {/* ── TAUTAN ── */}
              {libTab === 'links' && (
                library.links.length > 0 ? (
                  <div className="flex flex-col py-1">
                    {library.links.map(l => (
                      <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3.5 px-4 py-3 hover:bg-[var(--sf)]/60 active:bg-[var(--sf)] transition-colors [-webkit-tap-highlight-color:transparent]">
                        <div className="w-12 h-12 rounded-xl bg-[var(--sf)] border border-[var(--bd)]/20 shrink-0 overflow-hidden flex items-center justify-center text-[var(--text)]/50">
                          {l.image
                            ? <img src={l.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                            : <Link2 size={20} strokeWidth={1.8} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] font-semibold text-[var(--text)] line-clamp-2 leading-snug break-words">{l.title}</p>
                          <p className="text-[12px] text-[var(--text)]/45 mt-0.5 truncate">{l.site}{l.by ? ` · ${l.by}` : ''}</p>
                        </div>
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-20 text-[var(--text)]/40 text-[14px] font-medium">{L('Belum ada tautan', 'No links yet')}</div>
                )
              )}

              {/* ── DOK ── */}
              {libTab === 'docs' && (
                library.docs.length > 0 ? (
                  <div className="flex flex-col py-1">
                    {library.docs.map(d => (
                      <button key={d.id} type="button" onClick={() => setOpenDoc(d)} className="flex items-center gap-3.5 px-4 py-3 text-left hover:bg-[var(--sf)]/60 active:bg-[var(--sf)] transition-colors [-webkit-tap-highlight-color:transparent]">
                        <div className="w-12 h-12 rounded-xl bg-[var(--sf)] border border-[var(--bd)]/20 shrink-0 flex items-center justify-center text-[var(--text)]/60">{docIcon(d)}</div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] font-semibold text-[var(--text)] truncate">{d.name}</p>
                          <p className="text-[12px] text-[var(--text)]/45 mt-0.5 truncate">
                            {d.type === 'ai' ? DOC_LABEL[d.kind] : ((d.name.split('.').pop() || 'file').toUpperCase())}{d.by ? ` · ${d.by}` : ''}
                          </p>
                        </div>
                        <ChevronRight size={16} className="text-[var(--text)]/30 shrink-0" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-20 text-[var(--text)]/40 text-[14px] font-medium">{L('Belum ada dokumen', 'No documents yet')}</div>
                )
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ───────── Tampilan penuh satu media ───────── */}
      <AnimatePresence>
        {view === 'detail' && selectedMedia && (
          <motion.div key="detail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="absolute inset-0 z-40 flex flex-col bg-black">
            <div className="px-4 py-4 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent absolute top-0 w-full z-10">
              <button onClick={() => setView('library')} className="w-10 h-10 flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-white/20 transition-colors backdrop-blur-md"><ArrowLeft size={24} strokeWidth={2.5} /></button>
              <button onClick={handleDownload} className="w-10 h-10 flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-white/20 transition-colors backdrop-blur-md"><Download size={24} strokeWidth={2.5} /></button>
            </div>
            <div className="flex-1 flex items-center justify-center overflow-hidden pt-16 pb-8 px-2">
              {selectedMedia.kind === 'video'
                ? <video src={selectedMedia.src} controls autoPlay playsInline className="max-w-full max-h-full" />
                : <img src={selectedMedia.src} alt="Detail" referrerPolicy="no-referrer" className="w-full h-full object-contain" />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Popup isi dokumen (dari bawah): file yang dikirim, atau dokumen buatan AI */}
      {openDoc && openDoc.type === 'file' && <FileViewerSheet file={openDoc.file} onClose={() => setOpenDoc(null)} />}
      {openDoc && openDoc.type === 'ai' && <DocPreviewSheet kind={openDoc.kind} name={openDoc.name} source={openDoc.source} onClose={() => setOpenDoc(null)} />}

      {/* Menu "..." (sampul + edit profil) */}
      <AnimatePresence>
        {showCoverMenu && (
          <>
            <motion.div
              key="cover-menu-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.1 }}
              onClick={() => setShowCoverMenu(false)}
              className="fixed inset-0 z-[150]"
            />
            <motion.div
              key="cover-menu"
              initial={{ opacity: 0, scale: 0.95, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -6 }}
              transition={{ duration: 0.12 }}
              style={{ top: 'calc(max(12px, env(safe-area-inset-top)) + 48px)' }}
              className="fixed right-4 z-[151] w-[230px] bg-[var(--bg)] border border-[var(--bd)] rounded-2xl shadow-2xl py-1.5 overflow-hidden origin-top-right"
            >
              <button
                onClick={() => { setShowCoverMenu(false); coverInputRef.current?.click(); }}
                className={menuItemClass}
              >
                <ImageIcon size={18} strokeWidth={2} /> {tx.changeCover}
              </button>
              {cover && (
                <button onClick={handleDeleteCover} className={menuItemClass}>
                  <Trash2 size={18} strokeWidth={2} /> {tx.delCover}
                </button>
              )}
              <div className="h-px bg-[var(--bd)] my-1" />
              <button
                onClick={() => { setShowCoverMenu(false); openEditInfo(); }}
                className={menuItemClass}
              >
                <Edit2 size={18} strokeWidth={2} /> {tx.editProfile}
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showFullAvatar && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="fixed inset-0 z-[200] bg-black flex flex-col">
            <div className="px-4 py-4 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent absolute top-0 w-full z-10">
              <button onClick={() => setShowFullAvatar(false)} className="w-10 h-10 flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-white/20 transition-colors backdrop-blur-md"><ArrowLeft size={24} strokeWidth={2.5} /></button>
              <button style={canEditInfo ? undefined : { display: 'none' }} onClick={() => { setShowFullAvatar(false); setShowMenu(true); }} className="w-10 h-10 flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-white/20 transition-colors backdrop-blur-md"><Edit2 size={20} strokeWidth={2.5} /></button>
            </div>
            <div className="flex-1 flex items-center justify-center overflow-hidden pt-16 pb-8 px-2">
              {groupAvatar
                ? <img src={groupAvatar} alt="Foto Collaboration" className="w-full h-auto max-h-full object-contain" />
                : <div className="w-[80vw] h-[80vw] max-w-[400px] max-h-[400px] bg-[var(--text)] text-[var(--bg)] rounded-full flex items-center justify-center"><Users size={160} strokeWidth={1.5} /></div>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showEditInfo && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[300] bg-black/60 flex items-center justify-center p-4 backdrop-blur-sm">
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="w-full max-w-[340px] bg-[var(--bg)] rounded-3xl p-6 shadow-2xl border border-[var(--bd)]/10">
              <h3 className="text-[19px] font-bold text-[var(--text)] mb-5">{tx.editHead}</h3>
              <div className="flex flex-col gap-4">
                <div>
                  <label className="text-[12px] font-bold text-[var(--text)]/50 ml-1 uppercase tracking-wider">{tx.nameLabel}</label>
                  <input value={editTitle} onChange={e => setEditTitle(e.target.value)} className="w-full mt-1.5 bg-[var(--sf)] px-4 py-3.5 rounded-2xl outline-none text-[15px] font-bold text-[var(--text)] border border-[var(--bd)]/20 focus:border-[var(--text)]/30 transition-colors" />
                </div>
                <div>
                  <label className="text-[12px] font-bold text-[var(--text)]/50 ml-1 uppercase tracking-wider">{tx.descLabel}</label>
                  <textarea value={editDesc} onChange={e => setEditDesc(e.target.value)} className="w-full mt-1.5 bg-[var(--sf)] px-4 py-3.5 rounded-2xl outline-none text-[14px] text-[var(--text)] resize-none h-28 border border-[var(--bd)]/20 focus:border-[var(--text)]/30 transition-colors font-medium leading-relaxed" placeholder={tx.descPh2} />
                </div>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button onClick={() => setShowEditInfo(false)} className="px-5 py-3 rounded-2xl font-bold text-[var(--text)]/60 hover:bg-[var(--sf)] transition-colors active:scale-95">{tx.cancel}</button>
                <button onClick={handleSaveInfo} className="px-6 py-3 rounded-2xl font-bold bg-[var(--text)] text-[var(--bg)] shadow-md active:scale-95 transition-transform">{tx.save}</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <GroupAiSheet
        open={aiSheet}
        onClose={() => setAiSheet(false)}
        lang={lang}
        title={tx.aiMgmt}
        polAdmin={tx.polAdmin}
        polMembers={tx.polMembers}
        saveLabel={tx.save}
        cancelLabel={tx.cancel}
        canEdit={isAdmin}
        value={sheetValue}
        members={users.filter(u => u.id !== activeGroup.createdBy).map(u => { const p = getProfile(u.id); return { id: u.id, name: p?.name?.trim() || u.name, avatar: p && p.avatar !== undefined ? p.avatar : u.avatar }; })}
        onSave={saveAiSheet}
      />

      <AnimatePresence>
        {infoSheet && (
          <>
            <motion.div key="is-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setInfoSheet(false)} className="fixed inset-0 bg-black/60 z-[300]" />
            <motion.div key="is" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', bounce: 0, duration: 0.32 }} className="fixed bottom-0 left-0 right-0 z-[301] bg-[var(--bg)] rounded-t-[26px] border-t border-[var(--bd)]/20 px-5 pt-3" style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
              <div className="w-12 h-1.5 bg-[var(--bd)]/30 rounded-full mx-auto mb-4" />
              <h3 className="text-[18px] font-bold text-[var(--text)] mb-3">{gi[0]}</h3>
              <div className="flex flex-col gap-2.5">
                {(['admin', 'members'] as const).map(id => (
                  <button key={id} type="button" disabled={!isAdmin} onClick={() => void saveInfoPolicy(id)}
                    className={cn('w-full text-left rounded-2xl border p-4 flex items-start gap-3.5 transition-colors [-webkit-tap-highlight-color:transparent]', infoPolicy === id ? 'border-[var(--text)] bg-[var(--sf)]' : 'border-[var(--bd)]/40')}>
                    <span className={cn('mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0', infoPolicy === id ? 'border-[var(--text)]' : 'border-[var(--text)]/25')}>
                      {infoPolicy === id && <span className="w-2.5 h-2.5 rounded-full bg-[var(--text)]" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold text-[var(--text)]">{id === 'admin' ? gi[1] : gi[2]}</span>
                      <span className="block mt-1 text-[13px] leading-relaxed text-[var(--text)]/55">{id === 'admin' ? gi[3] : gi[4]}</span>
                    </span>
                  </button>
                ))}
                <button onClick={() => setInfoSheet(false)} className="w-full mt-1 py-3.5 text-[var(--text)]/60 font-bold rounded-2xl text-[15px]">{gi[8]}</button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {memberSheet && (() => {
          const mid = memberSheet.id;
          const mp = getProfile(mid);
          const mu = users.find(x => x.id === mid);
          const mName = mp?.name?.trim() || mu?.name || memberSheet.name;
          const mAvatar = mp && mp.avatar !== undefined ? mp.avatar : mu?.avatar;
          const by = typeof mp?.birthYear === 'number' ? mp.birthYear : null;
          const age = by && by >= 1900 && by <= new Date().getFullYear() ? new Date().getFullYear() - by : null;
          const canManage = isAdmin && mid !== myUid && mid !== activeGroup.createdBy;
          const btn = 'w-full flex items-center justify-center px-4 py-3.5 bg-[var(--sf)] active:scale-[0.99] rounded-2xl transition-transform font-bold text-[15px]';
          return (
          <>
            <motion.div key="ms-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMemberSheet(null)} className="fixed inset-0 bg-black/60 z-[200]" />
            <motion.div key="ms" initial={{ opacity: 0, y: 100 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 100 }} transition={{ type: 'spring', bounce: 0, duration: 0.3 }} className="fixed bottom-0 left-0 right-0 bg-[var(--bg)] rounded-t-[28px] z-[201] px-5 pt-3 border-t border-[var(--bd)]/10" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
              <div className="w-12 h-1.5 bg-[var(--bd)]/20 rounded-full mx-auto mb-5" />
              <div className="flex flex-col items-center text-center mb-5">
                <div className="w-28 h-28 rounded-full bg-[var(--text)] text-[var(--bg)] flex items-center justify-center text-[44px] font-bold overflow-hidden shrink-0">
                  {mAvatar
                    ? <img src={mAvatar} alt={mName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    : (mName?.[0] || '?').toUpperCase()}
                </div>
                <div className="mt-4 flex items-center gap-2 max-w-full">
                  <h3 className="text-[22px] font-bold text-[var(--text)] truncate">{mName}</h3>
                  {isGroupAdmin(activeGroup, mid) && <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-[var(--ac)] text-[var(--at)] shrink-0">{tx.adminBadge}</span>}
                </div>
                {age !== null && <p className="mt-1 text-[14px] text-[var(--text)]/55 font-medium">{gi[5].split('{n}').join(String(age))}</p>}
              </div>
              <div className="flex flex-col gap-2">
                {canManage && ((activeGroup.admins || []).includes(mid) ? (
                  <button onClick={() => setMemberAdmin(mid, mName, false)} className={cn(btn, 'text-[var(--text)]')}>{ga[1]}</button>
                ) : (
                  <button onClick={() => setMemberAdmin(mid, mName, true)} className={cn(btn, 'text-[var(--text)]')}>{ga[0]}</button>
                ))}
                {canManage && <button onClick={() => askKick(mid, mName)} className={cn(btn, 'text-red-500')}>{ga[2]}</button>}
                <button onClick={() => setMemberSheet(null)} className="w-full mt-1 py-3.5 text-[var(--text)]/60 font-bold rounded-2xl text-[15px]">{gi[8]}</button>
              </div>
            </motion.div>
          </>
          );
        })()}
      </AnimatePresence>

      <AnimatePresence>
        {showMenu && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowMenu(false)} className="fixed inset-0 bg-black/60 z-[200]" />
            <motion.div initial={{ opacity: 0, y: 100 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 100 }} transition={{ type: "spring", bounce: 0, duration: 0.3 }} className="fixed bottom-0 left-0 right-0 bg-[var(--bg)] rounded-t-[24px] z-[201] p-5 shadow-[0_-10px_40px_rgba(0,0,0,0.2)] border-t border-[var(--bd)]/10">
              <div className="w-12 h-1.5 bg-[var(--bd)]/20 rounded-full mx-auto mb-6" />
              <h3 className="text-[18px] font-bold text-[var(--text)] mb-4 px-2">{tx.photoSheet}</h3>
              <div className="flex flex-col gap-2">
                <button onClick={() => fileInputRef.current?.click()} className="w-full flex items-center gap-4 px-4 py-3.5 bg-[var(--sf)] hover:bg-[var(--text)] hover:text-[var(--bg)] text-[var(--text)] rounded-2xl transition-colors font-bold text-[15px]">
                  <ImageIcon size={20} /> {tx.fromGallery}
                </button>
                {groupAvatar && (
                  <button onClick={handleDeleteAvatar} className="w-full flex items-center gap-4 px-4 py-3.5 bg-[var(--sf)] hover:bg-[var(--text)] hover:text-[var(--bg)] text-[var(--text)] rounded-2xl transition-colors font-bold text-[15px]">
                    <Trash2 size={20} /> {tx.delPhotoBtn}
                  </button>
                )}
                <button onClick={() => setShowMenu(false)} className="w-full mt-2 py-3.5 text-[var(--text)]/60 font-bold hover:bg-[var(--sf)] rounded-2xl transition-colors text-[15px]">{tx.cancel}</button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {previewImg && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.15 }} className="fixed inset-0 bg-black z-[300] flex flex-col">
            <div className="px-5 py-4 flex items-center justify-between text-white border-b border-white/10 shrink-0">
              <button onClick={() => setPreviewImg(null)} className="w-10 h-10 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"><X size={20} strokeWidth={2.5} /></button>
              <h3 className="text-[16px] font-bold">{tx.editRatio}</h3>
              <button onClick={handleSaveAvatar} className="w-10 h-10 flex items-center justify-center rounded-full bg-white text-black hover:bg-gray-200 transition-colors"><Check size={20} strokeWidth={3} /></button>
            </div>
            <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-hidden">
              <p className="text-white/50 text-[13px] mb-8 text-center font-medium">{tx.dragHint}</p>
              <div className="relative w-[85vw] max-w-[340px] aspect-square rounded-full border-2 border-white/60 border-dashed overflow-hidden flex items-center justify-center shadow-2xl">
                <motion.div ref={constraintsRef} className="absolute inset-[-150%] flex items-center justify-center pointer-events-none"></motion.div>
                <motion.img drag dragConstraints={constraintsRef} src={previewImg} alt="Preview" className="min-w-full min-h-full object-cover cursor-move active:cursor-grabbing hover:opacity-90 transition-opacity" />
              </div>
            </div>
            <div className="p-6 shrink-0">
              <button onClick={handleSaveAvatar} className="w-full py-4 bg-white text-black font-bold text-[16px] rounded-full shadow-lg active:scale-[0.98] transition-transform">
                {tx.saveCustom}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
