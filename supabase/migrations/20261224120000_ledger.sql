-- =============================================================================
-- Livro-razão dos tokens do ecossistema Euaggelion (schema `ledger`)
-- =============================================================================
-- A unidade é o lepto. Cada lepto é único: `ledger.tokens.id` é o número de série, e a linha diz em
-- que carteira ele está. Toda movimentação é uma transação (`ledger.transactions`) com os leptos
-- que mudaram de carteira (`ledger.movements`). Transações e movimentos são imutáveis.
--
-- Denominações (exibição, em @euaggelion/tokens): quadrante = 2 leptos, asse = 4 quadrantes,
-- denário = 16 asses, estáter = 4 denários, mina = 100 denários, talento = 6000 denários.
--
-- O tesouro (carteira do Euaggelion) paga as recompensas e recebe as cobranças. A oferta tem teto:
-- 1.000 talentos = 768.000.000 leptos (`ledger.max_supply()`; mudar o teto exige migration). Os
-- leptos são emitidos sob demanda, até o teto, quando o tesouro não tem saldo para pagar: assim o
-- banco não guarda 768 milhões de linhas paradas. Leptos cobrados voltam ao tesouro e circulam.
--
-- Schema próprio, fora da API (o PostgREST só expõe `public`): nenhum cliente lê ou grava aqui.
-- Os apps usam as funções `ledger.reward`, `ledger.charge` e `ledger.transfer` (só servidor) e as
-- leituras públicas `public.my_wallet()` e `public.token_supply()`. Separado assim, o livro-razão
-- pode ir para um banco dedicado no futuro sem reescrever os apps.

create schema ledger;
revoke all on schema ledger from public, anon, authenticated;
grant usage on schema ledger to service_role;

create type ledger.wallet_kind as enum ('treasury', 'user');
create type ledger.transaction_kind as enum ('mint', 'reward', 'charge', 'transfer');

create function ledger.max_supply()
returns bigint
language sql
immutable
set search_path = ''
as $$
  select 768000000::bigint -- 1.000 talentos
$$;

create table ledger.wallets (
  id uuid primary key default gen_random_uuid(),
  kind ledger.wallet_kind not null,
  -- Conta apagada: a carteira fica (o histórico não se perde), sem dono
  user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint wallets_owner check (kind = 'user' or user_id is null)
);

create unique index wallets_single_treasury on ledger.wallets (kind) where kind = 'treasury';

create table ledger.transactions (
  id uuid primary key default gen_random_uuid(),
  kind ledger.transaction_kind not null,
  from_wallet uuid references ledger.wallets (id),
  to_wallet uuid not null references ledger.wallets (id),
  amount bigint not null,
  app public.euaggelion_app,
  -- Motivo no formato `app.acao` (ex.: planner.day_completed)
  reason text not null,
  -- Chave de idempotência: a mesma ação nunca é paga (ou cobrada) duas vezes
  reference text unique,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  constraint transactions_amount check (amount > 0),
  constraint transactions_mint check ((kind = 'mint') = (from_wallet is null)),
  constraint transactions_reason check (reason ~ '^[a-z_]+\.[a-z_]+$'),
  constraint transactions_metadata check (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 4096)
);

create index transactions_to on ledger.transactions (to_wallet, created_at desc);
create index transactions_from on ledger.transactions (from_wallet, created_at desc);

create table ledger.tokens (
  -- Número de série do lepto
  id bigint generated always as identity primary key,
  wallet_id uuid not null references ledger.wallets (id),
  minted_in uuid not null references ledger.transactions (id),
  minted_at timestamptz not null default now()
);

create index tokens_wallet on ledger.tokens (wallet_id, id);

create table ledger.movements (
  transaction_id uuid not null references ledger.transactions (id),
  token_id bigint not null references ledger.tokens (id),
  primary key (transaction_id, token_id)
);

create index movements_token on ledger.movements (token_id);

comment on table ledger.tokens is 'Cada linha é um lepto: número de série e carteira atual.';
comment on table ledger.transactions is 'Livro-razão (imutável).';

-- Defesa extra: RLS sem policies (só o dono das tabelas e o service_role passam)
alter table ledger.wallets enable row level security;
alter table ledger.transactions enable row level security;
alter table ledger.tokens enable row level security;
alter table ledger.movements enable row level security;

-- Imutabilidade
create function ledger.immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'O livro-razão dos tokens é imutável.';
end;
$$;

create trigger transactions_immutable before update or delete on ledger.transactions
  for each row execute function ledger.immutable();
create trigger movements_immutable before update or delete on ledger.movements
  for each row execute function ledger.immutable();
create trigger tokens_no_delete before delete on ledger.tokens
  for each row execute function ledger.immutable();

create function ledger.tokens_guard()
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

create trigger tokens_guard before update on ledger.tokens
  for each row execute function ledger.tokens_guard();

-- A carteira do Euaggelion
insert into ledger.wallets (kind) values ('treasury');

-- -----------------------------------------------------------------------------
-- Operações internas
-- -----------------------------------------------------------------------------

create function ledger.treasury()
returns uuid
language sql
stable
set search_path = ''
as $$
  select id from ledger.wallets where kind = 'treasury'
$$;

create function ledger.wallet_of(p_user uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  wallet uuid;
begin
  select id into wallet from ledger.wallets where user_id = p_user;
  if wallet is null then
    insert into ledger.wallets (kind, user_id) values ('user', p_user)
    on conflict (user_id) do nothing
    returning id into wallet;
    if wallet is null then
      select id into wallet from ledger.wallets where user_id = p_user;
    end if;
  end if;
  return wallet;
end;
$$;

create function ledger.balance(p_wallet uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select count(*) from ledger.tokens where wallet_id = p_wallet
$$;

-- Emite até `p_amount` leptos no tesouro, sem passar do teto. Devolve quantos emitiu.
create function ledger.mint(p_amount bigint, p_reason text default 'treasury.mint_on_demand')
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  treasury uuid := ledger.treasury();
  amount bigint;
  tx uuid;
begin
  -- Uma emissão por vez (o teto é conferido sem corrida)
  perform pg_advisory_xact_lock(hashtextextended('ledger:mint', 0));
  amount := least(p_amount, ledger.max_supply() - (select count(*) from ledger.tokens));
  if amount <= 0 then
    return 0;
  end if;
  insert into ledger.transactions (kind, from_wallet, to_wallet, amount, reason)
  values ('mint', null, treasury, amount, p_reason)
  returning id into tx;
  with minted as (
    insert into ledger.tokens (wallet_id, minted_in)
    select treasury, tx from generate_series(1, amount)
    returning id
  )
  insert into ledger.movements (transaction_id, token_id) select tx, id from minted;
  return amount;
end;
$$;

-- Move `p_amount` leptos (os de menor série) entre carteiras, numa transação registrada.
-- Idempotente por `p_reference`: se já existe, devolve null sem mover nada.
create function ledger.move(
  p_kind ledger.transaction_kind,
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
set search_path = ''
as $$
declare
  tx uuid;
  moved bigint;
begin
  if p_from = p_to then
    raise exception 'Transferência para a mesma carteira.';
  end if;
  insert into ledger.transactions (kind, from_wallet, to_wallet, amount, app, reason, reference, metadata)
  values (p_kind, p_from, p_to, p_amount, p_app, p_reason, p_reference, coalesce(p_metadata, '{}'))
  on conflict (reference) do nothing
  returning id into tx;
  if tx is null then
    return null;
  end if;

  with chosen as (
    select id from ledger.tokens where wallet_id = p_from order by id limit p_amount for update
  ), updated as (
    update ledger.tokens t set wallet_id = p_to from chosen where t.id = chosen.id returning t.id
  ), recorded as (
    insert into ledger.movements (transaction_id, token_id) select tx, id from updated returning 1
  )
  select count(*) into moved from recorded;

  if moved < p_amount then
    raise exception 'Saldo insuficiente: % de % leptos.', moved, p_amount using errcode = 'P0001';
  end if;
  return tx;
end;
$$;

-- -----------------------------------------------------------------------------
-- Operações dos apps (somente servidor)
-- -----------------------------------------------------------------------------

-- O tesouro paga `p_amount` leptos à conta (emitindo o que faltar, até o teto).
-- Devolve a transação; null se já foi paga (mesma referência) ou se o tesouro se esgotou.
create function ledger.reward(
  p_user uuid,
  p_amount bigint,
  p_app public.euaggelion_app,
  p_reason text,
  p_reference text,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  treasury uuid := ledger.treasury();
  available bigint;
begin
  if exists (select 1 from ledger.transactions where reference = p_reference) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:treasury', 0));
  available := ledger.balance(treasury);
  if available < p_amount then
    available := available + ledger.mint(p_amount - available);
  end if;
  if available < p_amount then
    return null; -- tesouro esgotado: teto atingido e sem leptos devolvidos
  end if;
  return ledger.move('reward', treasury, ledger.wallet_of(p_user), p_amount, p_app, p_reason, p_reference, p_metadata);
end;
$$;

-- Cobra até `p_amount` leptos da conta para o tesouro. O saldo nunca fica negativo: sem saldo,
-- não há cobrança (devolve null). Devolve a transação.
create function ledger.charge(
  p_user uuid,
  p_amount bigint,
  p_app public.euaggelion_app,
  p_reason text,
  p_reference text,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  wallet uuid;
  amount bigint;
begin
  select id into wallet from ledger.wallets where user_id = p_user;
  if wallet is null then
    return null;
  end if;
  -- Serializa as operações da carteira
  perform pg_advisory_xact_lock(hashtextextended('ledger:wallet:' || wallet::text, 0));
  amount := least(p_amount, ledger.balance(wallet));
  if amount <= 0 then
    return null;
  end if;
  return ledger.move('charge', wallet, ledger.treasury(), amount, p_app, p_reason, p_reference, p_metadata);
end;
$$;

-- Transferência entre contas (para aplicações específicas, ainda não usada por nenhum app)
create function ledger.transfer(
  p_from_user uuid,
  p_to_user uuid,
  p_amount bigint,
  p_app public.euaggelion_app,
  p_reason text,
  p_reference text,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  wallet uuid;
begin
  select id into wallet from ledger.wallets where user_id = p_from_user;
  if wallet is null then
    raise exception 'Saldo insuficiente: 0 de % leptos.', p_amount using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:wallet:' || wallet::text, 0));
  return ledger.move('transfer', wallet, ledger.wallet_of(p_to_user), p_amount, p_app, p_reason, p_reference, p_metadata);
end;
$$;

revoke execute on all functions in schema ledger from public, anon, authenticated;
grant execute on function ledger.reward(uuid, bigint, public.euaggelion_app, text, text, jsonb) to service_role;
grant execute on function ledger.charge(uuid, bigint, public.euaggelion_app, text, text, jsonb) to service_role;
grant execute on function ledger.transfer(uuid, uuid, bigint, public.euaggelion_app, text, text, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- Leituras públicas
-- -----------------------------------------------------------------------------

-- Carteira da conta da sessão: saldo e extrato (mais recentes primeiro)
create function public.my_wallet(p_limit integer default 50, p_before timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'balance', ledger.balance(w.id),
      'created_at', w.created_at,
      'transactions', coalesce((
        select jsonb_agg(tx order by tx.created_at desc)
          from (
            select t.id, t.kind, t.amount, t.app, t.reason, t.metadata, t.created_at,
                   case when t.to_wallet = w.id then 'in' else 'out' end as direction,
                   (select jsonb_agg(m.token_id order by m.token_id)
                      from (select token_id from ledger.movements where transaction_id = t.id order by token_id limit 20) m) as tokens
              from ledger.transactions t
             where (t.to_wallet = w.id or t.from_wallet = w.id)
               and (p_before is null or t.created_at < p_before)
             order by t.created_at desc
             limit least(greatest(p_limit, 1), 200)
          ) tx
      ), '[]'::jsonb)
    )
    from ledger.wallets w
    where w.user_id = auth.uid()
  ), jsonb_build_object('balance', 0, 'created_at', null, 'transactions', '[]'::jsonb))
$$;

revoke execute on function public.my_wallet(integer, timestamptz) from public, anon;
grant execute on function public.my_wallet(integer, timestamptz) to authenticated;

-- Transparência: teto, emitido, no tesouro e em circulação (sem dados de contas)
create function public.token_supply()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'max_supply', ledger.max_supply(),
    'minted', (select count(*) from ledger.tokens),
    'treasury', ledger.balance(ledger.treasury()),
    'circulating', (select count(*) from ledger.tokens t join ledger.wallets w on w.id = t.wallet_id where w.kind = 'user'),
    'wallets', (select count(*) from ledger.wallets where kind = 'user')
  )
$$;

revoke execute on function public.token_supply() from public;
grant execute on function public.token_supply() to anon, authenticated;
