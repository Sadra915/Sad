-- Private-to-owner persistent AI transcript storage. Only the Edge Function service role can access these rows.
create table if not exists public.owj_ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'گفت‌وگوی تازه' check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.owj_ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.owj_ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists owj_ai_conversations_user_updated_idx
  on public.owj_ai_conversations(user_id, updated_at desc);
create index if not exists owj_ai_messages_conversation_created_idx
  on public.owj_ai_messages(conversation_id, created_at);
alter table public.owj_ai_conversations enable row level security;
alter table public.owj_ai_messages enable row level security;
revoke all on table public.owj_ai_conversations, public.owj_ai_messages from public, anon, authenticated;
grant all on table public.owj_ai_conversations, public.owj_ai_messages to service_role;
