# Torneo de Bolirana - El Mayor de las Ranas

Un solo enlace: en el computador abre la pantalla de los televisores y en el celular abre el control, que pide la clave una vez. Funciona con cualquier internet, no hace falta el mismo wifi.

## Usar

1. **Inscribir**: nombre y apellido. El número se asigna solo y la persona aparece en la pantalla.
2. **Organizar**: elige cuántos juegan y cuántos pasan por bolirana, o déjalo en Automático. Muestra cómo queda antes de sortear.
3. **Resultados**: toca a los que pasan y confirma. La pantalla los resalta y, al terminar la ronda, muestra la siguiente.
4. **Torneo**: cambiar el nombre, empezar uno nuevo y ver el historial.

Desde 8 inscritos hay primera ronda, segunda ronda (si después de la primera quedan muchos), semifinal en 2 boliranas y final de 4 jugadores. Con más de 56 personas, aproximadamente, la primera ronda se juega en tandas.

## Configurar

1. En Supabase, abre **SQL Editor**, pega todo `supabase.sql` y presiona **Run**.
2. Variables que necesita (en Vercel: Settings > Environment Variables; en el computador: archivo `.env`):

| Variable | Qué es |
| --- | --- |
| `SUPABASE_URL` | Dirección del proyecto de Supabase |
| `SUPABASE_KEY` | Clave pública (`sb_publishable_...`) |
| `NUBE_SECRETO` | Secreto del sistema. Su huella SHA-256 está en `supabase.sql` |
| `CLAVE` | Clave que se escribe en el celular |

`.env` nunca se sube al repositorio. Al cambiar `CLAVE`, todos los celulares deben entrar de nuevo.

## Desarrollo

```powershell
npm run dev
```

Abre http://localhost:3000. Usa **la misma base** que la versión publicada. No hay dependencias que instalar; requiere Node 22.13 o superior.

- `src/app.js`: rutas, clave y guardado. `src/torneo.js`: reglas. `src/nube.js`: Supabase.
- `api/[ruta].js`: entrada en Vercel. `server.js`: servidor para el computador.
- `public/shared/plan.js`: cálculo de rondas. `public/pantalla` y `public/control`: las dos vistas.
- `npm test`: pruebas (no tocan la base real).
