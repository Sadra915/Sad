-- Failed provider requests release both reserved tokens and their request slot.
create or replace function public.settle_owj_ai_quota(
  p_quota_key text,
  p_reserved_tokens integer,
  p_actual_tokens integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if length(coalesce(p_quota_key,'')) <> 64
    or p_reserved_tokens < 1 or p_reserved_tokens > 10000
    or p_actual_tokens < 0 or p_actual_tokens > 10000 then
    raise exception 'invalid quota settlement';
  end if;
  update private.owj_ai_daily_usage
  set requests = case when p_actual_tokens = 0 then greatest(0, requests - 1) else requests end,
      reserved_tokens = greatest(0, reserved_tokens - p_reserved_tokens) + p_actual_tokens,
      updated_at = now()
  where quota_key = p_quota_key
    and usage_day = private.owj_ai_period_start(now());
end;
$$;
revoke all on function public.settle_owj_ai_quota(text, integer, integer) from public, anon, authenticated;
grant execute on function public.settle_owj_ai_quota(text, integer, integer) to service_role;
