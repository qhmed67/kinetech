-- Course orders — booking requests confirmed manually on WhatsApp.
-- No gateway and no shipping: the price is snapshotted from courses at
-- creation, and only the service role can write. An order is NOT an
-- enrollment; admins still grant course access after payment.

do $$ begin
  create type course_order_status as enum (
    'new', 'contacted', 'confirmed', 'paid', 'completed', 'cancelled'
  );
exception when duplicate_object then null; end $$;

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^KT-[A-Z0-9]{6}$'),
  user_id uuid references profiles(id) on delete set null,
  course_id uuid references courses(id) on delete set null,
  course_slug text not null,
  course_title text not null,
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  whatsapp text not null check (whatsapp ~ '^[1-9][0-9]{7,14}$'),
  email citext not null,
  note text check (note is null or char_length(note) <= 500),
  price_cents int not null check (price_cents > 0),
  status course_order_status not null default 'new',
  idempotency_key uuid not null unique,
  telegram_chat_id text,
  telegram_message_id text,
  telegram_notified_at timestamptz,
  telegram_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_user_created_idx on orders (user_id, created_at desc);
create index if not exists orders_status_created_idx on orders (status, created_at desc);
create index if not exists orders_whatsapp_idx on orders (whatsapp);

-- One live order per learner/course. Cancelling frees the slot; completed
-- orders stay closed because access is already part of the course record.
create unique index if not exists orders_one_live_per_course
  on orders (user_id, course_id)
  where status <> 'cancelled' and user_id is not null and course_id is not null;

create table if not exists order_events (
  id bigserial primary key,
  order_id uuid not null references orders(id) on delete cascade,
  from_status course_order_status,
  to_status course_order_status not null,
  actor text not null,
  actor_id uuid,
  note text,
  at timestamptz not null default now()
);

create index if not exists order_events_order_at_idx on order_events (order_id, at);

create table if not exists telegram_staff (
  telegram_user_id bigint primary key,
  name text,
  role text not null default 'staff' check (role in ('staff', 'admin')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists order_rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0 check (count >= 0),
  primary key (key, window_start)
);

alter table orders enable row level security;
alter table order_events enable row level security;
alter table telegram_staff enable row level security;
alter table order_rate_limits enable row level security;

revoke all on table orders, order_events, telegram_staff, order_rate_limits from anon, authenticated;
-- Column grants, not table grants: a student can read their own row but never
-- the Telegram chat/message ids, the idempotency key or the internal error.
grant select (
  id, code, user_id, course_id, course_slug, course_title, customer_name,
  whatsapp, email, note, price_cents, status, created_at, updated_at
) on orders to authenticated;
grant select (id, order_id, from_status, to_status, actor, note, at)
  on order_events to authenticated;
grant select (telegram_user_id, name, role, active, created_at)
  on telegram_staff to authenticated;

drop policy if exists "read own orders" on orders;
create policy "read own orders" on orders for select to authenticated
using (user_id = auth.uid() or is_admin());

drop policy if exists "read own order events" on order_events;
create policy "read own order events" on order_events for select to authenticated
using (
  is_admin()
  or exists (select 1 from orders o where o.id = order_events.order_id and o.user_id = auth.uid())
);

drop policy if exists "admins read telegram staff" on telegram_staff;
create policy "admins read telegram staff" on telegram_staff for select to authenticated
using (is_admin());

-- One state machine for the web admin and the Telegram bot. The row lock
-- makes two simultaneous button presses resolve to one applied transition.
create or replace function apply_order_transition(
  p_code text,
  p_to course_order_status,
  p_actor text,
  p_note text default null,
  p_actor_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_order orders;
  previous course_order_status;
  allowed boolean;
begin
  select * into current_order from orders where code = upper(trim(p_code)) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  previous := current_order.status;
  if previous = p_to then
    return jsonb_build_object(
      'ok', true, 'applied', false, 'status', previous, 'previous', previous,
      'id', current_order.id
    );
  end if;

  allowed := case previous
    when 'new' then p_to in ('contacted', 'confirmed', 'paid', 'cancelled')
    when 'contacted' then p_to in ('confirmed', 'paid', 'cancelled')
    when 'confirmed' then p_to in ('paid', 'cancelled')
    when 'paid' then p_to in ('completed', 'cancelled')
    else false
  end;

  if not allowed then
    return jsonb_build_object(
      'ok', false, 'error', 'invalid_transition', 'status', previous
    );
  end if;

  update orders
     set status = p_to, updated_at = now()
   where id = current_order.id;

  insert into order_events (order_id, from_status, to_status, actor, actor_id, note)
  values (
    current_order.id, previous, p_to,
    left(coalesce(nullif(trim(p_actor), ''), 'system'), 80),
    p_actor_id,
    left(nullif(trim(p_note), ''), 500)
  );

  return jsonb_build_object(
    'ok', true, 'applied', true, 'status', p_to, 'previous', previous,
    'id', current_order.id
  );
end;
$$;

revoke all on function apply_order_transition(text, course_order_status, text, text, uuid) from public;
grant execute on function apply_order_transition(text, course_order_status, text, text, uuid) to service_role;

create or replace function bump_order_rate_limit(
  p_key text,
  p_window_start timestamptz,
  p_limit int
) returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  hits int;
begin
  if p_key = '' or p_window_start is null or p_limit < 1 then
    raise exception 'invalid rate limit input';
  end if;

  insert into order_rate_limits (key, window_start, count)
  values (left(p_key, 160), p_window_start, 1)
  on conflict (key, window_start)
  do update set count = order_rate_limits.count + 1
  returning count into hits;

  return hits;
end;
$$;

revoke all on function bump_order_rate_limit(text, timestamptz, int) from public;
grant execute on function bump_order_rate_limit(text, timestamptz, int) to service_role;
