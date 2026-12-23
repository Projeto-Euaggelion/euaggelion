-- =============================================================================
-- Leitura Bíblica (planner): lembretes push (fase 3)
-- =============================================================================
-- Só com conta. Cada aparelho que ativa os lembretes grava aqui a sua assinatura Web Push
-- (endpoint + chaves do navegador), o fuso e o horário. A cada 15 minutos o Worker do planner
-- (cron) pede a `planner_due_reminders` as assinaturas cujo horário chegou, confere nos registros
-- sincronizados (`planner_records`) se ainda há leitura devida hoje e envia o aviso.
--
-- O endpoint identifica o navegador: quem o tem é aquele navegador. Por isso, ativar os lembretes
-- num aparelho que já tinha a assinatura de outra conta transfere a assinatura (ver
-- `planner_push_subscribe`).

create table public.planner_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  time_zone text not null,
  remind_at time not null default '07:00',
  enabled boolean not null default true,
  user_agent text,
  -- Data local do último lembrete avaliado (enviado ou sem leitura devida): um por dia
  last_sent_on date,
  -- Falhas seguidas do serviço de push (exceto 404/410, que apagam a assinatura)
  failures integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint planner_push_endpoint check (endpoint ~ '^https://' and length(endpoint) <= 1024),
  -- Chave pública P-256 (65 bytes) e segredo (16 bytes), em base64url
  constraint planner_push_p256dh check (p256dh ~ '^[A-Za-z0-9_-]{86,88}={0,2}$'),
  constraint planner_push_auth check (auth ~ '^[A-Za-z0-9_-]{21,24}={0,2}$'),
  constraint planner_push_time_zone check (length(time_zone) between 1 and 64),
  constraint planner_push_user_agent check (length(user_agent) <= 300)
);

create index planner_push_subscriptions_user on public.planner_push_subscriptions (user_id);
create index planner_push_subscriptions_due on public.planner_push_subscriptions (remind_at) where enabled;

comment on table public.planner_push_subscriptions is
  'Leitura Bíblica: assinaturas Web Push (uma por aparelho) e horário do lembrete diário.';

create trigger planner_push_subscriptions_updated_at
  before update on public.planner_push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.planner_push_subscriptions enable row level security;

-- A conta vê, ajusta e remove as próprias assinaturas; criar é pela RPC abaixo
create policy planner_push_select on public.planner_push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy planner_push_update on public.planner_push_subscriptions
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy planner_push_delete on public.planner_push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.planner_push_subscriptions from anon, authenticated;
grant select, delete on public.planner_push_subscriptions to authenticated;
grant update (time_zone, remind_at, enabled) on public.planner_push_subscriptions to authenticated;

-- -----------------------------------------------------------------------------
-- planner_push_subscribe: grava (ou atualiza) a assinatura deste aparelho
-- -----------------------------------------------------------------------------
-- p_replaces: endpoint antigo, quando o navegador renova a assinatura (pushsubscriptionchange);
-- os valores omitidos (fuso, horário, ativo) vêm da assinatura antiga ou da atual.
-- security definer: o endpoint pode estar com outra conta (mesmo navegador, outra conta) e
-- passa para a conta da sessão.
create function public.planner_push_subscribe(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_time_zone text default null,
  p_remind_at time default null,
  p_enabled boolean default null,
  p_user_agent text default null,
  p_replaces text default null
)
returns public.planner_push_subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  previous public.planner_push_subscriptions;
  result public.planner_push_subscriptions;
begin
  if uid is null then
    raise exception 'Entre na conta para ativar os lembretes.' using errcode = '28000';
  end if;
  if p_time_zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Fuso horário desconhecido: %', p_time_zone using errcode = '22023';
  end if;

  -- Valores anteriores: a assinatura antiga (renovação) desta conta ou a mesma assinatura
  select * into previous from public.planner_push_subscriptions s
   where (s.endpoint = p_replaces and s.user_id = uid) or s.endpoint = p_endpoint
   order by (s.endpoint = p_replaces) desc
   limit 1;
  if p_replaces is not null then
    delete from public.planner_push_subscriptions s where s.endpoint = p_replaces and s.user_id = uid;
  end if;

  if coalesce(p_time_zone, previous.time_zone) is null then
    raise exception 'Informe o fuso horário.' using errcode = '22023';
  end if;

  insert into public.planner_push_subscriptions as s
    (user_id, endpoint, p256dh, auth, time_zone, remind_at, enabled, user_agent)
  values (
    uid, p_endpoint, p_p256dh, p_auth,
    coalesce(p_time_zone, previous.time_zone),
    coalesce(p_remind_at, previous.remind_at, '07:00'),
    coalesce(p_enabled, previous.enabled, true),
    left(coalesce(p_user_agent, previous.user_agent), 300)
  )
  on conflict (endpoint) do update set
    user_id = excluded.user_id,
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    time_zone = excluded.time_zone,
    remind_at = excluded.remind_at,
    enabled = excluded.enabled,
    user_agent = excluded.user_agent,
    failures = 0,
    -- Novo horário ou nova conta: o lembrete de hoje volta a valer
    last_sent_on = case
      when s.user_id = excluded.user_id and s.remind_at = excluded.remind_at and s.time_zone = excluded.time_zone
        then s.last_sent_on
    end
  returning * into result;
  return result;
end;
$$;

revoke execute on function public.planner_push_subscribe(text, text, text, text, time, boolean, text, text) from public, anon;
grant execute on function public.planner_push_subscribe(text, text, text, text, time, boolean, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- planner_due_reminders: assinaturas cujo horário chegou e que ainda não foram avaliadas hoje
-- -----------------------------------------------------------------------------
-- Só o servidor (cron, com a chave secreta) chama. Janela de 2 h depois do horário: se o cron
-- ficar parado, um lembrete atrasado demais não sai. `local_date` é o "hoje" da pessoa.
create function public.planner_due_reminders(p_now timestamptz default now(), p_limit integer default 500)
returns table (
  id uuid,
  user_id uuid,
  endpoint text,
  p256dh text,
  auth text,
  time_zone text,
  failures integer,
  local_date date
)
language sql
stable
set search_path = ''
as $$
  select s.id, s.user_id, s.endpoint, s.p256dh, s.auth, s.time_zone, s.failures, (p_now at time zone s.time_zone)::date
    from public.planner_push_subscriptions s
   where s.enabled
     and s.failures < 5
     and (p_now at time zone s.time_zone) >= (p_now at time zone s.time_zone)::date + s.remind_at
     and (p_now at time zone s.time_zone) < (p_now at time zone s.time_zone)::date + s.remind_at + interval '2 hours'
     and s.last_sent_on is distinct from (p_now at time zone s.time_zone)::date
   order by s.user_id
   limit least(greatest(p_limit, 1), 1000);
$$;

revoke execute on function public.planner_due_reminders(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.planner_due_reminders(timestamptz, integer) to service_role;
