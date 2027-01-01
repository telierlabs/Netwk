// Gabungan semua file terjemahan. Tiap file baru (locales6.ts, dst) cukup di-import & di-spread di sini.
import { L1 } from './locales1';
import { L2 } from './locales2';
import { L3 } from './locales3';
import { L4 } from './locales4';
import { L5 } from './locales5';
import { P1 } from './localesP1';
import { P2 } from './localesP2';
import { P3 } from './localesP3';
import { P4 } from './localesP4';
import { P5 } from './localesP5';
import { P6A } from './localesP6a';
import { P6B } from './localesP6b';
import { P7A } from './localesP7a';
import { P7B } from './localesP7b';
import { P8A } from './localesP8a';
import { P8B } from './localesP8b';
import { P9 } from './localesP9';
import { P10 } from './localesP10';
import { P11A } from './localesP11a';
import { P11B } from './localesP11b';
import { P11C } from './localesP11c';
import { P12 } from './localesP12';
import { P13 } from './localesP13';
import { P14 } from './localesP14';
import { P15 } from './localesP15';
import { P16 } from './localesP16';
import { P17 } from './localesP17';
import { P18 } from './localesP18';
import { P19 } from './localesP19';
import { P20 } from './localesP20';
import { P21 } from './localesP21';
import { P22 } from './localesP22';
import { P23 } from './localesP23';
import { P24 } from './localesP24';
import { P25 } from './localesP25';
import { P26 } from './localesP26';
import { P27 } from './localesP27';
import { P28 } from './localesP28';
import { P29 } from './localesP29';
import { P30 } from './localesP30';
import { P31 } from './localesP31';
import { P32 } from './localesP32';
import { P33 } from './localesP33';
import { P34 } from './localesP34';

type Bundle = Record<string, Record<string, any>>;

// Gabung per bahasa: bagian dari tiap file digabung jadi satu (tidak saling timpa).
const merge = (...parts: Bundle[]): Bundle => {
  const out: Bundle = {};
  for (const p of parts) for (const lang of Object.keys(p)) {
    const cur = out[lang] || (out[lang] = {});
    // gabung sampai tingkat namespace (kunci di dalam namespace yang sama tidak saling timpa)
    for (const ns of Object.keys(p[lang])) {
      const v = p[lang][ns];
      cur[ns] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(cur[ns] || {}), ...v } : v;
    }
  }
  return out;
};

export const LOCALES: Bundle = merge(P23, P24, P25, P26, P27, P28, P29, P30, P31, P32, P33, L1, L2, L3, L4, L5, P1, P2, P3, P4, P5, P6A, P6B, P7A, P7B, P8A, P8B, P9, P10, P11A, P11B, P11C, P12, P13, P14, P15, P16, P17, P18, P19, P20, P21, P22, P34);
