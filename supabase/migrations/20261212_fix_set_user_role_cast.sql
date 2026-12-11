-- KineTech head admin fix — run anytime (replaces one function).
--
-- profiles.role is the user_role ENUM, not text: assigning the text
-- parameter p_role directly raised 42804 at runtime, so
-- admin_set_user_role never actually updated anyone (the head-admin
-- grant worked because it assigns the literal 'admin', which coerces).
-- Cast explicitly so promotion works as intended.

create or replace function admin_set_user_role(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v_caller uuid := auth.uid(); v_target uuid;
begin
  if not is_head_admin() then raise exception 'head admin only'; end if;
  if p_role not in ('admin', 'student') then raise exception 'invalid role'; end if;
  select id into v_target from public.profiles where lower(email::text) = lower(p_email);
  if v_target is null then raise exception 'user not found'; end if;
  if v_target = v_caller then raise exception 'cannot change your own role'; end if;
  if exists (select 1 from public.profiles where id = v_target and is_head_admin) then
    raise exception 'cannot demote a head admin';
  end if;
  update public.profiles set role = p_role::public.user_role where id = v_target;
end $$;
