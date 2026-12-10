-- KineTech banned-flag lock — run anytime (additive triggers only).
--
-- Hole: profiles.banned (20261014) never got the lock treatment that role
-- (20261007/20261008) and email (20261012) have. The "update own profile"
-- RLS policy pins only role; a banned student could PATCH their own row
-- via PostgREST with banned=false and immediately pass the request_play
-- ban check again — the admin's suspension defeated by the suspended.
--
-- Fix mirrors lock_role_change precisely: non-admins may never flip the
-- flag in either direction. Admins (is_admin) and the panel's setBanned
-- path are unaffected. Inserts are pinned to false for non-admins too
-- (handle_new_auth_user already inserts the default; this closes direct
-- PostgREST inserts that specify banned explicitly).
--
-- Verify after applying:
--   select tgname from pg_trigger where tgrelid = 'profiles'::regclass
--     and tgname like 'trg_lock_banned%';
--   -- expect 2 rows. Then, as a banned student JWT, attempt:
--   --   PATCH /rest/v1/profiles?id=eq.<self> {"banned": false}
--   -- expect a 400 'banned change denied' error, not success.

create or replace function lock_banned_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.banned is distinct from new.banned and not is_admin() then
    raise exception 'banned change denied';
  end if;
  return new;
end $$;

drop trigger if exists trg_lock_banned on profiles;
create trigger trg_lock_banned before update of banned on profiles
for each row execute function lock_banned_change();

create or replace function lock_banned_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.banned is distinct from false and not is_admin() then
    raise exception 'banned assignment denied';
  end if;
  return new;
end $$;

drop trigger if exists trg_lock_banned_insert on profiles;
create trigger trg_lock_banned_insert before insert on profiles
for each row execute function lock_banned_insert();
