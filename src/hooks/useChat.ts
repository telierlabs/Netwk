import { useState, useRef, useEffect, useMemo } from 'react';
import { Message, ChatSession } from '../types';
import { formatTimestamp } from '../lib/utils';
import { chatWithGeminiStream, generateImageWithGemini, extractMemoryFromChat, ConnectionError } from '../services/geminiService';
import { getChosenModel } from '../lib/modelChoice';
import { findRunwareModel } from '../lib/runwareModels';
import { generateMedia, mediaPlaceholder } from '../lib/runwareMedia';
import { fetchWeb, webContext } from '../lib/webSearch';
import { ChatMode } from '../components/chat/ChatInput';
import { GenerateContentResponse } from '@google/genai';
import { fetchRealtimeNews } from '../services/newsService';
import { parseChartBlocks, hideChartWhileStreaming } from '../lib/chartBlocks';
import type { ChartSpec } from '../lib/chartBlocks';
import { analyzeIntent, buildIntentInstruction, CHAT_INTENT } from '../services/intentService';
import type { Intent } from '../services/intentService';
import { CODE_CARD_RULES } from '../lib/codeCards';
import { detectVariant } from '../services/narratorService';
import { loadingText } from '../lib/loadingText';
import { classifyCode, ASK_FIRST_RULE } from '../lib/codeRequest';
import { useProfile } from './useProfile';
import { useSubscription } from './useSubscription';
import { normalizeLang } from '../lib/i18n';
import { extractDocsFromText, detectDocRequest, parseDoc, DOC_FORMAT_PROMPT, ZIP_FORMAT_PROMPT, docRequestHint } from '../lib/docModel';
import { setUserImages } from '../lib/docUserImages';
import { docNote } from '../lib/docNoteStore';
import { normalizeImageFence } from '../lib/searchShared';
import type { LoadingVariant } from '../services/narratorService';
import { createResolver, manualCitations, buildMedia, photoCapFor, videoUrlsInText, fetchSite, siteContext, siteLinkCards, fetchFx, fxContext, fxToChart, sourceKey, fetchNewsPool, fetchVideos, videosContext, newsPoolContext, topicWords, cleanNewsKeyword, relevantNews, relevantVideos } from '../lib/media';
import { fetchAnswerEntities } from '../lib/entities';
import { autoChartFromText } from '../lib/autoChart';
import type { NewsPhoto, VideoHit, PhotoItem } from '../lib/media';
import type { LinkCard } from '../lib/media';
import type { SearchStage } from '../components/chat/components/search/SearchingIndicator';
import { trackMessageSent } from '../lib/usageTracker';
import { tryCreateReminder } from '../lib/reminderIntent';
import type { Project } from './useProjects';
// 🤖 BARU: Agent — AI bisa menjalankan aksi di app yang disambungkan user (GitHub / Gmail / Drive)
import { agentConnectedCached, agentSystemPrompt, parseAgentCall, missingApp, agentIsRisky } from '../lib/agent';
// 🤖 BARU: kartu izin aksi agent (pengganti window.confirm). Aksi berisiko menunggu user klik Izinkan / Tolak di kartu.
import { runAgentAction, cancelPendingAgentActions, clearAgentActions, useAgentBusy, looksLikeAgentRequest } from '../lib/agentActions';
// 🤖 BARU: loading khusus jawaban agent (logo app + kalimat status + Alur)
import { agentLoad } from '../lib/agentLoadStore';
// ✅ BARU: judul asli (artikel / video) ikut disimpan di flow.titles, supaya Alur tetap lengkap setelah refresh
import { sourceTitles } from '../components/chat/components/search/FlowSheet';

import { db, auth } from '../lib/firebase';
// ✅ EDIT 1: ditambah onSnapshot dan where (buat nangkep chat hasil Automations)
import { collection, doc, setDoc, getDocs, deleteDoc, addDoc, query, orderBy, limit, onSnapshot, where } from 'firebase/firestore';
import { offloadChatFiles, chatMediaRefsIn, loadChatMediaMap, isChatMediaRef } from '../lib/groupFiles';
import { withPastAttachments, loadPastFiles } from '../lib/attachments';

import { jsPDF } from 'jspdf'; 
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from 'docx';
import * as XLSX from 'xlsx';
import PptxGenJS from 'pptxgenjs';

// Ekstensi file asli per tipe hasil generate
const FILE_EXT: Record<string, string> = {
  EBOOK: 'pdf',
  PDF: 'pdf',
  DOCS: 'docx',
  EXCEL: 'xlsx',
  PPT: 'pptx',
};

// Buang ekstensi (satu atau lebih) di akhir judul, mis. "Data.csv.excel" -> "Data", "Laporan.pdf.pdf" -> "Laporan"
const stripFileExtension = (name: string) =>
  name.replace(/(\.(pdf|docx?|xlsx?|csv|pptx?|excel|docs|ppt))+$/i, '').trim();

const generateProfessionalPDF = (title: string, content: string) => {
  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - (margin * 2);
  let cursorY = margin;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  const splitTitle = doc.splitTextToSize(title.toUpperCase(), contentWidth);
  doc.text(splitTitle, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += (splitTitle.length * 7) + 5;
  doc.setLineWidth(0.5);
  doc.line(margin, cursorY, pageWidth - margin, cursorY);
  cursorY += 10;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  const cleanContent = content.replace(/### /g, '').replace(/## /g, '').replace(/# /g, '').replace(/\*\*/g, '').replace(/---/g, '________________________________________________');
  const lines = doc.splitTextToSize(cleanContent, contentWidth);

  lines.forEach((line: string) => {
    if (cursorY > pageHeight - margin) {
      doc.addPage();
      cursorY = margin; 
      const pageCount = doc.internal.pages.length - 1;
      doc.setFontSize(9);
      doc.text(`Halaman ${pageCount}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
      doc.setFontSize(11); 
    }
    if (line.includes('____')) {
      doc.setLineWidth(0.1);
      doc.line(margin, cursorY, pageWidth - margin, cursorY);
      cursorY += 5;
    } else {
      doc.text(line, margin, cursorY);
      cursorY += 7;
    }
  });
  const finalPageCount = doc.internal.pages.length;
  doc.setFontSize(9);
  doc.text(`Cylen AI Document - Halaman ${finalPageCount}`, pageWidth / 2, pageHeight - 10, { align: 'center' });

  return doc.output('datauristring');
};

const generateProfessionalDOCX = async (title: string, content: string) => {
  const doc = new Document({
    sections: [{
      properties: {},
      children: [
        new Paragraph({ text: title, heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER }),
        new Paragraph({ text: "", spacing: { after: 400 } }), 
        ...content.split('\n').map(line => new Paragraph({
          children: [new TextRun({ text: line.replace(/[#*]/g, ''), size: 24 })],
          spacing: { after: 200 }
        }))
      ],
    }],
  });
  const base64 = await Packer.toBase64String(doc);
  return `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${base64}`;
};

const generateProfessionalXLSX = (title: string, content: string) => {
  const rows = content.split('\n').map(row => row.split('|').map(cell => cell.trim()).filter(c => c !== ''));
  const validRows = rows.filter(r => r.length > 0);
  const worksheet = XLSX.utils.aoa_to_sheet(validRows.length ? validRows : [['Data Kosong']]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Data Cylen");
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  return `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`;
};

const generateProfessionalPPT = async (title: string, content: string) => {
  const pres = new PptxGenJS();
  const slide = pres.addSlide();
  slide.addText(title, { x: 0.5, y: 0.5, w: '90%', h: 1, fontSize: 32, bold: true, color: '363636', align: 'center' });
  
  const sections = content.split('---'); 
  sections.forEach((text, idx) => {
    const cleanText = text.replace(/[#*]/g, '').trim();
    if (cleanText) {
      const s = idx === 0 ? slide : pres.addSlide();
      s.addText(cleanText, { x: 0.5, y: 1.5, w: '90%', h: 4, fontSize: 18, color: '666666', valign: 'top' });
    }
  });
  
  const base64 = await pres.write({ outputType: 'base64' }) as string;
  return `data:application/vnd.openxmlformats-officedocument.presentationml.presentation;base64,${base64}`;
};

const generateVisualEbookPDF = async (title: string, content: string, coverImage?: string | null) => {
  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a5' }); 
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  
  const setDarkBackground = () => {
    doc.setFillColor(15, 15, 15);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
  };

  setDarkBackground();
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(26);
  
  const splitTitle = doc.splitTextToSize(title.toUpperCase(), pageWidth - 30);
  doc.text(splitTitle, pageWidth / 2, 40, { align: 'center' });
  
  if (coverImage && coverImage.startsWith('data:image')) {
    try {
      const imgSize = 90; 
      doc.addImage(coverImage, 'PNG', (pageWidth - imgSize) / 2, 60, imgSize, imgSize);
    } catch (e) { console.error("Cover image error", e); }
  } else {
    doc.setFontSize(14);
    doc.setTextColor(100, 100, 100);
    doc.text("[ Visual Illustration Here ]", pageWidth / 2, 100, { align: 'center' });
  }
  
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(120, 120, 120);
  doc.text("Dipublikasikan oleh Cylen AI Creative", pageWidth / 2, pageHeight - 20, { align: 'center' });

  doc.addPage();
  setDarkBackground();
  
  const margin = 15;
  const contentWidth = pageWidth - (margin * 2);
  let cursorY = 25;
  
  doc.setTextColor(210, 210, 210);
  doc.setFontSize(12);
  
  const cleanContent = content.replace(/### /g, '').replace(/## /g, '').replace(/# /g, '').replace(/\*\*/g, '');
  const lines = doc.splitTextToSize(cleanContent, contentWidth);
  
  lines.forEach((line: string) => {
    if (cursorY > pageHeight - 20) {
      doc.addPage();
      setDarkBackground();
      cursorY = 25;
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 80);
      doc.text(`- ${doc.internal.pages.length - 1} -`, pageWidth / 2, pageHeight - 10, { align: 'center' });
      doc.setFontSize(12);
      doc.setTextColor(210, 210, 210);
    }
    
    if (line.includes('---')) {
      doc.setDrawColor(60, 60, 60);
      doc.setLineWidth(0.3);
      doc.line(margin, cursorY, pageWidth - margin, cursorY);
      cursorY += 8;
    } else {
      doc.text(line, margin, cursorY);
      cursorY += 7;
    }
  });

  return doc.output('datauristring');
};

function parseSuggestions(text: string): { clean: string; suggestions: string[] } {
  const match = text.match(/```suggestions\n([\s\S]*?)```/);
  if (!match) return { clean: text, suggestions: [] };
  const suggestions = match[1].split('\n').map(s => s.replace(/^[-*]\s*/, '').trim()).filter(s => s.length > 0).slice(0, 2);
  const clean = text.replace(/```suggestions\n[\s\S]*?```/, '').trimEnd();
  return { clean, suggestions };
}

function hideJsonCanvasWhileStreaming(text: string): string {
  const idx = text.indexOf('```json-canvas');
  if (idx !== -1) return text.substring(0, idx).trim();
  if (text.endsWith('```') || text.endsWith('```json') || text.endsWith('```json-') || text.endsWith('```json-canva')) {
    const lastIdx = text.lastIndexOf('```');
    if (lastIdx !== -1) return text.substring(0, lastIdx).trim();
  }
  return text;
}

const TAG_DOC_ANY = /\[GENERATE_(PDF|DOCS|EXCEL|PPT|ZIP):/;

// 🤖 BARU: sembunyikan tag aksi agent [AGENT_TOOL: {...}] — yang sudah lengkap maupun yang masih setengah ditulis —
// supaya user tidak pernah melihat teks mentahnya.
const AGENT_TAG = '[AGENT_TOOL:';
function hideAgentTag(text: string): string {
  let t = text;
  for (let guard = 0; guard < 4; guard++) {
    const start = t.indexOf(AGENT_TAG);
    if (start === -1) break;
    const call = parseAgentCall(t.slice(start));
    if (call) t = t.slice(0, start) + t.slice(start + call.raw.length);
    else { t = t.slice(0, start); break; } // tag belum lengkap: sembunyikan sisanya dulu
  }
  for (let len = Math.min(AGENT_TAG.length - 1, t.length); len >= 3; len--) {
    if (t.endsWith(AGENT_TAG.slice(0, len))) return t.slice(0, t.length - len);
  }
  return t;
}

function agentFallbackText(out: string): string {
  let list: any[] | null = null;
  try {
    const j = JSON.parse(out);
    const d = j?.data ?? j;
    const arr = Array.isArray(d)
      ? d
      : Object.values(d || {}).find((v: any) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object');
    if (Array.isArray(arr)) list = arr as any[];
  } catch { /* bukan JSON → pakai pesan umum di bawah */ }

  const pick = (o: any, keys: string[]) => {
    for (const k of keys) if (typeof o?.[k] === 'string' && o[k].trim()) return o[k].trim();
    return '';
  };

  let body = '';
  if (list && list.length) {
    body = list.slice(0, 10).map((o, i) => {
      const title = pick(o, ['subject', 'name', 'title', 'summary', 'displayName', 'full_name', 'messageText', 'text']).slice(0, 90) || `Item ${i + 1}`;
      const meta = pick(o, ['sender', 'from', 'owner', 'createdTime', 'modifiedTime', 'messageTimestamp', 'date']).slice(0, 60);
      const link = pick(o, ['display_url', 'webViewLink', 'html_url', 'url', 'link']);
      return `${i + 1}. **${title}**${meta ? ` — ${meta}` : ''}${link ? `\n   ${link}` : ''}`;
    }).join('\n\n');
  }

  return body
    ? `Ini hasilnya:\n\n${body}`
    : 'Sudah dijalankan, tapi ringkasannya belum bisa ditampilkan. Cek langsung di app-nya ya.';
}

/** Kalimat gagal yang ramah: tanpa nama aksi, tanpa kode error. */
function agentFailText(tool: string, lang: string): string {
  const risky = agentIsRisky(tool); // aksi kirim / hapus: jangan asal diulang, bisa dobel
  if (lang !== 'id') return risky ? "That didn't go through. Please check the app before trying again." : "I couldn't open it just now. Please send it again.";
  return risky ? 'Maaf, aksinya belum berhasil. Cek dulu di app-nya sebelum coba lagi ya.' : 'Maaf, aku belum berhasil membukanya barusan. Coba kirim sekali lagi ya.';
}

function hideTagsWhileStreaming(text: string): string {
  let t = hideJsonCanvasWhileStreaming(text);
  t = t.replace(/\[GENERATE_(IMAGE|PDF|DOCS|EXCEL|PPT|ZIP|EBOOK):[\s\S]*?(\[\/GENERATE_(PDF|DOCS|EXCEL|PPT|ZIP|EBOOK)\]|\]|$)/g, '');
  t = hideAgentTag(t);
  return t.trim();
}

// 🔧 BARU: sembunyikan blok ```suggestions yang belum selesai ditulis AI (dan awalan
// fence-nya yang baru setengah jalan), supaya efek ngetik tidak pernah menampilkan
// teks mentah "```suggestions" ke layar. HANYA dipakai untuk tampilan saat streaming —
// jalur final tetap pakai parseSuggestions seperti sebelumnya.
const SUGG_FENCE = '```suggestions';
function hideSuggestionsWhileStreaming(text: string): string {
  const idx = text.indexOf(SUGG_FENCE);
  if (idx !== -1) return text.slice(0, idx).trimEnd();
  for (let len = Math.min(SUGG_FENCE.length - 1, text.length); len > 0; len--) {
    if (text.endsWith(SUGG_FENCE.slice(0, len))) return text.slice(0, text.length - len);
  }
  return text;
}

// 🔧 BARU: blok ```image-search baru ditampilkan setelah penutupnya selesai ditulis,
// supaya kata kuncinya tidak ketahuan setengah-setengah / memicu pencarian foto berkali-kali.
const IMG_FENCE = '```image-search';
function hideImageSearchWhileStreaming(text: string): string {
  const idx = text.lastIndexOf(IMG_FENCE);
  if (idx !== -1) {
    const after = text.slice(idx + IMG_FENCE.length);
    if (!/\n```/.test(after)) return text.slice(0, idx).trimEnd();
    return text;
  }
  for (let len = Math.min(IMG_FENCE.length - 1, text.length); len > 0; len--) {
    if (text.endsWith(IMG_FENCE.slice(0, len))) return text.slice(0, text.length - len);
  }
  return text;
}

function getStreamingDisplayText(fullText: string): string {
  return hideImageSearchWhileStreaming(hideChartWhileStreaming(hideSuggestionsWhileStreaming(hideTagsWhileStreaming(normalizeImageFence(fullText, false)))));
}

// 🔧 BARU: sitasi per paragraf (pil sumber ala Grok).
// Gemini memberi `groundingSupports`: potongan teks jawaban + indeks sumber yang mendukungnya.
// Posisi akhir tiap potongan dicari di teks final lewat segment.text (BUKAN startIndex/endIndex,
// karena indeks Gemini dihitung dalam byte UTF-8 dan bergeser kalau ada emoji / tanda baca khusus).
interface Citation { end: number; ids: number[] }

function buildCitations(text: string, supports: any[], chunkList: any[], uriToIndex: Map<string, number>): Citation[] {
  const out: Citation[] = [];
  const sorted = [...supports].sort((a, b) => (a?.segment?.startIndex ?? 0) - (b?.segment?.startIndex ?? 0));
  let cursor = 0;
  for (const sp of sorted) {
    const segText: string = sp?.segment?.text || '';
    const chunkIdx: number[] = Array.isArray(sp?.groundingChunkIndices) ? sp.groundingChunkIndices : [];
    if (!segText.trim() || chunkIdx.length === 0) continue;

    const ids = Array.from(new Set(
      chunkIdx
        .map(ci => { const uri = chunkList?.[ci]?.web?.uri; return uri ? uriToIndex.get(uri) : undefined; })
        .filter((n): n is number => typeof n === 'number'),
    ));
    if (ids.length === 0) continue;

    let pos = text.indexOf(segText, cursor);
    if (pos === -1) pos = text.indexOf(segText);
    if (pos === -1) continue;
    out.push({ end: Math.min(text.length, pos + segText.length), ids });
    cursor = Math.max(cursor, pos);
  }
  return out;
}

function parseCanvasTags(text: string): { clean: string; canvasNodes?: any[] } {
  const match = text.match(/```json-canvas\n([\s\S]*?)```/);
  let clean = hideJsonCanvasWhileStreaming(text);
  let canvasNodes = undefined;
  if (match) { try { canvasNodes = JSON.parse(match[1]); } catch (e) { console.error(e); } }
  return { clean, canvasNodes };
}

function formatMemoryTimestamp(): string {
  const now = new Date();
  const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${DAYS[now.getDay()]} ${String(now.getDate()).padStart(2, '0')} ${MONTHS[now.getMonth()]} ${now.getFullYear()}, ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

// ── HEMAT TOKEN ──
const MAX_HISTORY = 6;        // pesan terakhir yang dikirim ke AI (di layar tetap lengkap)
const MAX_MEMORY = 30;        // memori terbaru yang dibaca dari database
const MAX_MEMORY_SENT = 5;    // yang dikirim ke AI: maks 5 dan hanya yang nyambung dengan pesan
const MAX_MEMORY_CHARS = 300; // panjang maksimal tiap memori

// Ekstraksi memori (panggilan AI tambahan) hanya kalau pesan user tampak memuat info tentang dirinya
const PERSONAL_RE = /\b(nama(ku| gua| gue| gw| saya| aku)|panggil (aku|gua|gue|gw|saya)|(aku|saya|gua|gue|gw)\b.{0,40}\b(kerja|kuliah|sekolah|tinggal|suka|pengen|ingin|mau bikin|lagi (bikin|bangun|buat|belajar)|pake|pakai|punya|adalah|orang)|ingat (ya|ini|kalau|bahwa)|(proyek|project|usaha|bisnis|app|aplikasi)(ku| gua| gue| saya| aku)|my name|i am|i'm|i work|i live|i like|i prefer|call me|remember that)\b/i;

// Perintah yang butuh jawaban panjang / mikir dalam (mode Auto)
const THINK_RE = /\b(analisis|analisa|bandingkan|compare|evaluasi|evaluate|mendalam|komprehensif|comprehensive|elaborate|in depth|deep dive|esai|essay|makalah|laporan|arsitektur|architecture|refactor|algoritma|algorithm|selesaikan|buktikan|integral|turunan|persamaan|jelaskan (lengkap|detail|kenapa|mengapa)|buat (aplikasi|sistem))\b/i;

const MEM_STOP = new Set(['yang','dan','atau','dengan','untuk','dari','ini','itu','aku','saya','gua','gue','gw','kamu','lo','the','and','for','with','you','are','was','has','have','dia','ada','apa','kok','dong','nih','aja','tapi','jadi','bisa','mau','udah','lagi']);
const memWords = (t: string) => (t.toLowerCase().match(/[a-z0-9\u00c0-\u024f]{3,}/g) || []).filter(w => !MEM_STOP.has(w));

// Memori dipilih sederhana lewat kata yang sama dengan pesan (tanpa panggilan AI). Tidak nyambung = tidak dikirim sama sekali.
// User jelas minta mengingat / menanyakan ingatan → baru tampilkan loading memori (bukan di tiap pesan)
const MEM_SAVE_ASK_RE = /\b(ingetin|ingat(kan)?(?! ?(ga|gak|nggak|tidak|kah))|inget(in)? (ya|ini|bahwa|kalau)|catat(kan)?|simpan(kan)? (ini|ya|di memori|ke memori)|jangan lupa(in)?|remember (this|that)|note (this|that)|save (this|that))\b/i;
const MEM_RECALL_RE = /\b(ingat|inget|kamu tahu|lo tau|kamu tau|tau ga|siapa (aku|gua|gue|saya)|nama (aku|gua|gue|saya)|remember|do you know)\b/i;

async function buildMemoryContext(userText = '', onRead?: () => void): Promise<string> {
  if (!auth?.currentUser) return '';
  try {
    if (MEM_RECALL_RE.test(userText)) onRead?.();
    const memoryRef = collection(db, 'users', auth.currentUser.uid, 'memory');
    const snapshot = await getDocs(query(memoryRef, orderBy('rawDate', 'desc'), limit(MAX_MEMORY)));
    const items = snapshot.docs.map(doc => String(doc.data().text || '').slice(0, MAX_MEMORY_CHARS)).filter(Boolean);
    if (items.length === 0) return '';
    const ask = new Set(memWords(userText));
    const askAbout = MEM_RECALL_RE.test(userText);
    const scored = items.map((text, i) => ({ text, i, score: memWords(text).filter(w => ask.has(w)).length }))
      .filter(x => x.score > 0 || askAbout)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, MAX_MEMORY_SENT);
    return scored.length === 0 ? '' : scored.map(x => `- ${x.text}`).join('\n');
  } catch (e) {
    console.error("Gagal load memory context:", e);
    return '';
  }
}

async function autoSaveMemory(messages: { role: string; content: string }[], force = false): Promise<void> {
  if (!auth?.currentUser) return;
  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  if (!lastUser || (!force && !PERSONAL_RE.test(lastUser.content))) return;
  try {
    const memoryRef = collection(db, 'users', auth.currentUser.uid, 'memory');
    const snapshot = await getDocs(query(memoryRef, orderBy('rawDate', 'desc'), limit(MAX_MEMORY)));
    const existing = snapshot.docs.map(doc => doc.data().text);
    const newFacts = await extractMemoryFromChat(messages.slice(-2), existing);
    if (newFacts.length === 0) return;
    const now = new Date();
    for (const text of newFacts) {
      await addDoc(memoryRef, { text, timestamp: formatMemoryTimestamp(), rawDate: now.getTime() });
    }
  } catch (e) {
    console.error("Gagal auto-save memory:", e);
  }
}

// ─────────────────────────────────────────────
// 🔧 FIX CHAT HILANG SETELAH REFRESH
// Seluruh chat disimpan dalam SATU dokumen Firestore (batas ±1 MB). Dokumen yang dikirim (PDF / Word, base64)
// dan gambar besar ikut tersimpan di dalam pesan, jadi dokumen Firestore melebihi batas → setDoc GAGAL diam-diam
// → setelah refresh yang termuat cuma versi lama (judul ada, isi chat kosong).
// Solusi: sebelum disimpan, kalau kebesaran, buang dulu isi base64 yang berat (nama file tetap tersimpan).
// Teks chat & jawaban AI SELALU tersimpan. Di layar (memori) semuanya tetap utuh sampai refresh.
// ─────────────────────────────────────────────
const FIRESTORE_SAFE_LIMIT = 900_000; // karakter JSON; batas Firestore ±1.048.576 byte

function slimSessionForFirestore(session: ChatSession): ChatSession {
  const s: any = JSON.parse(JSON.stringify(session));
  const size = () => JSON.stringify(s).length;
  if (size() <= FIRESTORE_SAFE_LIMIT) return s;

  // 1) isi dokumen terlampir (base64) dibuang, nama file tetap
  for (const m of s.messages || []) {
    if (Array.isArray(m.pdfs)) {
      m.pdfs = m.pdfs.map((p: any) => (p && p.data ? { name: p.name, noData: true } : p));
    }
  }
  if (size() <= FIRESTORE_SAFE_LIMIT) return s;

  // 2) gambar base64 dibuang dari yang terbesar sampai muat
  for (let guard = 0; guard < 200 && size() > FIRESTORE_SAFE_LIMIT; guard++) {
    let best: { m: any; kind: 'image' | 'images'; idx: number; len: number } | null = null;
    for (const m of s.messages || []) {
      if (typeof m.image === 'string' && m.image.startsWith('data:') && (!best || m.image.length > best.len)) {
        best = { m, kind: 'image', idx: -1, len: m.image.length };
      }
      if (Array.isArray(m.images)) {
        m.images.forEach((im: any, i: number) => {
          if (typeof im === 'string' && im.startsWith('data:') && (!best || im.length > best.len)) {
            best = { m, kind: 'images', idx: i, len: im.length };
          }
        });
      }
    }
    if (!best) break;
    if (best.kind === 'image') {
      delete best.m.image;
    } else {
      best.m.images = best.m.images.filter((_: any, i: number) => i !== best!.idx);
      if (best.m.images.length === 0) delete best.m.images;
    }
  }
  return s;
}

// ─────────────────────────────────────────────
// LOADING STATE — sekarang di-scope PER chatId,
// bukan satu flag global. Ini yang bikin loading
// gak lagi "nyasar" ke chat lain saat user pindah
// chat sementara chat sebelumnya masih streaming.
// ─────────────────────────────────────────────
type ActivityStatus = 'idle' | 'image' | 'pdf' | 'docs' | 'excel' | 'ppt' | 'ebook';

// 🔧 BARU: sumber pencarian yang sedang masuk — dipakai UI loading pencarian
// (chip favicon + domain). Bentuknya sama dengan msg.sources.
interface SearchSource {
  title: string;
  url: string;
  srcType: string;
  // 🔧 BARU: link redirect asli dari Gemini (vertexaisearch). Kalau diklik di browser,
  // langsung diarahkan ke artikelnya — dipakai popup sumber untuk buka artikel & ambil judulnya.
  redirect?: string;
}

interface ChatLoadingState {
  isSending: boolean;
  isSearching: boolean;
  webCount: number;
  postCount: number;
  activityStatus: ActivityStatus;
  sources: SearchSource[];
  // 🔧 BARU: progres pencarian buat kartu loading (langkah, kata kunci, waktu mulai)
  searchStage: SearchStage;
  searchQueries: string[];
  // 🔧 BARU: kalimat loading dari pemahaman model
  searchTopic: string;
  searchStartedAt: number | null;
  // kalimat temuan dari model kecil + jenis loading khusus (kode / gambar / dokumen)
  searchNotes: string[];
  variant: LoadingVariant | null;
}

const DEFAULT_LOADING_STATE: ChatLoadingState = {
  isSending: false,
  isSearching: false,
  webCount: 0,
  postCount: 0,
  activityStatus: 'idle',
  sources: [],
  searchStage: 'understand',
  searchQueries: [],
  searchTopic: '',
  searchStartedAt: null,
  searchNotes: [],
  variant: null,
};

// `projects` = daftar Project user (dari useProjects). Dipakai buat menyisipkan instruksi project ke chat yang ada di dalamnya.
// Cadangan: minta server membaca riwayat chat (kalau pembacaan langsung dari HP gagal atau kosong). Hanya baca.
async function loadChatsViaServer(): Promise<ChatSession[] | null> {
  try {
    const tok = await auth?.currentUser?.getIdToken();
    if (!tok) return null;
    const out: ChatSession[] = [];
    let offset: number | null = 0;
    for (let guard = 0; offset !== null && guard < 30; guard++) {
      const r = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` }, body: JSON.stringify({ kind: 'loadchats', offset }) });
      if (!r.ok) return out.length ? out : null;
      const j: any = await r.json();
      (j.chats || []).forEach((c: ChatSession) => out.push(c));
      offset = typeof j.next === 'number' ? j.next : null;
    }
    return out;
  } catch { return null; }
}

export function useChat(projects: Project[] = []) {
  // bahasa tampilan: dipakai untuk semua teks loading
  const { profile } = useProfile();
  const subState = useSubscription();
  // batas halaman / slide dokumen menurut paket (gratis 13, Lite 20, Plus 30, Pro 40)
  const deepSearch = subState.isActive && (subState.plan === 'plus' || subState.plan === 'pro');
  const srcN = deepSearch ? 10 : 6;   // jumlah sumber yang ditampilkan: dasar 6, mendalam 10
  const maxDocPages = ({ free: 13, lite: 20, plus: 30, pro: 40 } as Record<string, number>)[subState.isActive ? subState.plan : 'free'] || 13;
  const langRef = useRef('id');
  langRef.current = normalizeLang(profile.lang);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([
    { id: 'initial', title: 'Chat Baru', messages: [], date: formatTimestamp(), isTemporary: false }
  ]);
  const [activeChatId, setActiveChatId] = useState<string>('initial');
  // false selama riwayat chat pertama kali dimuat → sidebar menampilkan kerangka berkilau, bukan daftar kosong yang tiba-tiba terisi
  const [chatsReady, setChatsReady] = useState(false);
  const [chatMode, setChatMode] = useState<ChatMode>('auto');

  // Map chatId -> status loading masing-masing chat.
  const [loadingStates, setLoadingStates] = useState<Record<string, ChatLoadingState>>({});

  const patchLoading = (chatId: string, patch: Partial<ChatLoadingState>) => {
    setLoadingStates(prev => ({
      ...prev,
      [chatId]: { ...(prev[chatId] || DEFAULT_LOADING_STATE), ...patch },
    }));
  };

  // 🔧 BARU: naikkan langkah loading — tidak pernah mundur
  const bumpStage = (chatId: string, stage: SearchStage) => {
    const order: SearchStage[] = ['understand', 'search', 'read', 'write'];
    setLoadingStates(prev => {
      const cur = prev[chatId] || DEFAULT_LOADING_STATE;
      if (order.indexOf(stage) <= order.indexOf(cur.searchStage)) return prev;
      return { ...prev, [chatId]: { ...cur, searchStage: stage } };
    });
  };

  // 🔧 BARU: isi kata kunci sementara (hanya kalau belum ada kata kunci dari Gemini)
  const seedQuery = (chatId: string, q: string) => {
    if (!q) return;
    setLoadingStates(prev => {
      const cur = prev[chatId] || DEFAULT_LOADING_STATE;
      if (cur.searchQueries.length > 0) return prev;
      return { ...prev, [chatId]: { ...cur, searchQueries: [q] } };
    });
  };

  const clearLoading = (chatId: string) => {
    setLoadingStates(prev => {
      if (!(chatId in prev)) return prev;
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
  };

  useEffect(() => {
    let isMounted = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // pengaman: kalau jaringan lambat, kerangka berkilau tidak boleh tampil selamanya
    const readyTimer = setTimeout(() => { if (isMounted) setChatsReady(true); }, 6000);
    const fetchChats = async (attempt = 0) => {
      if (!auth?.currentUser) return;
      try {
        const uid = auth.currentUser.uid;
        const snapshot = await getDocs(collection(db, 'users', uid, 'chats'));
        // Kalau koneksi ke server Firestore belum nyambung, getDocs diam-diam memberi isi CACHE HP (sering kosong) tanpa error.
        // Itu penyebab riwayat tampak kosong. Tandai, jangan hapus apa pun dari data setengah ini, dan coba ulang sampai dapat data server.
        const fromCache = !!snapshot.metadata?.fromCache;
        let gotServer = false;
        const loaded: ChatSession[] = [];
        snapshot.forEach(doc => { loaded.push(doc.data() as ChatSession); });

        // 🔧 BARU: chat kosong (tidak pernah dipakai) dibuang dari Firestore dan tidak ditampilkan.
        // Dulu setiap "chat baru" langsung tersimpan walau tidak pernah diisi, jadi menumpuk.
        // Chat kosong yang ada di dalam Project tetap dipertahankan (sengaja dibuat user).
        const empties = loaded.filter(s => !(s.messages && s.messages.length > 0) && !(s as any).projectId);
        if (!fromCache) empties.forEach(s => { deleteDoc(doc(db, 'users', uid, 'chats', s.id)).catch(() => {}); });
        const kept = loaded.filter(s => !empties.includes(s));

        // Cadangan lewat server kalau bacaan langsung kosong / hanya dari cache HP
        if ((fromCache || kept.length === 0) && isMounted) {
          const viaServer = await loadChatsViaServer();
          if (viaServer && viaServer.length > 0) {
            kept.length = 0;
            viaServer.forEach(c => kept.push(c));
            gotServer = true;
          }
        }
        if (kept.length > 0 && isMounted) {
          kept.sort((a, b) => Number(b.id) - Number(a.id));
          // hanya mengganti chat kosong awal (bukan chat yang sedang dipakai user saat percobaan ulang)
          setChatSessions(prev => (prev.length === 1 && prev[0].id === 'initial' && !(prev[0].messages && prev[0].messages.length)) ? kept : prev);
          setActiveChatId(prev => (prev === 'initial' ? kept[0].id : prev));
        }
        if (isMounted && (!fromCache || gotServer || kept.length > 0)) setChatsReady(true);
        if (fromCache && !gotServer && isMounted) {
          const wait = [1500, 3000, 6000, 12000, 25000, 45000][attempt];
          if (wait) retryTimer = setTimeout(() => { if (isMounted) fetchChats(attempt + 1); }, wait);
        }
      } catch (e) {
        console.error("Error load chats from Firestore:", e);
        const viaServer = await loadChatsViaServer();
        if (viaServer && viaServer.length > 0 && isMounted) {
          viaServer.sort((a, b) => Number(b.id) - Number(a.id));
          setChatSessions(prev => (prev.length === 1 && prev[0].id === 'initial' && !(prev[0].messages && prev[0].messages.length)) ? viaServer : prev);
          setActiveChatId(prev => (prev === 'initial' ? viaServer[0].id : prev));
          setChatsReady(true);
          return;
        }
        // Gagal baca (gangguan jaringan / Firestore sesaat): jangan dibiarkan kosong, coba lagi otomatis (2, 5, 12, 30 detik)
        const wait = [2000, 5000, 12000, 30000][attempt];
        if (wait && isMounted) retryTimer = setTimeout(() => { if (isMounted) fetchChats(attempt + 1); }, wait);
      }
    };

    const unsubscribe = auth?.onAuthStateChanged(user => { if (user) fetchChats(); });
    return () => { isMounted = false; clearTimeout(readyTimer); if (retryTimer) clearTimeout(retryTimer); if (unsubscribe) unsubscribe(); };
  }, []);

  // ✅ EDIT 2 (BARU): chat hasil Automations (dibikin server /api/run-tasks) muncul realtime tanpa reload
  useEffect(() => {
    let unsubSnap: (() => void) | null = null;
    const unsubAuth = auth?.onAuthStateChanged((user: any) => {
      unsubSnap?.(); unsubSnap = null;
      if (!user) return;
      const q = query(collection(db, 'users', user.uid, 'chats'), where('fromTask', '==', true));
      unsubSnap = onSnapshot(q, (snap) => {
        const incoming: ChatSession[] = [];
        snap.docChanges().forEach(ch => { if (ch.type === 'added') incoming.push(ch.doc.data() as ChatSession); });
        if (!incoming.length) return;
        setChatSessions(prev => {
          const have = new Set(prev.map(s => s.id));
          const fresh = incoming.filter(s => !have.has(s.id)).sort((a, b) => Number(b.id) - Number(a.id));
          return fresh.length ? [...fresh, ...prev] : prev;
        });
      }, (err) => console.error('Listener chat Automations gagal:', err));
    });
    return () => { unsubSnap?.(); unsubAuth?.(); };
  }, []);

  // Balasan pengingat dari server muncul realtime di chat asalnya
  useEffect(() => {
    let unsubSnap: (() => void) | null = null;
    const unsubAuth = auth?.onAuthStateChanged((user: any) => {
      unsubSnap?.(); unsubSnap = null;
      if (!user) return;
      const q = query(collection(db, 'users', user.uid, 'chats'), where('hasReminder', '==', true));
      unsubSnap = onSnapshot(q, (snap) => {
        const fired: Record<string, any[]> = {};
        snap.docChanges().forEach(ch => {
          if (ch.type === 'removed') return;
          const data = ch.doc.data() as ChatSession;
          const f = (data.messages || []).filter((m: any) => m.isReminderFire);
          if (f.length) fired[data.id] = f;
        });
        if (!Object.keys(fired).length) return;
        setChatSessions(prev => prev.map(s => {
          const f = fired[s.id];
          if (!f) return s;
          const have = new Set(s.messages.map((m: any) => m.rid).filter(Boolean));
          const add = f.filter(m => !have.has(m.rid));
          return add.length ? { ...s, messages: [...s.messages, ...add] } : s;
        }));
      }, (err) => console.error('Listener balasan pengingat gagal:', err));
    });
    return () => { unsubSnap?.(); unsubAuth?.(); };
  }, []);

  const syncSessionToDb = async (session: ChatSession) => {
    if (!auth?.currentUser || session.isTemporary) return;
    try {
      const uid = auth.currentUser.uid;
      // 🔧 dokumen terlampir disimpan per potongan di users/{uid}/chats/{id}/files, pesan cuma menyimpan rujukannya
      const offloaded = await offloadChatFiles(uid, session);
      // 🔧 FIX: sisa isi base64 yang masih berat dibuang kalau chat hampir melewati batas 1 MB Firestore
      const cleanSession = slimSessionForFirestore(offloaded);
      await setDoc(doc(db, 'users', uid, 'chats', session.id), cleanSession, { merge: true });
    } catch (e) {
      console.error("Gagal simpan chat ke Firestore:", e);
    }
  };

  // ─────────────────────────────────────────────
  // 🎙️ CYLEN VOICE → RIWAYAT CHAT
  // LiveVoiceMode mengirim CustomEvent tiap selesai satu giliran tanya-jawab.
  // Di sini pesannya dimasukkan ke chat yang sedang aktif (persis seperti chat
  // teks), jadi otomatis muncul di sidebar/riwayat, dapat judul otomatis, dan
  // ikut tersinkron ke Firestore. Satu sesi voice = satu chat (dikunci di
  // giliran pertama, walau user pindah chat saat voice masih terbuka).
  // ─────────────────────────────────────────────
  const activeChatIdRef = useRef(activeChatId);
  activeChatIdRef.current = activeChatId;

  // 🤖 kartu izin agent milik chat sebelumnya tidak ikut terbawa ke chat lain
  useEffect(() => { cancelPendingAgentActions(); clearAgentActions(); }, [activeChatId]);
  // loading disembunyikan selama kartu izin tampil, supaya alurnya: loading → kartu → klik Izinkan → kartu hilang → loading → jawaban
  const agentBusy = useAgentBusy(activeChatId);

  const voiceChatIdRef = useRef<string | null>(null);

  useEffect(() => {
    const onStart = () => { voiceChatIdRef.current = null; };
    const onEnd = () => { voiceChatIdRef.current = null; };

    const onTurn = (e: Event) => {
      const { userText, assistantText } = (e as CustomEvent).detail || {};
      if (typeof userText !== 'string' || !userText.trim()) return;

      const chatId = voiceChatIdRef.current ?? activeChatIdRef.current;
      voiceChatIdRef.current = chatId;

      const newMsgs: Message[] = [
        { role: 'user', content: userText.trim(), timestamp: formatTimestamp(), source: 'voice' },
      ];
      if (typeof assistantText === 'string' && assistantText.trim()) {
        newMsgs.push({ role: 'assistant', content: assistantText.trim(), timestamp: formatTimestamp(), source: 'voice' });
      }

      setChatSessions(prev => {
        const next = prev.map(s => {
          if (s.id !== chatId) return s;
          let title = s.title;
          if ((title === 'Chat Baru' || title === 'New Chat') && !s.isTemporary) {
            title = userText.trim().slice(0, 30) + (userText.trim().length > 30 ? '...' : '');
          }
          return { ...s, messages: [...s.messages, ...newMsgs], title, date: formatTimestamp() };
        });
        const updated = next.find(s => s.id === chatId);
        if (updated && !updated.isTemporary) syncSessionToDb(updated);
        return next;
      });
    };

    window.addEventListener('cylen-voice-start', onStart);
    window.addEventListener('cylen-voice-end', onEnd);
    window.addEventListener('cylen-voice-turn', onTurn);
    return () => {
      window.removeEventListener('cylen-voice-start', onStart);
      window.removeEventListener('cylen-voice-end', onEnd);
      window.removeEventListener('cylen-voice-turn', onTurn);
    };
  }, []);

  const activeSession = chatSessions.find(s => s.id === activeChatId) || chatSessions[0];
  const messages = activeSession.messages;
  const isTemporary = activeSession.isTemporary || false;

  // ── Foto / video yang tersimpan per potongan (rujukan "cyfile:...") dimuat saat chat dibuka ──
  // Setelah refresh, pesan hanya memuat rujukan; isinya diunduh sekali lalu menggantikan rujukan di memori.
  const triedMediaRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const refs = chatMediaRefsIn(messages as any[]).filter(r => !triedMediaRef.current.has(r));
    if (refs.length === 0) return;
    refs.forEach(r => triedMediaRef.current.add(r)); // sekali coba per rujukan, supaya tidak mengulang kalau gagal
    const sid = activeChatId;
    loadChatMediaMap(refs).then(map => {
      if (map.size === 0) return;
      const swap = (x: any) => (typeof x === 'string' && map.has(x) ? map.get(x) : x);
      setChatSessions(prev => prev.map(s => s.id !== sid ? s : {
        ...s,
        messages: s.messages.map((m: any) => {
          const touchImgs = Array.isArray(m.images) && m.images.some((x: any) => map.has(x));
          const touchImg = typeof m.image === 'string' && map.has(m.image);
          if (!touchImgs && !touchImg) return m;
          return { ...m, ...(touchImgs ? { images: m.images.map(swap) } : {}), ...(touchImg ? { image: swap(m.image) } : {}) };
        }),
      }));
    });
  }, [activeChatId, messages]);

  // Yang ditampilkan ke layar: rujukan yang belum selesai dimuat disembunyikan (jangan jadi gambar rusak).
  // Pesan tanpa rujukan tetap objek yang sama, jadi memo bubble tidak terganggu.
  const displayMessages = useMemo(() => (messages as any[]).map((m: any) => {
    const hasBadImgs = Array.isArray(m.images) && m.images.some((x: any) => isChatMediaRef(x));
    const hasBadImg = isChatMediaRef(m.image);
    if (!hasBadImgs && !hasBadImg) return m;
    const imgs = hasBadImgs ? m.images.filter((x: any) => !isChatMediaRef(x)) : m.images;
    return { ...m, images: imgs && imgs.length > 0 ? imgs : undefined, image: hasBadImg ? undefined : m.image };
  }) as Message[], [messages]);

  // Status loading yang DIEKSPOS ke UI — cuma diambil dari chat yang lagi aktif dilihat.
  // Kalau chat lain (yang gak lagi dibuka) masih streaming di background, itu gak
  // akan nongol di sini karena key map-nya beda dari activeChatId.
  const activeLoading = loadingStates[activeChatId] || DEFAULT_LOADING_STATE;
  const { isSending, isSearching, webCount, postCount, activityStatus, sources: searchSources, searchStage, searchQueries, searchTopic, searchStartedAt, searchNotes, variant: loadingVariant } = activeLoading;

  const updateChat = (targetChatId: string, newMessages: Message[], inputText?: string, shouldSync: boolean = false) => {
    setChatSessions(prev => {
      const next = prev.map(session => {
        if (session.id === targetChatId) {
          let newTitle = session.title;
          if ((session.title === 'Chat Baru' || session.title === 'New Chat') && inputText && !session.isTemporary) {
            newTitle = inputText.slice(0, 30) + (inputText.length > 30 ? '...' : '');
          }
          return { ...session, messages: newMessages, title: newTitle, date: formatTimestamp() };
        }
        return session;
      });
      if (shouldSync) {
        const updated = next.find(s => s.id === targetChatId);
        if (updated && !updated.isTemporary) syncSessionToDb(updated);
      }
      return next;
    });
  };

  const togglePin = (msgIndex: number) => {
    setChatSessions(prev => {
      const next = prev.map(session => session.id === activeChatId ? { ...session, messages: session.messages.map((m, i) => i === msgIndex ? { ...m, pinned: !m.pinned } : m) } : session);
      const updated = next.find(s => s.id === activeChatId);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
  };

  const pinnedMessages = displayMessages.filter(m => m.pinned);

  const checkAndSetReminder = (text: string, currentChatId: string) => {
    if (/ingetin|ingatkan|nanti jam|ingat|inget/i.test(text)) {
      setTimeout(() => {
        setChatSessions(prev => {
          const next = prev.map(session => {
            if (session.id === currentChatId) {
              return { ...session, messages: [...session.messages, { role: 'assistant', content: `Halo CEO! Sistem mendeteksi rencana Anda sebelumnya. Apakah agenda ini sudah selesai?`, timestamp: formatTimestamp(), isAutoReminder: true, quotedText: text }] };
            }
            return session;
          });
          const updated = next.find(s => s.id === currentChatId);
          if (updated && !updated.isTemporary) syncSessionToDb(updated);
          return next;
        });
      }, 10000);
    }
  };

  const sendMessage = async (inputText: string, attachedImage: string | null, attachedImages?: string[], attachedPdfs?: { data: string; name: string }[], directText?: string, baseMessages?: Message[], gate?: () => Promise<boolean>, onRejected?: () => void) => {
    const finalText = directText !== undefined ? directText : inputText;
    const images = attachedImages && attachedImages.length > 0 ? attachedImages : (attachedImage ? [attachedImage] : []);

    // Guard pakai status loading milik chat yang akan dikirimi pesan (activeChatId saat ini),
    // bukan flag global.
    const alreadySending = loadingStates[activeChatId]?.isSending;
    if ((!finalText.trim() && images.length === 0 && (!attachedPdfs || attachedPdfs.length === 0)) || alreadySending) return;

    // chatId di-lock di sini. Walaupun user pindah ke chat lain sambil ini masih
    // jalan (streaming), semua update di bawah tetap nempel ke chat yang BENAR ini,
    // bukan ke chat yang lagi ditampilkan belakangan.
    const chatId = activeChatId;

    // 🔧 FIX BUG: sebelumnya field `pdfs` gak pernah dimasukin ke userMessage,
    // padahal ChatBubble.tsx udah nunggu `msg.pdfs` buat nampilin pill PDF di
    // bubble pesan user. attachedPdfs sendiri sebenarnya SAMPAI ke AI (dipakai
    // di chatWithGeminiStream di bawah), tapi gak pernah ikut disimpen ke
    // object message yang dirender ke layar — makanya pill PDF ilang begitu
    // pesan udah terkirim walau attachment-nya kepakai buat analisis AI.
    const userMessage: Message = { 
      role: 'user', 
      content: finalText, 
      timestamp: formatTimestamp(), 
      image: images[0] || undefined, 
      images: images.length > 0 ? images : undefined,
      pdfs: attachedPdfs && attachedPdfs.length > 0 ? attachedPdfs : undefined,
    };
    const currentMessages = [...(baseMessages || messages), userMessage];
    
    updateChat(chatId, currentMessages, finalText, true);
    const sendStartedAt = Date.now();
    const code = classifyCode(finalText, currentMessages.slice(0, -1));
    const loadVariant: LoadingVariant | null = detectVariant('', images.length > 0, !!(attachedPdfs && attachedPdfs.length > 0)) || (code.kind ? 'code' : null);
    const lang = langRef.current;
    let sendFinished = false;
    let flowNotes: string[] = [];
    let flowQueries: string[] = [];
    let thinkSecs = 0;
    patchLoading(chatId, { isSending: true, isSearching: false, activityStatus: 'idle', searchStage: 'understand', searchQueries: [], searchTopic: '', searchNotes: [], variant: loadVariant, sources: [], searchStartedAt: sendStartedAt });
    // Jatah dicek SESUDAH bubble tampil, supaya kirim pesan terasa instan. AI belum dipanggil sampai lolos.
    if (gate && !(await gate().catch(() => false))) {
      updateChat(chatId, baseMessages || messages, undefined, true); // tarik lagi bubble yang tadi
      patchLoading(chatId, DEFAULT_LOADING_STATE);
      onRejected?.(); // teks dikembalikan ke kolom ketik
      return;
    }

    // Model gambar / video / suara dipilih di popup: pesan ini langsung jadi perintah buat media
    // Minta dibuatkan video lewat Cylen biasa (tanpa memilih model video) → otomatis pakai P-Video 2 Pro (paling murah)
    const pickedModel = getChosenModel();
    const pickedIsMedia = !!pickedModel && findRunwareModel(pickedModel)?.kind !== 'chat';
    const wantsMakeVideo = !pickedIsMedia && images.length === 0 && !(attachedPdfs && attachedPdfs.length > 0) && finalText.length < 3000 && !code.kind
      && /\b(buat(kan|in)?|bikin(in|kan)?|generate|create|make)\s+(\S+\s+){0,8}(video|vidio|animasi|klip)\b/i.test(finalText.slice(0, 200))
      && !/\b(cari|carikan|cariin|rekomendasi|youtube|yt|tonton|nonton|link|script|naskah|skenario|storyboard|ide|konsep|caption|judul|deskripsi|cara|tips|tutorial|aplikasi|editor|edit|download|unduh|kompres)\b/i.test(finalText.slice(0, 200));
    const chosenMedia = pickedIsMedia ? pickedModel : wantsMakeVideo ? 'prunaai:p-video@2-pro' : pickedModel;
    if (chosenMedia && findRunwareModel(chosenMedia)?.kind !== 'chat') {
      const timestamp = formatTimestamp();
      // kartu abu berkilau dulu (belum disimpan), lalu diganti hasilnya di tempat yang sama
      // finalText ikut dikirim supaya kartu loading seukuran rasio video yang diminta user (9:16, 3:4, dst.)
      updateChat(chatId, [...currentMessages, { role: 'assistant', content: mediaPlaceholder(chosenMedia, finalText), timestamp } as Message]);
      const content = await generateMedia(chosenMedia, finalText, lang);
      updateChat(chatId, [...currentMessages, { role: 'assistant', content, timestamp } as Message], undefined, true);
      patchLoading(chatId, DEFAULT_LOADING_STATE);
      return;
    }
    // kalimat loading dari template sesuai bahasa tampilan (tanpa panggilan AI)
    if (loadVariant) patchLoading(chatId, { searchTopic: loadingText(lang, loadVariant === 'code' && code.kind === 'write' ? 'write' : loadVariant) });
    // Minta dibuatkan dokumen? helix + satu kalimat singkat
    // Lanjutan permintaan dokumen ("coba desain yang berbeda", "ganti warnanya", "buat versi lain") tanpa kata dokumen → tetap dianggap dokumen
    const prevDoc: any = [...currentMessages].reverse().find((m: any) => m.role === 'assistant' && ((m.docs && m.docs.length) || m.doc || m.docLive));
    const lastAssistant: any = [...currentMessages].reverse().find((m: any) => m.role === 'assistant');
    const kindOfPrev = (prevDoc?.docs?.[0]?.kind || prevDoc?.doc?.kind || '') as string;
    const followUpDoc = !!prevDoc && prevDoc === lastAssistant && /\b(desain|design|versi|tema|warna|gaya|template|layout|tampilan|revisi|ubah|ganti|perbaiki|lagi|ulang|berbeda|beda|lain|variasi|foto|gambar|ilustrasi|rapi|rapih)\b/i.test(finalText) && finalText.length < 160
      ? (kindOfPrev === 'PPT' ? 'presentasi' : kindOfPrev === 'PDF' ? 'dokumen PDF' : kindOfPrev === 'EXCEL' ? 'spreadsheet' : 'dokumen Word')
      : null;
    const docKindLabel = detectDocRequest(finalText) || (images.length === 0 ? followUpDoc : null);
    if (docKindLabel) {
      docNote.start(chatId);
      docNote.set(chatId, loadingText(lang, 'doc'));
    }
    trackMessageSent();
    // Pesan minta pengingat / jadwal? Otomatis dibuat jadi Automation (tanpa setup manual)
    if (images.length === 0 && !(attachedPdfs && attachedPdfs.length > 0)) {
      const remRid = `rem-${Date.now()}`;
      let ackShownAt = 0;
      const reminder = await tryCreateReminder(finalText, {
        chatId,
        // AI jawab dulu (paham pesan user) + pil loading
        onUnderstood: (ack) => {
          ackShownAt = Date.now();
          updateChat(chatId, [...currentMessages, { role: 'assistant', content: ack, timestamp: formatTimestamp(), suggestions: [], rid: remRid, scheduleCard: { status: 'pending', title: '' } } as any]);
        },
      });
      if (reminder.handled) {
        // loading minimal 900ms supaya kelihatan
        if (ackShownAt) { const wait = 900 - (Date.now() - ackShownAt); if (wait > 0) await new Promise(r => setTimeout(r, wait)); }
        updateChat(
          chatId,
          [...currentMessages, { role: 'assistant', content: reminder.reply || 'Jadwal dibuat.', timestamp: formatTimestamp(), suggestions: [], rid: remRid, ...(reminder.card ? { scheduleCard: reminder.card } : {}) } as any],
          undefined,
          true,
        );
        clearLoading(chatId);
        return;
      }
    }

    // Instruksi gambar / dokumen / ebook hanya dikirim kalau user memang memintanya
    const wantsEbook = /\b(ebook|e-book|novel|buku)\b/i.test(finalText) && /\b(buat(in|kan)?|bikin(in)?|tulis(kan)?|susun|write|create|make)\b/i.test(finalText);
    const wantsImage = /\b(gambarin|gambarkan|lukis(kan)?|draw)\b/i.test(finalText)
      || (/\b(buat(in|kan)?|bikin(in)?|generate|create|make|desain(in|kan)?|edit|ubah|ganti)\b/i.test(finalText) && /\b(gambar(nya)?|foto(nya)?|ilustrasi|logo|poster|wallpaper|avatar|banner|image|picture)\b/i.test(finalText))
      || (!!lastAssistant?.image && finalText.length < 120 && /\b(ubah|ganti|edit|lagi|ulang|versi|warna|tambah(in|kan)?|hapus)\b/i.test(finalText));
    const wantsDoc = !!docKindLabel || /\b(pdf|docx|word|excel|xlsx|spreadsheet|ppt|pptx|powerpoint|presentasi|slide|dokumen|makalah|proposal)\b/i.test(finalText);
    const featureRules: string[] = [];
    if (wantsImage) featureRules.push('Kalau user minta gambar: AWALI teksmu dengan [GENERATE_IMAGE: <prompt inggris detail>]');
    if (wantsDoc) featureRules.push(docKindLabel === 'file ZIP' ? ZIP_FORMAT_PROMPT : DOC_FORMAT_PROMPT);
    if (wantsEbook) featureRules.push(`Visual Ebook / Novel / Buku: AWALI teksmu dengan 2 tag ini sekaligus:
[GENERATE_IMAGE: <gaya cover detail, bahasa inggris>]
[GENERATE_EBOOK: Judul Buku.pdf] Bab 1... isi lengkap [/GENERATE_EBOOK]
Tulis penjelasan singkat SETELAH tag penutup.`);
    const specialFeaturesInstruction = featureRules.length > 0 ? `\n\n[INSTRUKSI SISTEM WAJIB]:\n${featureRules.join('\n')}` : '';

    let injectedContext = specialFeaturesInstruction + (docKindLabel ? docRequestHint(finalText) + '\n\n[PENTING: ini permintaan dokumen. JANGAN pakai [GENERATE_IMAGE]. ' + (docKindLabel === 'file ZIP' ? 'Isi ZIP = file kode lengkap per @file.' : 'Ilustrasi / foto dibuat dengan baris @img di dalam dokumen. [BATAS HALAMAN: ' + maxDocPages + ' halaman/slide, jangan lebih; kalau user minta lebih, buat ' + maxDocPages + ' dan beri tahu singkat di kalimat penutup.]') + ' Setelah tag penutup dokumen, WAJIB tulis 1-2 kalimat penutup.]' : '') + (loadVariant === 'code' && !docKindLabel ? '\n\n' + CODE_CARD_RULES : '') + (code.vague && !docKindLabel ? ASK_FIRST_RULE : '');
    // ✅ BARU: kalau chat ini ada di dalam sebuah Project yang punya instruksi, instruksinya ikut dikirim ke AI
    // di setiap pesan (sama seperti instruksi sistem lain di atas, tidak tampil di layar & tidak tersimpan di riwayat).
    const chatProject = projects.find(p => p.id === (chatSessions.find(s => s.id === chatId) as any)?.projectId);
    if (chatProject?.instructions?.trim()) {
      injectedContext += `\n\n[INSTRUKSI PROJECT "${chatProject.name}" — ikuti di seluruh jawaban chat ini]:\n${chatProject.instructions.trim()}`;
    }
    let manualSources: SearchSource[] = [];
    const manualImage = ''; // foto berita kini ditempel per paragraf (msg.media), bukan satu foto di atas
    let fxChart: ChartSpec | null = null;
    let siteCards: LinkCard[] = [];
    let newsPool: NewsPhoto[] = [];
    let videoHits: VideoHit[] = [];
    let coreWords: string[] = [];          // kata inti topik (nama tokoh / brand / peristiwa)

    // 🧠 Pahami pesan dengan model (bukan daftar kata kunci): chat biasa atau perlu info / pencarian?
    const hasAttachments = images.length > 0 || !!(attachedPdfs && attachedPdfs.length > 0);
    const recentContext = currentMessages.slice(-4, -1).map(m => `${m.role === 'user' ? 'User' : 'Cylen'}: ${(m.content || '').slice(0, 200)}`).join('\n');
    // Minta dokumen = chat biasa (tanpa kartu pencarian berita); pencarian Google tetap aktif supaya isi dokumennya berdasar data nyata
    // Pertanyaan error / bug: pencarian Google ikut aktif supaya AI bisa mencari info error-nya kalau penyebabnya belum jelas dari kodenya
    const codeBugAsk = loadVariant === 'code' && /\b(bug|error|eror|crash|exception|stack ?trace|gagal|tidak jalan|ga jalan|nggak jalan|undefined|null)\b/i.test(finalText);
    // 🤖 app yang tersambung dicek lebih dulu: pesan yang jelas meminta aksi di app (mis. "cek email terbaru")
    // tidak perlu pencarian berita / web, jadi loading-nya biasa saja, bukan "menelusuri kabar terbarunya"
    const agentConnected = (hasAttachments || docKindLabel) ? {} : await agentConnectedCached();
    const agentOn = Object.values(agentConnected).some(Boolean);
    const appMissing = (hasAttachments || docKindLabel) ? null : missingApp(finalText, agentConnected);
    // potongan kode yang ditempel (bukan laporan error) langsung dianggap chat, tanpa panggilan pengklasifikasi
    const intent0: Intent = (hasAttachments || (code.vague && !docKindLabel) || (loadVariant === 'code' && !codeBugAsk && finalText.includes('```'))) ? { ...CHAT_INTENT } : (docKindLabel || codeBugAsk) ? { ...CHAT_INTENT, search: true } : (appMissing || (agentOn && looksLikeAgentRequest(finalText))) ? { ...CHAT_INTENT } : await analyzeIntent(finalText, recentContext);
    // Pencarian dasar (gratis & Lite): maksimal 2 kata kunci, tanpa mode bedah mendalam. Riset mendalam hanya Plus & Pro.
    const intent: Intent = deepSearch ? intent0 : { ...intent0, deep: false, queries: intent0.queries.slice(0, 2) };

    // chat santai: cuma helix, tanpa teks. Teks hanya untuk pencarian / info.
    const topicLabel = loadingText(lang, intent.fx ? 'fx' : intent.video ? 'video' : intent.news ? 'news' : 'info');
    if (intent.kind === 'info') {
      // loading berganti dari helix 2 titik ke 3 titik + kalimat hidup
      flowQueries = intent.queries.slice(0, 3);
      // judul + kueri pencarian buatan AI (sudah dibetulkan salah ketiknya) tampil bergantian di baris loading, bukan salinan pesan user
      const queryLines = flowQueries.filter(q => !/^site:/i.test(q)).map(q => `${loadingText(lang, 'query')}: ${q}`);
      patchLoading(chatId, { isSearching: true, variant: null, searchTopic: topicLabel, searchQueries: flowQueries, searchStage: 'search', ...(queryLines.length > 0 ? { searchNotes: queryLines } : {}) });
    }

    const isNewsQuery = intent.news && !intent.domain;
    coreWords = topicWords(intent.queries.filter(q => !/^site:/i.test(q)), intent.topic);
    if (coreWords.length === 0) coreWords = topicWords(finalText);
    let isGNewsSuccess = false;

    // Baris temuan di loading = JUDUL ASLI dari sumber (tanpa panggilan AI, tidak dikarang ulang)
    let narrated = false;
    const runNarrate = (titles: string[]) => {
      if (narrated || intent.kind !== 'info' || titles.length < 2) return;
      narrated = true;
      flowNotes = titles.slice(0, 3);
      patchLoading(chatId, { searchNotes: flowNotes });
    };

    // Video: diminta user (podcast / video / youtube) → kartu setelah pembuka; bedah tokoh / brand → video terkait di akhir jawaban
    const wantVideos = intent.kind === 'info' && (intent.video || intent.deep || (intent.subject === 'entity' && !intent.news));
    // Data nyata yang disiapkan sebelum jawaban dibuat: isi situs (kalau user menyebut domain) dan kurs asli
    const [siteData, fxData, vids] = await Promise.all([
      intent.domain ? fetchSite(intent.domain) : Promise.resolve(null),
      intent.fx ? fetchFx(intent.fx.base, intent.fx.quote, intent.fx.days) : Promise.resolve(null),
      wantVideos ? fetchVideos(intent.queries.find(q => !/^site:/i.test(q)) || finalText.slice(0, 80)) : Promise.resolve([] as VideoHit[]),
    ]);
    // ✅ BARU: kata kunci pencarian video tampil di Alur ("Mencari"), sama seperti alur berita.
    // Dipakai kalau model tidak memberi kata kunci (mis. pesan panjang berbahasa Inggris) — pakai kata kunci yang benar-benar dipakai mencari video.
    if (wantVideos && flowQueries.length === 0) {
      flowQueries = [(intent.queries.find(q => !/^site:/i.test(q)) || finalText.slice(0, 80)).trim()];
      patchLoading(chatId, { searchQueries: flowQueries });
    }
    if (vids.length > 0) { videoHits = vids; injectedContext += videosContext(vids); }
    // 🔧 FIX: judul video ikut masuk daftar sumber (link YouTube asli), supaya "Alur" (popup) dan loading ikut menampilkannya.
    // Aturan pilihnya SAMA dengan buildMedia (relevantVideos), jadi yang tampil di Alur = yang jadi kartu video di jawaban.
    if (vids.length > 0) {
      const relVids = relevantVideos(vids, coreWords);
      const shownVids = (relVids.length > 0 || !intent.video ? relVids : vids.slice(0, 3)).slice(0, intent.video ? 6 : 3);
      if (shownVids.length > 0) {
        manualSources = [...manualSources, ...shownVids.map(v => ({ title: v.title, url: `https://www.youtube.com/watch?v=${v.id}`, srcType: 'web' }))];
        patchLoading(chatId, { sources: [...manualSources], webCount: manualSources.length });
        bumpStage(chatId, 'read');
        runNarrate(shownVids.map(v => v.title));
      }
    }
    if (siteData && siteData.items.length > 0) {
      injectedContext += siteContext(siteData);
      manualSources = [...manualSources, ...siteData.items.map(it => ({ title: it.title, url: it.url, srcType: 'web' }))];
      siteCards = siteLinkCards(siteData);
      patchLoading(chatId, { sources: [...manualSources], webCount: manualSources.length });
      bumpStage(chatId, 'read');
    }
    if (fxData) {
      injectedContext += fxContext(fxData);
      fxChart = fxToChart(fxData); // grafik dari data kurs asli, bukan angka tebakan model
    }

    if (isNewsQuery) {
      patchLoading(chatId, { isSearching: true, searchStage: 'search' });
      try {
        const modelQuery = intent.queries.find(q => !/^site:/i.test(q));
        let searchKeyword = cleanNewsKeyword(modelQuery || finalText); // buang kata obrolan ("nah", "kalo", "soal", "gimana") — sisakan topiknya
        if (searchKeyword === '') searchKeyword = 'indonesia OR nasional OR trending';
        if (intent.queries.length === 0) {
          flowQueries = [searchKeyword === 'indonesia OR nasional OR trending' ? 'berita terkini Indonesia' : `berita ${searchKeyword}`];
          patchLoading(chatId, { searchQueries: flowQueries });
        }
        const rssQuery = searchKeyword === 'indonesia OR nasional OR trending' ? '' : searchKeyword;
        // GNews + RSS media besar berjalan bersamaan: dua-duanya artikel asli (judul + foto artikelnya sendiri)
        const [articles, rss] = await Promise.all([
          fetchRealtimeNews(searchKeyword).catch(() => [] as any[]),
          fetchNewsPool(rssQuery).catch(() => [] as NewsPhoto[]),
        ]);
        const seenUrl = new Set<string>();
        const pool: NewsPhoto[] = [];
        for (const a of (articles || []) as any[]) {
          if (!a?.url || seenUrl.has(a.url)) continue;
          seenUrl.add(a.url);
          pool.push({ title: a.title, url: a.url, image: a.image || undefined, site: a.source?.name || '', description: a.description });
        }
        for (const r of rss) { if (!seenUrl.has(r.url)) { seenUrl.add(r.url); pool.push(r); } }
        // Hanya berita yang membahas topik yang ditanyakan (tanya Jensen Huang → jangan muncul berita lain)
        const rel = relevantNews(pool, coreWords);
        pool.length = 0; pool.push(...rel);
        if (pool.length > 0) {
          newsPool = pool;
          injectedContext += newsPoolContext(pool);
          manualSources = [...manualSources, ...pool.slice(0, srcN).map(a => ({ title: a.title, url: a.url, srcType: 'web' }))];
          isGNewsSuccess = true;
          // 🔧 sumber berita sudah diketahui di awal → langsung kirim ke UI loading pencarian
          patchLoading(chatId, { sources: [...manualSources], webCount: manualSources.length });
          bumpStage(chatId, 'read');
          runNarrate(pool.slice(0, Math.min(8, srcN)).map(a => a.title));
        }
      } catch (e) { console.error(e); }
    }

    // Pencarian web umum lewat mesin sendiri (gratis), kalau belum ada data dari berita / situs / kurs.
    // Laporan bug dilewati supaya potongan kode user tidak dikirim ke mesin pencari.
    if (intent.search && !codeBugAsk && newsPool.length === 0 && !siteData && !fxData) {
      const hits = await fetchWeb(intent.queries.find(q => !/^site:/i.test(q)) || finalText);
      if (hits.length > 0) {
        injectedContext += webContext(hits);
        manualSources = [...manualSources, ...hits.map(h => ({ title: h.title, url: h.url, srcType: 'web' }))];
        patchLoading(chatId, { sources: [...manualSources], webCount: manualSources.length });
        bumpStage(chatId, 'read');
        runNarrate(hits.map(h => h.title));
      }
    }

    // Instruksi dinamis dari pemahaman model (foto tersebar, bedah mendalam, tautan resmi, video, domain, kurs)
    injectedContext += buildIntentInstruction(intent, { userText: [...currentMessages.filter(m => m.role === 'user').slice(-2).map(m => m.content), String(lastAssistant?.content || '').slice(0, 600)].join('\n'), hasSiteData: !!siteData && siteData.items.length > 0, hasFxChart: !!fxChart, hasNewsData: newsPool.length > 0, hasVideoData: videoHits.length > 0 });

    // 🤖 AGENT: kalau user sudah menyambungkan app (GitHub / Gmail / Drive), AI boleh menjalankan aksi di app itu.
    // Kalau belum ada app tersambung, ini tidak melakukan apa-apa (tanpa panggilan ke server).
    // daftar aksi agent panjang (±1000 token): hanya dikirim kalau pesan menyangkut app, atau jawaban sebelumnya membahas app (lanjutan)
    const APP_ANY_RE = /\b(e-?mail|gmail|surel|inbox|kotak masuk|draft|drive|google docs?|spreadsheet|sheets?|kalender|calendar|jadwal|github|repo|repository|issue|pull request|commit|notion|canva|slack|outlook|youtube|instagram|reddit|discord|whatsapp|figma|vercel|netlify)\b/i;
    if (agentOn && (looksLikeAgentRequest(finalText) || APP_ANY_RE.test(finalText) || APP_ANY_RE.test(String(lastAssistant?.content || '').slice(0, 800)))) injectedContext += agentSystemPrompt(agentConnected);
    if (appMissing) injectedContext += `\n\n[PENTING]: User minta membuka ${appMissing}, tapi ${appMissing} belum terbaca tersambung. Jawab singkat saja: minta user mengecek / menyambungkannya di menu Konektor. JANGAN mencari berita, JANGAN mengarang isi, JANGAN membahas hal lain.`;

    // Pencarian web (grounding) aktif kalau model menilai perlu
    const needsSearch = intent.search;
    // Pesan yang butuh bedah mendalam otomatis memakai mode Think (kalau mode masih Auto)
    // Mode Auto dinilai dari PESAN ASLI user (bukan yang sudah ditempeli instruksi sistem)
    const autoThink = !code.vague && (intent.deep || !!docKindLabel || wantsEbook || loadVariant === 'code' || !!(attachedPdfs && attachedPdfs.length > 0) || THINK_RE.test(finalText) || finalText.length > 400);
    const effectiveChatMode: ChatMode = chatMode === 'auto' ? ((autoThink ? 'think' : 'spark') as ChatMode) : chatMode;

    // 🔧 Timer efek ngetik (tick tiap 50ms) — di luar try supaya bisa dibersihkan di finally apa pun yang terjadi.
    // Jawaban pencarian / penjelasan: TIDAK diketik sedikit demi sedikit. Loading tetap tampil sampai teks, pil sumber
    // dan foto siap, lalu semuanya muncul bersamaan (tidak ada urutan teks → foto → pil yang berantakan).
    const holdReveal = intent.kind === 'info' && !docKindLabel && !loadVariant;
    const isCodeAnswer = loadVariant === 'code' && !docKindLabel;
    const typer = {
      shown: 0,                 // jumlah karakter yang sudah tampil di layar
      budget: 0,                // sisa pecahan karakter antar-tick
      lastTick: 0,
      lastPainted: -1,
      sourcesDirty: false,
      streamDone: false,
      ready: false,             // bubble AI sudah dibuat?
      timer: null as ReturnType<typeof setInterval> | null,
      onDrained: null as (() => void) | null,
    };

    try {
      // Hanya MAX_HISTORY pesan terakhir yang dikirim ke AI, dan selalu diawali pesan user
      const recent = currentMessages.filter((m, i) => m.role !== 'system' && (i === currentMessages.length - 1 || !!m.content)).slice(-MAX_HISTORY);
      while (recent.length > 1 && recent[0].role !== 'user') recent.shift();
      // foto / dokumen dari chat sebelumnya ikut dikirim lagi supaya AI tetap ingat
      const files = withPastAttachments(await loadPastFiles(currentMessages.slice(-MAX_HISTORY, -1)), images, attachedPdfs);
      // foto kiriman user bisa dipakai di dokumen (src=user:N)
      const docPics = setUserImages(files.images);
      const docPicNote = docKindLabel && docPics > 0
        ? `\n\n[FOTO USER: ${docPics} foto tersedia, bernomor sesuai urutan yang kamu lihat. Kalau user minta fotonya dipakai di dokumen, tulis @img ... src=user:1 sampai src=user:${docPics}. Kalau foto itu hanya CONTOH desain, tiru gayanya saja, jangan dipasang.]`
        : '';
      const chatMessages = recent.map((m, idx, arr) => {
        if (idx === arr.length - 1) return { role: m.role as 'user'|'assistant', content: m.content + (injectedContext || '') + files.note + docPicNote };
        return { role: m.role as 'user'|'assistant', content: m.content.length > 900 ? m.content.slice(0, 900) + ' …(dipotong)' : m.content };
      });

      // permintaan belum jelas: memori tidak ikut dikirim, supaya AI tidak menebak dari obrolan lama
      const memSaveAsk = MEM_SAVE_ASK_RE.test(finalText) && !/\b(jam|menit|besok|nanti|lusa|pukul)\b/i.test(finalText);
      // ingatan ikut dibaca juga untuk dokumen / kode / agen, tapi hanya yang nyambung (maks 5) dan ditaruh di akhir prompt
      let memShown = false;
      const showMem = (k: 'memRead' | 'memSave') => { if (needsSearch) return; memShown = true; patchLoading(chatId, { isSearching: true, variant: null, searchTopic: loadingText(lang, k), searchStage: 'search' }); };
      const memoryContextString = (code.vague || wantsImage || intent.kind === 'info') ? '' : await buildMemoryContext(finalText, () => showMem('memRead'));
      if (memSaveAsk && !isTemporary) { showMem('memSave'); await autoSaveMemory([{ role: 'user', content: finalText }], true).catch(() => {}); }
      if (memShown) patchLoading(chatId, { isSearching: false, variant: loadVariant, searchTopic: loadVariant ? loadingText(lang, loadVariant === 'code' && code.kind === 'write' ? 'write' : loadVariant) : '' });
      if (memSaveAsk && chatMessages.length > 0) chatMessages[chatMessages.length - 1].content += '\n\n[User minta sesuatu diingat dan itu sudah dicatat ke memorinya. Konfirmasi dengan satu kalimat singkat di awal jawaban, sebut apa yang dicatat.]';
      
      // LOKASI DIHAPUS - tidak ada lagi navigator.geolocation
      const stream = await chatWithGeminiStream(chatMessages, needsSearch, undefined, files.images.length > 0 ? files.images : undefined, files.pdfs, effectiveChatMode, memoryContextString);

      let fullText = '';
      let sources: SearchSource[] = [...manualSources];
      const uriToIndex = new Map<string, number>(); // 🔧 uri Gemini -> indeks di `sources` (cegah duplikat + dipakai pil sumber)
      let lastSupports: any[] = [];
      let lastChunkList: any[] = [];
      let lastQueriesKey = ''; // 🔧 BARU: cegah patch kata kunci berulang
      let generatedImage = manualImage;
      let localWebCount = manualSources.length;
      let localPostCount = 0;
      const resolver = createResolver(); // ikuti link sumber → gambar utama / video, selagi jawaban diketik

      if (isNewsQuery && isGNewsSuccess) patchLoading(chatId, { webCount: localWebCount, sources: [...sources] });

      // ─────────────────────────────────────────────
      // 🔧 EFEK NGETIK MULUS
      // Gemini ngirim teks per blok besar (apalagi pakai Google Search / mode Think),
      // dulu setiap blok langsung ditempel ke layar → kelihatan muncul per paragraf.
      // Sekarang data yang datang ditampung di `fullText`, lalu timer 40ms membuka teks
      // sedikit demi sedikit dengan kecepatan adaptif (makin banyak antrean, makin cepat),
      // jadi alirannya halus dan nggak pernah ketinggalan jauh.
      // ─────────────────────────────────────────────
      // dokumen yang sedang ditulis AI (kartu loading dengan isi asli); null kalau bukan permintaan dokumen
      let docLive: { kind: string; name: string; source: string; live: boolean }[] | null = null;
      const paint = (text: string) => {
        const dl = docLive;
        setChatSessions(prev => prev.map(session =>
          session.id === chatId
            ? {
                ...session,
                messages: session.messages.map((m, idx) =>
                  idx === session.messages.length - 1
                    ? { ...m, content: text, sources: sources.length > 0 ? sources : undefined, suggestions: [], ...(dl ? { docLive: dl } : {}) } as any
                    : m
                ),
              }
            : session
        ));
      };

      const tick = () => {
        const now = performance.now();
        const dt = Math.min(now - typer.lastTick, 1000); // tab di background → timer melambat, jangan loncat terlalu jauh
        typer.lastTick = now;

        const exDoc = extractDocsFromText(fullText);
        // dokumen: yang diketik di atas kartu hanya kalimat pembuka (isi dokumen & penutup tidak ikut)
        // 🤖 AI menulis tag aksi agent → teks pembuka tidak ditampilkan; loading agent (logo app + status) yang tampil
        const agentHold = agentOn && fullText.includes('[AGENT_TOOL:');
        const target = agentHold ? '' : getStreamingDisplayText(exDoc ? exDoc.before : fullText);
        if (typer.shown > target.length) typer.shown = target.length;

        if (holdReveal) {
          typer.shown = target.length;
          if (typer.streamDone && typer.onDrained) { const done = typer.onDrained; typer.onDrained = null; done(); }
          return;
        }

        const backlog = target.length - typer.shown;
        if (backlog > 0) {
          // Lagi streaming : kejar antrean dengan konstanta waktu ±1,2 dtk (minimum 40 karakter/dtk)
          // Stream selesai : kuras sisa dalam ±0,35 dtk
          // Jawaban kode: teks penjelasan cepat (tidak ada efek ngetik lambat setelah kartu kode)
          const cps = isCodeAnswer
            ? (typer.streamDone ? Math.max(backlog / 0.12, 1500) : Math.min(Math.max(backlog / 0.35, 300), 6000))
            : typer.streamDone
            ? Math.max(backlog / 0.35, 150)
            : Math.min(Math.max(backlog / 1.2, 40), 2000);
          typer.budget += cps * (dt / 1000);
          const n = Math.floor(typer.budget);
          if (n > 0) {
            typer.budget -= n;
            let next = Math.min(target.length, typer.shown + n);
            // jangan belah emoji (surrogate pair) di tengah
            const code = target.charCodeAt(next - 1);
            if (next < target.length && code >= 0xD800 && code <= 0xDBFF) next++;
            typer.shown = next;
          }
        } else {
          typer.budget = 0;
        }

        // kartu dokumen baru muncul setelah kalimat pembuka selesai diketik
        const nextLive = exDoc && typer.shown >= target.length ? exDoc.docs.map(d => ({ kind: d.kind as string, name: d.name, source: d.source, live: !d.complete })) : null;
        const sig = (l: typeof nextLive) => (l ? l.map(d => `${d.name}:${d.source.length}:${d.live}`).join('|') : '');
        if (sig(nextLive) !== sig(docLive)) { docLive = nextLive; typer.sourcesDirty = true; }
        if (typer.shown !== typer.lastPainted || typer.sourcesDirty) {
          paint(target.slice(0, typer.shown));
          typer.lastPainted = typer.shown;
          typer.sourcesDirty = false;
        }

        if (typer.streamDone && typer.shown >= target.length && typer.onDrained) {
          const done = typer.onDrained;
          typer.onDrained = null;
          done();
        }
      };

      // Alur berpikir yang disimpan di pesan (baris "Berpikir N dtk >" di atas jawaban)
      const makeFlow = () => {
        const agentSteps = agentLoad.steps(chatId);
        if (intent.kind !== 'info' && !loadVariant && !docKindLabel && !TAG_DOC_ANY.test(fullText) && agentSteps.length === 0) return null;
        return {
          secs: thinkSecs || Math.max(1, Math.round((Date.now() - sendStartedAt) / 1000)),
          topic: intent.kind === 'info' ? topicLabel : '',
          queries: flowQueries,
          notes: flowNotes,
          titles: intent.kind === 'info' ? sourceTitles(sources) : [], // ✅ judul asli (artikel / video) ikut tersimpan di pesan
          mode: chatMode,
          ...(intent.deep ? { deep: true } : {}), // ✅ BARU: tanda deep research, dibaca filter "Deep research" di Sidebar
          ...(intent.kind !== 'info' && loadVariant ? { variant: loadVariant } : {}),
          ...(agentSteps.length > 0 ? { agent: { steps: agentSteps } } : {}),
        };
      };

      // Bubble AI baru dibuat saat teks PERTAMA datang (bukan sebelum request jalan),
      // supaya selama retry diam-diam nggak ada bubble kosong + action bar yang nongol.
      const ensureAssistant = () => {
        if (typer.ready) return;
        typer.ready = true;
        thinkSecs = Math.max(1, Math.round((Date.now() - sendStartedAt) / 1000));
        updateChat(chatId, [...currentMessages, { role: 'assistant', content: '', timestamp: formatTimestamp(), suggestions: [], ...(makeFlow() ? { flow: makeFlow() } : {}) } as any]);
        typer.lastTick = performance.now();
        typer.timer = setInterval(tick, 50);
      };

      let currentActivity: ActivityStatus = 'idle';
      let streamCut = false; // jawaban terputus di tengah (jaringan): teks yang sudah masuk disimpan + tombol Lanjutkan

      try {
        for await (const chunk of stream) {
          const c = chunk as GenerateContentResponse;
          fullText += c.text || '';
          if (fullText.length > 0) ensureAssistant();

          if (currentActivity === 'idle') {
            if (fullText.includes('[GENERATE_EBOOK:')) { currentActivity = 'ebook'; patchLoading(chatId, { activityStatus: 'ebook' }); }
            // PDF / Word / Excel / PPT tidak memakai activityStatus lagi: kartunya hidup di dalam pesan (msg.docLive)
            else if (!docKindLabel && !TAG_DOC_ANY.test(fullText) && fullText.includes('[GENERATE_IMAGE:')) { currentActivity = 'image'; patchLoading(chatId, { activityStatus: 'image' }); }
          }

          const gm: any = c.candidates?.[0]?.groundingMetadata;
          if (gm?.groundingChunks?.length) lastChunkList = gm.groundingChunks;
          if (gm?.groundingSupports?.length) lastSupports = gm.groundingSupports;
          // 🔧 BARU: kata kunci asli yang dipakai Gemini → tampil sebagai chip di kartu loading
          if (Array.isArray(gm?.webSearchQueries) && gm.webSearchQueries.length > 0) {
            const qs: string[] = gm.webSearchQueries.filter((q: any) => typeof q === 'string' && q.trim()).slice(0, 4);
            const key = qs.join('|');
            if (qs.length > 0 && key !== lastQueriesKey) { lastQueriesKey = key; flowQueries = qs; patchLoading(chatId, { searchQueries: qs }); }
          }
          const chunks = c.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (chunks) {
            const existingUrls = new Set(sources.map(s => s.url));
            chunks.forEach(ch => {
              const uri = ch.web?.uri || '';
              if (ch.web && uri && !uriToIndex.has(uri) && !existingUrls.has(uri)) {
                let url = uri;
                const isRedirect = uri.includes('vertexaisearch');
                if (isRedirect) url = `https://www.google.com/search?q=${encodeURIComponent(ch.web.title?.split(/[-|]/)[0].trim() || '')}`;
                sources.push({ title: ch.web.title || 'Ref', url, srcType: 'web', ...(isRedirect ? { redirect: uri } : {}) });
                existingUrls.add(url);
                uriToIndex.set(uri, sources.length - 1);
                typer.sourcesDirty = true;
                if (/x\.com|twitter\.com/i.test(url)) localPostCount++; else localWebCount++;
              }
            });
            // 🔧 BARU: ikut kirim daftar sumber ke UI loading pencarian (chip favicon + domain)
            patchLoading(chatId, { webCount: localWebCount, postCount: localPostCount, sources: [...sources] });
            // sumber dari pencarian Google → cari gambar & video-nya di latar belakang
            resolver.request(sources.slice(manualSources.length).map(sourceKey));
            bumpStage(chatId, 'read');
            if (sources.length >= 2) runNarrate(sources.map(x => x.title).filter(t => t && !/^(ref|[a-z0-9-]+\.[a-z.]+)$/i.test(t)));
          }
          bumpStage(chatId, 'write');
        }
      } catch (streamErr) {
        // 🔧 Stream putus di tengah jalan TAPI teks sudah masuk → pertahankan teksnya,
        // jangan diganti kartu "Connection Issue". Error baru dianggap error kalau belum ada teks sama sekali.
        if (fullText.trim().length === 0) throw streamErr;
        streamCut = true;
        console.warn('[Cylen] Stream terputus di tengah jalan, teks yang sudah masuk dipertahankan.', streamErr);
      }

      // 🤖 AGENT: AI meminta menjalankan aksi di app user (maks 3 putaran).
      // Aksi berisiko (kirim email, bikin issue) WAJIB disetujui user lewat KARTU IZIN di chat (bukan popup browser);
      // server juga menolak kalau belum disetujui.
      // Dibatalkan / gagal → langsung diberi tahu apa adanya (tanpa menunggu penjelasan AI).
      // Berhasil → AI menjelaskan hasilnya; kalau penjelasan gagal dibuat, hasil mentahnya tetap ditampilkan.
      if (agentOn) {
        let call = parseAgentCall(fullText);
        let agentHistory: { role: 'user' | 'assistant'; content: string }[] = chatMessages;
        for (let round = 0; call && round < 3; round++) {
          const toolName = call.tool;

          // loading berganti ke logo app + kalimat status ("Mengecek email"), Alur ikut tercatat
          agentLoad.begin(chatId, toolName);
          // aksi berisiko: muncul kartu izin, menunggu user klik Izinkan / Tolak; aksi baca langsung jalan
          const ran = await runAgentAction(toolName, call.args, { chatId });
          agentLoad.end(chatId, ran.ok);
          if (!ran.ok) {
            fullText = ran.reason === 'rejected'
              ? 'Oke, aksi dibatalkan. Tidak ada yang diubah.'
              : agentFailText(toolName, lang);
            call = null;
            break;
          }
          const out = ran.result;

          agentHistory = [
            ...agentHistory,
            { role: 'assistant', content: call.raw },
            { role: 'user', content: `[HASIL AKSI AGENT]\nHasil ${toolName}: ${out}\n\nJelaskan hasilnya ke user dengan bahasa biasa. Jangan tulis tag AGENT_TOOL lagi kecuali butuh aksi lanjutan.` },
          ];
          const argsStr = JSON.stringify(call.args).slice(0, 160);
          const t0 = Date.now();
          try {
            // batas tunggu 25 detik (dulu bisa sampai ±2,5 menit karena retry 4 x 40 dtk)
            const next = await Promise.race([
              (async () => {
                const agentStream = await chatWithGeminiStream(agentHistory, false, undefined, undefined, undefined, effectiveChatMode, memoryContextString);
                let s = '';
                for await (const ch of agentStream) s += (ch as GenerateContentResponse).text || '';
                if (!s.trim()) throw Object.assign(new Error('jawaban kosong'), { type: 'empty' });
                return s;
              })(),
              new Promise<string>((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout 25 dtk'), { type: 'timeout' })), 25000)),
            ]);
            fullText = next;
            call = parseAgentCall(next);
          } catch (e: any) {
            console.error('[Cylen] Penjelasan hasil aksi gagal dibuat', e);
            const secs = Math.round((Date.now() - t0) / 1000);
            // info debug singkat (kelihatan langsung di chat, tanpa perlu console)
            const why = `${e?.type || 'error'} · ${String(e?.detail || e?.message || '').slice(0, 80)} · ${secs}s · ${toolName} ${argsStr}`;
            console.warn('[Cylen] ringkasan aksi tidak jadi:', why);
            fullText = agentFallbackText(out);
            call = null;
          }
        }
        if (!hideAgentTag(fullText).trim()) fullText = 'Aksinya sudah diproses.';
        // waktu di baris "Thinking N dtk" = total sejak pesan dikirim (termasuk aksi di app)
        if (agentLoad.steps(chatId).length > 0) thinkSecs = Math.max(1, Math.round((Date.now() - sendStartedAt) / 1000));
      }

      // Pastikan bubble AI ada (walau balasannya kosong), lalu tunggu efek ngetik selesai
      // sebelum lanjut bikin file/gambar & finalisasi.
      ensureAssistant();
      typer.streamDone = true;
      await new Promise<void>(resolve => {
        typer.onDrained = resolve;
        setTimeout(resolve, 6000); // jaring pengaman: jangan pernah nunggu selamanya
      });
      if (typer.timer) { clearInterval(typer.timer); typer.timer = null; }
      if (holdReveal) thinkSecs = Math.max(1, Math.round((Date.now() - sendStartedAt) / 1000));

      let finalRawText = fullText;
      let docResult: { docs: { kind: string; name: string; source: string }[]; intro: string } | null = null;
      const exFinal = extractDocsFromText(fullText);
      if (exFinal) {
        docResult = { docs: exFinal.docs.map(d => ({ kind: d.kind as string, name: d.name, source: d.source.trim() })), intro: hideTagsWhileStreaming(exFinal.before) };
        // yang dianggap teks jawaban = kalimat penutup saja; pembuka disimpan di msg.doc.intro
        finalRawText = exFinal.after;
      }
      let generatedFileInfo: { name: string, dataUrl: string, type: string } | null = null;
      let finalGeneratedImage = generatedImage;

      const imgMatch = finalRawText.match(/\[GENERATE_IMAGE:\s*(.*?)\]/s);
      if (imgMatch && docResult) {
        finalRawText = finalRawText.replace(imgMatch[0], ''); // permintaan dokumen: ilustrasi dibuat lewat @img di dalam dokumen, bukan gambar terpisah
      } else if (imgMatch) {
        finalRawText = finalRawText.replace(imgMatch[0], '');
        const imgData = await generateImageWithGemini(imgMatch[1]);
        if (imgData) finalGeneratedImage = imgData;
      }

      const matchers = [
        { type: 'EBOOK', regex: /\[GENERATE_EBOOK:\s*(.*?)\]([\s\S]*?)(?:\[\/GENERATE_EBOOK\]|$)/s, generator: (title: string, content: string) => generateVisualEbookPDF(title, content, finalGeneratedImage) },
        { type: 'PDF', regex: /\[GENERATE_PDF:\s*(.*?)\]([\s\S]*?)(?:\[\/GENERATE_PDF\]|$)/s, generator: generateProfessionalPDF },
        { type: 'DOCS', regex: /\[GENERATE_DOCS:\s*(.*?)\]([\s\S]*?)(?:\[\/GENERATE_DOCS\]|$)/s, generator: generateProfessionalDOCX },
        { type: 'EXCEL', regex: /\[GENERATE_EXCEL:\s*(.*?)\]([\s\S]*?)(?:\[\/GENERATE_EXCEL\]|$)/s, generator: generateProfessionalXLSX },
        { type: 'PPT', regex: /\[GENERATE_PPT:\s*(.*?)\]([\s\S]*?)(?:\[\/GENERATE_PPT\]|$)/s, generator: generateProfessionalPPT }
      ];

      for (const m of (docResult ? [] : matchers)) {
        const found = finalRawText.match(m.regex);
        if (found) {
          finalRawText = finalRawText.replace(found[0], '');
          try {
            await new Promise(r => setTimeout(r, 1000));
            const title = found[1].trim();
            const content = found[2].trim();
            // 🔧 FIX: ekstensi lama di judul dibuang dulu, lalu dipasang ekstensi asli
            // (pdf/docx/xlsx/pptx). Sebelumnya jadi "X.pdf.pdf", "X.csv.excel", "X.docs", "X.ppt".
            const baseName = stripFileExtension(title) || 'Dokumen';
            const dataUrl = await m.generator(baseName, content);
            generatedFileInfo = { name: `${baseName}.${FILE_EXT[m.type] || 'file'}`, dataUrl, type: m.type };
          } catch (e) { console.error(`Gagal bikin ${m.type}:`, e); }
          break;
        }
      }

      let streamCleanFinal = normalizeImageFence(hideTagsWhileStreaming(finalRawText), true);
      const { clean: cleanFinal, suggestions: finalSugg } = parseSuggestions(streamCleanFinal);
      let { clean: finalCleanText, canvasNodes } = parseCanvasTags(cleanFinal);
      // 🔧 BARU: blok ```chart diambil dari teks SEBELUM sitasi dihitung (posisi pil sumber tetap pas)
      const { clean: textWithoutCharts, charts: parsedCharts, placed: parsedPlaced } = parseChartBlocks(finalCleanText);
      finalCleanText = textWithoutCharts;

      if (docResult) { try { docResult.docs.forEach(d => parseDoc(d.kind as any, d.name, d.source)); } catch { docResult = null; } }
      if (generatedFileInfo) {
        finalCleanText = `[${generatedFileInfo.type}_FILE: "${generatedFileInfo.name}"](${generatedFileInfo.dataUrl})\n\n` + finalCleanText;
      }

      // Grafik kurs asli dipasang di dalam jawaban lewat media (awal), bukan di akhir pesan; blok chart karangan model diabaikan
      // Grafik buatan model dipasang INLINE lewat media (tepat di bawah tabel / paragraf tempat blok ditulis), bukan di akhir pesan
      const finalCharts: ChartSpec[] = fxChart ? ((generatedFileInfo || docResult) ? [fxChart] : []) : ((generatedFileInfo || docResult) ? parsedCharts : []);

      const validFinalSuggestions = Array.isArray(finalSugg) ? finalSugg.filter(s => typeof s === 'string' && s.trim().length > 0) : [];

      // 🔧 BARU: sitasi per paragraf (disimpan terpisah dari teks, jadi copy/simpan/memori tetap bersih)
      // Dari Gemini (groundingSupports) + pelengkap: paragraf yang menyebut judul / nama situs sumber ikut dapat pil
      const groundedCitations: Citation[] =
        !generatedFileInfo && !docResult && sources.length > 0 && lastSupports.length > 0
          ? buildCitations(finalCleanText, lastSupports, lastChunkList, uriToIndex)
          : [];
      const citations: Citation[] = !generatedFileInfo && !docResult && sources.length > 0
        ? manualCitations(finalCleanText, sources, groundedCitations)
        : groundedCitations;

      // 🖼️ Foto / video / kartu link dari sumber jawaban (tersebar per paragraf yang menyitir sumbernya)
      resolver.request(videoUrlsInText(finalCleanText), true);
      await resolver.settle(2200);
      const noMedia = !!(generatedFileInfo || docResult);
      // Tokoh / brand / tempat yang disebut di jawaban → foto Wikipedia berjudul persis (tidak ada pencarian longgar)
      const entities = (!noMedia && intent.kind === 'info') ? await fetchAnswerEntities(finalCleanText, finalText).catch(() => []) : [];
      // Grafik otomatis dari tabel / daftar angka di jawaban kalau model lupa menulis blok ```chart
      const auto = (!noMedia && intent.kind === 'info' && !fxChart && parsedCharts.length === 0) ? autoChartFromText(finalCleanText) : null;
      const media = noMedia
        ? []
        : buildMedia({ text: finalCleanText, citations, sources, resolver, photoCap: intent.kind === 'info' ? Math.max(photoCapFor(intent.photos), 4) : photoCapFor(intent.photos), entities, extraCharts: [...(fxChart ? [] : parsedPlaced), ...(auto ? [auto] : [])], topicWords: coreWords, links: siteCards, newsPool, chart: fxChart, allowWiki: true, lite: effectiveChatMode === 'spark', videoHits, videoMode: intent.video ? 'asked' : 'related', brandHints: finalText.toLowerCase().match(/[a-z0-9]{4,}/g) || [] });

      setChatSessions(prev => {
        const next = prev.map(session =>
          session.id === chatId
            ? {
                ...session,
                messages: session.messages.map((m, idx) =>
                  idx === session.messages.length - 1
                    ? ({ ...m, content: finalCleanText, suggestions: validFinalSuggestions, ...(streamCut ? { interrupted: true } : {}), image: finalGeneratedImage, sources: sources.length > 0 ? sources : m.sources, ...(citations.length > 0 ? { citations } : {}), ...(finalCharts.length > 0 ? { charts: finalCharts } : {}), ...(media.length > 0 ? { media } : {}), ...(makeFlow() ? { flow: makeFlow() } : {}), ...(docResult ? { docs: docResult.docs, docIntro: docResult.intro, docLive: undefined } : {}) } as any)
                    : m
                ),
              }
            : session
        );
        const updated = next.find(s => s.id === chatId);
        if (updated && !updated.isTemporary) syncSessionToDb(updated);
        return next;
      });

      if (canvasNodes && Array.isArray(canvasNodes)) window.dispatchEvent(new CustomEvent('cylen-canvas-update', { detail: canvasNodes }));
      
      if (!isTemporary) autoSaveMemory([...currentMessages.map(m => ({ role: m.role, content: m.content })), { role: 'assistant' as const, content: finalCleanText }]).catch(() => {});

    } catch (error: any) {
      console.error(error);

      // 🔧 Tipe error sekarang akurat. Kartu "Connection Issue" hanya untuk offline / jaringan
      // beneran bermasalah. Server AI sibuk → 'server'. Bug di kode sendiri → 'failed'.
      let errorType: 'offline' | 'timeout' | 'failed' | 'limit' | 'server' = 'failed';
      if (error instanceof ConnectionError) {
        errorType = error.type;
      } else if (!navigator.onLine) {
        errorType = 'offline';
      }

      updateChat(
        chatId,
        [...currentMessages, { role: 'assistant', content: '', timestamp: formatTimestamp(), isConnectionError: true, connectionErrorType: errorType, connectionErrorDetail: '' } as any], // detail teknis tidak ditampilkan ke user (tetap ada di console)
        undefined,
        true,
      );
    } finally {
      sendFinished = true;
      docNote.clear(chatId);
      agentLoad.clear(chatId);
      if (typer.timer) { clearInterval(typer.timer); typer.timer = null; }
      clearLoading(chatId);
    }
  };

  const retryLastMessage = (targetIndex?: number) => {
    const aiIndex = targetIndex !== undefined ? targetIndex : messages.length - 1;
    let userIndex = -1;
    for (let i = aiIndex; i >= 0; i--) { if (messages[i].role === 'user') { userIndex = i; break; } }
    if (userIndex === -1) return;
    const lastUserMsg = messages[userIndex];
    const newMessages = messages.slice(0, userIndex);
    setChatSessions(prev => {
      const next = prev.map(session => session.id === activeChatId ? { ...session, messages: newMessages } : session);
      const updated = next.find(s => s.id === activeChatId);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
    // 🔧 FIX kecil sekalian: sebelumnya parameter pdfs dikirim `undefined` di sini,
    // jadi kalau user retry pesan yang ada lampiran PDF-nya, PDF itu ilang pas
    // di-generate ulang. Sekarang ikutin pdfs dari pesan aslinya.
    // Setelah refresh, dokumen cuma berupa rujukan (tanpa isi); yang masih berisi data saja yang dikirim ulang ke AI
    const retryPdfs = ((lastUserMsg.pdfs || []) as any[]).filter(p => p && p.data);
    const retryImages = ((lastUserMsg.images || []) as string[]).filter(x => !isChatMediaRef(x));
    const retryImage = lastUserMsg.image && !isChatMediaRef(lastUserMsg.image) ? lastUserMsg.image : null;
    sendMessage(lastUserMsg.content, retryImage, retryImages.length > 0 ? retryImages : undefined, retryPdfs.length > 0 ? retryPdfs : undefined, undefined, newMessages);
  };

  const createNewChat = (isGhostMode: boolean = false) => {
    const newId = Date.now().toString();
    const newSession: ChatSession = { id: newId, title: isGhostMode ? 'Private Chat' : 'Chat Baru', messages: [], date: formatTimestamp(), isTemporary: isGhostMode };
    setChatSessions(prev => { const filtered = prev.filter(s => !s.isTemporary); return [newSession, ...filtered]; });
    setActiveChatId(newId);
    // 🔧 DIUBAH: chat baru TIDAK lagi langsung disimpan ke Firestore. Dulu setiap "chat baru" membuat dokumen kosong
    // walau tidak pernah diisi. Sekarang baru tersimpan saat pesan pertama dikirim (sendMessage → updateChat(..., true)),
    // atau saat dimasukkan ke Project / diganti namanya (setChatProject / renameChatSession).
    return newId;
  };

  const renameChatSession = (id: string, newTitle: string) => {
    setChatSessions(prev => {
      const next = prev.map(session => session.id === id ? { ...session, title: newTitle } : session);
      const updated = next.find(s => s.id === id);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
  };

  const pinChatSession = (id: string) => {
    setChatSessions(prev => {
      const next = prev.map(session => session.id === id ? { ...session, isPinned: !(session as any).isPinned } : session);
      const updated = next.find(s => s.id === id);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
  };

  // Arsipkan / keluarkan dari arsip. Disimpan ke Firestore seperti pin, jadi ikut ke semua perangkat.
  const archiveChatSession = (id: string, archived: boolean) => {
    setChatSessions(prev => {
      const cur = prev.find(s => s.id === id);
      if (!cur || !!(cur as any).isArchived === archived) return prev;
      const next = prev.map(session => session.id === id ? { ...session, isArchived: archived } : session);
      const updated = next.find(s => s.id === id);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
  };

  // ✅ BARU: pindahkan chat ke sebuah Project (projectId = id project) atau keluarkan (null).
  // Pilihan user lewat titik tiga di sidebar. Disimpan ke Firestore (field projectId) seperti pin & arsip,
  // jadi ikut tersinkron ke semua perangkat. Tidak menulis apa-apa kalau statusnya sudah sama.
  // Private Chat (isTemporary) tidak pernah disimpan ke server, jadi tidak bisa masuk Project.
  const setChatProject = (id: string, projectId: string | null) => {
    setChatSessions(prev => {
      const cur = prev.find(s => s.id === id);
      if (!cur || cur.isTemporary || ((cur as any).projectId || null) === projectId) return prev;
      // projectId undefined → field hilang dari dokumen Firestore (JSON.stringify membuangnya)
      const next = prev.map(session => session.id === id ? { ...session, projectId: projectId ?? undefined } : session);
      const updated = next.find(s => s.id === id);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
  };

  // Tandai sudah dibaca (read = true) / belum dibaca (read = false). Tidak menulis apa-apa kalau statusnya sudah sama.
  const markChatRead = (id: string, read: boolean) => {
    setChatSessions(prev => {
      const cur = prev.find(s => s.id === id);
      if (!cur || !!(cur as any).isUnread === !read) return prev;
      const next = prev.map(session => session.id === id ? { ...session, isUnread: !read } : session);
      const updated = next.find(s => s.id === id);
      if (updated && !updated.isTemporary) syncSessionToDb(updated);
      return next;
    });
  };

  const deleteChatSession = async (id: string) => {
    setChatSessions(prev => {
      const filtered = prev.filter(session => session.id !== id);
      if (filtered.length === 0) {
        const newId = Date.now().toString();
        setActiveChatId(newId);
        return [{ id: newId, title: 'Chat Baru', messages: [], date: formatTimestamp(), isTemporary: false }];
      }
      if (id === activeChatId) setActiveChatId(filtered[0].id);
      return filtered;
    });
    clearLoading(id);

    if (auth?.currentUser) {
      try {
        await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'chats', id));
      } catch(e) { console.error("Gagal hapus di Firestore", e); }
    }
  };

  return { chatsReady, chatSessions, activeChatId, setActiveChatId, messages: displayMessages, isSending: isSending && !agentBusy, isSearching: isSearching && !agentBusy, webCount, postCount, searchSources, searchStage, searchQueries, searchTopic, searchStartedAt, searchNotes, loadingVariant, activityStatus, sendMessage, createNewChat, togglePin, pinnedMessages, retryLastMessage, chatMode, setChatMode, isTemporary, renameChatSession, pinChatSession, deleteChatSession, archiveChatSession, markChatRead, setChatProject };
}