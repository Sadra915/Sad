create table if not exists private.username_login_rate_limits (
  key_hash text primary key check (length(key_hash) = 64),
  window_started_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  updated_at timestamptz not null default now()
);
revoke all on private.username_login_rate_limits from public, anon, authenticated;

create or replace function public.consume_username_login_limit(
  p_key_hash text,
  p_max_attempts integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer; v_started timestamptz;
begin
  if length(coalesce(p_key_hash,'')) <> 64 or p_max_attempts < 1 or p_max_attempts > 50 then
    raise exception 'invalid login quota parameters';
  end if;
  insert into private.username_login_rate_limits(key_hash, window_started_at, attempt_count)
  values (p_key_hash, now(), 1)
  on conflict (key_hash) do update
    set attempt_count = case
          when private.username_login_rate_limits.window_started_at < now() - interval '15 minutes' then 1
          else private.username_login_rate_limits.attempt_count + 1 end,
        window_started_at = case
          when private.username_login_rate_limits.window_started_at < now() - interval '15 minutes' then now()
          else private.username_login_rate_limits.window_started_at end,
        updated_at = now()
  returning attempt_count, window_started_at into v_count, v_started;
  return jsonb_build_object(
    'allowed', v_count <= p_max_attempts,
    'remaining_attempts', greatest(0, p_max_attempts - v_count),
    'retry_after_seconds', case when v_count > p_max_attempts then greatest(1, ceil(extract(epoch from (v_started + interval '15 minutes' - now())))::integer) else 0 end
  );
end;
$$;
revoke all on function public.consume_username_login_limit(text, integer) from public, anon, authenticated;
grant execute on function public.consume_username_login_limit(text, integer) to service_role;
