import React, { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue, memo } from 'react';
import {
  ArrowLeft, Search, MoreVertical, Plus, Check, X, Download, Share2, MessageSquare,
  Trash2, Play, LayoutGrid, List as ListIcon, Camera, Image as ImageIcon, FileText, CheckCircle2,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { SavedItem, SavedItemType } from '../types';
import { usePageText, useT } from '../lib/i18n';
import { requestOpenCall } from '../lib/callBridge';
import { loadItemBlob, uploadLibraryFiles, MAX_UPLOAD_BYTES } from '../hooks/useSaved';

const TEXT = {
  id: {
    title: 'Perpustakaan', search: 'Cari', empty: 'Belum ada yang tersimpan', emptyHint: 'Simpan pesan atau hasil AI dari chat, atau upload lewat +', today: 'Hari ini', yesterday: 'Kemarin',
    tab: { semua: 'Semua', teks: 'Teks', kode: 'Kode', gambar: 'Gambar', video: 'Video', dokumen: 'Dokumen' },
    select: 'Pilih', layout: 'Atur tata letak', grid: 'Grid', list: 'Senarai',
    showOnly: 'Tampilkan saja', all: 'Semua', personal: 'Pribadi', group: 'Grup',
    sourceTitle: 'Sumber', fav: 'Favorit', sent: 'Terkirim',
    selected: '{n} dipilih', selectAll: 'Pilih semua', unselectAll: 'Batal semua', share: 'Bagikan',
    upPhoto: 'Foto & video', upFile: 'File', upCamera: 'Kamera',
    uploading: 'Mengunggah...', uploaded: '{n} file tersimpan', upFail: 'Gagal mengunggah: {f}', tooBig: 'Terlalu besar (maks {m} MB): {f}',
    download: 'Unduh', viewInChat: 'Lihat di chat', close: 'Tutup', noFile: 'Isi file asli tidak tersimpan, hanya catatan dari chat.',
    shareFail: 'Gagal membagikan', copied: 'Disalin ke papan klip', loading: 'Memuat...',
  },
  en: {
    title: 'Library', search: 'Search', empty: 'Nothing saved yet', emptyHint: 'Save messages or AI results from chat, or upload with +', today: 'Today', yesterday: 'Yesterday',
    tab: { semua: 'All', teks: 'Text', kode: 'Code', gambar: 'Images', video: 'Video', dokumen: 'Documents' },
    select: 'Select', layout: 'Layout', grid: 'Grid', list: 'List',
    showOnly: 'Show only', all: 'All', personal: 'Personal', group: 'Group',
    sourceTitle: 'Source', fav: 'Favorites', sent: 'Sent',
    selected: '{n} selected', selectAll: 'Select all', unselectAll: 'Clear all', share: 'Share',
    upPhoto: 'Photos & videos', upFile: 'Files', upCamera: 'Camera',
    uploading: 'Uploading...', uploaded: '{n} files saved', upFail: 'Upload failed: {f}', tooBig: 'Too large (max {m} MB): {f}',
    download: 'Download', viewInChat: 'View in chat', close: 'Close', noFile: 'The original file was not stored, only a note from chat.',
    shareFail: 'Could not share', copied: 'Copied to clipboard', loading: 'Loading...',
  },
};
type SvTx = typeof TEXT.id;

interface SavedPageProps {
  savedItems: SavedItem[];
  onDelete: (id: string) => void;
  onOpenChat?: (chatId: string) => void;
  onBack?: () => void;
}

type Tab = 'semua' | SavedItemType;
type Scope = 'semua' | 'pribadi' | 'grup';
type Source = 'semua' | 'manual' | 'upload';
type Layout = 'grid' | 'list';

const TAB_IDS: Tab[] = ['semua', 'teks', 'kode', 'gambar', 'video', 'dokumen'];

// Kurva yang sama dengan lapisan halaman & bottom sheet titik tiga di App.tsx
const EASE = 'cubic-bezier(.32,.72,0,1)';

// Kartu digambar bertahap: yang pertama sedikit saja (halaman langsung muncul), sisanya ditambah saat di-scroll.
const PAGE_SIZE = 24;

// Item lama (belum punya field source) dianggap Favorit
const srcOf = (item: SavedItem): 'manual' | 'upload' => ((item as any).source === 'upload' ? 'upload' : 'manual');
const scopeOf = (item: SavedItem): 'pribadi' | 'grup' => ((item as any).scope === 'group' ? 'grup' : 'pribadi');
const isGroup = (item: SavedItem) => scopeOf(item) === 'grup';

// Link luar (https) untuk media yang disimpan sebagai URL, bukan file
const remoteUrlOf = (item: SavedItem): string | null => {
  const it: any = item;
  const u = it.videoSrc || it.image;
  return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null;
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'application/pdf': 'pdf', 'text/plain': 'txt',
};
const fileNameOf = (item: SavedItem, blob?: Blob | null) => {
  const t = item.title || 'file';
  if (/\.[a-z0-9]{1,5}$/i.test(t)) return t;
  const ext = blob ? EXT_BY_MIME[blob.type] : '';
  return ext ? `${t}.${ext}` : t;
};

function groupByDate(items: SavedItem[], tx: SvTx, lang: string) {
  const groups: { label: string; items: SavedItem[] }[] = [];
  const map = new Map<string, SavedItem[]>();

  items.forEach(item => {
    const d = new Date(item.rawDate);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    let label: string;
    if (d.toDateString() === today.toDateString()) {
      label = tx.today;
    } else if (d.toDateString() === yesterday.toDateString()) {
      label = tx.yesterday;
    } else if (lang === 'id') {
      const DAYS_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const MONTHS_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      label = `${DAYS_FULL[d.getDay()]}, ${d.getDate()} ${MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}`;
    } else {
      try { label = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d); }
      catch { label = d.toDateString(); }
    }

    if (!map.has(label)) { map.set(label, []); groups.push({ label, items: [] }); }
    map.get(label)!.push(item);
  });

  groups.forEach(g => { g.items = map.get(g.label)!; });
  return groups;
}

// ───────────── Potongan tampilan kecil ─────────────

const MenuRow: React.FC<{ icon?: React.ReactNode; label: string; checked?: boolean; onClick: () => void }> = ({ icon, label, checked, onClick }) => (
  <button onClick={onClick} className="w-full flex items-center gap-3.5 px-4 py-3 text-left text-[15px] text-[var(--text)] hover:bg-[var(--text)]/5 active:bg-[var(--text)]/10 transition-colors">
    {icon && <span className="w-5 flex items-center justify-center shrink-0">{icon}</span>}
    <span className="flex-1">{label}</span>
    {checked !== undefined && <Check size={18} strokeWidth={2.5} style={{ opacity: checked ? 1 : 0 }} />}
  </button>
);

const MenuHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="px-4 pt-3 pb-1 text-[13px] text-[var(--mu)]">{children}</div>
);
const Divider = () => <div className="h-px bg-[var(--bd)]/40 my-1" />;

const glass: React.CSSProperties = {
  background: 'color-mix(in srgb, var(--bg) 72%, transparent)',
  backdropFilter: 'blur(22px) saturate(1.4)',
  WebkitBackdropFilter: 'blur(22px) saturate(1.4)',
};

// Isi tile (grid): foto / kartu video / kartu dokumen / cuplikan teks atau kode
const TileBody: React.FC<{ item: SavedItem }> = ({ item }) => {
  if (item.type === 'gambar') {
    return item.image
      ? <img src={item.image} alt={item.title} className="w-full h-full object-cover" loading="lazy" decoding="async" />
      : <div className="w-full h-full bg-[var(--sf)]" />;
  }
  if (item.type === 'video') {
    // Video dari link luar: tampilkan frame pertamanya. Video base64 (grup) tetap kartu polos supaya ringan.
    const remote = typeof (item as any).videoSrc === 'string' && /^https?:\/\//i.test((item as any).videoSrc) ? (item as any).videoSrc : null;
    return (
      <div className="relative w-full h-full bg-[#141414] flex items-center justify-center">
        {remote && <video src={remote} preload="metadata" muted playsInline className="absolute inset-0 w-full h-full object-cover pointer-events-none" />}
        <div className="relative w-11 h-11 rounded-full bg-black/40 flex items-center justify-center"><Play size={20} fill="#fff" stroke="#fff" /></div>
      </div>
    );
  }
  if (item.type === 'dokumen') {
    return (
      <div className="w-full h-full bg-[var(--sf)] flex items-center justify-center">
        <span className="text-[20px] font-black tracking-wider text-[var(--text)]/50">{item.language || 'FILE'}</span>
      </div>
    );
  }
  return (
    <div className={cn('w-full h-full bg-[var(--sf)] p-3 overflow-hidden text-[11px] leading-relaxed text-[var(--mu)]', item.type === 'kode' && 'font-mono bg-[#1a1b26] text-[#7dcfff]/80')}>
      {item.preview}
    </div>
  );
};

// Thumbnail kecil untuk tampilan senarai
const RowThumb: React.FC<{ item: SavedItem }> = ({ item }) => (
  <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0"><TileBody item={item} /></div>
);

// ───────────── Kartu item (memo) ─────────────
// Tiap kartu hanya digambar ulang kalau datanya / status pilih / status hapusnya berubah.
interface ItemProps {
  item: SavedItem;
  selected: boolean;
  selectMode: boolean;
  deleting: boolean;
  onClick: (item: SavedItem) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
}

const GridItem = memo<ItemProps>(({ item, selected, selectMode, deleting, onClick, onDelete }) => (
  <div
    onClick={() => onClick(item)}
    className="cursor-pointer"
    style={{ opacity: deleting ? 0 : 1, transform: deleting ? 'scale(0.96)' : 'scale(1)', transition: 'opacity .15s ease, transform .15s ease' }}
  >
    <div className={cn('relative rounded-[18px] overflow-hidden border border-[var(--bd)]/15 aspect-[4/3]', selected && 'ring-2 ring-[var(--text)]')}>
      <TileBody item={item} />
      {selectMode && (
        <div className={cn('absolute top-2 left-2 w-6 h-6 rounded-full border-2 flex items-center justify-center z-10 transition-colors', selected ? 'bg-[var(--text)] border-[var(--text)] text-[var(--bg)]' : 'border-white/80 bg-black/25')}>
          {selected && <Check size={14} strokeWidth={3.5} />}
        </div>
      )}
      {!selectMode && !isGroup(item) && (
        <button onClick={(e) => onDelete(item.id, e)} className="absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center z-10 text-white bg-black/40 backdrop-blur-md hover:bg-red-500 transition-colors">
          <Trash2 size={15} />
        </button>
      )}
    </div>
    <p className="text-[13px] font-medium text-[var(--text)] truncate mt-2 px-0.5">{item.title}</p>
    <p className="text-[11px] text-[var(--mu)] truncate px-0.5">{item.timestamp}</p>
  </div>
));
GridItem.displayName = 'GridItem';

const ListItem = memo<ItemProps>(({ item, selected, selectMode, deleting, onClick, onDelete }) => (
  <div
    onClick={() => onClick(item)}
    className={cn('flex items-center gap-3.5 py-2.5 px-2 rounded-2xl cursor-pointer hover:bg-[var(--sf)]/50 transition-colors', selected && 'bg-[var(--sf)]')}
    style={{ opacity: deleting ? 0 : 1, transition: 'opacity .15s ease' }}
  >
    {selectMode && (
      <div className={cn('w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors', selected ? 'bg-[var(--text)] border-[var(--text)] text-[var(--bg)]' : 'border-[var(--bd)]')}>
        {selected && <Check size={14} strokeWidth={3.5} />}
      </div>
    )}
    <RowThumb item={item} />
    <div className="flex-1 min-w-0">
      <p className="text-[15px] text-[var(--text)] truncate">{item.title}</p>
      <p className="text-[12.5px] text-[var(--mu)] truncate mt-0.5">{item.timestamp}{item.language ? ` · ${item.language}` : ''}</p>
    </div>
    {!selectMode && !isGroup(item) && (
      <button onClick={(e) => onDelete(item.id, e)} className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-[var(--mu)] hover:bg-red-500/10 hover:text-red-500 transition-colors">
        <Trash2 size={16} />
      </button>
    )}
  </div>
));
ListItem.displayName = 'ListItem';

export const SavedPage: React.FC<SavedPageProps> = ({ savedItems, onDelete, onOpenChat, onBack }) => {
  const tx = usePageText('saved', TEXT);
  const { lang } = useT();

  const [activeTab, setActiveTab] = useState<Tab>('semua');
  const [scope, setScope] = useState<Scope>('semua');
  const [source, setSource] = useState<Source>('semua');
  const [layout, setLayout] = useState<Layout>('grid');
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<SavedItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const photoRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;

  const flash = (m: string) => {
    setToast(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  // Kolom cari tetap terasa langsung (teks yang diketik tidak tertahan), tapi penyaringan daftar yang berat
  // dikerjakan belakangan lewat nilai "ditunda".
  const dSearch = useDeferredValue(search);

  const filtered = useMemo(() => savedItems.filter(item => {
    const q = dSearch.toLowerCase();
    const matchTab = activeTab === 'semua' || item.type === activeTab;
    const matchScope = scope === 'semua' || scopeOf(item) === scope;
    const matchSource = source === 'semua' || srcOf(item) === source;
    const matchSearch = !q || item.title.toLowerCase().includes(q) || (item.preview || '').toLowerCase().includes(q);
    return matchTab && matchScope && matchSource && matchSearch;
  }), [savedItems, activeTab, scope, source, dSearch]);

  // Ganti filter / cari / tata letak → mulai lagi dari kartu pertama
  useEffect(() => { setVisible(PAGE_SIZE); }, [activeTab, scope, source, dSearch, layout]);

  const shown = useMemo(() => filtered.slice(0, visible), [filtered, visible]);
  const groups = useMemo(() => groupByDate(shown, tx, lang), [shown, tx, lang]);
  const hasMore = visible < filtered.length;

  // Penanda di ujung daftar: begitu mendekati layar, tambah kartu berikutnya
  useEffect(() => {
    const el = sentinelRef.current;
    const root = scrollRef.current;
    if (!el || !root || !hasMore) return;
    const io = new IntersectionObserver(
      (es) => { if (es[0].isIntersecting) setVisible(v => v + PAGE_SIZE); },
      { root, rootMargin: '800px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, visible]);

  // ── Hapus (tombol sampah tetap ada; item grup tidak bisa dihapus dari sini) ──
  const handleDelete = useCallback(async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingId(id);
    await new Promise(r => setTimeout(r, 150));
    onDeleteRef.current(id);
    setDeletingId(null);
  }, []);

  // ── Mode pilih ──
  const exitSelect = () => { setSelectMode(false); setSelected(new Set()); };
  const toggleSel = useCallback((id: string) => setSelected(prev => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  }), []);
  const allSelected = filtered.length > 0 && filtered.every(i => selected.has(i.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(filtered.map(i => i.id)));

  const onItemClick = useCallback((item: SavedItem) => {
    if (selectMode) toggleSel(item.id);
    else setViewing(item);
  }, [selectMode, toggleSel]);

  // ── Bagikan & unduh ──
  const shareItems = async (list: SavedItem[]) => {
    if (!list.length) return;
    const files: File[] = [];
    const texts: string[] = [];
    for (const it of list) {
      const blob = await loadItemBlob(it);
      if (blob) files.push(new File([blob], fileNameOf(it, blob), { type: blob.type || 'application/octet-stream' }));
      else {
        // File tidak bisa diambil (mis. link luar): bagikan link-nya
        const remote = remoteUrlOf(it);
        texts.push([it.title, remote || (it as any).content || it.preview || ''].join('\n').trim());
      }
    }
    const text = texts.join('\n\n');
    const nav: any = navigator;
    try {
      if (files.length && nav.canShare?.({ files })) await nav.share({ files, ...(text ? { text } : {}) });
      else if (nav.share) await nav.share({ text: text || list.map(i => i.title).join('\n') });
      else { await navigator.clipboard.writeText(text || list.map(i => i.title).join('\n')); flash(tx.copied); }
    } catch (e: any) {
      if (e?.name !== 'AbortError') flash(tx.shareFail);
    }
  };

  const downloadItem = async (item: SavedItem) => {
    const blob = await loadItemBlob(item);
    if (!blob) {
      // Link luar yang tidak bisa diambil lewat fetch (CORS): buka langsung di tab baru
      const remote = remoteUrlOf(item);
      if (remote) { window.open(remote, '_blank'); return; }
      flash(tx.noFile);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileNameOf(item, blob);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const openInChat = (item: SavedItem) => {
    setViewing(null);
    if (isGroup(item)) { const gid = (item as any).groupId; if (gid) requestOpenCall(gid, false); return; }
    if (item.chatId) onOpenChat?.(item.chatId);
  };
  const canOpenChat = (item: SavedItem) => (isGroup(item) ? !!(item as any).groupId : !!item.chatId);

  // ── Upload lewat + ──
  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    if (!list.length) return;
    setUploading(true);
    const r = await uploadLibraryFiles(list);
    setUploading(false);
    if (r.tooBig.length) flash(tx.tooBig.replace('{m}', String(MAX_UPLOAD_BYTES / 1024 / 1024)).replace('{f}', r.tooBig.join(', ')));
    else if (r.failed.length) flash(tx.upFail.replace('{f}', r.failed.join(', ')));
    else flash(tx.uploaded.replace('{n}', String(r.ok)));
  };

  // ── Isi viewer layar penuh ──
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [viewText, setViewText] = useState<string | null>(null);
  const [viewBusy, setViewBusy] = useState(false);
  useEffect(() => {
    setViewUrl(null); setViewText(null);
    if (!viewing) return;
    let alive = true;
    let url: string | null = null;
    (async () => {
      setViewBusy(true);
      const blob = await loadItemBlob(viewing);
      if (!alive) return;
      if (blob) {
        if (viewing.type === 'teks' || viewing.type === 'kode') { try { setViewText(await blob.text()); } catch { /* abaikan */ } }
        else { url = URL.createObjectURL(blob); setViewUrl(url); }
      }
      setViewBusy(false);
    })();
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [viewing]);

  const closeMenus = () => { setMenuOpen(false); setPlusOpen(false); };

  const renderItem = (item: SavedItem) => {
    const Cmp = layout === 'grid' ? GridItem : ListItem;
    return (
      <Cmp
        key={item.id}
        item={item}
        selected={selected.has(item.id)}
        selectMode={selectMode}
        deleting={deletingId === item.id}
        onClick={onItemClick}
        onDelete={handleDelete}
      />
    );
  };

  // Sumber video untuk viewer: file dari Firestore kalau ada, kalau tidak link langsungnya
  const viewVideoSrc = viewing?.type === 'video' ? (viewUrl || (viewing as any).videoSrc || null) : null;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, backgroundColor: 'var(--bg)', position: 'relative' }}>

      {/* Header: kembali + judul di tengah. Saat mode pilih: X, jumlah dipilih, pilih semua */}
      <div className="px-3 h-14 flex items-center relative shrink-0">
        {selectMode ? (
          <>
            <button onClick={exitSelect} className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-[var(--sf)] text-[var(--text)] active:scale-95 shrink-0"><X size={24} strokeWidth={2.2} /></button>
            <h1 className="flex-1 text-center text-[17px] font-semibold text-[var(--text)]">{tx.selected.replace('{n}', String(selected.size))}</h1>
            <button onClick={toggleAll} className="h-11 px-3 text-[14px] font-semibold text-[var(--text)] shrink-0">{allSelected ? tx.unselectAll : tx.selectAll}</button>
          </>
        ) : (
          <>
            <button onClick={onBack} className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-[var(--sf)] text-[var(--text)] active:scale-95 shrink-0 z-10"><ArrowLeft size={24} strokeWidth={2.5} /></button>
            <h1 className="absolute inset-x-0 text-center text-[17px] font-semibold text-[var(--text)] pointer-events-none">{tx.title}</h1>
          </>
        )}
      </div>

      {/* Kategori: teks saja, tanpa ikon */}
      <div className="flex gap-2 px-4 pb-3 overflow-x-auto shrink-0" style={{ scrollbarWidth: 'none' }}>
        {TAB_IDS.map(id => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={cn(
              'flex-shrink-0 px-5 py-2.5 rounded-full text-[14px] font-semibold transition-all active:scale-95',
              activeTab === id ? 'bg-[var(--sf)] text-[var(--text)]' : 'text-[var(--text)]/55 hover:text-[var(--text)]'
            )}
          >
            {(tx.tab as Record<string, string>)[id]}
          </button>
        ))}
      </div>

      {/* Daftar */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 min-h-0" style={{ paddingBottom: 120 }} onScroll={() => { if (menuOpen || plusOpen) closeMenus(); }}>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
            <p className="text-[15px] font-bold text-[var(--text)]">{tx.empty}</p>
            <p className="text-[13px] text-[var(--mu)] max-w-[260px]">{tx.emptyHint}</p>
          </div>
        ) : (
          <>
            {groups.map(group => (
              <div key={group.label} className="mb-5">
                <div className="text-[11px] font-bold uppercase tracking-widest text-[var(--mu)] mb-3 px-1">{group.label}</div>
                {layout === 'grid'
                  ? <div className="grid grid-cols-2 gap-3">{group.items.map(renderItem)}</div>
                  : <div className="flex flex-col">{group.items.map(renderItem)}</div>}
              </div>
            ))}
            {hasMore && <div ref={sentinelRef} style={{ height: 1 }} />}
          </>
        )}
      </div>

      {/* Bar bawah melayang: titik tiga | Cari | + (saat mode pilih diganti tombol Bagikan) */}
      <div
        className="absolute left-0 right-0 bottom-0 px-4 pt-6"
        style={{ zIndex: 30, paddingBottom: 'calc(14px + env(safe-area-inset-bottom, 0px))', background: 'linear-gradient(to top, var(--bg) 55%, transparent)' }}
      >
        {selectMode ? (
          <button
            disabled={selected.size === 0}
            onClick={() => shareItems(filtered.filter(i => selected.has(i.id)))}
            className="w-full h-[54px] rounded-full bg-[var(--text)] text-[var(--bg)] text-[15px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-transform"
          >
            <Share2 size={18} /> {tx.share}{selected.size ? ` (${selected.size})` : ''}
          </button>
        ) : (
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => { setPlusOpen(false); setMenuOpen(o => !o); }}
              className="w-[54px] h-[54px] rounded-full flex items-center justify-center shrink-0 border border-[var(--bd)]/40 text-[var(--text)] active:scale-90 transition-transform"
              style={glass}
              aria-label="Menu"
            >
              <MoreVertical size={22} />
            </button>
            <label className="flex-1 min-w-0 h-[54px] flex items-center gap-3 px-5 rounded-full border border-[var(--bd)]/40" style={glass}>
              <Search size={20} strokeWidth={2} className="text-[var(--mu)] shrink-0" />
              <input
                type="text"
                placeholder={tx.search}
                value={search}
                onChange={e => setSearch(e.target.value)}
                onFocus={closeMenus}
                className="flex-1 min-w-0 bg-transparent text-[16px] outline-none text-[var(--text)] placeholder:text-[var(--mu)]"
              />
            </label>
            <button
              onClick={() => { setMenuOpen(false); setPlusOpen(o => !o); }}
              disabled={uploading}
              className="w-[54px] h-[54px] rounded-full flex items-center justify-center shrink-0 border border-[var(--bd)]/40 text-[var(--text)] active:scale-90 transition-transform disabled:opacity-50"
              style={glass}
              aria-label="Upload"
            >
              {uploading ? <span className="w-5 h-5 rounded-full border-2 border-[var(--text)]/30 border-t-[var(--text)] animate-spin" /> : <Plus size={26} />}
            </button>
          </div>
        )}
      </div>

      {/* Penutup transparan: ketuk di luar popup untuk menutup */}
      {(menuOpen || plusOpen) && <div className="absolute inset-0" style={{ zIndex: 35 }} onClick={closeMenus} />}

      {/* Popup titik tiga (transparan blur) */}
      <div
        role="menu"
        className="absolute rounded-[26px] border border-[var(--bd)]/40 shadow-2xl overflow-y-auto py-1.5"
        style={{
          ...glass,
          left: 16, width: 272, zIndex: 36,
          bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
          maxHeight: '68%',
          transformOrigin: 'bottom left',
          transform: menuOpen ? 'scale(1)' : 'scale(.92)',
          opacity: menuOpen ? 1 : 0,
          visibility: menuOpen ? 'visible' : 'hidden',
          pointerEvents: menuOpen ? 'auto' : 'none',
          transition: `transform .22s ${EASE}, opacity .18s ease, visibility 0s linear ${menuOpen ? '0s' : '.22s'}`,
        }}
      >
        <MenuRow icon={<CheckCircle2 size={20} />} label={tx.select} onClick={() => { closeMenus(); setSelectMode(true); }} />
        <Divider />
        <MenuHead>{tx.layout}</MenuHead>
        <MenuRow icon={<LayoutGrid size={18} />} label={tx.grid} checked={layout === 'grid'} onClick={() => setLayout('grid')} />
        <MenuRow icon={<ListIcon size={18} />} label={tx.list} checked={layout === 'list'} onClick={() => setLayout('list')} />
        <Divider />
        <MenuHead>{tx.showOnly}</MenuHead>
        <MenuRow label={tx.all} checked={scope === 'semua'} onClick={() => setScope('semua')} />
        <MenuRow label={tx.personal} checked={scope === 'pribadi'} onClick={() => setScope('pribadi')} />
        <MenuRow label={tx.group} checked={scope === 'grup'} onClick={() => setScope('grup')} />
        <Divider />
        <MenuHead>{tx.sourceTitle}</MenuHead>
        <MenuRow label={tx.all} checked={source === 'semua'} onClick={() => setSource('semua')} />
        <MenuRow label={tx.fav} checked={source === 'manual'} onClick={() => setSource('manual')} />
        <MenuRow label={tx.sent} checked={source === 'upload'} onClick={() => setSource('upload')} />
      </div>

      {/* Popup + (foto / file / kamera) */}
      <div
        role="menu"
        className="absolute rounded-[26px] border border-[var(--bd)]/40 shadow-2xl py-1.5"
        style={{
          ...glass,
          right: 16, width: 232, zIndex: 36,
          bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
          transformOrigin: 'bottom right',
          transform: plusOpen ? 'scale(1)' : 'scale(.92)',
          opacity: plusOpen ? 1 : 0,
          visibility: plusOpen ? 'visible' : 'hidden',
          pointerEvents: plusOpen ? 'auto' : 'none',
          transition: `transform .22s ${EASE}, opacity .18s ease, visibility 0s linear ${plusOpen ? '0s' : '.22s'}`,
        }}
      >
        <MenuRow icon={<ImageIcon size={20} />} label={tx.upPhoto} onClick={() => { closeMenus(); photoRef.current?.click(); }} />
        <MenuRow icon={<FileText size={20} />} label={tx.upFile} onClick={() => { closeMenus(); fileRef.current?.click(); }} />
        <MenuRow icon={<Camera size={20} />} label={tx.upCamera} onClick={() => { closeMenus(); camRef.current?.click(); }} />
      </div>
      <input ref={photoRef} type="file" accept="image/*,video/*" multiple hidden onChange={handleFiles} />
      <input ref={fileRef} type="file" multiple hidden onChange={handleFiles} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={handleFiles} />

      {/* Toast kecil */}
      {toast && (
        <div className="absolute left-1/2 -translate-x-1/2 px-5 py-2.5 rounded-full bg-[var(--text)] text-[var(--bg)] text-[13.5px] font-semibold whitespace-nowrap max-w-[90%] truncate" style={{ zIndex: 50, bottom: 'calc(96px + env(safe-area-inset-bottom, 0px))' }}>
          {toast}
        </div>
      )}

      {/* Viewer layar penuh: X, unduh, bagikan, lihat di chat */}
      {viewing && (
        <div className="fixed inset-0 flex flex-col" style={{ zIndex: 300, backgroundColor: '#000' }}>
          <div className="flex items-center justify-between px-3 shrink-0" style={{ paddingTop: 'calc(8px + env(safe-area-inset-top, 0px))', height: 'calc(60px + env(safe-area-inset-top, 0px))' }}>
            <button onClick={() => setViewing(null)} aria-label={tx.close} className="w-11 h-11 rounded-full flex items-center justify-center text-white active:scale-90"><X size={26} strokeWidth={2.2} /></button>
            <div className="flex items-center gap-1">
              <button onClick={() => downloadItem(viewing)} aria-label={tx.download} className="w-11 h-11 rounded-full flex items-center justify-center text-white active:scale-90"><Download size={22} /></button>
              <button onClick={() => shareItems([viewing])} aria-label={tx.share} className="w-11 h-11 rounded-full flex items-center justify-center text-white active:scale-90"><Share2 size={22} /></button>
              {canOpenChat(viewing) && (
                <button onClick={() => openInChat(viewing)} aria-label={tx.viewInChat} className="w-11 h-11 rounded-full flex items-center justify-center text-white active:scale-90"><MessageSquare size={22} /></button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center overflow-auto">
            {viewBusy && <p className="text-white/60 text-[14px]">{tx.loading}</p>}
            {!viewBusy && viewing.type === 'gambar' && (viewUrl || viewing.image) && (
              <img src={viewUrl || viewing.image} alt={viewing.title} className="max-w-full max-h-full object-contain" />
            )}
            {!viewBusy && viewing.type === 'video' && viewVideoSrc && (
              <video src={viewVideoSrc} controls playsInline autoPlay className="max-w-full max-h-full" />
            )}
            {!viewBusy && (viewing.type === 'teks' || viewing.type === 'kode') && (
              <pre className="w-full h-full overflow-auto p-5 text-[13px] leading-relaxed text-white/90 whitespace-pre-wrap break-words" style={{ fontFamily: viewing.type === 'kode' ? 'ui-monospace, monospace' : 'inherit' }}>
                {viewText ?? ((viewing as any).content || viewing.preview)}
              </pre>
            )}
            {!viewBusy && viewing.type === 'dokumen' && (
              viewUrl && /pdf/i.test(viewing.language || '') ? (
                <iframe src={viewUrl} title={viewing.title} className="w-full h-full bg-white" />
              ) : (
                <div className="flex flex-col items-center gap-3 px-8 text-center">
                  <div className="w-24 h-24 rounded-3xl bg-white/10 flex items-center justify-center text-white text-[20px] font-black tracking-wider">{viewing.language || 'FILE'}</div>
                  <p className="text-white text-[15px] font-semibold break-all">{viewing.title}</p>
                  {!viewUrl && <p className="text-white/55 text-[12.5px]">{tx.noFile}</p>}
                </div>
              )
            )}
            {!viewBusy && viewing.type === 'video' && !viewVideoSrc && <p className="text-white/55 text-[13px] px-8 text-center">{tx.noFile}</p>}
          </div>

          <div className="px-5 pb-4 pt-2 shrink-0" style={{ paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' }}>
            <p className="text-white text-[14px] font-semibold truncate">{viewing.title}</p>
            <p className="text-white/50 text-[11.5px] mt-0.5">{viewing.timestamp}</p>
          </div>
        </div>
      )}
    </div>
  );
};
