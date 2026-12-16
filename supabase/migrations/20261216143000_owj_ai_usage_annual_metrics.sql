-- OWJ AI usage accounting and annual metrics
create table if not exists public.owj_ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references auth.users(id) on delete set null,
  model text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  total_tokens integer not null default 0 check (total_tokens >= 0),
  tool_calls integer not null default 0 check (tool_calls >= 0),
  status text not null default 'success' check (status in ('success','error','rate_limited')),
  created_at timestamptz not null default now()
);
create index if not exists owj_ai_usage_logs_created_at_idx on public.owj_ai_usage_logs(created_at desc);
create index if not exists owj_ai_usage_logs_user_created_idx on public.owj_ai_usage_logs(user_id,created_at desc);
alter table public.owj_ai_usage_logs enable row level security;
revoke all on table public.owj_ai_usage_logs from public,anon,authenticated;
grant all on table public.owj_ai_usage_logs to service_role;

create or replace function public.get_owj_annual_metrics()
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'year', extract(year from now())::integer,
    'page_views', (select count(*) from public.site_events where event_type='page_view' and created_at >= date_trunc('year',now())),
    'unique_sessions', (select count(distinct session_id) from public.site_events where event_type='page_view' and created_at >= date_trunc('year',now())),
    'ai', (select jsonb_build_object(
      'requests',count(*),
      'tokens',coalesce(sum(total_tokens),0),
      'toolCalls',coalesce(sum(tool_calls),0),
      'success',count(*) filter (where status='success'),
      'errors',count(*) filter (where status<>'success')
    ) from public.owj_ai_usage_logs where created_at >= date_trunc('year',now()))
  );
$$;
revoke all on function public.get_owj_annual_metrics() from public,anon,authenticated;
grant execute on function public.get_owj_annual_metrics() to service_role;
