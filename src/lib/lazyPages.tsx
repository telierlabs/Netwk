import { lazy, type ComponentType } from 'react';

// Halaman dimuat saat pertama dibuka (bukan semuanya di awal), lalu diunduh diam-diam di waktu senggang
// supaya waktu dibuka sudah siap: tidak ada jeda, desain tidak berubah.
const preloaders: Array<() => Promise<unknown>> = [];

export function lazyPage<M, P extends object>(loader: () => Promise<M>, pick: (m: M) => ComponentType<P>): ComponentType<P> {
  let loaded: ComponentType<P> | null = null;
  let promise: Promise<M> | null = null;
  const load = () => (promise ??= loader().catch(e => { promise = null; throw e; }));
  const Lazy = lazy(() => load().then(m => { loaded = pick(m); return { default: loaded }; }));
  preloaders.push(() => load().then(m => { loaded = pick(m); }).catch(() => { /* offline: dimuat saat dibuka */ }));
  // Setelah terunduh, dirender langsung (tanpa Suspense / jeda sama sekali)
  const Wrapper = (props: P) => {
    const C = loaded;
    return C ? <C {...props} /> : <Lazy {...(props as any)} />;
  };
  return Wrapper as ComponentType<P>;
}

let started = false;
/** Unduh semua halaman satu per satu saat browser senggang. Dilewati kalau mode hemat data / koneksi lambat. */
export function preloadPagesWhenIdle(delayMs = 2500) {
  if (started || typeof window === 'undefined') return;
  started = true;
  const conn: any = (navigator as any).connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  const idle = (fn: () => void) => ((window as any).requestIdleCallback ? (window as any).requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 300));
  let i = 0;
  const next = () => {
    if (i >= preloaders.length) return;
    const run = preloaders[i++];
    void run().finally(() => idle(next));
  };
  setTimeout(() => idle(next), delayMs);
}
