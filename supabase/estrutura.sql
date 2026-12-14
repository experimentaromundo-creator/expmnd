-- Estrutura do banco do app EXPMND no Supabase.
-- Cada pessoa só vê e altera os próprios dados (Row Level Security).

create table if not exists public.registros (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tabela text not null,           -- viagens, itens, rotas, fotos
  id text not null,
  dados jsonb,
  apagado boolean not null default false,
  atualizado timestamptz not null default clock_timestamp(),
  primary key (owner, tabela, id)
);
create index if not exists registros_atualizado on public.registros (owner, atualizado);

create table if not exists public.pontos (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,               -- viagem_n
  viagem text not null,
  n int not null,
  pontos jsonb not null,          -- [[lon, lat, t, vel, alt, prec], ...]
  atualizado timestamptz not null default clock_timestamp(),
  primary key (owner, id)
);
create index if not exists pontos_viagem on public.pontos (owner, viagem, n);

-- carimbo de atualização sempre do servidor
create or replace function public.carimbar() returns trigger language plpgsql as $$
begin new.atualizado := clock_timestamp(); return new; end $$;
drop trigger if exists carimbar_registros on public.registros;
create trigger carimbar_registros before insert or update on public.registros for each row execute function public.carimbar();
drop trigger if exists carimbar_pontos on public.pontos;
create trigger carimbar_pontos before insert or update on public.pontos for each row execute function public.carimbar();

alter table public.registros enable row level security;
alter table public.pontos enable row level security;
drop policy if exists "dono registros" on public.registros;
create policy "dono registros" on public.registros for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "dono pontos" on public.pontos;
create policy "dono pontos" on public.pontos for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
grant select, insert, update, delete on public.registros, public.pontos to authenticated;

-- Fotos: bucket privado, cada um na sua pasta
insert into storage.buckets (id, name, public) values ('fotos', 'fotos', false) on conflict (id) do nothing;
drop policy if exists "fotos do dono" on storage.objects;
create policy "fotos do dono" on storage.objects for all to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
