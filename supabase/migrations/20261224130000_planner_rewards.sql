-- =============================================================================
-- Leitura Bíblica (planner): leptos pela leitura do dia (fase 4)
-- =============================================================================
-- Regras (combinadas com a equipe):
-- - leitura do dia feita no próprio dia, com o comentário ("o que Deus falou ao seu coração"):
--   +1 lepto (no máximo 1 por dia do calendário, quantos planos houver: 365 por ano);
-- - leitura feita sem comentário: o dia está concluído, sem lepto (e sem pontuar para os selos);
-- - leitura atrasada não rende lepto nem abre comentário;
-- - dia de leitura sem leitura: -1 lepto, que volta ao tesouro; o saldo nunca fica negativo;
-- - folgas da semana, pausas e dias sem plano ativo não contam.
--
-- O servidor do planner decide o resultado de cada dia com o motor de planos (@euaggelion/reading)
-- sobre a cópia sincronizada (`planner_records`) e o grava aqui com `planner_settle_day`, que paga
-- ou cobra no livro-razão. O dia de hoje é resolvido na sincronização; o de ontem, pelo cron (só
-- de quem tem saldo: sem saldo não há o que cobrar).

-- O comentário do dia é um registro do aparelho como os outros (sincroniza)
alter type public.planner_record_kind add value if not exists 'reflection';

create type public.planner_day_outcome as enum (
  'rewarded',        -- leu no dia e comentou: +1 lepto
  'read',            -- leu no dia, sem comentário
  'charged',         -- dia de leitura sem leitura: -1 lepto
  'missed',          -- dia de leitura sem leitura, sem saldo para cobrar
  'rest',            -- não era dia de leitura
  'treasury_empty'   -- leu e comentou, mas o tesouro se esgotou
);

create table public.planner_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  local_date date not null,
  time_zone text not null,
  outcome public.planner_day_outcome not null,
  -- Transação do livro-razão (recompensa ou cobrança)
  transaction_id uuid,
  updated_at timestamptz not null default now(),
  primary key (user_id, local_date)
);

comment on table public.planner_days is
  'Leitura Bíblica: resultado de cada dia da conta (lepto recebido, cobrado ou nada).';

alter table public.planner_days enable row level security;
create policy planner_days_select on public.planner_days
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.planner_days from anon, authenticated;
grant select on public.planner_days to authenticated;

-- -----------------------------------------------------------------------------
-- planner_settle_day: grava o resultado do dia e paga ou cobra (somente servidor)
-- -----------------------------------------------------------------------------
-- p_status: 'commented' | 'read' | 'missed' | 'rest' (calculado pelo servidor do planner).
-- Um dia resolvido não muda, exceto 'read' → 'commented' no mesmo dia (comentou depois de ler).
create function public.planner_settle_day(
  p_user uuid,
  p_local_date date,
  p_time_zone text,
  p_status text,
  p_metadata jsonb default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current public.planner_days;
  outcome public.planner_day_outcome;
  tx uuid;
begin
  if p_status not in ('commented', 'read', 'missed', 'rest') then
    raise exception 'Situação do dia inválida: %', p_status using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('planner:days:' || p_user::text, 0));

  select * into current from public.planner_days where user_id = p_user and local_date = p_local_date;
  if found and not (current.outcome = 'read' and p_status = 'commented') then
    return jsonb_build_object('outcome', current.outcome, 'changed', false,
      'balance', (select ledger.balance(id) from ledger.wallets where user_id = p_user));
  end if;

  if p_status = 'commented' then
    tx := ledger.reward(p_user, 1, 'planner', 'planner.day_completed',
      'planner:day:' || p_user || ':' || p_local_date, jsonb_build_object('date', p_local_date) || coalesce(p_metadata, '{}'));
    outcome := case when tx is null then 'treasury_empty' else 'rewarded' end;
  elsif p_status = 'missed' then
    tx := ledger.charge(p_user, 1, 'planner', 'planner.day_missed',
      'planner:missed:' || p_user || ':' || p_local_date, jsonb_build_object('date', p_local_date) || coalesce(p_metadata, '{}'));
    outcome := case when tx is null then 'missed' else 'charged' end;
  else
    outcome := p_status::public.planner_day_outcome;
  end if;

  insert into public.planner_days (user_id, local_date, time_zone, outcome, transaction_id)
  values (p_user, p_local_date, p_time_zone, outcome, tx)
  on conflict (user_id, local_date) do update
    set outcome = excluded.outcome, transaction_id = excluded.transaction_id, updated_at = now();

  return jsonb_build_object('outcome', outcome, 'changed', true,
    'balance', coalesce((select ledger.balance(id) from ledger.wallets where user_id = p_user), 0));
end;
$$;

revoke execute on function public.planner_settle_day(uuid, date, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.planner_settle_day(uuid, date, text, text, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- planner_pending_days: contas com saldo cujo dia de ontem (no fuso delas) não foi resolvido
-- -----------------------------------------------------------------------------
-- O fuso é o do plano ativo editado por último. Só o cron chama.
create function public.planner_pending_days(p_now timestamptz default now(), p_limit integer default 200)
returns table (user_id uuid, time_zone text, local_date date)
language sql
stable
security definer
set search_path = ''
as $$
  with holders as (
    select w.user_id
      from ledger.wallets w
     where w.user_id is not null and exists (select 1 from ledger.tokens t where t.wallet_id = w.id)
  ), zoned as (
    select h.user_id,
           coalesce((
             select z.name from public.planner_records r
               join pg_catalog.pg_timezone_names z on z.name = r.data ->> 'timeZone'
              where r.user_id = h.user_id and r.kind = 'enrollment' and r.deleted_at is null
                and r.data ->> 'status' = 'active'
              order by r.updated_at desc
              limit 1
           ), 'UTC') as time_zone
      from holders h
  )
  select z.user_id, z.time_zone, ((p_now at time zone z.time_zone)::date - 1) as local_date
    from zoned z
   where not exists (
     select 1 from public.planner_days d
      where d.user_id = z.user_id and d.local_date = (p_now at time zone z.time_zone)::date - 1
   )
   order by z.user_id
   limit least(greatest(p_limit, 1), 1000);
$$;

revoke execute on function public.planner_pending_days(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.planner_pending_days(timestamptz, integer) to service_role;
