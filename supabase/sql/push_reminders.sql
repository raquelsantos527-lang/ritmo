-- Lembretes push do Ritmo (funcionam com o app fechado).
--
-- Aplicado com:  npx supabase db query --linked -f supabase/sql/push_reminders.sql
-- (idempotente: pode rodar de novo sem problema)
--
-- Fluxo:
--   app (logado) --x-firebase-token--> função "lembretes-push"
--       guarda a inscrição de push do aparelho e a lista de próximos lembretes
--   pg_cron (a cada minuto) --> função "enviar-lembretes"
--       pega os lembretes vencidos e manda o push para os aparelhos da conta
--
-- As tabelas não têm políticas de RLS: só as Edge Functions (service role)
-- leem e escrevem. O uid é o do Firebase Auth.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  endpoint     text primary key,
  uid          text not null,
  p256dh       text not null,
  auth         text not null,
  user_agent   text not null default '',
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_subscriptions_uid_idx on public.push_subscriptions (uid);
alter table public.push_subscriptions enable row level security;

create table if not exists public.push_reminders (
  id         bigint generated always as identity primary key,
  uid        text not null,
  task_id    text not null,
  title      text not null,
  body       text not null default '',
  fire_at    timestamptz not null,
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists push_reminders_due_idx on public.push_reminders (fire_at) where sent_at is null;
create index if not exists push_reminders_uid_idx on public.push_reminders (uid);
alter table public.push_reminders enable row level security;

-- Troca, de uma vez só (transação), todos os lembretes pendentes da conta pela
-- lista atual enviada pelo app. Lembretes já enviados ficam como histórico
-- (e são limpos depois de 7 dias).
create or replace function public.replace_push_reminders(p_uid text, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer;
begin
  delete from public.push_reminders where uid = p_uid and sent_at is null;
  insert into public.push_reminders (uid, task_id, title, body, fire_at)
  select p_uid,
         left(coalesce(item->>'taskId', ''), 200),
         left(coalesce(item->>'title', 'Lembrete'), 200),
         left(coalesce(item->>'body', ''), 400),
         (item->>'fireAt')::timestamptz
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as item
  where (item->>'fireAt') is not null
    and (item->>'fireAt')::timestamptz > now() - interval '1 minute'
    -- não repete um lembrete que já foi enviado para o mesmo horário
    and not exists (
      select 1 from public.push_reminders s
      where s.uid = p_uid and s.task_id = item->>'taskId'
        and s.fire_at = (item->>'fireAt')::timestamptz and s.sent_at is not null
    )
  limit 500;
  get diagnostics inserted = row_count;
  delete from public.push_reminders where sent_at < now() - interval '7 days';
  return inserted;
end;
$$;

-- Marca como enviados e devolve os lembretes vencidos. "skip locked" impede que
-- duas execuções simultâneas mandem o mesmo lembrete duas vezes. Lembretes
-- atrasados demais (servidor fora do ar, por exemplo) são descartados.
create or replace function public.claim_due_push_reminders()
returns setof public.push_reminders
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Descarta (sem enviar) o que venceu há mais de 6 horas.
  update public.push_reminders set sent_at = now()
   where sent_at is null and fire_at < now() - interval '6 hours';
  return query
  update public.push_reminders r
     set sent_at = now()
   where r.id in (
     select id from public.push_reminders
      where sent_at is null and fire_at <= now()
      order by fire_at
      limit 200
      for update skip locked
   )
  returning r.*;
end;
$$;

-- Segredo que autoriza o agendador (pg_cron) a chamar "enviar-lembretes".
-- É gerado DENTRO do banco e nunca sai dele: o cron lê do Vault e a função
-- confere pelo verify_push_cron_secret().
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'push_cron_secret') then
    perform vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'push_cron_secret');
  end if;
end;
$$;

create or replace function public.verify_push_cron_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'push_cron_secret' and decrypted_secret = p_secret
  );
$$;

-- Só a service role (Edge Functions) pode chamar essas funções.
revoke all on function public.replace_push_reminders(text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_due_push_reminders() from public, anon, authenticated;
revoke all on function public.verify_push_cron_secret(text) from public, anon, authenticated;
grant execute on function public.replace_push_reminders(text, jsonb) to service_role;
grant execute on function public.claim_due_push_reminders() to service_role;
grant execute on function public.verify_push_cron_secret(text) to service_role;
revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.push_reminders from anon, authenticated;

-- Agendamento: a cada minuto chama a função de envio.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ritmo-enviar-lembretes') then
    perform cron.unschedule('ritmo-enviar-lembretes');
  end if;
end;
$$;

select cron.schedule(
  'ritmo-enviar-lembretes',
  '* * * * *',
  $cron$
  select net.http_post(
    url := 'https://oosoumjvauxgwzrzbllw.supabase.co/functions/v1/enviar-lembretes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $cron$
);
