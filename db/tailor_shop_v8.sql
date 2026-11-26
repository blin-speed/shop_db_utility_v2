-- =====================================================================
-- Tailor Shop System: database script v8
-- Target: PostgreSQL 15 or newer (Neon, or Supabase as a drop-in swap).
-- Run once, on an empty database, as the owner role.
--
-- Conventions
--   money        numeric(12,2), rupees
--   timestamps   timestamptz; day boundaries in reports use Asia/Kolkata
--   soft delete  deleted_at (never hard-delete business rows)
--   table "orders" is plural because ORDER is a reserved word
--   writes happen through the functions in section 8; the Worker's
--   limited role cannot write the main tables directly
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------

create table client (
  client_id               bigint generated always as identity primary key,
  client_name             text not null check (length(trim(client_name)) > 0),
  phone_no                text,
  address                 text,
  notes                   text,
  public_token            text unique,
  public_token_rotated_at timestamptz,
  last_viewed_at          timestamptz,
  anonymised_at           timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  deleted_at              timestamptz
);
create index client_name_idx  on client (lower(client_name)) where deleted_at is null;
create index client_phone_idx on client (phone_no) where deleted_at is null and phone_no is not null;

create table orders (
  order_id          bigint generated always as identity primary key,
  client_id         bigint not null references client on delete restrict,
  order_date        timestamptz not null default now(),
  delivery_date     timestamptz,
  status            text not null default 'Active'
                    check (status in ('Active','Delivered','Cancelled')),
  discount          numeric(12,2) not null default 0 check (discount >= 0),
  final_total       numeric(12,2) check (final_total >= 0),
  notes             text,
  client_request_id uuid unique,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  check ((status = 'Delivered') = (final_total is not null))
);
create index orders_client_idx on orders (client_id, order_date) where deleted_at is null;
create index orders_status_idx on orders (status) where deleted_at is null;

create table garment_type (
  garment_type_id    bigint generated always as identity primary key,
  name               text not null check (length(trim(name)) > 0),
  measurement_fields jsonb not null default '[]'::jsonb
                     check (jsonb_typeof(measurement_fields) = 'array'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz
);
create unique index garment_type_name_live on garment_type (lower(name)) where deleted_at is null;

create table garment (
  garment_id         bigint generated always as identity primary key,
  order_id           bigint not null references orders on delete restrict,
  garment_type_id    bigint not null references garment_type on delete restrict,
  work_type          text not null check (work_type in ('New','Alteration','Repair')),
  due_date           timestamptz,
  garment_cost       numeric(12,2) check (garment_cost >= 0),
  status             text not null default 'Received'
                     check (status in ('Received','Cutting','Stitching','Trial','Ready','Delivered','Cancelled')),
  first_delivered_at timestamptz,
  measurements       jsonb not null default '{}'::jsonb check (jsonb_typeof(measurements) = 'object'),
  details            text,
  sketches           jsonb check (sketches is null or jsonb_typeof(sketches) = 'array'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  check (first_delivered_at is null or garment_cost is not null)
);
create index garment_order_idx  on garment (order_id) where deleted_at is null;
create index garment_status_idx on garment (status) where deleted_at is null;
create index garment_type_idx   on garment (garment_type_id) where deleted_at is null;
create index garment_due_idx    on garment (due_date) where deleted_at is null;

create table garment_status_log (
  log_id     bigint generated always as identity primary key,
  garment_id bigint not null references garment on delete restrict,
  status     text not null
             check (status in ('Received','Cutting','Stitching','Trial','Ready','Delivered','Cancelled')),
  at         timestamptz not null default now(),
  note       text
);
create index garment_log_idx on garment_status_log (garment_id, at desc);

create table payment (
  payment_id           bigint generated always as identity primary key,
  client_id            bigint not null references client on delete restrict,
  order_id             bigint references orders on delete restrict,
  type                 text not null check (type in ('Advance','Payment','Refund')),
  amount               numeric(12,2) not null,
  refund_of_payment_id bigint references payment on delete restrict,
  date                 timestamptz not null default now(),
  method               text not null check (method in ('Cash','UPI','Card','Bank Transfer','Other')),
  notes                text,
  created_at           timestamptz not null default now(),
  deleted_at           timestamptz,
  deleted_reason       text,
  client_request_id    uuid unique,
  check ((type = 'Refund' and amount < 0) or (type <> 'Refund' and amount > 0)),
  check (type <> 'Advance' or order_id is not null),
  check (refund_of_payment_id is null or type = 'Refund'),
  check ((deleted_at is null) = (deleted_reason is null))
);
create index payment_client_idx on payment (client_id, date) where deleted_at is null;
create index payment_order_idx  on payment (order_id) where deleted_at is null;

-- Advanced section: write-only record of edits to important fields.
create table change_log (
  change_id  bigint generated always as identity primary key,
  entity     text not null check (entity in ('client','orders','garment')),
  entity_id  bigint not null,
  field      text not null,
  old_value  jsonb,
  new_value  jsonb,
  at         timestamptz not null default now()
);
create index change_log_idx on change_log (entity, entity_id, at desc);

-- Login support (passkey) and settings.
create table operator_credential (
  credential_id text primary key,
  public_key    bytea not null,
  sign_count    bigint not null default 0,
  label         text,
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);
create table recovery_code (
  code_hash  text primary key,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create table shop_setting (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Helpers and triggers
-- ---------------------------------------------------------------------

create function set_updated_at() returns trigger language plpgsql as $fn$
begin new.updated_at := now(); return new; end $fn$;

create function status_rank(s text) returns int language sql immutable as $fn$
  select case s when 'Received' then 1 when 'Cutting' then 2 when 'Stitching' then 3
                when 'Trial' then 4 when 'Ready' then 5 when 'Delivered' then 6 else 99 end
$fn$;

-- client: touch updated_at only for real profile edits; keep a change log.
create function client_before_update() returns trigger language plpgsql as $fn$
begin
  if (new.client_name, new.phone_no, new.address, new.notes)
     is distinct from (old.client_name, old.phone_no, old.address, old.notes) then
    new.updated_at := now();
  end if;
  return new;
end $fn$;
create trigger client_bu before update on client for each row execute function client_before_update();

create function client_changelog() returns trigger language plpgsql as $fn$
begin
  if new.client_name is distinct from old.client_name then
    insert into change_log(entity, entity_id, field, old_value, new_value)
    values ('client', new.client_id, 'client_name', to_jsonb(old.client_name), to_jsonb(new.client_name));
  end if;
  if new.phone_no is distinct from old.phone_no then
    insert into change_log(entity, entity_id, field, old_value, new_value)
    values ('client', new.client_id, 'phone_no', to_jsonb(old.phone_no), to_jsonb(new.phone_no));
  end if;
  return new;
end $fn$;
create trigger client_cl after update on client for each row execute function client_changelog();

-- orders: terminal statuses stay terminal; the frozen total is set once.
create function orders_before_update() returns trigger language plpgsql as $fn$
begin
  if old.status in ('Delivered','Cancelled') and new.status <> old.status then
    raise exception 'order % is % and cannot change status', old.order_id, old.status;
  end if;
  if old.final_total is not null and new.final_total is distinct from old.final_total then
    raise exception 'the frozen order total cannot change';
  end if;
  new.updated_at := now();
  return new;
end $fn$;
create trigger orders_bu before update on orders for each row execute function orders_before_update();

create trigger garment_type_bu before update on garment_type for each row execute function set_updated_at();

-- garment: cost lock after first handover; status moves only through the log.
create function garment_before_update() returns trigger language plpgsql as $fn$
begin
  if old.first_delivered_at is not null then
    if new.garment_cost is distinct from old.garment_cost then
      raise exception 'the cost is locked after the first handover';
    end if;
    if new.first_delivered_at is distinct from old.first_delivered_at then
      raise exception 'first_delivered_at is set once';
    end if;
  end if;
  if new.status is distinct from old.status and pg_trigger_depth() < 2 then
    raise exception 'garment status changes only through garment_status_log';
  end if;
  new.updated_at := now();
  return new;
end $fn$;
create trigger garment_bu before update on garment for each row execute function garment_before_update();

create function garment_changelog() returns trigger language plpgsql as $fn$
begin
  if new.garment_cost is distinct from old.garment_cost then
    insert into change_log(entity, entity_id, field, old_value, new_value)
    values ('garment', new.garment_id, 'garment_cost', to_jsonb(old.garment_cost), to_jsonb(new.garment_cost));
  end if;
  if new.due_date is distinct from old.due_date then
    insert into change_log(entity, entity_id, field, old_value, new_value)
    values ('garment', new.garment_id, 'due_date', to_jsonb(old.due_date), to_jsonb(new.due_date));
  end if;
  if new.measurements is distinct from old.measurements then
    insert into change_log(entity, entity_id, field, old_value, new_value)
    values ('garment', new.garment_id, 'measurements', old.measurements, new.measurements);
  end if;
  if new.details is distinct from old.details then
    insert into change_log(entity, entity_id, field, old_value, new_value)
    values ('garment', new.garment_id, 'details', to_jsonb(old.details), to_jsonb(new.details));
  end if;
  return new;
end $fn$;
create trigger garment_cl after update on garment for each row execute function garment_changelog();

-- every new garment starts with a Received log row
create function garment_after_insert() returns trigger language plpgsql as $fn$
begin
  insert into garment_status_log(garment_id, status) values (new.garment_id, new.status);
  return new;
end $fn$;
create trigger garment_ai after insert on garment for each row execute function garment_after_insert();

-- status log: append-only, and it drives garment.status
create function garment_log_guard() returns trigger language plpgsql as $fn$
begin raise exception 'garment_status_log is append-only'; end $fn$;
create trigger garment_log_nochange before update or delete on garment_status_log
  for each row execute function garment_log_guard();

create function garment_log_sync() returns trigger language plpgsql as $fn$
begin
  update garment set status = new.status
   where garment_id = new.garment_id and status is distinct from new.status;
  return new;
end $fn$;
create trigger garment_log_ai after insert on garment_status_log
  for each row execute function garment_log_sync();

-- change log: append-only (the anonymise function may scrub it)
create function changelog_guard() returns trigger language plpgsql as $fn$
begin
  if tg_op = 'UPDATE' and current_setting('app.scrub', true) = 'on' then return new; end if;
  raise exception 'change_log is append-only';
end $fn$;
create trigger change_log_nochange before update or delete on change_log
  for each row execute function changelog_guard();

-- payment: same-client checks, no edits, revoke rules
create function payment_guard() returns trigger language plpgsql as $fn$
declare o_client bigint; r payment%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.order_id is not null then
      select client_id into o_client from orders where order_id = new.order_id;
      if o_client is distinct from new.client_id then
        raise exception 'payment and order belong to different clients';
      end if;
    end if;
    if new.refund_of_payment_id is not null then
      select * into r from payment where payment_id = new.refund_of_payment_id;
      if not found or r.client_id <> new.client_id or r.type = 'Refund' or r.deleted_at is not null then
        raise exception 'invalid refund link';
      end if;
    end if;
    return new;
  end if;

  if current_setting('app.scrub', true) = 'on' then
    if (new.client_id, new.order_id, new.type, new.amount, new.refund_of_payment_id,
        new.date, new.method, new.client_request_id, new.deleted_at, new.deleted_reason)
       is distinct from
       (old.client_id, old.order_id, old.type, old.amount, old.refund_of_payment_id,
        old.date, old.method, old.client_request_id, old.deleted_at, old.deleted_reason) then
      raise exception 'scrub may only change notes';
    end if;
    return new;
  end if;

  if old.deleted_at is not null then
    raise exception 'a revoked payment cannot be changed';
  end if;
  if (new.client_id, new.order_id, new.type, new.amount, new.refund_of_payment_id,
      new.date, new.method, new.notes, new.client_request_id)
     is distinct from
     (old.client_id, old.order_id, old.type, old.amount, old.refund_of_payment_id,
      old.date, old.method, old.notes, old.client_request_id) then
    raise exception 'payments are never edited: revoke and enter it again';
  end if;
  if new.deleted_at is not null then
    if exists (select 1 from payment x
                where x.refund_of_payment_id = new.payment_id and x.deleted_at is null) then
      raise exception 'revoke the linked refund first';
    end if;
  end if;
  return new;
end $fn$;
create trigger payment_g before insert or update on payment for each row execute function payment_guard();

-- ---------------------------------------------------------------------
-- 3. Derived values (views). Nothing here is stored.
-- ---------------------------------------------------------------------

-- Order total: the frozen value once Delivered, otherwise live. NULL = price pending.
create view order_total as
select o.order_id, o.client_id, o.order_date, o.status,
       coalesce(o.final_total,
                case when count(g.garment_id) = 0 or bool_or(g.garment_cost is null) then null
                     else greatest(sum(g.garment_cost) - o.discount, 0) end) as total_cost,
       (o.final_total is null
        and (count(g.garment_id) = 0 or bool_or(g.garment_cost is null))) as price_pending
  from orders o
  left join garment g on g.order_id = o.order_id and g.deleted_at is null and g.status <> 'Cancelled'
 where o.deleted_at is null
 group by o.order_id;

-- Client balance: payments minus delivered orders. Positive = credit.
create view client_balance as
select c.client_id,
       coalesce((select sum(p.amount) from payment p
                  where p.client_id = c.client_id and p.deleted_at is null), 0)
     - coalesce((select sum(o.final_total) from orders o
                  where o.client_id = c.client_id and o.status = 'Delivered' and o.deleted_at is null), 0)
         as balance,
       coalesce((select sum(p.amount) from payment p join orders o on o.order_id = p.order_id
                  where p.client_id = c.client_id and p.type = 'Advance' and p.deleted_at is null
                    and o.status = 'Active' and o.deleted_at is null), 0) as advances_on_active
  from client c
 where c.deleted_at is null;

-- Allocation, step by step (see spec section 5.3)
create view alloc_base as
with tagged as (
  select order_id, sum(amount) as net
    from payment where deleted_at is null and order_id is not null group by order_id
)
select ot.order_id, ot.client_id, ot.order_date, ot.status, ot.total_cost, ot.price_pending,
       coalesce(t.net, 0) as tagged_net,
       (ot.status <> 'Cancelled' and ot.total_cost is not null) as eligible,
       case when ot.status <> 'Cancelled' and ot.total_cost is not null
            then least(greatest(coalesce(t.net, 0), 0), ot.total_cost) else 0 end as alloc_tagged
  from order_total ot
  left join tagged t on t.order_id = ot.order_id;

create view client_pool as
select c.client_id,
       coalesce((select sum(p.amount) from payment p
                  where p.client_id = c.client_id and p.order_id is null and p.deleted_at is null), 0)
     + coalesce((select sum(b.tagged_net - b.alloc_tagged) from alloc_base b
                  where b.client_id = c.client_id and (b.eligible or b.status = 'Cancelled')), 0) as pool,
       coalesce((select sum(b.total_cost - b.alloc_tagged) from alloc_base b
                  where b.client_id = c.client_id and b.eligible), 0) as total_remaining
  from client c
 where c.deleted_at is null;

create view client_credit as
select client_id, greatest(pool - total_remaining, 0) as credit from client_pool;

-- Per-order paid and due. price_pending rows show only money already tagged to them.
create view order_allocation as
select s.order_id, s.client_id, s.total_cost,
       s.alloc_tagged + greatest(0, least(s.remaining, cp.pool - coalesce(s.prior, 0))) as paid,
       s.total_cost - s.alloc_tagged
         - greatest(0, least(s.remaining, cp.pool - coalesce(s.prior, 0))) as due,
       false as price_pending
  from (select b.*, (b.total_cost - b.alloc_tagged) as remaining,
               sum(b.total_cost - b.alloc_tagged) over (
                 partition by b.client_id order by b.order_date, b.order_id
                 rows between unbounded preceding and 1 preceding) as prior
          from alloc_base b where b.eligible) s
  join client_pool cp on cp.client_id = s.client_id
union all
select b.order_id, b.client_id, null::numeric, b.tagged_net, null::numeric, true
  from alloc_base b
 where b.status <> 'Cancelled' and b.total_cost is null;

-- Next due per order, rework count, and basic statistics
create view order_next_due as
select o.order_id,
       min(g.due_date) filter (where g.first_delivered_at is null and g.status <> 'Cancelled') as next_due
  from orders o left join garment g on g.order_id = o.order_id and g.deleted_at is null
 where o.deleted_at is null group by o.order_id;

create view stats_money_by_day as
select (date at time zone 'Asia/Kolkata')::date as day, method,
       sum(amount) as net_received, count(*) filter (where amount > 0) as payments
  from payment where deleted_at is null group by 1, 2;

create view stats_garments_delivered_by_day as
select (first_delivered_at at time zone 'Asia/Kolkata')::date as day, count(*) as garments
  from garment where deleted_at is null and first_delivered_at is not null group by 1;

create view stats_orders_by_day as
select (order_date at time zone 'Asia/Kolkata')::date as day, count(*) as orders
  from orders where deleted_at is null and status <> 'Cancelled' group by 1;

-- ---------------------------------------------------------------------
-- 4. Order status bookkeeping
-- ---------------------------------------------------------------------

create function refresh_order_status(p_order_id bigint) returns void language plpgsql as $fn$
declare o orders%rowtype; n_all int; n_live int; n_open int; v_total numeric; v_unpriced boolean;
begin
  select * into o from orders where order_id = p_order_id for update;
  if not found or o.status <> 'Active' then return; end if;

  select count(*), count(*) filter (where status <> 'Cancelled'),
         count(*) filter (where status <> 'Cancelled' and first_delivered_at is null)
    into n_all, n_live, n_open
    from garment where order_id = p_order_id and deleted_at is null;

  if n_all > 0 and n_live = 0 then
    update orders set status = 'Cancelled' where order_id = p_order_id;
  elsif n_live > 0 and n_open = 0 then
    select sum(garment_cost), bool_or(garment_cost is null) into v_total, v_unpriced
      from garment where order_id = p_order_id and deleted_at is null and status <> 'Cancelled';
    if v_unpriced then raise exception 'cannot finish an order that has an unpriced garment'; end if;
    update orders set status = 'Delivered', delivery_date = now(),
           final_total = greatest(v_total - o.discount, 0)
     where order_id = p_order_id;
  end if;
end $fn$;

-- ---------------------------------------------------------------------
-- 5. Actions (each one is a single atomic transaction)
-- ---------------------------------------------------------------------

-- p_garments: [{garment_type_id, work_type, due_date, cost, measurements, details, sketches}]
-- p_new_client: {name, phone, address, notes} (used when p_client_id is null)
-- p_advance: {amount, method, date, notes, request_id}
create function create_order(
  p_client_id bigint, p_new_client jsonb, p_order_date timestamptz, p_discount numeric,
  p_notes text, p_garments jsonb, p_advance jsonb, p_request_id uuid
) returns bigint language plpgsql security definer set search_path = public as $fn$
declare v_client bigint := p_client_id; v_order bigint; g jsonb;
begin
  if p_request_id is not null then
    select order_id into v_order from orders where client_request_id = p_request_id;
    if found then return v_order; end if;
  end if;
  if p_garments is null or jsonb_typeof(p_garments) <> 'array' or jsonb_array_length(p_garments) = 0 then
    raise exception 'an order needs at least one garment';
  end if;

  if v_client is null then
    insert into client(client_name, phone_no, address, notes)
    values (p_new_client->>'name', nullif(p_new_client->>'phone', ''),
            nullif(p_new_client->>'address', ''), nullif(p_new_client->>'notes', ''))
    returning client_id into v_client;
  elsif not exists (select 1 from client where client_id = v_client and deleted_at is null) then
    raise exception 'client % not found', v_client;
  end if;

  update client
     set public_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
         public_token_rotated_at = now()
   where client_id = v_client and public_token is null;

  insert into orders(client_id, order_date, discount, notes, client_request_id)
  values (v_client, coalesce(p_order_date, now()), coalesce(p_discount, 0), p_notes, p_request_id)
  returning order_id into v_order;

  for g in select * from jsonb_array_elements(p_garments) loop
    insert into garment(order_id, garment_type_id, work_type, due_date, garment_cost,
                        measurements, details, sketches)
    values (v_order, (g->>'garment_type_id')::bigint, g->>'work_type',
            nullif(g->>'due_date', '')::timestamptz, nullif(g->>'cost', '')::numeric,
            coalesce(g->'measurements', '{}'::jsonb), g->>'details', g->'sketches');
  end loop;

  if p_advance is not null and coalesce((p_advance->>'amount')::numeric, 0) > 0 then
    insert into payment(client_id, order_id, type, amount, date, method, notes, client_request_id)
    values (v_client, v_order, 'Advance', (p_advance->>'amount')::numeric,
            coalesce(nullif(p_advance->>'date', '')::timestamptz, now()),
            p_advance->>'method', p_advance->>'notes', nullif(p_advance->>'request_id', '')::uuid);
  end if;
  return v_order;
end $fn$;

create function record_payment(
  p_client_id bigint, p_amount numeric, p_order_id bigint, p_method text,
  p_date timestamptz, p_notes text, p_request_id uuid
) returns bigint language plpgsql security definer set search_path = public as $fn$
declare v bigint;
begin
  insert into payment(client_id, order_id, type, amount, date, method, notes, client_request_id)
  values (p_client_id, p_order_id, 'Payment', p_amount, coalesce(p_date, now()), p_method, p_notes, p_request_id)
  on conflict (client_request_id) do nothing
  returning payment_id into v;
  if v is null and p_request_id is not null then
    select payment_id into v from payment where client_request_id = p_request_id;
  end if;
  return v;
end $fn$;

-- p_amount is entered as a positive number and stored as negative
create function record_refund(
  p_client_id bigint, p_order_id bigint, p_refund_of bigint, p_amount numeric,
  p_method text, p_date timestamptz, p_notes text, p_request_id uuid
) returns bigint language plpgsql security definer set search_path = public as $fn$
declare v bigint; orig payment%rowtype; already numeric;
begin
  if p_refund_of is not null then
    select * into orig from payment where payment_id = p_refund_of and deleted_at is null;
    if not found then raise exception 'original payment not found'; end if;
    select coalesce(-sum(amount), 0) into already from payment
     where refund_of_payment_id = p_refund_of and deleted_at is null;
    if already + abs(p_amount) > orig.amount then
      raise exception 'refunds would exceed the original payment';
    end if;
  end if;
  insert into payment(client_id, order_id, type, amount, refund_of_payment_id, date, method, notes, client_request_id)
  values (p_client_id, p_order_id, 'Refund', -abs(p_amount), p_refund_of, coalesce(p_date, now()),
          p_method, p_notes, p_request_id)
  on conflict (client_request_id) do nothing
  returning payment_id into v;
  if v is null and p_request_id is not null then
    select payment_id into v from payment where client_request_id = p_request_id;
  end if;
  return v;
end $fn$;

create function revoke_payment(p_payment_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'a reason is required'; end if;
  update payment set deleted_at = now(), deleted_reason = trim(p_reason)
   where payment_id = p_payment_id and deleted_at is null;
  if not found then raise exception 'payment % not found or already revoked', p_payment_id; end if;
end $fn$;

-- Everything except Delivered (that is record_handover). Going backwards needs a note.
create function set_garment_status(p_garment_ids bigint[], p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $fn$
declare g garment%rowtype; gid bigint; touched bigint[] := '{}';
begin
  if p_status not in ('Received','Cutting','Stitching','Trial','Ready','Cancelled') then
    raise exception 'use record_handover to deliver; unknown status %', p_status;
  end if;
  foreach gid in array p_garment_ids loop
    select * into g from garment where garment_id = gid and deleted_at is null for update;
    if not found then raise exception 'garment % not found', gid; end if;
    if g.status = 'Cancelled' then raise exception 'garment % is cancelled', gid; end if;
    if g.status = p_status then continue; end if;
    if p_status = 'Cancelled' then
      if g.first_delivered_at is not null then
        raise exception 'garment % has been delivered and cannot be cancelled', gid;
      end if;
    elsif status_rank(p_status) < status_rank(g.status) and coalesce(trim(p_note), '') = '' then
      raise exception 'moving garment % back needs a note', gid;
    end if;
    insert into garment_status_log(garment_id, status, note)
    values (gid, p_status, nullif(trim(p_note), ''));
    touched := touched || g.order_id;
  end loop;
  perform refresh_order_status(x) from (select distinct unnest(touched) as x) s;
end $fn$;

-- p_payment: {amount, method, date, notes, order_id, request_id} (optional)
create function record_handover(p_client_id bigint, p_garment_ids bigint[], p_payment jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare g garment%rowtype; gid bigint; touched bigint[] := '{}'; pid bigint;
begin
  if coalesce(array_length(p_garment_ids, 1), 0) = 0 and p_payment is null then
    raise exception 'nothing to record';
  end if;
  foreach gid in array coalesce(p_garment_ids, '{}'::bigint[]) loop
    select g2.* into g from garment g2 join orders o on o.order_id = g2.order_id
     where g2.garment_id = gid and o.client_id = p_client_id
       and g2.deleted_at is null and o.deleted_at is null
       for update of g2;
    if not found then raise exception 'garment % does not belong to this client', gid; end if;
    if g.status not in ('Trial','Ready') then
      raise exception 'garment % is not ready (status %)', gid, g.status;
    end if;
    if g.garment_cost is null then raise exception 'garment % has no price yet', gid; end if;
    insert into garment_status_log(garment_id, status) values (gid, 'Delivered');
    update garment set first_delivered_at = coalesce(first_delivered_at, now()) where garment_id = gid;
    touched := touched || g.order_id;
  end loop;
  perform refresh_order_status(x) from (select distinct unnest(touched) as x) s;

  if p_payment is not null then
    insert into payment(client_id, order_id, type, amount, date, method, notes, client_request_id)
    values (p_client_id, nullif(p_payment->>'order_id', '')::bigint, 'Payment',
            (p_payment->>'amount')::numeric,
            coalesce(nullif(p_payment->>'date', '')::timestamptz, now()),
            p_payment->>'method', p_payment->>'notes', nullif(p_payment->>'request_id', '')::uuid)
    returning payment_id into pid;
  end if;
  return jsonb_build_object('payment_id', pid,
           'orders', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(touched) x));
end $fn$;

create function cancel_order(p_order_id bigint, p_note text default null) returns void
language plpgsql security definer set search_path = public as $fn$
declare ids bigint[];
begin
  if exists (select 1 from garment where order_id = p_order_id and deleted_at is null
                and first_delivered_at is not null) then
    raise exception 'part of this order has been delivered, so it cannot be cancelled';
  end if;
  select array_agg(garment_id) into ids from garment
   where order_id = p_order_id and deleted_at is null and status <> 'Cancelled';
  if ids is not null then perform set_garment_status(ids, 'Cancelled', p_note); end if;
end $fn$;

-- p_patch may carry: garment_cost, due_date, details, measurements, sketches, work_type, garment_type_id
create function update_garment(p_garment_id bigint, p_patch jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  update garment set
    garment_cost    = case when p_patch ? 'garment_cost' then nullif(p_patch->>'garment_cost', '')::numeric else garment_cost end,
    due_date        = case when p_patch ? 'due_date' then nullif(p_patch->>'due_date', '')::timestamptz else due_date end,
    details         = case when p_patch ? 'details' then p_patch->>'details' else details end,
    measurements    = case when p_patch ? 'measurements' then p_patch->'measurements' else measurements end,
    sketches        = case when p_patch ? 'sketches' then p_patch->'sketches' else sketches end,
    work_type       = case when p_patch ? 'work_type' then p_patch->>'work_type' else work_type end,
    garment_type_id = case when p_patch ? 'garment_type_id' then (p_patch->>'garment_type_id')::bigint else garment_type_id end
   where garment_id = p_garment_id and deleted_at is null;
  if not found then raise exception 'garment % not found', p_garment_id; end if;
end $fn$;

create function rotate_patron_token(p_client_id bigint) returns text
language plpgsql security definer set search_path = public as $fn$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  update client set public_token = t, public_token_rotated_at = now()
   where client_id = p_client_id and deleted_at is null;
  if not found then raise exception 'client % not found', p_client_id; end if;
  return t;
end $fn$;

-- Removes personal details but keeps the money rows, so the books still balance.
create function anonymise_client(p_client_id bigint) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  perform set_config('app.scrub', 'on', true);
  update client set client_name = 'Anonymised client', phone_no = null, address = null, notes = null,
         public_token = null, anonymised_at = now()
   where client_id = p_client_id and anonymised_at is null;
  update change_log set old_value = null, new_value = null
   where entity = 'client' and entity_id = p_client_id;
  update orders set notes = null where client_id = p_client_id;
  update payment set notes = null where client_id = p_client_id;
  perform set_config('app.scrub', 'off', true);
end $fn$;

-- ---------------------------------------------------------------------
-- 6. Patron page: the one narrow public read
-- ---------------------------------------------------------------------

create function get_patron_view(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare c client%rowtype; result jsonb;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into c from client
   where public_token = p_token and deleted_at is null and anonymised_at is null;
  if not found then return null; end if;
  update client set last_viewed_at = now() where client_id = c.client_id;

  with ords as (
    select o.order_id, o.order_date, o.status, a.total_cost, a.paid, a.due, a.price_pending,
           coalesce((select sum(p.amount) from payment p
                      where p.order_id = o.order_id and p.type = 'Advance' and p.deleted_at is null), 0) as advance
      from orders o join order_allocation a on a.order_id = o.order_id
     where o.client_id = c.client_id and o.deleted_at is null and o.status <> 'Cancelled'
       and (o.status = 'Active' or coalesce(a.due, 0) > 0)
  ), shaped as (
    select ords.*, (greatest(ords.paid - least(ords.advance, ords.paid), 0) <= 0) as show_costs from ords
  ), one as (
    select s.order_id, s.order_date,
           jsonb_build_object(
             'order_id', s.order_id, 'order_date', s.order_date, 'status', s.status,
             'price_pending', s.price_pending, 'total', s.total_cost, 'advance', s.advance,
             'due', s.due, 'show_garment_costs', s.show_costs,
             'garments', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'type', gt.name,
                        'status', case when g.status in ('Received','Cutting','Stitching','Trial') then 'In progress'
                                       when g.status = 'Ready' then 'Ready for pickup' else 'Delivered' end,
                        'due_date', g.due_date,
                        'cost', case when s.show_costs then g.garment_cost end) order by g.garment_id)
                 from garment g join garment_type gt on gt.garment_type_id = g.garment_type_id
                where g.order_id = s.order_id and g.deleted_at is null and g.status <> 'Cancelled'), '[]'::jsonb)
           ) as j, s.due
      from shaped s
  )
  select jsonb_build_object(
           'client_name', c.client_name, 'as_of', now(),
           'shop', coalesce((select value from shop_setting where key = 'shop_contact'), '{}'::jsonb),
           'total_due', coalesce(sum(greatest(due, 0)), 0),
           'orders', coalesce(jsonb_agg(j order by order_date desc), '[]'::jsonb))
    into result from one;
  return result;
end $fn$;

-- ---------------------------------------------------------------------
-- 7. Access: a limited role for the Worker (create it first in the provider console:
--    create role app_worker login password '...'; )
-- ---------------------------------------------------------------------

do $acl$
begin
  if exists (select 1 from pg_roles where rolname = 'app_worker') then
    revoke all on all tables in schema public from app_worker;
    revoke all on all functions in schema public from public;
    grant select on all tables in schema public to app_worker;
    grant insert (client_name, phone_no, address, notes) on client to app_worker;
    grant update (client_name, phone_no, address, notes) on client to app_worker;
    grant insert, update on garment_type to app_worker;
    grant insert, update, delete on operator_credential, recovery_code, shop_setting to app_worker;
    grant execute on function create_order(bigint, jsonb, timestamptz, numeric, text, jsonb, jsonb, uuid),
      record_payment(bigint, numeric, bigint, text, timestamptz, text, uuid),
      record_refund(bigint, bigint, bigint, numeric, text, timestamptz, text, uuid),
      revoke_payment(bigint, text), set_garment_status(bigint[], text, text),
      record_handover(bigint, bigint[], jsonb), cancel_order(bigint, text),
      update_garment(bigint, jsonb), rotate_patron_token(bigint), anonymise_client(bigint),
      get_patron_view(text) to app_worker;
  end if;
end $acl$;

-- ---------------------------------------------------------------------
-- 8. Starter data (edit freely)
-- ---------------------------------------------------------------------

insert into shop_setting(key, value) values
  ('shop_contact', '{"name": "Your shop name", "phone": ""}'::jsonb);

insert into garment_type(name, measurement_fields) values
  ('Saree blouse', '[
    {"field":"bust","label":"Bust","group":"Upper body","unit":"in"},
    {"field":"under_bust","label":"Under bust","group":"Upper body","unit":"in"},
    {"field":"waist","label":"Waist","group":"Upper body","unit":"in"},
    {"field":"shoulder","label":"Shoulder","group":"Upper body","unit":"in"},
    {"field":"armhole","label":"Armhole","group":"Upper body","unit":"in"},
    {"field":"blouse_length","label":"Blouse length","group":"Lengths and neck","unit":"in"},
    {"field":"sleeve_length","label":"Sleeve length","group":"Lengths and neck","unit":"in"},
    {"field":"front_neck","label":"Front neck depth","group":"Lengths and neck","unit":"in"},
    {"field":"back_neck","label":"Back neck depth","group":"Lengths and neck","unit":"in"}]'::jsonb);

commit;
