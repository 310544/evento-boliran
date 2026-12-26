const COLORES = ['#f7c948', '#2f7bff', '#ffffff', '#8fd13f', '#ffdf80', '#7db4ff'];
let activo = false, papel = [], chispas = [];

export function confeti(cv, on) {
  if (on === activo) return;
  activo = on;
  if (!on) return;
  papel = []; chispas = [];
  const cx = cv.getContext('2d');
  let antes = performance.now(), cohete = 1;
  const inicio = antes;
  const frame = (t) => {
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const W = cv.width, H = cv.height, u = H / 1000, dt = Math.min(0.05, (t - antes) / 1000);
    antes = t;
    cx.clearRect(0, 0, W, H);
    if (!activo) return;
    const s = (t - inicio) / 1000;
    if (s > 3.8 && papel.length < 190) for (let i = 0; i < 3; i++) papel.push({
      x: Math.random() * W, y: -20, vx: (Math.random() - 0.5) * 90 * u, vy: (110 + Math.random() * 150) * u,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 8, w: (8 + Math.random() * 9) * u, c: COLORES[(Math.random() * 6) | 0] });
    papel = papel.filter((p) => p.y < H + 30);
    for (const p of papel) {
      p.x += (p.vx + Math.sin(t / 500 + p.r) * 30 * u) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.scale(1, Math.cos(p.r * 2));
      cx.fillStyle = p.c; cx.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); cx.restore();
    }
    cohete -= dt;
    if (s > 3.8 && cohete <= 0) {
      cohete = 0.7 + Math.random() * 0.9;
      const x = W * (Math.random() < 0.5 ? 0.05 + Math.random() * 0.25 : 0.7 + Math.random() * 0.25), y = H * (0.15 + Math.random() * 0.3), c = COLORES[(Math.random() * 6) | 0];
      for (let i = 0; i < 56; i++) { const a = (i / 56) * 6.283, v = (150 + Math.random() * 170) * u; chispas.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, v: 1, c }); }
    }
    chispas = chispas.filter((p) => p.v > 0);
    for (const p of chispas) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * u * dt; p.vx *= 0.985; p.v -= dt * 0.65;
      cx.globalAlpha = Math.max(0, p.v); cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, 3.2 * u, 0, 6.3); cx.fill();
    }
    cx.globalAlpha = 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
