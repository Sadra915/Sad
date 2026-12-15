create table if not exists private.owj_ai_minute_usage (
  quota_key text not null,
  minute_bucket timestamptz not null,
  requests integer not null default 0 check (requests >= 0),
  reserved_tokens integer not null default 0 check (reserved_tokens >= 0),
  updated_at timestamptz not null default now(),
  primary key (quota_key, minute_bucket)
);
revoke all on private.owj_ai_minute_usage from public, anon, authenticated;

create or replace function public.consume_owj_ai_minute_quota(
  p_quota_key text,
  p_max_requests integer,
  p_max_tokens integer,
  p_reserved_tokens integer default 4500
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_row private.owj_ai_minute_usage%rowtype;
begin
  if length(coalesce(p_quota_key,'')) <> 64 or p_max_requests < 1 or p_max_requests > 10
    or p_max_tokens < 1 or p_max_tokens > 8000 or p_reserved_tokens < 1 or p_reserved_tokens > 8000
    or p_reserved_tokens > p_max_tokens then
    raise exception 'invalid minute quota parameters';
  end if;
  insert into private.owj_ai_minute_usage(quota_key, minute_bucket, requests, reserved_tokens)
  values (p_quota_key, date_trunc('minute', now()), 1, p_reserved_tokens)
  on conflict (quota_key, minute_bucket) do update
    set requests = private.owj_ai_minute_usage.requests + 1,
        reserved_tokens = private.owj_ai_minute_usage.reserved_tokens + p_reserved_tokens,
        updated_at = now()
    where private.owj_ai_minute_usage.requests < p_max_requests
      and private.owj_ai_minute_usage.reserved_tokens + p_reserved_tokens <= p_max_tokens
  returning * into v_row;
  if not found then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'remaining_requests', greatest(0, p_max_requests - v_row.requests));
end;
$$;
revoke all on function public.consume_owj_ai_minute_quota(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_owj_ai_minute_quota(text, integer, integer, integer) to service_role;
