// Estructura del torneo. Siempre son cuatro etapas:
// primera ronda (juegan todos), segunda ronda, semifinal (2 bolirranas) y final.
// La usan el servidor y el control (vista previa).
export const BOLIRRANAS = 8;
export const MINIMO_4_ETAPAS = 8; // con menos gente no alcanza para eliminar en cuatro etapas

export const splitSizes = (n, m) =>
  Array.from({ length: m }, (_, i) => Math.floor(n / m) + (i < n % m ? 1 : 0));

/** Clasificados reales: siempre queda al menos un eliminado si compiten 2 o más. */
export const effectiveQ = (size, q) => (size <= 1 ? size : Math.max(1, Math.min(q, size - 1)));

const pasan = (n, m, q) => splitSizes(n, m).reduce((s, x) => s + effectiveQ(x, q), 0);

// Qué tan lejos está un encuentro de lo ideal: 4 jugadores y pasa la mitad
function costo(n, m, q) {
  const avg = n / m, min = Math.floor(n / m);
  return (avg - 4) ** 2 + (min <= 2 ? 4 : 0) + 20 * (q / avg - 0.5) ** 2 + 6 * (Math.ceil(m / BOLIRRANAS) - 1);
}

const memo = new Map();
/** Mejor camino desde la etapa dada (0 primera … 3 final). g y q en 0 = automático. */
function buscar(n, etapa, g = 0, q = 0) {
  if (etapa === 3) return n < 2 ? null : { costo: (n - 4) ** 2 + (n === 2 ? 6 : 0), rondas: [{ n, m: 1, q: 0 }] };
  const key = `${n}/${etapa}/${g}/${q}`;
  if (memo.has(key)) return memo.get(key);
  const max = Math.floor(n / 2), ms = [];
  if (etapa === 2) { if (max >= 2) ms.push(2); }
  else if (g) ms.push(Math.max(2, Math.min(Math.ceil(n / g), max)));
  else for (let m = 2; m <= Math.min(max, Math.max(BOLIRRANAS, Math.ceil(n / 4))); m++) ms.push(m);
  let best = null;
  for (const m of ms) {
    if (m > max) continue;
    const tope = Math.floor(n / m) - 1;
    const qs = q ? [q] : Array.from({ length: Math.min(tope, 10) }, (_, i) => i + 1);
    for (const k of qs) {
      const sig = buscar(pasan(n, m, k), etapa + 1);
      if (!sig) continue;
      const c = costo(n, m, k) + sig.costo;
      if (!best || c < best.costo - 1e-9) best = { costo: c, rondas: [{ n, m, q: k }, ...sig.rondas] };
    }
  }
  memo.set(key, best);
  return best;
}

/** Rondas que faltan desde la ronda idx con n jugadores: [{ n, m encuentros, q clasifican }]. */
export function planFrom(n, idx, g = 0, q = 0) {
  if (n <= 1) return [{ n, m: 1, q: 0 }];
  for (let e = Math.min(idx, 3); e <= 3; e++) {
    const r = e === 3 ? buscar(n, 3) : buscar(n, e, g, q);
    if (r) return r.rondas;
  }
}

export function roundNames(total) {
  const inicio = ['Primera ronda', 'Segunda ronda', 'Tercera ronda', 'Cuarta ronda', 'Quinta ronda'];
  return Array.from({ length: total }, (_, i) =>
    i === total - 1 ? 'Final' : i === total - 2 && i > 0 ? 'Semifinal' : inicio[i] ?? `Ronda ${i + 1}`);
}

export function planTournament(n, g, q) {
  const rondas = planFrom(n, 0, g, q), names = roundNames(rondas.length);
  return rondas.map((r, i) => ({ players: r.n, sizes: splitSizes(r.n, r.m), q: r.q, name: names[i] }));
}

export const cumpleEtapas = (n, rondas) => n < MINIMO_4_ETAPAS || rondas === 4;
