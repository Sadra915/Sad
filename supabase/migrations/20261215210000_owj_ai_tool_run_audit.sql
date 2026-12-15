create table if not exists public.owj_ai_tool_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references auth.users(id) on delete set null,
  conversation_id uuid null references public.owj_ai_conversations(id) on delete set null,
  tool_name text not null check (tool_name in ('get_weather','search_web','search_owj_knowledge','unknown')),
  arguments jsonb not null default '{}'::jsonb,
  result_summary text,
  status text not null check (status in ('success','error','blocked')),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  created_at timestamptz not null default now()
);
alter table public.owj_ai_tool_runs enable row level security;
revoke all on public.owj_ai_tool_runs from anon, authenticated;
create index if not exists owj_ai_tool_runs_created_at_idx on public.owj_ai_tool_runs(created_at desc);

alter table public.owj_ai_tool_runs drop constraint if exists owj_ai_tool_runs_tool_name_check;
alter table public.owj_ai_tool_runs add constraint owj_ai_tool_runs_tool_name_check
  check (tool_name in ('get_weather','search_web','search_owj_knowledge','unknown'));
