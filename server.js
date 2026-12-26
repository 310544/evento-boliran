// Servidor para usar el sistema en este computador. En internet lo atiende Vercel con el mismo src/app.js.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { createApp } from './src/app.js';

const ROOT = import.meta.dirname, PUBLIC = resolve(ROOT, 'public');
try { process.loadEnvFile(join(ROOT, '.env')); } catch { /* se usan las variables del sistema */ }
const PORT = Number(process.env.PORT) || 3000;
const atender = createApp(process.env);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ttf': 'font/ttf' };

const server = http.createServer(async (req, res) => {
  let ruta;
  try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, ''); } catch { res.writeHead(400); return res.end(); }
  if (ruta === '') return atender(req, res, 'inicio');
  if (ruta.startsWith('/api/')) return atender(req, res, ruta.slice(5));
  const file = resolve(PUBLIC, `.${ruta}${extname(ruta) ? '' : '/index.html'}`);
  try {
    if (!file.startsWith(PUBLIC + sep)) throw 0;
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch { res.writeHead(404); res.end('No existe'); }
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `\n  El puerto ${PORT} ya está en uso. Probablemente el torneo ya está abierto: http://localhost:${PORT}\n`
    : e);
  process.exit(1);
});
server.listen(PORT, () => console.log(`\n  EL MAYOR DE LAS RANAS - Torneo de Bolirana\n
  Pantalla: http://localhost:${PORT}
  Control:  http://localhost:${PORT}/control   Clave: ${process.env.CLAVE ?? 'falta CLAVE en .env'}\n
  Para cerrar: Ctrl + C\n`));
