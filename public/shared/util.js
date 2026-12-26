export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const nombre = (p) => (p ? `${p.nombre} ${p.apellido}` : '');
/** Nombre para tarjetas: si es muy largo deja primer nombre y primer apellido ("De la Cruz" se conserva). */
const primero = (t) => { const p = t.split(' '); let i = 0; while (i < p.length - 1 && /^(de|del|la|las|los|san|santa)$/i.test(p[i])) i++; return p.slice(0, i + 1).join(' '); };
export const corto = (p) => (nombre(p).length > 20 ? `${primero(p.nombre)} ${primero(p.apellido)}` : nombre(p));
export const jugadores = (s) => new Map(s.participantes.map((p) => [p.id, p]));
export const tituloEncuentro = (m) => (m.tipo === 'final' ? 'Gran final' : m.tipo === 'tercero' ? 'Tercer puesto' : `Bolirrana ${m.bolirrana}`);
export const listo = (m) => m.puestos.length > 0 && m.puestos.every((p) => p.pid);
export const hayTandas = (r) => r.encuentros.some((m) => m.tanda > 1);

/** Texto para un puesto que todavía no tiene jugador. */
export function origen(s, puesto) {
  for (const r of s.rondas) for (const m of r.encuentros) if (m.id === puesto.src)
    return `${puesto.srcTipo === 'P' ? 'Pierde' : 'Clasifica'} bolirrana ${m.bolirrana}${hayTandas(r) ? `, tanda ${m.tanda}` : ''}`;
  return 'Por definir';
}

/** Puesto en el podio que define un encuentro ya terminado. */
export const lugarPodio = (m, q) => (m.estado !== 'terminado' ? null : m.tipo === 'final' ? q.lugar : m.tipo === 'tercero' && q.lugar === 1 ? 3 : null);

/** Consulta el torneo cada segundo y medio. Sin cambios en media hora, más despacio. */
let ya = () => {};
export const refrescar = () => ya();
export function conectar(onState, onLink) {
  let v = '', reloj, ocupado = false, otra = false, cambio = Date.now();
  ya = async () => {
    if (ocupado) { otra = true; return; }
    ocupado = true;
    clearTimeout(reloj);
    let d = null;
    try {
      const r = await fetch(`/api/estado?v=${v}`, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error();
      if (r.status === 200) d = await r.json();
      onLink(true);
    } catch { onLink(false); }
    if (d) { v = d.v; cambio = Date.now(); onState(d.estado); }
    ocupado = false;
    if (otra) { otra = false; return ya(); }
    reloj = setTimeout(ya, document.hidden || Date.now() - cambio > 1800000 ? 8000 : 1500);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ya(); });
  ya();
}
