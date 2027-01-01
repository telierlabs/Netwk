import { isGroupAdmin } from '../lib/groupAdmin';
import { useState, useEffect, useRef } from 'react';
import { Message, GroupSession, GroupParticipant, AiPolicy } from '../types';
import { formatTimestamp } from '../lib/utils';
import { GenerateContentResponse } from '@google/genai';
import { db, auth } from '../lib/firebase';
import { collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, arrayUnion, getDoc, query, where, arrayRemove } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { useProfile } from './useProfile';
import { useSubscription } from './useSubscription';
import { getClearedAt } from './useGroupPrefs';
import { fetchRealtimeNews } from '../services/newsService';
import { parseChartBlocks, hideChartWhileStreaming } from '../lib/chartBlocks';
import { buildCitations, hideImageSearchWhileStreaming } from '../lib/searchShared';
import { groupSearch } from '../lib/groupSearchStore';
import { tryCreateReminder } from '../lib/reminderIntent';
import type { ChartSpec } from '../lib/chartBlocks';
import { analyzeIntent, buildIntentInstruction, CHAT_INTENT } from '../services/intentService';
import type { Intent } from '../services/intentService';
import { detectVariant } from '../services/narratorService';
import { loadingText } from '../lib/loadingText';
import { classifyCode, ASK_FIRST_RULE } from '../lib/codeRequest';
import { normalizeLang } from '../lib/i18n';
import { CODE_CARD_RULES } from '../lib/codeCards';
import { extractDocsFromText, detectDocRequest, docRequestHint, DOC_FORMAT_PROMPT } from '../lib/docModel';
import { docNote } from '../lib/docNoteStore';
import { normalizeImageFence } from '../lib/searchShared';
import { groupRun } from '../lib/groupRunStore';
import { splitTasks } from '../lib/groupTasks';
import { resolveModel, streamAi, friendlyAiError, AI_MODELS } from '../lib/aiModels';
import { MEDIA_MENTIONS } from '../lib/modelChoice';
import { generateMedia, mediaPlaceholder } from '../lib/runwareMedia';
import { fetchWeb, webContext } from '../lib/webSearch';
import { createResolver, manualCitations, buildMedia, photoCapFor, videoUrlsInText, fetchSite, siteContext, siteLinkCards, fetchFx, fxContext, fxToChart, sourceKey, fetchNewsPool, fetchVideos, videosContext, newsPoolContext, topicWords, cleanNewsKeyword, relevantNews, relevantVideos } from '../lib/media';
import { fetchAnswerEntities } from '../lib/entities';
import { autoChartFromText } from '../lib/autoChart';
import { saveGroupFile } from '../lib/groupFiles';
import { withPastAttachments, loadPastFiles } from '../lib/attachments';
import type { GroupFileRef } from '../lib/groupFiles';
import type { LinkCard, NewsPhoto, VideoHit, PhotoItem } from '../lib/media';
// 🤖 Agent di grup: AI menjalankan aksi di app milik PENGIRIM pesan saja
import { agentConnectedCached, agentSystemPrompt, parseAgentCall, missingApp, agentIsRisky } from '../lib/agent';
import { runAgentAction, hideAgentTag, cancelPendingAgentActions, clearAgentActions, useAgentBusy, looksLikeAgentRequest } from '../lib/agentActions';
// 🤖 BARU: loading khusus jawaban agent (logo app + kalimat status + Alur)
import { agentLoad } from '../lib/agentLoadStore';
// ✅ BARU: kartu gagal lama disembunyikan (dismissed) lewat transaksi, bukan dibuang pakai arrayRemove (rules melarang pesan berkurang)
import { dismissGroupNotices } from '../lib/groupMsg';
// ✅ BARU: judul asli (artikel / video) ikut disimpan di flow.titles, supaya Alur tetap lengkap setelah refresh
import { sourceTitles } from '../components/chat/components/search/FlowSheet';

// Jawaban AI di grup dibaca semua anggota, jadi AI diminta meringkas dan tidak membuka isi pribadi.
const GROUP_AGENT_NOTE = `\n\n[CATATAN GRUP]: Kamu sedang di grup chat, jadi jawabanmu dibaca SEMUA anggota. Aksi agent berjalan di akun milik orang yang mengirim pesan ini saja. Jangan menampilkan isi email atau data pribadi secara lengkap; ringkas seperlunya. Jangan menulis tag AGENT_TOOL kalau tugasmu tidak meminta aksi di app.`;

// HEMAT TOKEN: pesan grup terakhir yang dikirim ke AI (di layar tetap lengkap)
const MAX_GROUP_HISTORY = 15;

// Sumber pencarian yang disimpan di pesan (ringkas biar dokumen grup di Firestore tidak bengkak)
type GroupSource = { title: string; url: string; srcType?: string; redirect?: string };

// ── Aturan pengelolaan AI ──
// 'admin'   → cuma pembuat yang boleh tambah / keluarkan AI (bawaan, juga untuk Collaboration lama)
// 'members' → semua anggota boleh
const getAiPolicy = (g: GroupSession): AiPolicy => (g.aiPolicy === 'members' ? 'members' : 'admin');
const canManageAI = (g: GroupSession, uid?: string | null) =>
  !!uid && (isGroupAdmin(g, uid) || getAiPolicy(g) === 'members');

// ── Anggota BARU hanya melihat chat sejak dia bergabung ──
// Waktu gabung disimpan di entri participants miliknya (joinedAt). Anggota lama / pembuat tidak punya joinedAt → melihat semuanya.
// Pesan lama (sebelum fitur ini) tidak punya `at`, jadi otomatis tersembunyi bagi anggota baru.
// BARU: "Bersihkan obrolan" (disimpan di Firestore groupPrefs/{uid}) bekerja sama: pesan sebelum batas itu disembunyikan.
const JOIN_GRACE_MS = 3000;
function limitToJoin(g: GroupSession, uid: string): GroupSession {
  const me: any = (g.participants || []).find(p => !p.isAI && p.id === uid);
  const joinedAt = Math.max(Number(me?.joinedAt || 0), getClearedAt(uid, g.id));
  if (!joinedAt) return g;
  const all = g.messages || [];
  const seen = all.filter(m => typeof (m as any).at === 'number' && (m as any).at >= joinedAt - JOIN_GRACE_MS);
  let hiddenSize = 0;
  try { if (seen.length !== all.length) hiddenSize = Math.max(0, JSON.stringify(all).length - JSON.stringify(seen).length); } catch { /* abaikan */ }
  // hiddenSize ditambah (bukan ditimpa) supaya aman kalau fungsi ini dipanggil ulang pada grup yang sudah difilter
  return { ...g, messages: seen, joinedAt, hiddenSize: Number((g as any).hiddenSize || 0) + hiddenSize } as GroupSession;
}

export function useGroupChat() {
  const [groupSessions, setGroupSessions] = useState<GroupSession[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [thinkingAI, setThinkingAI] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState(auth.currentUser);

  // ── BARU: nama diambil dari profil terbaru (bukan localStorage yang basi) ──
  const { profile } = useProfile();
  const subState = useSubscription();
  const deepSearch = subState.isActive && (subState.plan === 'plus' || subState.plan === 'pro');   // riset mendalam hanya Plus & Pro
  const srcN = deepSearch ? 10 : 6;
  const profileRef = useRef(profile);
  useEffect(() => { profileRef.current = profile; }, [profile]);
  const getMyName = (fallback: string) =>
    profileRef.current.name?.trim() || auth.currentUser?.displayName || fallback;

  const isSendingRef = useRef(isSending);
  const activeGroupRef = useRef(activeGroupId);
  const localGroupsRef = useRef(groupSessions);
  // Catat Collaboration mana yang info undangannya sudah disinkron (biar nggak nulis berulang)
  const inviteSyncedRef = useRef<Set<string>>(new Set());

  // Keluarkan AI dari Collaboration yang sedang aktif. Boleh kalau admin, atau kalau mode "Setiap anggota".
  // Pakai ref (bukan props) supaya bisa dipanggil dari mana saja, termasuk lewat event.
  const removeAIFromActiveGroup = async (
    participantId: string,
    name?: string
  ): Promise<{ success: boolean; message?: string }> => {
    const groupId = activeGroupRef.current;
    const uid = auth.currentUser?.uid;
    if (!groupId || !uid) return { success: false, message: 'Kolaborasi tidak ditemukan' };

    const group = localGroupsRef.current.find(g => g.id === groupId);
    if (!group) return { success: false, message: 'Kolaborasi tidak ditemukan' };
    if (!canManageAI(group, uid)) return { success: false, message: 'Hanya admin yang bisa mengeluarkan AI' };

    const isTarget = (p: GroupParticipant) =>
      p.isAI && (p.id === participantId || (!!name && p.name === name));
    if (!group.participants.some(isTarget)) return { success: false, message: 'AI ini sudah tidak ada di Kolaborasi' };

    try {
      // Baca dokumen terbaru lalu tulis ulang daftar participants tanpa AI itu
      // (lebih aman daripada arrayRemove yang butuh objek persis sama)
      const ref = doc(db, 'groups', groupId);
      const snap = await getDoc(ref);
      if (!snap.exists()) return { success: false, message: 'Kolaborasi tidak ditemukan' };
      const current = (snap.data().participants || []) as GroupParticipant[];
      await updateDoc(ref, { participants: current.filter(p => !isTarget(p)) });
      return { success: true };
    } catch (e) {
      console.error('Gagal keluarkan AI', e);
      return { success: false, message: 'Gagal mengeluarkan AI, coba lagi' };
    }
  };

  useEffect(() => { const unsub = onAuthStateChanged(auth, u => setCurrentUser(u)); return () => unsub(); }, []);
  useEffect(() => { isSendingRef.current = isSending; }, [isSending]);
  useEffect(() => { activeGroupRef.current = activeGroupId; }, [activeGroupId]);
  // 🤖 kartu izin agent milik grup sebelumnya tidak ikut terbawa
  useEffect(() => { cancelPendingAgentActions(); clearAgentActions(); }, [activeGroupId]);
  // loading disembunyikan selama kartu izin tampil, lalu muncul lagi setelah kartu hilang
  const agentBusy = useAgentBusy(activeGroupId);
  useEffect(() => { localGroupsRef.current = groupSessions; }, [groupSessions]);

  useEffect(() => {
    if (!currentUser) return;
    const q = query(collection(db, 'groups'), where('memberIds', 'array-contains', currentUser.uid));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const firestoreGroups: GroupSession[] = [];
      snapshot.forEach(docSnap => firestoreGroups.push(limitToJoin(docSnap.data() as GroupSession, currentUser.uid)));
      firestoreGroups.sort((a,b) => b.date.localeCompare(a.date));

      // Sinkron info undangan publik (nama, pembuat, foto, deskripsi) — otomatis juga buat grup lama
      firestoreGroups.forEach(g => {
        if (g.createdBy === currentUser.uid && !inviteSyncedRef.current.has(g.id)) {
          inviteSyncedRef.current.add(g.id);
          const me = g.participants.find(p => p.id === currentUser.uid);
          setDoc(
            doc(db, 'groupInvites', g.id),
            {
              title: g.title,
              creatorName: me?.name || getMyName('Kamu'),
              createdBy: g.createdBy,
              description: g.description ?? '',
              avatar: g.avatar ?? null,
            },
            { merge: true }
          ).catch(() => {});
        }
      });

      setGroupSessions(prev => {
        if (isSendingRef.current && activeGroupRef.current) {
          return firestoreGroups.map(cloudGroup => {
            if (cloudGroup.id === activeGroupRef.current) {
              const localGroup = localGroupsRef.current.find(g => g.id === activeGroupRef.current);
              if (!localGroup) return cloudGroup;
              
              const mergedMessages = [...cloudGroup.messages];
              
              const localAiMsg = localGroup.messages[localGroup.messages.length - 1];
              if (localAiMsg && localAiMsg.role === 'assistant' && !cloudGroup.messages.some(m => ((m as any).rid && (localAiMsg as any).rid) ? (m as any).rid === (localAiMsg as any).rid : m.timestamp === localAiMsg.timestamp)) {
                mergedMessages.push(localAiMsg);
              }
              
              return { ...cloudGroup, messages: mergedMessages };
            }
            return cloudGroup;
          });
        }
        return firestoreGroups;
      });
    });

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    const handleProfileUpdate = async (e: any) => {
      const { id, title, description } = e.detail;
      try {
        await updateDoc(doc(db, 'groups', id), { title, description });
        setDoc(
          doc(db, 'groupInvites', id),
          { title, description: description ?? '', createdBy: auth.currentUser?.uid },
          { merge: true }
        ).catch(() => {});
      } 
      catch(err) { console.error("Update group profile failed", err); }
    };

    // ── BARU: foto grup disimpan di dokumen grup → semua anggota bisa lihat ──
    const handleAvatarUpdate = async (e: any) => {
      const { id, avatar } = e.detail; // avatar = string base64 kecil, atau null untuk hapus
      try {
        await updateDoc(doc(db, 'groups', id), { avatar: avatar ?? null });
        setDoc(
          doc(db, 'groupInvites', id),
          { avatar: avatar ?? null, createdBy: auth.currentUser?.uid },
          { merge: true }
        ).catch(() => {});
      }
      catch(err) { console.error("Update group avatar failed", err); }
    };

    // ── BARU: sampul lebar di halaman profil Collaboration ──
    const handleCoverUpdate = async (e: any) => {
      const { id, cover } = e.detail; // cover = string base64 (kompres), atau null untuk hapus
      try { await updateDoc(doc(db, 'groups', id), { cover: cover ?? null }); }
      catch(err) { console.error("Update group cover failed", err); }
    };

    // Popup Kelola AI memanggil ini lewat event; hasilnya dikirim balik lewat callback `done`
    const handleRemoveAI = async (e: any) => {
      const { participantId, name, done } = e.detail || {};
      const res = await removeAIFromActiveGroup(participantId, name);
      done?.(res);
    };

    // Admin mengganti aturan pengelolaan AI ('admin' / 'members')
    const handleAiPolicy = async (e: any) => {
      const { id, aiPolicy, creditMode, creditUsers, done } = e.detail || {};
      const group = localGroupsRef.current.find(g => g.id === id);
      if (!group || !isGroupAdmin(group, auth.currentUser?.uid)) {
        done?.({ success: false, message: 'Hanya admin yang bisa mengubah ini' });
        return;
      }
      if (aiPolicy !== 'admin' && aiPolicy !== 'members') {
        done?.({ success: false, message: 'Pilihan tidak valid' });
        return;
      }
      try {
        const patch: Record<string, any> = { aiPolicy };
        if (creditMode === 'all' || creditMode === 'selected') patch.creditMode = creditMode;
        if (Array.isArray(creditUsers)) patch.creditUsers = creditUsers.filter((x: any) => typeof x === 'string').slice(0, 12);
        await updateDoc(doc(db, 'groups', id), patch);
        done?.({ success: true });
      } catch (err) {
        console.error('Update aiPolicy failed', err);
        done?.({ success: false, message: 'Gagal memperbarui, coba lagi' });
      }
    };

    // ── BARU: setelah "Bersihkan obrolan" (atau batasnya berubah dari perangkat lain),
    // saring ulang pesan grup itu tanpa menunggu snapshot Firestore berikutnya ──
    const handleCleared = (e: any) => {
      const uid = auth.currentUser?.uid;
      const { id } = e.detail || {};
      if (!uid || !id) return;
      setGroupSessions(prev => prev.map(g => (g.id === id ? limitToJoin(g, uid) : g)));
    };

    window.addEventListener('group-profile-updated', handleProfileUpdate);
    window.addEventListener('group-avatar-updated', handleAvatarUpdate);
    window.addEventListener('group-cover-updated', handleCoverUpdate);
    window.addEventListener('group-ai-remove', handleRemoveAI);
    window.addEventListener('group-ai-policy-updated', handleAiPolicy);
    window.addEventListener('group-cleared', handleCleared);
    return () => {
      window.removeEventListener('group-profile-updated', handleProfileUpdate);
      window.removeEventListener('group-avatar-updated', handleAvatarUpdate);
      window.removeEventListener('group-cover-updated', handleCoverUpdate);
      window.removeEventListener('group-ai-remove', handleRemoveAI);
      window.removeEventListener('group-ai-policy-updated', handleAiPolicy);
      window.removeEventListener('group-cleared', handleCleared);
    };
  }, []);

  const activeGroup = groupSessions.find(g => g.id === activeGroupId) || null;

  const createGroup = async (
    title: string,
    options?: { description?: string; aiPolicy?: AiPolicy }
  ) => {
    if (!currentUser || groupSessions.length >= 5) return null;

    const description = options?.description?.trim() || '';
    const aiPolicy: AiPolicy = options?.aiPolicy === 'members' ? 'members' : 'admin';

    // Foto TIDAK disimpan di participants lagi (bikin dokumen bengkak & cepat basi).
    // Nama + foto terbaru dibaca dari publicProfiles/{uid}.
    const newGroup: GroupSession = {
      // ID acak supaya nggak bisa ditebak orang
      id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      title: title || `Collaboration ${groupSessions.length + 1}`,
      description,
      avatar: null,
      cover: null,
      aiPolicy,
      participants: [
        { id: currentUser.uid, name: getMyName('Kamu'), isAI: false, avatar: '' },
        { id: 'ai-gemini', name: 'Gemini', isAI: true, model: 'Gemini 2.5 Flash', avatar: '✦' }
      ],
      messages: [{ role: 'system', content: 'Grup AI dibuat. Anda dapat mengundang teman dan menambahkan AI lainnya.', timestamp: formatTimestamp() }],
      date: formatTimestamp(),
      memberIds: [currentUser.uid],
      createdBy: currentUser.uid
    };

    await setDoc(doc(db, 'groups', newGroup.id), newGroup);
    // Info publik buat halaman undangan (nama, pembuat, tanpa pesan)
    await setDoc(doc(db, 'groupInvites', newGroup.id), {
      title: newGroup.title,
      creatorName: getMyName('Kamu'),
      createdBy: currentUser.uid,
      description,
      avatar: null,
    }).catch(() => {});
    return newGroup.id;
  };

  const addParticipant = async (participant: GroupParticipant) => {
    if (!activeGroupId) return false;
    const group = localGroupsRef.current.find(g => g.id === activeGroupId);
    if (!group || !canManageAI(group, auth.currentUser?.uid)) return false;
    if (group.participants.some(p => p.isAI && p.id === participant.id)) return true; // sudah ada
    try {
      await updateDoc(doc(db, 'groups', activeGroupId), { participants: arrayUnion(participant) });
      return true;
    } catch(e) { console.error(e); return false; }
  };

  const removeParticipant = async (participantId: string) => {
    const res = await removeAIFromActiveGroup(participantId);
    return res.success;
  };

  const joinGroup = async (groupId: string) => {
    if (!currentUser) return { success: false, message: "Belum login" };

    try {
      const groupRef = doc(db, 'groups', groupId);
      const groupSnap = await getDoc(groupRef);

      if (!groupSnap.exists()) return { success: false, message: "Kolaborasi tidak ditemukan" };

      const groupData = groupSnap.data() as GroupSession;
      if (groupData.memberIds?.includes(currentUser.uid)) return { success: true, alreadyMember: true };
      if (groupData.memberIds && groupData.memberIds.length >= 11) return { success: false, message: "Kolaborasi penuh (maks 11 anggota)" };

      const newParticipant = { id: currentUser.uid, name: getMyName('Teman'), isAI: false, avatar: '', joinedAt: Date.now() };

      await updateDoc(groupRef, {
        memberIds: arrayUnion(currentUser.uid),
        participants: arrayUnion(newParticipant)
      });
      return { success: true, alreadyMember: false };
    } catch (e) { console.error(e); return { success: false, message: "Terjadi kesalahan koneksi cloud" }; }
  };

  const leaveGroup = async (groupId: string) => {
    if (!currentUser) return { success: false, message: "Belum login" };
    const group = localGroupsRef.current.find(g => g.id === groupId);
    if (!group) return { success: false, message: "Kolaborasi tidak ditemukan" };
    if (group.createdBy === currentUser.uid) return { success: false, message: "Pembuat tidak bisa keluar." };

    const myParticipant = group.participants.find(p => p.id === currentUser.uid);
    if (!myParticipant) return { success: false, message: "Bukan anggota Kolaborasi" };

    try {
      const groupRef = doc(db, 'groups', groupId);
      await updateDoc(groupRef, {
        memberIds: arrayRemove(currentUser.uid),
        participants: arrayRemove(myParticipant),
        // admin yang keluar juga dicabut dari daftar admin (aturan keamanan mewajibkan admins hanya berisi anggota)
        ...((group.admins || []).includes(currentUser.uid) ? { admins: arrayRemove(currentUser.uid) } : {}),
      });
      if (activeGroupId === groupId) setActiveGroupId(null);
      return { success: true };
    } catch (e) { console.error(e); return { success: false, message: "Gagal keluar" }; }
  };

  const deleteGroup = async (groupId: string) => {
    if (!currentUser) return { success: false, message: "Belum login" };
    const group = localGroupsRef.current.find(g => g.id === groupId);
    if (!group) return { success: false, message: "Kolaborasi tidak ditemukan" };
    if (group.createdBy !== currentUser.uid) return { success: false, message: "Hanya admin yang bisa menghapus" };

    try {
      await deleteDoc(doc(db, 'groups', groupId));
      deleteDoc(doc(db, 'groupInvites', groupId)).catch(() => {});
      if (activeGroupId === groupId) setActiveGroupId(null);
      return { success: true };
    } catch (e) { 
      console.error(e); 
      return { success: false, message: "Gagal menghapus" }; 
    }
  };

  const sentFilesRef = useRef(new Map<string, { images: string[]; pdfs: { data: string; name: string }[] }>());

  const sendGroupMessage = async (inputText: string, images?: string[], pdfs?: { data: string; name: string }[], gate?: () => Promise<boolean>) => {
    const hasPdfs = !!(pdfs && pdfs.length > 0);
    if ((!inputText.trim() && (!images || images.length === 0) && !hasPdfs) || isSending || !activeGroupId || !currentUser) return;

    const currentGroup = localGroupsRef.current.find(g => g.id === activeGroupId);
    if (!currentGroup) return;

    const userName = getMyName('Kamu');

    // Dokumen disimpan di Firestore per potongan (subkoleksi groups/{id}/files); pesan hanya memuat rujukannya.
    let pdfRefs: GroupFileRef[] = [];
    if (hasPdfs) {
      setIsSending(true);
      try {
        for (const p of pdfs!) {
          const mime = /\.pdf$/i.test(p.name) ? 'application/pdf' : 'application/octet-stream';
          pdfRefs.push(await saveGroupFile(activeGroupId, `data:${mime};base64,${p.data}`, p.name));
        }
      } catch (e) {
        console.error('Gagal simpan dokumen', e);
        setIsSending(false);
        window.dispatchEvent(new CustomEvent('group-send-failed', { detail: { reason: 'upload' } }));
        return;
      }
    }

    const userMessage: Message = { 
      role: 'user', 
      content: inputText, 
      images: images || [], 
      ...(pdfRefs.length > 0 ? { pdfs: pdfRefs } : {}),
      timestamp: formatTimestamp(), 
      at: Date.now(),
      senderName: userName,
      senderId: currentUser.uid 
    } as Message;

    // isi file asli disimpan di memori HP pengirim, supaya pertanyaan lanjutan tidak perlu kirim ulang
    if (hasPdfs || (images && images.length > 0)) {
      sentFilesRef.current.set(`${activeGroupId}|${(userMessage as any).at}`, { images: images || [], pdfs: pdfs || [] });
    }

    // Seluruh pesan grup disimpan dalam SATU dokumen Firestore (maks ~1 MB). Kalau lampiran bikin melebihi batas,
    // pesan tidak akan pernah tersimpan dan hilang lagi saat sinkron. Jadi dicek dulu dan pengirim diberi tahu.
    try {
      const used = JSON.stringify(currentGroup.messages || []).length + JSON.stringify(userMessage).length + Number((currentGroup as any).hiddenSize || 0);
      if (used > 940000) {
        setIsSending(false);
        window.dispatchEvent(new CustomEvent('group-send-failed', { detail: { reason: 'size' } }));
        return;
      }
    } catch { /* abaikan */ }

    // cek jatah jalan bersamaan, pesan langsung tampil tanpa menunggu
    const allowed = gate ? gate().catch(() => false) : Promise.resolve(true);
    if (gate) setIsSending(true); // cegah kirim dobel selagi jatah dicek

    setGroupSessions(prev => prev.map(group => group.id === activeGroupId ? { ...group, messages: [...group.messages.filter((m: any) => !m.notice), userMessage] } : group)); // kartu gagal lama hilang bersamaan dengan pesan baru muncul (indeks tidak bergeser)
    
    try { await updateDoc(doc(db, 'groups', activeGroupId), { messages: arrayUnion(userMessage) }); } 
    catch (e) {
      console.error("Gagal kirim ke firebase", e);
      // tidak tersimpan: tarik pesan lokal dan beri tahu, jangan hilang diam-diam
      setGroupSessions(prev => prev.map(group => group.id === activeGroupId ? { ...group, messages: group.messages.filter(m => m !== userMessage) } : group));
      setIsSending(false);
      window.dispatchEvent(new CustomEvent('group-send-failed', { detail: { reason: 'fail' } }));
      return;
    }

    // kartu gagal dari percobaan sebelumnya dibersihkan begitu user mengirim / retry
    if ((currentGroup.messages || []).some((m: any) => m.notice && !m.dismissed)) {
      try { await dismissGroupNotices(activeGroupId); } catch (e) { console.warn('Gagal menyembunyikan pemberitahuan lama', e); }
    }

    // jatah habis / gagal dicek: pesan tetap terkirim ke grup, tapi AI tidak menjawab (toast muncul)
    if (!(await allowed)) { setIsSending(false); return; }

    let sendFinished = false;
    let location: { latitude: number; longitude: number } | undefined;
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => { navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 1500, maximumAge: 600000 }); });
      location = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    } catch (e) { console.warn("Geolocation failed", e); }

    try {
      const aiParticipants = [...currentGroup.participants.filter(p => p.isAI)];
      // model yang disebut tapi belum jadi anggota grup tetap bisa dipanggil
      for (const word of (canManageAI(currentGroup, currentUser.uid) ? inputText.match(/@[a-zA-Z0-9_]+/g) : null) || []) {
        const n = word.slice(1).toLowerCase();
        const known = !!MEDIA_MENTIONS[n] || AI_MODELS.some(m => m.names.includes(n));
        if (known && !aiParticipants.some(p => p.name.toLowerCase().replace(/[^a-z0-9]/g, '') === n)) {
          aiParticipants.push({ id: `ai-${n}`, name: word.slice(1), isAI: true, avatar: n[0].toUpperCase() } as GroupParticipant);
        }
      }
      // Satu pesan bisa memanggil banyak AI: tiap @mention membawa tugasnya sendiri, dijalankan berurutan
      const allTasks = splitTasks<GroupParticipant>(inputText, aiParticipants);
      const mediaOf = (ai: GroupParticipant) => MEDIA_MENTIONS[ai.name.toLowerCase()];
      for (const t of allTasks.filter(t => mediaOf(t.ai))) {
        setIsSending(true);
        setThinkingAI(t.ai.name);
        const prompt = String(t.task || inputText).replace(/@[a-zA-Z0-9_]+/g, '').trim();
        // kartu abu berkilau dulu (hanya di layar ini), lalu diganti hasilnya di tempat yang sama
        // prompt ikut dikirim supaya kartu loading seukuran rasio video yang diminta user (9:16, 3:4, dst.)
        const wait = { role: 'assistant', content: mediaPlaceholder(mediaOf(t.ai), prompt), images: [], timestamp: formatTimestamp(), at: Date.now(), senderName: t.ai.name, rid: `media-${Date.now()}` } as unknown as Message;
        const show = (m: Message) => setGroupSessions(prev => prev.map(group => group.id !== activeGroupId ? group : {
          ...group,
          messages: group.messages.some(x => (x as any).rid === (m as any).rid)
            ? group.messages.map(x => ((x as any).rid === (m as any).rid ? m : x))
            : [...group.messages, m],
        }));
        show(wait);
        const content = await generateMedia(mediaOf(t.ai), prompt, normalizeLang(profileRef.current.lang));
        const mediaMsg = { ...wait, content } as Message;
        show(mediaMsg);
        try { await updateDoc(doc(db, 'groups', activeGroupId), { messages: arrayUnion(mediaMsg) }); } catch (e) { console.error(e); }
      }
      const tasks = allTasks.filter(t => !mediaOf(t.ai));
      const respondingAIs: GroupParticipant[] = tasks.map(t => t.ai);
      const multi = tasks.length > 1;
      
      if (respondingAIs.length === 0) {
        return; 
      }

      // Pengingat lewat @AI di grup → otomatis jadi Automation untuk si pengirim
      if (!(images && images.length > 0) && !hasPdfs) {
        const plainText = inputText.replace(/@[a-zA-Z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
        const ai0 = respondingAIs[0];
        setIsSending(true);
        setThinkingAI(ai0.name);
        const rem = await tryCreateReminder(plainText, { groupId: activeGroupId, aiName: ai0.name, aiModel: ai0.model });
        if (rem.handled) {
          const remMsg = JSON.parse(JSON.stringify({ role: 'assistant', content: rem.reply || 'Jadwal dibuat.', images: [], timestamp: formatTimestamp(), at: Date.now(), senderName: ai0.name, aiModel: ai0.model, rid: `rem-${Date.now()}`, ...(rem.card ? { scheduleCard: rem.card } : {}) })) as Message;
          setGroupSessions(prev => prev.map(group => group.id === activeGroupId ? { ...group, messages: [...group.messages, remMsg] } : group));
          try { await updateDoc(doc(db, 'groups', activeGroupId), { messages: arrayUnion(remMsg) }); } catch (e) { console.error(e); }
          return;
        }
      }

      setIsSending(true);
      // pesan pemberitahuan (AI gagal menjawab) tidak ikut jadi konteks AI berikutnya
      let conversationHistory = [...currentGroup.messages.filter(m => !(m as any).notice && !(m as any).deleted), userMessage];

      // Siapa yang menanggung pemakaian AI: admin (mode "Hanya admin") atau yang menyebut AI (mode "Setiap anggota").
      // Untuk sekarang cuma dicatat di tiap jawaban AI, belum ada penagihan.
      const chargedTo =
        getAiPolicy(currentGroup) === 'admin'
          ? (currentGroup.createdBy || currentUser.uid)
          : currentUser.uid;

      // ── PEMAHAMAN PESAN: sama dengan chat pribadi (model menilai chat biasa vs pencarian / penjelasan) ──
      const plain = inputText.replace(/@[a-zA-Z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
      let newsContext = '';
      let manualSources: GroupSource[] = [];
      let newsQueries: string[] = [];
      let isGNewsSuccess = false;
      let fxChart: ChartSpec | null = null;
      let siteCards: LinkCard[] = [];
      let newsPool: NewsPhoto[] = [];
      let videoHits: VideoHit[] = [];
      let coreWords: string[] = [];
      const gid = activeGroupId;
      const startAi = respondingAIs[0].name;

      // Selagi pesan dipahami, loading chat biasa (helix 2 titik) tampil dulu
      setThinkingAI(startAi);
      const sendStartedAt = Date.now();
      let narrated = false;

      const hasImages = !!(images && images.length > 0);
      const recentContext = conversationHistory.slice(-5, -1)
        .filter(m => m.role !== 'system')
        .map(m => `${m.senderName || (m.role === 'assistant' ? 'AI' : 'User')}: ${(m.content || '').slice(0, 200)}`)
        .join('\n');
      const lang = normalizeLang(profileRef.current.lang);
      const codeOf = (text: string) => classifyCode(text, currentGroup.messages.filter((m: any) => !m.notice && !m.deleted));
      const variantText = (v: 'code' | 'image' | 'doc', text: string) => loadingText(lang, v === 'code' && codeOf(text).kind === 'write' ? 'write' : v);
      const loadVariant = detectVariant('', hasImages, hasPdfs) || (codeOf(multi ? tasks[0].task : plain).kind ? 'code' : null);
      // minta dibuatkan dokumen → helix + satu kalimat singkat dari model
      // semua AI yang dipanggil langsung tampil loading serentak (antri) — yang dapat giliran berganti jadi "bekerja"
      groupRun.start(gid, tasks.map(t => t.ai.name));
      // teks loading dari template sesuai bahasa tampilan; chat santai tanpa teks
      if (multi) tasks.forEach(t => {
        const v = detectDocRequest(t.task) ? 'doc' as const : codeOf(t.task).kind ? 'code' as const : null;
        if (v) groupRun.setNote(gid, t.ai.name, variantText(v, t.task));
      });
      if (loadVariant) {
        groupSearch.set({ groupId: gid, ai: startAi, prompt: plain, topic: variantText(loadVariant, multi ? tasks[0].task : plain), stage: 'understand', queries: [], sources: [], notes: [], variant: loadVariant });
      }
      // Tiap tugas dipahami sendiri-sendiri (paralel). Riset berita/situs/kurs/video cuma dijalankan untuk AI pertama yang tugasnya mencari info.
      // 🤖 app yang tersambung dicek lebih dulu: pesan yang jelas meminta aksi di app tidak perlu pencarian berita / web
      const hasFiles = hasImages || hasPdfs;
      const agentConnected = hasFiles ? {} : await agentConnectedCached();
      const agentOn = Object.values(agentConnected).some(Boolean);
      const intents0: Intent[] = hasFiles
        ? tasks.map(() => ({ ...CHAT_INTENT }))
        : await Promise.all(tasks.map(t => detectDocRequest(multi ? t.task : plain) ? Promise.resolve({ ...CHAT_INTENT, search: true }) : codeOf(multi ? t.task : plain).vague ? Promise.resolve({ ...CHAT_INTENT }) : (missingApp(multi ? t.task : plain, agentConnected) || (agentOn && looksLikeAgentRequest(multi ? t.task : plain))) ? Promise.resolve({ ...CHAT_INTENT }) : analyzeIntent(multi ? t.task : plain, recentContext)));
      const intents: Intent[] = deepSearch ? intents0 : intents0.map(x => ({ ...x, deep: false, queries: x.queries.slice(0, 2) }));
      const researchIdx = Math.max(0, intents.findIndex(x => x.kind === 'info'));
      const intent: Intent = intents[researchIdx];
      const researchAi = tasks[researchIdx].ai.id;
      const flowRef = { notes: [] as string[], queries: [] as string[] };
      // baris temuan di loading = JUDUL ASLI dari sumber (tanpa panggilan AI)
      const runNarrate = (titles: string[]) => {
        if (narrated || intent.kind !== 'info' || titles.length < 2) return;
        narrated = true;
        flowRef.notes = titles.slice(0, 3);
        groupSearch.patch({ notes: flowRef.notes });
      };

      if (intent.kind === 'info') {
        // helix berganti ke label nama AI + 3 titik + kalimat hidup
        flowRef.queries = intent.queries.slice(0, 3);
        groupSearch.set({ groupId: gid, ai: startAi, prompt: plain, topic: loadingText(lang, intent.fx ? 'fx' : intent.video ? 'video' : intent.news ? 'news' : 'info'), stage: 'search', queries: flowRef.queries, sources: [], notes: [], variant: null });
      }

      const rq = multi ? tasks[researchIdx].task : plain; // teks tugas pemilik riset
      const isNewsQuery = intent.news && !intent.domain;

      const [siteData, fxData, vids] = await Promise.all([
        intent.domain ? fetchSite(intent.domain) : Promise.resolve(null),
        intent.fx ? fetchFx(intent.fx.base, intent.fx.quote, intent.fx.days) : Promise.resolve(null),
        (intent.kind === 'info' && (intent.video || intent.deep || (intent.subject === 'entity' && !intent.news))) ? fetchVideos(intent.queries.find(q => !/^site:/i.test(q)) || rq.slice(0, 80)) : Promise.resolve([] as VideoHit[]),
      ]);
      // kata inti topik dihitung SEBELUM video disaring (dulu dihitung sesudahnya)
      coreWords = topicWords(intent.queries.filter(q => !/^site:/i.test(q)), intent.topic);
      if (coreWords.length === 0) coreWords = topicWords(rq);
      // ✅ BARU: kata kunci pencarian video tampil di Alur ("Mencari"), sama seperti alur berita.
      // Dipakai kalau model tidak memberi kata kunci (mis. pesan panjang berbahasa Inggris) — pakai kata kunci yang benar-benar dipakai mencari video.
      if (intent.kind === 'info' && flowRef.queries.length === 0 && vids.length > 0) {
        flowRef.queries = [(intent.queries.find(q => !/^site:/i.test(q)) || rq.slice(0, 80)).trim()];
        groupSearch.patch({ queries: flowRef.queries });
      }
      if (vids.length > 0) { videoHits = vids; newsContext += videosContext(vids); }
      // 🔧 FIX: judul video ikut masuk daftar sumber (link YouTube asli), supaya "Alur" (popup) dan loading ikut menampilkannya.
      // Aturan pilihnya SAMA dengan buildMedia (relevantVideos), jadi yang tampil di Alur = yang jadi kartu video di jawaban.
      if (vids.length > 0) {
        const relVids = relevantVideos(vids, coreWords);
        const shownVids = (relVids.length > 0 || !intent.video ? relVids : vids.slice(0, 3)).slice(0, intent.video ? 6 : 3);
        if (shownVids.length > 0) {
          manualSources = [...manualSources, ...shownVids.map(v => ({ title: v.title, url: `https://www.youtube.com/watch?v=${v.id}`, srcType: 'web' }))];
          groupSearch.patch({ sources: manualSources.map(x => ({ title: x.title, url: x.url })) });
          groupSearch.bump('read');
          runNarrate(shownVids.map(v => v.title));
        }
      }
      if (siteData && siteData.items.length > 0) {
        newsContext += siteContext(siteData);
        manualSources = [...manualSources, ...siteData.items.map(it => ({ title: it.title, url: it.url, srcType: 'web' }))];
        siteCards = siteLinkCards(siteData);
        groupSearch.patch({ sources: manualSources.map(x => ({ title: x.title, url: x.url })) });
        groupSearch.bump('read');
      }
      if (fxData) {
        newsContext += fxContext(fxData);
        fxChart = fxToChart(fxData); // grafik dari data kurs asli
      }

      if (isNewsQuery) {
        const modelQuery = intent.queries.find(q => !/^site:/i.test(q));
        let kw = cleanNewsKeyword(modelQuery || rq); // buang kata obrolan, sisakan topiknya
        newsQueries = [kw === '' ? 'berita terkini Indonesia' : `berita ${kw}`];
        if (intent.queries.length === 0) { flowRef.queries = newsQueries; groupSearch.patch({ queries: newsQueries }); }
        try {
          // GNews + RSS media besar bersamaan: dua-duanya artikel asli (judul + foto artikelnya sendiri)
          const [articles, rss] = await Promise.all([
            fetchRealtimeNews(kw || 'indonesia OR nasional OR trending').catch(() => [] as any[]),
            fetchNewsPool(kw).catch(() => [] as NewsPhoto[]),
          ]);
          const seenUrl = new Set<string>();
          const pool: NewsPhoto[] = [];
          for (const a of (articles || []) as any[]) {
            if (!a?.url || seenUrl.has(a.url)) continue;
            seenUrl.add(a.url);
            pool.push({ title: a.title, url: a.url, image: a.image || undefined, site: a.source?.name || '', description: a.description });
          }
          for (const r of rss) { if (!seenUrl.has(r.url)) { seenUrl.add(r.url); pool.push(r); } }
          const rel = relevantNews(pool, coreWords); // hanya berita yang membahas topik yang ditanyakan
          pool.length = 0; pool.push(...rel);
          if (pool.length > 0) {
            newsPool = pool;
            newsContext += newsPoolContext(pool);
            manualSources = [...manualSources, ...pool.slice(0, srcN).map(a => ({ title: a.title, url: a.url, srcType: 'web' }))];
            isGNewsSuccess = true;
            groupSearch.patch({ sources: manualSources.map(x => ({ title: x.title, url: x.url })) });
            groupSearch.bump('read');
            runNarrate(pool.slice(0, Math.min(8, srcN)).map(a => a.title));
          }
        } catch (e) { console.error(e); }
      }

      // Pencarian web umum lewat mesin sendiri (gratis), kalau belum ada data dari berita / situs / kurs
      if (intent.kind === 'info' && intent.search && newsPool.length === 0 && !siteData && !fxData) {
        const hits = await fetchWeb(intent.queries.find(q => !/^site:/i.test(q)) || rq);
        if (hits.length > 0) {
          newsContext += webContext(hits);
          manualSources = [...manualSources, ...hits.map(h => ({ title: h.title, url: h.url, srcType: 'web' }))];
          groupSearch.patch({ sources: manualSources.map(x => ({ title: x.title, url: x.url })) });
          groupSearch.bump('read');
          runNarrate(hits.map(h => h.title));
        }
      }

      // Instruksi dinamis (foto tersebar, bedah mendalam, tautan resmi, video, domain, kurs) — kosong untuk chat biasa
      // Instruksi dinamis milik AI pemilik riset (foto tersebar, bedah mendalam, tautan resmi, video, domain, kurs)
      // konteks untuk memilih aturan (rumus / Arab / diagram / grafik) yang perlu saja
      const ruleContext = currentGroup.messages.filter((m: any) => m.role !== 'system' && !m.notice && !m.deleted).slice(-3).map(m => String(m.content || '').slice(0, 600)).join('\n');
      const researchInstruction = buildIntentInstruction(intent, { userText: `${ruleContext}\n${rq}`, hasSiteData: !!siteData && siteData.items.length > 0, hasFxChart: !!fxChart, hasNewsData: newsPool.length > 0, hasVideoData: videoHits.length > 0 });

      // 🤖 AGENT di grup: SEMUA aksi (termasuk baca) wajib disetujui lewat kartu, karena hasilnya tampil ke seluruh anggota.
      // daftar aksi agent panjang (±1000 token): hanya dikirim kalau pesan / obrolan terakhir menyangkut app
      const APP_ANY_RE = /\b(e-?mail|gmail|surel|inbox|kotak masuk|draft|drive|google docs?|spreadsheet|sheets?|kalender|calendar|jadwal|github|repo|repository|issue|pull request|commit|notion|canva|slack|outlook|youtube|instagram|reddit|discord|whatsapp|figma|vercel|netlify)\b/i;
      const agentNeeded = agentOn && (looksLikeAgentRequest(plain) || APP_ANY_RE.test(plain) || APP_ANY_RE.test(ruleContext));
      const agentPromptText = agentNeeded ? agentSystemPrompt(agentConnected) + GROUP_AGENT_NOTE : '';

      for (let idx = 0; idx < tasks.length; idx++) {
        const ai = tasks[idx].ai;
        const myTask = tasks[idx].task;
        const model = resolveModel(ai.name);
        const isOwner = ai.id === researchAi;
        const aiIntent: Intent = isOwner ? intent : (multi ? intents[idx] : intent);
        const aiPlain = multi ? myTask : plain;
        // tiap AI punya catatan alur sendiri; pemilik riset memakai yang diisi saat riset
        const flowState = isOwner ? flowRef : { notes: [] as string[], queries: [] as string[] };
        const aiVariant = idx === 0 ? loadVariant : (hasImages ? null : codeOf(aiPlain).kind ? 'code' as const : null);
        // lanjutan permintaan dokumen ("bikin 2 desain berbeda lengkap foto") tanpa kata dokumen → tetap dokumen
        const prevAiMsg: any = [...currentGroup.messages].reverse().find((m: any) => m.role === 'assistant' && !m.notice && !m.deleted);
        const prevTag = /\[GENERATE_(PDF|DOCS|EXCEL|PPT):/.exec(prevAiMsg?.content || '');
        const followUpDoc = prevTag && aiPlain.length < 160 && /\b(desain|design|versi|tema|warna|gaya|template|layout|tampilan|revisi|ubah|ganti|perbaiki|lagi|ulang|berbeda|beda|lain|variasi|foto|gambar|ilustrasi|rapi|rapih)\b/i.test(aiPlain)
          ? ({ PPT: 'presentasi', PDF: 'dokumen PDF', EXCEL: 'spreadsheet', DOCS: 'dokumen Word' } as Record<string, string>)[prevTag[1]] : null;
        const aiDocKind = hasImages ? null : (detectDocRequest(aiPlain) || followUpDoc);
        const intentInstruction = isOwner ? researchInstruction : buildIntentInstruction(aiIntent, { userText: `${ruleContext}\n${aiPlain}`, hasSiteData: false, hasFxChart: false, hasNewsData: false, hasVideoData: false });
        const myNews = isOwner ? newsContext : '';
        const needsSearch = aiIntent.search;
        const mySources: GroupSource[] = isOwner ? manualSources : [];
        const myPool = isOwner ? newsPool : [];
        const mySite = isOwner ? siteCards : [];
        const myFx = isOwner ? fxChart : null;
        const myVideos = isOwner ? videoHits : [];
        // id unik: timestamp hanya akurat per menit, jadi pesan di menit yang sama bisa tertukar
        const rid = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        let startedTs = '';
        let narratedAi = isOwner ? narrated : false;
        const runNarrateAi = (titles: string[]) => {
          if (narratedAi || aiIntent.kind !== 'info' || titles.length < 2) return;
          narratedAi = true; narrated = narrated || isOwner;
          flowState.notes = titles.slice(0, 3);
          groupSearch.patch({ notes: flowState.notes });
        };
        const topicLabel = loadingText(lang, aiIntent.fx ? 'fx' : aiIntent.video ? 'video' : aiIntent.news ? 'news' : 'info');

        agentLoad.clear(gid); // langkah agent milik AI sebelumnya tidak ikut terbawa
        setThinkingAI(ai.name);
        groupRun.setStatus(gid, ai.name, 'working');
        if (aiDocKind) {
          docNote.start(gid);
          docNote.set(gid, loadingText(lang, 'doc'));
        } else docNote.clear(gid);
        if (aiIntent.kind === 'info') {
          groupSearch.set({
            groupId: gid, ai: ai.name, prompt: aiPlain, topic: topicLabel,
            stage: mySources.length > 0 ? 'read' : 'search',
            queries: aiIntent.queries.length > 0 ? aiIntent.queries.slice(0, 3) : (isOwner && newsQueries.length > 0 ? newsQueries : (isOwner && flowState.queries.length > 0 ? flowState.queries : (aiPlain ? [aiPlain.slice(0, 60)] : []))),
            sources: mySources.map(x => ({ title: x.title, url: x.url })),
            notes: flowState.notes, variant: null,
          });
        } else if (aiVariant) {
          groupSearch.set({ groupId: gid, ai: ai.name, prompt: aiPlain, topic: variantText(aiVariant, aiPlain), stage: 'understand', queries: [], sources: [], notes: [], variant: aiVariant });
        } else {
          groupSearch.set(null);
        }

        try {
        const groupDesc = currentGroup.description ? `Deskripsi grup: ${currentGroup.description}` : '';
        const systemPrompt = `Kamu adalah ${ai.name}. Kamu sedang berada di sebuah grup chat bernama "${currentGroup.title}". ${groupDesc}
Daftar peserta grup saat ini: ${currentGroup.participants.map(p => p.name).join(', ')}.
INSTRUKSI SANGAT KETAT UNTUKMU:
1. Jawab HANYA untuk bagianmu saja sebagai ${ai.name}.
2. DILARANG KERAS menuliskan percakapan atau membuat jawaban atas nama AI lain (seperti ChatGPT, Claude, dll).
3. DILARANG KERAS memulai jawabanmu dengan namamu sendiri seperti "[${ai.name}]: ". Langsung tulis saja isi jawabanmu.${multi ? `
4. Dalam pesan ini ${tasks.length} AI dipanggil sekaligus dan bekerja BERURUTAN. TUGASMU (${ai.name}): "${myTask}". Kerjakan HANYA tugas itu; jangan mengerjakan tugas AI lain.
5. Tugas AI lain: ${tasks.filter(t => t.ai.id !== ai.id).map(t => `${t.ai.name} → "${t.task}"`).join('; ')}.
6. Jawaban AI yang sudah tampil di percakapan ini adalah BAHAN KERJAMU: pakai isinya sebagai dasar, jangan diulang mentah-mentah. ${idx < tasks.length - 1 ? 'AI berikutnya akan memakai jawabanmu, jadi buat lengkap dan jelas.' : ''}
7. Buat dokumen (PDF/Word/PPT/Excel) HANYA kalau tugasmu sendiri memintanya.` : ''}
Keunggulanmu sebagai ${model.label}: ${model.strengths}. Peran utamamu: ${model.role}.`;

        // Riwayat dibatasi, tapi pesan user giliran ini selalu ikut
        const chatOnly = conversationHistory.filter(m => m.role !== 'system');
        let from = Math.max(0, Math.min(chatOnly.length - MAX_GROUP_HISTORY, chatOnly.indexOf(userMessage)));
        while (from < chatOnly.indexOf(userMessage) && chatOnly[from].role === 'assistant') from++;
        const recent = chatOnly.slice(from);

        // Instruksi grup SELALU dikirim paling depan (anggota baru / habis bersihkan obrolan tidak melihat pesan sistem)
        const formattedMessages: any[] = [{ role: 'user', content: systemPrompt }, ...recent.map(m => {
          const prefix = m.senderName ? `[${m.senderName}]: ` : '';
          const docNames = (m as any).pdfs && (m as any).pdfs.length > 0 ? `\n[Dokumen terlampir: ${(m as any).pdfs.map((p: any) => p.name).join(', ')}]` : '';
          return { role: m.role === 'assistant' ? 'assistant' : 'user', content: `${prefix}${m.content}${docNames}` };
        })];

        // Tambahan untuk pesan user giliran ini: data nyata + instruksi
        const wantsDoc = !!aiDocKind || /\b(pdf|docx|word|excel|xlsx|spreadsheet|ppt|pptx|powerpoint|presentasi|slide|dokumen|makalah|proposal)\b/i.test(aiPlain);
        const mine = recent.indexOf(userMessage) + 1;
        formattedMessages[mine] = { ...formattedMessages[mine], content: formattedMessages[mine].content + (multi ? `\n\n[TUGAS KHUSUS UNTUKMU, ${ai.name}: ${myTask}]` : '') + (wantsDoc ? `\n\n${DOC_FORMAT_PROMPT}` : '') + (aiDocKind ? `${docRequestHint(aiPlain)}\n\n[PENTING: ini permintaan dokumen. JANGAN pakai [GENERATE_IMAGE]. Ilustrasi / foto dibuat dengan baris @img di dalam dokumen. Setelah tag penutup dokumen, WAJIB tulis 1-2 kalimat penutup.]` : '') + (!aiDocKind && codeOf(aiPlain).kind ? `\n\n${CODE_CARD_RULES}` : '') + (!aiDocKind && codeOf(aiPlain).vague ? ASK_FIRST_RULE : '') + myNews + intentInstruction + agentPromptText + (!hasFiles && !aiDocKind && missingApp(aiPlain, agentConnected) ? `\n\n[PENTING]: User minta membuka ${missingApp(aiPlain, agentConnected)}, tapi ${missingApp(aiPlain, agentConnected)} belum terbaca tersambung. Jawab singkat saja: minta user mengecek / menyambungkannya di menu Konektor. JANGAN mencari berita, JANGAN mengarang isi, JANGAN membahas hal lain.` : '') };

        // Foto & dokumen ikut dianalisis AI, termasuk yang dikirim di pesan sebelumnya
        const past = await loadPastFiles(recent.slice(0, recent.indexOf(userMessage)).map((m: any) => ({ ...m, ...sentFilesRef.current.get(`${gid}|${m.at}`) })));
        const attachments = withPastAttachments(past, (images || []).filter(x => x.startsWith('data:')), pdfs || []);
        formattedMessages[mine].content += attachments.note;

        const stream = await streamAi(model, formattedMessages, needsSearch, location, attachments);
        let fullText = "";
        let displayedText = ""; 

        // ── data sumber / sitasi (sama seperti useChat) ──
        const sources: GroupSource[] = [...mySources];
        const uriToIndex = new Map<string, number>();
        let lastSupports: any[] = [];
        let lastChunkList: any[] = [];
        let lastQueriesKey = '';
        const resolver = createResolver(); // ikuti link sumber → gambar utama / video, selagi jawaban diketik
        
        const aiMessage: Message = { role: 'assistant', content: '', images: [], timestamp: formatTimestamp(), at: Date.now(), senderName: ai.name, aiModel: ai.model, chargedTo, rid } as Message;

        startedTs = aiMessage.timestamp;
        setGroupSessions(prev => prev.map(group => group.id === activeGroupId ? { ...group, messages: [...group.messages, aiMessage] } : group));

        const updateAiLocal = (patch: Partial<Message>) =>
          setGroupSessions(prev => prev.map(group => group.id === gid ? {
            ...group,
            messages: group.messages.map(m => (m.role === 'assistant' && (m as any).rid === rid) ? { ...m, ...patch } : m),
          } : group));
        // blok ```chart di DALAM tag dokumen harus utuh (dipakai kartu dokumen); yang di luar tag diproses seperti biasa
        const hideOutsideDoc = (t: string) => {
          const ex = extractDocsFromText(t);
          const hide = (x: string) => hideImageSearchWhileStreaming(hideChartWhileStreaming(normalizeImageFence(x, false)));
          if (!ex) return hide(t);
          const last = ex.docs[ex.docs.length - 1];
          if (!last.complete) return t;
          const closeTag = `[/GENERATE_${last.kind}]`;
          const end = t.lastIndexOf(closeTag) + closeTag.length;
          return t.slice(0, end) + hide(t.slice(end));
        };
        const stripName = (t: string) => t.replace(new RegExp(`^\\[?${ai.name}\\]?:?\\s*`, 'i'), '');

        // ── Efek ngetik: timer terpisah dari stream (sama seperti chat pribadi) ──
        // Teks mengalir halus mengejar antrean, dan setelah stream selesai sisanya dikuras cepat.
        const aiStartedAt = idx === 0 ? sendStartedAt : Date.now();
        let flowSet = false;
        let thinkSecs = 0;
        const makeFlow = () => {
          const agentSteps = agentLoad.steps(gid);
          if (aiIntent.kind !== 'info' && !aiVariant && !aiDocKind && agentSteps.length === 0) return null;
          return {
            secs: thinkSecs || Math.max(1, Math.round((Date.now() - aiStartedAt) / 1000)),
            topic: aiIntent.kind === 'info' ? topicLabel : '',
            queries: flowState.queries,
            notes: flowState.notes,
            titles: aiIntent.kind === 'info' ? sourceTitles(sources) : [], // ✅ judul asli (artikel / video) ikut tersimpan di pesan
            mode: 'auto', // ikon "Berpikir" sama seperti chat pribadi
            ...(aiIntent.kind !== 'info' && aiVariant ? { variant: aiVariant } : {}),
            ...(agentSteps.length > 0 ? { agent: { steps: agentSteps } } : {}),
          };
        };
        // Jawaban pencarian / penjelasan: tidak diketik bertahap. Loading tetap tampil sampai teks, pil sumber dan foto siap, lalu muncul bersamaan.
        const holdReveal = aiIntent.kind === 'info' && !aiDocKind && !aiVariant;
        let typeTarget = '';
        let streamDone = false;
        let lastTick = performance.now();
        let budget = 0;
        const typer = setInterval(() => {
          const now = performance.now();
          const dt = Math.min(now - lastTick, 1000);
          lastTick = now;
          if (holdReveal) { displayedText = typeTarget; return; }
          if (displayedText.length > typeTarget.length) displayedText = typeTarget;
          const backlog = typeTarget.length - displayedText.length;
          if (backlog <= 0) return;
          // Jawaban kode: teks penjelasan cepat, sama seperti chat pribadi
          const cps = aiVariant === 'code' && !aiDocKind
            ? (streamDone ? Math.max(backlog / 0.12, 1500) : Math.min(Math.max(backlog / 0.35, 300), 6000))
            : streamDone ? Math.max(backlog / 0.35, 150) : Math.min(Math.max(backlog / 1.2, 40), 2000);
          budget += cps * (dt / 1000);
          const n = Math.floor(budget);
          if (n < 1) return;
          budget -= n;
          displayedText = typeTarget.slice(0, displayedText.length + n);
          if (!flowSet) { flowSet = true; thinkSecs = Math.max(1, Math.round((Date.now() - aiStartedAt) / 1000)); const fl = makeFlow(); updateAiLocal(fl ? ({ content: displayedText, flow: fl } as any) : { content: displayedText }); }
          else updateAiLocal({ content: displayedText });
        }, 50);

        try {
          for await (const chunk of stream) {
            const c = chunk as GenerateContentResponse;
            fullText += c.text || "";

            // Data pencarian dari Gemini → kartu loading + sitasi
            const gm: any = c.candidates?.[0]?.groundingMetadata;
            if (gm?.groundingChunks?.length) lastChunkList = gm.groundingChunks;
            if (gm?.groundingSupports?.length) lastSupports = gm.groundingSupports;
            if (Array.isArray(gm?.webSearchQueries) && gm.webSearchQueries.length > 0) {
              const qs: string[] = gm.webSearchQueries.filter((q: any) => typeof q === 'string' && q.trim()).slice(0, 4);
              const key = qs.join('|');
              if (qs.length > 0 && key !== lastQueriesKey) { lastQueriesKey = key; flowState.queries = qs; groupSearch.patch({ queries: qs }); }
            }
            const chunks = gm?.groundingChunks;
            if (chunks) {
              const existingUrls = new Set(sources.map(x => x.url));
              chunks.forEach((ch: any) => {
                const uri = ch.web?.uri || '';
                if (ch.web && uri && !uriToIndex.has(uri) && !existingUrls.has(uri)) {
                  let url = uri;
                  const isRedirect = uri.includes('vertexaisearch');
                  if (isRedirect) url = `https://www.google.com/search?q=${encodeURIComponent(ch.web.title?.split(/[-|]/)[0].trim() || '')}`;
                  sources.push({ title: ch.web.title || 'Ref', url, srcType: 'web', ...(isRedirect ? { redirect: uri } : {}) });
                  existingUrls.add(url);
                  uriToIndex.set(uri, sources.length - 1);
                }
              });
              groupSearch.patch({ sources: sources.map(x => ({ title: x.title, url: x.url })) });
              groupSearch.bump('read');
              resolver.request(sources.slice(mySources.length).map(sourceKey));
              if (sources.length >= 2) runNarrateAi(sources.map(x => x.title).filter(t => t && !/^(ref|[a-z0-9-]+\.[a-z.]+)$/i.test(t)));
            }
            groupSearch.bump('write');

            // Blok grafik & foto yang belum selesai disembunyikan dulu; tag aksi agent tidak pernah ditampilkan
            // 🤖 tag aksi agent muncul → teks pembuka tidak ditampilkan (loading agent yang tampil)
            typeTarget = (agentOn && fullText.includes('[AGENT_TOOL:')) ? '' : hideAgentTag(hideOutsideDoc(stripName(fullText)));
          }
          streamDone = true;
          // tunggu sisa antrean selesai diketik (maksimal 15 detik)
          const t0 = Date.now();
          while (displayedText.length < typeTarget.length && Date.now() - t0 < 15000) {
            await new Promise(r => setTimeout(r, 40));
          }
        } finally {
          clearInterval(typer);
        }

        // 🤖 AGENT di grup (maks 3 putaran): kartu izin muncul untuk SETIAP aksi, lalu hasilnya diringkas AI ke grup.
        if (agentOn) {
          const cardNote = (profileRef.current.lang && profileRef.current.lang !== 'id')
            ? 'The result will be shown in the group, visible to every member.'
            : 'Hasilnya akan tampil di grup dan terlihat semua anggota.';
          let call = parseAgentCall(fullText);
          let agentHistory: any[] = formattedMessages;
          for (let round = 0; call && round < 3; round++) {
            const toolName = call.tool;
            // sembunyikan loading lain selama kartu izin tampil (muncul lagi sendiri setelah kartu hilang)
            groupSearch.set(null);
            docNote.clear(gid);
            agentLoad.begin(gid, toolName, ai.name);
            const ran = await runAgentAction(toolName, call.args, { chatId: gid, forceApproval: true, note: cardNote });
            agentLoad.end(gid, ran.ok);
            if (!ran.ok) {
              fullText = ran.reason === 'rejected'
                ? 'Oke, aksinya dibatalkan. Tidak ada yang diubah.'
                : (agentIsRisky(toolName) ? 'Maaf, aksinya belum berhasil. Cek dulu di app-nya sebelum coba lagi ya.' : 'Maaf, aku belum berhasil membukanya barusan. Coba kirim sekali lagi ya.');
              call = null;
              break;
            }
            agentHistory = [
              ...agentHistory,
              { role: 'assistant', content: call.raw },
              { role: 'user', content: `[HASIL AKSI AGENT]\nHasil ${toolName}: ${ran.result}\n\nJelaskan hasilnya ke grup dengan bahasa biasa dan RINGKAS. Jangan tulis isi pribadi secara lengkap. Jangan tulis tag AGENT_TOOL lagi kecuali butuh aksi lanjutan.` },
            ];
            try {
              const next = await Promise.race([
                (async () => {
                  const s2 = await streamAi(model, agentHistory, false, location);
                  let t2 = '';
                  for await (const ch of s2) t2 += (ch as GenerateContentResponse).text || '';
                  if (!t2.trim()) throw new Error('jawaban kosong');
                  return t2;
                })(),
                new Promise<string>((_, rej) => setTimeout(() => rej(new Error('timeout 25 dtk')), 25000)),
              ]);
              fullText = next;
              call = parseAgentCall(next);
            } catch (e) {
              console.error('[Cylen] Ringkasan hasil aksi gagal dibuat', e);
              fullText = 'Sudah dijalankan, tapi ringkasannya belum bisa ditampilkan. Cek langsung di app-nya ya.';
              call = null;
            }
          }
          if (!hideAgentTag(fullText).trim()) fullText = 'Aksinya sudah diproses.';
        }
        
        // ── Teks final: grafik diambil dari teks SEBELUM sitasi dihitung (posisi pil tetap pas) ──
        const rawFinalText = normalizeImageFence(hideAgentTag(stripName(fullText)), true);
        const exFinalDoc = extractDocsFromText(rawFinalText);
        const lastDoc = exFinalDoc ? exFinalDoc.docs[exFinalDoc.docs.length - 1] : null;
        let finalCleanText: string;
        let charts: ChartSpec[];
        let placedCharts: { spec: ChartSpec; after: number }[] = [];
        if (exFinalDoc && lastDoc && lastDoc.complete) {
          const end = rawFinalText.lastIndexOf(`[/GENERATE_${lastDoc.kind}]`) + `[/GENERATE_${lastDoc.kind}]`.length;
          const tail = parseChartBlocks(rawFinalText.slice(end));
          finalCleanText = rawFinalText.slice(0, end) + tail.clean;
          charts = tail.charts;
        } else if (exFinalDoc) { finalCleanText = rawFinalText; charts = []; }
        else { const pc = parseChartBlocks(rawFinalText); finalCleanText = pc.clean; charts = []; placedCharts = pc.placed; }
        const grounded = sources.length > 0 && lastSupports.length > 0
          ? buildCitations(finalCleanText, lastSupports, lastChunkList, uriToIndex)
          : [];
        const citations = sources.length > 0 ? manualCitations(finalCleanText, sources, grounded) : grounded;

        // 🖼️ Foto / video / kartu link dari sumber jawaban (tersebar per paragraf yang menyitir sumbernya)
        resolver.request(videoUrlsInText(finalCleanText), true);
        await resolver.settle(2200);
        const entities = (isOwner && aiIntent.kind === 'info') ? await fetchAnswerEntities(finalCleanText, aiPlain).catch(() => []) : [];
        const auto = (aiIntent.kind === 'info' && !myFx && charts.length === 0 && placedCharts.length === 0) ? autoChartFromText(finalCleanText) : null;
        const media = buildMedia({ text: finalCleanText, citations, sources, resolver, photoCap: aiIntent.kind === 'info' ? Math.max(photoCapFor(aiIntent.photos), 4) : photoCapFor(aiIntent.photos), entities, extraCharts: [...(myFx ? [] : placedCharts), ...(auto ? [auto] : [])], topicWords: coreWords, links: mySite, newsPool: myPool, chart: myFx, allowWiki: true, videoHits: myVideos, videoMode: aiIntent.video ? 'asked' : 'related', brandHints: aiPlain.toLowerCase().match(/[a-z0-9]{4,}/g) || [] });
        if (!finalCleanText.trim() && !exFinalDoc) throw Object.assign(new Error('empty'), { type: 'empty' }); // jawaban kosong: jangan hilang diam-diam
        const finalCharts: ChartSpec[] = myFx ? [] : charts; // grafik kurs asli ikut di dalam media (awal jawaban)

        // JSON round-trip: buang field undefined (Firestore menolak undefined)
        const finalizedAiMessage = JSON.parse(JSON.stringify({
          ...aiMessage,
          content: finalCleanText,
          ...(sources.length > 0 ? { sources } : {}),
          ...(citations.length > 0 ? { citations } : {}),
          ...(finalCharts.length > 0 ? { charts: finalCharts } : {}),
          ...(media.length > 0 ? { media } : {}),
          ...(makeFlow() ? { flow: makeFlow() } : {}),
        })) as Message;

        updateAiLocal(finalizedAiMessage);
        conversationHistory = [...conversationHistory, finalizedAiMessage];
        
        try { await updateDoc(doc(db, 'groups', activeGroupId), { messages: arrayUnion(finalizedAiMessage) }); } 
        catch (e) { console.error("Gagal sync AI message ke firebase", e); }

        groupRun.setStatus(gid, ai.name, 'done');
        docNote.clear(gid);
        await new Promise(resolve => setTimeout(resolve, multi ? 250 : 600));
        } catch (aiErr) {
          // satu AI gagal → tampilkan pesan error singkat, AI berikutnya tetap jalan
          console.error(`AI ${ai.name} gagal`, aiErr);
          groupRun.setStatus(gid, ai.name, 'error');
          docNote.clear(gid);
          groupSearch.set(null);
          const errMsg = JSON.parse(JSON.stringify({ role: 'assistant', content: friendlyAiError(ai.name, aiErr), images: [], timestamp: formatTimestamp(), at: Date.now(), senderName: ai.name, aiModel: ai.model, notice: true, errorType: String((aiErr as any)?.type || 'failed'), errorDetail: String((aiErr as any)?.detail || '').slice(0, 80), rid: `${rid}-err` })) as Message;
          setGroupSessions(prev => prev.map(group => group.id === gid ? {
            ...group,
            messages: [...group.messages.filter(m => !(m.role === 'assistant' && (m as any).rid === rid)), errMsg],
          } : group));
          // disimpan juga ke grup: kalau tidak, pesan ini terhapus saat sinkronisasi jawaban AI berikutnya (inilah sebab teksnya "hilang")
          try { await updateDoc(doc(db, 'groups', activeGroupId), { messages: arrayUnion(errMsg) }); } catch (e) { console.error('Gagal simpan pemberitahuan', e); }
        }
      }
    } catch (error) { console.error(error); } finally { 
      sendFinished = true;
      agentLoad.clear(activeGroupId);
      docNote.clear(activeGroupId);
      groupRun.clear(activeGroupId);
      setIsSending(false); 
      setThinkingAI(null); 
      groupSearch.set(null);
    }
  };

  return { activeGroup, groupSessions, activeGroupId, setActiveGroupId, isSending: isSending && !agentBusy, thinkingAI: agentBusy ? null : thinkingAI, createGroup, addParticipant, removeParticipant, sendGroupMessage, joinGroup, leaveGroup, deleteGroup };
}
