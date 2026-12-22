-- Área Agência do app EXPMND: tabela própria e chave de envio.
-- Só cria coisas novas. Não altera nem lê registros, pontos e fotos.
begin;

-- 1. Conteúdo da Agência (fichas, PDIs planejados, reuniões, decisões)
create table public.agencia (
  owner uuid not null references auth.users(id) on delete cascade,
  tipo text not null check (tipo in ('destino', 'pdi', 'reuniao', 'decisao', 'pacote')),
  id text not null check (length(id) between 1 and 80),
  dados jsonb,
  apagado boolean not null default false,
  atualizado timestamptz not null default clock_timestamp(),
  primary key (owner, tipo, id)
);
create index agencia_atualizado on public.agencia (owner, atualizado);

-- 2. Só quem entra com o login do dono lê. Pelo app, ninguém grava.
alter table public.agencia enable row level security;
revoke all on public.agencia from public, anon, authenticated;
grant select on public.agencia to authenticated;
create policy "dono le agencia" on public.agencia for select to authenticated
  using (owner = auth.uid());

-- 3. Lugar fechado para a chave (guarda só a impressão digital dela)
create schema agencia_privado;
revoke all on schema agencia_privado from public, anon, authenticated;
create table agencia_privado.chaves (
  impressao text primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  ativa boolean not null default true,
  criada timestamptz not null default now()
);
alter table agencia_privado.chaves enable row level security;
revoke all on agencia_privado.chaves from public, anon, authenticated;

-- 4. Única porta de entrada: confere a chave e grava só na tabela agencia
create function public.agencia_enviar(itens jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_chave text := nullif(current_setting('request.headers', true), '')::json ->> 'x-agencia-chave';
  v_dono uuid;
  v_n integer;
begin
  select c.owner into v_dono from agencia_privado.chaves c
   where c.ativa and c.impressao = encode(sha256(convert_to(coalesce(v_chave, ''), 'UTF8')), 'hex');
  if v_dono is null then
    raise exception 'chave invalida' using errcode = '42501';
  end if;
  if itens is null or jsonb_typeof(itens) <> 'array' or jsonb_array_length(itens) > 200 or length(itens::text) > 2000000 then
    raise exception 'envio invalido' using errcode = '22023';
  end if;
  insert into public.agencia as a (owner, tipo, id, dados, apagado, atualizado)
  select v_dono, i ->> 'tipo', i ->> 'id', i -> 'dados', coalesce((i ->> 'apagado')::boolean, false), clock_timestamp()
    from jsonb_array_elements(itens) i
  on conflict (owner, tipo, id) do update
    set dados = excluded.dados, apagado = excluded.apagado, atualizado = excluded.atualizado;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.agencia_enviar(jsonb) from public, anon, authenticated;
grant execute on function public.agencia_enviar(jsonb) to anon;

-- 5. Trava: só continua se existir exatamente uma conta no app
do $$ begin
  if (select count(*) from auth.users) <> 1 then
    raise exception 'Esperava uma conta no app e encontrei %. Nada foi alterado.', (select count(*) from auth.users);
  end if;
end $$;

commit;

-- 6. Cria a chave e mostra uma única vez
with nova as materialized (
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as chave
), guardada as (
  insert into agencia_privado.chaves (impressao, owner)
  select encode(sha256(convert_to(n.chave, 'UTF8')), 'hex'), u.id from nova n cross join auth.users u
)
select chave as "copie_esta_chave" from nova;
