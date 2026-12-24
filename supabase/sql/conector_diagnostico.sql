-- Registro técnico das chamadas ao conector do Claude (função ritmo-conector).
--
-- Aplicado com:  npx supabase db query --linked -f supabase/sql/conector_diagnostico.sql
-- (idempotente: pode rodar de novo sem problema)
--
-- Serve para descobrir por que o Claude não conecta: guarda só dados técnicos
-- de cada pedido (método, se veio chave e de que jeito, tamanho da chave, se
-- bateu, código da resposta). NUNCA a chave, nem o conteúdo das respostas.
-- Sem políticas de RLS: só a Edge Function (service role) lê e escreve.
-- Guarda no máximo 7 dias.

create table if not exists public.conector_diagnostico (
  id    bigint generated always as identity primary key,
  at    timestamptz not null default now(),
  info  jsonb not null
);
alter table public.conector_diagnostico enable row level security;
revoke all on public.conector_diagnostico from anon, authenticated;

delete from public.conector_diagnostico where at < now() - interval '7 days';
