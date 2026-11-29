-- Nordla Creator: customer deliverable credits (V1 step 1 of docs/CREATOR-SUPABASE-PERSISTENCE-ASSESSMENT.md). Additive only: three tables, their guards and SECURITY DEFINER
-- functions. Touches no existing table. Generic and multi-tenant: every row and every function is keyed by merchant_id (a FOREIGN KEY to merchants); nothing here knows any merchant.
-- Lifecycle of ONE credit per job:  HELD -> COMMITTED -> REFUNDED (dispute)    HELD -> RELEASED    (a RELEASED hold may be HELD again: a customer retry of the same job).
-- balance = granted - committed + refunded ; held = credits currently HELD ; available = balance - held. balance >= 0 and held <= balance are CHECK constraints.
-- Grants are ADMINISTRATIVE (development and internal testing only): source 'ADMIN_INTERNAL' is the only value the table accepts. A payment source needs a later, separately
-- authorised migration; payment integration is required before public commercial launch.
-- Every function runs under a per-merchant advisory lock, so it is atomic across every application instance sharing the database. Every state change writes one append-only event.
-- Rollback: drop the functions, then creator_credit_events, creator_credit_holds, creator_credit_accounts (no data elsewhere depends on them).

-- ---------------------------------------------------------------- accounts: one row per merchant
create table creator_credit_accounts (
  merchant_id uuid primary key references merchants(id) on delete restrict,
  balance integer not null default 0 check (balance >= 0),
  held integer not null default 0 check (held >= 0),
  updated_at timestamptz not null,
  constraint creator_credit_accounts_held_le_balance_ck check (held <= balance)
);

-- ---------------------------------------------------------------- holds: one row per (merchant, job)
create table creator_credit_holds (
  merchant_id uuid not null references merchants(id) on delete restrict,
  job_id text not null check (job_id ~ '^[A-Za-z0-9][A-Za-z0-9:_.-]{0,127}$'),
  state text not null check (state in ('HELD', 'COMMITTED', 'RELEASED', 'REFUNDED')),
  held_at timestamptz not null,
  settled_at timestamptz,
  refunded_at timestamptz,
  primary key (merchant_id, job_id),
  constraint creator_credit_holds_settled_ck check ((state = 'HELD') = (settled_at is null)),
  constraint creator_credit_holds_refunded_ck check ((state = 'REFUNDED') = (refunded_at is not null))
);
create index creator_credit_holds_state_idx on creator_credit_holds (merchant_id, state);

-- ---------------------------------------------------------------- events: the audit trail, append-only; each row carries its effect on the account
create table creator_credit_events (
  id bigint generated always as identity primary key,
  merchant_id uuid not null references merchants(id) on delete restrict,
  job_id text,
  event text not null check (event in ('GRANT', 'HOLD', 'COMMIT', 'RELEASE', 'REFUND')),
  delta_balance integer not null,
  delta_held integer not null,
  grant_ref text check (grant_ref is null or grant_ref ~ '^[A-Za-z0-9][A-Za-z0-9:_.-]{0,127}$'),
  grant_source text check (grant_source is null or grant_source = 'ADMIN_INTERNAL'),
  actor text check (actor is null or length(actor) between 1 and 200),
  reason text check (reason is null or length(reason) <= 500),
  at timestamptz not null,
  constraint creator_credit_events_shape_ck check (
    (event = 'GRANT' and job_id is null and grant_ref is not null and grant_source is not null and actor is not null and delta_balance >= 1 and delta_held = 0)
    or (event = 'HOLD' and job_id is not null and grant_ref is null and delta_balance = 0 and delta_held = 1)
    or (event = 'COMMIT' and job_id is not null and grant_ref is null and delta_balance = -1 and delta_held = -1)
    or (event = 'RELEASE' and job_id is not null and grant_ref is null and delta_balance = 0 and delta_held = -1)
    or (event = 'REFUND' and job_id is not null and grant_ref is null and delta_balance = 1 and delta_held = 0))
);
-- a grant reference is spent once per merchant: a retried grant never credits twice
create unique index creator_credit_events_grant_ref_uq on creator_credit_events (merchant_id, grant_ref) where event = 'GRANT';
create index creator_credit_events_job_idx on creator_credit_events (merchant_id, job_id) where job_id is not null;

-- ---------------------------------------------------------------- guards
create function creator_credit_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'creator_credit_events: the audit trail is append-only' using errcode = 'integrity_constraint_violation';
end $$;
create trigger creator_credit_events_append_only_trg before update or delete on creator_credit_events for each row execute function creator_credit_append_only();
create trigger creator_credit_events_no_truncate_trg before truncate on creator_credit_events for each statement execute function creator_credit_append_only();

create function creator_credit_accounts_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'creator_credit_accounts: an account is never deleted' using errcode = 'integrity_constraint_violation'; end if;
  if new.merchant_id is distinct from old.merchant_id then raise exception 'creator_credit_accounts: the merchant of an account is immutable' using errcode = 'integrity_constraint_violation'; end if;
  return new;
end $$;
create trigger creator_credit_accounts_guard_trg before update or delete on creator_credit_accounts for each row execute function creator_credit_accounts_guard();
create trigger creator_credit_accounts_no_truncate_trg before truncate on creator_credit_accounts for each statement execute function creator_credit_append_only();

-- identity is immutable; only the declared transitions exist; no delete
create function creator_credit_holds_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'creator_credit_holds: a hold is never deleted' using errcode = 'integrity_constraint_violation'; end if;
  if new.merchant_id is distinct from old.merchant_id or new.job_id is distinct from old.job_id then
    raise exception 'creator_credit_holds: the identity of a hold is immutable' using errcode = 'integrity_constraint_violation';
  end if;
  if not ((old.state = 'HELD' and new.state in ('COMMITTED', 'RELEASED')) or (old.state = 'COMMITTED' and new.state = 'REFUNDED') or (old.state = 'RELEASED' and new.state = 'HELD')) then
    raise exception 'creator_credit_holds: illegal transition % -> %', old.state, new.state using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger creator_credit_holds_guard_trg before update or delete on creator_credit_holds for each row execute function creator_credit_holds_guard();
create trigger creator_credit_holds_no_truncate_trg before truncate on creator_credit_holds for each statement execute function creator_credit_append_only();

-- one transaction-scoped lock per merchant: serialises every credit operation of a tenant across all application instances (tenants never wait for each other)
create function creator_credit_lock(p_merchant uuid) returns void language sql volatile set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('nordla.creator_credit:' || p_merchant::text, 0));
$$;

-- ---------------------------------------------------------------- administrative grant (development / internal testing)
-- The same grant_ref again with the same amount is a no-op (DUPLICATE); with another amount it is refused. Never credits twice.
create function creator_credit_grant(p_merchant uuid, p_amount integer, p_grant_ref text, p_actor text, p_reason text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_prev public.creator_credit_events;
begin
  if p_amount is null or p_amount < 1 or p_amount > 100000 then return jsonb_build_object('status', 'REFUSED', 'reason', 'AMOUNT_INVALID'); end if;
  if p_grant_ref is null or p_grant_ref !~ '^[A-Za-z0-9][A-Za-z0-9:_.-]{0,127}$' then return jsonb_build_object('status', 'REFUSED', 'reason', 'GRANT_REF_INVALID'); end if;
  if p_actor is null or length(p_actor) not between 1 and 200 then return jsonb_build_object('status', 'REFUSED', 'reason', 'ACTOR_REQUIRED'); end if;
  if p_merchant is null or not exists (select 1 from public.merchants m where m.id = p_merchant) then return jsonb_build_object('status', 'REFUSED', 'reason', 'UNKNOWN_MERCHANT'); end if;
  perform public.creator_credit_lock(p_merchant);
  select * into v_prev from public.creator_credit_events e where e.merchant_id = p_merchant and e.event = 'GRANT' and e.grant_ref = p_grant_ref;
  if found then
    if v_prev.delta_balance = p_amount then return jsonb_build_object('status', 'DUPLICATE'); end if;
    return jsonb_build_object('status', 'REFUSED', 'reason', 'GRANT_REF_REUSED_WITH_OTHER_AMOUNT');
  end if;
  insert into public.creator_credit_accounts (merchant_id, balance, held, updated_at) values (p_merchant, p_amount, 0, p_now)
    on conflict (merchant_id) do update set balance = public.creator_credit_accounts.balance + p_amount, updated_at = p_now;
  insert into public.creator_credit_events (merchant_id, job_id, event, delta_balance, delta_held, grant_ref, grant_source, actor, reason, at)
    values (p_merchant, null, 'GRANT', p_amount, 0, p_grant_ref, 'ADMIN_INTERNAL', p_actor, p_reason, p_now);
  return jsonb_build_object('status', 'GRANTED');
end $$;

-- ---------------------------------------------------------------- hold / commit / release / refund
create function creator_credit_hold(p_merchant uuid, p_job_id text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_h public.creator_credit_holds; v_acc public.creator_credit_accounts; v_known boolean;
begin
  if p_merchant is null or p_job_id is null or p_job_id !~ '^[A-Za-z0-9][A-Za-z0-9:_.-]{0,127}$' then return jsonb_build_object('status', 'REFUSED', 'reason', 'INPUT_INVALID'); end if;
  perform public.creator_credit_lock(p_merchant);
  select * into v_h from public.creator_credit_holds h where h.merchant_id = p_merchant and h.job_id = p_job_id for update;
  v_known := found;
  if v_known and v_h.state = 'HELD' then return jsonb_build_object('status', 'ALREADY_HELD'); end if;
  if v_known and v_h.state in ('COMMITTED', 'REFUNDED') then return jsonb_build_object('status', 'REFUSED', 'reason', 'CREDIT_ALREADY_SETTLED'); end if;
  select * into v_acc from public.creator_credit_accounts a where a.merchant_id = p_merchant for update;
  if not found or v_acc.balance - v_acc.held < 1 then return jsonb_build_object('status', 'REFUSED', 'reason', 'INSUFFICIENT_CREDIT'); end if;
  update public.creator_credit_accounts set held = held + 1, updated_at = p_now where merchant_id = p_merchant;
  if v_known then
    update public.creator_credit_holds set state = 'HELD', held_at = p_now, settled_at = null where merchant_id = p_merchant and job_id = p_job_id;
  else
    insert into public.creator_credit_holds (merchant_id, job_id, state, held_at) values (p_merchant, p_job_id, 'HELD', p_now);
  end if;
  insert into public.creator_credit_events (merchant_id, job_id, event, delta_balance, delta_held, at) values (p_merchant, p_job_id, 'HOLD', 0, 1, p_now);
  return jsonb_build_object('status', 'HELD');
end $$;

create function creator_credit_commit(p_merchant uuid, p_job_id text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_h public.creator_credit_holds;
begin
  if p_merchant is null or p_job_id is null then return jsonb_build_object('status', 'REFUSED', 'reason', 'INPUT_INVALID'); end if;
  perform public.creator_credit_lock(p_merchant);
  select * into v_h from public.creator_credit_holds h where h.merchant_id = p_merchant and h.job_id = p_job_id for update;
  if not found then return jsonb_build_object('status', 'REFUSED', 'reason', 'NO_HOLD'); end if;
  if v_h.state in ('COMMITTED', 'REFUNDED') then return jsonb_build_object('status', 'ALREADY_COMMITTED'); end if;
  if v_h.state <> 'HELD' then return jsonb_build_object('status', 'REFUSED', 'reason', 'HOLD_NOT_ACTIVE'); end if;
  update public.creator_credit_accounts set balance = balance - 1, held = held - 1, updated_at = p_now where merchant_id = p_merchant;
  update public.creator_credit_holds set state = 'COMMITTED', settled_at = p_now where merchant_id = p_merchant and job_id = p_job_id;
  insert into public.creator_credit_events (merchant_id, job_id, event, delta_balance, delta_held, at) values (p_merchant, p_job_id, 'COMMIT', -1, -1, p_now);
  return jsonb_build_object('status', 'COMMITTED');
end $$;

create function creator_credit_release(p_merchant uuid, p_job_id text, p_reason text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_h public.creator_credit_holds;
begin
  if p_merchant is null or p_job_id is null then return jsonb_build_object('status', 'REFUSED', 'reason', 'INPUT_INVALID'); end if;
  perform public.creator_credit_lock(p_merchant);
  select * into v_h from public.creator_credit_holds h where h.merchant_id = p_merchant and h.job_id = p_job_id for update;
  if not found then return jsonb_build_object('status', 'NOTHING_TO_RELEASE'); end if;
  if v_h.state = 'RELEASED' then return jsonb_build_object('status', 'ALREADY_RELEASED'); end if;
  if v_h.state <> 'HELD' then return jsonb_build_object('status', 'REFUSED', 'reason', 'CREDIT_ALREADY_SETTLED'); end if;
  update public.creator_credit_accounts set held = held - 1, updated_at = p_now where merchant_id = p_merchant;
  update public.creator_credit_holds set state = 'RELEASED', settled_at = p_now where merchant_id = p_merchant and job_id = p_job_id;
  insert into public.creator_credit_events (merchant_id, job_id, event, delta_balance, delta_held, reason, at) values (p_merchant, p_job_id, 'RELEASE', 0, -1, left(p_reason, 500), p_now);
  return jsonb_build_object('status', 'RELEASED');
end $$;

create function creator_credit_refund(p_merchant uuid, p_job_id text, p_reason text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_h public.creator_credit_holds;
begin
  if p_merchant is null or p_job_id is null then return jsonb_build_object('status', 'REFUSED', 'reason', 'INPUT_INVALID'); end if;
  perform public.creator_credit_lock(p_merchant);
  select * into v_h from public.creator_credit_holds h where h.merchant_id = p_merchant and h.job_id = p_job_id for update;
  if not found or v_h.state not in ('COMMITTED', 'REFUNDED') then return jsonb_build_object('status', 'REFUSED', 'reason', 'NOT_COMMITTED'); end if;
  if v_h.state = 'REFUNDED' then return jsonb_build_object('status', 'ALREADY_REFUNDED'); end if;
  update public.creator_credit_accounts set balance = balance + 1, updated_at = p_now where merchant_id = p_merchant;
  update public.creator_credit_holds set state = 'REFUNDED', refunded_at = p_now where merchant_id = p_merchant and job_id = p_job_id;
  insert into public.creator_credit_events (merchant_id, job_id, event, delta_balance, delta_held, reason, at) values (p_merchant, p_job_id, 'REFUND', 1, 0, left(p_reason, 500), p_now);
  return jsonb_build_object('status', 'REFUNDED');
end $$;

-- read side: the balance of ONE merchant, and the state of ONE hold of that merchant
create function creator_credit_summary(p_merchant uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('balance', a.balance, 'held', a.held, 'available', a.balance - a.held) from public.creator_credit_accounts a where a.merchant_id = p_merchant),
                  jsonb_build_object('balance', 0, 'held', 0, 'available', 0));
$$;
create function creator_credit_state(p_merchant uuid, p_job_id text)
returns text language sql stable security definer set search_path = '' as $$
  select h.state from public.creator_credit_holds h where h.merchant_id = p_merchant and h.job_id = p_job_id;
$$;

-- ---------------------------------------------------------------- access: the application (service role) goes through the functions only
alter table creator_credit_accounts enable row level security;
alter table creator_credit_holds enable row level security;
alter table creator_credit_events enable row level security;
revoke all on table creator_credit_accounts, creator_credit_holds, creator_credit_events from anon, authenticated;
revoke all on table creator_credit_accounts, creator_credit_holds, creator_credit_events from service_role; -- incl. TRIGGER / REFERENCES from default privileges
grant select on table creator_credit_accounts, creator_credit_holds, creator_credit_events to service_role;
revoke execute on function creator_credit_lock(uuid) from public, anon, authenticated, service_role;
revoke execute on function creator_credit_append_only(), creator_credit_accounts_guard(), creator_credit_holds_guard() from public, anon, authenticated, service_role;
revoke execute on function creator_credit_grant(uuid, integer, text, text, text, timestamptz), creator_credit_hold(uuid, text, timestamptz), creator_credit_commit(uuid, text, timestamptz),
  creator_credit_release(uuid, text, text, timestamptz), creator_credit_refund(uuid, text, text, timestamptz), creator_credit_summary(uuid), creator_credit_state(uuid, text)
  from public, anon, authenticated;
grant execute on function creator_credit_grant(uuid, integer, text, text, text, timestamptz), creator_credit_hold(uuid, text, timestamptz), creator_credit_commit(uuid, text, timestamptz),
  creator_credit_release(uuid, text, text, timestamptz), creator_credit_refund(uuid, text, text, timestamptz), creator_credit_summary(uuid), creator_credit_state(uuid, text) to service_role;
