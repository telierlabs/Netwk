// src/components/chat/components/ui/ScheduleCard.tsx
// Pil jadwal di chat (menggantikan kartu persegi "JADWAL DIBUAT").
//   pending → spinner "Membuat jadwal…"
//   ok      → ikon sesuai isi notif (musik, cuaca, makan, dst; polos tanpa latar bulat, centang kalau tak dikenali) + judul + waktu. Ikon lonceng di kanan HANYA kalau notifikasi belum aktif.
//   ask / error → pesan singkat
// Nama export tetap `ScheduleCard`, jadi ChatBubble & GroupChatBubble tidak perlu ganti import.
// Font tidak diatur di sini: ikut font pilihan user.
import { usePageText } from '../../../../lib/i18n';
import { XT_NS, XT_TEXT } from '../../../../lib/extraText';
import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check, Clock, AlertCircle, Bell, Loader2,
  Music, CloudSun, Utensils, Pill, Dumbbell, Droplet, BookOpen, Briefcase, Phone, ShoppingCart, Moon, Sun,
  Code, Newspaper, Cake, Plane, Wallet, Car, Zap, Shirt, Gamepad2, Film, Coffee, Gift, Calendar, Mail,
  MessageCircle, Users, Home, Stethoscope, Scissors, Sparkles, Camera, Heart, Trash2,
} from 'lucide-react';
import { auth } from '../../../../lib/firebase';
import { enablePush, ensurePush, getPushStatus } from '../../../../lib/pushNotifications';

export interface ScheduleCardData {
  status: 'pending' | 'ok' | 'ask' | 'error';
  title: string;
  when?: string;
  kind?: 'reminder' | 'ai';
  notify?: boolean;
  taskId?: string;
  message?: string;
}

// Ikon notif dipilih dari judul (urutan = prioritas, yang spesifik di atas). Tidak cocok → centang.
type IconC = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
const ICON_RULES: [IconC, RegExp][] = [
  [Gamepad2, /main\s*game|\bgame\b|ngegame|gaming|\bmabar\b|\bpubg\b|mobile legend|\bml\b|valorant|roblox|minecraft|\bps[45]\b/i],
  [Music, /musik|lagu|nyanyi|gitar|piano|spotify|\bband\b|konser|\bdrum\b/i],
  [CloudSun, /cuaca|hujan|payung|panas|mendung/i],
  [Utensils, /makan|sarapan|lunch|dinner|santap|masak|buka puasa|sahur/i],
  [Pill, /obat|vitamin|suplemen|apotek/i],
  [Stethoscope, /dokter|rumah sakit|\bcek up\b|kontrol|periksa|klinik|dentist|dokter gigi/i],
  [Dumbbell, /olahraga|\bgym\b|\blari\b|jogging|workout|latihan|senam|renang|sepeda|futsal|badminton/i],
  [Droplet, /minum|air putih|hidrasi/i],
  [Coffee, /ngopi|kopi|\bteh\b|cafe|kafe/i],
  [Newspaper, /berita|\bnews\b|koran|headline/i],
  [BookOpen, /belajar|baca|kuliah|ujian|tugas|sekolah|kelas|\bles\b|kuis|skripsi|\bpr\b|hafal|ngaji|kursus/i],
  [Briefcase, /kerja|meeting|rapat|kantor|presentasi|deadline|laporan|interview|wawancara/i],
  [Phone, /telepon|telpon|\btelp\b|hubungi|\bcall\b|kabarin|video call/i],
  [Mail, /\bemail\b|\be-mail\b|surat|\bmail\b/i],
  [MessageCircle, /\bchat\b|balas|\bwa\b|whatsapp|\bdm\b|pesan/i],
  [ShoppingCart, /beli|belanja|toko|pasar|checkout|\border\b|pesan makanan/i],
  [Moon, /tidur|istirahat|begadang/i],
  [Sun, /bangun|subuh|\bpagi\b/i],
  [Sparkles, /sholat|salat|shalat|\bdoa\b|dzikir|zikir|ibadah|tahajud|dhuha|gereja|misa/i],
  [Code, /\bkode\b|coding|ngoding|program|\bbug\b|deploy|commit|\bgit\b/i],
  [Film, /nonton|film|movie|bioskop|drakor|anime|netflix|youtube|series|episode/i],
  [Camera, /foto|kamera|photo|selfie/i],
  [Cake, /ulang tahun|ultah|birthday/i],
  [Gift, /kado|hadiah|surprise|kejutan/i],
  [Heart, /pacar|kencan|\bdate\b|anniv|doi|sayang/i],
  [Users, /kumpul|reuni|arisan|nongkrong|temu|ketemu|acara|party|pesta/i],
  [Plane, /pesawat|flight|tiket|bandara|berangkat|liburan|\btrip\b|piknik|kereta|\bbus\b/i],
  [Wallet, /bayar|tagihan|transfer|cicilan|listrik|gaji|utang|bank|pajak/i],
  [Car, /jemput|antar|mobil|motor|servis|bensin|parkir/i],
  [Home, /pulang|rumah|bersih|beres|nyapu|ngepel|bersihin|pindahan/i],
  [Trash2, /sampah|buang/i],
  [Zap, /ngecas|charge|cas hp|baterai/i],
  [Shirt, /laundry|cuci|jemur|setrika|baju/i],
  [Scissors, /potong rambut|cukur|barbershop|salon/i],
  [Calendar, /jadwal|agenda|janji|appointment|booking|reservasi/i],
];
const pickIcon = (title: string): IconC => {
  const t = (title || '').toLowerCase();
  for (const [Ic, re] of ICON_RULES) if (re.test(t)) return Ic;
  return Check;
};

export const ScheduleCard: React.FC<{ card: ScheduleCardData }> = ({ card }) => {
  const uid = auth?.currentUser?.uid;
  const xx = usePageText(XT_NS, XT_TEXT);
  // Izin sudah diberikan? Anggap aktif dulu (tidak ada lonceng yang kedip), lalu dipastikan di belakang layar
  const [push, setPush] = useState(() => {
    const st = getPushStatus(uid);
    return st === 'off' && typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'on' : st;
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (card.status !== 'ok') return;
    let alive = true;
    ensurePush(uid).then(st => { if (alive) setPush(st); });
    return () => { alive = false; };
  }, [card.status, uid]);

  const KindIcon = useMemo(() => pickIcon(card.title), [card.title]);
  const isPending = card.status === 'pending';
  const isOk = card.status === 'ok';
  const isError = card.status === 'error';

  // Lonceng hanya muncul kalau notifikasi belum aktif di perangkat ini
  const showBell = isOk && card.notify !== false && (push === 'off' || push === 'denied');

  const turnOn = async () => {
    if (busy) return;
    if (push === 'denied') { setNote(xx.sBlocked); return; }
    setBusy(true);
    setNote('');
    const res = await enablePush();
    setPush(res.status);
    if (res.status !== 'on') setNote(res.message || xx.sNoPerm);
    setBusy(false);
  };

  if (isPending) {
    // Kartu kerangka berkilau (shimmer), bentuknya sama dengan kartu akhir
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="relative flex w-full items-center gap-3.5 overflow-hidden rounded-3xl border border-[var(--bd)] bg-[var(--sf)] p-3 min-h-[60px]"
      >
        <style>{`
          @keyframes sc-shimmer { 0%{transform:translateX(-100%)} 100%{transform:translateX(100%)} }
          .sc-sk{background:var(--bd);border-radius:999px;opacity:.7}
        `}</style>
        <div className="sc-sk w-9 h-9 flex-shrink-0" />
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <div className="sc-sk h-3 w-[55%]" />
          <div className="sc-sk h-2.5 w-[35%]" />
        </div>
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'linear-gradient(100deg, transparent 20%, color-mix(in srgb, var(--text) 12%, transparent) 50%, transparent 80%)',
            animation: 'sc-shimmer 1.4s ease-in-out infinite',
          }}
        />
      </motion.div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-1.5">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="flex w-full items-center gap-3.5 rounded-3xl border border-[var(--bd)] bg-[var(--sf)] p-3 min-h-[60px]"
      >
        <div
          className="w-9 h-9 flex items-center justify-center flex-shrink-0"
          style={{ color: isError ? '#ef4444' : 'var(--text)' }}
        >
          {isPending ? (
            <Loader2 size={24} strokeWidth={2.2} className="animate-spin" />
          ) : isOk ? (
            <KindIcon size={26} strokeWidth={2} />
          ) : isError ? (
            <AlertCircle size={26} strokeWidth={2} />
          ) : (
            <Clock size={26} strokeWidth={2} />
          )}
        </div>

        <div className="flex-1 min-w-0 py-0.5">
          {isPending ? (
            <p className="text-[14px] font-semibold text-[var(--text)]/55 leading-snug">{xx.sCreating}</p>
          ) : (
            <>
              <p className="text-[15px] font-bold text-[var(--text)] leading-snug break-words">{card.title}</p>
              {isOk && card.when && <p className="text-[12px] font-medium text-[var(--text)]/55 mt-0.5">{card.when}</p>}
              {!isOk && card.message && <p className="text-[12px] font-medium text-[var(--text)]/55 mt-0.5">{card.message}</p>}
            </>
          )}
        </div>

        {showBell && (
          <button
            onClick={turnOn}
            disabled={busy}
            aria-label={xx.sEnable}
            className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 bg-[var(--text)] text-[var(--bg)] active:scale-90 transition-all disabled:opacity-50 [-webkit-tap-highlight-color:transparent]"
          >
            {busy ? <Loader2 size={16} strokeWidth={2.4} className="animate-spin" /> : <Bell size={16} strokeWidth={2.4} />}
          </button>
        )}
      </motion.div>

      {note && <p className="text-[12px] text-[var(--text)]/50 pl-3">{note}</p>}
    </div>
  );
};
