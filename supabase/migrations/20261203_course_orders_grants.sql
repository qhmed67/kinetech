-- The order functions are service-role only. A function is executable by
-- PUBLIC by default, so table-level REVOKEs in the base migration are not
-- enough: anon/authenticated would still be able to force order transitions
-- or write rate-limit rows through PostgREST.

revoke all on function public.apply_order_transition(text, public.course_order_status, text, text, uuid)
  from public, anon, authenticated;
revoke all on function public.bump_order_rate_limit(text, timestamptz, integer)
  from public, anon, authenticated;

grant execute on function public.apply_order_transition(text, public.course_order_status, text, text, uuid)
  to service_role;
grant execute on function public.bump_order_rate_limit(text, timestamptz, integer)
  to service_role;
