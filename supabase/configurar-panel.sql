-- =====================================================================
--  Scarlet Bag Store — permisos para el panel de administración
--  Ejecútalo UNA vez en Supabase → SQL Editor → Run.
--  Antes, cambia TU-CORREO@ejemplo.com por el correo con el que vas a entrar.
-- =====================================================================

-- 1. Quiénes pueden administrar la tienda
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;

drop policy if exists "ver mi propio rol" on public.admins;
create policy "ver mi propio rol" on public.admins
  for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

insert into public.admins (email) values (lower('TU-CORREO@ejemplo.com'))
on conflict do nothing;

-- Función que responde "¿quien está conectada es administradora?"
create or replace function public.es_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

-- 2. Productos: la tienda solo lee los visibles; la administradora puede todo
drop policy if exists "admin lee todo"  on public.productos;
drop policy if exists "admin crea"      on public.productos;
drop policy if exists "admin edita"     on public.productos;
drop policy if exists "admin borra"     on public.productos;
create policy "admin lee todo" on public.productos for select to authenticated using (public.es_admin());
create policy "admin crea"     on public.productos for insert to authenticated with check (public.es_admin());
create policy "admin edita"    on public.productos for update to authenticated using (public.es_admin()) with check (public.es_admin());
create policy "admin borra"    on public.productos for delete to authenticated using (public.es_admin());

-- 2b. Foto de cada color (qué foto se muestra al elegir un color)
alter table public.productos add column if not exists color_fotos jsonb default '{}'::jsonb;

-- 3. Datos de la tienda (WhatsApp, textos, pagos…), editables desde el panel
create table if not exists public.ajustes (
  id          int primary key default 1 check (id = 1),
  datos       jsonb not null default '{}'::jsonb,
  actualizado timestamptz default now()
);
alter table public.ajustes enable row level security;

drop policy if exists "lectura publica de ajustes" on public.ajustes;
drop policy if exists "admin guarda ajustes"       on public.ajustes;
create policy "lectura publica de ajustes" on public.ajustes for select using (true);
create policy "admin guarda ajustes" on public.ajustes for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- 4. Fotos: cualquiera las ve (bucket público); solo la administradora sube o borra
drop policy if exists "admin ve fotos"     on storage.objects;
drop policy if exists "admin sube fotos"   on storage.objects;
drop policy if exists "admin cambia fotos" on storage.objects;
drop policy if exists "admin borra fotos"  on storage.objects;
create policy "admin ve fotos"     on storage.objects for select to authenticated
  using (bucket_id = 'Fotos' and public.es_admin());
create policy "admin sube fotos"   on storage.objects for insert to authenticated
  with check (bucket_id = 'Fotos' and public.es_admin());
create policy "admin cambia fotos" on storage.objects for update to authenticated
  using (bucket_id = 'Fotos' and public.es_admin());
create policy "admin borra fotos"  on storage.objects for delete to authenticated
  using (bucket_id = 'Fotos' and public.es_admin());
