create table if not exists public.owj_ai_bot_config (
  id smallint primary key check (id = 1),
  bot_user_id uuid not null unique references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  public_posts_enabled boolean not null default true,
  direct_messages_enabled boolean not null default true,
  require_dm_opt_in boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.owj_ai_bot_config enable row level security;
revoke all on public.owj_ai_bot_config from anon, authenticated;

create table if not exists public.owj_ai_dm_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  allow_ai_messages boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.owj_ai_dm_preferences enable row level security;
grant select, insert, update on public.owj_ai_dm_preferences to authenticated;
create policy "users manage own AI DM preference"
on public.owj_ai_dm_preferences for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

alter table public.owj_ai_tool_runs drop constraint if exists owj_ai_tool_runs_tool_name_check;
alter table public.owj_ai_tool_runs add constraint owj_ai_tool_runs_tool_name_check
  check (tool_name in ('get_weather','search_web','search_owj_knowledge','social_publish_post','social_send_dm','unknown'));

create table if not exists public.owj_ai_dm_replies (
  id uuid primary key default gen_random_uuid(),
  source_message_id uuid not null unique references public.direct_messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  bot_message_id uuid null references public.direct_messages(id) on delete set null,
  status text not null default 'processing' check (status in ('processing','sent','failed')),
  error_summary text,
  created_at timestamptz not null default now()
);
alter table public.owj_ai_dm_replies enable row level security;
revoke all on public.owj_ai_dm_replies from anon, authenticated;
create index if not exists owj_ai_dm_replies_created_at_idx on public.owj_ai_dm_replies(created_at desc);
