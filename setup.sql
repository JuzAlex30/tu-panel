-- Tu Panel · base de datos. Pégalo entero en Supabase > SQL Editor > Run.
-- Una sola tabla: cada documento del panel (hábitos, tareas, log...) es una fila JSON.

create table if not exists public.app_docs (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  path       text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, path)
);

alter table public.app_docs enable row level security;

drop policy if exists "solo mis documentos" on public.app_docs;
create policy "solo mis documentos" on public.app_docs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- updated_at siempre lo pone el servidor (así la sincronización entre dispositivos es fiable)
create or replace function public.app_docs_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists app_docs_touch on public.app_docs;
create trigger app_docs_touch before insert or update on public.app_docs
  for each row execute function public.app_docs_touch();

-- Nadie sin sesión toca nada
revoke all on public.app_docs from anon;
grant select, insert, update, delete on public.app_docs to authenticated;
