/** Acceso a la base en Supabase. Sólo se entra por funciones que piden el secreto del sistema. */
export function createNube({ url, key, secreto }) {
  return async function rpc(nombre, datos) {
    if (!url || !key || !secreto) throw new Error('Faltan los datos de Supabase (SUPABASE_URL, SUPABASE_KEY, NUBE_SECRETO).');
    const r = await fetch(`${url}/rest/v1/rpc/${nombre}`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ secreto, ...datos }),
    });
    if (r.ok) return r.json();
    const e = await r.json().catch(() => ({}));
    throw new Error(e.code === 'PGRST202' ? 'Falta ejecutar supabase.sql en Supabase.' : `Supabase: ${e.message || r.status}`);
  };
}
