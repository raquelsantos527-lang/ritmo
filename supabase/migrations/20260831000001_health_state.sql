-- Saúde do Ritmo: armazena o estado de saúde (peso, refeições, metas, chat)
-- como uma única linha (id = 1) cuja coluna `data` guarda o JSONB completo.
-- Espelha a abordagem da aba financeira (ritmo_state).

create table if not exists public.health_state (
  id integer primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.health_state enable row level security;

drop policy if exists "Enable read for anon on health_state" on public.health_state;
create policy "Enable read for anon on health_state"
  on public.health_state for select using (true);

drop policy if exists "Enable insert for anon on health_state" on public.health_state;
create policy "Enable insert for anon on health_state"
  on public.health_state for insert with check (true);

drop policy if exists "Enable update for anon on health_state" on public.health_state;
create policy "Enable update for anon on health_state"
  on public.health_state for update using (true) with check (true);

-- Publica no realtime para sincronizar entre dispositivos.
alter publication supabase_realtime add table public.health_state;
