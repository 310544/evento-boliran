// Estructura del torneo: primera ronda (juegan todos), segunda ronda si quedan muchos,
// semifinal en 2 boliranas y final de 4 jugadores.
// La usan el servidor y el control (vista previa).
export const BOLIRANAS = 8;
export const FINALISTAS = 4;
export const MINIMO_ETAPAS = 8; // con menos gente no alcanza para eliminar en tres etapas

export const splitSizes = (n, m) =>
  Array.from({ length: m }, (_, i) => Math.floor(n / m) + (i < n % m ? 1 : 0));

/** Clasificados reales: siempre queda al menos un eliminado si compiten 2 o más. */
export const effectiveQ = (size, q) => (size <= 1 ? size : Math.max(1, Math.min(q, size - 1)));

const pasan = (n, m, q) => splitSizes(n, m).reduce((s, x) => s + effectiveQ(x, q), 0);

// Qué tan lejos está un encuentro de lo ideal: 4 jugadores y pasa la mitad
function costo(n, m, q) {
  const avg = n / m, min = Math.floor(n / m);
  return (avg - 4) ** 2 + (min <= 2 ? 4 : 0) + 20 * (q / avg - 0.5) ** 2 + 6 * (Math.ceil(m / BOLIRANAS) - 1);
}

const memo = new Map();
/** Mejor camino para n jugadores en `faltan` rondas (1 = sólo la final). g y q en 0 = automático. */
function buscar(n, faltan, g = 0, q = 0) {
  if (faltan === 1) return n < 2 ? null : { costo: n === FINALISTAS ? 0 : 1000 + (n - FINALISTAS) ** 2, final: n, rondas: [{ n, m: 1, q: 0 }] };
  const key = `${n}/${faltan}/${g}/${q}`;
  if (memo.has(key)) return memo.get(key);
  const max = Math.floor(n / 2), ms = [];
  if (g) ms.push(Math.max(2, Math.min(Math.ceil(n / g), max)));
  else if (faltan === 2) ms.push(2); // semifinal
  else for (let m = 2; m <= Math.min(max, Math.max(BOLIRANAS, Math.ceil(n / 4))); m++) ms.push(m);
  let best = null;
  for (const m of ms) {
    if (m > max) continue;
    const tope = Math.floor(n / m) - 1;
    const qs = q ? [q] : Array.from({ length: Math.min(tope, 10) }, (_, i) => i + 1);
    for (const k of qs) {
      const sig = buscar(pasan(n, m, k), faltan - 1);
      if (!sig) continue;
      // Se prefiere máximo 4 por bolirana y que pasen 2
      const c = costo(n, m, k) + (k !== 2 ? 10 : 0) + (n / m > 4 && faltan > 2 ? 10 : 0) + sig.costo;
      if (!best || c < best.costo - 1e-9) best = { costo: c, final: sig.final, rondas: [{ n, m, q: k }, ...sig.rondas] };
    }
  }
  memo.set(key, best);
  return best;
}

/** Rondas que faltan desde la ronda idx con n jugadores: [{ n, m encuentros, q clasifican }]. */
export function planFrom(n, idx, g = 0, q = 0) {
  if (n <= 1) return [{ n, m: 1, q: 0 }];
  const mejor = (min, max) => {
    let best = null;
    for (let f = min; f <= max; f++) {
      const r = buscar(n, f, g, q);
      if (r && (!best || r.costo < best.costo - 1e-9)) best = r;
    }
    return best;
  };
  const max = Math.max(2, 4 - idx);
  return ((idx === 0 && n >= MINIMO_ETAPAS && mejor(3, max)) || mejor(1, max)).rondas;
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

/** Con 8 o más inscritos: primera ronda, segunda si hace falta, semifinal y 4 en la final. */
export const cumpleEtapas = (n, rondas, finalistas) => n < MINIMO_ETAPAS || (rondas >= 3 && finalistas === FINALISTAS);
