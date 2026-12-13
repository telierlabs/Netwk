// Animasi kirim: pesan meluncur dari kolom ketik ke posisinya di atas (teks, foto, maupun file).
// Ringan: cuma transform + opacity, tanpa library.

const EASE = 'cubic-bezier(.22,.8,.24,1)';
const DURATION = 400;

let from: { left: number; top: number; at: number } | null = null;

/** Panggil SAAT tombol kirim ditekan: catat posisi kolom ketik. */
export function markSendOrigin(host: HTMLElement | null) {
  const el = host?.querySelector<HTMLElement>('footer textarea:not([aria-hidden="true"])');
  if (!el) return;
  const r = el.getBoundingClientRect();
  from = { left: r.left, top: r.top, at: Date.now() };
}

// Cari tepi kiri isi pesan yang sebenarnya (pembungkusnya selebar layar, bubble-nya tidak)
function contentLeft(root: HTMLElement): number {
  const full = root.getBoundingClientRect().width * 0.95;
  let node: HTMLElement = root;
  for (;;) {
    const last = node.lastElementChild as HTMLElement | null;
    if (!last) break;
    node = last;
    const r = node.getBoundingClientRect();
    if (r.width > 0 && r.width < full) return r.left;
  }
  return root.getBoundingClientRect().left;
}

/**
 * Panggil setelah layar dipindah (instan) ke pesan baru.
 * @param message  pembungkus pesan yang baru dikirim
 * @param scroller area chat yang bisa di-scroll
 * @param moved    jarak scroll yang barusan terjadi (chat lama ikut digeser halus sejauh ini)
 */
export function flyMessage(message: HTMLElement | null, scroller: HTMLElement | null, moved: number) {
  const origin = from;
  from = null;
  const host = scroller?.parentElement;
  if (!origin || Date.now() - origin.at > 15000 || !message || !scroller || !host) return;
  if (typeof message.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  message.style.animation = 'none';
  message.style.visibility = 'hidden';

  // pesan-pesan di atasnya ikut naik halus
  const shift = Math.max(-scroller.clientHeight, Math.min(scroller.clientHeight, moved));
  if (Math.abs(shift) > 1) {
    for (let n = message.previousElementSibling as HTMLElement | null; n; n = n.previousElementSibling as HTMLElement | null) {
      n.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: DURATION, easing: EASE });
    }
  }

  // satu frame kemudian (bentuk bubble & foto sudah siap): salinan pesan diterbangkan di atas kolom ketik
  requestAnimationFrame(() => {
    const to = message.getBoundingClientRect();
    const box = host.getBoundingClientRect();
    const ghost = message.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    ghost.querySelectorAll<HTMLElement>('*').forEach(n => { if (n.style.opacity === '0') n.style.opacity = '1'; });
    Object.assign(ghost.style, {
      visibility: 'visible', position: 'absolute', margin: '0', pointerEvents: 'none', zIndex: '200',
      left: `${to.left - box.left}px`, top: `${to.top - box.top}px`, width: `${to.width}px`,
    });
    const dx = Math.min(0, origin.left - contentLeft(message));
    const dy = origin.top - to.top;
    host.appendChild(ghost);
    const done = () => { ghost.remove(); message.style.visibility = ''; };
    ghost.animate(
      [{ transform: `translate(${dx}px, ${dy}px)`, opacity: 0.55 }, { transform: 'none', opacity: 1 }],
      { duration: DURATION, easing: EASE },
    ).onfinish = done;
    window.setTimeout(done, DURATION + 300); // jaga-jaga, pesan tidak boleh tetap tersembunyi
  });
}
