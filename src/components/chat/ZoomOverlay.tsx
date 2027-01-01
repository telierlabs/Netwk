import { createPortal } from 'react-dom';
import { speechLang } from '../../lib/speechLang';
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import {
  X, Mic, MicOff, Video, VideoOff, PhoneOff, Maximize2, MessageSquare, UserPlus, Users,
  Search, FileText, Trash2, Link2, Check, Loader2, ArrowLeft, VolumeX, Volume2, ChevronDown, Smile,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { usePageText, useT } from '../../lib/i18n';
import { BUBBLE_NS, BUBBLE_TEXT, fillB } from '../../lib/bubbleText';
import { CALLUI_NS, CALLUI_TEXT, fill } from '../../lib/callUiText';
import { GroupParticipant, Message } from '../../types';
import { GroupChatBubble } from './GroupChatBubble';
import { GroupChatInput } from './GroupChatInput';
import { usePublicProfiles } from '../../hooks/usePublicProfiles';
import { collection, addDoc, query, where, onSnapshot, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { speakAI, stopAI } from '../../lib/aiVoice';
import { aiVoiceIndex } from '../../lib/voices';

/**
 * ZoomOverlay — panggilan suara/video grup.
 *
 * Ringan by design (sama seperti lapisan halaman di App.tsx):
 *  - Semua panel (overlay, Tambah anggota, Peserta, Chat) adalah LAPISAN yang selalu terpasang dan naik dari bawah
 *    lewat CSS transform (translate3d) dengan kurva yang sama persis: cubic-bezier(.32,.72,0,1), buka .36s / tutup .3s.
 *  - Tanpa backdrop-blur, tanpa animasi layout, tanpa animasi `height` (gelombang AI pakai transform scaleY).
 *  - Kamera baru dinyalakan setelah animasi buka selesai, supaya tidak berebut dengan transisi.
 *  - Warna 100% pakai variabel tema web (--bg --text --sf --bd --mu --ib --ac --at), jadi ikut Terang/Gelap/For You.
 *  - Semua teks ikut bahasa aplikasi (profile.lang) lewat namespace 'callui' (src/lib/callUiText.ts).
 */

interface ZoomOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  groupName: string;
  /** Peserta panggilan. Elemen pertama dianggap diri sendiri. */
  participants?: GroupParticipant[];
  /** (Opsional) Anggota grup lain yang bisa diundang. Anggota dari `participants` otomatis ikut terdaftar. */
  groupMembers?: GroupParticipant[];
  /** (Opsional) Katalog AI yang bisa ditambahkan. Default: daftar AI yang sama dengan menu "Kelola AI". */
  availableAIs?: GroupParticipant[];
  /** id grup = id dokumen panggilan; dipakai untuk menyambungkan suara/video antar teman */
  groupId?: string;
  /** true = kita masih di panggilan walau layar zoom diperkecil: suara tetap tersambung, kamera dimatikan sementara */
  inCall?: boolean;
  /** Link undangan panggilan. Default: URL halaman saat ini. */
  inviteLink?: string;
  /** Kirim undangan ke teman. Kalau diisi, teman baru masuk saat `participants` memuat dia. Kalau tidak diisi, langsung masuk (lokal). */
  onInviteMember?: (member: GroupParticipant) => void;
  onAddAI?: (ai: GroupParticipant) => void;
  onRemoveParticipant?: (id: string) => void;
  onSendCallMessage?: (text: string, files: File[]) => void;
  /** Foto profil grup (header). */
  groupAvatar?: string | null;
  /** Pesan grup yang NYATA: chat panggilan = chat grup (tersimpan di Firestore). */
  messages?: Message[];
  /** Kirim pesan ke grup (sama dengan kolom ketik di halaman grup). */
  onSendMessage?: (text: string, images?: string[], pdfs?: { data: string; name: string }[]) => void;
  isSending?: boolean;
  thinkingAI?: string | null;
  /** uid kita sendiri. Kita selalu ditaruh paling depan di daftar peserta. */
  selfId?: string;
  /** Kapan panggilan dimulai (ms). Dipakai untuk durasi. */
  startedAt?: number;
  /** Tombol merah "Akhiri panggilan" (keluar dari panggilan). Tombol perkecil tetap memakai onClose. */
  onEnd?: () => void;
  /** Boleh mengeluarkan peserta (admin / yang memulai panggilan). */
  canRemove?: boolean;
  /** Boleh menambah AI baru ke grup (aturan "Pengelolaan AI"). */
  canManageAI?: boolean;
}

// Nama diri sendiri sengaja kosong: tampilannya diisi teks "Anda / You" sesuai bahasa aplikasi (lihat live()).
const ME = { id: 'me', name: '', isAI: false } as GroupParticipant;
const EMPTY: GroupParticipant[] = [];
const EMPTY_MSGS: Message[] = [];
// Katalog AI = daftar yang sama dengan menu "Kelola AI" (bukan data teman).
/* ═══════════ Suara + video antar teman (WebRTC) ═══════════ */
/**
 * Suara + video langsung antar peserta panggilan (WebRTC, tiap pasang peserta tersambung satu-satu).
 *  - Penghubung awal (offer/answer/RTC_ICE) lewat Firestore: groupCalls/{groupId}/signals
 *  - Cari alamat: server STUN publik Google (gratis)
 *  - Server cadangan (TURN) OPSIONAL lewat env: VITE_TURN_URL (boleh banyak, pisah koma), VITE_TURN_USER, VITE_TURN_CRED
 * Yang pegang uid lebih kecil membuat offer, jadi tidak pernah tabrakan.
 */
const RTC_ICE: RTCIceServer[] = (() => {
  const list: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const env: any = (import.meta as any).env || {};
  const url = env.VITE_TURN_URL as string | undefined;
  if (url) {
    list.push({
      urls: url.split(',').map(s => s.trim()).filter(Boolean),
      username: env.VITE_TURN_USER || undefined,
      credential: env.VITE_TURN_CRED || undefined,
    });
  }
  return list;
})();

const RTC_STALE_MS = 60000;      // sinyal lebih tua dari ini diabaikan
const RTC_MAX_RETRY = 3;

interface RtcPeer {
  pc: RTCPeerConnection;
  audio: RTCRtpTransceiver | null;
  video: RTCRtpTransceiver | null;
  ice: RTCIceCandidateInit[];
  tracks: MediaStreamTrack[];
  retries: number;
}

interface RtcOpts {
  groupId?: string;
  selfId?: string;
  peerIds: string[];            // peserta MANUSIA lain yang sedang di panggilan
  active: boolean;
  audioTrack: MediaStreamTrack | null;
  videoTrack: MediaStreamTrack | null;
  /** reaksi / angkat tangan dari teman (lewat jalur sinyal yang sama) */
  onReact?: (from: string, data: any) => void;
}

export function useCallRtc({ groupId, selfId, peerIds, active, audioTrack, videoTrack, onReact }: RtcOpts) {
  const onReactRef = useRef(onReact);
  onReactRef.current = onReact;
  const [remote, setRemote] = useState<Record<string, MediaStream>>({});
  const [videoOn, setVideoOn] = useState<Record<string, boolean>>({});
  const tracksRef = useRef<{ a: MediaStreamTrack | null; v: MediaStreamTrack | null }>({ a: audioTrack, v: videoTrack });
  const apiRef = useRef<{ sync: (ids: string[]) => void; pushTracks: () => void; broadcast: (type: string, payload: unknown) => void } | null>(null);
  const peerKey = peerIds.join('|');

  // ── sambungan + pendengar sinyal ──
  useEffect(() => {
    apiRef.current = null;
    if (!active || !groupId || !selfId || typeof RTCPeerConnection === 'undefined') return;

    const t0 = Date.now();
    let dead = false;
    let chain: Promise<unknown> = Promise.resolve();
    const col = collection(db, 'groupCalls', groupId, 'signals');
    const peers = new Map<string, RtcPeer>();
    const early = new Map<string, RTCIceCandidateInit[]>();
    let wanted = new Set<string>();

    const send = (to: string, type: string, payload: unknown) =>
      addDoc(col, { from: selfId, to, type, payload: JSON.stringify(payload), at: Date.now() }).catch(() => {});

    const setStream = (uid: string, s: MediaStream | null) =>
      setRemote(prev => {
        if (!s) { if (!(uid in prev)) return prev; const n = { ...prev }; delete n[uid]; return n; }
        return prev[uid] === s ? prev : { ...prev, [uid]: s };
      });

    const sendMedia = (uid: string) => {
      const v = tracksRef.current.v;
      send(uid, 'media', { video: !!v && v.readyState === 'live' });
    };

    const close = (uid: string) => {
      const p = peers.get(uid);
      if (!p) return;
      peers.delete(uid);
      p.pc.onicecandidate = null; p.pc.ontrack = null; p.pc.onconnectionstatechange = null;
      try { p.pc.close(); } catch { /* abaikan */ }
    };

    // Pihak yang MENJAWAB tidak membuat transceiver sendiri: ia memakai yang lahir dari offer (kalau tidak, suara/gambarnya tidak ikut terkirim)
    const build = (uid: string, answerer = false): RtcPeer => {
      const pc = new RTCPeerConnection({ iceServers: RTC_ICE });
      const audio = answerer ? null : pc.addTransceiver('audio', { direction: 'sendrecv' });
      const video = answerer ? null : pc.addTransceiver('video', { direction: 'sendrecv' });
      audio?.sender.replaceTrack(tracksRef.current.a).catch(() => {});
      video?.sender.replaceTrack(tracksRef.current.v).catch(() => {});
      const peer: RtcPeer = { pc, audio, video, ice: [], tracks: [], retries: 0 };
      pc.onicecandidate = e => { if (e.candidate) send(uid, 'ice', e.candidate.toJSON()); };
      pc.ontrack = e => {
        if (!peer.tracks.includes(e.track)) peer.tracks = [...peer.tracks, e.track];
        setStream(uid, new MediaStream(peer.tracks));
      };
      pc.onconnectionstatechange = () => {
        if (peers.get(uid) !== peer) return;
        if (pc.connectionState === 'connected') { peer.retries = 0; sendMedia(uid); window.setTimeout(() => { if (!dead && peers.get(uid) === peer) sendMedia(uid); }, 1500); window.setTimeout(() => { if (!dead && peers.get(uid) === peer) sendMedia(uid); }, 5000); }
        if (pc.connectionState === 'failed' && !dead && wanted.has(uid) && peer.retries < RTC_MAX_RETRY) {
          const n = peer.retries + 1;
          close(uid); setStream(uid, null);
          window.setTimeout(() => {
            if (dead || !wanted.has(uid) || peers.has(uid)) return;
            ensure(uid, n);
          }, 1500);
        }
      };
      return peer;
    };

    const offer = async (uid: string) => {
      const p = peers.get(uid);
      if (!p) return;
      const o = await p.pc.createOffer();
      await p.pc.setLocalDescription(o);
      send(uid, 'offer', { type: o.type, sdp: o.sdp });
    };

    function ensure(uid: string, retries = 0) {
      if (peers.has(uid)) return;
      const p = build(uid);
      p.retries = retries;
      peers.set(uid, p);
      if (selfId! < uid) offer(uid).catch(() => {});
    }

    const flush = async (p: RtcPeer) => {
      for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
    };

    const handle = async (s: { from: string; type: string; payload: string }) => {
      if (dead) return;
      let data: any = null;
      try { data = JSON.parse(s.payload); } catch { return; }
      if (s.type === 'offer') {
        close(s.from);
        const p = build(s.from, true);
        peers.set(s.from, p);
        p.ice.push(...(early.get(s.from) || [])); early.delete(s.from);
        await p.pc.setRemoteDescription(data);
        for (const t of p.pc.getTransceivers()) {
          const k = t.receiver?.track?.kind;
          if (k === 'audio' && !p.audio) p.audio = t;
          else if (k === 'video' && !p.video) p.video = t;
        }
        for (const t of [p.audio, p.video]) { if (t) { try { t.direction = 'sendrecv'; } catch { /* abaikan */ } } }
        p.audio?.sender.replaceTrack(tracksRef.current.a).catch(() => {});
        p.video?.sender.replaceTrack(tracksRef.current.v).catch(() => {});
        await flush(p);
        const a = await p.pc.createAnswer();
        await p.pc.setLocalDescription(a);
        send(s.from, 'answer', { type: a.type, sdp: a.sdp });
      } else if (s.type === 'answer') {
        const p = peers.get(s.from);
        if (p && p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription(data); await flush(p); }
      } else if (s.type === 'ice') {
        const p = peers.get(s.from);
        if (p && p.pc.remoteDescription) await p.pc.addIceCandidate(data).catch(() => {});
        else if (p) p.ice.push(data);
        else early.set(s.from, [...(early.get(s.from) || []), data]);
      } else if (s.type === 'react') {
        onReactRef.current?.(s.from, data);
      } else if (s.type === 'media') {
        setVideoOn(prev => (prev[s.from] === !!data?.video ? prev : { ...prev, [s.from]: !!data?.video }));
      }
    };

    const unsub = onSnapshot(
      query(col, where('to', '==', selfId)),
      snap => {
        const added = snap.docChanges()
          .filter(c => c.type === 'added')
          .map(c => ({ id: c.doc.id, ...(c.doc.data() as any) }))
          .sort((x, y) => (x.at || 0) - (y.at || 0));
        for (const s of added) {
          deleteDoc(doc(col, s.id)).catch(() => {});
          if ((s.at || 0) < t0 - RTC_STALE_MS) continue;
          chain = chain.then(() => handle(s)).catch(() => {});
        }
      },
      () => { /* tanpa izin / offline: panggilan tetap jalan tanpa suara teman */ }
    );

    apiRef.current = {
      broadcast: (type: string, payload: unknown) => { wanted.forEach(uid => { send(uid, type, payload); }); },
      sync: (ids: string[]) => {
        wanted = new Set(ids.filter(id => id !== selfId));
        wanted.forEach(id => ensure(id));
        Array.from(peers.keys()).forEach(id => {
          if (!wanted.has(id)) {
            close(id); early.delete(id); setStream(id, null);
            setVideoOn(prev => { if (!(id in prev)) return prev; const n = { ...prev }; delete n[id]; return n; });
          }
        });
      },
      pushTracks: () => {
        peers.forEach((p, uid) => {
          p.audio?.sender.replaceTrack(tracksRef.current.a).catch(() => {});
          p.video?.sender.replaceTrack(tracksRef.current.v).catch(() => {});
          sendMedia(uid);
        });
      },
    };
    apiRef.current.sync(peerKey ? peerKey.split('|') : []);

    return () => {
      dead = true;
      unsub();
      Array.from(peers.keys()).forEach(close);
      apiRef.current = null;
      setRemote({});
      setVideoOn({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, groupId, selfId]);

  // ── peserta bertambah / berkurang ──
  useEffect(() => {
    apiRef.current?.sync(peerKey ? peerKey.split('|') : []);
  }, [peerKey, active, groupId, selfId]);

  // ── mikrofon / kamera berubah ──
  useEffect(() => {
    tracksRef.current = { a: audioTrack, v: videoTrack };
    apiRef.current?.pushTracks();
  }, [audioTrack, videoTrack]);

  const broadcast = useCallback((type: string, payload: unknown) => apiRef.current?.broadcast(type, payload), []);
  return { remote, videoOn, broadcast };
}


// Di HP, mikrofon tidak bisa dipakai bersamaan untuk suara ke teman dan pengenalan suara ke AI.
// Jadi kalau ada teman di panggilan, bicara ke AI lewat suara hanya di perangkat bukan-layar-sentuh; di HP AI dipanggil lewat chat (@nama).
const SR_WITH_PEERS = typeof navigator !== 'undefined' && (!(navigator.maxTouchPoints > 0) || (() => { try { return localStorage.getItem('cy_sr_peers') === '1'; } catch { return false; } })());

/** Suara + gambar teman. Kamera teman mati → tampil foto profil. */
const HumanMedia: React.FC<{ stream?: MediaStream | null; videoOn?: boolean; muted: boolean; fallback: React.ReactNode }> = ({ stream, videoOn, muted, fallback }) => {
  const aRef = useRef<HTMLAudioElement>(null);
  const vRef = useRef<HTMLVideoElement>(null);
  const hasVideo = !!videoOn && !!stream && stream.getVideoTracks().length > 0;
  useEffect(() => {
    const el = aRef.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) el.srcObject = stream || null;
    if (stream) el.play().catch(() => {});
  }, [stream]);
  useEffect(() => {
    const el = vRef.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) el.srcObject = stream || null;
    el.play().catch(() => {});
  }, [stream, hasVideo]);
  return (
    <>
      {stream && <audio ref={aRef} autoPlay muted={muted} />}
      {hasVideo
        ? <video ref={vRef} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        : fallback}
    </>
  );
};

const AI_CATALOG = [
  { id: 'chatgpt', name: 'ChatGPT', isAI: true, model: 'GPT-4o' },
  { id: 'gemini', name: 'Gemini', isAI: true, model: 'Gemini 2.5 Flash' },
  { id: 'claude', name: 'Claude', isAI: true, model: 'Claude Sonnet 4' },
  { id: 'deepseek', name: 'DeepSeek', isAI: true, model: 'DeepSeek V3' },
  { id: 'meta', name: 'Meta AI', isAI: true, model: 'Meta AI' },
] as unknown as GroupParticipant[];

// ── CSS lapisan: kurva & durasi disamakan dengan PAGE_LAYER_CSS di App.tsx ──
const ZL_CSS = `
.zl-layer,.zl-sub{display:flex;flex-direction:column;background:var(--bg);color:var(--text);transform:translate3d(0,100%,0);visibility:hidden;pointer-events:none;will-change:transform;backface-visibility:hidden;transition:transform .3s cubic-bezier(.32,.72,0,1),visibility 0s linear .3s}
.zl-layer{position:fixed;inset:0;z-index:9999;overflow:clip}
.zl-sub{position:absolute;inset:0;z-index:60;overflow:clip}
.zl-layer[data-open="false"] .zl-sub{visibility:hidden!important;pointer-events:none!important}
.zl-layer[data-open="true"],.zl-sub[data-open="true"]{transform:translate3d(0,0,0);visibility:visible;pointer-events:auto;transition:transform .36s cubic-bezier(.32,.72,0,1),visibility 0s}
@keyframes zl-bar{0%,100%{transform:scaleY(.3)}25%{transform:scaleY(1)}50%{transform:scaleY(.45)}75%{transform:scaleY(.8)}}
.zl-bar{height:100%;transform-origin:center;will-change:transform;animation:zl-bar 1.2s ease-in-out infinite}
.zl-bar[data-paused="true"]{animation:none;transform:scaleY(.3)}
.zl-layer[data-open="false"] .zl-bar{animation:none}
@keyframes zl-in{from{opacity:0;transform:translate3d(0,6px,0)}to{opacity:1;transform:none}}
.zl-in{animation:zl-in .25s ease-out both}
@keyframes zl-react{0%{opacity:0;transform:scale(.4)}14%{opacity:1;transform:scale(1.15)}24%{transform:scale(1)}80%{opacity:1;transform:translate3d(0,0,0)}100%{opacity:0;transform:translate3d(0,-8px,0)}}
.zl-react{animation:zl-react 2.4s ease-out both}
@keyframes zl-dot{0%,100%{opacity:1}50%{opacity:.35}}
.zl-dot{animation:zl-dot 2s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.zl-layer,.zl-sub{transition-duration:.01s!important}.zl-bar,.zl-in,.zl-dot,.zl-react{animation:none!important}}
`;

/** Pilihan mic/kamera yang hidup di luar komponen, dikaitkan dengan satu panggilan (lewat startedAt). */
const callPrefs = { key: -1 as number, mic: false, cam: false };
function syncCallPrefs(startedAt?: number): boolean {
  const k = startedAt ?? 0;
  if (callPrefs.key === k) return false;
  // data panggilan baru tiba (0 → waktu mulai): ini panggilan yang sama dengan yang baru dibuka, pilihan user jangan dihapus
  if (callPrefs.key === 0 && k > 0) { callPrefs.key = k; return false; }
  callPrefs.key = k; callPrefs.mic = false; callPrefs.cam = false;
  return true;
}

export const ZL_REACTS = ['😭', '😂', '👍', '❤️', '🎉', '🔥'];

// Ukuran & gaya pil: disamakan dengan LiveVoiceMode (personal)
const ZL_PILL = 'relative flex-1 h-[54px] rounded-full border flex items-center justify-center transition-all active:scale-95 [-webkit-tap-highlight-color:transparent]';
const ZL_PILL_OFF = 'bg-[var(--sf)] border-[var(--bd)] text-[var(--mu)]';
const ZL_PILL_ON = 'bg-[var(--ac)] border-transparent text-[var(--at)]';
// Mati (mic / kamera): bingkai tebal warna tema, tanpa merah
const ZL_PILL_MUTED = 'bg-[var(--sf)] border-[var(--text)] text-[var(--text)]';

const MAX_FILES = 5;
const MAX_TEXTAREA_HEIGHT = 160; // sama dengan ChatInput.tsx
type AttachKind = 'image' | 'video' | 'pdf' | 'text';
interface Attachment { name: string; size: number; url: string; kind: AttachKind }
interface DraftAttachment extends Attachment { id: string; file: File }
interface CallMessage { id: string; from: string; text: string; files: Attachment[]; mine: boolean }
type Page = 'add' | 'people' | 'chat' | null;
type AddTab = 'friends' | 'ai';

const kindOf = (f: File): AttachKind =>
  f.type === 'application/pdf' ? 'pdf' : f.type.startsWith('video') ? 'video' : f.type.startsWith('image') ? 'image' : 'text';
const canUseNativeCapture = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
const formatSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

const sameP = (a: GroupParticipant, b: GroupParticipant) =>
  a.id === b.id || (!!a.isAI && !!b.isAI && a.name.trim().toLowerCase() === b.name.trim().toLowerCase());
const dedupe = (list: GroupParticipant[]) => {
  const out: GroupParticipant[] = [];
  for (const p of list) if (!out.some(x => sameP(x, p))) out.push(p);
  return out;
};

// ── Ikon + popup lampiran: disalin dari ChatInput.tsx ──
const IconPaperclip = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: 'rotate(-45deg)' }}>
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
  </svg>
);
const IconMic = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0014 0" /><line x1="12" y1="19" x2="12" y2="22" />
  </svg>
);
const IconArrowUp = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);
const IconFile = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14 2 14 8 20 8" />
  </svg>
);
const IconGallery = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />
  </svg>
);
const IconCamera = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" /><circle cx="12" cy="13" r="4" />
  </svg>
);

const POPUP_ROW =
  'relative w-full flex items-center gap-3 px-3 py-[11px] rounded-[16px] text-[14.5px] font-semibold text-[var(--text)] text-left cursor-pointer hover:bg-[var(--text)]/8 active:bg-[var(--text)]/8 [-webkit-tap-highlight-color:transparent]';

// Foto dari kamera untuk chat (laptop). Kalau kamera panggilan menyala, stream-nya dipakai ulang supaya tidak rebutan.
const CameraCaptureModal: React.FC<{ stream: MediaStream | null; onCapture: (file: File) => void; onClose: () => void }> = ({ stream, onCapture, onClose }) => {
  const cu = usePageText(CALLUI_NS, CALLUI_TEXT);
  const cuRef = useRef(cu);
  cuRef.current = cu;
  const videoRef = useRef<HTMLVideoElement>(null);
  const ownRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const attach = (s: MediaStream) => {
      const v = videoRef.current;
      if (v) { v.srcObject = s; v.play().catch(() => {}); }
    };
    if (stream) { attach(stream); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setError(cuRef.current.camNoSupport); return; }
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(s => {
        if (cancelled) { s.getTracks().forEach(t => t.stop()); return; }
        ownRef.current = s;
        attach(s);
      })
      .catch((err: { name?: string }) => {
        if (cancelled) return;
        const n = err?.name;
        const c = cuRef.current;
        setError(
          n === 'NotAllowedError' || n === 'SecurityError' ? c.camDenied
          : n === 'NotFoundError' || n === 'OverconstrainedError' ? c.camNotFound
          : n === 'NotReadableError' ? c.camBusy
          : c.camFail
        );
      });
    return () => {
      cancelled = true;
      ownRef.current?.getTracks().forEach(t => t.stop());
      ownRef.current = null;
    };
  }, [stream]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const takePhoto = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0); // hasil foto tidak dicermin (preview saja yang dicermin)
    c.toBlob(blob => {
      if (!blob) return;
      onCapture(new File([blob], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.9);
  };

  return (
    <div className="absolute inset-0 z-[400] bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-[560px] rounded-[28px] overflow-hidden bg-[var(--bg)] border border-[var(--text)]/10 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="relative w-full aspect-video bg-black">
          <video ref={videoRef} autoPlay playsInline muted onPlaying={() => setReady(true)} className="absolute inset-0 w-full h-full object-cover" style={{ transform: 'scaleX(-1)' }} />
          {!ready && !error && <div className="absolute inset-0 flex items-center justify-center text-white/70 text-[13px] font-medium">{cu.camOpening}</div>}
          {error && <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-red-400 text-[13.5px] font-medium">{error}</div>}
        </div>
        <div className="flex items-center justify-between px-5 py-4">
          <button onClick={onClose} className="px-4 py-2.5 rounded-full text-[14.5px] font-semibold text-[var(--text)]/70 active:bg-[var(--text)]/8 [-webkit-tap-highlight-color:transparent]">{cu.cancel}</button>
          <button onClick={takePhoto} disabled={!ready || !!error} aria-label={cu.takePhoto} className="w-14 h-14 rounded-full border-4 border-[var(--text)]/25 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-30 [-webkit-tap-highlight-color:transparent]">
            <span className="w-9 h-9 rounded-full bg-[var(--text)]" />
          </button>
          <span className="w-[72px]" />
        </div>
      </div>
    </div>
  );
};

// Header halaman: sama dengan AppearancePage (panah kembali + judul)
const PageHeader: React.FC<{ title: string; subtitle?: string; onBack: () => void }> = ({ title, subtitle, onBack }) => {
  const cu = usePageText(CALLUI_NS, CALLUI_TEXT);
  return (
    <header className="flex items-center px-4 py-4 gap-4 flex-shrink-0 bg-[var(--bg)] border-b border-[var(--bd)]">
      <button onClick={onBack} aria-label={cu.back} className="p-2 -ml-2 rounded-xl text-[var(--text)] hover:bg-[var(--sf)] transition-colors [-webkit-tap-highlight-color:transparent]">
        <ArrowLeft size={24} strokeWidth={2.5} />
      </button>
      <div className="min-w-0">
        <h1 className="font-bold text-[18px] text-[var(--text)] tracking-tight truncate">{title}</h1>
        {subtitle && <p className="text-[12px] text-[var(--mu)] font-medium truncate">{subtitle}</p>}
      </div>
    </header>
  );
};

// Foto profil (atau inisial). AI tidak pakai avatar di daftar — cukup nama + model, seperti popup Kelola AI.
const Avatar: React.FC<{ m: GroupParticipant; size?: number }> = ({ m, size = 48 }) => (
  <div
    style={{ width: size, height: size }}
    className="shrink-0 rounded-full overflow-hidden flex items-center justify-center font-bold bg-[var(--ib)] text-[var(--mu)]"
  >
    {m.avatar
      ? <img src={m.avatar} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
      : <span style={{ fontSize: size * 0.4 }}>{(m.name?.[0] || '?').toUpperCase()}</span>}
  </div>
);

// Timer durasi: state-nya di komponen kecil sendiri supaya tick 1 detik tidak merender ulang seluruh overlay.
const CallTimer: React.FC<{ startRef: React.MutableRefObject<number>; running: boolean }> = ({ startRef, running }) => {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    setTick(t => t + 1);
    const id = window.setInterval(() => setTick(t => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [running]);
  const s = Math.max(0, Math.floor((Date.now() - startRef.current) / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return <>{s >= 3600 ? `${p(Math.floor(s / 3600))}:` : ''}{p(Math.floor((s % 3600) / 60))}:{p(s % 60)}</>;
};

export const ZoomOverlay: React.FC<ZoomOverlayProps> = ({
  isOpen, onClose, groupName, participants = EMPTY,
  groupMembers = EMPTY, availableAIs = AI_CATALOG, groupId, inCall = false, inviteLink,
  onInviteMember, onAddAI, onRemoveParticipant, onSendCallMessage,
  selfId: selfIdProp, startedAt, onEnd, canRemove = true, canManageAI = true,
  groupAvatar, messages: msgsProp = EMPTY_MSGS, onSendMessage, isSending, thinkingAI,
}) => {
  const bx = usePageText(BUBBLE_NS, BUBBLE_TEXT);
  const { lang: speechCode } = useT();
  // Semua teks layar panggilan ikut bahasa aplikasi. cuRef dipakai di dalam efek / callback async supaya tidak basi.
  const cu = usePageText(CALLUI_NS, CALLUI_TEXT);
  const cuRef = useRef(cu);
  cuRef.current = cu;
  // Mic & kamera: BARU nyala kalau user menyalakannya. Pilihan diingat selama panggilan yang sama (juga kalau halaman grup dibongkar lalu dibuka lagi).
  const [isMicOn, setIsMicOn] = useState(() => { syncCallPrefs(startedAt); return callPrefs.mic; });
  const [isVideoOn, setIsVideoOn] = useState(() => callPrefs.cam);
  useEffect(() => { callPrefs.mic = isMicOn; }, [isMicOn]);
  useEffect(() => { callPrefs.cam = isVideoOn; }, [isVideoOn]);
  useEffect(() => {
    // panggilan baru (atau panggilan lama berakhir) → kembali ke default: mati
    if (syncCallPrefs(startedAt)) { setIsMicOn(false); setIsVideoOn(false); }
  }, [startedAt]);

  // ── Navigasi halaman ──
  const [page, setPage] = useState<Page>(null);
  const [addTab, setAddTab] = useState<AddTab>('friends');
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const callStartRef = useRef<number>(Date.now());

  // ── Peserta panggilan ──
  const baseKey = participants.map(p => `${p.id}:${p.name}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const base = useMemo(() => {
    const d = dedupe(participants.length > 0 ? participants : [ME]);
    const i = selfIdProp ? d.findIndex(p => p.id === selfIdProp) : -1;
    return i > 0 ? [d[i], ...d.slice(0, i), ...d.slice(i + 1)] : d;
  }, [baseKey, selfIdProp]);
  const selfId = selfIdProp ?? base[0]?.id;

  // Nama + foto TERBARU dari profil publik (sumber yang sama dengan Profil Grup)
  const humanIds = useMemo(
    () => Array.from(new Set([
      ...[...participants, ...groupMembers].filter(p => !p.isAI).map(p => p.id),
      ...(msgsProp.map(m => (m as any).senderId as string | undefined).filter(Boolean) as string[]),
    ])),
    [participants, groupMembers, msgsProp]
  );
  const getProfile = usePublicProfiles(humanIds);
  const live = (p: GroupParticipant): GroupParticipant => {
    if (p.isAI) return p;
    const pr: any = getProfile(p.id);
    // nama kosong (entri sementara 'me') → tampil "Anda / You" sesuai bahasa aplikasi
    const name = pr?.name?.trim() || p.name || (p.id === 'me' || p.id === selfId ? cu.you : '');
    const avatar = pr && pr.avatar !== undefined ? pr.avatar : p.avatar;
    return { ...p, name, avatar };
  };
  const [joined, setJoined] = useState<GroupParticipant[]>(base);
  const removedRef = useRef<Set<string>>(new Set());
  const prevBaseRef = useRef<Set<string>>(new Set(base.map(p => p.id)));

  useEffect(() => {
    const prevIds = prevBaseRef.current;
    const nextIds = new Set(base.map(p => p.id));
    setJoined(prev => {
      let next = prev.filter(p => !(prevIds.has(p.id) && !nextIds.has(p.id))).filter(p => !(p.id === 'me' && selfIdProp));  // buang entri sementara 'me' sebelum login siap
      for (const p of base) {
        if (!removedRef.current.has(p.id) && !next.some(x => sameP(x, p))) next = [...next, p];
      }
      return next;
    });
    // Undangan yang sudah terpenuhi (orangnya muncul di participants) tidak lagi "memanggil"
    setPending(pd => pd.filter(id => !nextIds.has(id)));
    prevBaseRef.current = nextIds;
  }, [base]);

  // Daftar untuk halaman Tambah anggota: dari data grup yang NYATA (tanpa data contoh)
  const friendsAll = useMemo(
    () => dedupe([...base.filter(p => !p.isAI), ...groupMembers.filter(m => !m.isAI)]).filter(m => m.id !== selfId),
    [base, groupMembers, selfId]
  );
  const aisAll = useMemo(
    () => dedupe([...base.filter(p => p.isAI), ...availableAIs.filter(a => a.isAI !== false)]),
    [base, availableAIs]
  );
  const isJoinedCall = (m: GroupParticipant) => joined.some(p => sameP(p, m));
  // Tampilan: diri sendiri selalu di urutan pertama (dikenali dari id, bukan dari posisi di daftar)
  const joinedView = useMemo(() => {
    const i = joined.findIndex(x => x.id === selfId);
    return i > 0 ? [joined[i], ...joined.slice(0, i), ...joined.slice(i + 1)] : joined;
  }, [joined, selfId]);

  // ── Chat ──
  const messages = msgsProp;
  const layerRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(isOpen);   // false = display:none
  // Kolom ketik chat hanya terpasang selagi zoom terbuka DAN halaman chat dibuka (+ 600 ms supaya ikut meluncur turun)
  const wantInput = isOpen && page === 'chat';
  const [inputOn, setInputOn] = useState(wantInput);
  useEffect(() => {
    // buka: pasang kolom ketik SETELAH animasi naik selesai (supaya slide tidak patah); tutup: tunggu turun dulu
    const t = window.setTimeout(() => setInputOn(wantInput), wantInput ? 380 : 600);
    return () => window.clearTimeout(t);
  }, [wantInput]);
  const [armed, setArmed] = useState(isOpen);   // true = animasi naik dimulai
  useEffect(() => {
    if (isOpen) {
      setShown(true);
      const r1 = requestAnimationFrame(() => { const r2 = requestAnimationFrame(() => setArmed(true)); (layerRef as any)._r2 = r2; });
      return () => { cancelAnimationFrame(r1); cancelAnimationFrame((layerRef as any)._r2); };
    }
    setArmed(false);
    const t = window.setTimeout(() => setShown(false), 460);
    return () => window.clearTimeout(t);
  }, [isOpen]);
  const [chatRender, setChatRender] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftFiles, setDraftFiles] = useState<DraftAttachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<any>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const urlsRef = useRef<string[]>([]);
  const timersRef = useRef<number[]>([]);
  const noticeTimerRef = useRef<number | undefined>(undefined);

  // ── Kamera sungguhan untuk tile diri sendiri (baru dinyalakan SETELAH animasi buka selesai) ──
  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !isVideoOn) { setCamStream(null); setCamError(null); return; }
    let cancelled = false;
    let local: MediaStream | null = null;
    const start = () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCamError(cuRef.current.camNoSupport); return; }
      setCamError(null);
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'user' }, audio: false })
        .then(s => {
          if (cancelled) { s.getTracks().forEach(t => t.stop()); return; }
          local = s;
          setCamStream(s);
        })
        .catch((err: { name?: string }) => {
          if (!cancelled) setCamError(err?.name === 'NotAllowedError' ? cuRef.current.camDenied : cuRef.current.camFail);
        });
    };
    const timer = window.setTimeout(start, 420);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      local?.getTracks().forEach(t => t.stop());
      setCamStream(null);
    };
  }, [isOpen, isVideoOn]);

  const attachStream = useCallback((el: HTMLVideoElement | null) => {
    if (el && camStream && el.srcObject !== camStream) {
      el.srcObject = camStream;
      el.play().catch(() => {});
    }
  }, [camStream]);

  // ── Buka / tutup ──
  useEffect(() => {
    if (isOpen) { callStartRef.current = startedAt ?? Date.now(); return; }
    setPage(null); setPending([]); setQuery(''); setAttachOpen(false); setCameraOpen(false);
    setMutedIds([]); setJoined(base); removedRef.current = new Set();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => () => {
    timersRef.current.forEach(t => window.clearTimeout(t));
    window.clearTimeout(noticeTimerRef.current);
    urlsRef.current.forEach(u => URL.revokeObjectURL(u));
    recRef.current?.stop();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || cameraOpen) return;
      if (attachOpen) setAttachOpen(false);
      else if (page) setPage(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, page, attachOpen, cameraOpen, onClose]);

  useEffect(() => {
    if (page === 'chat') chatEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, draftFiles.length, page, chatRender]);

  // Tinggi textarea ikut isi, maksimal 160px lalu scroll di dalam (sama dengan ChatInput)
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.overflowY = 'hidden';
    el.style.height = 'auto';
    const h = el.scrollHeight;
    if (h > MAX_TEXTAREA_HEIGHT) { el.style.height = `${MAX_TEXTAREA_HEIGHT}px`; el.style.overflowY = 'auto'; }
    else el.style.height = `${h}px`;
  }, [draft, page]);

  const notify = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 2200);
  }, []);

  // ══ SUARA: bicara ke AI di panggilan. Ucapan & jawaban AI tersimpan di chat grup (lewat onSendMessage) ══
  const [speakingAI, setSpeakingAI] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const voiceRecRef = useRef<any>(null);
  const voiceActiveRef = useRef(false);
  const hasPeersRef = useRef(false);
  const othersRef = useRef(false);   // ada manusia lain di grup/panggilan → AI hanya menjawab kalau namanya disebut
  const broadcastRef = useRef<((type: string, payload: unknown) => void) | null>(null);
  const subClearRef = useRef<number | undefined>(undefined);
  const subSentRef = useRef(0);
  const speakingRef = useRef(false);
  const queueRef = useRef<{ ai: string; text: string }[]>([]);
  const sendRef = useRef(onSendMessage);
  sendRef.current = onSendMessage;
  const aiNames = joined.filter(p => p.isAI).map(p => p.name);
  const aiNamesRef = useRef<string[]>([]);
  aiNamesRef.current = aiNames;
  const mutedNamesRef = useRef<string[]>([]);
  mutedNamesRef.current = joined.filter(p => p.isAI && mutedIds.includes(p.id)).map(p => p.name);
  const spokenRef = useRef(0);

  const plainSpeech = (t: string) => t
    .replace(/\[GENERATE_[\s\S]*?\[\/GENERATE_\w+\]/g, ' ').replace(/\[\[[\s\S]*?\]\]/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#*_>|~]/g, ' ').replace(/\s+/g, ' ').trim();
  const clipSpeech = (t: string) => (t.length <= 600 ? t : (t.slice(0, 600).replace(/[^.!?]*$/, '') || t.slice(0, 600)));

  const stopListening = () => {
    const r = voiceRecRef.current;
    voiceRecRef.current = null;
    try { r?.stop(); } catch { /* abaikan */ }
    setCaption('');
  };
  // Subtitle: teks ucapan sendiri tampil di tile sendiri + dikirim ke teman (diperlambat supaya hemat)
  const showSub = (text: string, final: boolean) => {
    setCaption(text);
    window.clearTimeout(subClearRef.current);
    subClearRef.current = window.setTimeout(() => setCaption(''), 3500);
    if (!hasPeersRef.current) return;
    const now = Date.now();
    if (!final && now - subSentRef.current < 800) return;
    subSentRef.current = now;
    broadcastRef.current?.('react', { sub: text.slice(-140) });
  };
  const handleUtterance = (raw: string) => {
    const text = raw.trim();
    if (text.length < 2) return;
    const ais = aiNamesRef.current;
    const low = text.toLowerCase();
    const hit = ais.filter(n => low.includes(n.toLowerCase()));
    const stripName = (n: string[]) => {
      let body = text;
      for (const x of n) body = body.replace(new RegExp(`^\\s*(hai|halo|hei|hey|oke|ok)?[\\s,]*${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s,:.!?]*`, 'i'), '').trim();
      return body || text;
    };
    // Ada manusia lain di grup: ucapan masuk chat sebagai pesan biasa; AI hanya menjawab kalau namanya disebut
    if (othersRef.current) {
      if (hit.length > 0) sendRef.current?.(`${hit.map(n => '@' + n.split(/\s+/)[0]).join(' ')} ${stripName(hit)}`);
      else sendRef.current?.(text);
      return;
    }
    if (ais.length === 0) return;
    let targets = hit;
    if (targets.length === 0) {
      if (ais.length === 1) targets = ais;
      else { notify(fill(cuRef.current.nameAI, { ai: ais[0] })); return; }
    }
    sendRef.current?.(`${targets.map(n => '@' + n.split(/\s+/)[0]).join(' ')} ${stripName(hit)}`);
  };
  const startListening = () => {
    if (!voiceActiveRef.current || speakingRef.current || voiceRecRef.current) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { voiceActiveRef.current = false; notify(cuRef.current.voiceUnsupported); return; }
    const rec = new SR();
    rec.lang = speechLang(speechCode);
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { showSub(r[0].transcript.trim(), true); handleUtterance(r[0].transcript); } else interim += r[0].transcript;
      }
      if (interim) showSub(interim, false);
    };
    rec.onerror = (e: any) => {
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        voiceActiveRef.current = false; notify(cuRef.current.micDenied); setIsMicOn(false);
      }
    };
    rec.onend = () => {
      if (voiceRecRef.current !== rec) return; // sudah diganti / dihentikan sengaja
      voiceRecRef.current = null; setCaption('');
      if (voiceActiveRef.current && !speakingRef.current) window.setTimeout(startListening, 350);
    };
    voiceRecRef.current = rec;
    try { rec.start(); } catch { voiceRecRef.current = null; }
  };
  const speakNext = () => {
    if (speakingRef.current) return;
    const item = queueRef.current.shift();
    if (!item) {
      setSpeakingAI(null);
      if (voiceActiveRef.current) startListening();
      return;
    }
    speakingRef.current = true; setSpeakingAI(item.ai); stopListening(); // mic berhenti selagi AI bicara (supaya tidak mendengar dirinya sendiri)
    speakAI(item.text, {
      voiceIndex: aiVoiceIndex(item.ai), // tiap AI punya suara khas yang tetap
      onEnd: () => { speakingRef.current = false; speakNext(); },
    });
  };

  // ── Suara + video antar teman (WebRTC) ──
  const peerIds = useMemo(() => base.filter(p => !p.isAI && p.id !== selfId).map(p => p.id).slice(0, 4), [base, selfId]);
  const hasPeers = peerIds.length > 0;
  hasPeersRef.current = hasPeers;
  othersRef.current = hasPeers || groupMembers.filter(m => !m.isAI && m.id !== selfId).length > 0;
  const mediaLive = isOpen || inCall; // zoom dikecilkan tapi panggilan jalan → suara tetap, kamera padam (efek kamera hanya jalan saat isOpen)
  const [micTrack, setMicTrack] = useState<MediaStreamTrack | null>(null);
  useEffect(() => {
    if (!mediaLive || !hasPeers || !navigator.mediaDevices?.getUserMedia) { setMicTrack(null); return; }
    let cancelled = false;
    let s: MediaStream | null = null;
    const t = window.setTimeout(() => {
      navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
        .then(st => {
          if (cancelled) { st.getTracks().forEach(x => x.stop()); return; }
          s = st; setMicTrack(st.getAudioTracks()[0] || null);
        })
        .catch(() => { if (!cancelled) notify(cuRef.current.micDenied); });
    }, 420);
    return () => { cancelled = true; window.clearTimeout(t); s?.getTracks().forEach(x => x.stop()); setMicTrack(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaLive, hasPeers]);
  useEffect(() => { if (micTrack) micTrack.enabled = isMicOn; }, [micTrack, isMicOn]);
  const videoTrack = isVideoOn ? (camStream?.getVideoTracks()[0] ?? null) : null;
  // ── Reaksi emoji + angkat tangan ──
  const [reacts, setReacts] = useState<Record<string, { e: string; k: number }>>({});
  const [hands, setHands] = useState<Record<string, boolean>>({});
  const [reactOpen, setReactOpen] = useState(false);
  const [subs, setSubs] = useState<Record<string, string>>({});   // teks suara teman (subtitle di tile mereka)
  const reactTimers = useRef<Record<string, number>>({});
  const subTimers = useRef<Record<string, number>>({});
  const applyReact = useCallback((uid: string, d: any) => {
    if (!uid || !d) return;
    if (typeof d.sub === 'string') {
      const t = d.sub.slice(0, 140);
      setSubs(m => (m[uid] === t ? m : { ...m, [uid]: t }));
      window.clearTimeout(subTimers.current[uid]);
      subTimers.current[uid] = window.setTimeout(() => setSubs(m => { const n = { ...m }; delete n[uid]; return n; }), 3500);
      return;
    }
    if (typeof d.hand === 'boolean') { setHands(h => (h[uid] === d.hand ? h : { ...h, [uid]: d.hand })); return; }
    if (typeof d.emoji === 'string' && ZL_REACTS.includes(d.emoji)) {
      setReacts(r => ({ ...r, [uid]: { e: d.emoji, k: Date.now() } }));
      window.clearTimeout(reactTimers.current[uid]);
      reactTimers.current[uid] = window.setTimeout(() => setReacts(r => { const n = { ...r }; delete n[uid]; return n; }), 2400);
    }
  }, []);
  useEffect(() => () => { Object.values(reactTimers.current).forEach(t => window.clearTimeout(t)); Object.values(subTimers.current).forEach(t => window.clearTimeout(t)); }, []);
  const rtc = useCallRtc({ groupId, selfId, peerIds, active: mediaLive && hasPeers, audioTrack: micTrack, videoTrack, onReact: applyReact });
  broadcastRef.current = rtc.broadcast;
  const sendReact = (emoji: string) => { const me = selfId || ''; applyReact(me, { emoji }); rtc.broadcast('react', { emoji }); setReactOpen(false); };
  const toggleHand = () => { const me = selfId || ''; const next = !hands[me]; applyReact(me, { hand: next }); rtc.broadcast('react', { hand: next }); setReactOpen(false); };
  // panggilan selesai → bersihkan
  useEffect(() => { if (!isOpen && !inCall) { setReacts({}); setHands({}); setSubs({}); setReactOpen(false); } }, [isOpen, inCall]);
  useEffect(() => { if (!isOpen) setReactOpen(false); }, [isOpen]);

  // Di HP, ada teman di panggilan → bicara ke AI lewat chat (sekali per panggilan)
  const srNoticeRef = useRef(false);
  useEffect(() => {
    if (!isOpen) { srNoticeRef.current = false; return; }
    if (hasPeers && !SR_WITH_PEERS && aiNames.length > 0 && !srNoticeRef.current) {
      srNoticeRef.current = true;
      notify(fill(cuRef.current.peersHint, { ai: aiNames[0].split(/\s+/)[0] }));
    }
  }, [isOpen, hasPeers, aiNames.length]);

  // Mic menyala + ada AI di panggilan → mendengarkan
  useEffect(() => {
    const want = isOpen && isMicOn && !!onSendMessage && (aiNames.length > 0 || hasPeers) && (!hasPeers || SR_WITH_PEERS);
    voiceActiveRef.current = want;
    if (want) { const t = window.setTimeout(() => { if (voiceActiveRef.current && !speakingRef.current) startListening(); }, 700); return () => window.clearTimeout(t); }
    stopListening();
    if (!isOpen) { stopAI(); queueRef.current = []; speakingRef.current = false; setSpeakingAI(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isMicOn, aiNames.length, !!onSendMessage, hasPeers]);
  useEffect(() => () => { window.clearTimeout(subClearRef.current); voiceActiveRef.current = false; stopListening(); stopAI(); }, []);

  // Jawaban AI baru (tersimpan di chat grup) → dibacakan
  useEffect(() => { if (!isOpen) spokenRef.current = msgsProp.length; }, [isOpen, msgsProp.length]);
  useEffect(() => {
    if (!isOpen || isSending) return;
    if (msgsProp.length < spokenRef.current) spokenRef.current = msgsProp.length;
    const fresh = msgsProp.slice(spokenRef.current);
    spokenRef.current = msgsProp.length;
    for (const m of fresh) {
      if (m.role !== 'assistant' || (m as any).notice || !m.content) continue;
      const name = m.senderName || '';
      if (!aiNamesRef.current.some(n => n.toLowerCase() === name.toLowerCase())) continue;
      if (mutedNamesRef.current.includes(name)) continue;
      const t = clipSpeech(plainSpeech(m.content));
      if (t) queueRef.current.push({ ai: name, text: t });
    }
    if (queueRef.current.length) speakNext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgsProp, isSending, isOpen]);

  // Daftar pesan chat hanya dipasang saat halaman chat dibuka (hemat saat panggilan biasa)
  useEffect(() => {
    // zoom cuma dikecilkan (panggilan masih jalan) → daftar pesan tetap terpasang, jadi buka lagi tidak perlu render ulang
    if (page === 'chat' && (isOpen || inCall)) { setChatRender(true); return; }
    if (page !== 'chat') { const t = window.setTimeout(() => setChatRender(false), 450); return () => window.clearTimeout(t); }
    if (!inCall) { const t = window.setTimeout(() => setChatRender(false), 450); return () => window.clearTimeout(t); }
  }, [page, isOpen, inCall]);

  // ── Aksi anggota ──
  const inviteMember = (m: GroupParticipant) => {
    if (isJoinedCall(m) || pending.includes(m.id)) return;
    removedRef.current.delete(m.id);
    if (onInviteMember) {
      // Undangan dikirim ke backend; teman masuk saat `participants` memuat dia.
      setPending(p => [...p, m.id]);
      timersRef.current.push(window.setTimeout(() => setPending(p => p.filter(id => id !== m.id)), 45000)); // tidak diangkat → berhenti "memanggil"
      onInviteMember(m);
      notify(fill(cu.inviting, { name: m.name }));
    } else {
      setJoined(p => [...p, m]);
      notify(fill(cu.added, { name: m.name }));
    }
  };
  const cancelInvite = (m: GroupParticipant) => setPending(p => p.filter(id => id !== m.id));

  const addAI = (ai: GroupParticipant) => {
    if (isJoinedCall(ai)) return;
    removedRef.current.delete(ai.id);
    setJoined(p => [...p, ai]);
    onAddAI?.(ai);
    notify(fill(cu.joined, { name: ai.name }));
  };

  const removeParticipant = (m: GroupParticipant) => {
    if (m.id === selfId) return;
    removedRef.current.add(m.id);
    setJoined(p => p.filter(x => x.id !== m.id));
    setMutedIds(ids => ids.filter(id => id !== m.id));
    onRemoveParticipant?.(m.id);
    notify(fill(cu.removed, { name: m.name }));
  };

  const toggleMute = (m: GroupParticipant) => {
    const was = mutedIds.includes(m.id);
    setMutedIds(ids => (was ? ids.filter(id => id !== m.id) : [...ids, m.id]));
    notify(fill(was ? cu.unmutedN : cu.mutedN, { name: m.name }));
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink ?? window.location.href);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
      notify(cu.linkToast);
    } catch {
      notify(cu.copyFail);
    }
  };

  // ── Aksi chat ──
  const nativeCamera = canUseNativeCapture();
  const isFull = draftFiles.length >= MAX_FILES;
  const hasContent = draft.trim().length > 0 || draftFiles.length > 0;

  const processFiles = (files: File[]) => {
    const room = MAX_FILES - draftFiles.length;
    if (room <= 0) { notify(fill(cu.maxFiles, { max: MAX_FILES })); return; }
    const next: DraftAttachment[] = files.slice(0, room).map(file => {
      const kind = kindOf(file);
      const url = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : '';
      if (url) urlsRef.current.push(url);
      return { id: `${Date.now()}-${Math.random()}`, file, name: file.name, size: file.size, url, kind };
    });
    setDraftFiles(prev => [...prev, ...next].slice(0, MAX_FILES));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) processFiles(Array.from(e.target.files));
    e.target.value = '';
    setAttachOpen(false);
  };

  const removeDraft = (id: string) => {
    setDraftFiles(prev => {
      const item = prev.find(d => d.id === id);
      if (item?.url) URL.revokeObjectURL(item.url);
      return prev.filter(d => d.id !== id);
    });
  };

  const handleClear = () => {
    draftFiles.forEach(d => { if (d.url) URL.revokeObjectURL(d.url); });
    setDraft('');
    setDraftFiles([]);
  };

  const toDataUrl = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
  // Foto dikecilkan dulu: seluruh pesan grup disimpan dalam satu dokumen Firestore (maks ~1 MB)
  const shrinkImage = (url: string) => new Promise<string>(resolve => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });

  const sendMessage = async () => {
    if (!hasContent || !onSendMessage) return;
    const text = draft.trim();
    const files = draftFiles.map(d => d.file);
    setDraft(''); setDraftFiles([]); setAttachOpen(false);
    const images: string[] = [];
    const pdfs: { data: string; name: string }[] = [];
    for (const f of files) {
      try {
        const url = await toDataUrl(f);
        if (f.type.startsWith('image/')) images.push(await shrinkImage(url));
        else pdfs.push({ data: url.split(',')[1] || '', name: f.name });
      } catch { /* lewati file yang gagal dibaca */ }
    }
    onSendMessage(text, images.length ? images : undefined, pdfs.length ? pdfs : undefined);
  };

  // Dikte suara ke kolom ketik
  const toggleMic = () => {
    if (isListening) { recRef.current?.stop(); setIsListening(false); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { notify(cu.dictUnsupported); return; }
    const rec = new SR();
    const prefix = draft;
    rec.lang = speechLang(speechCode);
    rec.continuous = false;
    rec.interimResults = true;
    rec.onstart = () => setIsListening(true);
    rec.onresult = (e: any) => {
      const t = Array.from(e.results).map((r: any) => r[0].transcript).join('');
      setDraft(prefix ? `${prefix} ${t}` : t);
    };
    rec.onend = () => setIsListening(false);
    rec.onerror = () => setIsListening(false);
    recRef.current = rec;
    rec.start();
  };

  // ── LOGIKA GRID DINAMIS + ukuran nama/isi tile mengecil kalau peserta banyak ──
  const pCount = joined.length;
  let gridClass = 'grid-cols-1 grid-rows-1';
  if (pCount === 2) gridClass = 'grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1';
  else if (pCount <= 4 && pCount > 2) gridClass = 'grid-cols-2 grid-rows-2';
  else if (pCount <= 6 && pCount > 4) gridClass = 'grid-cols-2 grid-rows-3 md:grid-cols-3 md:grid-rows-2';
  else if (pCount <= 9 && pCount > 6) gridClass = 'grid-cols-3 grid-rows-3';
  else if (pCount > 9) gridClass = 'grid-cols-3 md:grid-cols-4 auto-rows-[7.5rem] overflow-y-auto content-start';
  const compact = pCount > 4;
  const dense = pCount > 6;

  // ── Daftar halaman Tambah anggota ──
  const q = query.trim().toLowerCase();
  const list = (addTab === 'friends' ? friendsAll : aisAll).filter(m =>
    m.name.toLowerCase().includes(q) || (m.isAI && (m.model ?? '').toLowerCase().includes(q))
  );

  const renderRow = (raw: GroupParticipant) => {
    const m = live(raw);
    const present = isJoinedCall(m);
    const isPending = pending.includes(m.id);
    return (
      <div key={m.id} className="flex items-center gap-4 p-3 bg-[var(--sf)] border border-[var(--bd)] rounded-3xl">
        {!m.isAI && <Avatar m={m} />}
        <div className={cn('flex-1 min-w-0', m.isAI && 'pl-2')}>
          <div className="text-[15px] font-semibold truncate text-[var(--text)]">{m.name}</div>
          <div className="text-[10px] font-mono text-[var(--mu)] tracking-widest uppercase truncate">{m.isAI ? (m.model || 'AI') : cu.groupMember}</div>
        </div>
        {present ? (
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-mono text-[var(--mu)] tracking-widest uppercase"><Check size={13} /> {cu.inCall}</span>
            {canRemove && <button onClick={() => removeParticipant(m)} aria-label={fill(cu.kickAria, { name: m.name })} className="p-2.5 rounded-xl bg-[var(--ib)] text-[var(--text)] active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
              <X size={14} />
            </button>}
          </div>
        ) : isPending ? (
          <button onClick={() => cancelInvite(m)} className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--ib)] text-[var(--mu)] text-[11px] font-bold uppercase tracking-wider active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
            <Loader2 size={14} className="animate-spin" /> {cu.calling}
          </button>
        ) : (
          <button
            onClick={() => (m.isAI ? addAI(m) : inviteMember(m))}
            className="px-4 py-2.5 rounded-2xl bg-[var(--ac)] text-[var(--at)] text-[11px] font-bold uppercase tracking-wider active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
          >
            {m.isAI ? cu.add : cu.invite}
          </button>
        )}
      </div>
    );
  };

  const linkButton = (
    <button onClick={copyLink} className="w-full flex items-center justify-center gap-3 h-14 rounded-3xl bg-[var(--sf)] border border-[var(--bd)] text-[var(--text)] text-[13px] font-bold uppercase tracking-wider active:scale-[0.98] transition-transform [-webkit-tap-highlight-color:transparent]">
      {linkCopied ? <Check size={16} /> : <Link2 size={16} />}
      {linkCopied ? cu.linkCopied : cu.copyLink}
    </button>
  );

  const openPage = (p: Page) => { setAttachOpen(false); setPage(p); };

  const view = (
    <div ref={layerRef} className="zl-layer font-sans outline-none" data-open={isOpen && armed} aria-hidden={!isOpen} style={shown ? undefined : { display: 'none' }}>
      <style>{ZL_CSS}</style>

      {/* ── HEADER: foto grup + nama + jumlah peserta + durasi (ketuk = daftar peserta) ── */}
      <div className="absolute top-0 inset-x-0 px-4 pb-3 bg-[var(--bg)] z-50 pointer-events-none" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)' }}>
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={onClose} aria-label={cu.minimize} className="pointer-events-auto w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-[var(--sf)] border border-[var(--bd)] text-[var(--text)] active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
            <ChevronDown size={22} strokeWidth={2.2} />
          </button>
          <button onClick={() => openPage('people')} aria-label={cu.participants} className="pointer-events-auto flex items-center gap-3 min-w-0 flex-1 text-left active:opacity-70 transition-opacity [-webkit-tap-highlight-color:transparent]">
            <div className="w-11 h-11 rounded-full overflow-hidden shrink-0 bg-[var(--text)] text-[var(--bg)] flex items-center justify-center">
              {groupAvatar ? <img src={groupAvatar} alt="" className="w-full h-full object-cover" /> : <Users size={20} strokeWidth={1.8} />}
            </div>
            <div className="min-w-0">
              <div className="text-[16px] font-bold text-[var(--text)] truncate leading-tight">{groupName}</div>
              <div className="text-[12px] text-[var(--mu)] truncate mt-0.5">{fill(cu.peopleCount, { n: pCount })} · <CallTimer startRef={callStartRef} running={isOpen} /></div>
            </div>
          </button>
          <button onClick={() => setReactOpen(o => !o)} aria-label={cu.reactions} aria-expanded={reactOpen} className={cn('pointer-events-auto w-11 h-11 shrink-0 rounded-full flex items-center justify-center border border-[var(--bd)] text-[var(--text)] active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]', reactOpen ? 'bg-[var(--ac)] !text-[var(--at)]' : 'bg-[var(--sf)]')}>
            {hands[selfId || ''] ? <span className="text-[18px] leading-none">✋</span> : <Smile size={22} strokeWidth={1.9} />}
          </button>
        </div>
        {reactOpen && (
          <div className="zl-in pointer-events-auto absolute right-4 mt-1 p-2 rounded-3xl bg-[var(--sf)] border border-[var(--bd)] shadow-[0_10px_40px_rgba(0,0,0,0.25)] flex flex-col gap-1.5" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 66px)' }}>
            <div className="flex items-center gap-1">
              {ZL_REACTS.map(e => (
                <button key={e} onClick={() => sendReact(e)} aria-label={`${cu.reactions} ${e}`} className="w-10 h-10 rounded-full flex items-center justify-center text-[22px] active:scale-90 active:bg-[var(--text)]/8 transition-transform [-webkit-tap-highlight-color:transparent]">{e}</button>
              ))}
            </div>
            <button onClick={toggleHand} className="h-10 rounded-full flex items-center justify-center gap-2 text-[13px] font-bold text-[var(--text)] bg-[var(--text)]/6 active:scale-[.98] [-webkit-tap-highlight-color:transparent]">
              <span className="text-[16px] leading-none">✋</span>{hands[selfId || ''] ? cu.lowerHand : cu.raiseHand}
            </button>
          </div>
        )}
      </div>

      {/* ── GRID PESERTA ── */}
      <div className="flex-1 relative w-full h-full p-4 md:p-8 pb-28 flex items-center justify-center min-h-0" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }}>
        <div className={cn('w-full h-full max-w-6xl grid min-h-0', dense ? 'gap-2' : compact ? 'gap-3' : 'gap-4', gridClass)}>
          {joinedView.map((raw) => {
            const p = live(raw);
            const isSelf = p.id === selfId;
            const muted = isSelf ? !isMicOn : mutedIds.includes(p.id);
            const circle = cn('bg-[var(--text)]/6 rounded-full flex items-center justify-center border border-[var(--bd)] text-[var(--mu)] font-bold overflow-hidden', dense ? 'w-10 h-10 text-base' : compact ? 'w-14 h-14 text-xl' : isSelf ? 'w-24 h-24 text-3xl' : 'w-20 h-20 text-2xl');
            const face = p.avatar
              ? <img src={p.avatar} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              : (p.name?.[0] || '?').toUpperCase();
            return (
              <div
                key={p.id}
                className={cn(
                  'zl-in relative w-full h-full min-h-0 bg-[var(--sf)] border overflow-hidden',
                  dense ? 'rounded-[20px]' : compact ? 'rounded-[26px]' : 'rounded-[32px]',
                  isSelf ? 'border-[var(--text)]/25' : 'border-[var(--bd)]'
                )}
              >
                {p.isAI ? (
                  <div className="w-full h-full flex flex-col items-center justify-center">
                    <div className={cn('flex items-center justify-center', dense ? 'gap-1 h-6 mb-1' : compact ? 'gap-1 h-8 mb-3' : 'gap-1.5 h-12 mb-6')}>
                      {[...Array(dense ? 5 : 6)].map((_, i) => (
                        <span key={i} className={cn('block h-full rounded-full bg-[var(--text)]', dense ? 'w-[3px]' : compact ? 'w-1' : 'w-1.5')}>
                          <span className="zl-bar block w-full rounded-full bg-[var(--text)]" data-paused={!(speakingAI === p.name || thinkingAI === p.name)} style={{ animationDelay: `${i * 0.1}s` }} />
                        </span>
                      ))}
                    </div>
                    {!dense && (
                      <p className={cn('text-[var(--mu)] font-mono tracking-[0.3em] uppercase max-w-full px-2 truncate', compact ? 'text-[8px]' : 'text-[10px]')}>{p.model || bx.zSynth}</p>
                    )}
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    {isSelf && isVideoOn && camStream ? (
                      <video ref={attachStream} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-cover -scale-x-100" />
                    ) : isSelf && isVideoOn && camError ? (
                      <span className="px-4 text-center text-[var(--mu)] font-mono text-[10px] tracking-widest uppercase">{camError}</span>
                    ) : isSelf && isVideoOn ? (
                      <span className="text-[var(--mu)] font-mono text-[11px] tracking-widest uppercase">…</span>
                    ) : !isSelf ? (
                      <HumanMedia stream={rtc.remote[p.id]} videoOn={rtc.videoOn[p.id]} muted={mutedIds.includes(p.id)} fallback={<div className={circle}>{face}</div>} />
                    ) : (
                      <div className={circle}>{face}</div>
                    )}
                  </div>
                )}

                {/* Reaksi: emoji muncul di tengah tile sebentar, lalu hilang */}
                {(() => { const r = reacts[isSelf ? (selfId || '') : p.id]; return r ? (
                  <div key={r.k} className="zl-react absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                    <span className="leading-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.35)]" style={{ fontSize: dense ? 30 : compact ? 42 : 56 }}>{r.e}</span>
                  </div>
                ) : null; })()}
                {/* Subtitle: teks ucapan peserta ini (kecil, di atas label nama) */}
                {!p.isAI && (isSelf ? caption : subs[p.id]) && (
                  <div className={cn('absolute inset-x-0 flex justify-center pointer-events-none z-10', dense ? 'bottom-9 px-1.5' : compact ? 'bottom-12 px-2.5' : 'bottom-[76px] px-4')}>
                    <span className={cn('max-w-full line-clamp-2 text-center text-[var(--text)] bg-[var(--bg)]/75 rounded-lg px-2 py-1 leading-snug', dense ? 'text-[9px]' : compact ? 'text-[11px]' : 'text-[13px]')}>{isSelf ? caption : subs[p.id]}</span>
                  </div>
                )}
                {/* Angkat tangan */}
                {!p.isAI && hands[isSelf ? (selfId || '') : p.id] && (
                  <div className={cn('zl-in absolute z-10 rounded-full bg-[var(--bg)]/85 border border-[var(--bd)] flex items-center justify-center leading-none', dense ? 'top-1.5 right-1.5 w-6 h-6 text-[12px]' : compact ? 'top-2.5 right-2.5 w-8 h-8 text-[16px]' : 'top-4 right-4 w-10 h-10 text-[20px]')}>✋</div>
                )}

                {/* Label nama: mengecil + dipotong (…) kalau peserta banyak */}
                <div
                  className={cn(
                    'absolute flex items-center bg-[var(--bg)]/85 border border-[var(--bd)] min-w-0',
                    dense ? 'left-1.5 bottom-1.5 gap-1.5 px-2 py-1 rounded-lg max-w-[calc(100%-0.75rem)]'
                    : compact ? 'left-2.5 bottom-2.5 gap-2 px-2.5 py-1.5 rounded-xl max-w-[calc(100%-1.25rem)]'
                    : 'left-4 bottom-4 gap-3 p-3 rounded-2xl max-w-[calc(100%-2rem)]'
                  )}
                >
                  {!p.isAI && (
                    <span className={cn('shrink-0 rounded-full overflow-hidden flex items-center justify-center bg-[var(--text)]/10 text-[var(--mu)] font-bold', dense ? 'w-4 h-4 text-[8px]' : compact ? 'w-5 h-5 text-[9px]' : 'w-7 h-7 text-[11px]')}>
                      {p.avatar ? <img src={p.avatar} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" /> : (p.name?.[0] || '?').toUpperCase()}
                    </span>
                  )}
                  <span className={cn('text-[var(--text)] font-bold uppercase truncate min-w-0', dense ? 'text-[8px] tracking-normal' : compact ? 'text-[10px] tracking-normal' : 'text-xs tracking-wide')}>
                    {p.name}{isSelf && !compact ? ` ${bx.zYou}` : ''}
                  </span>
                  {muted && <MicOff size={dense ? 9 : compact ? 11 : 12} className="shrink-0 text-[var(--mu)]" />}
                </div>
              </div>
            );
          })}
        </div>
      </div>


      {/* ── KONTROL BAWAH: deretan pil sama dengan Live Voice personal (h-54, flex-1) ── */}
      <div className="absolute bottom-0 inset-x-0 z-50 pointer-events-none" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>
        <div className="pointer-events-auto flex gap-2.5 px-4 max-w-4xl mx-auto w-full">
          <button onClick={() => openPage('add')} aria-label={cu.addMember} className={cn(ZL_PILL, ZL_PILL_OFF, '!text-[var(--text)]')}>
            <UserPlus size={22} strokeWidth={1.8} />
          </button>
          <button onClick={() => setIsMicOn(!isMicOn)} aria-label={cu.mic} aria-pressed={!isMicOn} className={cn(ZL_PILL, isMicOn ? cn(ZL_PILL_OFF, '!text-[var(--text)]') : ZL_PILL_MUTED)}>
            {isMicOn ? <Mic size={22} strokeWidth={1.8} /> : <MicOff size={22} strokeWidth={1.8} />}
          </button>
          <button onClick={() => setIsVideoOn(!isVideoOn)} aria-label={cu.camera} aria-pressed={isVideoOn} className={cn(ZL_PILL, isVideoOn ? cn(ZL_PILL_OFF, '!text-[var(--text)]') : ZL_PILL_MUTED)}>
            {isVideoOn ? <Video size={22} strokeWidth={1.8} /> : <VideoOff size={22} strokeWidth={1.8} />}
          </button>
          <button onClick={() => openPage('chat')} aria-label={cu.chat} className={cn(ZL_PILL, ZL_PILL_OFF, '!text-[var(--text)]')}>
            <MessageSquare size={22} strokeWidth={1.8} />
          </button>
          <button onClick={onEnd ?? onClose} aria-label={cu.endCall} className={cn(ZL_PILL, ZL_PILL_ON)}>
            <PhoneOff size={22} strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* ── HALAMAN: PESERTA ── */}
      <div className="zl-sub" data-open={page === 'people'} aria-hidden={page !== 'people'}>
        <PageHeader title={cu.participants} subtitle={fill(cu.inCallCount, { n: pCount })} onBack={() => setPage(null)} />
        <div className="flex-1 overflow-y-auto px-4 pt-5 pb-4 flex flex-col gap-2" style={{ minHeight: 0, scrollbarWidth: 'none' }}>
          <div className="flex items-center justify-between px-5 py-4 mb-2 bg-[var(--sf)] border border-[var(--bd)] rounded-3xl">
            <span className="text-[13px] font-bold uppercase tracking-widest text-[var(--mu)]">{cu.duration}</span>
            <span className="text-[18px] font-bold font-mono text-[var(--text)]"><CallTimer startRef={callStartRef} running={isOpen && page === 'people'} /></span>
          </div>
          {joinedView.map((raw) => {
            const m = live(raw);
            const isSelf = m.id === selfId;
            const muted = isSelf ? !isMicOn : mutedIds.includes(m.id);
            return (
              <div key={m.id} className="flex items-center gap-3 p-3 bg-[var(--sf)] border border-[var(--bd)] rounded-3xl">
                {!m.isAI && <Avatar m={m} />}
                <div className={cn('flex-1 min-w-0', m.isAI && 'pl-2')}>
                  <div className="text-[15px] font-semibold truncate text-[var(--text)]">{m.name}{isSelf ? ` (${cu.you})` : ''}</div>
                  <div className="text-[10px] font-mono text-[var(--mu)] tracking-widest uppercase truncate">
                    {m.isAI ? (m.model || 'AI') : isSelf ? cu.you : cu.groupMember}{muted ? ` · ${cu.muted}` : ''}
                  </div>
                </div>
                {!isSelf && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => toggleMute(m)} aria-label={fill(muted ? cu.unmuteAria : cu.muteAria, { name: m.name })} className="w-10 h-10 rounded-full flex items-center justify-center bg-[var(--ib)] text-[var(--text)] active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
                      {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                    </button>
                    {canRemove && (
                      <button onClick={() => removeParticipant(m)} aria-label={fill(cu.kickAria, { name: m.name })} className="w-10 h-10 rounded-full flex items-center justify-center bg-[var(--ib)] text-[var(--text)] active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]">
                        <X size={16} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="px-4 pt-2" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
          <button onClick={() => setPage('add')} className="w-full flex items-center justify-center gap-3 h-14 rounded-full bg-[var(--ac)] text-[var(--at)] text-[14px] font-bold active:scale-[0.98] transition-transform [-webkit-tap-highlight-color:transparent]">
            <UserPlus size={18} /> {cu.addMember}
          </button>
        </div>
      </div>

      {/* ── HALAMAN: TAMBAH ANGGOTA ── */}
      <div className="zl-sub" data-open={page === 'add'} aria-hidden={page !== 'add'}>
        <PageHeader title={cu.addMember} subtitle={fill(cu.inCallCount, { n: pCount })} onBack={() => setPage(null)} />

        {/* Pil terpisah, gaya sama dengan pilihan tema di AppearancePage */}
        <div className="px-4 mt-5 flex gap-2 flex-shrink-0">
          {(['friends', 'ai'] as AddTab[]).map(tab => {
            const active = addTab === tab;
            return (
              <button key={tab} onClick={() => { setAddTab(tab); setQuery(''); }} className="flex flex-col items-center gap-2 flex-1 [-webkit-tap-highlight-color:transparent]">
                <div className={cn('w-full h-[48px] rounded-3xl flex items-center justify-center gap-2 transition-colors', active ? 'bg-[var(--ac)] text-[var(--at)] shadow-md' : 'bg-[var(--sf)] text-[var(--text)] border border-[var(--bd)]')}>
                  <span className="text-[13px] font-bold">{tab === 'friends' ? cu.tabFriends : cu.tabAI}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="px-4 mt-3 flex-shrink-0">
          <div className="flex items-center gap-3 h-12 px-4 rounded-3xl bg-[var(--sf)] border border-[var(--bd)]">
            <Search size={16} className="text-[var(--mu)] shrink-0" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={addTab === 'friends' ? cu.searchMembers : cu.searchAI}
              className="flex-1 min-w-0 bg-transparent outline-none text-[14.5px] text-[var(--text)] placeholder:text-[var(--mu)]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 flex flex-col gap-2" style={{ minHeight: 0, scrollbarWidth: 'none' }}>
          {list.map(renderRow)}
          {list.length === 0 && (
            <div className="py-14 text-center flex flex-col items-center gap-2">
              <Users size={28} className="text-[var(--mu)] opacity-50" />
              <span className="text-[13px] font-bold text-[var(--text)]">
                {q ? cu.notFound : addTab === 'friends' ? cu.noMembers : cu.noAI}
              </span>
              {!q && addTab === 'friends' && <span className="text-[12px] text-[var(--mu)] px-6">{cu.shareHint}</span>}
            </div>
          )}
        </div>

        {addTab === 'friends' && (
          <div className="px-4 pt-2" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>{linkButton}</div>
        )}
      </div>

      {/* ── HALAMAN: CHAT ── */}
      <div className="zl-sub" data-open={page === 'chat'} aria-hidden={page !== 'chat'}>
        <PageHeader title={cu.chatTitle} subtitle={groupName} onBack={() => { setAttachOpen(false); setPage(null); }} />

        <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-4" style={{ minHeight: 0, scrollbarWidth: 'none' }} onClick={() => setAttachOpen(false)}>
          {messages.filter(m => m.role !== 'system' && !(m as any).notice).length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center">
              <MessageSquare size={28} className="text-[var(--mu)] opacity-50" />
              <span className="text-[13px] font-bold text-[var(--text)]">{cu.noMsgs}</span>
              <span className="text-[12px] text-[var(--mu)]">{cu.noMsgsHint}</span>
            </div>
          )}
          {chatRender && messages.map((msg, i) => {
            if (msg.role === 'system' || (msg as any).notice) return null;
            const sid = (msg as any).senderId as string | undefined;
            const pr: any = sid ? getProfile(sid) : undefined;
            const liveName = pr?.name?.trim();
            const liveAvatar: string | undefined = pr?.avatar || undefined;
            const shown: Message = (liveName || liveAvatar)
              ? ({ ...msg, ...(liveName ? { senderName: liveName } : {}), ...(liveAvatar ? { senderAvatar: liveAvatar } : {}) } as Message)
              : msg;
            return (
              <div key={i} className={cn('flex flex-col', msg.role === 'user' ? 'items-end' : 'items-start')}>
                <GroupChatBubble
                  msg={shown}
                  msgIndex={100000 + i}
                  isLast={i === messages.length - 1}
                  isSending={!!isSending}
                  onSwipeToReply={() => {}}
                  onResend={(c: string) => onSendMessage?.(c)}
                  onEdit={(t: string) => setDraft(t)}
                />
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Kolom ketik = komponen yang SAMA dengan chat grup (GroupChatInput), jadi perilaku keyboard, lampiran, tempel, @mention identik */}
        {inputOn && <div style={{ position: 'relative', zIndex: 20 }}>
          <GroupChatInput
            inputText={draft}
            setInputText={setDraft}
            isSending={!!isSending}
            participants={joined}
            onSend={(images, pdfs, packed) => {
              const body = packed ?? draft;
              if (!body.trim() && !images?.length && !pdfs?.length) return;
              onSendMessage?.(body, images, pdfs);
              setDraft('');
            }}
          />
        </div>}
      </div>

      {/* ── NOTIFIKASI SINGKAT (gaya sama dengan toast App.tsx) ── */}
      {notice && (
        <div key={notice} className="zl-in absolute top-24 left-1/2 -translate-x-1/2 z-[500] bg-[var(--ac)] text-[var(--at)] px-5 py-2.5 rounded-full text-[13px] font-bold whitespace-nowrap shadow-[0_10px_40px_rgba(0,0,0,0.2)] pointer-events-none max-w-[calc(100%-2rem)] truncate">
          {notice}
        </div>
      )}
    </div>
  );
  // Dipasang di root .app (di luar lapisan halaman yang bergeser), sama seperti LiveVoiceMode: benar-benar menempel ke layar
  const host = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.app') : null;
  return host ? createPortal(view, host) : view;
};
