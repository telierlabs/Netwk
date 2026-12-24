import React, { useMemo, useRef, useState } from 'react';
import { Search, Plus, ArrowLeft, Users, Image as ImageIcon, Trash2, Pin, Archive, MoreVertical, Check, Star } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { GroupSession, AiPolicy } from '../types';
import { cn } from '../lib/utils';
import { auth } from '../lib/firebase';
import { usePublicProfiles } from '../hooks/usePublicProfiles';
import type { GroupPrefs } from '../hooks/useGroupPrefs';
import { GroupHero } from '../components/group/GroupHero';
import { GroupAvatar, GroupPreviewCard } from '../components/group/GroupPreviewCard';
import { compressToSquare, compressToCover, readFileAsDataUrl } from '../lib/imageTools';
import { usePageText, useT } from '../lib/i18n';
import { GROUP_TEXT } from '../lib/groupText';
import { GL_NS, GL_TEXT } from '../lib/groupListText';
import { BUBBLE_NS, BUBBLE_TEXT } from '../lib/bubbleText';

type Result = { success: boolean; message?: string };
type Filter = 'all' | 'unread' | 'fav';

interface GroupListPageProps {
  groups: GroupSession[];
  onSelectGroup: (id: string) => void;
  onCreateGroup: (
    title: string,
    options?: { description?: string; aiPolicy?: AiPolicy }
  ) => Promise<string | null | void> | string | null | void;
  onNavigateProfile?: () => void;
  // ikon "i" di kartu → buka profil grup itu
  onOpenProfile?: (id: string) => void;
  onBack?: () => void;
  // preferensi daftar (favorit, pin, arsip, belum dibaca) dari useGroupPrefs
  prefs: GroupPrefs;
  showToast?: (msg: string) => void;
  onLeaveGroup?: (id: string) => Promise<Result>;
  onDeleteGroup?: (id: string) => Promise<Result>;
}

// ── Hari di daftar: teks tersimpan berbahasa Indonesia → bahasa aktif ──
const ID_DAYS = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];
const listDay = (ts: string | undefined, lang: string, words: { today: string; yesterday: string }): string => {
  const head = (ts || '').split(/[,·•]/)[0].trim();
  if (!head || lang === 'id') return head;
  const low = head.toLowerCase();
  if (low === 'hari ini') return words.today;
  if (low === 'kemarin') return words.yesterday;
  const day = ID_DAYS.indexOf(low);
  if (day < 0) return head;
  // 1 Januari 2023 = hari Minggu
  try { return new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(new Date(2023, 0, 1 + day)); }
  catch { return head; }
};

// Gaya tombol bulat yang melayang di atas sampul
const heroBtn =
  'w-10 h-10 rounded-full bg-black/40 text-white backdrop-blur-md flex items-center justify-center active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]';

// Tombol ikon di header mode pilih
const selBtn =
  'w-11 h-11 flex items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--sf)] active:scale-95 transition-all shrink-0 [-webkit-tap-highlight-color:transparent]';

const BADGE = '#1fb85a';

// Ubah markdown jadi teks polos satu baris untuk preview daftar
const toPlainPreview = (s: string): string =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const GroupListPage: React.FC<GroupListPageProps> = ({
  groups, onSelectGroup, onCreateGroup, onOpenProfile, onBack, prefs, showToast, onLeaveGroup, onDeleteGroup
}) => {
  const tx = usePageText('group', GROUP_TEXT);
  const gl = usePageText(GL_NS, GL_TEXT);
  const bx = usePageText(BUBBLE_NS, BUBBLE_TEXT);
  const { lang } = useT();
  const notify = (m: string) => showToast?.(m);

  const AI_POLICY_OPTIONS: { id: AiPolicy; title: string; desc: string }[] = [
    { id: 'admin', title: tx.polAdmin, desc: tx.polAdminDescCreate },
    { id: 'members', title: tx.polMembers, desc: tx.polMembersDesc },
  ];

  // ── Daftar: pencarian, filter, arsip, mode pilih ──
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<{ title: string; message: string; confirm: string; run: () => void } | null>(null);
  const selecting = selected.length > 0;

  // ── Halaman buat Collaboration ──
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPolicy, setNewPolicy] = useState<AiPolicy>('admin');
  const [newAvatar, setNewAvatar] = useState<string | null>(null);
  const [newCover, setNewCover] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  // ── Kartu pratinjau grup (klik avatar di daftar) ──
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<{ id: string; title: string; avatar: string | null } | null>(null);

  // ── nama terbaru pengirim pesan terakhir tiap Collaboration ──
  const senderIds = groups
    .map(g => (g.messages[g.messages.length - 1] as any)?.senderId as string | undefined)
    .filter(Boolean) as string[];
  const getProfile = usePublicProfiles(senderIds);

  const myUid = auth.currentUser?.uid;
  const archivedCount = groups.filter(g => prefs.archived.has(g.id)).length;
  const unreadGroups = groups.filter(g => !prefs.archived.has(g.id) && (prefs.unread[g.id] || 0) > 0).length;

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups
      .filter(g => {
        if (prefs.archived.has(g.id) !== showArchived) return false;
        if (q && !g.title.toLowerCase().includes(q)) return false;
        if (!showArchived) {
          if (filter === 'unread') return (prefs.unread[g.id] || 0) > 0;
          if (filter === 'fav') return prefs.favorites.has(g.id);
        }
        return true;
      })
      .sort((a, b) => Number(prefs.pinned.has(b.id)) - Number(prefs.pinned.has(a.id)));
  }, [groups, searchQuery, filter, showArchived, prefs.archived, prefs.unread, prefs.favorites, prefs.pinned]);

  // ── Tekan lama → mode pilih (gaya WhatsApp) ──
  const lpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lpFired = useRef(false);
  const startPress = (id: string) => {
    lpFired.current = false;
    if (lpTimer.current) clearTimeout(lpTimer.current);
    lpTimer.current = setTimeout(() => {
      lpFired.current = true;
      setSelected(cur => (cur.includes(id) ? cur : [...cur, id]));
      try { navigator.vibrate?.(15); } catch { /* abaikan */ }
    }, 450);
  };
  const cancelPress = () => {
    if (lpTimer.current) { clearTimeout(lpTimer.current); lpTimer.current = null; }
  };
  const toggleSel = (id: string) =>
    setSelected(cur => (cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]));
  const handleTap = (id: string, normal: () => void) => {
    if (lpFired.current) { lpFired.current = false; return; }
    if (selecting) { toggleSel(id); return; }
    normal();
  };
  const exitSel = () => { setSelected([]); setMenuOpen(false); };

  // ── Aksi mode pilih ──
  const doPin = () => {
    const all = selected.every(id => prefs.pinned.has(id));
    prefs.setPinned(selected, !all);
    notify(all ? gl.unpinned : gl.pinned);
    exitSel();
  };
  const doArchive = () => {
    prefs.setArchived(selected, !showArchived);
    notify(showArchived ? gl.unarchivedToast : gl.archivedToast);
    exitSel();
  };
  const removeSelected = async (mode: 'delete' | 'leave') => {
    const ids = [...selected];
    exitSel();
    let fail = 0;
    let lastMsg = '';
    for (const id of ids) {
      const g = groups.find(x => x.id === id);
      if (!g) continue;
      const mine = g.createdBy === myUid;
      if (mode === 'leave' && mine) {
        fail++;
        lastMsg = gl.creatorCantLeave;
        continue;
      }
      const fn = mine ? onDeleteGroup : onLeaveGroup;
      if (!fn) { fail++; continue; }
      const r = await fn(id);
      if (!r.success) { fail++; lastMsg = r.message || ''; }
    }
    if (fail > 0) notify(lastMsg || gl.partialFail);
    else notify(mode === 'leave' ? gl.leftToast : gl.deletedToast);
  };
  const askDelete = () => setDialog({
    title: gl.delTitle.split('{n}').join(String(selected.length)),
    message: gl.delMsg,
    confirm: gl.delConfirm,
    run: () => removeSelected('delete'),
  });
  const askLeave = () => setDialog({
    title: gl.leaveTitle,
    message: gl.leaveMsg,
    confirm: gl.leaveConfirm,
    run: () => removeSelected('leave'),
  });
  const askClear = () => setDialog({
    title: gl.clearTitle,
    message: gl.clearMsg,
    confirm: gl.clearConfirm,
    run: () => { prefs.clearChat(selected); notify(gl.clearedToast); exitSel(); },
  });

  const menuItems = (() => {
    if (!menuOpen || !selecting) return [];
    const allUnread = selected.every(id => (prefs.unread[id] || 0) > 0);
    const allFav = selected.every(id => prefs.favorites.has(id));
    return [
      {
        label: allUnread ? gl.markRead : gl.markUnread,
        run: () => {
          if (allUnread) prefs.markRead(selected); else prefs.markUnread(selected);
          notify(allUnread ? gl.markedRead : gl.markedUnread);
          exitSel();
        },
      },
      { label: gl.selectAll, run: () => { setSelected(visible.map(g => g.id)); setMenuOpen(false); } },
      {
        label: allFav ? gl.removeFav : gl.addFav,
        run: () => {
          prefs.setFavorite(selected, !allFav);
          notify(allFav ? gl.removedFav : gl.addedFav);
          exitSel();
        },
      },
      { label: gl.clearChat, run: () => { setMenuOpen(false); askClear(); } },
      { label: gl.leaveGroup, run: () => { setMenuOpen(false); askLeave(); } },
    ];
  })();

  // ── Buat Collaboration ──
  const openCreate = () => {
    setNewName('');
    setNewDesc('');
    setNewPolicy('admin');
    setNewAvatar(null);
    setNewCover(null);
    setCreateError(null);
    setIsCreating(true);
  };

  const closeCreate = () => {
    if (creating) return;
    setIsCreating(false);
    setCreateError(null);
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (avatarInputRef.current) avatarInputRef.current.value = '';
    if (!file) return;
    try {
      const url = await readFileAsDataUrl(file);
      setNewAvatar(await compressToSquare(url));
    } catch {
      setCreateError(tx.photoErr);
    }
  };

  const handleCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (coverInputRef.current) coverInputRef.current.value = '';
    if (!file) return;
    try {
      const url = await readFileAsDataUrl(file);
      setNewCover(await compressToCover(url));
    } catch {
      setCreateError(tx.imgErr);
    }
  };

  const handleCreate = async () => {
    if (!newName.trim() || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const id = await onCreateGroup(newName.trim(), {
        description: newDesc.trim(),
        aiPolicy: newPolicy,
      });
      if (!id) {
        setCreateError(tx.maxErr);
        return;
      }
      // Foto dan sampul dikirim lewat event yang sama dengan halaman profil
      if (newAvatar) {
        window.dispatchEvent(new CustomEvent('group-avatar-updated', { detail: { id, avatar: newAvatar } }));
      }
      if (newCover) {
        window.dispatchEvent(new CustomEvent('group-cover-updated', { detail: { id, cover: newCover } }));
      }
      setIsCreating(false);
    } catch {
      setCreateError(tx.genErr);
    } finally {
      setCreating(false);
    }
  };

  const filters: { id: Filter; label: string; count?: number }[] = [
    { id: 'all', label: gl.fAll },
    { id: 'unread', label: gl.fUnread, count: unreadGroups },
    { id: 'fav', label: gl.fFav },
  ];

  const isFiltered = !!searchQuery.trim() || filter !== 'all' || showArchived;

  return (
    <main className="flex-1 flex flex-col bg-[var(--bg)] overflow-hidden relative">

      {/* ─── HEADER ─── */}
      <div className="px-4 pt-3 pb-1 bg-[var(--bg)] sticky top-0 z-20 relative">
        {selecting ? (
          <div className="flex items-center gap-1 mb-3">
            <button onClick={exitSel} aria-label={tx.back} className={cn(selBtn, '-ml-2')}>
              <ArrowLeft size={24} strokeWidth={2.5} />
            </button>
            <span className="flex-1 ml-1 text-[20px] font-bold text-[var(--text)]">{selected.length}</span>
            <button onClick={doPin} aria-label={gl.pinAria} className={selBtn}><Pin size={21} strokeWidth={2.2} /></button>
            <button onClick={doArchive} aria-label={gl.archiveAria} className={selBtn}><Archive size={21} strokeWidth={2.2} /></button>
            <button onClick={askDelete} aria-label={gl.deleteAria} className={selBtn}><Trash2 size={21} strokeWidth={2.2} /></button>
            <button onClick={() => setMenuOpen(o => !o)} aria-label={gl.moreAria} className={cn(selBtn, '-mr-2')}><MoreVertical size={21} strokeWidth={2.4} /></button>
          </div>
        ) : (
          <div className="flex items-center gap-2 mb-3">
            <button
              onClick={onBack}
              className="w-11 h-11 -ml-2 flex items-center justify-center rounded-full hover:bg-[var(--sf)] text-[var(--text)] transition-colors active:scale-95 shrink-0"
            >
              <ArrowLeft size={24} strokeWidth={2.5} />
            </button>
            <h1 className="text-[18px] font-bold text-[var(--text)] tracking-tight">{tx.collab}</h1>
          </div>
        )}

        {/* Search berbentuk pil */}
        <div className="relative">
          <Search size={18} className="absolute left-5 top-1/2 -translate-y-1/2 text-[var(--text)]/40" strokeWidth={2.4} />
          <input
            type="text"
            placeholder={tx.searchPh}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-[46px] pl-12 pr-5 bg-[var(--sf)] rounded-full text-[15px] outline-none placeholder:text-[var(--text)]/40 text-[var(--text)] border border-transparent focus:border-[var(--text)]/20 transition-all font-medium"
          />
        </div>

        {/* Pil filter */}
        {!showArchived && (
          <div className="flex gap-2 pt-3 pb-2 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
            {filters.map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={cn(
                  'shrink-0 h-9 px-4 rounded-full border text-[14px] font-semibold flex items-center gap-1.5 active:scale-95 transition-all [-webkit-tap-highlight-color:transparent]',
                  filter === f.id
                    ? 'bg-[var(--ac)] text-[var(--at)] border-[var(--ac)]'
                    : 'border-[var(--bd)]/40 text-[var(--text)]/55'
                )}
              >
                {f.label}
                {!!f.count && <span className="text-[12px] font-bold opacity-85">{f.count}</span>}
              </button>
            ))}
          </div>
        )}

        {/* Menu titik tiga mode pilih */}
        <AnimatePresence>
          {menuOpen && selecting && (
            <>
              <div className="fixed inset-0 z-[40]" onClick={() => setMenuOpen(false)} />
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.12 }}
                className="absolute right-3 top-14 z-[41] min-w-[230px] bg-[var(--bg)] border border-[var(--bd)] rounded-2xl shadow-2xl py-2 origin-top-right"
              >
                {menuItems.map(it => (
                  <button
                    key={it.label}
                    onClick={it.run}
                    className="w-full text-left px-5 py-3.5 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--sf)] active:bg-[var(--sf)] transition-colors"
                  >
                    {it.label}
                  </button>
                ))}
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* ─── DAFTAR COLLABORATION ─── */}
      <div className="flex-1 overflow-y-auto pb-24" style={{ scrollbarWidth: 'none' }} onScroll={cancelPress}>

        {/* Baris Diarsipkan */}
        {showArchived ? (
          <button
            onClick={() => { setShowArchived(false); exitSel(); }}
            className="w-full flex items-center gap-5 px-6 py-3 text-[15px] font-semibold text-[var(--text)]/55 active:bg-[var(--sf)]"
          >
            <ArrowLeft size={22} strokeWidth={2.2} /> {gl.archived}
          </button>
        ) : archivedCount > 0 && (
          <button
            onClick={() => { setShowArchived(true); exitSel(); }}
            className="w-full flex items-center gap-5 px-6 py-3 text-[15px] font-semibold text-[var(--text)]/55 active:bg-[var(--sf)]"
          >
            <Archive size={22} strokeWidth={2} /> {gl.archived}
            <span className="ml-auto text-[13px]" style={{ color: BADGE }}>{archivedCount}</span>
          </button>
        )}

        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-28 px-6 text-center">
            <div className="w-20 h-20 bg-[var(--sf)] rounded-full flex items-center justify-center text-[var(--text)]/20 mb-5">
              <Users size={32} strokeWidth={2} />
            </div>
            <h3 className="text-[17px] font-bold text-[var(--text)]/60 mb-1.5">
              {isFiltered ? gl.nothingHere : tx.emptyTitle}
            </h3>
            {!isFiltered && (
              <p className="text-[14px] text-[var(--text)]/40 max-w-[240px] leading-relaxed font-medium">
                {tx.emptyDesc}
              </p>
            )}
          </div>
        ) : (
          visible.map((group, idx) => {
            const lastMsg = group.messages[group.messages.length - 1];
            const aiCount = group.participants.filter(p => p.isAI).length;
            const isSystemLast = lastMsg?.role === 'system';
            const n = prefs.unread[group.id] || 0;
            const isSel = selected.includes(group.id);
            const isFav = prefs.favorites.has(group.id);
            const isPinned = prefs.pinned.has(group.id);

            // foto Collaboration dari dokumen grup (Firestore)
            const groupAvatar: string | null = group.avatar ?? null;

            // nama pengirim terbaru dari profil publik
            const senderId = (lastMsg as any)?.senderId as string | undefined;
            const senderName = isSystemLast
              ? undefined
              : ((senderId && getProfile(senderId)?.name?.trim()) || lastMsg?.senderName);

            // Pesan sistem tampil sebagai teks singkat; pesan lain dibersihkan dari markdown
            const previewText = isSystemLast
              ? tx.systemPreview
              : (toPlainPreview(lastMsg?.content || '') || tx.startChat);

            return (
              <motion.div
                key={group.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                onPointerDown={() => startPress(group.id)}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
                onContextMenu={(e) => e.preventDefault()}
                className={cn(
                  'w-full flex items-center gap-4 px-5 py-4 transition-colors border-b border-[var(--bd)]/10 cursor-pointer select-none [-webkit-touch-callout:none]',
                  isSel ? 'bg-[#1fb85a]/20' : 'hover:bg-[var(--sf)]/50'
                )}
              >
                {/* Klik avatar → kartu pratinjau. Di mode pilih: pilih / batal pilih. */}
                <button
                  type="button"
                  aria-label={group.title}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTap(group.id, () => {
                      setPreviewData({ id: group.id, title: group.title, avatar: groupAvatar });
                      setPreviewOpen(true);
                    });
                  }}
                  className="relative shrink-0 rounded-full shadow-md hover:scale-105 active:scale-95 transition-all z-10 [-webkit-tap-highlight-color:transparent]"
                >
                  <GroupAvatar avatar={groupAvatar} size={56} />
                  {isSel && (
                    <span
                      className="absolute -right-0.5 -bottom-0.5 w-[22px] h-[22px] rounded-full flex items-center justify-center text-white border-2 border-[var(--bg)]"
                      style={{ background: BADGE }}
                    >
                      <Check size={12} strokeWidth={3.5} />
                    </span>
                  )}
                </button>

                <div
                  onClick={() => handleTap(group.id, () => onSelectGroup(group.id))}
                  className="flex-1 text-left min-w-0 h-full flex flex-col justify-center"
                >
                  <div className="flex items-center justify-between mb-1">
                    <h4 className="text-[16px] font-bold text-[var(--text)] truncate pr-2">{group.title}</h4>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={gl.favAria}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (selecting) { toggleSel(group.id); return; }
                          prefs.setFavorite(group.id, !isFav);
                        }}
                        className={cn('p-0.5 [-webkit-tap-highlight-color:transparent]', isFav ? 'text-[#f5b301]' : 'text-[var(--text)]/25')}
                      >
                        <Star size={15} strokeWidth={2} fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                      <span
                        className={cn('text-[11px] font-semibold uppercase tracking-wide', n > 0 ? '' : 'text-[var(--text)]/40')}
                        style={n > 0 ? { color: BADGE } : undefined}
                      >
                        {listDay(lastMsg?.timestamp, lang, bx)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 text-[14px]">
                    <div className={cn('flex items-center gap-1.5 truncate', n > 0 ? 'text-[var(--text)] font-semibold' : 'text-[var(--text)]/50 font-medium')}>
                      {senderName && (
                        <span className={cn('shrink-0', n > 0 ? '' : 'text-[var(--text)]/70')}>{senderName}:</span>
                      )}
                      <span className="truncate">{previewText}</span>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5">
                      {isPinned && <Pin size={14} strokeWidth={2.2} className="text-[var(--text)]/40" />}
                      {n > 0 && (
                        <span
                          className="min-w-[22px] h-[22px] px-1.5 rounded-full flex items-center justify-center text-[12px] font-bold text-white"
                          style={{ background: BADGE }}
                        >
                          {n > 99 ? '99+' : n}
                        </span>
                      )}
                      {aiCount > 0 && (
                        <div className="px-2.5 py-1 rounded-full bg-[var(--sf)] border border-[var(--bd)]/20">
                          <span className="text-[10px] font-bold text-[var(--text)]/60 tracking-wider">{aiCount} AI</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* FAB BUAT COLLABORATION */}
      <div className="fixed bottom-6 right-6 z-30">
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={openCreate}
          className="w-14 h-14 bg-[var(--text)] text-[var(--bg)] rounded-full shadow-[0_8px_30px_rgba(0,0,0,0.25)] flex items-center justify-center hover:scale-105 transition-all"
        >
          <Plus size={24} strokeWidth={2.5} />
        </motion.button>
      </div>

      {/* ─── KONFIRMASI (hapus / keluar / bersihkan) ─── */}
      <AnimatePresence>
        {dialog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setDialog(null)}
            className="fixed inset-0 z-[300] bg-black/60 flex items-center justify-center p-6"
          >
            <motion.div
              onClick={(e) => e.stopPropagation()}
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-[320px] bg-[var(--bg)] border border-[var(--bd)] rounded-[26px] p-5 pb-3 shadow-2xl"
            >
              <h3 className="text-[18px] font-bold text-[var(--text)] mb-2">{dialog.title}</h3>
              <p className="text-[14px] leading-relaxed text-[var(--text)]/55">{dialog.message}</p>
              <div className="flex justify-end gap-1.5 mt-4">
                <button onClick={() => setDialog(null)} className="px-4 py-2.5 rounded-full text-[14px] font-bold text-[var(--text)]/60 hover:bg-[var(--sf)] active:scale-95 transition-all">{tx.cancel}</button>
                <button
                  onClick={() => { const run = dialog.run; setDialog(null); run(); }}
                  className="px-4 py-2.5 rounded-full text-[14px] font-bold text-[var(--text)] hover:bg-[var(--sf)] active:scale-95 transition-all"
                >{dialog.confirm}</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── HALAMAN BUAT COLLABORATION ─── */}
      <AnimatePresence>
        {isCreating && (
          <motion.div
            key="create-page"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed inset-0 z-[200] bg-[var(--bg)] flex flex-col"
          >
            <input type="file" ref={avatarInputRef} onChange={handleAvatarFile} accept="image/*" className="hidden" />
            <input type="file" ref={coverInputRef} onChange={handleCoverFile} accept="image/*" className="hidden" />

            {/* Header: kembali + judul + aksi di kanan */}
            <div
              className="shrink-0 flex items-center gap-5 px-4 pb-2 bg-[var(--bg)] relative z-40"
              style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
            >
              <button onClick={closeCreate} aria-label={tx.back} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--sf)] active:scale-95 transition-all [-webkit-tap-highlight-color:transparent]">
                <ArrowLeft size={24} strokeWidth={2.5} />
              </button>
              <h2 className="flex-1 text-[20px] font-extrabold text-[var(--text)] truncate">{tx.newCollab}</h2>
              <button
                onClick={handleCreate}
                disabled={!newName.trim() || creating}
                className="h-[34px] min-w-[64px] px-[18px] rounded-full bg-[var(--ac)] text-[var(--at)] text-[14px] font-bold flex items-center justify-center active:scale-95 transition-all disabled:opacity-40"
              >
                {creating
                  ? <span className="inline-block w-4 h-4 rounded-full border-2 border-[var(--at)]/30 border-t-[var(--at)] animate-spin" />
                  : gl.createShort}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
              {/* Sampul + foto utama */}
              <GroupHero
                flat
                cover={newCover}
                avatar={newAvatar}
                coverHeight={180}
                onAvatarClick={() => avatarInputRef.current?.click()}
                onCameraClick={() => avatarInputRef.current?.click()}
                topRight={
                  <>
                    {newCover && (
                      <button onClick={() => setNewCover(null)} aria-label={tx.delCover} className={heroBtn}>
                        <Trash2 size={18} strokeWidth={2.2} />
                      </button>
                    )}
                    <button onClick={() => coverInputRef.current?.click()} aria-label={tx.pickCover} className={heroBtn}>
                      <ImageIcon size={18} strokeWidth={2.2} />
                    </button>
                  </>
                }
                coverAction={
                  !newCover ? (
                    <button
                      onClick={() => coverInputRef.current?.click()}
                      className="pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-full bg-black/40 text-white backdrop-blur-md text-[13px] font-medium active:scale-95 transition-transform"
                    >
                      <ImageIcon size={16} strokeWidth={2.2} /> {tx.addCover}
                    </button>
                  ) : undefined
                }
                below={
                  newAvatar ? (
                    <button
                      onClick={() => setNewAvatar(null)}
                      className="mt-2 text-[13px] font-medium text-[var(--text)]/45 active:opacity-60"
                    >
                      {tx.delPhoto}
                    </button>
                  ) : undefined
                }
              />

              {/* Form */}
              <div className="px-5 pb-10 max-w-[420px] mx-auto flex flex-col">
                <div className="pt-4 border-b border-[var(--bd)]/30">
                  <label className="block text-[13px] text-[var(--text)]/50">{gl.fieldName}</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    maxLength={60}
                    placeholder={tx.namePh}
                    className="w-full bg-transparent outline-none text-[17px] text-[var(--text)] placeholder:text-[var(--text)]/30 pt-1.5 pb-3"
                  />
                </div>

                <div className="pt-4 border-b border-[var(--bd)]/30">
                  <label className="block text-[13px] text-[var(--text)]/50">{gl.fieldBio}</label>
                  <textarea
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    maxLength={300}
                    placeholder={tx.descPh}
                    className="w-full bg-transparent outline-none text-[17px] text-[var(--text)] placeholder:text-[var(--text)]/30 resize-none h-16 pt-1.5 pb-3 leading-snug"
                  />
                </div>

                <div className="pt-5">
                  <label className="block text-[13px] text-[var(--text)]/50">{gl.fieldAiMgr}</label>
                  <p className="mt-1 mb-1 text-[13px] text-[var(--text)]/45 leading-relaxed">{tx.aiMgmtHint}</p>
                  {AI_POLICY_OPTIONS.map(opt => {
                    const selectedOpt = newPolicy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewPolicy(opt.id)}
                        className="w-full text-left flex items-start gap-3.5 py-4 border-b border-[var(--bd)]/30 [-webkit-tap-highlight-color:transparent]"
                      >
                        <span
                          className={cn(
                            'mt-0.5 w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center shrink-0 transition-colors',
                            selectedOpt ? 'border-[var(--text)]' : 'border-[var(--text)]/30'
                          )}
                        >
                          {selectedOpt && <span className="w-2.5 h-2.5 rounded-full bg-[var(--text)]" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[16px] font-semibold text-[var(--text)]">{opt.title}</span>
                          <span className="block mt-1 text-[13px] leading-relaxed text-[var(--text)]/55">{opt.desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {createError && (
                  <p className="mt-4 text-[13px] text-[var(--text)]/70">{createError}</p>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* KARTU PRATINJAU GRUP */}
      <GroupPreviewCard
        open={previewOpen}
        title={previewData?.title ?? ''}
        avatar={previewData?.avatar ?? null}
        onClose={() => setPreviewOpen(false)}
        onChat={() => { if (previewData) onSelectGroup(previewData.id); }}
        onInfo={() => { if (previewData) onOpenProfile?.(previewData.id); }}
      />

    </main>
  );
};
