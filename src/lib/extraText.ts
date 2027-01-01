// Teks kartu jadwal & penampil file (namespace 'extraUi'). Bahasa lain ada di localesP33.ts.
export const XT_NS = 'extraUi';

export const XT_KEYS = 'sBlocked|sNoPerm|sCreating|sEnable|docWord|kText|kFile|download|share|close|openingPdf|openingDoc|emptyDoc|truncated|openingFile|downloaded|cantShare|cantLoad|loadingFile|noType|noPreview|document'.split('|');

export const xtRow = (row: string): Record<string, string> => {
  const v = row.split('|');
  return Object.fromEntries(XT_KEYS.map((k, i) => [k, v[i]]));
};

export const XT_TEXT = {
  id: xtRow('Notifikasi diblokir browser. Aktifkan lewat pengaturan situs.|Izin notifikasi belum diberikan.|Membuat jadwal…|Aktifkan notifikasi|Dokumen Word|Teks|File|Unduh|Bagikan|Tutup|Membuka PDF...|Membuka dokumen...|Dokumen ini kosong.|(dipotong)|Membuka file...|File diunduh|HP belum bisa membagikan file ini, file diunduh|File tidak bisa dimuat. Cek koneksi lalu coba lagi.|Memuat file...|Pratinjau belum tersedia untuk jenis file ini. Unduh untuk membukanya.|File ini tidak bisa dipratinjau. Unduh untuk membukanya.|Dokumen'),
  en: xtRow('Notifications are blocked by the browser. Turn them on in site settings.|Notification permission has not been granted.|Creating schedule…|Turn on notifications|Word document|Text|File|Download|Share|Close|Opening PDF...|Opening document...|This document is empty.|(truncated)|Opening file...|File downloaded|This phone cannot share this file, so it was downloaded|The file could not be loaded. Check your connection and try again.|Loading file...|No preview for this file type yet. Download it to open it.|This file cannot be previewed. Download it to open it.|Document'),
};
