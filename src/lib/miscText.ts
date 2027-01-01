// Teks kecil di kolom ketik: tombol perpanjang, jatah habis, dll. Semua bahasa aplikasi.
// Urutan: [Perpanjang, Jatah AI habis, Upgrade untuk lanjut, Naik paket, "{plan} · sisa {n} hari", Jatah AI kamu habis]
const M: Record<string, string[]> = {
  id: ['Perpanjang', 'Jatah AI habis', 'Upgrade untuk lanjut', 'Naik paket', 'Paket {plan} · sisa {n} hari', 'Jatah AI kamu habis untuk sekarang. Nanti terisi lagi saat reset, atau naik paket buat lanjut.'],
  en: ['Renew', 'AI allowance used up', 'Upgrade to continue', 'Switch plan', '{plan} plan · {n} days left', 'Your AI allowance is used up for now. It refills on your next reset, or upgrade to keep going.'],
  ms: ['Sambung', 'Had AI habis', 'Naik taraf untuk teruskan', 'Tukar pelan', 'Pelan {plan} · {n} hari lagi', 'Had AI anda habis buat masa ini. Ia diisi semula pada set semula seterusnya, atau naik taraf untuk teruskan.'],
  jv: ['Perpanjang', 'Jatah AI entek', 'Upgrade supaya bisa terus', 'Munggah paket', 'Paket {plan} · isih {n} dina', 'Jatah AI sampeyan entek saiki. Bakal keisi maneh pas reset, utawa munggah paket supaya bisa terus.'],
  su: ['Perpanjang', 'Jatah AI béak', 'Upgrade pikeun lanjut', 'Naékkeun paket', 'Paket {plan} · sésa {n} poé', 'Jatah AI anjeun béak ayeuna. Bakal kaeusi deui nalika reset, atawa naékkeun paket pikeun lanjut.'],
  fil: ['I-renew', 'Naubos na ang AI allowance', 'Mag-upgrade para magpatuloy', 'Palitan ang plan', '{plan} plan · {n} araw na lang', 'Naubos na pansamantala ang AI allowance mo. Mapupunan ito sa susunod na reset, o mag-upgrade para magpatuloy.'],
  vi: ['Gia hạn', 'Đã hết hạn mức AI', 'Nâng cấp để tiếp tục', 'Đổi gói', 'Gói {plan} · còn {n} ngày', 'Hạn mức AI của bạn tạm thời đã hết. Sẽ được làm mới ở lần đặt lại tiếp theo, hoặc nâng cấp để tiếp tục.'],
  th: ['ต่ออายุ', 'โควตา AI หมดแล้ว', 'อัปเกรดเพื่อใช้ต่อ', 'เปลี่ยนแพ็กเกจ', 'แพ็กเกจ {plan} · เหลือ {n} วัน', 'โควตา AI ของคุณหมดชั่วคราว จะเติมใหม่เมื่อรีเซ็ตรอบถัดไป หรืออัปเกรดเพื่อใช้ต่อ'],
  'zh-CN': ['续期', 'AI 额度已用完', '升级以继续使用', '更换套餐', '{plan} 套餐 · 还剩 {n} 天', '你的 AI 额度暂时用完了。下次重置时会恢复，或升级套餐继续使用。'],
  'zh-TW': ['續訂', 'AI 額度已用完', '升級以繼續使用', '更換方案', '{plan} 方案 · 還剩 {n} 天', '你的 AI 額度暫時用完了。下次重置時會恢復，或升級方案繼續使用。'],
  ja: ['更新', 'AIの利用枠を使い切りました', 'アップグレードして続ける', 'プラン変更', '{plan}プラン · 残り{n}日', 'AIの利用枠を一時的に使い切りました。次のリセットで回復します。続けるにはアップグレードしてください。'],
  ko: ['갱신', 'AI 사용량을 모두 썼어요', '업그레이드하고 계속하기', '플랜 변경', '{plan} 플랜 · {n}일 남음', 'AI 사용량을 잠시 모두 썼어요. 다음 초기화 때 다시 채워지며, 계속하려면 업그레이드해 주세요.'],
  hi: ['नवीनीकरण', 'AI की सीमा खत्म हो गई', 'जारी रखने के लिए अपग्रेड करें', 'प्लान बदलें', '{plan} प्लान · {n} दिन बाकी', 'आपकी AI सीमा अभी के लिए खत्म हो गई है। अगले रीसेट पर फिर भर जाएगी, या जारी रखने के लिए अपग्रेड करें।'],
  bn: ['নবায়ন', 'AI-এর সীমা শেষ', 'চালিয়ে যেতে আপগ্রেড করুন', 'প্ল্যান বদলান', '{plan} প্ল্যান · আর {n} দিন', 'আপনার AI-এর সীমা এখনকার মতো শেষ। পরের রিসেটে আবার পূর্ণ হবে, অথবা চালিয়ে যেতে আপগ্রেড করুন।'],
  ta: ['புதுப்பி', 'AI வரம்பு தீர்ந்துவிட்டது', 'தொடர மேம்படுத்தவும்', 'திட்டத்தை மாற்று', '{plan} திட்டம் · இன்னும் {n} நாட்கள்', 'உங்கள் AI வரம்பு இப்போதைக்கு தீர்ந்துவிட்டது. அடுத்த மீட்டமைப்பில் மீண்டும் நிரம்பும், அல்லது தொடர மேம்படுத்தவும்.'],
  te: ['పునరుద్ధరించు', 'AI పరిమితి అయిపోయింది', 'కొనసాగడానికి అప్‌గ్రేడ్ చేయండి', 'ప్లాన్ మార్చండి', '{plan} ప్లాన్ · {n} రోజులు మిగిలాయి', 'మీ AI పరిమితి ప్రస్తుతానికి అయిపోయింది. తదుపరి రీసెట్\u200cలో మళ్లీ నిండుతుంది, లేదా కొనసాగడానికి అప్\u200cగ్రేడ్ చేయండి.'],
  mr: ['नूतनीकरण', 'AI मर्यादा संपली', 'सुरू ठेवण्यासाठी अपग्रेड करा', 'प्लॅन बदला', '{plan} प्लॅन · {n} दिवस शिल्लक', 'तुमची AI मर्यादा सध्यापुरती संपली आहे. पुढच्या रीसेटला पुन्हा भरेल, किंवा सुरू ठेवण्यासाठी अपग्रेड करा.'],
  ur: ['تجدید', 'AI کی حد ختم ہو گئی', 'جاری رکھنے کے لیے اپ گریڈ کریں', 'پلان تبدیل کریں', '{plan} پلان · {n} دن باقی', 'آپ کی AI کی حد فی الحال ختم ہو گئی ہے۔ اگلے ری سیٹ پر دوبارہ بھر جائے گی، یا جاری رکھنے کے لیے اپ گریڈ کریں۔'],
  ar: ['تجديد', 'انتهى الحد المسموح للذكاء الاصطناعي', 'قم بالترقية للمتابعة', 'تغيير الباقة', 'باقة {plan} · متبقٍ {n} يومًا', 'انتهى الحد المسموح لك من الذكاء الاصطناعي حاليًا. سيُعاد ملؤه عند إعادة الضبط التالية، أو قم بالترقية للمتابعة.'],
  fa: ['تمدید', 'سهمیه هوش مصنوعی تمام شد', 'برای ادامه ارتقا دهید', 'تغییر پلن', 'پلن {plan} · {n} روز مانده', 'سهمیه هوش مصنوعی شما فعلاً تمام شده است. در بازنشانی بعدی دوباره پر می\u200cشود، یا برای ادامه ارتقا دهید.'],
  he: ['חידוש', 'מכסת ה-AI נגמרה', 'שדרג כדי להמשיך', 'החלף חבילה', 'חבילת {plan} · נשארו {n} ימים', 'מכסת ה-AI שלך נגמרה לעת עתה. היא תתמלא באיפוס הבא, או שדרג כדי להמשיך.'],
  tr: ['Yenile', 'Yapay zekâ hakkı bitti', 'Devam etmek için yükselt', 'Paketi değiştir', '{plan} paketi · {n} gün kaldı', 'Yapay zekâ hakkın şimdilik bitti. Bir sonraki sıfırlamada yenilenir ya da devam etmek için yükseltebilirsin.'],
  es: ['Renovar', 'Cupo de IA agotado', 'Mejora para continuar', 'Cambiar de plan', 'Plan {plan} · quedan {n} días', 'Tu cupo de IA se agotó por ahora. Se recarga en el próximo reinicio, o mejora tu plan para continuar.'],
  pt: ['Renovar', 'Limite de IA esgotado', 'Faça upgrade para continuar', 'Trocar de plano', 'Plano {plan} · restam {n} dias', 'Seu limite de IA acabou por agora. Ele recarrega no próximo reinício, ou faça upgrade para continuar.'],
  fr: ['Renouveler', 'Quota d’IA épuisé', 'Passez à l’offre supérieure pour continuer', 'Changer de forfait', 'Forfait {plan} · {n} jours restants', 'Votre quota d’IA est épuisé pour le moment. Il se recharge à la prochaine réinitialisation, ou passez à une offre supérieure pour continuer.'],
  de: ['Verlängern', 'KI-Kontingent aufgebraucht', 'Upgrade zum Weitermachen', 'Tarif wechseln', 'Tarif {plan} · noch {n} Tage', 'Dein KI-Kontingent ist vorerst aufgebraucht. Es füllt sich beim nächsten Zurücksetzen wieder auf, oder upgrade, um weiterzumachen.'],
  it: ['Rinnova', 'Quota IA esaurita', 'Passa a un piano superiore per continuare', 'Cambia piano', 'Piano {plan} · {n} giorni rimasti', 'La tua quota IA è esaurita per ora. Si ricarica al prossimo reset, oppure passa a un piano superiore per continuare.'],
  nl: ['Verlengen', 'AI-tegoed op', 'Upgrade om door te gaan', 'Abonnement wijzigen', 'Abonnement {plan} · nog {n} dagen', 'Je AI-tegoed is voorlopig op. Het wordt bij de volgende reset aangevuld, of upgrade om door te gaan.'],
  ca: ['Renova', 'Quota d’IA esgotada', 'Millora per continuar', 'Canvia de pla', 'Pla {plan} · queden {n} dies', 'La teva quota d’IA s’ha esgotat per ara. Es recarrega al pròxim reinici, o millora el pla per continuar.'],
  sv: ['Förnya', 'AI-kvoten är slut', 'Uppgradera för att fortsätta', 'Byt plan', '{plan}-plan · {n} dagar kvar', 'Din AI-kvot är slut för tillfället. Den fylls på vid nästa återställning, eller uppgradera för att fortsätta.'],
  no: ['Forny', 'AI-kvoten er brukt opp', 'Oppgrader for å fortsette', 'Bytt plan', '{plan}-plan · {n} dager igjen', 'AI-kvoten din er brukt opp for nå. Den fylles på ved neste tilbakestilling, eller oppgrader for å fortsette.'],
  da: ['Forny', 'AI-kvoten er brugt op', 'Opgrader for at fortsætte', 'Skift plan', '{plan}-plan · {n} dage tilbage', 'Din AI-kvote er brugt op for nu. Den fyldes op ved næste nulstilling, eller opgrader for at fortsætte.'],
  fi: ['Uusi', 'Tekoälykiintiö on käytetty', 'Päivitä jatkaaksesi', 'Vaihda pakettia', '{plan}-paketti · {n} päivää jäljellä', 'Tekoälykiintiösi on toistaiseksi käytetty. Se täyttyy seuraavassa nollauksessa, tai päivitä jatkaaksesi.'],
  pl: ['Odnów', 'Limit AI wyczerpany', 'Ulepsz plan, aby kontynuować', 'Zmień plan', 'Plan {plan} · zostało {n} dni', 'Twój limit AI jest na razie wyczerpany. Odnowi się przy następnym resecie lub ulepsz plan, aby kontynuować.'],
  ru: ['Продлить', 'Лимит ИИ исчерпан', 'Перейдите на тариф выше, чтобы продолжить', 'Сменить тариф', 'Тариф {plan} · осталось {n} дн.', 'Лимит ИИ пока исчерпан. Он восстановится при следующем сбросе, или перейдите на тариф выше, чтобы продолжить.'],
  uk: ['Подовжити', 'Ліміт ШІ вичерпано', 'Оновіть тариф, щоб продовжити', 'Змінити тариф', 'Тариф {plan} · залишилось {n} дн.', 'Ліміт ШІ наразі вичерпано. Він відновиться під час наступного скидання, або оновіть тариф, щоб продовжити.'],
};
export type MiscKey = 'renew' | 'aiUsedUp' | 'upgradeGo' | 'switchPlan' | 'planLine' | 'allowDetail';
const I: Record<MiscKey, number> = { renew: 0, aiUsedUp: 1, upgradeGo: 2, switchPlan: 3, planLine: 4, allowDetail: 5 };
export function miscMsg(lang: string, key: MiscKey, vars: { plan?: string; n?: number } = {}): string {
  const row = M[lang] || M.en;
  return (row[I[key]] || M.en[I[key]]).replace('{plan}', vars.plan ?? '').replace('{n}', String(vars.n ?? ''));
}
