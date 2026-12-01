// Simpan sebagai: src/lib/agent.ts  (GANTI isi file lama)
// Sisi browser untuk fitur Agent: sambung / putuskan app, cek status, jalankan aksi, dan format perintah buat AI.
import { auth } from './firebase';

export type AgentToolkit = 'github' | 'gmail' | 'googledrive';

export interface AgentToolDef {
  name: string;
  toolkit: AgentToolkit;
  label: string;  // nama singkat yang ditampilkan ke user di halaman Konektor
  risky: boolean; // true = wajib persetujuan user dulu
  desc: string;
}

// Harus sama dengan daftar TOOLS di api/agent.ts
export const AGENT_TOOLS: AgentToolDef[] = [
  { name: 'GMAIL_FETCH_EMAILS', toolkit: 'gmail', label: 'Baca email', risky: false, desc: 'baca email. args: {query?, max_results?}' },
  { name: 'GMAIL_CREATE_EMAIL_DRAFT', toolkit: 'gmail', label: 'Buat draft email', risky: false, desc: 'bikin draft email. args: {recipient_email, subject, body}' },
  { name: 'GMAIL_SEND_EMAIL', toolkit: 'gmail', label: 'Kirim email', risky: true, desc: 'kirim email. args: {recipient_email, subject, body}' },
  { name: 'GITHUB_GET_A_REPOSITORY', toolkit: 'github', label: 'Info repository', risky: false, desc: 'info satu repo. args: {owner, repo}' },
  { name: 'GITHUB_LIST_REPOSITORY_ISSUES', toolkit: 'github', label: 'Daftar issue', risky: false, desc: 'daftar issue di repo. args: {owner, repo, state?}' },
  { name: 'GITHUB_LIST_PULL_REQUESTS', toolkit: 'github', label: 'Daftar pull request', risky: false, desc: 'daftar pull request di repo. args: {owner, repo, state?}' },
  { name: 'GITHUB_CREATE_AN_ISSUE', toolkit: 'github', label: 'Buat issue', risky: true, desc: 'bikin issue. args: {owner, repo, title, body?}' },
  { name: 'GOOGLEDRIVE_FIND_FILE', toolkit: 'googledrive', label: 'Cari file', risky: false, desc: "cari file / folder. args: {q: \"name contains 'kata'\", pageSize?}" },
  { name: 'GOOGLEDRIVE_LIST_FILES', toolkit: 'googledrive', label: 'Daftar file terbaru', risky: false, desc: 'daftar file terbaru. args: {pageSize?, orderBy?}' },
];

// Aksi yang tersedia untuk satu app (dipakai halaman detail Konektor)
export const agentToolsFor = (toolkit: AgentToolkit): AgentToolDef[] => AGENT_TOOLS.filter(t => t.toolkit === toolkit);

// Penanda "user ini sudah menyambungkan minimal satu app".
// Selama penanda ini tidak ada, chat biasa TIDAK melakukan pengecekan apa pun ke server (nol beban).
const FLAG = 'cylen_agent_any';
const setFlag = (on: boolean) => {
  try { on ? localStorage.setItem(FLAG, '1') : localStorage.removeItem(FLAG); } catch { /* abaikan */ }
};

// ── Layar "berhasil tersambung" ──
// Sebelum pindah ke halaman login app, kita catat app mana yang sedang disambungkan.
// Saat user dikembalikan ke Cylen (alamat membawa ?status=success&connected...), catatan itu berubah jadi "flash"
// yang dibaca halaman Konektor untuk menampilkan layar sukses, lalu dihapus.
const CONNECTING_KEY = 'cylen_agent_connecting';
const FLASH_KEY = 'cylen_agent_flash';
const FLASH_TTL = 15 * 60 * 1000;
const TOOLKITS: AgentToolkit[] = ['github', 'gmail', 'googledrive'];

export interface AgentFlash { type: 'success' | 'failed'; toolkit: AgentToolkit | null }

(() => {
  try {
    const p = new URLSearchParams(window.location.search);
    const keys = Array.from(p.keys());
    const hasConnected = keys.some(k => k.toLowerCase().startsWith('connected'));
    if (!hasConnected) return; // bukan balikan dari login app

    let toolkit: AgentToolkit | null = null;
    const fromUrl = p.get('connected');
    if (fromUrl && (TOOLKITS as string[]).includes(fromUrl)) toolkit = fromUrl as AgentToolkit;
    if (!toolkit) {
      const raw = localStorage.getItem(CONNECTING_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        if (o && Date.now() - (o.at || 0) < FLASH_TTL && (TOOLKITS as string[]).includes(o.toolkit)) toolkit = o.toolkit;
      }
    }
    const status = p.get('status');
    const ok = status ? status === 'success' : true;
    localStorage.setItem(FLASH_KEY, JSON.stringify({ type: ok ? 'success' : 'failed', toolkit, at: Date.now() }));
    localStorage.removeItem(CONNECTING_KEY);
    if (ok) setFlag(true);

    // rapikan alamat
    keys.forEach(k => { if (k.toLowerCase().startsWith('connected') || k === 'status') p.delete(k); });
    const qs = p.toString();
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
  } catch { /* abaikan */ }
})();

export function peekAgentFlash(): AgentFlash | null {
  try {
    const raw = localStorage.getItem(FLASH_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || Date.now() - (o.at || 0) > FLASH_TTL) { localStorage.removeItem(FLASH_KEY); return null; }
    return {
      type: o.type === 'failed' ? 'failed' : 'success',
      toolkit: (TOOLKITS as string[]).includes(o.toolkit) ? (o.toolkit as AgentToolkit) : null,
    };
  } catch { return null; }
}

export function clearAgentFlash() {
  try { localStorage.removeItem(FLASH_KEY); } catch { /* abaikan */ }
}

async function call(body: Record<string, any>) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('not-signed-in');
  const r = await fetch('/api/agent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || 'agent-failed');
  return data;
}

let cache: { at: number; value: Record<string, boolean> } | null = null;

// Status terakhir yang diketahui, disimpan per akun di localStorage.
// Dipakai halaman Konektor supaya langsung tampil benar saat dibuka (tanpa kedip "belum tersambung").
const SNAP_KEY = 'cylen_agent_status_';
export function agentStatusSnapshot(): Record<string, boolean> | null {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    const raw = localStorage.getItem(SNAP_KEY + uid);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : null;
  } catch { return null; }
}
const saveSnapshot = (value: Record<string, boolean>) => {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) localStorage.setItem(SNAP_KEY + uid, JSON.stringify(value));
  } catch { /* abaikan */ }
};

// Buka halaman login app (GitHub / Gmail / Drive). Setelah selesai user dikembalikan ke app.
export async function agentConnect(toolkit: AgentToolkit): Promise<void> {
  cache = null;
  const { redirectUrl } = await call({ mode: 'connect', toolkit });
  if (!redirectUrl) throw new Error('no-redirect');
  try { localStorage.setItem(CONNECTING_KEY, JSON.stringify({ toolkit, at: Date.now() })); } catch { /* abaikan */ }
  window.location.href = redirectUrl;
}

// Putuskan sambungan satu app. Cylen tidak bisa lagi memakai akun itu sampai dihubungkan lagi.
export async function agentDisconnect(toolkit: AgentToolkit): Promise<void> {
  await call({ mode: 'disconnect', toolkit });
  cache = null;
  try { await agentStatus(); } catch { /* abaikan: penanda diperbarui saat status berikutnya dibaca */ }
}

// App mana yang sudah tersambung, contoh: { github: true, gmail: true }
export async function agentStatus(): Promise<Record<string, boolean>> {
  const { connected } = await call({ mode: 'status' });
  const value: Record<string, boolean> = connected || {};
  cache = { at: Date.now(), value };
  saveSnapshot(value);
  setFlag(Object.values(value).some(Boolean));
  return value;
}

// Versi hemat untuk chat: kosong kalau user belum pernah menyambungkan app, dan hasilnya disimpan sementara.
export async function agentConnectedCached(maxAgeMs = 120000): Promise<Record<string, boolean>> {
  try { if (localStorage.getItem(FLAG) !== '1') return {}; } catch { return {}; }
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.value;
  try {
    return await Promise.race([
      agentStatus(),
      new Promise<Record<string, boolean>>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
  } catch {
    return cache?.value || {};
  }
}

// Jalankan satu aksi. Aksi berisiko cuma boleh dengan confirmed = true (setelah user klik Setuju).
export async function agentRunTool(tool: string, args: Record<string, any>, confirmed = false): Promise<string> {
  const { result } = await call({ mode: 'tool', tool, args, confirmed });
  return String(result ?? '');
}

export const agentIsRisky = (tool: string) => !!AGENT_TOOLS.find(t => t.name === tool)?.risky;

// Ringkasan aksi buat dialog persetujuan
// Bahasa aktif: pakai parameter `lang` kalau dikirim (disarankan: profile.lang dari pemanggil),
// kalau tidak, coba baca dari profil yang tersimpan di perangkat. Default Indonesia.
function currentLang(): 'id' | 'en' {
  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      const raw = localStorage.getItem(`cylen_profile_${uid}`);
      if (raw && JSON.parse(raw)?.lang === 'en') return 'en';
    }
  } catch { /* abaikan */ }
  return 'id';
}

export function describeAgentCall(tool: string, args: Record<string, any>, lang?: string): string {
  const a = args || {};
  const en = (lang || currentLang()) === 'en';
  if (tool === 'GMAIL_SEND_EMAIL') {
    const body = String(a.body || '').slice(0, 300);
    return en
      ? `Send an email to ${a.recipient_email || '?'}\nSubject: ${a.subject || '-'}\n\n${body}`
      : `Kirim email ke ${a.recipient_email || '?'}\nSubjek: ${a.subject || '-'}\n\n${body}`;
  }
  if (tool === 'GITHUB_CREATE_AN_ISSUE') {
    return en
      ? `Create an issue in ${a.owner || '?'}/${a.repo || '?'}\nTitle: ${a.title || '-'}`
      : `Buat issue di ${a.owner || '?'}/${a.repo || '?'}\nJudul: ${a.title || '-'}`;
  }
  return en ? `Run action ${tool}` : `Jalankan aksi ${tool}`;
}

// Instruksi buat AI: format panggilan aksi + cara menjelaskan hasilnya, hanya untuk app yang sudah tersambung.
export function agentSystemPrompt(connected: Record<string, boolean>): string {
  const list = AGENT_TOOLS.filter(t => connected[t.toolkit]);
  if (list.length === 0) return '';
  return `\n\n[AKSI AGENT]: Kamu bisa menjalankan aksi di akun user. Kalau user meminta aksi di app-nya, tulis HANYA satu tag ini lalu berhenti:
[AGENT_TOOL: {"tool":"NAMA","args":{...}}]
Aksi tersedia:
${list.map(t => `- ${t.name}${t.risky ? ' (butuh persetujuan user)' : ''}: ${t.desc}`).join('\n')}
Aturan:
- Jangan menulis tag kalau user tidak meminta aksi di app-nya.
- Baca email: pakai max_results 5 kecuali user minta jumlah lain.
- Kirim email hanya kalau user jelas meminta KIRIM. Kalau ragu, buat draft saja.
- Jangan mengarang data. Kalau hasil aksi kosong atau gagal, bilang apa adanya.

[CARA MENJELASKAN HASIL AKSI]: Setelah menerima hasil aksi, tulis jawaban ringkas dan rapi dalam bahasa yang sama dengan yang dipakai user. JANGAN menampilkan JSON, ID internal, atau kode mentah.
- Daftar email: satu blok per email (maksimal 5): **subjek**, lalu pengirim dan tanggal, lalu satu kalimat ringkasan isinya. Tulis semua label dalam bahasa user.
- Daftar issue / pull request: **#nomor judul**, status, lalu tautannya.
- Daftar file Drive: **Nama file**, jenis, terakhir diubah, lalu tautannya.
- Aksi yang mengubah sesuatu (bikin issue, draft, kirim email): satu kalimat konfirmasi + detail penting (judul, penerima) + tautan kalau ada.
- Kalau hasilnya kosong, cukup bilang tidak ada, dengan singkat.`;
}

// Cari tag [AGENT_TOOL: {...}] di jawaban AI. Balikin { tool, args, raw } atau null.
export function parseAgentCall(text: string): { tool: string; args: Record<string, any>; raw: string } | null {
  const start = text.indexOf('[AGENT_TOOL:');
  if (start === -1) return null;
  const open = text.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) return null;
  const close = text.indexOf(']', end);
  if (close === -1) return null;
  try {
    const j = JSON.parse(text.slice(open, end + 1));
    if (!j?.tool || !AGENT_TOOLS.some(t => t.name === j.tool)) return null;
    return { tool: String(j.tool), args: j.args && typeof j.args === 'object' ? j.args : {}, raw: text.slice(start, close + 1) };
  } catch {
    return null;
  }
}
