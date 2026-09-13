-- Integração Google Agenda do Ritmo.
--
-- Aplicado com:  npx supabase db query --linked -f supabase/sql/google_calendar.sql
-- (idempotente)
--
-- Só a Edge Function "google-agenda" (service role) acessa estas tabelas.
-- O uid é o do Firebase Auth.

-- Conta Google conectada por usuário (o refresh token dá acesso contínuo à
-- agenda sem pedir login de novo; nunca sai do servidor).
create table if not exists public.google_calendar_links (
  uid           text primary key,
  refresh_token text not null,
  google_email  text not null default '',
  calendar_id   text not null default 'primary',
  connected_at  timestamptz not null default now(),
  last_sync_at  timestamptz
);
alter table public.google_calendar_links enable row level security;

-- "state" do OAuth: liga a volta do Google ao usuário que pediu a conexão.
create table if not exists public.google_oauth_states (
  state      text primary key,
  uid        text not null,
  return_to  text not null,
  created_at timestamptz not null default now()
);
alter table public.google_oauth_states enable row level security;

-- Tarefa do Ritmo ↔ evento criado no Google Agenda.
create table if not exists public.google_event_links (
  uid           text not null,
  task_id       text not null,
  event_id      text,            -- null: evento apagado no Google (não recria enquanto a tarefa não mudar)
  pushed_hash   text not null,   -- título/data/hora/notas da última versão enviada ou recebida
  event_updated text not null default '',
  updated_at    timestamptz not null default now(),
  primary key (uid, task_id)
);
alter table public.google_event_links enable row level security;

revoke all on public.google_calendar_links from anon, authenticated;
revoke all on public.google_oauth_states from anon, authenticated;
revoke all on public.google_event_links from anon, authenticated;
