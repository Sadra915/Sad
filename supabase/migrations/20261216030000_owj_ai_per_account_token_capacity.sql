-- Owj AI per-account token capacity and a higher provider-wide safety ceiling.
create or replace function public.consume_owj_ai_quota(
  p_quota_key text, p_max_requests integer, p_max_tokens integer, p_reserved_tokens integer default 4500
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.owj_ai_daily_usage%rowtype; v_period date := private.owj_ai_period_start(now());
begin
  if p_reserved_tokens > p_max_tokens then return jsonb_build_object('allowed', false); end if;
  if length(coalesce(p_quota_key,'')) <> 64 or p_max_requests < 1 or p_max_requests > 5000
    or p_max_tokens < 1 or p_max_tokens > 2500000 or p_reserved_tokens < 1 or p_reserved_tokens > 5000 then
    raise exception 'invalid quota parameters';
  end if;
  insert into private.owj_ai_daily_usage(quota_key, usage_day, requests, reserved_tokens)
  values (p_quota_key, v_period, 1, p_reserved_tokens)
  on conflict (quota_key, usage_day) do update
    set requests = private.owj_ai_daily_usage.requests + 1,
        reserved_tokens = private.owj_ai_daily_usage.reserved_tokens + p_reserved_tokens, updated_at = now()
    where private.owj_ai_daily_usage.requests < p_max_requests
      and private.owj_ai_daily_usage.reserved_tokens + p_reserved_tokens <= p_max_tokens
  returning * into v_row;
  if not found then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true,
    'remaining_requests', greatest(0, p_max_requests - v_row.requests),
    'remaining_tokens', greatest(0, p_max_tokens - v_row.reserved_tokens),
    'period_resets_at', (v_period + 3)::text || 'T00:00:00Z');
end; $$;
revoke all on function public.consume_owj_ai_quota(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_owj_ai_quota(text, integer, integer, integer) to service_role;

create or replace function public.consume_owj_ai_minute_quota(
  p_quota_key text, p_max_requests integer, p_max_tokens integer, p_reserved_tokens integer default 4500
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.owj_ai_minute_usage%rowtype;
begin
  if length(coalesce(p_quota_key,'')) <> 64 or p_max_requests < 1 or p_max_requests > 30
    or p_max_tokens < 1 or p_max_tokens > 150000 or p_reserved_tokens < 1 or p_reserved_tokens > 5000
    or p_reserved_tokens > p_max_tokens then raise exception 'invalid minute quota parameters'; end if;
  insert into private.owj_ai_minute_usage(quota_key, minute_bucket, requests, reserved_tokens)
  values (p_quota_key, date_trunc('minute', now()), 1, p_reserved_tokens)
  on conflict (quota_key, minute_bucket) do update
    set requests = private.owj_ai_minute_usage.requests + 1,
        reserved_tokens = private.owj_ai_minute_usage.reserved_tokens + p_reserved_tokens, updated_at = now()
    where private.owj_ai_minute_usage.requests < p_max_requests
      and private.owj_ai_minute_usage.reserved_tokens + p_reserved_tokens <= p_max_tokens
  returning * into v_row;
  if not found then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'remaining_requests', greatest(0, p_max_requests - v_row.requests));
end; $$;
revoke all on function public.consume_owj_ai_minute_quota(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_owj_ai_minute_quota(text, integer, integer, integer) to service_role;
