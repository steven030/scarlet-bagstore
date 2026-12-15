-- =====================================================================
--  Scarlet Bag Store — stock por color
--  Ejecútalo UNA vez en Supabase → SQL Editor → Run.
-- =====================================================================

-- 1. Columna con las unidades de cada color, por ejemplo {"Negro": 3, "Camel": 0}
alter table public.productos add column if not exists stock_colores jsonb not null default '{}'::jsonb;

-- 2. El stock nunca puede ser negativo
alter table public.productos drop constraint if exists stock_no_negativo;
alter table public.productos add constraint stock_no_negativo check (stock is null or stock >= 0);

-- 3. La base de datos calcula sola el stock total a partir del stock de cada color
create or replace function public.calcular_stock_total()
returns trigger language plpgsql as $$
declare
  c text; v jsonb; total int := 0; sin_control boolean := false; con_numero int := 0;
begin
  if new.stock_colores is null then new.stock_colores := '{}'::jsonb; end if;
  if new.stock_colores <> '{}'::jsonb and coalesce(array_length(new.colores, 1), 0) > 0 then
    foreach c in array new.colores loop
      v := new.stock_colores -> c;
      if v is null or jsonb_typeof(v) <> 'number' then
        sin_control := true;                               -- ese color no lleva cuenta
      else
        if (v #>> '{}')::numeric < 0 then
          raise exception 'El stock de % no puede ser negativo', c;
        end if;
        total := total + floor((v #>> '{}')::numeric)::int;
        con_numero := con_numero + 1;
      end if;
    end loop;
    if con_numero > 0 then
      new.stock := case when sin_control then null else total end;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists calcular_stock_total on public.productos;
create trigger calcular_stock_total
  before insert or update on public.productos
  for each row execute function public.calcular_stock_total();

-- 4. Avisar a Supabase de los cambios
notify pgrst, 'reload schema';
