import React, { useEffect, useMemo, useState } from 'react';
import { X, MessageSquare, Library, Brain, Check, FileText } from 'lucide-react';
import { doc, getDoc, getDocs, collection, setDoc, increment } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { cn } from '../lib/utils';
import { usePageText } from '../lib/i18n';
import { useSubscription } from '../hooks/useSubscription';

interface StoragePageProps {
  onBack?: () => void;
  onUpgradeClick?: () => void;
  chatSessions?: any[];
  savedItems?: any[];
  memoryItems?: any[];
}

// ── BATAS PENYIMPANAN PER PAKET (dalam MB). Ubah angka di sini sesuai kebijakan Cylen. ──
const PLAN_LIMITS: { id: string; name: string; mb: number }[] = [
  { id: 'free', name: 'Free', mb: 100 },
  { id: 'lite', name: 'Lite', mb: 1024 },
  { id: 'plus', name: 'Plus', mb: 5 * 1024 },
  { id: 'pro', name: 'Pro', mb: 20 * 1024 },
];

const TEXT: Record<string, Record<string, string>> = {
  id: {
    title: 'Penyimpanan', close: 'Tutup',
    usedOf: '{u} dari {t} telah digunakan', plan: 'Paket {p}',
    almostFull: 'Penyimpanan hampir penuh', full: 'Penyimpanan Anda penuh',
    breakdown: 'Rincian', chats: 'Obrolan', library: 'Perpustakaan', memory: 'Memori', docs: 'Dokumen & foto',
    plans: 'Kapasitas tiap paket', current: 'Paket kamu',
    upgrade: 'Tingkatkan paket', note: 'Angka berupa perkiraan dari data yang tersimpan di akunmu.',
  },
  en: {
    title: 'Storage', close: 'Close',
    usedOf: '{u} of {t} used', plan: '{p} plan',
    almostFull: 'Storage almost full', full: 'Your storage is full',
    breakdown: 'Breakdown', chats: 'Chats', library: 'Library', memory: 'Memory', docs: 'Documents & photos',
    plans: 'Capacity per plan', current: 'Your plan',
    upgrade: 'Upgrade plan', note: 'Figures are estimates based on the data saved in your account.',
  },
};

const sizeOf = (v: any): number => {
  try { return new Blob([JSON.stringify(v ?? null)]).size; } catch { return 0; }
};
const fmt = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
};
const fmtMB = (mb: number) => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`);

export const StoragePage: React.FC<StoragePageProps> = ({ onBack, onUpgradeClick, chatSessions = [], savedItems = [], memoryItems = [] }) => {
  const sub = useSubscription();
  const tx = usePageText('storage', TEXT);

  // foto & gambar dokumen disimpan di Firestore; totalnya dicatat di dokumen profil users/{uid}/profile/data (docImgBytes)
  const [docBytes, setDocBytes] = useState(0);
  useEffect(() => {
    const uid = auth?.currentUser?.uid;
    if (!uid) return;
    (async () => {
      const idx = doc(db, 'users', uid, 'profile', 'data');
      const s = await getDoc(idx);
      const cur = (s.data() as any)?.docImgBytes;
      if (typeof cur === 'number') { setDocBytes(Math.max(0, cur)); return; }
      // sekali saja: hitung foto & gambar dokumen yang sudah tersimpan sebelum pencatatan ada, lalu catat totalnya
      const all = await getDocs(collection(db, 'users', uid, 'chats', 'docimg', 'files'));
      let bytes = 0, count = 0;
      all.forEach(d => { const x: any = d.data(); bytes += String(x?.data || '').length; if (Number(x?.i) === 0) count++; });
      await setDoc(idx, { docImgBytes: increment(bytes), docImgCount: increment(count) }, { merge: true }).catch(() => { /* gagal catat: tampil saja */ });
      setDocBytes(bytes);
    })().catch(() => { /* gagal baca: tampil 0 */ });
  }, []);

  const planId = sub.isActive && PLAN_LIMITS.some(p => p.id === sub.plan) ? sub.plan : 'free';
  const plan = PLAN_LIMITS.find(p => p.id === planId)!;
  const limit = plan.mb * 1024 * 1024;

  const parts = useMemo(() => {
    const chats = sizeOf(chatSessions);
    const lib = sizeOf(savedItems);
    const mem = sizeOf(memoryItems);
    const docs = docBytes;
    return { chats, lib, mem, docs, total: chats + lib + mem + docs };
  }, [chatSessions, savedItems, memoryItems, docBytes]);

  const pct = Math.min(100, (parts.total / limit) * 100);
  const w = (n: number) => `${Math.min(100, (n / limit) * 100)}%`;
  const status = pct >= 100 ? tx.full : pct >= 85 ? tx.almostFull : '';

  const rows = [
    { key: 'chats', icon: <MessageSquare size={22} />, label: tx.chats, bytes: parts.chats, op: 1 },
    { key: 'library', icon: <Library size={22} />, label: tx.library, bytes: parts.lib, op: 0.6 },
    { key: 'memory', icon: <Brain size={22} />, label: tx.memory, bytes: parts.mem, op: 0.3 },
    { key: 'docs', icon: <FileText size={22} />, label: tx.docs, bytes: parts.docs, op: 0.15 },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg)] relative z-50">
      <header className="flex items-center gap-4 px-4 pb-3 flex-shrink-0" style={{ paddingTop: 'max(16px, env(safe-area-inset-top, 0px))' }}>
        <button onClick={onBack} aria-label={tx.close} className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center text-[var(--text)] active:bg-[var(--ib)] transition-colors">
          <X size={26} strokeWidth={2} />
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)]">{tx.title}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
        <div className="max-w-2xl mx-auto px-3 pt-2 pb-10">
          {/* Kartu utama */}
          <div className="rounded-[28px] bg-[var(--sf)] p-5">
            <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--mu)]">{tx.plan.split('{p}').join(plan.name)}</div>
            <div className="text-[20px] font-semibold text-[var(--text)] mt-1">
              {tx.usedOf.split('{u}').join(fmt(parts.total)).split('{t}').join(fmtMB(plan.mb))}
            </div>
            {status && <div className="text-[14px] text-red-500 mt-0.5">{status}</div>}
            <div className="mt-4 h-3 w-full rounded-full bg-[var(--ib)] overflow-hidden flex">
              {rows.map(r => (
                <div key={r.key} style={{ width: w(r.bytes), backgroundColor: 'var(--text)', opacity: r.op }} />
              ))}
            </div>
            <div className="mt-2 text-[12px] text-[var(--mu)]">{pct.toFixed(pct < 10 ? 1 : 0)}%</div>
          </div>

          {/* Rincian */}
          <div className="px-3 mt-7 mb-2 text-[16px] font-medium text-[var(--mu)]">{tx.breakdown}</div>
          <div className="flex flex-col gap-[2px]">
            {rows.map((r, i) => (
              <div key={r.key} className={cn('flex items-center gap-4 bg-[var(--sf)] px-5 py-4',
                i === 0 ? 'rounded-t-[28px] rounded-b-[6px]' : i === rows.length - 1 ? 'rounded-t-[6px] rounded-b-[28px]' : 'rounded-[6px]')}>
                <div className="w-6 flex justify-center flex-shrink-0 text-[var(--text)] opacity-90">{r.icon}</div>
                <span className="flex-1 text-[18px] font-medium text-[var(--text)]">{r.label}</span>
                <span className="text-[16px] text-[var(--mu)]">{fmt(r.bytes)}</span>
              </div>
            ))}
          </div>

          {/* Kapasitas tiap paket */}
          <div className="px-3 mt-7 mb-2 text-[16px] font-medium text-[var(--mu)]">{tx.plans}</div>
          <div className="flex flex-col gap-[2px]">
            {PLAN_LIMITS.map((p, i) => {
              const active = p.id === planId;
              return (
                <div key={p.id} className={cn('flex items-center gap-4 bg-[var(--sf)] px-5 py-4',
                  i === 0 ? 'rounded-t-[28px] rounded-b-[6px]' : i === PLAN_LIMITS.length - 1 ? 'rounded-t-[6px] rounded-b-[28px]' : 'rounded-[6px]',
                  active && 'ring-1 ring-[var(--text)]/40')}>
                  <div className="w-6 flex justify-center flex-shrink-0">{active && <Check size={22} className="text-[var(--text)]" />}</div>
                  <div className="flex-1 min-w-0 flex flex-col">
                    <span className="text-[18px] font-medium text-[var(--text)]">{p.name}</span>
                    {active && <span className="text-[14px] text-[var(--mu)]">{tx.current}</span>}
                  </div>
                  <span className="text-[16px] text-[var(--mu)]">{fmtMB(p.mb)}</span>
                </div>
              );
            })}
          </div>

          {planId !== 'pro' && (
            <button onClick={onUpgradeClick} className="mt-5 w-full py-4 rounded-full bg-[var(--text)] text-[var(--bg)] text-[16px] font-bold active:scale-[0.985] transition-transform">
              {tx.upgrade}
            </button>
          )}
          <p className="mt-4 px-3 text-[12px] text-[var(--mu)] text-center">{tx.note}</p>
        </div>
      </div>
    </div>
  );
};
