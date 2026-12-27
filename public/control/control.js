import { conectar, esc, nombre, jugadores, tituloEncuentro, origen, listo, hayTandas, lugarPodio, refrescar } from '/shared/util.js';
import { planTournament, cumpleEtapas } from '/shared/plan.js';

const $ = (id) => document.getElementById(id);
let S = null, tab = 'inscripcion', rondaOrg = null, rondaRes = null, mover = null;
const eleccion = new Map(); // encuentro → participantes elegidos, en orden
const corrigiendo = new Set();
const ESTADO = { inscrito: 'Inscrito', compitiendo: 'Compitiendo', clasificado: 'Clasificado', eliminado: 'Eliminado', finalista: 'Finalista', campeon: 'Campeón', segundo: 'Segundo puesto', tercero: 'Tercer puesto' };

// ---------- Comunicación ----------
let tToast;
function toast(msg, bien) {
  const t = $('toast');
  t.textContent = msg; t.className = bien ? 'bien' : ''; t.hidden = false;
  clearTimeout(tToast); tToast = setTimeout(() => (t.hidden = true), 4500);
}
/** Ejecuta una acción. Si borraría resultados posteriores, pide confirmación. */
async function accion(tipo, datos = {}) {
  try {
    const r = await fetch('/api/accion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo, ...datos }) });
    if (r.ok) { refrescar(); return true; }
    const e = await r.json();
    if (r.status === 401) return pedirClave();
    if (e.codigo === 'CASCADA') {
      if (await dialogo({ titulo: 'Se borrarán resultados', html: `<p>${esc(e.error)}</p>`, ok: 'Borrar y continuar', peligro: true })) return accion(tipo, { ...datos, cascada: true, forzar: true });
      return false;
    }
    toast(e.error);
  } catch { toast('No hay conexión con el sistema. Revisa si el cambio quedó antes de repetirlo.'); }
  return false;
}
function pedirClave() { document.body.classList.add('sinclave'); $('entrar').hidden = false; $('entrar').clave.focus(); return false; }
$('entrar').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const r = await fetch('/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: f.clave.value }) });
    if (!r.ok) { f.clave.select(); return toast((await r.json()).error); }
    f.reset(); f.hidden = true; document.body.classList.remove('sinclave'); cargarInfo();
  } catch { toast('No hay conexión a internet.'); }
};
function dialogo({ titulo, html, ok, peligro }) {
  const d = $('dlg'), f = d.firstElementChild;
  f.innerHTML = `<h2>${esc(titulo)}</h2>${html}<div class="fin"><button value="" formnovalidate>Cancelar</button><button value="ok" class="${peligro ? 'peligro' : 'oro'}">${esc(ok)}</button></div>`;
  // Enter confirma en vez de activar «Cancelar»
  f.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); f.requestSubmit(f.querySelector('[value=ok]')); } };
  d.returnValue = '';
  d.showModal();
  return new Promise((res) => d.addEventListener('close', () => res(d.returnValue === 'ok' ? Object.fromEntries(new FormData(f)) : null), { once: true }));
}

// ---------- Reglas ----------
const opcionesG = (v) => `<option value="0">Automático</option>${Array.from({ length: 11 }, (_, i) => i + 2).map((n) => `<option ${n === v ? 'selected' : ''}>${n}</option>`).join('')}`;
const opcionesPasan = (v) => `<option value="0">Automático</option>${opcionesQ(v, 6)}`;
const opcionesQ = (v, max = 6) => Array.from({ length: max }, (_, i) => i + 1).map((n) => `<option ${n === v ? 'selected' : ''}>${n}</option>`).join('');

// ---------- Vistas ----------
function pintarInscripcion() {
  const b = $('buscar').value.trim().toLowerCase(), ps = S.participantes;
  $('n-inscritos').textContent = `${ps.length} ${ps.length === 1 ? 'inscrito' : 'inscritos'}`;
  const vis = ps.filter((p) => !b || nombre(p).toLowerCase().includes(b) || String(p.numero) === b).reverse();
  $('lista').innerHTML = vis.map((p) => `<div class="persona ${p.estado}"><b>${p.numero}</b><span>${esc(nombre(p))}<small>${ESTADO[p.estado]}</small></span>
    <button class="mini" data-editar="${p.id}">Editar</button><button class="mini" data-eliminar="${p.id}">Eliminar</button></div>`).join('')
    || `<p class="vacio-msg">${ps.length ? 'Nadie coincide con la búsqueda.' : 'Escribe el nombre y apellido de la primera persona y presiona Enter.'}</p>`;
}

function pintarPlan() {
  const g = +$('g').value, q = +$('q').value, n = S.participantes.length, b = $('b-organizar');
  b.disabled = true;
  if (n < 2) return ($('plan').innerHTML = '<p class="vacio-msg">Inscribe al menos 2 participantes para ver cómo queda el torneo.</p>');
  if (g && q >= g) return ($('plan').innerHTML = '<p class="vacio-msg">Los clasificados deben ser menos que los jugadores por bolirana.</p>');
  const plan = planTournament(n, g, q);
  if (!cumpleEtapas(n, plan.length, plan.at(-1).players)) return ($('plan').innerHTML = '<p class="vacio-msg">Con esa configuración no quedan 4 en la final. Cambia cuántos pasan o déjalo en automático.</p>');
  b.disabled = false;
  $('plan').innerHTML = `<p class="ayuda">Con ${n} inscritos queda así:${n < 8 ? ' (con menos de 8 personas hay menos rondas)' : ''}</p>` + plan.map((r) => {
    const max = Math.max(...r.sizes), min = Math.min(...r.sizes), m = r.sizes.length, t = Math.ceil(m / 8);
    return `<div class="paso"><b>${r.name}</b><span>${r.players} jugadores. ${m} ${m === 1 ? 'bolirana' : 'boliranas'} de ${min === max ? max : `${min} o ${max}`}${t > 1 ? `, en ${t} tandas` : ''}${m > 1 ? `. ${r.q === 1 ? 'Pasa 1' : `Pasan ${r.q}`} de cada una` : ''}.</span></div>`;
  }).join('');
}

const selectorRondas = (sel, attr) => `<div class="rondas">${S.rondas.map((r) => `<button data-${attr}="${r.idx}" class="${r.idx === sel ? 'on' : ''}">${esc(r.nombre)}</button>`).join('')}</div>`;
const chapa = (m) => ({ terminado: 'Terminado' })[m.estado] ?? (listo(m) ? 'En juego' : 'En espera');

function pintarOrganizar() {
  const org = S.torneo.estado !== 'inscripcion';
  $('org-config').hidden = org; $('org-edicion').hidden = !org;
  if (!org) return pintarPlan();
  if (rondaOrg == null || !S.rondas[rondaOrg]) rondaOrg = 0;
  const r = S.rondas[rondaOrg], ps = jugadores(S);
  const cards = r.encuentros.map((m) => {
    const fijo = m.estado === 'terminado', n = m.puestos.length;
    return `<div class="enc ${m.estado}" data-enc="${m.id}"><div class="cab"><h3>${esc(tituloEncuentro(m))}</h3><span class="chapa">${chapa(m)}</span></div>
      <div class="ops"><label>Bolirana <select data-cfg="bolirana" ${fijo ? 'disabled' : ''}>${opcionesQ(m.bolirana, 8)}</select></label>
      <label>Tanda <select data-cfg="tanda" ${fijo ? 'disabled' : ''}>${opcionesQ(m.tanda, Math.max(6, m.tanda))}</select></label>
      ${m.tipo === 'normal' && n > 1 ? `<label>Clasifican <select data-cfg="q" ${fijo ? 'disabled' : ''}>${opcionesQ(m.q, n - 1)}</select></label>` : ''}</div>
      ${m.puestos.map((q) => { const p = ps.get(q.pid); return `<div role="button" tabindex="${fijo ? -1 : 0}" aria-disabled="${fijo}" class="jug ${p ? '' : 'hueco'} ${mover === q.id ? 'sel' : ''} ${q.resultado === 'E' ? 'fuera' : ''}" data-puesto="${q.id}" draggable="${!fijo}">${p ? `<b>${p.numero}</b>` : ''}<span>${esc(p ? nombre(p) : origen(S, q))}</span></div>`; }).join('')}
      <div class="pie">${mover && !fijo && m.tipo !== 'tercero' && !m.puestos.some((q) => q.id === mover) ? `<button data-aqui="${m.id}" class="oro">Mover aquí</button>` : ''}${n ? '' : `<button data-quitar="${m.id}">Quitar encuentro vacío</button>`}</div></div>`;
  }).join('');
  $('org-edicion').innerHTML = `${selectorRondas(rondaOrg, 'org')}
    <p class="ayuda">Para intercambiar dos jugadores, toca uno y luego el otro. Para pasarlo a otra bolirana, tócalo y luego «Mover aquí».</p>
    <div class="barra" style="justify-content:flex-start"><button data-reorg="${r.id}">Reorganizar ${r.idx ? 'esta ronda' : 'y volver a sortear'}</button><button data-masenc="${r.id}">Agregar encuentro</button><button data-reabrir class="peligro">Volver a inscripciones</button></div>
    <div class="tarjetas">${cards}</div>`;
}

function pintarResultados() {
  const el = $('tab-resultados');
  if (!S.rondas.length) return (el.innerHTML = '<p class="vacio-msg">Primero organiza el torneo en la pestaña Organizar.</p>');
  if (rondaRes == null || !S.rondas[rondaRes]) rondaRes = S.rondas.find((r) => r.encuentros.some((m) => m.puestos.length && m.estado !== 'terminado'))?.idx ?? S.rondas.length - 1;
  const r = S.rondas[rondaRes], ps = jugadores(S);
  const cards = r.encuentros.filter((m) => m.puestos.length).sort((a, b) => a.tanda - b.tanda || a.bolirana - b.bolirana).map((m) => {
    const abierto = m.estado !== 'terminado' || corrigiendo.has(m.id), ok = listo(m), final = m.tipo === 'final';
    const sel = eleccion.get(m.id) ?? [];
    const guia = !ok ? 'Esperando clasificados de la ronda anterior' : final ? 'Toca en orden: primero, segundo' + (m.q > 2 ? ' y tercero' : '') : m.tipo === 'tercero' ? 'Toca a quien gana el tercer puesto' : `Toca ${m.q === 1 ? 'el' : `los ${m.q}`} que ${m.q === 1 ? 'clasifica' : 'clasifican'}`;
    return `<div class="enc ${m.estado}" data-enc="${m.id}"><div class="cab"><h3>${m.tipo === 'normal' ? '' : `${tituloEncuentro(m)}, `}Bolirana ${m.bolirana}</h3><span class="chapa">${hayTandas(r) ? `Tanda ${m.tanda} · ` : ''}${chapa(m)}</span></div>
      ${abierto ? `<p class="chapa">${guia}</p>` : ''}
      ${m.puestos.map((q) => {
        const p = ps.get(q.pid), i = sel.indexOf(q.pid);
        if (!p) return `<div class="jug hueco"><span>${esc(origen(S, q))}</span></div>`;
        const cls = abierto ? (i >= 0 ? 'sel' : '') : q.resultado === 'C' ? 'pasa' : 'fuera', l = lugarPodio(m, q);
        const marca = abierto ? (i < 0 ? '' : final ? `${i + 1}º` : '✔') : l ? `${l}º` : q.resultado === 'C' ? '✔' : '';
        return `<button class="jug ${cls}" data-elegir="${p.id}" aria-pressed="${i >= 0}" ${abierto && ok ? '' : 'disabled'}><b>${p.numero}</b><span>${esc(nombre(p))}</span><i>${marca}</i></button>`;
      }).join('')}
      <div class="pie">${abierto ? `${m.estado === 'terminado' ? '<button data-cancelar>Cancelar</button>' : ''}
        <button class="oro" data-confirmar ${sel.length === m.q && ok ? '' : 'disabled'}>Confirmar ${sel.length}/${m.q}</button>` : '<button data-corregir>Corregir resultado</button><button data-deshacer>Deshacer</button>'}</div></div>`;
  }).join('');
  el.innerHTML = `${selectorRondas(rondaRes, 'res')}<div class="tarjetas">${cards}</div>`;
}

let info = { historial: [] };
function pintarTorneos() {
  $('historial').innerHTML = info.historial.map((t) => `<div class="hist"><b>${esc(t.nombre)}</b><small>${esc(t.fecha.slice(0, 16))} · ${t.inscritos} inscritos · ${t.podio.length ? t.podio.map((p) => `${p.posicion}º ${esc(p.nombre)}`).join(', ') : 'Sin ganadores todavía'}</small></div>`).join('');
}
async function cargarInfo() {
  try {
    const r = await fetch('/api/info');
    if (r.status === 401) return pedirClave();
    info = await r.json();
    entrarEnVivo();
  } catch { if (!conectado) setTimeout(cargarInfo, 2000); return; }
  if (tab === 'torneos') pintarTorneos();
}

function pintar() {
  if (!S) return;
  const n = S.participantes.length, { estado } = S.torneo;
  $('titulo').textContent = S.torneo.nombre;
  $('resumen').textContent = `${n} ${n === 1 ? 'inscrito' : 'inscritos'} · ${{ inscripcion: 'Inscripciones abiertas', en_curso: 'Torneo en curso', finalizado: 'Torneo finalizado' }[estado]}`;
  document.querySelectorAll('nav [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== `tab-${tab}`));
  if (tab === 'inscripcion') pintarInscripcion();
  if (tab === 'organizar') pintarOrganizar();
  if (tab === 'resultados') pintarResultados();
  if (tab === 'torneos') pintarTorneos();
}
function irA(t) {
  tab = t; mover = null; rondaRes = null;
  if (t === 'torneos') $('f-renombrar').nombre.value = S.torneo.nombre;
  pintar();
  if (t === 'torneos') cargarInfo();
  if (t === 'inscripcion') $('f-inscribir').nombre.focus();
}

// ---------- Eventos ----------
document.querySelector('nav').onclick = (e) => { const t = e.target.closest('[data-tab]'); if (t && S) irA(t.dataset.tab); };
$('buscar').oninput = pintarInscripcion;
$('f-inscribir').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target, b = f.querySelector('button');
  if (b.disabled) return;
  b.disabled = true;
  if (await accion('participante.agregar', { nombre: f.nombre.value, apellido: f.apellido.value })) { f.reset(); f.nombre.focus(); }
  b.disabled = false;
};
$('lista').onclick = async (e) => {
  const { editar, eliminar } = e.target.dataset, p = S.participantes.find((x) => x.id === +(editar ?? eliminar));
  if (!p) return;
  if (editar) {
    const d = await dialogo({ titulo: `Editar participante ${p.numero}`, ok: 'Guardar', html: `<label>Nombre <input name="nombre" maxlength="40" value="${esc(p.nombre)}" required></label><label>Apellido <input name="apellido" maxlength="40" value="${esc(p.apellido)}" required></label>` });
    if (d) accion('participante.editar', { id: p.id, ...d });
  } else if (await dialogo({ titulo: 'Eliminar participante', html: `<p>Se eliminará a ${esc(nombre(p))} del torneo.</p>`, ok: 'Eliminar', peligro: true })) accion('participante.eliminar', { id: p.id });
};
$('g').innerHTML = opcionesG(0); $('q').innerHTML = opcionesPasan(0);
$('g').onchange = $('q').onchange = pintarPlan;
$('b-organizar').onclick = async () => { if (await accion('torneo.organizar', { g: +$('g').value, q: +$('q').value })) { rondaOrg = 0; toast('Torneo organizado.', true); } };

const org = $('org-edicion');
const soltar = async (id, destino) => {
  const p = destino.closest('[data-puesto]'), c = destino.closest('[data-enc]');
  mover = null;
  if (p && +p.dataset.puesto !== id) await accion('puesto.intercambiar', { a: id, b: +p.dataset.puesto });
  else if (!p && c) await accion('puesto.mover', { puesto: id, encuentro: +c.dataset.enc });
  pintarOrganizar();
};
org.onkeydown = (e) => { if (['Enter', ' '].includes(e.key) && e.target.matches('.jug')) { e.preventDefault(); e.target.click(); } };
org.onclick = async (e) => {
  const b = e.target.closest('button, .jug'); if (!b || b.ariaDisabled === 'true') return;
  const d = b.dataset;
  if (d.org) { rondaOrg = +d.org; mover = null; return pintar(); }
  if (d.puesto) { if (mover && mover !== +d.puesto) return soltar(mover, b); mover = mover ? null : +d.puesto; return pintar(); }
  if (d.aqui) { const id = mover; mover = null; await accion('puesto.mover', { puesto: id, encuentro: +d.aqui }); return pintar(); }
  if (d.quitar) return accion('encuentro.quitar', { id: +d.quitar });
  if (d.masenc) return accion('encuentro.agregar', { ronda: +d.masenc });
  if (d.reabrir !== undefined) {
    if (await dialogo({ titulo: 'Volver a inscripciones', html: '<p>Se borrarán los enfrentamientos actuales. Los participantes inscritos se conservan.</p>', ok: 'Borrar enfrentamientos', peligro: true })) accion('torneo.reabrir');
    return;
  }
  if (d.reorg) {
    const r = S.rondas.find((x) => x.id === +d.reorg);
    const v = await dialogo({ titulo: `Reorganizar ${r.nombre}`, ok: 'Reorganizar', html: `<p>Se rehacen los enfrentamientos de esta ronda y las siguientes. La final sigue siendo de 4 jugadores.</p>
      <label>Jugadores por bolirana <select name="g">${opcionesG(r.g)}</select></label><label>Pasan por bolirana <select name="q">${opcionesPasan(r.q)}</select></label><label class="check"><input type="checkbox" name="sortear" ${r.idx ? '' : 'checked'}> Sortear al azar</label>` });
    if (v && (await accion('ronda.reorganizar', { ronda: r.id, g: +v.g, q: +v.q, sortear: !!v.sortear }))) toast('Ronda reorganizada.', true);
  }
};
org.onchange = async (e) => {
  const { cfg } = e.target.dataset;
  if (cfg && !(await accion('encuentro.configurar', { id: +e.target.closest('[data-enc]').dataset.enc, [cfg]: +e.target.value }))) pintar();
};
let arrastra = null;
org.ondragstart = (e) => { const p = e.target.closest('[data-puesto]'); if (p) { arrastra = +p.dataset.puesto; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; } };
org.ondragover = (e) => {
  const c = arrastra && e.target.closest('[data-enc]');
  org.querySelectorAll('.sobre').forEach((x) => x !== c && x.classList.remove('sobre'));
  if (c) { e.preventDefault(); c.classList.add('sobre'); }
};
org.ondragend = () => { arrastra = null; org.querySelectorAll('.sobre').forEach((x) => x.classList.remove('sobre')); };
org.ondrop = (e) => { e.preventDefault(); if (arrastra) soltar(arrastra, e.target); arrastra = null; };

$('tab-resultados').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.res) { rondaRes = +d.res; return pintar(); }
  const id = +b.closest('[data-enc]').dataset.enc, m = S.rondas.flatMap((r) => r.encuentros).find((x) => x.id === id);
  let sel = eleccion.get(id) ?? [];
  if (d.elegir) {
    const p = +d.elegir;
    if (sel.includes(p)) sel = sel.filter((x) => x !== p);
    else if (sel.length < m.q) sel = [...sel, p];
    else if (m.q === 1) sel = [p];
    else return toast(`Ya elegiste ${m.q}. Quita uno para cambiarlo.`);
    // En una final de dos, el otro jugador es automáticamente el segundo
    if (m.tipo === 'final' && m.puestos.length === 2 && sel.length === 1 && !(eleccion.get(id)?.length)) sel.push(m.puestos.find((q) => q.pid !== p).pid);
    eleccion.set(id, sel);
    return pintar();
  }
  if (d.corregir !== undefined) { corrigiendo.add(id); eleccion.set(id, m.puestos.filter((q) => q.resultado === 'C').sort((x, y) => x.lugar - y.lugar).map((q) => q.pid)); return pintar(); }
  if (d.cancelar !== undefined) { corrigiendo.delete(id); eleccion.delete(id); return pintar(); }
  if (d.deshacer !== undefined) {
    if (await dialogo({ titulo: 'Deshacer resultado', html: '<p>El encuentro volverá a quedar sin clasificados.</p>', ok: 'Deshacer', peligro: true })) accion('encuentro.deshacer', { id });
    return;
  }
  if (d.confirmar !== undefined) {
    b.disabled = true;
    if (await accion('encuentro.resultado', { id, clasificados: sel })) { corrigiendo.delete(id); eleccion.delete(id); toast('Resultado guardado.', true); avanzar(); }
    pintar();
  }
};
// Al cerrar la última bolirana de la ronda, abre la siguiente
function avanzar() {
  const r = S.rondas[rondaRes];
  if (r?.encuentros.every((m) => !m.puestos.length || m.estado === 'terminado') && S.torneo.estado !== 'finalizado') rondaRes = null;
}
$('f-renombrar').onsubmit = async (e) => { e.preventDefault(); if (await accion('torneo.renombrar', { nombre: e.target.nombre.value })) toast('Nombre guardado.', true); };
$('f-nuevo').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  if (!(await dialogo({ titulo: 'Crear torneo nuevo', html: '<p>El torneo actual se cierra y queda guardado en el historial. No podrás seguir editándolo.</p>', ok: 'Crear torneo' }))) return;
  if (await accion('torneo.nuevo', { nombre: f.nombre.value })) { f.reset(); irA('inscripcion'); }
};

let conectado = false;
function entrarEnVivo() {
  if (conectado) return;
  conectado = true;
  conectar((s) => {
  // Descarta selecciones que ya no corresponden al encuentro
  const vivos = new Map(s.rondas.flatMap((r) => r.encuentros).map((m) => [m.id, m]));
  for (const [id, sel] of eleccion) { const m = vivos.get(id); if (!m || sel.length > m.q || !sel.every((p) => m.puestos.some((q) => q.pid === p))) { eleccion.delete(id); corrigiendo.delete(id); } }
  const cambioTorneo = S?.torneo.id !== s.torneo.id;
  S = s;
  if (cambioTorneo) { eleccion.clear(); corrigiendo.clear(); rondaOrg = rondaRes = null; $('g').value = $('q').value = 0; }
  if (tab === 'torneos') cargarInfo();
  pintar();
}, (ok) => ($('sinred').hidden = ok));
}
cargarInfo();
