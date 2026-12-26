// Imita las funciones de supabase.sql en memoria, para probar sin tocar la base real.
import http from 'node:http';
export function supabaseFalso(secreto) {
  const f = { v: 1, torneos: new Map(), intentos: new Map(), caido: false, demora: 0 };
  const rpc = {
    cargar: ({ v }) => (v === f.v ? { v: f.v } : { v: f.v, torneos: [...f.torneos.values()].map(({ equipo, respaldo }) => ({ equipo, respaldo })) }),
    aplicar: ({ v, t }) => { if (v !== f.v) return null; f.torneos.set(t.id, t); return ++f.v; },
    intento: ({ quien, bien }) => { const n = f.intentos.get(quien) ?? 0; if (n >= 5) return false; f.intentos.set(quien, bien ? 0 : n + 1); return true; },
  };
  const srv = http.createServer(async (req, res) => {
    let s = ''; req.setEncoding('utf8'); for await (const c of req) s += c;
    const b = JSON.parse(s);
    if (f.demora) await new Promise((r) => setTimeout(r, Math.random() * f.demora));
    const ok = !f.caido && b.secreto === secreto;
    res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? rpc[req.url.split('/').pop()](b) : { message: 'No autorizado' }));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ f, url: `http://127.0.0.1:${srv.address().port}`, cerrar: () => { srv.closeAllConnections(); srv.close(); } })));
}
