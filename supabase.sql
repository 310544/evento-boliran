-- Ejecutar UNA vez en Supabase: SQL Editor > New query > pegar todo > Run.
-- Se puede repetir sin perder datos.

create table if not exists public.torneos (
  id text primary key,
  equipo text not null,
  nombre text not null,
  estado text not null,
  creado text,
  actualizado timestamptz not null default now(),
  respaldo jsonb not null
);

create table if not exists public.participantes (
  torneo_id text not null references public.torneos(id) on delete cascade,
  numero int not null,
  nombre text not null,
  apellido text not null,
  estado text not null,
  puesto int,
  primary key (torneo_id, numero)
);

-- Una sola fila: la versión sube con cada cambio, para que dos personas no se pisen.
create table if not exists public.sistema (
  id int primary key default 1 check (id = 1),
  version bigint not null default 1,
  hora timestamptz not null default now(),
  fallos int not null default 0
);
insert into public.sistema (id) values (1) on conflict do nothing;

create table if not exists public.intentos (
  quien text primary key,
  fallos int not null default 0,
  hasta timestamptz not null default now()
);

-- Tablas cerradas: solo se entra por las funciones de abajo, que piden el secreto.
alter table public.torneos enable row level security;
alter table public.participantes enable row level security;
alter table public.sistema enable row level security;
alter table public.intentos enable row level security;
revoke all on public.torneos, public.participantes, public.sistema, public.intentos from anon, authenticated;

drop function if exists public.guardar_torneo(text, jsonb);
drop function if exists public.leer_torneos(text);

create or replace function public.exigir(secreto text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if encode(sha256(convert_to(coalesce(secreto, ''), 'UTF8')), 'hex') <> '566829413387effab387cc0bbc0547c3cf58afba22ad83ab9dab8d414c621320' then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
end $$;

-- Devuelve los torneos, o solo la versión si quien pregunta ya la tiene.
create or replace function public.cargar(secreto text, v bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actual bigint;
begin
  perform public.exigir(secreto);
  select s.version into actual from public.sistema s;
  if actual = v then return jsonb_build_object('v', actual); end if;
  return jsonb_build_object('v', actual, 'torneos', (
    select coalesce(jsonb_agg(jsonb_build_object('equipo', x.equipo, 'respaldo', x.respaldo)), '[]'::jsonb)
    from public.torneos x
    where x.equipo = (select u.equipo from public.torneos u order by u.actualizado desc limit 1)));
end $$;

-- Guarda si nadie cambió nada desde la versión v. Si cambió, devuelve null.
create or replace function public.aplicar(secreto text, v bigint, t jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare actual bigint;
begin
  perform public.exigir(secreto);
  select s.version into actual from public.sistema s for update;
  if actual is distinct from v then return null; end if;
  insert into public.torneos (id, equipo, nombre, estado, creado, respaldo)
  values (t->>'id', t->>'equipo', t->>'nombre', t->>'estado', t->>'creado', t->'respaldo')
  on conflict (id) do update set nombre = excluded.nombre, estado = excluded.estado,
    respaldo = excluded.respaldo, actualizado = now();
  delete from public.participantes where torneo_id = t->>'id';
  insert into public.participantes (torneo_id, numero, nombre, apellido, estado, puesto)
  select t->>'id', p.numero, p.nombre, p.apellido, p.estado, p.puesto
  from jsonb_to_recordset(t->'participantes') as p(numero int, nombre text, apellido text, estado text, puesto int);
  update public.sistema set version = actual + 1 where id = 1;
  return actual + 1;
end $$;

-- Frena a quien intente adivinar la clave. Devuelve false si está bloqueado.
create or replace function public.intento(secreto text, quien text, bien boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare s public.sistema; i public.intentos;
begin
  perform public.exigir(secreto);
  select * into s from public.sistema for update;
  if s.hora < now() - interval '1 hour' then
    update public.sistema set hora = now(), fallos = 0 where id = 1;
    delete from public.intentos where hasta < now();
    s.fallos := 0;
  end if;
  insert into public.intentos (quien) values (intento.quien) on conflict do nothing;
  select * into i from public.intentos x where x.quien = intento.quien;
  if s.fallos >= 60 or i.hasta > now() then return false; end if;
  if bien then
    delete from public.intentos x where x.quien = intento.quien;
  else
    update public.sistema set fallos = s.fallos + 1 where id = 1;
    update public.intentos x set fallos = case when i.fallos >= 4 then 0 else i.fallos + 1 end,
      hasta = case when i.fallos >= 4 then now() + interval '1 minute' else x.hasta end
    where x.quien = intento.quien;
  end if;
  return true;
end $$;

revoke all on function public.exigir(text), public.cargar(text, bigint), public.aplicar(text, bigint, jsonb), public.intento(text, text, boolean) from public, anon, authenticated;
grant execute on function public.cargar(text, bigint), public.aplicar(text, bigint, jsonb), public.intento(text, text, boolean) to anon;

notify pgrst, 'reload schema';
