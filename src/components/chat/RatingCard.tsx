// Kartu kecil "Bagaimana Cylen menurutmu?" — muncul sekali setelah user sering memakai (≥ 20 pesan), semua paket.
// Ringan: tidak membaca apa pun saat mengetik/streaming. Dicek hanya saat balasan AI baru selesai.
// Muncul halus (fade + naik sedikit, GPU), hilang sendiri setelah dijawab. Disembunyikan selama keyboard terbuka.
import React, { useEffect, useRef, useState } from 'react';
import { db, auth } from '../../lib/firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { useProfile } from '../../hooks/useProfile';

const MIN_MESSAGES = 20;          // dianggap "sudah sering memakai"
const REASK_MS = 7 * 86400000;    // kalau user pilih "Nanti", tanya lagi 7 hari kemudian (maksimal 2x tanya)
const KEYS = { chat: 'cylen_rating_v1', group: 'cylen_rating_group_v1' } as const;

// [judul, bagus, lumayan, tidak bagus, nanti, terima kasih, judul grup]
const T: Record<string, string[]> = {
  id: ['Bagaimana hasil kerja Cylen sejauh ini?', 'Bagus', 'Lumayan', 'Tidak bagus', 'Nanti', 'Makasih! Masukanmu bikin Cylen makin baik.', 'Bagaimana kerja Cylen di grup ini?'],
  en: ["How has Cylen's work been so far?", 'Good', 'Okay', 'Not good', 'Later', 'Thanks! Your feedback makes Cylen better.', "How has Cylen's work been in this group?"],
  ms: ['Bagaimana hasil kerja Cylen setakat ini?', 'Bagus', 'Boleh tahan', 'Tidak bagus', 'Nanti', 'Terima kasih! Maklum balas anda menjadikan Cylen lebih baik.', 'Bagaimana kerja Cylen dalam kumpulan ini?'],
  jv: ['Hasil kerja Cylen nganti saiki piye?', 'Apik', 'Lumayan', 'Ora apik', 'Mengko', 'Matur nuwun! Masukanmu gawe Cylen saya apik.', 'Kerja Cylen ing grup iki piye?'],
  su: ['Hasil gawé Cylen nepi ka ayeuna kumaha?', 'Alus', 'Lumayan', 'Teu alus', 'Engké', 'Hatur nuhun! Pamadegan anjeun ngajadikeun Cylen leuwih alus.', 'Gawé Cylen di grup ieu kumaha?'],
  fil: ['Kumusta ang trabaho ng Cylen sa ngayon?', 'Maganda', 'Okay lang', 'Hindi maganda', 'Mamaya', 'Salamat! Mas gumaganda ang Cylen dahil sa feedback mo.', 'Kumusta ang trabaho ng Cylen sa grupong ito?'],
  vi: ['Công việc của Cylen cho đến nay thế nào?', 'Tốt', 'Tạm ổn', 'Không tốt', 'Để sau', 'Cảm ơn bạn! Góp ý của bạn giúp Cylen tốt hơn.', 'Cylen làm việc trong nhóm này thế nào?'],
  th: ['ผลงานของ Cylen ที่ผ่านมาเป็นอย่างไร?', 'ดี', 'พอใช้', 'ไม่ดี', 'ไว้ทีหลัง', 'ขอบคุณ! ความเห็นของคุณช่วยให้ Cylen ดีขึ้น', 'ผลงานของ Cylen ในกลุ่มนี้เป็นอย่างไร?'],
  'zh-CN': ['Cylen 到目前为止的表现如何？', '好', '还行', '不好', '以后再说', '谢谢！你的反馈让 Cylen 更好。', 'Cylen 在这个群里的表现如何？'],
  'zh-TW': ['Cylen 到目前為止的表現如何？', '好', '還行', '不好', '以後再說', '謝謝！你的回饋讓 Cylen 更好。', 'Cylen 在這個群組裡的表現如何？'],
  ja: ['ここまでのCylenの仕事ぶりはいかがですか？', '良い', 'まあまあ', '良くない', 'あとで', 'ありがとうございます！いただいた声でCylenはもっと良くなります。', 'このグループでのCylenの仕事ぶりはいかがですか？'],
  ko: ['지금까지 Cylen의 작업은 어떠셨나요?', '좋아요', '괜찮아요', '별로예요', '나중에', '감사합니다! 의견이 Cylen을 더 좋게 만들어요.', '이 그룹에서 Cylen의 작업은 어땠나요?'],
  hi: ['अब तक Cylen का काम कैसा रहा?', 'अच्छा', 'ठीक-ठाक', 'अच्छा नहीं', 'बाद में', 'धन्यवाद! आपकी राय से Cylen और बेहतर बनता है।', 'इस ग्रुप में Cylen का काम कैसा रहा?'],
  bn: ['এখন পর্যন্ত Cylen-এর কাজ কেমন লেগেছে?', 'ভালো', 'মোটামুটি', 'ভালো না', 'পরে', 'ধন্যবাদ! আপনার মতামত Cylen-কে আরও ভালো করে।', 'এই গ্রুপে Cylen-এর কাজ কেমন লেগেছে?'],
  ta: ['இதுவரை Cylen-இன் பணி எப்படி இருந்தது?', 'நன்று', 'பரவாயில்லை', 'நன்றாக இல்லை', 'பின்னர்', 'நன்றி! உங்கள் கருத்து Cylen-ஐ மேம்படுத்தும்.', 'இந்தக் குழுவில் Cylen-இன் பணி எப்படி இருந்தது?'],
  te: ['ఇప్పటివరకు Cylen పని ఎలా ఉంది?', 'బాగుంది', 'పర్వాలేదు', 'బాగాలేదు', 'తర్వాత', 'ధన్యవాదాలు! మీ అభిప్రాయం Cylenను మెరుగుపరుస్తుంది.', 'ఈ గ్రూప్‌లో Cylen పని ఎలా ఉంది?'],
  mr: ['आतापर्यंत Cylen चे काम कसे वाटले?', 'चांगले', 'ठीक आहे', 'चांगले नाही', 'नंतर', 'धन्यवाद! तुमच्या अभिप्रायामुळे Cylen अधिक चांगले होते.', 'या ग्रुपमध्ये Cylen चे काम कसे वाटले?'],
  ur: ['اب تک Cylen کا کام کیسا رہا؟', 'اچھا', 'ٹھیک ہے', 'اچھا نہیں', 'بعد میں', 'شکریہ! آپ کی رائے سے Cylen بہتر ہوتا ہے۔', 'اس گروپ میں Cylen کا کام کیسا رہا؟'],
  ar: ['كيف كان عمل Cylen حتى الآن؟', 'جيد', 'مقبول', 'غير جيد', 'لاحقًا', 'شكرًا! رأيك يجعل Cylen أفضل.', 'كيف كان عمل Cylen في هذه المجموعة؟'],
  fa: ['کار Cylen تا اینجا چطور بوده؟', 'خوب', 'بد نیست', 'خوب نیست', 'بعداً', 'ممنون! نظر شما Cylen را بهتر می‌کند.', 'کار Cylen در این گروه چطور بوده؟'],
  he: ['איך הייתה העבודה של Cylen עד עכשיו?', 'טובה', 'סבירה', 'לא טובה', 'אחר כך', 'תודה! המשוב שלך משפר את Cylen.', 'איך הייתה העבודה של Cylen בקבוצה הזו?'],
  tr: ['Cylen’in işi şu ana kadar nasıldı?', 'İyi', 'İdare eder', 'İyi değil', 'Sonra', 'Teşekkürler! Geri bildirimin Cylen’i daha iyi yapıyor.', 'Cylen’in bu gruptaki işi nasıldı?'],
  es: ['¿Cómo ha sido el trabajo de Cylen hasta ahora?', 'Bueno', 'Regular', 'Malo', 'Luego', '¡Gracias! Tu opinión mejora Cylen.', '¿Cómo ha sido el trabajo de Cylen en este grupo?'],
  pt: ['Como tem sido o trabalho do Cylen até agora?', 'Bom', 'Razoável', 'Ruim', 'Depois', 'Obrigado! Sua opinião melhora o Cylen.', 'Como tem sido o trabalho do Cylen neste grupo?'],
  fr: ['Comment trouvez-vous le travail de Cylen jusqu’ici ?', 'Bon', 'Correct', 'Mauvais', 'Plus tard', 'Merci ! Votre avis améliore Cylen.', 'Comment trouvez-vous le travail de Cylen dans ce groupe ?'],
  de: ['Wie war die Arbeit von Cylen bisher?', 'Gut', 'Okay', 'Nicht gut', 'Später', 'Danke! Dein Feedback macht Cylen besser.', 'Wie war die Arbeit von Cylen in dieser Gruppe?'],
  it: ['Com’è stato finora il lavoro di Cylen?', 'Buono', 'Così così', 'Non buono', 'Dopo', 'Grazie! Il tuo parere migliora Cylen.', 'Com’è stato il lavoro di Cylen in questo gruppo?'],
  nl: ['Hoe is het werk van Cylen tot nu toe?', 'Goed', 'Redelijk', 'Niet goed', 'Later', 'Bedankt! Je feedback maakt Cylen beter.', 'Hoe is het werk van Cylen in deze groep?'],
  ca: ['Com ha anat la feina de Cylen fins ara?', 'Bona', 'Passable', 'No gaire bona', 'Més tard', 'Gràcies! La teva opinió millora Cylen.', 'Com ha anat la feina de Cylen en aquest grup?'],
  sv: ['Hur har Cylens arbete varit hittills?', 'Bra', 'Okej', 'Inte bra', 'Senare', 'Tack! Din feedback gör Cylen bättre.', 'Hur har Cylens arbete varit i den här gruppen?'],
  no: ['Hvordan har Cylens arbeid vært så langt?', 'Bra', 'Greit', 'Ikke bra', 'Senere', 'Takk! Tilbakemeldingen din gjør Cylen bedre.', 'Hvordan har Cylens arbeid vært i denne gruppen?'],
  da: ['Hvordan har Cylens arbejde været indtil nu?', 'Godt', 'Okay', 'Ikke godt', 'Senere', 'Tak! Din feedback gør Cylen bedre.', 'Hvordan har Cylens arbejde været i denne gruppe?'],
  fi: ['Millaista Cylenin työ on ollut tähän asti?', 'Hyvää', 'Ihan ok', 'Ei hyvää', 'Myöhemmin', 'Kiitos! Palautteesi tekee Cylenistä paremman.', 'Millaista Cylenin työ on ollut tässä ryhmässä?'],
  pl: ['Jak oceniasz dotychczasową pracę Cylen?', 'Dobra', 'Ujdzie', 'Słaba', 'Później', 'Dzięki! Twoja opinia ulepsza Cylen.', 'Jak oceniasz pracę Cylen w tej grupie?'],
  ro: ['Cum a fost munca lui Cylen până acum?', 'Bună', 'Acceptabilă', 'Nu prea bună', 'Mai târziu', 'Mulțumim! Părerea ta îmbunătățește Cylen.', 'Cum a fost munca lui Cylen în acest grup?'],
  ru: ['Как вам работа Cylen до сих пор?', 'Хорошая', 'Нормальная', 'Плохая', 'Позже', 'Спасибо! Ваш отзыв делает Cylen лучше.', 'Как вам работа Cylen в этой группе?'],
  uk: ['Як вам робота Cylen досі?', 'Хороша', 'Нормальна', 'Погана', 'Пізніше', 'Дякуємо! Ваш відгук робить Cylen кращим.', 'Як вам робота Cylen у цій групі?'],
};
T.zh = T['zh-CN'];

type Saved = { state: 'done' | 'later'; at: number; n: number } | null;
const read = (kind: 'chat' | 'group'): Saved => { try { const v = localStorage.getItem(KEYS[kind]); return v ? JSON.parse(v) : null; } catch { return null; } };
const write = (kind: 'chat' | 'group', v: NonNullable<Saved>) => { try { localStorage.setItem(KEYS[kind], JSON.stringify(v)); } catch { /* abaikan */ } };

const countUserMessages = (sessions: any[]) => {
  let n = 0;
  for (const s of sessions) for (const m of (s.messages || [])) if (m?.role === 'user') n++;
  return n;
};

interface Props {
  // 'chat' = chat pribadi (dihitung dari riwayat chat). 'group' = chat grup (dihitung dari `count` pesan user di grup).
  // Masing-masing muncul sekali sendiri-sendiri, jadi user bisa dapat kartu satu kali di pribadi dan satu kali di grup.
  kind?: 'chat' | 'group';
  isSending?: boolean;
  chatSessions?: any[];
  count?: number;   // khusus kind="group": jumlah pesan yang dikirim user ini di semua grup
  blocked: boolean; // true kalau ada halaman/sidebar/layar lain yang terbuka di atas chat
}

export const RatingCard: React.FC<Props> = ({ kind = 'chat', isSending = false, chatSessions = [], count = 0, blocked }) => {
  const { profile } = useProfile();
  const t = T[profile.lang as string] || T[String(profile.lang || '').split('-')[0]] || T.en;
  const title = kind === 'group' ? (t[6] || t[0]) : t[0];
  const [phase, setPhase] = useState<'hidden' | 'ask' | 'thanks'>('hidden');
  const [shown, setShown] = useState(false); // pemicu transisi masuk/keluar
  const sessionsRef = useRef(chatSessions);
  sessionsRef.current = chatSessions;
  const wasSending = useRef(isSending);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const countRef = useRef(count);
  countRef.current = count;
  const total = () => (kind === 'group' ? countRef.current : countUserMessages(sessionsRef.current));
  const prevGroupCount = useRef(count);

  // Pribadi: dicek HANYA saat balasan AI baru selesai (isSending true → false).
  // Grup: dicek saat jumlah pesan user bertambah (tidak ada "balasan AI selesai" yang pasti di grup).
  useEffect(() => {
    let trigger = false;
    if (kind === 'group') {
      trigger = count > prevGroupCount.current;
      prevGroupCount.current = count;
    } else {
      trigger = wasSending.current && !isSending;
      wasSending.current = isSending;
    }
    if (!trigger || phase !== 'hidden' || blocked) return;
    const saved = read(kind);
    if (saved?.state === 'done') return;
    if (saved?.state === 'later' && (saved.n >= 2 || Date.now() - saved.at < REASK_MS)) return;
    if (total() < MIN_MESSAGES) return;
    later(() => {
      if (document.hidden) return;
      setPhase('ask');
      requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    }, 1800); // jeda setelah balasan selesai, supaya tidak mengagetkan
  }, [isSending, count]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (after = 0) => {
    later(() => {
      setShown(false);
      later(() => setPhase('hidden'), 420);
    }, after);
  };

  const answer = (choice: 'great' | 'okay' | 'poor') => {
    const n = total();
    write(kind, { state: 'done', at: Date.now(), n });
    setPhase('thanks');
    close(2200);
    // kirim ke catatan sendiri; gagal pun tidak mengganggu user
    try {
      const uid = auth?.currentUser?.uid;
      if (uid) {
        void setDoc(doc(db, 'users', uid, 'feedback', kind === 'group' ? 'rating_group' : 'rating'), {
          choice, messages: n, lang: String(profile.lang || ''), at: serverTimestamp(),
        }, { merge: true }).catch(() => {});
      }
    } catch { /* abaikan */ }
  };

  const dismiss = () => {
    const prev = read(kind);
    write(kind, { state: 'later', at: Date.now(), n: (prev?.n || 0) + 1 });
    close();
  };

  if (phase === 'hidden' || blocked) return null;
  return (
    <>
      <style>{`
        .cy-rate{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 112px);display:flex;justify-content:center;padding:0 16px;pointer-events:none;z-index:30;
          opacity:0;transform:translate3d(0,14px,0);transition:opacity .4s ease,transform .4s cubic-bezier(.2,.8,.2,1)}
        .cy-rate.fx{position:fixed;bottom:calc(env(safe-area-inset-bottom,0px) + 104px);z-index:400}
        .cy-rate[data-on="1"]{opacity:1;transform:translate3d(0,0,0)}
        html[data-kb-open] .cy-rate{opacity:0!important;transition-duration:.15s}
        .cy-rate-card{pointer-events:auto;width:100%;max-width:380px;background:var(--sf);border:1px solid var(--bd);border-radius:22px;padding:14px 14px 12px;box-shadow:0 10px 32px -12px rgba(0,0,0,.35)}
        .cy-rate-btn{flex:1;height:42px;border-radius:14px;background:var(--ib);color:var(--text);font-weight:700;font-size:14px;border:1px solid var(--bd);transition:transform .12s ease,background-color .15s ease}
        .cy-rate-btn:active{transform:scale(.95)}
        @media (prefers-reduced-motion:reduce){.cy-rate{transition:none}}
      `}</style>
      <div className={kind === 'group' ? 'cy-rate fx' : 'cy-rate'} data-on={shown ? '1' : '0'} role="dialog" aria-label={title}>
        <div className="cy-rate-card">
          {phase === 'ask' ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)' }}>{title}</span>
                <button onClick={dismiss} style={{ fontSize: 13, fontWeight: 600, color: 'var(--mu)', padding: '4px 6px' }}>{t[4]}</button>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="cy-rate-btn" onClick={() => answer('great')}>{t[1]}</button>
                <button className="cy-rate-btn" onClick={() => answer('okay')}>{t[2]}</button>
                <button className="cy-rate-btn" onClick={() => answer('poor')}>{t[3]}</button>
              </div>
            </>
          ) : (
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', textAlign: 'center', padding: '6px 4px' }}>{t[5]}</div>
          )}
        </div>
      </div>
    </>
  );
};
