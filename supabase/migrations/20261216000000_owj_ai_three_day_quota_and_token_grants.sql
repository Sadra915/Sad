-- Owj AI token quota: fixed three-day windows and administrator token grants.
create or replace function private.owj_ai_period_start(p_at timestamptz default now())
returns date
language sql
immutable
set search_path = ''
as $$
  select date '2026-01-01'
    + ((timezone('utc', p_at)::date - date '2026-01-01') / 3) * 3;
$$;
revoke all on function private.owj_ai_period_start(timestamptz) from public, anon, authenticated;

create or replace function public.consume_owj_ai_quota(
  p_quota_key text,
  p_max_requests integer,
  p_max_tokens integer,
  p_reserved_tokens integer default 1000
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row private.owj_ai_daily_usage%rowtype;
  v_period date := private.owj_ai_period_start(now());
begin
  if p_reserved_tokens > p_max_tokens then return jsonb_build_object('allowed', false); end if;
  if length(coalesce(p_quota_key,'')) <> 64
    or p_max_requests < 1 or p_max_requests > 100
    or p_max_tokens < 1 or p_max_tokens > 250000
    or p_reserved_tokens < 1 or p_reserved_tokens > 5000 then
    raise exception 'invalid quota parameters';
  end if;
  insert into private.owj_ai_daily_usage(quota_key, usage_day, requests, reserved_tokens)
  values (p_quota_key, v_period, 1, p_reserved_tokens)
  on conflict (quota_key, usage_day) do update
    set requests = private.owj_ai_daily_usage.requests + 1,
        reserved_tokens = private.owj_ai_daily_usage.reserved_tokens + p_reserved_tokens,
        updated_at = now()
    where private.owj_ai_daily_usage.requests < p_max_requests
      and private.owj_ai_daily_usage.reserved_tokens + p_reserved_tokens <= p_max_tokens
  returning * into v_row;
  if not found then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'remaining_requests', greatest(0, p_max_requests - v_row.requests),
    'period_resets_at', (v_period + 3)::text || 'T00:00:00Z');
end;
$$;
revoke all on function public.consume_owj_ai_quota(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_owj_ai_quota(text, integer, integer, integer) to service_role;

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
  set reserved_tokens = greatest(0, reserved_tokens - p_reserved_tokens) + p_actual_tokens,
      updated_at = now()
  where quota_key = p_quota_key
    and usage_day = private.owj_ai_period_start(now());
end;
$$;
revoke all on function public.settle_owj_ai_quota(text, integer, integer) from public, anon, authenticated;
grant execute on function public.settle_owj_ai_quota(text, integer, integer) to service_role;

create table if not exists private.owj_ai_token_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  token_amount integer not null check (token_amount between 1 and 100000),
  reason text not null check (length(reason) between 5 and 1000),
  granted_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists owj_ai_token_grants_user_period_idx
  on private.owj_ai_token_grants(user_id, period_start);
revoke all on private.owj_ai_token_grants from public, anon, authenticated;

create or replace function public.get_owj_ai_token_bonus(p_user_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  select coalesce(sum(token_amount), 0)::integer
  from private.owj_ai_token_grants
  where user_id = p_user_id
    and period_start = private.owj_ai_period_start(now());
$$;
revoke all on function public.get_owj_ai_token_bonus(uuid) from public, anon, authenticated;
grant execute on function public.get_owj_ai_token_bonus(uuid) to service_role;

create or replace function public.grant_owj_ai_tokens(
  p_user_id uuid,
  p_tokens integer,
  p_reason text,
  p_admin_id uuid
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_total integer;
begin
  if p_user_id is null or p_admin_id is null or p_tokens < 1 or p_tokens > 100000
    or length(coalesce(p_reason,'')) < 5 or length(p_reason) > 1000 then
    raise exception 'invalid AI token grant';
  end if;
  insert into private.owj_ai_token_grants(user_id, period_start, token_amount, reason, granted_by)
  values (p_user_id, private.owj_ai_period_start(now()), p_tokens, p_reason, p_admin_id);
  select coalesce(sum(token_amount),0)::integer into v_total
  from private.owj_ai_token_grants
  where user_id = p_user_id and period_start = private.owj_ai_period_start(now());
  return v_total;
end;
$$;
revoke all on function public.grant_owj_ai_tokens(uuid, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.grant_owj_ai_tokens(uuid, integer, text, uuid) to service_role;


-- Per-account long-term assistant memory. Only server-role RPCs can read or mutate it.
create table if not exists private.owj_ai_user_memory (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  memory_summary text not null default '',
  updated_at timestamptz not null default now(),
  check (display_name is null or length(display_name) <= 40),
  check (length(memory_summary) <= 1800)
);
revoke all on private.owj_ai_user_memory from public, anon, authenticated;

create or replace function public.get_owj_ai_memory(p_user_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce((select jsonb_build_object(
    'display_name', display_name,
    'memory_summary', memory_summary,
    'updated_at', updated_at
  ) from private.owj_ai_user_memory where user_id = p_user_id), '{}'::jsonb);
$$;
revoke all on function public.get_owj_ai_memory(uuid) from public, anon, authenticated;
grant execute on function public.get_owj_ai_memory(uuid) to service_role;

create or replace function public.save_owj_ai_memory(
  p_user_id uuid,
  p_display_name text,
  p_memory_summary text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or length(coalesce(p_display_name,'')) > 40
    or length(coalesce(p_memory_summary,'')) > 1800 then
    raise exception 'invalid assistant memory';
  end if;
  insert into private.owj_ai_user_memory(user_id, display_name, memory_summary, updated_at)
  values (p_user_id, nullif(btrim(p_display_name),''), coalesce(p_memory_summary,''), now())
  on conflict (user_id) do update
    set display_name = coalesce(nullif(btrim(excluded.display_name),''), private.owj_ai_user_memory.display_name),
        memory_summary = excluded.memory_summary,
        updated_at = now();
end;
$$;
revoke all on function public.save_owj_ai_memory(uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_owj_ai_memory(uuid, text, text) to service_role;

create or replace function public.clear_owj_ai_memory(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.owj_ai_user_memory where user_id = p_user_id;
$$;
revoke all on function public.clear_owj_ai_memory(uuid) from public, anon, authenticated;
grant execute on function public.clear_owj_ai_memory(uuid) to service_role;


-- AI chat abuse reports are visible only to authenticated moderation staff.
create table if not exists public.owj_ai_moderation_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  excerpt text not null check (length(excerpt) <= 300),
  matched_terms text[] not null default '{}',
  strike_count integer not null check (strike_count >= 1),
  blocked_until timestamptz,
  status text not null default 'new' check (status in ('new','reviewed','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz
);
create index if not exists owj_ai_moderation_reports_status_created_idx
  on public.owj_ai_moderation_reports(status, created_at desc);
alter table public.owj_ai_moderation_reports enable row level security;
revoke all on public.owj_ai_moderation_reports from public, anon, authenticated;
grant select, update on public.owj_ai_moderation_reports to authenticated;
create policy "AI abuse reports visible to moderators"
  on public.owj_ai_moderation_reports for select to authenticated
  using (private.is_admin());
create policy "AI abuse reports reviewed by moderators"
  on public.owj_ai_moderation_reports for update to authenticated
  using (private.is_admin()) with check (private.is_admin());

create table if not exists private.owj_ai_user_blocks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  strike_count integer not null default 0 check (strike_count >= 0),
  strike_period_start date not null,
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);
revoke all on private.owj_ai_user_blocks from public, anon, authenticated;

create or replace function public.get_owj_ai_block_status(p_user_id uuid)
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  select blocked_until from private.owj_ai_user_blocks
  where user_id = p_user_id and blocked_until > now();
$$;
revoke all on function public.get_owj_ai_block_status(uuid) from public, anon, authenticated;
grant execute on function public.get_owj_ai_block_status(uuid) to service_role;

create or replace function public.register_owj_ai_abuse(
  p_user_id uuid,
  p_excerpt text,
  p_matched_terms text[],
  p_quota_key text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date := private.owj_ai_period_start(now());
  v_strikes integer;
  v_blocked_until timestamptz;
  v_report_id uuid;
  v_admin record;
begin
  if p_user_id is null or length(coalesce(p_excerpt,'')) > 300
    or cardinality(coalesce(p_matched_terms, array[]::text[])) < 1
    or cardinality(p_matched_terms) > 8
    or length(coalesce(p_quota_key,'')) <> 64 then
    raise exception 'invalid AI moderation event';
  end if;

  insert into private.owj_ai_user_blocks(user_id, strike_count, strike_period_start, blocked_until, updated_at)
  values (p_user_id, 1, v_period, null, now())
  on conflict (user_id) do update
    set strike_count = case
          when private.owj_ai_user_blocks.strike_period_start = v_period
            then private.owj_ai_user_blocks.strike_count + 1
          else 1 end,
        strike_period_start = v_period,
        blocked_until = case
          when private.owj_ai_user_blocks.strike_period_start = v_period
            and private.owj_ai_user_blocks.strike_count + 1 >= 2
            then now() + interval '24 hours'
          else private.owj_ai_user_blocks.blocked_until end,
        updated_at = now()
  returning strike_count, blocked_until into v_strikes, v_blocked_until;

  if v_strikes >= 2 then
    insert into private.owj_ai_daily_usage(quota_key, usage_day, requests, reserved_tokens)
    values (p_quota_key, v_period, 100, 250000)
    on conflict (quota_key, usage_day) do update
      set requests = 100, reserved_tokens = 250000, updated_at = now();
  end if;

  insert into public.owj_ai_moderation_reports(user_id, excerpt, matched_terms, strike_count, blocked_until)
  values (p_user_id, left(p_excerpt,300), p_matched_terms, v_strikes, v_blocked_until)
  returning id into v_report_id;

  for v_admin in
    select au.user_id from public.admin_users au where au.role in ('owner','admin','moderator')
  loop
    insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
    values (
      v_admin.user_id, 'system', 'ai_moderation', v_report_id,
      'گزارش رفتار نامناسب در دستیار اوج',
      case when v_strikes >= 2
        then 'کاربر پس از تکرار توهین، دسترسی به دستیار اوج را برای ۲۴ ساعت از دست داد و سهمیهٔ سه‌روزهٔ هوش مصنوعی او مصرف شد.'
        else 'یک پیام دارای واژه‌های توهین‌آمیز شناسایی شد؛ اخطار اولیه برای کاربر ثبت شد.' end
    );
  end loop;

  return jsonb_build_object('strikes', v_strikes, 'blocked_until', v_blocked_until, 'report_id', v_report_id);
end;
$$;
revoke all on function public.register_owj_ai_abuse(uuid, text, text[], text) from public, anon, authenticated;
grant execute on function public.register_owj_ai_abuse(uuid, text, text[], text) to service_role;
