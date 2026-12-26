import { conectar, esc, nombre, corto, jugadores } from '/shared/util.js';
import { confeti } from '/pantalla/confeti.js';

const $ = (id) => document.getElementById(id);
const escena = $('escena');
const PAUSA = 7000; // tiempo para ver quiénes pasaron antes de cambiar de ronda
let S = null, nuevos = new Set(), actual = null, cambio = null;

const mesas = (r) => r.encuentros.filter((m) => m.puestos.length);

/** Qué debe verse ahora: inscritos, una ronda (y tanda) o el podio. */
function momento() {
  if (S.torneo.estado === 'inscripcion') return { v: 'inscritos', k: 'i' };
  if (S.torneo.estado === 'finalizado') return { v: 'podio', k: 'p' };
  const r = S.rondas.find((x) => mesas(x).some((m) => m.estado !== 'terminado'));
  const tanda = Math.min(...mesas(r).filter((m) => m.estado !== 'terminado').map((m) => m.tanda));
  return { v: 'ronda', idx: r.idx, tanda, k: `${r.idx}-${tanda}` };
}

function pintarInscritos() {
  const ps = S.participantes;
  if (!ps.length) {
    escena.innerHTML = `<div class="portada"><img src="/assets/logo.png" alt=""><h2>${esc(S.torneo.nombre)}</h2><p>Inscripciones abiertas. ¡Acércate y participa!</p></div>`;
    return;
  }
  escena.innerHTML = `<div class="inscritos"><h2><b>${ps.length}</b> ${ps.length === 1 ? 'participante inscrito' : 'participantes inscritos'}</h2><div class="rejilla"></div></div>`;
  const g = escena.querySelector('.rejilla'), w = g.clientWidth, h = g.clientHeight;
  // Busca la cantidad de columnas que deja la letra más grande
  let mejor = { f: 0 };
  for (let c = 1; c <= 10; c++) {
    const filas = Math.ceil(ps.length / c);
    const f = Math.min((h / filas - 10) / 1.9, (w / c - 16) / 14, h / 11);
    if (f > mejor.f) mejor = { f, c };
  }
  g.style.cssText = `font-size:${mejor.f}px;grid-template-columns:repeat(${Math.min(mejor.c, ps.length)},${Math.min(w / mejor.c - 16, mejor.f * 18)}px);grid-auto-rows:${mejor.f * 1.9}px`;
  g.innerHTML = ps.map((p) => `<div class="ficha ${nuevos.has(p.id) ? 'nueva' : ''}"><b>${p.numero}</b><span>${esc(nombre(p))}</span></div>`).join('');
}


// ---- Ronda actual ----
const CY = 490; // altura del logo
function posicionar(id, crear, estilo) {
  let el = $(id);
  if (!el) { el = crear(); el.id = id; el.style.cssText = estilo; escena.querySelector('.lienzo').append(el); }
  el.style.cssText = estilo;
  return el;
}
const div = (cls) => () => Object.assign(document.createElement('div'), { className: cls });

function pintarRonda({ idx, tanda }) {
  if (!escena.querySelector('.lienzo')) escena.innerHTML = '<div class="lienzo"><div class="lineas"></div><div class="centro"></div></div>';
  const lienzo = escena.querySelector('.lienzo');
  const esc1 = Math.min(escena.clientWidth / 1920, escena.clientHeight / 980);
  lienzo.style.transform = `translate(${(escena.clientWidth - 1920 * esc1) / 2}px, ${(escena.clientHeight - 980 * esc1) / 2}px) scale(${esc1})`;

  const r = S.rondas[idx], ps = jugadores(S), todas = mesas(r);
  const ms = todas.filter((m) => m.tanda === tanda).sort((a, b) => (a.tipo === 'tercero') - (b.tipo === 'tercero') || a.bolirrana - b.bolirrana);
  const tandas = Math.max(...todas.map((m) => m.tanda));
  const soloFinal = ms.length === 1 && ms[0].tipo === 'final';
  const previa = S.rondas[idx - 1], origenes = previa && Math.max(...mesas(previa).map((m) => m.tanda)) === 1;

  // En la final cada jugador tiene su propia tarjeta
  const cajas = soloFinal
    ? ms[0].puestos.map((q) => ({ m: ms[0], puestos: [q], solo: true }))
    : ms.map((m) => {
        const de = origenes && m.tipo === 'normal' && idx === 1 ? [...new Set(m.puestos.map((q) => mesas(previa).find((x) => x.id === q.src)?.bolirrana))].filter(Boolean).sort((a, b) => a - b) : [];
        const titulo = m.tipo === 'final' ? 'Gran final' : m.tipo === 'tercero' ? 'Tercer puesto' : `Bolirrana ${m.bolirrana}`;
        return { m, puestos: m.puestos, titulo, de: de.length === 2 ? `vienen de la ${de[0]} y la ${de[1]}` : '' };
      });
  const mitad = Math.ceil(cajas.length / 2), etapa = Math.min(3, S.rondas.length - 1 - idx); // 0 = final
  const W = etapa === 0 ? 540 : 600, X = [190, 100, 70, 36][etapa], cab = soloFinal ? 0 : 46;
  const filas = Math.max(...cajas.map((c) => c.puestos.length));
  const slot = 964 / mitad, alto = Math.min(soloFinal ? 130 : 104, (slot - 14 - cab - 6) / filas);
  const paso = Math.min(slot, cab + 6 + filas * alto + 110);
  const usados = new Set();
  let L = '';
  cajas.forEach((c, i) => {
    const izq = i < mitad, n = izq ? mitad : cajas.length - mitad, k = izq ? i : i - mitad;
    const cy = CY + (k - (n - 1) / 2) * paso, h = cab + 6 + c.puestos.length * alto, x = izq ? X : 1920 - X - W, y = cy - h / 2;
    const caja = posicionar(`mesa${i}`, div('mesa'), `left:${x}px;top:${y}px;width:${W}px;height:${h}px`);
    caja.className = `mesa ${c.solo ? 'finalista' : ''}`;
    caja.innerHTML = `<h3>${c.titulo ?? ''}${c.de ? `<small>${c.de}</small>` : ''}</h3>`;
    usados.add(caja.id);
    c.puestos.forEach((q, j) => {
      const p = ps.get(q.pid);
      if (!p) return;
      const t = corto(p), f = Math.min(alto * 0.66, 58, (W - 40) / (t.length * 0.56));
      const el = posicionar(`jug${p.id}`, div('jugador'), `left:${x + 6}px;top:${y + cab + 3 + j * alto}px;width:${W - 12}px;height:${alto}px;font-size:${f}px`);
      el.className = `jugador ${q.resultado === 'C' ? 'pasa' : q.resultado === 'E' ? 'fuera' : ''}`;
      el.textContent = t;
      usados.add(el.id);
    });
    const xi = izq ? x + W : x, d = izq ? 1 : -1, tx = xi + d * 34, v = Math.sign(Math.round(CY - cy)), rr = v ? 14 : 0;
    L += `<path d="M${xi} ${cy}H${tx - d * rr}Q${tx} ${cy} ${tx} ${cy + v * rr}V${CY}H${960 - d * 165}"/>`;
  });
  // Los eliminados de la ronda anterior se desvanecen
  for (const el of lienzo.querySelectorAll('.mesa, .jugador')) if (!usados.has(el.id)) {
    el.removeAttribute('id'); el.classList.add('sale'); el.style.opacity = 0;
    setTimeout(() => el.remove(), 900);
  }
  const lineas = lienzo.querySelector('.lineas');
  if (lineas.dataset.d !== L) { lineas.dataset.d = L; lineas.innerHTML = `<svg width="1920" height="980">${L}</svg>`; }
  const qs = new Set(ms.map((m) => m.q)), q = Math.max(...qs);
  const pie = soloFinal ? `${cajas.length} finalistas` : etapa === 0 ? 'Por el podio' : `${qs.size > 1 ? `Pasan hasta ${q}` : q === 1 ? 'Pasa 1' : `Pasan ${q}`} por bolirrana`;
  const titulo = r.nombre === 'Final' ? 'Gran final' : r.nombre;
  const html = `<h2 style="font-size:${titulo.length > 13 || etapa < 3 ? 78 : 88}px">${esc(titulo)}</h2><img src="/assets/logo.png" alt=""><p>${pie}${tandas > 1 ? `<br>Tanda ${tanda} de ${tandas}` : ''}</p>`;
  const centro = lienzo.querySelector('.centro');
  if (centro.dataset.h !== html) { centro.dataset.h = html; centro.innerHTML = html; }
}

function pintarPodio() {
  const de = (n) => S.participantes.find((p) => p.posicion === n);
  const bloque = (n, ico, t) => { const p = de(n); return p ? `<div class="puesto p${n}"><div class="quien"><div class="medalla">${ico}</div><h3 style="font-size:${((n === 1 ? 10 : 7) * Math.min(1, 18 / nombre(p).length)).toFixed(1)}vh">${esc(nombre(p))}</h3></div><div class="bloque"><b>${n}</b>${t}</div></div>` : '<div></div>'; };
  escena.innerHTML = `<div class="podio"><div class="rayos"></div><h2>¡Tenemos campeón!</h2>${bloque(2, '🥈', 'Segundo puesto')}${bloque(1, '🥇', 'Primer puesto')}${bloque(3, '🥉', 'Tercer puesto')}</div>`;
}

let firma = '';
function pintar() {
  const { v } = actual;
  // Evita repetir animaciones si lo que se ve no cambió
  const f = JSON.stringify([actual, S.participantes.map((p) => [p.id, p.nombre, p.apellido, v === 'podio' && p.posicion]), v === 'ronda' && S.rondas, S.torneo.nombre, innerWidth, innerHeight]);
  if (f !== firma) {
    firma = f;
    if (v === 'inscritos') pintarInscritos();
    else if (v === 'podio') pintarPodio();
    else pintarRonda(actual);
  }
  confeti($('confeti'), v === 'podio');
  $('estado').textContent = v === 'inscritos' ? 'Inscripciones abiertas' : v === 'podio' ? 'Torneo finalizado' : `${S.participantes.length} participantes`;
}

/** Al terminar una ronda deja ver los resultados unos segundos y luego pasa a la siguiente. */
function decidir(prev) {
  const m = momento();
  if (m.k === actual?.k) { clearTimeout(cambio); cambio = null; return pintar(); }
  const r = actual?.v === 'ronda' && S.rondas[actual.idx];
  const recien = prev && r && mesas(r).filter((x) => x.tanda === actual.tanda).every((x) => x.estado === 'terminado');
  if (recien) {
    pintar();
    cambio ??= setTimeout(() => { cambio = null; actual = momento(); pintar(); }, PAUSA);
    return;
  }
  clearTimeout(cambio); cambio = null;
  actual = m;
  pintar();
}

// ---- Bienvenida de cada inscrito ----
const cola = [];
let mostrando = false;
function bienvenida() {
  const p = cola.shift(), el = $('bienvenida');
  mostrando = !!p;
  el.hidden = true;
  if (!p) return;
  const t = cola.length > 2 ? 1300 : 3400;
  void el.offsetWidth; // reinicia la animación
  el.style.setProperty('--t', `${t}ms`);
  el.innerHTML = `<small>Nuevo participante</small><b>${p.numero}</b><h2>${esc(nombre(p))}</h2>`;
  el.hidden = false;
  setTimeout(bienvenida, t);
}

conectar((s) => {
  const prev = S?.torneo.id === s.torneo.id ? S : null;
  S = s;
  const { nombre: titulo, estado } = s.torneo;
  document.title = titulo;
  $('titulo').textContent = titulo;
  if (prev) {
    const ids = new Set(prev.participantes.map((p) => p.id));
    const recien = s.participantes.filter((p) => !ids.has(p.id));
    nuevos = new Set(recien.map((p) => p.id));
    // Al empezar el torneo, las bienvenidas pendientes no deben tapar la ronda
    if (prev.torneo.estado !== estado) { cola.length = 0; $('bienvenida').hidden = true; }
    cola.push(...recien);
    if (cola.length && !mostrando) bienvenida();
  } else { nuevos = new Set(); cola.length = 0; $('bienvenida').hidden = true; }
  decidir(prev);
}, (ok) => ($('sinred').hidden = ok));

addEventListener('resize', () => S && pintar());
document.fonts.ready.then(() => S && ((firma = ''), pintar()));
