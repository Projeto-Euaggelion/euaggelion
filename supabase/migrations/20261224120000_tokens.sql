-- =============================================================================
-- Tokens do ecossistema Euaggelion (gamificação, fase 4 da Leitura Bíblica)
-- =============================================================================
-- A unidade é o lepto. Cada lepto é único (`tokens.id` é o número de série) e pertence a uma
-- carteira. Toda movimentação é uma transação registrada (`token_transactions`), com os leptos que
-- mudaram de carteira (`token_movements`). Transações e movimentos são imutáveis.
--
-- Denominações (só exibição, em @euaggelion/tokens): quadrante = 2 leptos, asse = 4 quadrantes,
-- denário = 16 asses, estáter = 4 denários, mina = 100 denários, talento = 6000 denários.
--
-- O tesouro (carteira do Euaggelion) paga as recompensas. A política monetária (oferta, limites,
-- usos) ainda vai ser definida: por ora, se o tesouro não tiver leptos suficientes, ele emite a
-- diferença (transação `mint`). Nenhum cliente grava nestas tabelas: só as funções abaixo
-- (security definer), chamadas pelo servidor ou por RPCs que conferem a regra de cada recompensa.

create type public.wallet_kind as enum ('treasury', 'user');
create type public.token_transaction_kind as enum ('mint', 'reward', 'transfer');

create table public.wallets (
  id uuid primary key default gen_random_uuid(),
  kind public.wallet_kind not null,
  -- Conta apagada: a carteira fica (o livro-razão não perde histórico), sem dono
  user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint wallets_owner check (kind = 'user' or user_id is null)
);

create unique index wallets_single_treasury on public.wallets (kind) where kind = 'treasury';

comment on table public.wallets is 'Carteiras de tokens: o tesouro do Euaggelion e uma por conta.';

create table public.token_transactions (
  id uuid primary key default gen_random_uuid(),
  kind public.token_transaction_kind not null,
  from_wallet uuid references public.wallets (id),
  to_wallet uuid not null references public.wallets (id),
  amount bigint not null,
  app public.euaggelion_app,
  -- O motivo, em formato `app.acao` (ex.: planner.day_completed)
  reason text not null,
  -- Chave de idempotência: a mesma ação nunca é paga duas vezes
  reference text unique,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  constraint token_transactions_amount check (amount > 0),
  constraint token_transactions_mint check ((kind = 'mint') = (from_wallet is null)),
  constraint token_transactions_reason check (reason ~ '^[a-z_]+\.[a-z_]+$'),
  constraint token_transactions_metadata check (jsonb_typeof(metadata) = 'object')
);

create index token_transactions_to on public.token_transactions (to_wallet, created_at desc);
create index token_transactions_from on public.token_transactions (from_wallet, created_at desc);

comment on table public.token_transactions is 'Livro-razão dos tokens (imutável).';

create table public.tokens (
  -- Número de série do lepto
  id bigint generated always as identity primary key,
  wallet_id uuid not null references public.wallets (id),
  minted_in uuid not null references public.token_transactions (id),
  minted_at timestamptz not null default now()
);

create index tokens_wallet on public.tokens (wallet_id, id);

comment on table public.tokens is 'Cada linha é um lepto, com número de série e a carteira atual.';

create table public.token_movements (
  transaction_id uuid not null references public.token_transactions (id),
  token_id bigint not null references public.tokens (id),
  primary key (transaction_id, token_id)
);

create index token_movements_token on public.token_movements (token_id);

-- Imutabilidade: o histórico não muda nem some
create function private.ledger_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'O livro-razão dos tokens é imutável.';
end;
$$;

create trigger token_transactions_immutable before update or delete on public.token_transactions
  for each row execute function private.ledger_immutable();
create trigger token_movements_immutable before update or delete on public.token_movements
  for each row execute function private.ledger_immutable();
create trigger tokens_no_delete before delete on public.tokens
  for each row execute function private.ledger_immutable();

-- Um lepto só muda de carteira; série e emissão ficam
create function private.tokens_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.minted_in <> old.minted_in or new.minted_at <> old.minted_at then
    raise exception 'O lepto só muda de carteira.';
  end if;
  return new;
end;
$$;

create trigger tokens_guard before update on public.tokens
  for each row execute function private.tokens_guard();

-- A carteira do Euaggelion
insert into public.wallets (kind) values ('treasury');

-- -----------------------------------------------------------------------------
-- RLS: cada conta vê a própria carteira, os próprios leptos e as próprias transações
-- -----------------------------------------------------------------------------
alter table public.wallets enable row level security;
alter table public.tokens enable row level security;
alter table public.token_transactions enable row level security;
alter table public.token_movements enable row level security;

create function private.my_wallet_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.wallets where user_id = auth.uid()
$$;

create policy wallets_select on public.wallets
  for select to authenticated using (user_id = (select auth.uid()));
create policy tokens_select on public.tokens
  for select to authenticated using (wallet_id = (select private.my_wallet_id()));
create policy token_transactions_select on public.token_transactions
  for select to authenticated
  using (to_wallet = (select private.my_wallet_id()) or from_wallet = (select private.my_wallet_id()));
create policy token_movements_select on public.token_movements
  for select to authenticated
  using (exists (select 1 from public.token_transactions t where t.id = transaction_id));

revoke all on public.wallets, public.tokens, public.token_transactions, public.token_movements from anon, authenticated;
grant select on public.wallets, public.tokens, public.token_transactions, public.token_movements to authenticated;

-- Transparência: quanto foi emitido e quanto está no tesouro (sem dados de contas)
create view public.token_supply as
  select
    (select count(*) from public.tokens) as minted,
    (select count(*) from public.tokens t join public.wallets w on w.id = t.wallet_id where w.kind = 'treasury') as treasury,
    (select count(*) from public.tokens t join public.wallets w on w.id = t.wallet_id where w.kind = 'user') as circulating,
    (select count(*) from public.wallets where kind = 'user') as wallets;

revoke all on public.token_supply from anon, authenticated;
grant select on public.token_supply to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Operações (somente servidor / RPCs que conferem a regra)
-- -----------------------------------------------------------------------------

create function private.treasury_wallet_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select id from public.wallets where kind = 'treasury'
$$;

create function private.ensure_wallet(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  wallet uuid;
begin
  select id into wallet from public.wallets where user_id = p_user;
  if wallet is null then
    insert into public.wallets (kind, user_id) values ('user', p_user)
    on conflict (user_id) do nothing
    returning id into wallet;
    if wallet is null then
      select id into wallet from public.wallets where user_id = p_user;
    end if;
  end if;
  return wallet;
end;
$$;

-- Emite leptos novos no tesouro
create function private.token_mint(p_amount bigint, p_reason text, p_metadata jsonb default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  treasury uuid := private.treasury_wallet_id();
  tx uuid;
begin
  insert into public.token_transactions (kind, from_wallet, to_wallet, amount, reason, metadata)
  values ('mint', null, treasury, p_amount, p_reason, p_metadata)
  returning id into tx;
  with minted as (
    insert into public.tokens (wallet_id, minted_in)
    select treasury, tx from generate_series(1, p_amount)
    returning id
  )
  insert into public.token_movements (transaction_id, token_id) select tx, id from minted;
  return tx;
end;
$$;

-- Move `p_amount` leptos (os de menor série) de uma carteira para outra. Idempotente por
-- `p_reference`: se a transação já existe, devolve null e não move nada.
create function private.token_transfer(
  p_kind public.token_transaction_kind,
  p_from uuid,
  p_to uuid,
  p_amount bigint,
  p_app public.euaggelion_app,
  p_reason text,
  p_reference text,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx uuid;
  moved bigint;
begin
  if p_from = p_to then
    raise exception 'Transferência para a mesma carteira.';
  end if;
  insert into public.token_transactions (kind, from_wallet, to_wallet, amount, app, reason, reference, metadata)
  values (p_kind, p_from, p_to, p_amount, p_app, p_reason, p_reference, p_metadata)
  on conflict (reference) do nothing
  returning id into tx;
  if tx is null then
    return null;
  end if;

  with chosen as (
    select id from public.tokens where wallet_id = p_from order by id limit p_amount for update skip locked
  ), updated as (
    update public.tokens t set wallet_id = p_to from chosen where t.id = chosen.id returning t.id
  ), recorded as (
    insert into public.token_movements (transaction_id, token_id) select tx, id from updated returning 1
  )
  select count(*) into moved from recorded;

  if moved < p_amount then
    raise exception 'Saldo insuficiente: % de % leptos.', moved, p_amount;
  end if;
  return tx;
end;
$$;

-- Recompensa paga pelo tesouro (emite a diferença se faltar; ver o cabeçalho)
create function private.token_reward(
  p_user uuid,
  p_amount bigint,
  p_app public.euaggelion_app,
  p_reason text,
  p_reference text,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  treasury uuid := private.treasury_wallet_id();
  available bigint;
begin
  if exists (select 1 from public.token_transactions where reference = p_reference) then
    return null;
  end if;
  -- Uma emissão por vez no tesouro
  perform pg_advisory_xact_lock(hashtextextended('tokens:treasury', 0));
  select count(*) into available from public.tokens where wallet_id = treasury;
  if available < p_amount then
    perform private.token_mint(p_amount - available, 'treasury.mint_on_demand');
  end if;
  return private.token_transfer('reward', treasury, private.ensure_wallet(p_user), p_amount, p_app, p_reason, p_reference, p_metadata);
end;
$$;

revoke execute on function private.my_wallet_id() from public, anon, authenticated;
revoke execute on function private.treasury_wallet_id() from public, anon, authenticated;
revoke execute on function private.ensure_wallet(uuid) from public, anon, authenticated;
revoke execute on function private.token_mint(bigint, text, jsonb) from public, anon, authenticated;
revoke execute on function private.token_transfer(public.token_transaction_kind, uuid, uuid, bigint, public.euaggelion_app, text, text, jsonb) from public, anon, authenticated;
revoke execute on function private.token_reward(uuid, bigint, public.euaggelion_app, text, text, jsonb) from public, anon, authenticated;
grant execute on function private.my_wallet_id() to authenticated;

-- -----------------------------------------------------------------------------
-- Leitura Bíblica: um lepto por dia de plano concluído
-- -----------------------------------------------------------------------------
-- Conferido aqui, sobre a cópia sincronizada (`planner_records`): um dia está concluído quando
-- todas as leituras dele estão marcadas (marcações excluídas não contam). Cada dia paga uma vez
-- por ciclo do plano (`cycle`, que sobe ao recomeçar). Desmarcar depois não estorna.
-- Limite: até 10 leptos por conta por dia (UTC); o excedente fica para os dias seguintes.
create function public.planner_claim_rewards()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  daily_cap constant integer := 10;
  paid_today integer;
  awarded integer := 0;
  eligible integer;
  day record;
begin
  if uid is null then
    raise exception 'Entre na conta para receber leptos.' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tokens:planner:' || uid::text, 0));

  select count(*) into paid_today
    from public.token_transactions t
    join public.wallets w on w.id = t.to_wallet
   where w.user_id = uid and t.reason = 'planner.day_completed' and t.created_at >= date_trunc('day', now());

  create temporary table if not exists pg_temp.planner_completed_days (
    reference text, enrollment_id text, day_index integer, cycle integer, title text
  ) on commit drop;
  truncate pg_temp.planner_completed_days;

  insert into pg_temp.planner_completed_days
  with enrollments as (
    select e.id::text as enrollment_id, coalesce((e.data ->> 'cycle')::integer, 0) as cycle,
           left(e.data ->> 'title', 120) as title, e.data -> 'days' as days
      from public.planner_records e
     where e.user_id = uid and e.kind = 'enrollment' and e.deleted_at is null
       and jsonb_typeof(e.data -> 'days') = 'array'
  ), checked as (
    -- Leituras marcadas por dia, só as que existem no dia do plano
    select n.enrollment_id, n.cycle, n.title, (c.data ->> 'dayIndex')::integer as day_index,
           jsonb_array_length(n.days -> ((c.data ->> 'dayIndex')::integer) -> 'readings') as total,
           count(distinct (c.data ->> 'readingIndex')::integer) as readings
      from public.planner_records c
      join enrollments n on n.enrollment_id = c.data ->> 'enrollmentId'
     where c.user_id = uid and c.kind = 'check' and c.deleted_at is null
       and c.data ->> 'dayIndex' ~ '^\d{1,5}$' and c.data ->> 'readingIndex' ~ '^\d{1,3}$'
       and jsonb_typeof(n.days -> ((c.data ->> 'dayIndex')::integer) -> 'readings') = 'array'
       and (c.data ->> 'readingIndex')::integer < jsonb_array_length(n.days -> ((c.data ->> 'dayIndex')::integer) -> 'readings')
     group by 1, 2, 3, 4, 5
  )
  select 'planner:day:' || k.enrollment_id || ':' || k.cycle || ':' || k.day_index, k.enrollment_id, k.day_index, k.cycle, k.title
    from checked k
   where k.total > 0 and k.readings >= k.total
     and not exists (
       select 1 from public.token_transactions t
        where t.reference = 'planner:day:' || k.enrollment_id || ':' || k.cycle || ':' || k.day_index
     );

  select count(*) into eligible from pg_temp.planner_completed_days;

  for day in
    select * from pg_temp.planner_completed_days order by enrollment_id, day_index
    limit greatest(daily_cap - paid_today, 0)
  loop
    if private.token_reward(
      uid, 1, 'planner', 'planner.day_completed', day.reference,
      jsonb_build_object('enrollmentId', day.enrollment_id, 'dayIndex', day.day_index, 'cycle', day.cycle, 'title', day.title)
    ) is not null then
      awarded := awarded + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'awarded', awarded,
    'pending', eligible - awarded,
    'balance', (select count(*) from public.tokens t join public.wallets w on w.id = t.wallet_id where w.user_id = uid)
  );
end;
$$;

revoke execute on function public.planner_claim_rewards() from public, anon;
grant execute on function public.planner_claim_rewards() to authenticated;

-- -----------------------------------------------------------------------------
-- Carteira da conta (saldo e extrato), com RLS (security invoker)
-- -----------------------------------------------------------------------------
create function public.my_wallet(p_limit integer default 50, p_before timestamptz default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'balance', (select count(*) from public.tokens where wallet_id = w.id),
    'created_at', w.created_at,
    'transactions', coalesce((
      select jsonb_agg(tx order by tx.created_at desc)
        from (
          select t.id, t.kind, t.amount, t.app, t.reason, t.metadata, t.created_at,
                 case when t.to_wallet = w.id then 'in' else 'out' end as direction,
                 (select jsonb_agg(m.token_id order by m.token_id) from public.token_movements m where m.transaction_id = t.id) as tokens
            from public.token_transactions t
           where (t.to_wallet = w.id or t.from_wallet = w.id)
             and (p_before is null or t.created_at < p_before)
           order by t.created_at desc
           limit least(greatest(p_limit, 1), 200)
        ) tx
    ), '[]'::jsonb)
  )
  from public.wallets w
  where w.user_id = auth.uid()
$$;

revoke execute on function public.my_wallet(integer, timestamptz) from public, anon;
grant execute on function public.my_wallet(integer, timestamptz) to authenticated;
