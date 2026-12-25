// docCanvas.ts — mesin desain bebas.
// AI menulis tiap halaman sebagai elemen yang posisinya bebas (format baris).
// Kode ini HANYA menggambar apa yang AI tulis. Tidak ada template/layout buatan kode.
// Satu renderer Canvas = sumber kebenaran untuk layar, PDF, dan PPT.

export type Kind = 'slide' | 'a4'
export interface El { t: string; a: Record<string, string>; body: string }
export interface Page { a: Record<string, string>; els: El[] }
export interface Design { kind: Kind; w: number; h: number; master: El[]; pages: Page[] }
export interface TextRun { t: string; bold?: boolean; color?: string }
export interface TextBox {
  x: number; y: number; w: number; h: number
  size: number; font: string; weight: number; color: string
  align: 'left' | 'center' | 'right'; valign: 'top' | 'middle' | 'bottom'
  lh: number; ls: number; caps: boolean; italic: boolean; op: number
  list: '' | 'dot' | 'num'; paras: TextRun[][]; rot: number
  lines: { runs: TextRun[]; bullet: '' | 'dot' | 'num' }[]
}
export type ImgGetter = (src: string) => Promise<CanvasImageSource | null>
export interface RenderOpts {
  scale: number
  getImage: ImgGetter
  text?: 'draw' | 'skip'
  pageNo?: number
}

export const SLIDE_W = 160
export const SLIDE_H = 90
export const A4_W = 120
export const A4_H = 170

// ───────────────────────── font ─────────────────────────
export const FONTS: Record<string, { family: string; css: string; ppt: string; fixed?: boolean }> = {
  display: { family: 'Anton', css: "'Anton','Bebas Neue',Impact,'Arial Narrow',sans-serif", ppt: 'Impact', fixed: true },
  sans: { family: 'Inter', css: "'Inter','Helvetica Neue',Arial,sans-serif", ppt: 'Calibri' },
  grotesk: { family: 'Space Grotesk', css: "'Space Grotesk','Helvetica Neue',Arial,sans-serif", ppt: 'Arial' },
  serif: { family: 'Playfair Display', css: "'Playfair Display',Georgia,'Times New Roman',serif", ppt: 'Georgia' },
  mono: { family: 'JetBrains Mono', css: "'JetBrains Mono','Courier New',monospace", ppt: 'Courier New' },
  round: { family: 'Poppins', css: "'Poppins','Trebuchet MS',Arial,sans-serif", ppt: 'Trebuchet MS' },
}
const FONT_URL =
  'https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;500;600;700;800;900&family=Space+Grotesk:wght@400;500;700&family=Playfair+Display:ital,wght@0,400;0,600;0,700;0,800;0,900;1,400;1,700&family=JetBrains+Mono:wght@400;700&family=Poppins:wght@400;500;600;700;800&display=swap'

let fontsP: Promise<void> | null = null
export function ensureFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve()
  if (fontsP) return fontsP
  fontsP = new Promise<void>((resolve) => {
    try {
      if (!document.getElementById('cylen-doc-fonts')) {
        const l = document.createElement('link')
        l.id = 'cylen-doc-fonts'; l.rel = 'stylesheet'; l.href = FONT_URL
        document.head.appendChild(l)
      }
      const specs: string[] = []
      for (const k of Object.keys(FONTS)) {
        const f = FONTS[k].family
        specs.push(`400 20px "${f}"`)
        if (!FONTS[k].fixed) { specs.push(`700 20px "${f}"`); specs.push(`800 20px "${f}"`) }
      }
      specs.push('italic 400 20px "Playfair Display"')
      const done = Promise.all(specs.map((s) => document.fonts.load(s).catch(() => [])))
      const to = new Promise((r) => setTimeout(r, 3500))
      Promise.race([done, to]).then(() => resolve(), () => resolve())
    } catch { resolve() }
  })
  return fontsP
}

function fontKey(a: string | undefined): string { return a && FONTS[a] ? a : 'sans' }
function fontStr(key: string, weight: number, italic: boolean, px: number): string {
  const f = FONTS[key]
  const w = f.fixed ? 400 : weight
  return `${italic ? 'italic ' : ''}${w} ${px.toFixed(2)}px ${f.css}`
}

// ───────────────────────── parser ─────────────────────────
const num = (v: string | undefined, d: number): number => {
  if (v === undefined) return d
  const n = parseFloat(v)
  return isFinite(n) ? n : d
}

function parseLine(line: string): El | null {
  const m = /^@([a-zA-Z]+)\s*(.*)$/.exec(line.trim())
  if (!m) return null
  const t = m[1].toLowerCase()
  let head = m[2]
  let body = ''
  const bi = head.indexOf('|')
  if (bi >= 0) { body = head.slice(bi + 1).trim(); head = head.slice(0, bi) }
  const a: Record<string, string> = {}
  for (const tok of head.split(/\s+/)) {
    if (!tok) continue
    const e = tok.indexOf('=')
    if (e > 0) a[tok.slice(0, e).toLowerCase()] = tok.slice(e + 1)
  }
  return { t, a, body }
}

export function parseDesign(src: string): Design | null {
  if (!src || !/@page\b/i.test(src)) return null
  const lines = src.replace(/\r/g, '').split('\n')
  let kind: Kind = 'slide'
  const master: El[] = []
  const pages: Page[] = []
  let mode: 'none' | 'master' | 'page' = 'none'
  let cur: Page | null = null
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line[0] !== '@') continue
    const el = parseLine(line)
    if (!el) continue
    if (el.t === 'doc') {
      const k = (el.a.type || el.a.kind || el.body || '').toLowerCase()
      const head = line.toLowerCase()
      kind = /a4|portrait|paper|pdf/.test(k + ' ' + head) ? 'a4' : 'slide'
      continue
    }
    if (el.t === 'master') { mode = 'master'; continue }
    if (el.t === 'page' || el.t === 'slide') { cur = { a: el.a, els: [] }; pages.push(cur); mode = 'page'; continue }
    if (mode === 'master') master.push(el)
    else if (mode === 'page' && cur) cur.els.push(el)
  }
  if (!pages.length) return null
  return kind === 'a4'
    ? { kind, w: A4_W, h: A4_H, master, pages }
    : { kind, w: SLIDE_W, h: SLIDE_H, master, pages }
}

/** Isi teks semua halaman (untuk outline / pencarian). */
export function designText(d: Design): string {
  const out: string[] = []
  d.pages.forEach((p, i) => {
    const parts: string[] = []
    for (const e of p.els) if (e.t === 'text' && e.body) parts.push(cleanInline(e.body))
    out.push(`Halaman ${i + 1}\n${parts.join('\n')}`)
  })
  return out.join('\n\n')
}
function cleanInline(s: string): string {
  return s.replace(/\\n/g, '\n').replace(/\*\*/g, '').replace(/\{#[0-9a-fA-F]{3,8}(?:~\d+)?\|([^}]*)\}/g, '$1')
}

export function pageImageSrcs(d: Design, i: number): string[] {
  const set = new Set<string>()
  const els = [...d.master, ...(d.pages[i]?.els || [])]
  for (const e of els) if (e.t === 'img' && e.a.src) set.add(e.a.src)
  return [...set]
}
export function allImageSrcs(d: Design): string[] {
  const set = new Set<string>()
  d.pages.forEach((_, i) => pageImageSrcs(d, i).forEach((s) => set.add(s)))
  return [...set]
}

// ───────────────────────── warna ─────────────────────────
const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', transparent: '#00000000' }
export function color(s: string): string {
  s = (s || '').trim()
  let a = 1
  const ti = s.indexOf('~')
  if (ti >= 0) {
    a = Math.max(0, Math.min(100, parseFloat(s.slice(ti + 1)))) / 100
    if (!isFinite(a)) a = 1
    s = s.slice(0, ti)
  }
  s = NAMED[s.toLowerCase()] || s
  if (s[0] !== '#') return s || 'rgba(0,0,0,0)'
  let h = s.slice(1)
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('')
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return 'rgba(0,0,0,0)'
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  const a2 = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
  return `rgba(${r},${g},${b},${+(a * a2).toFixed(3)})`
}
/** Warna solid pertama dari sebuah cat (untuk teks PPT). Format #rrggbb. */
export function solidHex(s: string): string {
  const m = /#([0-9a-fA-F]{3,8})/.exec(s || '')
  if (!m) return '000000'
  let h = m[1]
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('')
  return h.slice(0, 6).toUpperCase()
}

function addStops(g: CanvasGradient, body: string) {
  const parts = body.split('>').map((p) => p.trim()).filter(Boolean)
  const n = parts.length
  parts.forEach((p, i) => {
    let c = p, pos = n === 1 ? 0 : i / (n - 1)
    const ci = p.lastIndexOf(':')
    if (ci > 0) { const v = parseFloat(p.slice(ci + 1)); if (isFinite(v)) pos = v / 100; c = p.slice(0, ci) }
    g.addColorStop(Math.max(0, Math.min(1, pos)), color(c))
  })
}

function paint(ctx: CanvasRenderingContext2D, s: string | undefined, x: number, y: number, w: number, h: number): string | CanvasGradient | null {
  if (!s) return null
  s = s.trim()
  if (!s || s === 'none') return null
  if (s.startsWith('r:')) {
    let body = s.slice(2)
    let cx = 50, cy = 50, rr = 70
    const at = body.lastIndexOf('@')
    if (at >= 0) {
      const p = body.slice(at + 1).split(',').map(parseFloat)
      body = body.slice(0, at)
      if (isFinite(p[0])) cx = p[0]
      if (isFinite(p[1])) cy = p[1]
      if (isFinite(p[2])) rr = p[2]
    }
    const gx = x + (w * cx) / 100, gy = y + (h * cy) / 100
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, Math.max(w, h) * rr / 100)
    addStops(g, body)
    return g
  }
  if (s.includes('>')) {
    let ang = 180, body = s
    const sl = s.lastIndexOf('/')
    if (sl >= 0) { const v = parseFloat(s.slice(sl + 1)); if (isFinite(v)) ang = v; body = s.slice(0, sl) }
    const rad = (ang * Math.PI) / 180
    const dx = Math.sin(rad), dy = -Math.cos(rad)
    const len = Math.abs(w * dx) + Math.abs(h * dy)
    const cx = x + w / 2, cy = y + h / 2
    const g = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2)
    addStops(g, body)
    return g
  }
  return color(s)
}

// ───────────────────────── bentuk ─────────────────────────
function radii(v: string | undefined, w: number, h: number): number[] {
  if (!v) return [0, 0, 0, 0]
  const p = v.split(',').map((x) => Math.max(0, parseFloat(x) || 0))
  const r = p.length === 1 ? [p[0], p[0], p[0], p[0]] : [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]
  const m = Math.min(w, h) / 2
  return r.map((x) => Math.min(x, m))
}
function rrPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number[]) {
  const [tl, tr, br, bl] = r
  ctx.beginPath()
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr)
  ctx.lineTo(x + w, y + h - br)
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br)
  ctx.lineTo(x + bl, y + h)
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl)
  ctx.lineTo(x, y + tl)
  if (tl) ctx.arcTo(x, y, x + tl, y, tl)
  ctx.closePath()
}

function applyShadow(ctx: CanvasRenderingContext2D, v: string | undefined, S: number) {
  if (!v) return
  const p = v.split(',')
  ctx.shadowBlur = (parseFloat(p[0]) || 0) * S
  ctx.shadowOffsetY = (parseFloat(p[1]) || 0) * S
  ctx.shadowColor = color(p[2] || '#000000~35')
}

// ───────────────────────── ikon ─────────────────────────
const ICONS: Record<string, string> = {
  check: 'M4 12.5l5 5L20 6.5',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  'arrow-right': 'M4 12h16M14 6l6 6-6 6',
  'arrow-up': 'M12 20V4M6 10l6-6 6 6',
  'arrow-up-right': 'M7 17L17 7M8 7h9v9',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 3 1.1-6.2L3 9.7l6.2-.9z',
  heart: 'M12 20.5C5 15.8 3 12.6 3 9.5 3 6.6 5.2 4.5 7.8 4.5c1.7 0 3.3.9 4.2 2.4 .9-1.5 2.5-2.4 4.2-2.4C18.8 4.5 21 6.6 21 9.5c0 3.1-2 6.3-9 11z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5',
  users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-3.500 3-5.500 6.500-5.500s6.500 2 6.500 5.500M16 4.500a3.500 3.500 0 010 6.500M18 14.800c2.200.700 3.500 2.500 3.500 5.200',
  mail: 'M3 6h18v12H3zM3 7l9 6.5L21 7',
  phone: 'M5 4h4l2 5-2.5 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  pin: 'M12 21s7-6 7-11.500a7 7 0 10-14 0C5 15 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3.500 2',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  chart: 'M4 4v16h16M8 16v-4M12 16V8M16 16v-6',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.500 10.900c.600.500 1 1.200 1 2.100h5c0-.900.400-1.600 1-2.100A6 6 0 0012 3z',
  rocket: 'M14 10l-4 4M14 10c2-5 6-6 7-7 1 1 0 5-5 7M9 6c-2 0-4 1-5 3l4 1M18 15c0 2-1 4-3 5l-1-4M5 19c0-3 1-4 3-5M5 19c3 0 4-1 5-3',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  cart: 'M3 4h3l2.500 11h10L21 7H7M9 20.500a.5.5 0 100 .01M17 20.500a.5.5 0 100 .01',
  dollar: 'M12 3v18M16 7.500c-1-1-2.500-1.500-4-1.500-2.500 0-4 1.200-4 3s1.500 2.500 4 3 4 1.200 4 3-1.500 3-4 3c-1.800 0-3.200-.600-4.200-1.600',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  play: 'M7 4l13 8-13 8z',
  target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 17a5 5 0 100-10 5 5 0 000 10zM12 13a1 1 0 100-2 1 1 0 000 2z',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 100-8 4 4 0 000 8z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  leaf: 'M5 19C5 10 10 4 20 4c0 10-6 15-14 15M5 19c2-4 5-7 9-9',
  fire: 'M12 22c4 0 7-3 7-7 0-3-2-5-3-7-1 2-2 3-3 3 0-3-1-6-4-8 0 4-4 6-4 12 0 4 3 7 7 7z',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
  link: 'M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1',
  building: 'M4 21V4h10v17M14 9h6v12M8 8h2M8 12h2M8 16h2',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  home: 'M3 11l9-8 9 8M5 10v11h14V10M10 21v-6h4v6',
  cap: 'M2 9l10-5 10 5-10 5zM6 11v5c0 1.500 3 3 6 3s6-1.500 6-3v-5',
  pie: 'M12 3v9h9A9 9 0 1112 3zM15 3a9 9 0 016 6h-6z',
}
const iconCache: Record<string, Path2D> = {}
function drawIcon(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, stroke: string | CanvasGradient, sw: number, S: number) {
  const d = ICONS[name] || ICONS.star
  let p = iconCache[name]
  if (!p) { p = new Path2D(d); iconCache[name] = p }
  ctx.save()
  ctx.translate(x * S, y * S)
  ctx.scale((size * S) / 24, (size * S) / 24)
  ctx.lineWidth = sw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = stroke
  ctx.stroke(p)
  ctx.restore()
}

// ───────────────────────── teks ─────────────────────────
function parseInline(s: string): TextRun[] {
  const out: TextRun[] = []
  let bold = false
  const parts = s.split(/(\*\*|\{#[0-9a-fA-F]{3,8}(?:~\d+)?\|[^}]*\})/)
  for (const p of parts) {
    if (!p) continue
    if (p === '**') { bold = !bold; continue }
    const m = /^\{(#[0-9a-fA-F]{3,8}(?:~\d+)?)\|([^}]*)\}$/.exec(p)
    if (m) out.push({ t: m[2], bold, color: m[1] })
    else out.push({ t: p, bold })
  }
  return out
}
function parseParas(body: string): TextRun[][] {
  return body.replace(/\\n/g, '\n').split('\n').map((l) => parseInline(l))
}

interface LItem { t: string; font: string; color: string | null; w: number; sp: boolean; b?: boolean; bul?: boolean }
interface LLine { items: LItem[]; w: number; indent: number }
interface Lay { lines: LLine[]; h: number; fits: boolean }
interface TStyle { key: string; weight: number; italic: boolean; ls: number; caps: boolean; lh: number; list: '' | 'dot' | 'num' }

function layout(ctx: CanvasRenderingContext2D, paras: TextRun[][], st: TStyle, px: number, maxW: number, boxH: number): Lay {
  const lines: LLine[] = []
  let widest = 0
  ctx.letterSpacing = `${(st.ls * px).toFixed(2)}px`
  const boldW = Math.min(900, Math.max(st.weight + 300, 700))
  paras.forEach((runs, pi) => {
    let indent = 0
    const first: LItem[] = []
    if (st.list) {
      const pre = st.list === 'dot' ? '•' : `${pi + 1}.`
      ctx.font = fontStr(st.key, st.weight, st.italic, px)
      const pw = ctx.measureText(pre + '  ').width
      indent = pw
      first.push({ t: pre, font: ctx.font, color: null, w: pw, sp: false, bul: true })
    }
    let cur: LLine = { items: first, w: indent, indent }
    const push = () => {
      while (cur.items.length && cur.items[cur.items.length - 1].sp) { cur.w -= cur.items[cur.items.length - 1].w; cur.items.pop() }
      lines.push(cur)
      cur = { items: [], w: indent, indent }
    }
    const has = (l: LLine) => l.items.some((i) => !i.sp)
    for (const run of runs) {
      const font = fontStr(st.key, run.bold ? boldW : st.weight, st.italic, px)
      ctx.font = font
      const txt = st.caps ? run.t.toUpperCase() : run.t
      const toks = txt.match(/\S+|\s+/g) || []
      for (const tk of toks) {
        const isSp = /^\s+$/.test(tk)
        const t = isSp ? ' ' : tk
        const w = ctx.measureText(t).width
        if (isSp) {
          if (!has(cur)) continue
          cur.items.push({ t, font, color: run.color || null, w, sp: true, b: !!run.bold })
          cur.w += w
          continue
        }
        if (cur.w + w > maxW + 0.5 && has(cur)) push()
        if (w > widest) widest = w
        cur.items.push({ t, font, color: run.color || null, w, sp: false, b: !!run.bold })
        cur.w += w
      }
    }
    push()
  })
  const h = lines.length * px * st.lh
  return { lines, h, fits: h <= boxH + 0.5 && widest <= maxW + 0.5 }
}

function drawText(ctx: CanvasRenderingContext2D, e: El, S: number, d: Design, draw: boolean, boxes: TextBox[]) {
  const a = e.a
  const key = fontKey(a.font)
  const x = num(a.x, 0), y = num(a.y, 0), w = num(a.w, d.w - x)
  const hasH = a.h !== undefined
  const defSize = d.kind === 'slide' ? 4 : 2.2
  const size0 = num(a.size, defSize)
  const weight = num(a.weight, 400)
  const align = a.align === 'center' || a.align === 'right' ? a.align : 'left'
  const valign = a.valign === 'middle' || a.valign === 'bottom' ? a.valign : 'top'
  const st: TStyle = {
    key, weight, italic: a.italic === '1' || a.italic === 'true',
    ls: num(a.ls, 0), caps: a.caps === '1' || a.caps === 'true',
    lh: num(a.lh, key === 'display' ? 1.02 : 1.25),
    list: a.list === 'dot' ? 'dot' : a.list === 'num' ? 'num' : '',
  }
  const col = a.color || '#111111'
  const op = num(a.op, 1)
  const boxHu = hasH ? num(a.h, 10) : 1e6
  const paras = parseParas(e.body)
  const auto = a.auto !== '0'
  const minF = Math.max(0.2, Math.min(1, num(a.min, 0.55)))
  let size = size0
  let lay = layout(ctx, paras, st, size * S, w * S, boxHu * S)
  if (hasH && auto) {
    let guard = 0
    while (!lay.fits && size > size0 * minF && guard++ < 40) {
      size *= 0.95
      lay = layout(ctx, paras, st, size * S, w * S, boxHu * S)
    }
  }
  const px = size * S
  const totalH = lay.h
  const hu = hasH ? boxHu : totalH / S
  const lineH0 = px * st.lh
  const maxLines0 = hasH && !lay.fits ? Math.max(1, Math.floor((boxHu * S + 0.5) / lineH0)) : lay.lines.length
  const outLines = lay.lines.slice(0, maxLines0).map((ln) => {
    const runs: TextRun[] = []
    for (const it of ln.items) {
      if (it.bul) continue
      const last = runs[runs.length - 1]
      const col2 = it.color || undefined
      if (last && !!last.bold === !!it.b && last.color === col2) last.t += it.t
      else runs.push({ t: it.t, bold: !!it.b, color: col2 })
    }
    return { runs, bullet: (ln.items.some((i) => i.bul) ? st.list : '') as '' | 'dot' | 'num' }
  })
  boxes.push({
    x, y, w, h: hu, size, font: key, weight, color: col, align, valign,
    lh: st.lh, ls: st.ls, caps: st.caps, italic: st.italic, op, list: st.list, paras, rot: num(a.rot, 0), lines: outLines,
  })
  if (!draw) return
  ctx.save()
  ctx.globalAlpha = op
  const rot = num(a.rot, 0)
  if (rot) { ctx.translate((x + w / 2) * S, (y + hu / 2) * S); ctx.rotate((rot * Math.PI) / 180); ctx.translate(-(x + w / 2) * S, -(y + hu / 2) * S) }
  applyShadow(ctx, a.shadow, S)
  ctx.textBaseline = 'middle'
  ctx.letterSpacing = `${(st.ls * px).toFixed(2)}px`
  let top = y * S
  if (hasH) {
    const H = boxHu * S
    if (valign === 'middle') top += (H - totalH) / 2
    else if (valign === 'bottom') top += H - totalH
  }
  const lineH = px * st.lh
  const maxLines = hasH && !lay.fits ? Math.max(1, Math.floor((boxHu * S + 0.5) / lineH)) : lay.lines.length
  const baseFill = paint(ctx, col, x * S, y * S, w * S, hu * S) || color(col)
  lay.lines.slice(0, maxLines).forEach((ln, li) => {
    let lx = x * S + ln.indent
    if (align === 'center') lx = x * S + (w * S - ln.w) / 2 + (ln.indent ? ln.indent / 2 : 0)
    else if (align === 'right') lx = x * S + w * S - ln.w + ln.indent
    const cy = top + li * lineH + lineH / 2
    let cx = lx
    if (ln.indent && lay.lines[0]) { /* bullet berada di items pertama */ cx = lx - ln.indent }
    if (!ln.indent) cx = lx
    for (const it of ln.items) {
      ctx.font = it.font
      ctx.fillStyle = it.color ? color(it.color) : baseFill
      ctx.fillText(it.t, cx, cy)
      cx += it.w
    }
  })
  ctx.restore()
}

// ───────────────────────── gambar ─────────────────────────
function dims(im: CanvasImageSource): { w: number; h: number } {
  const a = im as unknown as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number; videoWidth?: number; videoHeight?: number }
  return { w: a.naturalWidth || a.videoWidth || a.width || 1, h: a.naturalHeight || a.videoHeight || a.height || 1 }
}
function drawImg(ctx: CanvasRenderingContext2D, e: El, im: CanvasImageSource | null, S: number) {
  const a = e.a
  const x = num(a.x, 0) * S, y = num(a.y, 0) * S, w = num(a.w, 20) * S, h = num(a.h, 20) * S
  ctx.save()
  const rot = num(a.rot, 0)
  if (rot) { ctx.translate(x + w / 2, y + h / 2); ctx.rotate((rot * Math.PI) / 180); ctx.translate(-(x + w / 2), -(y + h / 2)) }
  applyShadow(ctx, a.shadow, S)
  ctx.globalAlpha = num(a.op, 1)
  const circle = a.mask === 'circle'
  const r = radii(a.r, w / S, h / S).map((v) => v * S)
  const clip = () => {
    if (circle) { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2) }
    else rrPath(ctx, x, y, w, h, r)
  }
  if (!im) {
    clip()
    const f = paint(ctx, a.fallback || '#2b2f3a>#14161c/135', x, y, w, h)
    ctx.fillStyle = f || '#222'
    ctx.fill()
    ctx.restore()
    return
  }
  // bayangan: gambar bentuk dulu
  if (a.shadow) { clip(); ctx.fillStyle = '#000'; ctx.fill(); ctx.shadowColor = 'transparent' }
  clip()
  ctx.clip()
  const { w: iw, h: ih } = dims(im)
  const contain = a.fit === 'contain'
  const sc = contain ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)
  const dw = iw * sc, dh = ih * sc
  const pp = (a.pos || '50,50').split(',').map(parseFloat)
  const px = isFinite(pp[0]) ? pp[0] : 50, py = isFinite(pp[1]) ? pp[1] : 50
  const dx = x + (w - dw) * px / 100, dy = y + (h - dh) * py / 100
  try { ctx.drawImage(im, dx, dy, dw, dh) } catch { /* gambar rusak: abaikan */ }
  if (a.gray === '1') {
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = '#808080'
    ctx.fillRect(x, y, w, h)
    ctx.globalCompositeOperation = 'source-over'
  }
  if (a.tint) {
    ctx.globalCompositeOperation = (a.blend === 'multiply' || a.blend === 'overlay' || a.blend === 'screen' || a.blend === 'color' || a.blend === 'soft-light' || a.blend === 'hard-light' || a.blend === 'darken' || a.blend === 'lighten') ? (a.blend as GlobalCompositeOperation) : 'source-over'
    const f = paint(ctx, a.tint, x, y, w, h)
    if (f) { ctx.fillStyle = f; ctx.fillRect(x, y, w, h) }
    ctx.globalCompositeOperation = 'source-over'
  }
  if (a.overlay) {
    const f = paint(ctx, a.overlay, x, y, w, h)
    if (f) { ctx.fillStyle = f; ctx.fillRect(x, y, w, h) }
  }
  ctx.restore()
  if (a.stroke) {
    ctx.save()
    clip()
    ctx.lineWidth = num(a.sw, 0.4) * S
    ctx.strokeStyle = color(a.stroke)
    ctx.stroke()
    ctx.restore()
  }
}

// ───────────────────────── chart ─────────────────────────
interface Pt { l: string; v: number }
interface Ser { name: string; pts: Pt[] }
function parseSeries(body: string): Ser[] {
  return body.split(';;').map((s) => s.trim()).filter(Boolean).map((s) => {
    let name = ''
    const eq = s.indexOf('='), fc = s.indexOf(':')
    if (eq >= 0 && (fc < 0 || eq < fc)) { name = s.slice(0, eq).trim(); s = s.slice(eq + 1) }
    const pts = s.split(',').map((p) => {
      const c = p.lastIndexOf(':')
      return c < 0 ? { l: p.trim(), v: parseFloat(p) || 0 } : { l: p.slice(0, c).trim(), v: parseFloat(p.slice(c + 1)) || 0 }
    })
    return { name, pts }
  })
}
const PALETTE = ['#6d5efc', '#ff5a5f', '#ffb020', '#16c79a', '#22a6f2', '#c05cf2']
const us = (s: string | undefined) => (s || '').replace(/_/g, ' ')
function fmt(v: number, unit: string): string {
  const s = Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v * 10) / 10) : v.toFixed(1)
  return s + unit
}
function fitText(ctx: CanvasRenderingContext2D, t: string, maxW: number): string {
  if (ctx.measureText(t).width <= maxW) return t
  let s = t
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1)
  return s + '…'
}

function drawChart(ctx: CanvasRenderingContext2D, e: El, S: number, d: Design) {
  const a = e.a
  const type = (a.type || 'bar').toLowerCase()
  const x = num(a.x, 0), y = num(a.y, 0), w = num(a.w, 60), h = num(a.h, 40)
  const ser = parseSeries(e.body)
  if (!ser.length) return
  const cols = (a.colors ? a.colors.split(',') : PALETTE).map((c) => c.trim())
  const ink = color(a.ink || '#222222')
  const fs = num(a.fs, Math.max(1.6, Math.min(d.kind === 'slide' ? 3 : 2, h * 0.07))) * S
  const unit = a.unit || ''
  const showVals = a.vals !== '0'
  const key = fontKey(a.font)
  ctx.save()
  ctx.globalAlpha = num(a.op, 1)
  ctx.textBaseline = 'middle'
  const setF = (wt: number, px = fs) => { ctx.font = fontStr(key, wt, false, px) }
  const X = x * S, Y = y * S, W = w * S, H = h * S

  if (type === 'ring' || type === 'donut') {
    const pts = ser[0].pts
    const legend = a.legend === '1' && type === 'donut'
    const sz = Math.min(legend ? W * 0.55 : W, H)
    const cx = X + (legend ? sz / 2 : W / 2), cy = Y + H / 2
    const R = sz / 2
    const th = R * Math.max(0.08, Math.min(0.9, num(a.th, type === 'ring' ? 0.2 : 0.32)))
    ctx.lineWidth = th
    ctx.lineCap = a.cap === 'round' || type === 'ring' ? 'round' : 'butt'
    const rr = R - th / 2
    if (type === 'ring') {
      const v = Math.max(0, Math.min(100, pts[0].v))
      ctx.strokeStyle = color(a.track || '#888888~25')
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke()
      ctx.strokeStyle = paint(ctx, cols[0], X, Y, W, H) || cols[0]
      ctx.beginPath(); ctx.arc(cx, cy, rr, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * v) / 100); ctx.stroke()
    } else {
      const tot = pts.reduce((s, p) => s + Math.max(0, p.v), 0) || 1
      let ang = -Math.PI / 2
      const gap = pts.length > 1 ? 0.025 : 0
      pts.forEach((p, i) => {
        const sw = (Math.max(0, p.v) / tot) * Math.PI * 2
        ctx.strokeStyle = color(cols[i % cols.length])
        ctx.beginPath(); ctx.arc(cx, cy, rr, ang + gap, ang + sw - gap); ctx.stroke()
        ang += sw
      })
    }
    const ctr = a.center !== undefined ? us(a.center) : type === 'ring' ? fmt(ser[0].pts[0].v, '%') : ''
    if (ctr) {
      ctx.fillStyle = ink; ctx.textAlign = 'center'
      const big = Math.min(R * 0.62, num(a.cfs, 0) * S || R * 0.62)
      ctx.font = fontStr(key, 800, false, big)
      ctx.fillText(ctr, cx, cy - (a.sub ? big * 0.18 : 0))
      if (a.sub) { ctx.font = fontStr(key, 500, false, fs); ctx.globalAlpha *= 0.7; ctx.fillText(us(a.sub), cx, cy + big * 0.62) }
    }
    if (legend) {
      ctx.textAlign = 'left'
      const lx = X + sz + W * 0.06
      const rowH = Math.min(fs * 2.2, H / pts.length)
      const y0 = Y + H / 2 - (rowH * pts.length) / 2
      const tot = pts.reduce((s, p) => s + Math.max(0, p.v), 0) || 1
      pts.forEach((p, i) => {
        const yy = y0 + rowH * i + rowH / 2
        ctx.fillStyle = color(cols[i % cols.length])
        ctx.beginPath(); ctx.arc(lx + fs * 0.4, yy, fs * 0.4, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = ink; setF(600)
        ctx.fillText(fitText(ctx, `${p.l}  ${Math.round((p.v / tot) * 100)}%`, X + W - lx - fs * 1.2), lx + fs * 1.2, yy)
      })
    }
    ctx.restore()
    return
  }

  const cats = ser[0].pts.map((p) => p.l)
  const maxV = Math.max(1e-9, ...ser.flatMap((s) => s.pts.map((p) => p.v))) * 1.12
  const minV = Math.min(0, ...ser.flatMap((s) => s.pts.map((p) => p.v)))
  const axis = color(a.axis || '#888888~45')

  if (type === 'hbar') {
    setF(600)
    const lw = Math.min(W * 0.38, Math.max(...cats.map((c) => ctx.measureText(c).width)) + fs * 0.8)
    const ax = X + lw, aw = W - lw - (showVals ? fs * 3.2 : 0)
    const rowH = H / cats.length
    const bh = Math.min(rowH * 0.62, fs * 2.6) / ser.length
    cats.forEach((c, i) => {
      const cy = Y + rowH * i + rowH / 2
      ctx.fillStyle = ink; ctx.textAlign = 'left'; setF(600)
      ctx.fillText(fitText(ctx, c, lw - fs * 0.5), X, cy)
      ser.forEach((s, si) => {
        const v = s.pts[i]?.v ?? 0
        const bw = Math.max(0, (v / maxV) * aw)
        const by = cy - (bh * ser.length) / 2 + bh * si
        ctx.fillStyle = paint(ctx, cols[si % cols.length], ax, by, bw, bh) || cols[0]
        rrPath(ctx, ax, by, bw, bh * 0.88, radii(a.r || String(bh * 0.3 / S), bw / S, bh * 0.88 / S).map((q) => q * S)); ctx.fill()
        if (showVals) { ctx.fillStyle = ink; setF(700); ctx.fillText(fmt(v, unit), ax + bw + fs * 0.5, by + bh * 0.44) }
      })
    })
    ctx.restore(); return
  }

  // bar & line
  const legendH = ser.length > 1 && ser[0].name ? fs * 2.2 : 0
  const labH = fs * 2
  const topPad = showVals ? fs * 1.8 : fs * 0.5
  const gx = X, gy = Y + legendH + topPad, gw = W, gh = H - legendH - topPad - labH
  const base = gy + gh
  const sy = (v: number) => base - ((v - minV) / (maxV - minV)) * gh
  if (a.grid === '1') {
    ctx.strokeStyle = color(a.axis || '#888888~25'); ctx.lineWidth = Math.max(1, S * 0.12)
    for (let i = 1; i <= 4; i++) { const yy = base - (gh * i) / 4; ctx.beginPath(); ctx.moveTo(gx, yy); ctx.lineTo(gx + gw, yy); ctx.stroke() }
  }
  ctx.strokeStyle = axis; ctx.lineWidth = Math.max(1, S * 0.2)
  ctx.beginPath(); ctx.moveTo(gx, sy(0)); ctx.lineTo(gx + gw, sy(0)); ctx.stroke()
  const n = cats.length
  const slot = gw / n
  if (type === 'line') {
    ser.forEach((s, si) => {
      const c = cols[si % cols.length]
      const pts = s.pts.map((p, i) => ({ x: gx + slot * i + slot / 2, y: sy(p.v), v: p.v }))
      if (a.area === '1') {
        const g = ctx.createLinearGradient(0, gy, 0, base)
        g.addColorStop(0, color(c + '~35')); g.addColorStop(1, color(c + '~0'))
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(pts[0].x, base)
        pts.forEach((p) => ctx.lineTo(p.x, p.y)); ctx.lineTo(pts[pts.length - 1].x, base); ctx.closePath(); ctx.fill()
      }
      ctx.strokeStyle = color(c); ctx.lineWidth = Math.max(2, S * 0.5); ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke()
      pts.forEach((p) => {
        ctx.fillStyle = color(a.bg || '#ffffff'); ctx.beginPath(); ctx.arc(p.x, p.y, fs * 0.38, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = color(c); ctx.lineWidth = Math.max(2, S * 0.4); ctx.stroke()
        if (showVals) { ctx.fillStyle = ink; ctx.textAlign = 'center'; setF(700); ctx.fillText(fmt(p.v, unit), p.x, p.y - fs * 1.1) }
      })
    })
  } else {
    const gp = slot * 0.2
    const bw = (slot - gp * 2) / ser.length
    ser.forEach((s, si) => {
      s.pts.forEach((p, i) => {
        const bx = gx + slot * i + gp + bw * si
        const top = sy(p.v)
        const bh = Math.max(0, sy(0) - top)
        const f = paint(ctx, cols[si % cols.length], bx, top, bw, bh)
        ctx.fillStyle = f || cols[0]
        const rv = a.r !== undefined ? a.r : String(Math.min(bw / S * 0.25, 1.4))
        const rd = radii(rv, bw / S, bh / S).map((q) => q * S)
        rrPath(ctx, bx, top, bw, bh, [rd[0], rd[1], 0, 0]); ctx.fill()
        if (showVals) { ctx.fillStyle = ink; ctx.textAlign = 'center'; setF(700); ctx.fillText(fmt(p.v, unit), bx + bw / 2, top - fs * 0.9) }
      })
    })
  }
  ctx.fillStyle = ink; ctx.textAlign = 'center'; setF(500)
  ctx.globalAlpha *= 0.8
  cats.forEach((c, i) => ctx.fillText(fitText(ctx, c, slot - 2), gx + slot * i + slot / 2, base + labH * 0.6 + (sy(0) - base)))
  ctx.globalAlpha = num(a.op, 1)
  if (legendH) {
    ctx.textAlign = 'left'
    let lx = X
    ser.forEach((s, si) => {
      ctx.fillStyle = color(cols[si % cols.length]); ctx.beginPath(); ctx.arc(lx + fs * 0.35, Y + fs * 0.9, fs * 0.35, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = ink; setF(600); ctx.fillText(s.name, lx + fs * 1.0, Y + fs * 0.9)
      lx += fs * 1.6 + ctx.measureText(s.name).width + fs
    })
  }
  ctx.restore()
}

// ───────────────────────── tabel ─────────────────────────
function drawTable(ctx: CanvasRenderingContext2D, e: El, S: number, d: Design) {
  const a = e.a
  const rows = e.body.split(';;').map((r) => r.split('//').map((c) => c.trim())).filter((r) => r.some(Boolean))
  if (!rows.length) return
  const x = num(a.x, 0) * S, y = num(a.y, 0) * S, w = num(a.w, 80) * S
  const nc = Math.max(...rows.map((r) => r.length))
  const fs = num(a.fs, d.kind === 'slide' ? 2.8 : 2) * S
  const rh = a.h ? (num(a.h, 30) * S) / rows.length : fs * 2.5
  const wts = (a.cols ? a.cols.split(',').map(parseFloat) : []).map((v) => (isFinite(v) && v > 0 ? v : 1))
  while (wts.length < nc) wts.push(1)
  const tw = wts.slice(0, nc).reduce((s, v) => s + v, 0)
  const key = fontKey(a.font)
  const ink = color(a.ink || '#222222')
  ctx.save()
  ctx.globalAlpha = num(a.op, 1)
  ctx.textBaseline = 'middle'
  const pad = fs * 0.7
  rows.forEach((r, ri) => {
    const yy = y + rh * ri
    const isHead = ri === 0 && a.head !== 'none'
    if (isHead) {
      const hf = paint(ctx, a.head || '#111111', x, yy, w, rh)
      if (hf) { ctx.fillStyle = hf; ctx.fillRect(x, yy, w, rh) }
    } else if (a.zebra && ri % 2 === 0) {
      ctx.fillStyle = color(a.zebra); ctx.fillRect(x, yy, w, rh)
    }
    let cx = x
    for (let ci = 0; ci < nc; ci++) {
      const cw = (w * wts[ci]) / tw
      const txt = r[ci] || ''
      const bold = isHead || (a.boldfirst === '1' && ci === 0)
      ctx.font = fontStr(key, bold ? 700 : 400, false, fs)
      ctx.fillStyle = isHead ? color(a.headink || '#ffffff') : ink
      const al = a.align === 'center' ? 'center' : ci > 0 && a.numeric === '1' ? 'right' : 'left'
      ctx.textAlign = al
      const t = fitText(ctx, txt, cw - pad * 2)
      ctx.fillText(t, al === 'center' ? cx + cw / 2 : al === 'right' ? cx + cw - pad : cx + pad, yy + rh / 2)
      cx += cw
    }
    if (a.line && ri < rows.length - 1) {
      ctx.strokeStyle = color(a.line); ctx.lineWidth = Math.max(1, S * 0.12)
      ctx.beginPath(); ctx.moveTo(x, yy + rh); ctx.lineTo(x + w, yy + rh); ctx.stroke()
    }
  })
  ctx.restore()
}

// ───────────────────────── render halaman ─────────────────────────
export async function renderPage(d: Design, i: number, cv: HTMLCanvasElement, o: RenderOpts): Promise<TextBox[]> {
  const S = o.scale
  const page = d.pages[i]
  const boxes: TextBox[] = []
  if (!page) return boxes
  cv.width = Math.round(d.w * S)
  cv.height = Math.round(d.h * S)
  const ctx = cv.getContext('2d')
  if (!ctx) return boxes
  const total = d.pages.length
  const pageNo = o.pageNo ?? i + 1
  const sub = (s: string) => s.replace(/\{n\}/g, String(pageNo)).replace(/\{N\}/g, String(total))
  const draws = o.text !== 'skip'
  const bg = paint(ctx, page.a.bg || '#ffffff', 0, 0, cv.width, cv.height)
  ctx.fillStyle = bg || '#ffffff'
  ctx.fillRect(0, 0, cv.width, cv.height)

  const srcs = pageImageSrcs(d, i)
  const imgs: Record<string, CanvasImageSource | null> = {}
  await Promise.all(srcs.map(async (s) => { try { imgs[s] = await o.getImage(s) } catch { imgs[s] = null } }))

  // master: di bawah isi halaman; kalau diberi top=1, digambar paling atas (mis. nomor halaman di atas foto)
  const all: El[] = [...d.master.filter((m) => m.a.top !== '1'), ...page.els, ...d.master.filter((m) => m.a.top === '1')]
  for (const raw of all) {
    const e: El = { t: raw.t, a: raw.a, body: sub(raw.body) }
    const a = e.a
    try {
      switch (e.t) {
        case 'rect':
        case 'ellipse': {
          const x = num(a.x, 0) * S, y = num(a.y, 0) * S, w = num(a.w, 10) * S, h = num(a.h, 10) * S
          ctx.save()
          ctx.globalAlpha = num(a.op, 1)
          const rot = num(a.rot, 0)
          if (rot) { ctx.translate(x + w / 2, y + h / 2); ctx.rotate((rot * Math.PI) / 180); ctx.translate(-(x + w / 2), -(y + h / 2)) }
          applyShadow(ctx, a.shadow, S)
          if (e.t === 'ellipse') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2) }
          else rrPath(ctx, x, y, w, h, radii(a.r, num(a.w, 10), num(a.h, 10)).map((v) => v * S))
          const f = paint(ctx, a.fill, x, y, w, h)
          if (f) { ctx.fillStyle = f; ctx.fill() }
          ctx.shadowColor = 'transparent'
          if (a.stroke) {
            ctx.lineWidth = num(a.sw, 0.4) * S
            ctx.strokeStyle = paint(ctx, a.stroke, x, y, w, h) || color(a.stroke)
            if (a.dash) ctx.setLineDash(a.dash.split(',').map((v) => (parseFloat(v) || 1) * S))
            ctx.stroke()
          }
          ctx.restore()
          break
        }
        case 'poly': {
          const pts = (a.pts || '').split(';').map((p) => p.split(',').map(parseFloat)).filter((p) => p.length >= 2 && isFinite(p[0]) && isFinite(p[1]))
          if (pts.length < 2) break
          let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9
          pts.forEach((p) => { minx = Math.min(minx, p[0]); miny = Math.min(miny, p[1]); maxx = Math.max(maxx, p[0]); maxy = Math.max(maxy, p[1]) })
          ctx.save()
          ctx.globalAlpha = num(a.op, 1)
          applyShadow(ctx, a.shadow, S)
          ctx.beginPath()
          pts.forEach((p, k) => (k ? ctx.lineTo(p[0] * S, p[1] * S) : ctx.moveTo(p[0] * S, p[1] * S)))
          if (a.open !== '1') ctx.closePath()
          const f = paint(ctx, a.fill, minx * S, miny * S, (maxx - minx) * S, (maxy - miny) * S)
          if (f) { ctx.fillStyle = f; ctx.fill() }
          ctx.shadowColor = 'transparent'
          if (a.stroke) { ctx.lineWidth = num(a.sw, 0.4) * S; ctx.lineJoin = 'round'; ctx.strokeStyle = color(a.stroke); ctx.stroke() }
          ctx.restore()
          break
        }
        case 'line': {
          const x1 = num(a.x, 0) * S, y1 = num(a.y, 0) * S, x2 = num(a.x2, 0) * S, y2 = num(a.y2, 0) * S
          ctx.save()
          ctx.globalAlpha = num(a.op, 1)
          ctx.lineWidth = num(a.sw, 0.4) * S
          ctx.lineCap = 'round'
          ctx.strokeStyle = paint(ctx, a.stroke || '#000000', Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)) || '#000'
          if (a.dash) ctx.setLineDash(a.dash.split(',').map((v) => (parseFloat(v) || 1) * S))
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke()
          ctx.restore()
          break
        }
        case 'img':
          drawImg(ctx, e, a.src ? imgs[a.src] ?? null : null, S)
          break
        case 'icon': {
          const size = num(a.w, num(a.size, 6))
          const x = num(a.x, 0), y = num(a.y, 0)
          ctx.save()
          ctx.globalAlpha = num(a.op, 1)
          if (a.bg) {
            const pad = num(a.pad, size * 0.5)
            const bs = size + pad * 2
            const f = paint(ctx, a.bg, (x - pad) * S, (y - pad) * S, bs * S, bs * S)
            ctx.fillStyle = f || '#000'
            if (a.shape === 'round') rrPath(ctx, (x - pad) * S, (y - pad) * S, bs * S, bs * S, [bs * 0.28 * S, bs * 0.28 * S, bs * 0.28 * S, bs * 0.28 * S])
            else { ctx.beginPath(); ctx.arc((x + size / 2) * S, (y + size / 2) * S, (bs / 2) * S, 0, Math.PI * 2) }
            ctx.fill()
          }
          drawIcon(ctx, a.name || 'star', x, y, size, color(a.color || '#111111'), num(a.sw, 2), S)
          ctx.restore()
          break
        }
        case 'chart': drawChart(ctx, e, S, d); break
        case 'table': drawTable(ctx, e, S, d); break
        case 'text': drawText(ctx, e, S, d, draws, boxes); break
        default: break
      }
    } catch { /* satu elemen rusak tidak boleh menggagalkan halaman */ }
  }
  return boxes
}
