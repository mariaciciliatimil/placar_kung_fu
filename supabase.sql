create table if not exists public.scoreboards (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.scoreboards enable row level security;

grant select, insert, update on public.scoreboards to anon;

drop policy if exists "placar leitura publica" on public.scoreboards;
create policy "placar leitura publica"
on public.scoreboards
for select
to anon
using (id = 'main');

drop policy if exists "placar criacao publica" on public.scoreboards;
create policy "placar criacao publica"
on public.scoreboards
for insert
to anon
with check (id = 'main');

drop policy if exists "placar atualizacao publica" on public.scoreboards;
create policy "placar atualizacao publica"
on public.scoreboards
for update
to anon
using (id = 'main')
with check (id = 'main');

do $$
begin
  alter publication supabase_realtime add table public.scoreboards;
exception
  when duplicate_object then null;
end $$;
