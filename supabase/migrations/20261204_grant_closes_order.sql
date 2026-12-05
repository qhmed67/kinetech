-- ============ 1. an admin grant closes the linked order ============
-- The ticket is the student's view of the same purchase. When an admin
-- grants the course directly (the usual path after a WhatsApp payment)
-- the booking was never moved past 'new', so the ticket still read
-- "New request" while the course already sat in the dashboard.
-- Any live order for that pair becomes 'completed' and the move is
-- recorded in order_events so the admin timeline stays truthful.
-- Security definer: enrollments accepts admin writes through RLS, but
-- orders is service-role only.
-- The event row needs the status from before the update, so the rows are
-- locked first and the move is derived from that snapshot. A row that is
-- already 'completed' still matches the UPDATE without changing it, so the
-- insert filters on the previous status instead of trusting the update.
create or replace function close_order_on_grant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  with live as (
    select id, status from orders
     where user_id = new.user_id
       and course_id = new.course_id
       and status <> 'cancelled'
     for update
  ), moved as (
    update orders o set status = 'completed', updated_at = now()
      from live l where o.id = l.id
    returning o.id
  )
  insert into order_events (order_id, from_status, to_status, actor, actor_id)
  select l.id, l.status, 'completed', 'admin-grant', auth.uid()
    from live l join moved m on m.id = l.id
   where l.status <> 'completed';
  return new;
end $$;

drop trigger if exists close_order_on_grant on enrollments;
create trigger close_order_on_grant
  after insert on enrollments
  for each row execute function close_order_on_grant();

-- Orders placed before this migration keep an open ticket while their course
-- is already granted. The trigger only fires on new grants, so reconcile once
-- here; from_status stays null because the move is not tied to a live grant.
create temp table _stale_orders on commit drop as
select o.id from orders o
  join enrollments e on e.user_id = o.user_id and e.course_id = o.course_id
 where o.status <> 'cancelled';

update orders set status = 'completed', updated_at = now()
 where id in (select id from _stale_orders);

insert into order_events (order_id, from_status, to_status, actor)
select id, null, 'completed', 'admin-grant' from _stale_orders;

-- ============ 2. admin revoke wipes exam work through one RPC ============
-- 20261035 revoked delete on exam_results from authenticated, so the client
-- delete ran into a permission error and the whole revoke threw — even
-- though admin_revoke_course_data had already removed the grant. One
-- security-definer function makes the wipe atomic and admin-only.
create or replace function admin_revoke_exam_data(p_user uuid, p_course uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  delete from exam_results
   where user_id = p_user
     and video_id in (select id from videos where course_id = p_course);
end $$;

revoke all on function public.admin_revoke_exam_data(uuid, uuid) from public, anon;
grant execute on function public.admin_revoke_exam_data(uuid, uuid) to authenticated;