import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createTorneo } from '../src/torneo.js';
import { planTournament } from '../public/shared/plan.js';

const nuevo = (n) => {
  const t = createTorneo(openDb(':memory:'));
  for (let i = 1; i <= n; i++) t.act('participante.agregar', { nombre: `N${i}`, apellido: `A${i}` });
  return t;
};
const listos = (s) => s.rondas.flatMap((r) => r.encuentros).filter((m) => m.estado !== 'terminado' && m.puestos.length && m.puestos.every((p) => p.pid));
const elegir = (m) => m.puestos.map((p) => p.pid).sort(() => Math.random() - 0.5).slice(0, m.q);

function revisar(s, n) {
  const r1 = s.rondas[0].encuentros.flatMap((m) => m.puestos.map((p) => p.pid));
  assert.equal(new Set(r1).size, n, 'todos asignados una sola vez');
  assert.equal(r1.length, n);
  for (const r of s.rondas) for (const m of r.encuentros) assert.ok(m.bolirana >= 1 && m.bolirana <= 8);
}
function jugar(t) {
  for (let guard = 0; guard < 2000; guard++) {
    const m = listos(t.state())[0];
    if (!m) break;
    t.act('encuentro.resultado', { id: m.id, clasificados: elegir(m) });
  }
  const s = t.state();
  assert.equal(s.torneo.estado, 'finalizado');
  const pos = s.participantes.map((p) => p.posicion).filter(Boolean).sort();
  assert.deepEqual(pos, [1, 2, 3].slice(0, s.participantes.length), JSON.stringify(s.rondas.map((r) => r.encuentros.map((m) => m.tipo + m.puestos.length + '→' + m.q))));
  assert.ok(s.participantes.every((p) => ['campeon', 'segundo', 'tercero', 'eliminado'].includes(p.estado)));
}

test('siempre terminan en semifinal de 2 boliranas y final de 4, con cualquier cantidad de inscritos', () => {
  for (const n of [...Array(50).keys()].slice(2).concat(64, 65, 100, 131)) {
    const t = nuevo(n);
    t.act('torneo.organizar', { g: 0, q: 0 });
    const s = t.state();
    revisar(s, n);
    if (n >= 8) {
      assert.deepEqual(s.rondas.map((r) => r.nombre), ['Primera ronda', ...(s.rondas.length === 4 ? ['Segunda ronda'] : []), 'Semifinal', 'Final'], `n=${n}`);
      assert.equal(s.rondas.at(-2).encuentros.length, 2);
      assert.equal(s.rondas.at(-1).encuentros[0].puestos.length, 4, `final n=${n}`);
    }
    const plan = planTournament(n, 0, 0);
    assert.deepEqual(s.rondas.map((r) => r.encuentros.filter((m) => m.tipo !== 'tercero').map((m) => m.puestos.length).sort()), plan.map((r) => [...r.sizes].sort()), `plan ${n}`);
    jugar(t);
  }
});

test('reglas elegidas a mano: se respetan o se rechazan, nunca cambian las etapas', () => {
  let ok = 0;
  for (let n = 8; n <= 48; n++) for (const g of [0, 3, 4, 5, 6]) for (const q of [0, 1, 2, 3]) {
    if (g && q >= g) continue;
    const t = nuevo(n);
    try { t.act('torneo.organizar', { g, q }); } catch (e) { assert.equal(e.code, 'INVALIDO'); assert.equal(t.state().rondas.length, 0); continue; }
    ok++;
    assert.ok([3, 4].includes(t.state().rondas.length));
    assert.equal(t.state().rondas.at(-1).encuentros[0].puestos.length, 4);
    if (n % 5 === 0) jugar(t);
  }
  assert.ok(ok > 400, String(ok));
});

test('32: se juntan 1 con 2, 3 con 4, 5 con 6 y 7 con 8, siempre de a 4', () => {
  const t = nuevo(32);
  t.act('torneo.organizar', { g: 0, q: 0 });
  const s = t.state();
  assert.deepEqual(s.rondas.map((r) => r.encuentros.map((m) => m.puestos.length)), [Array(8).fill(4), [4, 4, 4, 4], [4, 4], [4]]);
  const r1 = s.rondas[0].encuentros.map((m) => m.id);
  assert.deepEqual(s.rondas[1].encuentros.map((m) => [...new Set(m.puestos.map((p) => r1.indexOf(p.src) + 1))]), [[1, 2], [3, 4], [5, 6], [7, 8]]);
});

test('4 compiten, 2 clasifican; corregir y deshacer en cascada', () => {
  const t = nuevo(32);
  t.act('torneo.organizar', { g: 4, q: 2 });
  let s = t.state();
  assert.deepEqual(s.rondas.map((r) => r.encuentros.length), [8, 4, 2, 1]);
  const [a, b] = s.rondas[0].encuentros;
  const pids = a.puestos.map((p) => p.pid);
  t.act('encuentro.resultado', { id: a.id, clasificados: pids.slice(0, 2) });
  t.act('encuentro.resultado', { id: b.id, clasificados: b.puestos.slice(0, 2).map((p) => p.pid) });
  s = t.state();
  const est = (id) => s.participantes.find((p) => p.id === id).estado;
  assert.deepEqual(pids.map(est), ['clasificado', 'clasificado', 'eliminado', 'eliminado']);
  const c = s.rondas[1].encuentros[0];
  assert.deepEqual(c.puestos.slice(0, 2).map((p) => p.pid), pids.slice(0, 2));
  t.act('encuentro.resultado', { id: c.id, clasificados: pids.slice(0, 2) });
  assert.throws(() => t.act('encuentro.resultado', { id: a.id, clasificados: pids.slice(2) }), { code: 'CASCADA' });
  t.act('encuentro.resultado', { id: a.id, clasificados: pids.slice(2), cascada: true });
  s = t.state();
  assert.deepEqual(s.rondas[1].encuentros[0].puestos.slice(0, 2).map((p) => p.pid), pids.slice(2));
  assert.equal(s.rondas[1].encuentros[0].estado, 'pendiente');
  assert.throws(() => t.act('encuentro.resultado', { id: b.id, clasificados: [pids[0], pids[1]] }));
  jugar(t);
});

test('cambios manuales al azar nunca pierden ni duplican jugadores', () => {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  for (let k = 0; k < 60; k++) {
    let n = 2 + Math.floor(Math.random() * 40);
    const t = nuevo(n);
    t.act('torneo.organizar', { g: 0, q: 0 });
    let ok = 0;
    for (let i = 0; i < 60; i++) {
      const s = t.state(), r = pick(s.rondas), m = pick(r.encuentros), m2 = pick(r.encuentros);
      const sl = pick(m.puestos), sl2 = pick(m2.puestos);
      const op = pick([
        ['puesto.intercambiar', { a: sl?.id, b: sl2?.id }], ['puesto.mover', { puesto: sl?.id, encuentro: m2.id }],
        ['encuentro.agregar', { ronda: r.id }], ['encuentro.quitar', { id: m.id }],
        ['encuentro.configurar', { id: m.id, q: pick([1, 2, 3]), bolirana: pick([1, 8]) }],
        ['ronda.reorganizar', { ronda: r.id, g: pick([0, 3, 4, 5]), q: pick([0, 1, 2]), sortear: true }],
        ['encuentro.resultado', { id: m.id, clasificados: elegir(m), cascada: true }],
        ['encuentro.deshacer', { id: m.id, cascada: true }],
        ['participante.agregar', { nombre: 'X', apellido: 'Y' }], ['participante.eliminar', { id: pick(s.participantes).id }],
      ]);
      try { t.act(...op); ok++; } catch (e) { if (e.name === 'AssertionError' || !e.code || e.code.startsWith('ERR')) throw e; }
      const z = t.state();
      revisar(z, z.participantes.length);
      z.rondas.slice(1).forEach((rr, j) => { // cada ronda recibe exactamente los clasificados de la anterior
        const want = z.rondas[j].encuentros.filter((x) => x.tipo !== 'tercero').reduce((a, x) => a + x.q, 0);
        assert.equal(rr.encuentros.filter((x) => x.tipo !== 'tercero').flatMap((x) => x.puestos).length, want);
      });
    }
    assert.ok(ok > 5);
    jugar(t);
  }
});

test('nuevo torneo conserva el historial', () => {
  const t = nuevo(5);
  t.act('torneo.organizar', { g: 0, q: 0 });
  jugar(t);
  t.act('torneo.nuevo', { nombre: 'Otro' });
  assert.equal(t.state().participantes.length, 0);
  assert.equal(t.historial()[1].podio.length, 3);
});

test('la numeración vuelve a 1 al borrar a todos y no cambia la de los demás', () => {
  const t = createTorneo(openDb(':memory:'));
  const nums = () => t.state().participantes.map((p) => p.numero);
  const agregar = () => t.act('participante.agregar', { nombre: 'Ana', apellido: 'Gil' });
  const borrar = (n) => t.act('participante.eliminar', { id: t.state().participantes.find((p) => p.numero === n).id });
  for (let i = 0; i < 5; i++) agregar();
  borrar(2); borrar(5); agregar();
  assert.deepEqual(nums(), [1, 3, 4, 5]);
  nums().forEach(borrar);
  agregar(); agregar();
  assert.deepEqual(nums(), [1, 2]);
});
