import { useEffect, useRef, useState } from 'react';
import { collection, addDoc, query, where, onSnapshot, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';

/**
 * Suara + video langsung antar peserta panggilan (WebRTC, tiap pasang peserta tersambung satu-satu).
 *  - Penghubung awal (offer/answer/ICE) lewat Firestore: groupCalls/{groupId}/signals
 *  - Cari alamat: server STUN publik Google (gratis)
 *  - Server cadangan (TURN) OPSIONAL lewat env: VITE_TURN_URL (boleh banyak, pisah koma), VITE_TURN_USER, VITE_TURN_CRED
 * Yang pegang uid lebih kecil membuat offer, jadi tidak pernah tabrakan.
 */
const ICE: RTCIceServer[] = (() => {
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

const STALE_MS = 60000;      // sinyal lebih tua dari ini diabaikan
const MAX_RETRY = 3;

interface Peer {
  pc: RTCPeerConnection;
  audio: RTCRtpTransceiver;
  video: RTCRtpTransceiver;
  ice: RTCIceCandidateInit[];
  tracks: MediaStreamTrack[];
  retries: number;
}

interface Opts {
  groupId?: string;
  selfId?: string;
  peerIds: string[];            // peserta MANUSIA lain yang sedang di panggilan
  active: boolean;
  audioTrack: MediaStreamTrack | null;
  videoTrack: MediaStreamTrack | null;
}

export function useCallRtc({ groupId, selfId, peerIds, active, audioTrack, videoTrack }: Opts) {
  const [remote, setRemote] = useState<Record<string, MediaStream>>({});
  const [videoOn, setVideoOn] = useState<Record<string, boolean>>({});
  const tracksRef = useRef<{ a: MediaStreamTrack | null; v: MediaStreamTrack | null }>({ a: audioTrack, v: videoTrack });
  const apiRef = useRef<{ sync: (ids: string[]) => void; pushTracks: () => void } | null>(null);
  const peerKey = peerIds.join('|');

  // ── sambungan + pendengar sinyal ──
  useEffect(() => {
    apiRef.current = null;
    if (!active || !groupId || !selfId || typeof RTCPeerConnection === 'undefined') return;

    const t0 = Date.now();
    let dead = false;
    let chain: Promise<unknown> = Promise.resolve();
    const col = collection(db, 'groupCalls', groupId, 'signals');
    const peers = new Map<string, Peer>();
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

    const build = (uid: string): Peer => {
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const audio = pc.addTransceiver('audio', { direction: 'sendrecv' });
      const video = pc.addTransceiver('video', { direction: 'sendrecv' });
      audio.sender.replaceTrack(tracksRef.current.a).catch(() => {});
      video.sender.replaceTrack(tracksRef.current.v).catch(() => {});
      const peer: Peer = { pc, audio, video, ice: [], tracks: [], retries: 0 };
      pc.onicecandidate = e => { if (e.candidate) send(uid, 'ice', e.candidate.toJSON()); };
      pc.ontrack = e => {
        if (!peer.tracks.includes(e.track)) peer.tracks = [...peer.tracks, e.track];
        setStream(uid, new MediaStream(peer.tracks));
      };
      pc.onconnectionstatechange = () => {
        if (peers.get(uid) !== peer) return;
        if (pc.connectionState === 'connected') { peer.retries = 0; sendMedia(uid); }
        if (pc.connectionState === 'failed' && !dead && wanted.has(uid) && peer.retries < MAX_RETRY) {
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

    const flush = async (p: Peer) => {
      for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
    };

    const handle = async (s: { from: string; type: string; payload: string }) => {
      if (dead) return;
      let data: any = null;
      try { data = JSON.parse(s.payload); } catch { return; }
      if (s.type === 'offer') {
        close(s.from);
        const p = build(s.from);
        peers.set(s.from, p);
        p.ice.push(...(early.get(s.from) || [])); early.delete(s.from);
        await p.pc.setRemoteDescription(data);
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
          if ((s.at || 0) < t0 - STALE_MS) continue;
          chain = chain.then(() => handle(s)).catch(() => {});
        }
      },
      () => { /* tanpa izin / offline: panggilan tetap jalan tanpa suara teman */ }
    );

    apiRef.current = {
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
          p.audio.sender.replaceTrack(tracksRef.current.a).catch(() => {});
          p.video.sender.replaceTrack(tracksRef.current.v).catch(() => {});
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

  return { remote, videoOn };
}
