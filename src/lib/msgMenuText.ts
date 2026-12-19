// ─────────────────────────────────────────────
// MSGMENU TEXT — src/lib/msgMenuText.ts
// Semua teks chat grup yang dulu memakai L(id, en): menu pesan, bekas pesan dihapus, toast, panggilan, dialog mulai panggilan.
// Pakai: const mx = usePageText(MSGMENU_NS, MSGMENU_TEXT);
// id & en di sini. Bahasa lain di src/lib/localesP18.ts (namespace 'msgmenu').
// Placeholder: {name} {n} {max}
// ─────────────────────────────────────────────
export const MSGMENU_NS = 'msgmenu';

export const MSGMENU_TEXT = {
  id: {
    reply: 'Balas',
    pin: 'Pin',
    unpin: 'Lepas pin',
    deleteMe: 'Hapus untuk saya',
    deleteAll: 'Hapus untuk semua',
    deletedMe: 'Pesan dihapus untuk kamu',
    deletedAll: 'Pesan dihapus untuk semua',
    failed: 'Gagal, coba lagi',
    youDeleted: 'Anda telah menghapus pesan ini',
    youDeletedOther: 'Anda telah menghapus pesan {name}',
    adminDeletedYours: 'Pesan Anda dihapus oleh admin grup',
    adminDeletedThis: 'Pesan ini dihapus oleh admin grup',
    someoneDeleted: '{name} menghapus pesan ini',
    member: 'anggota',
    tooBig: 'Lampiran terlalu besar untuk grup ini. Kirim lebih sedikit atau file lebih kecil.',
    sendFailed: 'Pesan gagal terkirim, coba lagi.',
    copiedMsg: 'Pesan disalin',
    menuAria: 'Menu pesan',
    joinCall: 'Gabung panggilan',
    startCall: 'Mulai panggilan',
    callEnded: 'Panggilan berakhir',
    callFull: 'Panggilan penuh (maks {max} orang)',
    onlyAdminAI: 'Hanya admin yang bisa menambah AI',
    startQ: 'Mulai panggilan?',
    whoCall: 'Hubungi siapa? · {n} dipilih',
    clear: 'Kosongkan',
    selectAll: 'Pilih semua',
    willRing: 'Akan dihubungi',
    notRung: 'Tidak dihubungi',
    noOthers: 'Belum ada anggota lain di grup',
    aiJoining: 'AI yang ikut',
    limitMax: 'Batas {max} orang di panggilan (kamu + {n}). Yang tidak dipilih tetap bisa gabung lewat kartu di chat.',
    skipNote: 'Yang tidak dipilih tidak dihubungi, tapi tetap bisa gabung sendiri lewat kartu panggilan di chat.',
    startRing: 'Mulai · hubungi {n}',
    startNoRing: 'Mulai tanpa menghubungi',
  },
  en: {
    reply: 'Reply',
    pin: 'Pin',
    unpin: 'Unpin',
    deleteMe: 'Delete for me',
    deleteAll: 'Delete for everyone',
    deletedMe: 'Message deleted for you',
    deletedAll: 'Message deleted for everyone',
    failed: 'Failed, try again',
    youDeleted: 'You deleted this message',
    youDeletedOther: "You deleted {name}'s message",
    adminDeletedYours: 'Your message was deleted by the group admin',
    adminDeletedThis: 'This message was deleted by the group admin',
    someoneDeleted: '{name} deleted this message',
    member: 'a member',
    tooBig: 'Attachment too large for this group. Send fewer or smaller files.',
    sendFailed: 'Message failed to send. Try again.',
    copiedMsg: 'Message copied',
    menuAria: 'Message menu',
    joinCall: 'Join call',
    startCall: 'Start call',
    callEnded: 'Call ended',
    callFull: 'Call is full (max {max} people)',
    onlyAdminAI: 'Only admins can add AI',
    startQ: 'Start a call?',
    whoCall: 'Who to call? · {n} selected',
    clear: 'Clear',
    selectAll: 'Select all',
    willRing: 'Will be rung',
    notRung: 'Not rung',
    noOthers: 'No other members in this group yet',
    aiJoining: 'AI joining',
    limitMax: 'Max {max} people in a call. Others can still join from the card in chat.',
    skipNote: 'People you skip are not rung, but can still join from the call card in chat.',
    startRing: 'Start · call {n}',
    startNoRing: 'Start without calling',
  },
};

/** Isi placeholder: fill(mx.callFull, { max: 5 }) */
export const fill = (s: string, vars: Record<string, string | number>): string => {
  let out = s;
  for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]));
  return out;
};
