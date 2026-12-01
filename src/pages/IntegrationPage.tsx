import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Search, Check, X, ChevronRight, Lock } from 'lucide-react';
import { cn } from '../lib/utils';
import { usePageText } from '../lib/i18n';
import { agentConnect, agentDisconnect, agentStatus, agentStatusSnapshot, agentToolsFor, peekAgentFlash, clearAgentFlash } from '../lib/agent';
import type { AgentToolkit } from '../lib/agent';
import {
  GmailIcon, GoogleCalendarIcon, GoogleDriveIcon, CanvaIcon, GitHubIcon, NotionIcon, YouTubeIcon,
} from '../components/integrations/BrandIcons';

// ─────────────────────────────────────────────
// DATA KONEKTOR — mau nambah? cukup tambah satu baris di sini.
// Logo baru: tambah komponennya di components/integrations/BrandIcons.tsx
// toolkit = konektor yang SUDAH hidup (terhubung ke Composio). Tanpa toolkit = tampil "Segera".
// ─────────────────────────────────────────────
interface Connector {
  id: string;
  name: string;
  Icon: React.FC<{ size?: number }>;
  toolkit?: AgentToolkit;
}

const ALL: Connector[] = [
  { id: 'gmail', name: 'Gmail', Icon: GmailIcon, toolkit: 'gmail' },
  { id: 'gcalendar', name: 'Google Calendar', Icon: GoogleCalendarIcon },
  { id: 'gdrive', name: 'Google Drive', Icon: GoogleDriveIcon, toolkit: 'googledrive' },
  { id: 'canva', name: 'Canva', Icon: CanvaIcon },
  { id: 'github', name: 'GitHub', Icon: GitHubIcon, toolkit: 'github' },
  { id: 'notion', name: 'Notion', Icon: NotionIcon },
  { id: 'youtube', name: 'YouTube', Icon: YouTubeIcon },
];

type PageText = Record<string, string>;
const PAGE_TEXT: Record<string, PageText> = {
  id: {
    title: 'Konektor', back: 'Kembali', close: 'Tutup',
    desc: 'Konektor memungkinkan Cylen memakai alat dan sumber data eksternal.',
    search: 'Cari konektor...', clear: 'Hapus',
    empty: 'Konektor tidak ditemukan', emptyHint: 'Coba kata kunci lain.',
    connectedSection: 'Tersambung', availableSection: 'Tersedia', soonSection: 'Segera hadir',
    connecting: 'Membuka autentikasi {name}...',
    failed: 'Gagal menghubungkan {name}. Coba lagi.',
    soon: '{name} segera hadir.',
    connect: 'Hubungkan', connected: 'Terhubung', opening: 'Membuka...', soonTag: 'Segera',
    disconnect: 'Putuskan sambungan', disconnecting: 'Memutuskan...',
    disconnected: '{name} diputus.', disconnectFailed: 'Gagal memutuskan {name}. Coba lagi.',
    confirmDisconnect: 'Putuskan {name}? Cylen tidak akan bisa lagi memakai akun ini sampai kamu menghubungkannya lagi.',
    detailsTitle: 'Butiran', statusLabel: 'Status', statusOn: 'Terhubung',
    approvalLabel: 'Persetujuan', approvalValue: 'Aksi yang mengubah data selalu meminta persetujuanmu dulu.',
    toolsTitle: 'Aksi yang bisa dilakukan', seeAll: 'Lihat semua', showLess: 'Ringkas', needsApproval: 'butuh persetujuan',
    successTitle: '{name} tersambung', successDesc: 'Sekarang Cylen bisa memakainya saat kamu mengobrol.',
    startChat: 'Mulai mengobrol', moreApps: 'Sambung lebih banyak aplikasi',
    connectedOk: '{name} tersambung.',
    d_gmail: 'Baca email, buat draft, dan kirim email atas persetujuanmu.',
    d_gdrive: 'Cari file dan lihat daftar file terbaru di Google Drive-mu.',
    d_github: 'Lihat repository, issue, dan pull request, serta buat issue baru.',
    d_soon: 'Segera hadir.',
    t_GMAIL_FETCH_EMAILS: 'Baca email', t_GMAIL_CREATE_EMAIL_DRAFT: 'Buat draft email', t_GMAIL_SEND_EMAIL: 'Kirim email',
    t_GITHUB_GET_A_REPOSITORY: 'Info repository', t_GITHUB_LIST_REPOSITORY_ISSUES: 'Daftar issue',
    t_GITHUB_LIST_PULL_REQUESTS: 'Daftar pull request', t_GITHUB_CREATE_AN_ISSUE: 'Buat issue',
    t_GOOGLEDRIVE_FIND_FILE: 'Cari file', t_GOOGLEDRIVE_LIST_FILES: 'Daftar file terbaru',
  },
  en: {
    title: 'Connectors', back: 'Back', close: 'Close',
    desc: 'Connectors let Cylen use external tools and data sources.',
    search: 'Search connectors...', clear: 'Clear',
    empty: 'No connectors found', emptyHint: 'Try a different keyword.',
    connectedSection: 'Connected', availableSection: 'Available', soonSection: 'Coming soon',
    connecting: 'Opening {name} authentication...',
    failed: 'Could not connect {name}. Try again.',
    soon: '{name} is coming soon.',
    connect: 'Connect', connected: 'Connected', opening: 'Opening...', soonTag: 'Soon',
    disconnect: 'Disconnect', disconnecting: 'Disconnecting...',
    disconnected: '{name} disconnected.', disconnectFailed: 'Could not disconnect {name}. Try again.',
    confirmDisconnect: 'Disconnect {name}? Cylen will no longer be able to use this account until you connect it again.',
    detailsTitle: 'Details', statusLabel: 'Status', statusOn: 'Connected',
    approvalLabel: 'Approval', approvalValue: 'Actions that change data always ask for your approval first.',
    toolsTitle: 'What it can do', seeAll: 'See all', showLess: 'Show less', needsApproval: 'needs approval',
    successTitle: '{name} connected', successDesc: 'Cylen can now use it while you chat.',
    startChat: 'Start chatting', moreApps: 'Connect more apps',
    connectedOk: '{name} connected.',
    d_gmail: 'Read emails, create drafts, and send emails with your approval.',
    d_gdrive: 'Find files and list the latest files in your Google Drive.',
    d_github: 'View repositories, issues, and pull requests, and create new issues.',
    d_soon: 'Coming soon.',
    t_GMAIL_FETCH_EMAILS: 'Read emails', t_GMAIL_CREATE_EMAIL_DRAFT: 'Create email draft', t_GMAIL_SEND_EMAIL: 'Send email',
    t_GITHUB_GET_A_REPOSITORY: 'Repository info', t_GITHUB_LIST_REPOSITORY_ISSUES: 'List issues',
    t_GITHUB_LIST_PULL_REQUESTS: 'List pull requests', t_GITHUB_CREATE_AN_ISSUE: 'Create issue',
    t_GOOGLEDRIVE_FIND_FILE: 'Find files', t_GOOGLEDRIVE_LIST_FILES: 'List recent files',
  },
};

// Daftar = satu blok terpotong-potong (sama persis dengan NavBlock di ProfilePage).
const ROW_BASE =
  'w-full flex items-center gap-4 bg-[var(--sf)] px-5 py-4 text-left text-[var(--text)] transition-[transform,background-color] active:scale-[0.985] active:bg-[var(--ib)]';
const blockRadius = (i: number, n: number) =>
  n === 1 ? 'rounded-[28px]'
  : i === 0 ? 'rounded-t-[28px] rounded-b-[6px]'
  : i === n - 1 ? 'rounded-t-[6px] rounded-b-[28px]'
  : 'rounded-[6px]';

// Ubah status per toolkit (dari server / penyimpanan) jadi status per id konektor
const toIdMap = (s: Record<string, boolean> | null | undefined): Record<string, boolean> => {
  const next: Record<string, boolean> = {};
  if (s) ALL.forEach((c) => { if (c.toolkit && s[c.toolkit]) next[c.id] = true; });
  return next;
};

type ViewState = { kind: 'list' } | { kind: 'detail'; id: string } | { kind: 'success'; id: string };
const TOOLS_PREVIEW = 6;

export const IntegrationPage = ({ onBack, showToast, onOpenChat }: {
  onBack: () => void;
  showToast: (msg: string) => void;
  onOpenChat?: () => void;
}) => {
  const tx = usePageText('integrations', PAGE_TEXT);
  const fill = (t: string, name: string) => t.split('{name}').join(name);

  const [view, setView] = useState<ViewState>({ kind: 'list' });
  const [query, setQuery] = useState('');
  // Status asli dari server (Composio), menurut id konektor
  // Mulai dari status terakhir yang tersimpan, jadi langsung benar saat halaman dibuka (nggak kedip).
  const [connected, setConnected] = useState<Record<string, boolean>>(() => toIdMap(agentStatusSnapshot()));
  // ready = status sudah diketahui (dari penyimpanan atau dari server). Sebelum itu daftar belum ditampilkan.
  const [ready, setReady] = useState<boolean>(() => agentStatusSnapshot() !== null);
  // Konektor yang lagi dibuka halaman loginnya / lagi diputus
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAllTools, setShowAllTools] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const s = await agentStatus();
      setConnected(toIdMap(s));
    } catch { /* diam: kalau gagal, tetap pakai status yang ada */ }
    setReady(true);
  }, []);

  // Saat halaman dibuka: kalau baru balik dari login app, tampilkan layar sukses; lalu cek status terbaru.
  useEffect(() => {
    const flash = peekAgentFlash();
    if (flash) {
      clearAgentFlash();
      const c = flash.toolkit ? ALL.find((x) => x.toolkit === flash.toolkit) : undefined;
      if (flash.type === 'success' && c) {
        setConnected((p) => ({ ...p, [c.id]: true }));
        setView({ kind: 'success', id: c.id });
      } else if (flash.type === 'success') {
        showToast(fill(tx.connectedOk, 'App'));
      } else {
        showToast(fill(tx.failed, c?.name || 'App'));
      }
    }
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTap = async (c: Connector) => {
    if (!c.toolkit) { showToast(fill(tx.soon, c.name)); return; }
    if (connected[c.id]) { setShowAllTools(false); setView({ kind: 'detail', id: c.id }); return; }
    if (busyId) return;
    setBusyId(c.id);
    showToast(fill(tx.connecting, c.name));
    try {
      await agentConnect(c.toolkit); // pindah ke halaman login GitHub / Google
      window.setTimeout(() => setBusyId(null), 6000);
    } catch {
      setBusyId(null);
      showToast(fill(tx.failed, c.name));
    }
  };

  const handleDisconnect = async (c: Connector) => {
    if (!c.toolkit || busyId) return;
    if (!window.confirm(fill(tx.confirmDisconnect, c.name))) return;
    setBusyId(c.id);
    try {
      await agentDisconnect(c.toolkit);
      setConnected((p) => { const n = { ...p }; delete n[c.id]; return n; });
      showToast(fill(tx.disconnected, c.name));
      setView({ kind: 'list' });
    } catch {
      showToast(fill(tx.disconnectFailed, c.name));
    } finally {
      setBusyId(null);
    }
  };

  const goBack = () => {
    if (view.kind === 'list') onBack();
    else { setShowAllTools(false); setView({ kind: 'list' }); }
  };

  // ───────── LAYAR SUKSES (seperti "GitHub bersambung") ─────────
  if (view.kind === 'success') {
    const c = ALL.find((x) => x.id === view.id)!;
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)]">
        <div className="flex justify-end px-4 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
          <button
            onClick={() => setView({ kind: 'list' })}
            aria-label={tx.close}
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors"
          >
            <X size={26} />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-[108px] h-[108px] rounded-[30px] bg-[var(--sf)] flex items-center justify-center text-[var(--text)]">
            <c.Icon size={60} />
          </div>
          <h2 className="mt-6 text-[26px] font-semibold tracking-tight text-[var(--text)]">{fill(tx.successTitle, c.name)}</h2>
          <p className="mt-2 text-[17px] leading-snug text-[var(--mu)] max-w-sm">{tx.successDesc}</p>
        </div>
        <div className="px-4 flex flex-col gap-3 flex-shrink-0" style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom, 0px))' }}>
          <button
            onClick={() => (onOpenChat ? onOpenChat() : onBack())}
            className="w-full h-[56px] rounded-full bg-[var(--ac)] text-[var(--at)] text-[17px] font-semibold active:scale-[0.985] transition-transform"
          >
            {tx.startChat}
          </button>
          <button
            onClick={() => setView({ kind: 'list' })}
            className="w-full h-[56px] rounded-full bg-[var(--sf)] text-[var(--text)] text-[17px] font-semibold active:bg-[var(--ib)] transition-colors"
          >
            {tx.moreApps}
          </button>
        </div>
      </div>
    );
  }

  // ───────── HALAMAN DETAIL (seperti halaman "GitHub" di Grok) ─────────
  if (view.kind === 'detail') {
    const c = ALL.find((x) => x.id === view.id)!;
    const tools = c.toolkit ? agentToolsFor(c.toolkit) : [];
    const shown = showAllTools ? tools : tools.slice(0, TOOLS_PREVIEW);
    const busy = busyId === c.id;
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)]">
        <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
          <button
            onClick={goBack}
            aria-label={tx.back}
            className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors"
          >
            <ArrowLeft size={26} strokeWidth={2} />
          </button>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{c.name}</h1>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
          <div className="max-w-2xl mx-auto pb-10">
            <div className="px-4 pt-2 flex flex-col items-center text-center">
              <div className="w-24 h-24 rounded-full bg-[var(--sf)] flex items-center justify-center text-[var(--text)]">
                <c.Icon size={52} />
              </div>
              <h2 className="mt-4 text-[24px] font-semibold tracking-tight text-[var(--text)]">{c.name}</h2>
              <p className="mt-2 text-[16px] leading-snug text-[var(--mu)] max-w-md">{tx['d_' + c.id] || tx.d_soon}</p>
              <button
                onClick={() => handleDisconnect(c)}
                disabled={busy}
                className="mt-6 w-full max-w-md h-[54px] rounded-full bg-[var(--ac)] text-[var(--at)] text-[17px] font-semibold active:scale-[0.985] transition-transform disabled:opacity-60"
              >
                {busy ? tx.disconnecting : tx.disconnect}
              </button>
            </div>

            <div className="mx-3 mt-8">
              <div className="px-3 mb-2 text-[16px] font-medium text-[var(--mu)]">{tx.detailsTitle}</div>
              <div className="rounded-[28px] bg-[var(--sf)] px-5 py-4 flex flex-col gap-4">
                <div>
                  <div className="text-[14px] text-[var(--mu)]">{tx.statusLabel}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[17px] font-medium text-[var(--text)]">
                    <Check size={17} strokeWidth={2.5} />
                    {tx.statusOn}
                  </div>
                </div>
                <div>
                  <div className="text-[14px] text-[var(--mu)]">{tx.approvalLabel}</div>
                  <div className="mt-0.5 text-[16px] leading-snug text-[var(--text)]">{tx.approvalValue}</div>
                </div>
              </div>
            </div>

            {tools.length > 0 && (
              <div className="mx-3 mt-8">
                <div className="px-3 mb-3 text-[16px] font-medium text-[var(--mu)]">{tx.toolsTitle}</div>
                <div className="flex flex-wrap gap-2.5 px-1">
                  {shown.map((t) => (
                    <span key={t.name} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sf)] px-4 py-2.5 text-[15px] font-medium text-[var(--text)]">
                      {tx['t_' + t.name] || t.label}
                      {t.risky && (
                        <span className="inline-flex items-center gap-1 text-[12.5px] font-normal text-[var(--mu)]">
                          <Lock size={12} />
                          {tx.needsApproval}
                        </span>
                      )}
                    </span>
                  ))}
                  {tools.length > TOOLS_PREVIEW && (
                    <button
                      onClick={() => setShowAllTools((v) => !v)}
                      className="rounded-full bg-[var(--sf)] px-4 py-2.5 text-[15px] font-medium text-[var(--mu)] active:bg-[var(--ib)] transition-colors"
                    >
                      {showAllTools ? tx.showLess : tx.seeAll}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ───────── DAFTAR KONEKTOR (dipisah: Tersambung / Tersedia / Segera hadir) ─────────
  const q = query.trim().toLowerCase();
  const match = (c: Connector) => !q || c.name.toLowerCase().includes(q);
  const sections = (!ready ? [] : [
    { key: 'connectedSection', items: ALL.filter((c) => c.toolkit && connected[c.id] && match(c)) },
    { key: 'availableSection', items: ALL.filter((c) => c.toolkit && !connected[c.id] && match(c)) },
    { key: 'soonSection', items: ALL.filter((c) => !c.toolkit && match(c)) },
  ]).filter((s) => s.items.length > 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)]">
      <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
        <button
          onClick={goBack}
          aria-label={tx.back}
          className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors"
        >
          <ArrowLeft size={26} strokeWidth={2} />
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{tx.title}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
        <div className="max-w-2xl mx-auto pt-1 pb-10">
          <p className="px-4 text-[16px] leading-snug text-[var(--mu)]">{tx.desc}</p>

          <div className="mx-3 mt-4 h-[52px] rounded-full bg-[var(--sf)] focus-within:bg-[var(--ib)] transition-colors flex items-center gap-3 pl-4 pr-2">
            <Search size={20} className="text-[var(--mu)] flex-shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tx.search}
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="flex-1 min-w-0 bg-transparent outline-none text-[16px] text-[var(--text)] placeholder:text-[var(--mu)]"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label={tx.clear}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--mu)] active:bg-[var(--ib)] transition-colors flex-shrink-0"
              >
                <X size={18} />
              </button>
            )}
          </div>

          {sections.map((section) => (
            <div key={section.key}>
              <div className="px-6 mt-6 mb-2 text-[16px] font-medium text-[var(--mu)]">{tx[section.key]}</div>
              <div className="mx-3 flex flex-col gap-[2px]">
                {section.items.map((c, i) => {
                  const on = !!connected[c.id];
                  const busy = busyId === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => handleTap(c)}
                      className={cn(ROW_BASE, blockRadius(i, section.items.length), !c.toolkit && 'opacity-60')}
                    >
                      <div className="w-8 h-8 flex items-center justify-center flex-shrink-0 text-[var(--text)]">
                        <c.Icon size={28} />
                      </div>
                      <span className="flex-1 min-w-0 text-[18px] font-medium truncate">{c.name}</span>
                      {on ? (
                        <span className="flex items-center gap-1.5 text-[15px] font-medium text-[var(--text)] flex-shrink-0">
                          <Check size={16} strokeWidth={2.5} />
                          {tx.connected}
                          <ChevronRight size={18} className="text-[var(--mu)] -mr-1" />
                        </span>
                      ) : (
                        <span className="text-[15px] font-medium text-[var(--mu)] flex-shrink-0">
                          {busy ? tx.opening : c.toolkit ? tx.connect : tx.soonTag}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {ready && sections.length === 0 && (
            <div className="px-6 pt-20 flex flex-col items-center text-center gap-1">
              <span className="text-[18px] font-medium text-[var(--text)]">{tx.empty}</span>
              <span className="text-[15px] text-[var(--mu)]">{tx.emptyHint}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
