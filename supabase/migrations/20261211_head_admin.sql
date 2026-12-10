-- KineTech head admin — run anytime (additive).
--
-- Before this migration, promoting an admin meant a manual SQL update.
-- Now a designated head admin can promote/demote by email from the panel:
--   select admin_set_user_role('student@example.com', 'admin');
--   select admin_set_head_admin('student@example.com', true);
--
-- Rules:
--  * is_head_admin is a profiles flag; heads also count as admins
--    (is_admin() now includes them, so every existing admin gate works).
--  * The owner account bootstraps itself: the existing profile whose
--    email is the owner's becomes head in this file.
--  * Role changes require a head admin at the TRIGGER level too
--    (lock_role_change tightened from is_admin() to is_head_admin()),
--    so a regular admin cannot self-promote anyone via direct API.
--  * Nobody can change their own role/head flag through the RPCs, and a
--    head admin cannot be demoted by the role RPC.

alter table public.profiles
  add column if not exists is_head_admin boolean not null default false;

-- Bootstrap: the owner's existing account becomes head admin.
update public.profiles
   set is_head_admin = true, role = 'admin'
 where lower(email::text) = 'ahmedalmslm74@gmail.com';

create or replace function is_head_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_head_admin);
$$;

-- Heads are admins everywhere the old check runs.
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and (role = 'admin' or is_head_admin)
  );
$$;

-- Role lock, tightened: only a head admin may change roles now.
create or replace function lock_role_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role is distinct from new.role and not is_head_admin() then
    raise exception 'role change denied';
  end if;
  return new;
end $$;

drop trigger if exists trg_lock_role on profiles;
create trigger trg_lock_role before update of role on profiles
for each row execute function lock_role_change();

-- The head flag itself is locked the same way.
create or replace function lock_head_admin_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_head_admin is distinct from new.is_head_admin and not is_head_admin() then
    raise exception 'head admin change denied';
  end if;
  return new;
end $$;

drop trigger if exists trg_lock_head_admin on profiles;
create trigger trg_lock_head_admin before update of is_head_admin on profiles
for each row execute function lock_head_admin_change();

create or replace function lock_head_admin_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_head_admin and not is_head_admin() then
    raise exception 'head admin assignment denied';
  end if;
  return new;
end $$;

drop trigger if exists trg_lock_head_admin_insert on profiles;
create trigger trg_lock_head_admin_insert before insert on profiles
for each row execute function lock_head_admin_insert();

-- Promote/demote any account by email. Head admin only.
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
  update public.profiles set role = p_role where id = v_target;
end $$;

-- Grant/revoke head admin by email. Head admin only, never on yourself.
create or replace function admin_set_head_admin(p_email text, p_is_head boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_caller uuid := auth.uid(); v_target uuid;
begin
  if not is_head_admin() then raise exception 'head admin only'; end if;
  select id into v_target from public.profiles where lower(email::text) = lower(p_email);
  if v_target is null then raise exception 'user not found'; end if;
  if v_target = v_caller then raise exception 'cannot change your own head status'; end if;
  update public.profiles
     set is_head_admin = p_is_head,
         role = case when p_is_head then 'admin' else role end
   where id = v_target;
end $$;
