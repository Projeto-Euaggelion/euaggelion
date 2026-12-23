-- =============================================================================
-- Leitura Bíblica (planner): sincronização entre aparelhos (fase 2)
-- =============================================================================
-- O app guarda tudo no aparelho (IndexedDB). Com conta, cada registro local (plano personalizado,
-- inscrição, leitura marcada, sessão de tempo) tem uma cópia aqui, como JSON. O conflito entre
-- aparelhos é resolvido pela edição mais recente (`updated_at`, o relógio do aparelho); a exclusão
-- é lógica (`deleted_at`), para chegar aos outros aparelhos.
--
-- `server_seq` marca a ordem em que o servidor recebeu as mudanças: cada aparelho guarda o maior
-- que já viu e pede só o que veio depois. A sincronização de uma conta é serializada (advisory
-- lock), para a ordem de `server_seq` ser também a ordem de gravação.

create type public.planner_record_kind as enum ('custom_plan', 'enrollment', 'check', 'session');

create sequence public.planner_records_seq;

create table public.planner_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.planner_record_kind not null,
  id uuid not null,
  data jsonb not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_seq bigint not null default nextval('public.planner_records_seq'),
  server_updated_at timestamptz not null default now(),
  primary key (user_id, kind, id),
  constraint planner_records_data_object check (jsonb_typeof(data) = 'object'),
  -- Um plano de 2 anos tem ~30 KB; o limite só barra abuso
  constraint planner_records_data_size check (octet_length(data::text) <= 262144)
);

create index planner_records_user_seq on public.planner_records (user_id, server_seq);

comment on table public.planner_records is
  'Leitura Bíblica: cópia dos registros do aparelho de cada conta (sincronização). Só a própria conta lê e grava.';

-- Toda gravação ganha um novo server_seq; a conta dona nunca muda
create function private.planner_records_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'O dono do registro não muda.';
  end if;
  new.server_seq := nextval('public.planner_records_seq');
  new.server_updated_at := now();
  return new;
end;
$$;

create trigger planner_records_touch
  before insert or update on public.planner_records
  for each row execute function private.planner_records_touch();

alter table public.planner_records enable row level security;

create policy planner_records_select on public.planner_records
  for select to authenticated using (user_id = (select auth.uid()));
create policy planner_records_insert on public.planner_records
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy planner_records_update on public.planner_records
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Sem delete: a exclusão é lógica (apagar a conta remove tudo por cascata)

revoke all on public.planner_records from anon, authenticated;
grant select, insert, update on public.planner_records to authenticated;
revoke all on sequence public.planner_records_seq from anon, authenticated;
grant usage on sequence public.planner_records_seq to authenticated;

-- -----------------------------------------------------------------------------
-- planner_sync: envia as mudanças do aparelho e devolve as do servidor
-- -----------------------------------------------------------------------------
-- p_changes: [{ kind, id, data, updated_at, deleted_at }]
-- p_since:   o maior server_seq que o aparelho já recebeu (0 na primeira vez)
-- Retorna { acks: [{ kind, id, status: 'ok' | 'stale', record? }], records: [...], cursor, more }
--   ok:    o servidor tem a versão enviada (gravada agora ou já igual);
--   stale: o servidor tem uma versão mais recente (vai em `record`; o aparelho a adota).
-- security invoker: as policies acima se aplicam.
create function public.planner_sync(p_changes jsonb, p_since bigint default 0, p_limit integer default 500)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_change jsonb;
  v_kind public.planner_record_kind;
  v_id uuid;
  v_updated timestamptz;
  v_row public.planner_records;
  v_acks jsonb := '[]'::jsonb;
  v_records jsonb;
  v_cursor bigint;
  v_count integer;
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
begin
  if v_user is null then
    raise exception 'É preciso entrar na conta para sincronizar.' using errcode = '28000';
  end if;
  if jsonb_typeof(coalesce(p_changes, '[]'::jsonb)) <> 'array' then
    raise exception 'Mudanças inválidas.';
  end if;
  if jsonb_array_length(coalesce(p_changes, '[]'::jsonb)) > 500 then
    raise exception 'Mudanças demais numa só sincronização.';
  end if;

  -- Uma sincronização por conta de cada vez
  perform pg_advisory_xact_lock(hashtextextended('planner:' || v_user::text, 0));

  for v_change in select * from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    v_kind := (v_change ->> 'kind')::public.planner_record_kind;
    v_id := (v_change ->> 'id')::uuid;
    v_updated := (v_change ->> 'updated_at')::timestamptz;
    if v_updated is null or jsonb_typeof(v_change -> 'data') <> 'object' then
      raise exception 'Registro inválido (%/%).', v_kind, v_id;
    end if;

    insert into public.planner_records as r (user_id, kind, id, data, updated_at, deleted_at)
    values (v_user, v_kind, v_id, v_change -> 'data', v_updated, (v_change ->> 'deleted_at')::timestamptz)
    on conflict (user_id, kind, id) do update
      set data = excluded.data, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
      where r.updated_at < excluded.updated_at;

    select * into v_row from public.planner_records r where r.user_id = v_user and r.kind = v_kind and r.id = v_id;
    if v_row.updated_at = v_updated then
      v_acks := v_acks || jsonb_build_object('kind', v_kind, 'id', v_id, 'status', 'ok');
    else
      v_acks := v_acks || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'status', 'stale',
        'record', jsonb_build_object(
          'kind', v_row.kind, 'id', v_row.id, 'data', v_row.data, 'updated_at', v_row.updated_at,
          'deleted_at', v_row.deleted_at, 'seq', v_row.server_seq
        )
      );
    end if;
  end loop;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'kind', r.kind, 'id', r.id, 'data', r.data, 'updated_at', r.updated_at, 'deleted_at', r.deleted_at, 'seq', r.server_seq
    ) order by r.server_seq), '[]'::jsonb),
    max(r.server_seq),
    count(*)
  into v_records, v_cursor, v_count
  from (
    select * from public.planner_records r
    where r.user_id = v_user and r.server_seq > coalesce(p_since, 0)
    order by r.server_seq
    limit v_limit
  ) r;

  return jsonb_build_object(
    'acks', v_acks,
    'records', v_records,
    'cursor', coalesce(v_cursor, coalesce(p_since, 0)),
    'more', v_count = v_limit
  );
end;
$$;

revoke all on function public.planner_sync(jsonb, bigint, integer) from public, anon;
grant execute on function public.planner_sync(jsonb, bigint, integer) to authenticated;
