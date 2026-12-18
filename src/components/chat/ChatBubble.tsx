// ─────────────────────────────────────────────
// CHAT BUBBLE — src/components/chat/ChatBubble.tsx
// PERUBAHAN:
//   • actionsUnlocked hanya TRUE setelah onComplete dipanggil
//   • actionsUnlocked TIDAK ikut saat isStreaming masih true
//   • Guard ketat: action bar & suggestions hanya muncul
//     setelah seluruh teks selesai dirender
//   • FIX (kartu file): early-return `<ActivityBubble/>` DIHAPUS. Sekarang SATU render dengan urutan tetap:
//        kalimat pembuka → satu kartu persegi → teks penutup
//     `FileActivityBlock` tetap ter-mount di posisi yang sama dari loading
//     sampai selesai, jadi kartunya berubah state, bukan diganti baru.
//   • Teks penutup & action bar ditahan sampai file selesai dibuat.
//   • Tombol "N sumber" (SourcesButton) di atas action bar untuk jawaban AI yang punya msg.sources.
//   • ScheduleCard — kalau pesan punya msg.scheduleCard, tampil kartu jadwal menggantikan teks biasa + action bar.
//   • BARU: pil dokumen yang dilampirkan (PDF / Word / txt) memakai FilePill → ketuk membuka popup isi dokumen.
//   • DIHAPUS: fitur geser bubble untuk membalas (swipe-to-reply).
//   • FIX FAVORIT: tombol simpan sekarang mengirim teks + gambar / video pesan (buildSaveText),
//     bukan teks saja, supaya masuk kategori Gambar / Video di Perpustakaan.
//   • FIX ALUR: ThoughtRow sekarang menerima msg.media, jadi chat LAMA yang judul videonya belum tersimpan
//     di msg.sources tetap menampilkan judul asli (diambil dari kartu video di jawaban).
//   • FIX SUMBER VIDEO: jawaban yang punya kartu video tapi msg.sources kosong (chat lama) sekarang tetap
//     menampilkan pil sumber per paragraf + tombol "N sumber" (lewat withVideoSources, hanya fallback tampilan).
// ─────────────────────────────────────────────
import React, { memo, useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Pin } from 'lucide-react';

import { useT, usePageText } from '../../lib/i18n';
import { BUBBLE_NS, BUBBLE_TEXT } from '../../lib/bubbleText';
import { localizeStoredTimestamp } from '../../lib/dateFmt';
import { buildSaveText } from '../../lib/saveMedia';
import { withVideoSources } from '../../lib/videoSources';
import type { ChatBubbleProps } from './types';
import { parseFileLink } from './utils';

import { LoadingDots }        from './components/ui/Primitives';
import { UserBubble }         from './components/ui/UserBubble';
import { PastedList }         from './components/ui/PastedCard';
import { splitPasted }        from '../../lib/pasted';
import { ActionBar }          from './components/ui/ActionBar';
import { SuggestionsRow }     from './components/ui/SuggestionsRow';
import {
  AutoReminderBubble,
  FileActivityBlock,
} from './components/ui/SpecialBubbles';
import { SmartImageGallery }  from './components/media/SmartImageGallery';
import { StreamingText } from './components/renderers/MarkdownRenderer';
import { RichContent as MarkdownRenderer, MediaFrame } from './RichContent'; // markdown + gambar / video / suara
import { SourcesButton }      from './components/search/SourcesSheet';
import { ThoughtRow }         from './components/search/FlowSheet';
import { CitationProvider }   from './components/search/citations';
import { ChatChart }          from './components/media/ChatChart';
import { MediaProvider }      from './components/media/MediaBlocks';
import { ScheduleCard } from './components/ui/ScheduleCard';
import { DocCards } from './components/docs/DocViews';
import { FilePill } from './components/docs/FileViewerSheet';

// ─────────────────────────────────────────────
const ChatBubbleComponent: React.FC<ChatBubbleProps> = ({
  msg, msgIndex, isLast, onResend, onEdit, onSuggest,
  onTogglePin, onSaveItem, onRegenerate,
  suggestions, isStreaming = false, activityStatus = 'idle',
}) => {
  const isUser = msg.role === 'user';
  const { lang } = useT();
  const bx = usePageText(BUBBLE_NS, BUBBLE_TEXT);

  // actionsUnlocked: FALSE selama streaming, TRUE hanya setelah onComplete
  const [actionsUnlocked, setActionsUnlocked] = useState(
    !isStreaming, // langsung unlock jika tidak streaming
  );
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  // Jawaban yang tadinya kosong (loading) lalu muncul: blok-bloknya muncul halus bergantian (fade + naik + blur hilang), bukan tiba-tiba.
  // Pesan lama dari riwayat (sudah berisi sejak awal) tidak dianimasikan ulang.
  const sawEmptyRef = useRef(false);
  const sawImageWaitRef = useRef(false); // gambar baru jadi → muncul halus

  // Dipanggil oleh StreamingText saat semua token selesai ditampilkan
  const handleComplete = useCallback(() => {
    setActionsUnlocked(true);
  }, []);

  // Saat streaming dimulai (baru), kunci lagi
  useEffect(() => {
    if (isStreaming) {
      setActionsUnlocked(false);
    }
  }, [isStreaming]);

  // Saat streaming selesai dari luar (isStreaming jadi false)
  // jika belum ada konten streaming (misalnya teks non-streaming biasa)
  // unlock setelah render berikutnya
  useEffect(() => {
    if (!isStreaming) {
      // Delay kecil agar MarkdownRenderer sudah render dulu
      const t = setTimeout(() => setActionsUnlocked(true), 60);
      return () => clearTimeout(t);
    }
  }, [msg.content, isStreaming]);

  // ── Auto reminder bubble ──
  if (!isUser && msg.isAutoReminder)
    return <AutoReminderBubble msg={msg} msgIndex={msgIndex} />;

  const { fileLinkData, rest: displayContent } = parseFileLink(msg.content || '');
  const scheduleCard = !isUser ? (msg as any).scheduleCard : null;
  // Sumber + sitasi yang dipakai tampilan: kalau msg.sources kosong tapi ada kartu video → diambil dari kartu video (chat lama)
  const eff = !isUser ? withVideoSources(msg as any, displayContent) : null;
  const effSources: any[] = (eff?.sources as any[]) || [];
  if (!isUser && !(displayContent || '').trim()) sawEmptyRef.current = true;
  const reveal = !isUser && sawEmptyRef.current && !!(msg as any).flow && !isStreaming;
  // Dokumen buatan AI (PDF / Word / Excel / PPT, 1-3 dokumen): kalimat pembuka → kartu-kartu (loading → selesai) → kalimat penutup
  const docsFinal: any[] = !isUser ? ((msg as any).docs || ((msg as any).doc ? [(msg as any).doc] : [])) : [];
  const docLiveRaw = !isUser ? (msg as any).docLive : null;
  const docLiveList: any[] = Array.isArray(docLiveRaw) ? docLiveRaw : docLiveRaw ? [{ ...docLiveRaw, live: true }] : [];
  const isDocMsg = docsFinal.length > 0 || docLiveList.length > 0;
  const docCards: any[] = docsFinal.length > 0 ? docsFinal.map(d => ({ ...d, live: false })) : docLiveList;
  const docIntro: string = docsFinal.length > 0 ? ((msg as any).docIntro ?? (msg as any).doc?.intro ?? '') : (docLiveList.length > 0 ? displayContent : '');
  const docClosing: string = docsFinal.length > 0 ? displayContent : '';

  // Lagi ada aktivitas bikin file/gambar untuk pesan terakhir ini?
  const isLiveActivity = !isUser && !!isLast && activityStatus !== 'idle';
  // Blok kalimat pembuka + kartu: tampil selama loading DAN setelah file jadi.
  const isImageWait = isLiveActivity && activityStatus === 'image';
  if (isImageWait) sawImageWaitRef.current = true;
  const isMediaWait = !isUser && (displayContent || '').startsWith('[[loading:'); // kartu gambar / video masih diproses
  const showFileBlock = !isUser && ((isLiveActivity && !isImageWait) || !!fileLinkData);

  // ── Loading dots saat streaming tapi belum ada konten ──
  // (dilewati kalau lagi aktivitas file: dots-nya sudah ditangani FileActivityBlock)
  if (!isUser && isStreaming && !isLiveActivity && !isDocMsg && (!displayContent || displayContent.trim() === '')) {
    return (
      <div
        id={`message-${msgIndex}`}
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          width: '100%',
          margin: '4px 0',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '12px 18px',
            background: 'var(--sf,#f7f5f1)',
            border: '1.5px solid var(--bd,#e0ddd7)',
            borderRadius: '6px 16px 16px 16px',
          }}
        >
          <LoadingDots />
        </div>
      </div>
    );
  }

  // Jawaban yang sengaja ditahan (loading masih tampil): jangan gambar bubble kosong + jam di bawah loading
  if (!isUser && (msg as any).flow && !(displayContent || '').trim() && !isDocMsg && !isLiveActivity && !showFileBlock && !scheduleCard
    && !msg.image && !isImageWait && !(msg.images && msg.images.length > 0)) return null;

  return (
    <div
      id={`message-${msgIndex}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        alignItems: isUser ? 'flex-end' : 'flex-start',
        position: 'relative',
        zIndex: isMenuOpen ? 50 : 10,
        gap: 4,
      }}
    >
      {/* Timestamp & sender */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
        {msg.senderName && (
          <span
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              color: 'var(--text,#141414)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
            }}
          >
            {msg.senderName}
          </span>
        )}
        <span
          style={{
            fontSize: 9.5,
            fontFamily: 'monospace',
            color: 'var(--mu,#909090)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            opacity: 0.6,
          }}
        >
          {localizeStoredTimestamp(msg.timestamp, lang, bx)}
        </span>
        {msg.pinned && (
          <Pin size={10} color="var(--mu,#909090)" style={{ opacity: 0.7 }} />
        )}
      </div>

      {/* Kalimat pembuka + kartu file (satu blok, satu instance loading → selesai) */}
      {showFileBlock && (
        <FileActivityBlock
          activityStatus={isLiveActivity ? activityStatus : 'idle'}
          file={fileLinkData}
        />
      )}

      {/* Gambar sedang dibuat: kartu abu berkilau seukuran hasil */}
      {isImageWait && <MediaFrame ratio="1/1" />}

      {/* Images */}
      {((msg.images && msg.images.length > 0) || msg.image) && (
        <motion.div
          initial={!isUser && sawImageWaitRef.current ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: isUser ? 'flex-end' : 'flex-start' }}
        >
          <SmartImageGallery
            images={msg.images?.length ? msg.images : [msg.image!]}
            isUser={isUser}
          />
        </motion.div>
      )}

      {/* PDFs / dokumen yang dilampirkan: ketuk → popup isi dokumen dari bawah */}
      {msg.pdfs && msg.pdfs.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            marginBottom: 8,
            width: '100%',
            alignItems: isUser ? 'flex-end' : 'flex-start',
          }}
        >
          {msg.pdfs.map((pdf, i) => (
            <FilePill key={i} file={pdf} label={bx.docAttached} />
          ))}
        </div>
      )}

      {/* Konten teks utama — ditahan selama file masih dibuat (teks penutup
          muncul di bawah kartu setelah kartu selesai berubah) */}
      {scheduleCard && (
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {displayContent.trim() && <MarkdownRenderer content={displayContent} />}
          <ScheduleCard card={scheduleCard} />
        </div>
      )}

      {/* Dokumen: pembuka → kartu-kartu → penutup (satu urutan tetap dari loading sampai selesai) */}
      {isDocMsg && (
        <div style={{ width: '100%' }}>
          {(msg as any).flow && <ThoughtRow flow={(msg as any).flow} sources={msg.sources} />}
          {docIntro.trim() && <MarkdownRenderer content={docIntro} />}
          <DocCards docs={docCards.map(d => ({ kind: d.kind, name: d.name, source: d.source, live: !!d.live }))} />
          {docClosing.trim() && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} style={{ width: '100%' }}>
              <MarkdownRenderer content={docClosing} />
            </motion.div>
          )}
        </div>
      )}

      {displayContent && !isLiveActivity && !scheduleCard && !isDocMsg && (
        isUser ? (() => {
          // Konten panjang yang ditempel → kartu "Konten yang ditempel" di atas teks ketikan
          const sp = splitPasted(displayContent);
          if (sp.blocks.length === 0) {
            return (
              <UserBubble
                msg={msg}
                displayContent={displayContent}
                onResend={onResend}
                onEdit={onEdit}
                isMenuOpen={isMenuOpen}
                setIsMenuOpen={setIsMenuOpen}
              />
            );
          }
          return (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
              <PastedList blocks={sp.blocks} />
              {sp.text.replace(/^\[Membalas pesan:[\s\S]*?\]\n\n/, '').trim() && (
                <UserBubble
                  msg={msg}
                  displayContent={sp.text}
                  // Ulangi / Edit memakai pesan utuh (teks + kartu), bukan teksnya saja
                  onResend={onResend ? ((_c: string, ...rest: any[]) => (onResend as any)(displayContent, ...rest)) as any : undefined}
                  onEdit={onEdit ? ((() => onEdit(displayContent)) as any) : undefined}
                  isMenuOpen={isMenuOpen}
                  setIsMenuOpen={setIsMenuOpen}
                />
              )}
            </div>
          );
        })() : (
          <motion.div
            // Fade halus HANYA untuk pesan yang punya kartu file, supaya teks
            // penutup muncul setelah kartu selesai berubah. Pesan biasa:
            // initial={false} → tidak ada animasi sama sekali (perilaku lama).
            // Jawaban pencarian (punya flow): tiap blok (teks, tabel, grafik, foto, video) muncul halus bergantian lewat CSS .cy-reveal
            className={reveal ? 'cy-reveal' : undefined}
            initial={fileLinkData ? { opacity: 0 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: fileLinkData ? 0.3 : 0.35, delay: fileLinkData ? 0.2 : 0, ease: 'easeOut' }}
            style={{ width: '100%' }}
          >
            {/* Baris "Berpikir N dtk >" — ketuk untuk melihat alur (langkah, kata kunci, sumber).
                media ikut dikirim: chat lama mengambil judul video asli dari kartu video di jawaban */}
            {(msg as any).flow && <ThoughtRow flow={(msg as any).flow} sources={msg.sources} content={msg.content} media={(msg as any).media} />}
            {/* Pil sumber per paragraf: CitationProvider hanya aktif kalau pesan punya sumber + sitasi
                (chat lama dengan kartu video: sumber + sitasi diambil dari kartu video) */}
            <CitationProvider
              sources={eff?.sources}
              citations={eff?.citations}
              text={displayContent}
            >
              {/* Foto / video / kartu link ditempel di dalam teks (msg.media), hanya setelah teks final */}
              <MediaProvider media={(msg as any).media} text={displayContent}>
                {isStreaming ? (
                  <StreamingText
                    content={displayContent}
                    isStreaming={isStreaming}
                    onComplete={handleComplete}
                  />
                ) : (
                  <MarkdownRenderer content={displayContent} />
                )}
              </MediaProvider>
            </CitationProvider>
          </motion.div>
        )
      )}

      {/* Grafik dari blok ```chart: pesan baru memasangnya INLINE lewat msg.media; ini hanya untuk pesan lama / dokumen */}
      {!isUser && Array.isArray((msg as any).charts) && (msg as any).charts.length > 0 && (
        <AnimatePresence>
          {actionsUnlocked && !isStreaming && !isLiveActivity && !isMediaWait && (
            <motion.div
              key="charts"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              style={{ width: '100%' }}
            >
              {(msg as any).charts.map((c: any, i: number) => (
                <ChatChart key={i} spec={c} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Tombol sumber — hanya jawaban AI yang punya sumber pencarian (atau kartu video di chat lama).
          Muncul bersamaan dengan action bar (setelah teks selesai). */}
      {!isUser && effSources.length > 0 && (
        <AnimatePresence>
          {actionsUnlocked && !isStreaming && !isLiveActivity && !isMediaWait && (
            <motion.div
              key="sources"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              style={{ marginTop: 4 }}
            >
              <SourcesButton sources={effSources as any} />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Action bar — HANYA setelah actionsUnlocked & bukan streaming & file sudah jadi */}
      {!isUser && !scheduleCard && (
        <AnimatePresence>
          {actionsUnlocked && !isStreaming && !isLiveActivity && !isMediaWait && (
            <motion.div
              key="actions"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              <ActionBar
                content={msg.content}
                msgIndex={msgIndex}
                isPinned={!!msg.pinned}
                onTogglePin={onTogglePin}
                onRegenerate={onRegenerate}
                onSaveItem={() => {
                  // ★ teks + gambar / video pesan ini (bukan teks saja)
                  if (onSaveItem) onSaveItem(buildSaveText(msg));
                }}
                visible={true}
              />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Suggestions — HANYA setelah actionsUnlocked & bukan streaming & file sudah jadi */}
      {!isUser && isLast && suggestions && suggestions.length > 0 && (
        <AnimatePresence>
          {actionsUnlocked && !isStreaming && !isLiveActivity && !isMediaWait && (
            <motion.div
              key="suggestions"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.28, ease: 'easeOut', delay: 0.06 }}
              style={{ width: '100%' }}
            >
              <SuggestionsRow suggestions={suggestions} onSuggest={onSuggest} />
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
};

export const ChatBubble = memo(ChatBubbleComponent);
