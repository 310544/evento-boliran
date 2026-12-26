import { createHmac, timingSafeEqual } from 'node:crypto';
import { openDb } from './db.js';
import { createTorneo, TorneoError } from './torneo.js';
import { createNube } from './nube.js';

/**
 * Las rutas /api. El mismo código atiende en Vercel y en el computador.
 * La base vive en Supabase con un número de versión: cada acción se calcula sobre
 * la última versión y sólo se guarda si nadie la cambió mientras tanto.
 */
export function createApp(env) {
  const rpc = createNube({ url: env.SUPABASE_URL, key: env.SUPABASE_KEY, secreto: env.NUBE_SECRETO });
  const clave = env.CLAVE;
  const pase = clave && env.NUBE_SECRETO ? createHmac('sha256', env.NUBE_SECRETO).update(`pase:${clave}`).digest('hex') : null;
  const igual = (a, b) => { const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))]; return x.length === y.length && timingSafeEqual(x, y); };
  const autorizado = (req) => Boolean(pase) && igual(/(?:^|; )pase=([0-9a-f]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '', pase);

  const armar = (copias) => {
    const t = createTorneo(openDb(':memory:'));
    if (copias.length) t.restaurar(copias);
    return t;
  };
  let cache = null; // { v, copias, torneo }: nunca se modifica, se reemplaza
  async function actual() {
    const r = await rpc('cargar', { v: cache?.v ?? null });
    if (r.torneos) {
      const nuevo = { v: r.v, copias: r.torneos, torneo: armar(r.torneos) };
      if (!cache || nuevo.v >= cache.v) cache = nuevo;
      return nuevo;
    }
    return cache;
  }
  async function actuar(tipo, datos) {
    for (let i = 0; i < 5; i++) {
      const { v, copias } = await actual();
      const t = armar(copias);
      t.act(tipo, datos);
      if (await rpc('aplicar', { v, t: t.copia(t.actual()) }) !== null) return;
    }
    throw new TorneoError('Otra persona está haciendo cambios al mismo tiempo. Intenta de nuevo.');
  }

  const json = (res, code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  async function cuerpo(req) {
    let b;
    try {
      b = req.body; // Vercel ya lo entrega leído
      if (b === undefined) {
        let s = '';
        req.setEncoding('utf8');
        for await (const c of req) { s += c; if (s.length > 1e5) throw 0; }
        b = JSON.parse(s);
      }
    } catch { b = null; }
    if (!b || typeof b !== 'object') throw new TorneoError('Petición no válida.');
    return b;
  }

  const rutas = {
    // Un solo enlace: el celular abre el control y el computador la pantalla
    async inicio(req, res) {
      const celular = /Android|iPhone|iPad|iPod|Mobile/i.test(req.headers['user-agent'] ?? '');
      res.writeHead(302, { Location: celular ? '/control' : '/pantalla', 'Cache-Control': 'no-store' });
      res.end();
    },
    async estado(req, res) {
      const { v, torneo } = await actual();
      if (new URL(req.url, 'http://x').searchParams.get('v') === String(v)) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
      json(res, 200, { v, estado: torneo.state() });
    },
    async info(req, res) {
      if (!autorizado(req)) return json(res, 401, { error: 'Escribe la clave para continuar.', codigo: 'CLAVE' });
      json(res, 200, { historial: (await actual()).torneo.historial() });
    },
    async entrar(req, res) {
      const intento = String((await cuerpo(req)).clave ?? '').trim();
      const bien = igual(intento, clave);
      const quien = env.VERCEL ? req.headers['x-real-ip'] ?? 'desconocido' : req.socket.remoteAddress;
      // Cinco claves erradas bloquean ese equipo un minuto; sesenta en una hora cierran la entrada
      if (!await rpc('intento', { quien, bien })) return json(res, 429, { error: 'Demasiados intentos. Espera un minuto.' });
      if (!bien) return json(res, 401, { error: 'Clave incorrecta.' });
      const seguro = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('Set-Cookie', `pase=${pase}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${seguro}`);
      json(res, 200, { ok: true });
    },
    async accion(req, res) {
      if (!autorizado(req)) return json(res, 401, { error: 'Escribe la clave para continuar.', codigo: 'CLAVE' });
      const { tipo, ...datos } = await cuerpo(req);
      await actuar(tipo, datos);
      json(res, 200, { ok: true });
    },
  };
  const conPost = new Set(['entrar', 'accion']);

  return async function atender(req, res, ruta) {
    try {
      if (!Object.hasOwn(rutas, ruta)) return json(res, 404, { error: 'No existe' });
      if (!pase) return json(res, 500, { error: 'Falta configurar la clave del celular (CLAVE) y NUBE_SECRETO.' });
      if (conPost.has(ruta) !== (req.method === 'POST')) return json(res, 405, { error: 'Petición no válida.' });
      const { origin, host } = req.headers;
      if (conPost.has(ruta) && (!req.headers['content-type']?.startsWith('application/json') || (origin && ![`http://${host}`, `https://${host}`].includes(origin))))
        return json(res, 400, { error: 'Petición no válida.' });
      await rutas[ruta](req, res);
    } catch (e) {
      if (e instanceof TorneoError) return json(res, 409, { error: e.message, codigo: e.code });
      console.error(e);
      if (res.headersSent) return res.end();
      json(res, 503, { error: 'No se pudo confirmar con la base de datos. Revisa si el cambio quedó antes de repetirlo.' });
    }
  };
}
