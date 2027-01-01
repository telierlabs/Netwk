// Gelembung chat & Alur (namespace bubbleUi) bahasa Marathi.
const KEYS = 'docAttached|today|yesterday|you|replying|collapse|readMore|presentation|resend|edit|copy|copied|flow|thoughtFor|close|sec|viewFlow|tapFlow|stCode|stImage|stDoc|stThink|stSearch|stReadSrc|stResult|stWrite|stDoneFiles|stCodeDone|stAnswerDone|stCompose|reading|searching|chart|touchChart|zNodes|zYou|zSynth|zCamera|zTelemetry|zLatency|zCompute|zCanvas|zNoFile|zInviteHuman|zAddAI|fbCode|fbImage|fbDoc'.split('|');
const MR = 'जोडलेला दस्तऐवज|आज|काल|तुम्ही|उत्तर देत आहे|आक्रसा|अधिक वाचा|सादरीकरण|पुन्हा करा|संपादित करा|कॉपी करा|कॉपी झाले|प्रवाह|{n} सेकंद विचार केला|बंद करा|{n} से|प्रवाह पाहा — {label}|प्रवाह पाहण्यासाठी टॅप करा|कोडवर काम सुरू|चित्र पाहत आहे|दस्तऐवज वाचत आहे|विनंती समजून घेत आहे|शोधत आहे|स्रोत वाचत आहे|निकाल|{name} लिहित आहे|पूर्ण: {n} फाइल्स उघडण्यास तयार|कोड पूर्ण|उत्तर पूर्ण|उत्तर तयार करत आहे|{domain} वाचत आहे|माहिती शोधत आहे|आलेख|मूल्ये पाहण्यासाठी आलेखाला स्पर्श करा|{n} सक्रिय नोड एन्क्रिप्टेड|(तुम्ही)|संश्लेषण करत आहे...|कॅमेरा सुरू|सिस्टम टेलिमेट्री|नेटवर्क विलंब|AI संगणन भार|सक्रिय कॅनव्हास|कोणतीही फाइल दाखवलेली नाही.|व्यक्तीला आमंत्रित करा|AI जोडा|कोडचे विश्लेषण करत आहे|चित्र तपासत आहे|दस्तऐवज वाचत आहे'.split('|');

export const P27: Record<string, Record<string, any>> = {
  mr: { bubbleUi: Object.fromEntries(KEYS.map((k, i) => [k, MR[i]])) },
};
