import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { supabaseFalso } from './falso.js';

test('dos servidores a la vez: clave, bloqueo, cambios simultáneos y recuperación', async () => {
  const nube = await supabaseFalso('s');
  const env = { SUPABASE_URL: nube.url, SUPABASE_KEY: 'k', NUBE_SECRETO: 's', CLAVE: '123456' };
  // Dos copias del programa, como hace Vercel
  const apps = [createApp(env), createApp(env)];
  let turno = 0;
  const srv = http.createServer((req, res) => apps[turno++ % 2](req, res, new URL(req.url, 'http://x').pathname.slice(5)));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const U = `http://127.0.0.1:${srv.address().port}/api/`;
  let cookie = '';
  const post = (r, d, h = {}) => fetch(U + r, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...h }, body: JSON.stringify(d) });
  const estado = async () => (await (await fetch(U + 'estado')).json()).estado;
  try {
    assert.equal((await post('accion', { tipo: 'torneo.nuevo', nombre: 'X' })).status, 401);
    assert.equal((await fetch(U + 'info')).status, 401);
    assert.equal((await post('entrar', { clave: '1' })).status, 401);
    const e = await post('entrar', { clave: '123456' });
    assert.equal(e.status, 200);
    cookie = e.headers.get('set-cookie').split(';')[0];
    assert.equal((await post('accion', {}, { origin: 'http://otro.com' })).status, 400);
    assert.equal((await fetch(U + 'accion')).status, 405);
    assert.equal((await fetch(U + 'constructor')).status, 404);

    nube.f.demora = 8;
    for (let i = 0; i < 8; i++) {
      const rs = await Promise.all([1, 2, 3].map((k) => post('accion', { tipo: 'participante.agregar', nombre: `José ${i}-${k}`, apellido: 'Peña' })));
      assert.ok(rs.every((r) => r.status === 200));
    }
    let s = await estado();
    assert.deepEqual(s.participantes.map((p) => p.numero), Array.from({ length: 24 }, (_, i) => i + 1));
    assert.equal((await post('accion', { tipo: 'torneo.organizar', g: 0, q: 0 })).status, 200);
    for (let n = 0; (s = await estado()).torneo.estado !== 'finalizado'; n++) {
      assert.ok(n < 100);
      const m = s.rondas.flatMap((r) => r.encuentros).find((x) => x.estado !== 'terminado' && x.puestos.length && x.puestos.every((p) => p.pid));
      assert.equal((await post('accion', { tipo: 'encuentro.resultado', id: m.id, clasificados: m.puestos.slice(0, m.q).map((p) => p.pid) })).status, 200);
    }
    assert.equal((await post('accion', { tipo: 'torneo.nuevo', nombre: 'Segundo' })).status, 200);
    const { historial } = await (await fetch(U + 'info', { headers: { cookie } })).json();
    assert.deepEqual(historial.map((h) => [h.nombre, h.podio.length]), [['Segundo', 0], ['Torneo de Bolirrana', 3]]);

    const v = (await (await fetch(U + 'estado')).json()).v;
    assert.equal((await fetch(U + `estado?v=${v}`)).status, 204);
    nube.f.caido = true;
    assert.equal((await post('accion', { tipo: 'torneo.nuevo', nombre: 'Y' })).status, 503);
    nube.f.caido = false;
    assert.equal((await estado()).torneo.nombre, 'Segundo');

    for (let i = 0; i < 5; i++) assert.equal((await post('entrar', { clave: 'no' })).status, 401);
    assert.equal((await post('entrar', { clave: '123456' })).status, 429);
  } finally { srv.closeAllConnections(); srv.close(); nube.cerrar(); }
});
