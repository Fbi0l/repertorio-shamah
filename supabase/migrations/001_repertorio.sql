-- Repertório do ministério: músicas, louvores/missões e histórico de alterações.
-- Acesso livre (sem login): qualquer pessoa com o link vê, cadastra e edita.
-- Proteções: ninguém apaga de verdade pelo app (só "lixeira"), toda alteração
-- guarda a versão anterior em `historico`, e os campos têm limite de tamanho.

create table if not exists public.musicas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (char_length(btrim(titulo)) between 1 and 200),
  artista text check (char_length(artista) <= 200),
  tom text check (char_length(tom) <= 12),
  bpm int check (bpm between 20 and 300),
  temas text[] not null default '{}' check (cardinality(temas) <= 20),
  cifra text not null default '' check (char_length(cifra) <= 50000),
  link text check (link is null or (char_length(link) <= 500 and link ~* '^https?://')),
  excluida boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.louvores (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(btrim(nome)) between 1 and 200),
  tipo text not null default 'louvor' check (tipo in ('louvor', 'missao')),
  data date,
  local text check (char_length(local) <= 200),
  observacoes text check (char_length(observacoes) <= 5000),
  -- Sequência de músicas: [{ "musica_id": "...", "tom": "A" }]
  itens jsonb not null default '[]' check (jsonb_typeof(itens) = 'array' and jsonb_array_length(itens) <= 60),
  excluido boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists louvores_data_idx on public.louvores (data desc);

create table if not exists public.historico (
  id bigint generated always as identity primary key,
  tabela text not null,
  registro_id uuid not null,
  operacao text not null,
  dados_antigos jsonb not null,
  criado_em timestamptz not null default now()
);

create index if not exists historico_registro_idx on public.historico (registro_id, criado_em desc);

-- atualizado_em sempre definido pelo banco (usado para detectar edição simultânea).
create or replace function public.definir_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  new.criado_em := old.criado_em; -- não deixa mudar a data de criação
  return new;
end;
$$;

-- Guarda a versão anterior antes de cada alteração.
create or replace function public.registrar_historico()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.historico (tabela, registro_id, operacao, dados_antigos)
  values (tg_table_name, old.id, tg_op, to_jsonb(old));
  return null;
end;
$$;

revoke execute on function public.registrar_historico() from public, anon, authenticated;

drop trigger if exists musicas_atualizado on public.musicas;
create trigger musicas_atualizado before update on public.musicas
  for each row execute function public.definir_atualizado_em();
drop trigger if exists louvores_atualizado on public.louvores;
create trigger louvores_atualizado before update on public.louvores
  for each row execute function public.definir_atualizado_em();

drop trigger if exists musicas_historico on public.musicas;
create trigger musicas_historico after update or delete on public.musicas
  for each row execute function public.registrar_historico();
drop trigger if exists louvores_historico on public.louvores;
create trigger louvores_historico after update or delete on public.louvores
  for each row execute function public.registrar_historico();

-- RLS: leitura, cadastro e edição livres; nada de apagar; histórico só pelo painel do Supabase.
alter table public.musicas enable row level security;
alter table public.louvores enable row level security;
alter table public.historico enable row level security;

-- Permissões explícitas (o projeto pode ter a liberação automática de tabelas desligada).
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.musicas, public.louvores to anon, authenticated;
revoke delete, truncate on public.musicas, public.louvores from anon, authenticated;
revoke all on public.historico from anon, authenticated;

drop policy if exists "musicas: todos leem" on public.musicas;
create policy "musicas: todos leem" on public.musicas for select to anon, authenticated using (true);
drop policy if exists "musicas: todos cadastram" on public.musicas;
create policy "musicas: todos cadastram" on public.musicas for insert to anon, authenticated with check (excluida = false);
drop policy if exists "musicas: todos editam" on public.musicas;
create policy "musicas: todos editam" on public.musicas for update to anon, authenticated using (true) with check (true);

drop policy if exists "louvores: todos leem" on public.louvores;
create policy "louvores: todos leem" on public.louvores for select to anon, authenticated using (true);
drop policy if exists "louvores: todos cadastram" on public.louvores;
create policy "louvores: todos cadastram" on public.louvores for insert to anon, authenticated with check (excluido = false);
drop policy if exists "louvores: todos editam" on public.louvores;
create policy "louvores: todos editam" on public.louvores for update to anon, authenticated using (true) with check (true);
