-- HAVA / OWJ Social Platform Expansion
-- Target: isolated Supabase development branch ONLY.
-- Do not apply to the production project until staging tests and owner approval pass.
-- This migration keeps public posts, comments and public-room messages immediate (approved on insert).
-- Moderation is report-driven: hide/restrict after review, not pre-publication.

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- Private authorization helpers: no client-facing API surface.
create or replace function private.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users a
    where a.user_id = (select auth.uid())
  );
$$;

-- Expand admin structure for least-privilege team access.
alter table public.admin_users
  add column if not exists role text not null default 'moderator',
  add column if not exists display_title text,
  add column if not exists permissions jsonb not null default '{}'::jsonb;

create or replace function private.has_admin_role(allowed_roles text[])
returns boolean
language sql stable security definer
set search_path = ''
as $
  select exists (
    select 1 from public.admin_users a
    where a.user_id = (select auth.uid())
      and a.role = any (allowed_roles)
  );
$;
grant execute on function private.has_admin_role(text[]) to authenticated;
revoke all on function private.has_admin_role(text[]) from public, anon;

alter table public.admin_users
  drop constraint if exists admin_users_role_check;
alter table public.admin_users
  add constraint admin_users_role_check
  check (role in ('owner', 'admin', 'moderator', 'support', 'ads_manager'));

-- Profiles: user-controlled appearance is separated from admin-granted trust marks.
alter table public.profiles
  add column if not exists profile_cover_path text,
  add column if not exists avatar_preset_slug text,
  add column if not exists avatar_frame_slug text,
  add column if not exists profile_theme_slug text,
  add column if not exists chat_theme_slug text,
  add column if not exists message_effect_slug text,
  add column if not exists is_private boolean not null default false,
  add column if not exists premium_expires_at timestamptz,
  add column if not exists contact_email_verified boolean not null default false;

-- The auth trigger creates a public profile. User metadata never decides trusted flags.
create or replace function public.handle_new_owj_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $
declare
  requested_username text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data->>'username', ''));
  if requested_username !~ '^[a-zA-Z0-9_]{3,24}create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() and (
    new.blue_tick is distinct from old.blue_tick or
    new.premium_tick is distinct from old.premium_tick or
    new.admin_tick is distinct from old.admin_tick or
    new.active_user is distinct from old.active_user or
    new.reputation is distinct from old.reputation or
    new.premium_expires_at is distinct from old.premium_expires_at or
    new.contact_email_verified is distinct from old.contact_email_verified
  ) then
    raise exception 'Trusted profile fields can only be changed by an administrator';
  end if;
  return new;
end;
$$;

-- Public content: immediate publishing, edit history and privacy modes.
alter table public.posts
  alter column status set default 'approved',
  alter column body set default '',
  alter column title set default 'گزارش تصویری',
  add column if not exists media_type text,
  add column if not exists media_size_bytes bigint,
  add column if not exists visibility text not null default 'public',
  add column if not exists comments_enabled boolean not null default true,
  add column if not exists view_count bigint not null default 0,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists published_at timestamptz not null default now(),
  add column if not exists location_label text;

alter table public.posts drop constraint if exists posts_body_check;
alter table public.posts add constraint posts_body_check
  check (char_length(body) <= 1500);

alter table public.posts drop constraint if exists posts_media_type_check;
alter table public.posts add constraint posts_media_type_check
  check (media_type is null or media_type in ('image', 'video'));

alter table public.posts drop constraint if exists posts_visibility_check;
alter table public.posts add constraint posts_visibility_check
  check (visibility in ('public', 'followers', 'private'));

alter table public.comments
  alter column status set default 'approved',
  add column if not exists parent_id uuid references public.comments(id) on delete cascade,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.chat_messages
  alter column status set default 'approved',
  alter column body set default '',
  add column if not exists reply_to_message_id uuid references public.chat_messages(id) on delete set null,
  add column if not exists media_path text,
  add column if not exists media_type text,
  add column if not exists media_size_bytes bigint,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check
  check (char_length(body) <= 1200 and (char_length(body) > 0 or media_path is not null));
alter table public.chat_messages drop constraint if exists chat_messages_media_type_check;
alter table public.chat_messages add constraint chat_messages_media_type_check
  check (media_type is null or media_type in ('image','video','audio','file'));

-- Social graph.
create table if not exists public.user_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followed_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint user_follows_not_self check (follower_id <> followed_id)
);
create index if not exists user_follows_followed_idx on public.user_follows(followed_id, created_at desc);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);

create or replace function private.is_blocked(user_a uuid, user_b uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $
begin
  if (select auth.uid()) is not null
     and (select auth.uid()) not in (user_a, user_b)
     and not private.is_admin() then
    raise exception 'Cannot inspect another pair of users';
  end if;
  return exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = user_a and b.blocked_id = user_b)
       or (b.blocker_id = user_b and b.blocked_id = user_a)
  );
end;
$;
grant execute on function private.is_blocked(uuid, uuid) to authenticated;
revoke all on function private.is_blocked(uuid, uuid) from public, anon;

create table if not exists public.post_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.post_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','laugh','wow','sad','support')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.comment_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  comment_id uuid not null references public.comments(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','laugh','wow','sad','support')),
  created_at timestamptz not null default now(),
  primary key (user_id, comment_id)
);

-- Stories expire automatically at query time; no background deletion is required.
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  media_path text not null,
  media_type text not null default 'image' check (media_type in ('image','video')),
  caption text check (char_length(caption) <= 300),
  visibility text not null default 'public' check (visibility in ('public','followers','close_friends')),
  status text not null default 'approved' check (status in ('approved','hidden','removed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  check (expires_at > created_at)
);
create index if not exists stories_feed_idx on public.stories(status, expires_at desc, created_at desc);

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

-- Notifications are private to each recipient.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'like','comment','reply','follow','mention','message','report_update',
    'request_update','badge_awarded','restriction','system'
  )),
  entity_type text,
  entity_id uuid,
  title text not null check (char_length(title) <= 120),
  body text check (char_length(body) <= 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_recipient_idx
  on public.notifications(recipient_id, created_at desc);

-- Public room membership / reactions.
create table if not exists public.chat_room_members (
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  role text not null default 'member' check (role in ('member','moderator','owner')),
  muted_until timestamptz,
  primary key (room_id, user_id)
);

create table if not exists public.chat_message_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','laugh','wow','sad','support')),
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

-- Private/direct conversations. Message access is limited to conversation members.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  conversation_type text not null default 'direct' check (conversation_type in ('direct','group')),
  title text check (char_length(title) <= 80),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  role text not null default 'member' check (role in ('member','admin')),
  muted_until timestamptz,
  primary key (conversation_id, user_id)
);

create or replace function private.is_conversation_member(target_conversation uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $
  select exists(select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation and cm.user_id = target_user);
$;
grant execute on function private.is_conversation_member(uuid, uuid) to authenticated;
revoke all on function private.is_conversation_member(uuid, uuid) from public, anon;

create or replace function private.conversation_has_block(target_conversation uuid, sender uuid)
returns boolean language sql stable security definer set search_path = ''
as $
  select exists(
    select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation
      and cm.user_id <> sender
      and private.is_blocked(cm.user_id, sender)
  );
$;
grant execute on function private.conversation_has_block(uuid, uuid) to authenticated;
revoke all on function private.conversation_has_block(uuid, uuid) from public, anon;

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  media_path text,
  media_type text check (media_type is null or media_type in ('image','video','audio','file')),
  reply_to_id uuid references public.direct_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  check (char_length(body) > 0 or media_path is not null)
);
create index if not exists direct_messages_conversation_idx
  on public.direct_messages(conversation_id, created_at desc);

-- Trust, enforcement and appeals.
create table if not exists public.user_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('post','comment','chat','account','advertising')),
  reason text not null check (char_length(reason) between 5 and 1000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id),
  revoke_reason text,
  check (expires_at is null or expires_at > created_at)
);

create or replace function private.is_restricted(target_user uuid, restriction_key text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $
begin
  if (select auth.uid()) is not null
     and (select auth.uid()) <> target_user
     and not private.is_admin() then
    raise exception 'Cannot inspect another user restriction';
  end if;
  return exists (
    select 1 from public.user_restrictions r
    where r.user_id = target_user
      and r.scope in (restriction_key, 'account')
      and r.revoked_at is null
      and (r.expires_at is null or r.expires_at > now())
  );
end;
$;
grant execute on function private.is_restricted(uuid, text) to authenticated;
revoke all on function private.is_restricted(uuid, text) from public, anon;
create index if not exists user_restrictions_active_idx
  on public.user_restrictions(user_id, scope, expires_at) where revoked_at is null;

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  target_user_id uuid references auth.users(id) on delete set null,
  target_type text not null check (target_type in ('user','post','comment','story','room_message','direct_message','ad','profile')),
  target_id uuid,
  action text not null check (action in (
    'warn','restrict_post','restrict_comment','restrict_chat','suspend','ban',
    'restore','hide_content','remove_content','remove_badge','revoke_tick',
    'grant_premium','revoke_premium','resolve_report'
  )),
  reason text not null check (char_length(reason) between 5 and 1000),
  expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists moderation_actions_target_idx
  on public.moderation_actions(target_user_id, created_at desc);

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique default (
    'OWJ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in (
    'post','comment','story','chat_message','direct_message','profile','user','advertisement','admin'
  )),
  target_id uuid not null,
  reported_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in (
    'spam','harassment','hate','impersonation','privacy','misinformation',
    'fake_weather_alert','unsafe_ad','nudity','violence','scam','other'
  )),
  details text check (char_length(details) <= 1500),
  evidence_path text,
  status text not null default 'new' check (status in ('new','in_review','resolved','dismissed')),
  assigned_to uuid references auth.users(id),
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists content_reports_queue_idx on public.content_reports(status, created_at desc);
create index if not exists content_reports_target_idx on public.content_reports(target_type, target_id);
create unique index if not exists content_reports_no_active_duplicate
  on public.content_reports(reporter_id, target_type, target_id)
  where status in ('new','in_review');

create table if not exists public.user_appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  restriction_id uuid references public.user_restrictions(id) on delete set null,
  report_id uuid references public.content_reports(id) on delete set null,
  reason text not null check (char_length(reason) between 10 and 1500),
  status text not null default 'pending' check (status in ('pending','in_review','accepted','rejected')),
  reviewed_by uuid references auth.users(id),
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists user_appeals_queue_idx on public.user_appeals(status, created_at desc);

-- Premium cosmetics are catalog items and user entitlements, not arbitrary client CSS.
create table if not exists public.cosmetic_catalog (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  cosmetic_type text not null check (cosmetic_type in (
    'avatar','avatar_frame','profile_theme','chat_theme','message_effect','sticker_pack'
  )),
  tier text not null default 'free' check (tier in ('free','premium')),
  asset_path text,
  config jsonb not null default '{}'::jsonb,
  is_animated boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.user_cosmetics (
  user_id uuid not null references auth.users(id) on delete cascade,
  cosmetic_id uuid not null references public.cosmetic_catalog(id) on delete cascade,
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, cosmetic_id)
);

insert into public.cosmetic_catalog(slug,name,description,cosmetic_type,tier,is_animated,config)
values
 ('avatar-default','آواتار ساده','ظاهر پایهٔ اوج','avatar','free',false,'{"palette":"sky"}'),
 ('frame-default','قاب آسمانی','قاب پایهٔ آواتار','avatar_frame','free',false,'{"style":"soft"}'),
 ('theme-sky','آسمان روشن','تم پایهٔ پروفایل','profile_theme','free',false,'{"theme":"sky"}'),
 ('chat-cloud','ابر سپید','تم پایهٔ حباب پیام','chat_theme','free',false,'{"theme":"cloud"}'),
 ('frame-sunrise','طلوع طلایی','قاب ویژهٔ پرمیوم','avatar_frame','premium',true,'{"style":"sunrise"}'),
 ('frame-rain','ابر بارانی','قاب متحرک پرمیوم','avatar_frame','premium',true,'{"style":"rain"}'),
 ('theme-desert-aurora','شفق کویر','تم ویژهٔ پروفایل','profile_theme','premium',true,'{"theme":"aurora"}'),
 ('chat-evening','غروب بیرجند','تم ویژهٔ حباب پیام','chat_theme','premium',false,'{"theme":"evening"}'),
 ('effect-spark','درخشش پیام','افکت ارسال پیام پرمیوم','message_effect','premium',true,'{"effect":"spark"}'),
 ('stickers-weather','استیکرهای هوا','بستهٔ استیکر ویژه','sticker_pack','premium',false,'{"pack":"weather"}')
on conflict (slug) do nothing;

create or replace function private.guard_profile_cosmetics()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_slug text;
begin
  foreach selected_slug in array array[
    new.avatar_preset_slug,
    new.avatar_frame_slug,
    new.profile_theme_slug,
    new.chat_theme_slug,
    new.message_effect_slug
  ] loop
    if selected_slug is not null and not exists (
      select 1
      from public.cosmetic_catalog c
      where c.slug = selected_slug
        and c.is_active = true
        and (
          c.tier = 'free'
          or exists (
            select 1 from public.user_cosmetics uc
            where uc.user_id = new.id and uc.cosmetic_id = c.id
          )
        )
    ) then
      raise exception 'Cosmetic is not available for this account';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists profiles_guard_cosmetics on public.profiles;
create trigger profiles_guard_cosmetics
before insert or update of avatar_preset_slug, avatar_frame_slug, profile_theme_slug, chat_theme_slug, message_effect_slug
on public.profiles
for each row execute function private.guard_profile_cosmetics();

revoke all on function private.guard_profile_cosmetics() from public, anon, authenticated;

-- Advertising is review-gated; public placements are time- and state-limited.
create table if not exists public.advertiser_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null check (char_length(business_name) between 2 and 120),
  contact_name text not null check (char_length(contact_name) between 2 and 80),
  contact_email text not null,
  contact_phone text,
  business_category text,
  description text check (char_length(description) <= 1500),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  advertiser_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid references public.advertiser_applications(id) on delete set null,
  title text not null check (char_length(title) between 3 and 120),
  body text check (char_length(body) <= 500),
  creative_path text,
  destination_url text,
  placement text not null check (placement in ('home_banner','feed_inline','weather_panel','explore_featured')),
  target_city text not null default 'بیرجند',
  status text not null default 'pending_review' check (status in ('pending_review','approved','paused','rejected','completed')),
  starts_at timestamptz,
  ends_at timestamptz,
  daily_impression_cap integer check (daily_impression_cap is null or daily_impression_cap > 0),
  total_budget numeric(12,2) check (total_budget is null or total_budget >= 0),
  premium_excluded boolean not null default true,
  reviewed_by uuid references auth.users(id),
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists ad_campaigns_public_idx
  on public.ad_campaigns(placement, target_city, starts_at, ends_at)
  where status = 'approved';

create table if not exists public.ad_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  event_type text not null check (event_type in ('impression','click')),
  viewer_id uuid references auth.users(id) on delete set null,
  placement text not null,
  event_day date not null default current_date,
  idempotency_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists ad_events_dedupe_idx
  on public.ad_events(campaign_id, event_type, viewer_id, event_day, idempotency_key)
  where idempotency_key is not null;
create index if not exists ad_events_campaign_date_idx on public.ad_events(campaign_id, created_at desc);

-- Re-use account_requests for manual premium / verification requests, with no automatic grants.
create unique index if not exists account_requests_one_pending_per_type
  on public.account_requests(user_id, request_type) where status = 'pending';

-- Updated timestamps.
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function private.touch_updated_at() from public, anon, authenticated;

drop trigger if exists content_reports_touch_updated_at on public.content_reports;
create trigger content_reports_touch_updated_at before update on public.content_reports
for each row execute function private.touch_updated_at();

drop trigger if exists ad_campaigns_touch_updated_at on public.ad_campaigns;
create trigger ad_campaigns_touch_updated_at before update on public.ad_campaigns
for each row execute function private.touch_updated_at();

-- A client may edit its own text/media fields, but cannot approve, moderate, or reassign content.
create or replace function private.guard_content_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if tg_table_name = 'posts' then
      if new.author_id is distinct from old.author_id
        or new.status is distinct from old.status
        or new.moderation_note is distinct from old.moderation_note
        or new.moderated_by is distinct from old.moderated_by
        or new.moderated_at is distinct from old.moderated_at then
        raise exception 'Only moderators may change post ownership or moderation fields';
      end if;
    elsif tg_table_name = 'comments' then
      if new.author_id is distinct from old.author_id
        or new.post_id is distinct from old.post_id
        or new.status is distinct from old.status
        or new.moderated_by is distinct from old.moderated_by
        or new.moderated_at is distinct from old.moderated_at then
        raise exception 'Only moderators may change comment ownership or moderation fields';
      end if;
    elsif tg_table_name = 'chat_messages' then
      if new.author_id is distinct from old.author_id
        or new.room_id is distinct from old.room_id
        or new.status is distinct from old.status
        or new.moderated_by is distinct from old.moderated_by
        or new.moderated_at is distinct from old.moderated_at then
        raise exception 'Only moderators may change message ownership or moderation fields';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists posts_guard_mutation on public.posts;
create trigger posts_guard_mutation before update on public.posts
for each row execute function private.guard_content_mutation();

drop trigger if exists comments_guard_mutation on public.comments;
create trigger comments_guard_mutation before update on public.comments
for each row execute function private.guard_content_mutation();

drop trigger if exists chat_messages_guard_mutation on public.chat_messages;
create trigger chat_messages_guard_mutation before update on public.chat_messages
for each row execute function private.guard_content_mutation();

revoke all on function private.guard_content_mutation() from public, anon, authenticated;

-- RLS for all new exposed tables.
alter table public.user_follows enable row level security;
alter table public.user_blocks enable row level security;
alter table public.post_saves enable row level security;
alter table public.post_reactions enable row level security;
alter table public.comment_reactions enable row level security;
alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table public.notifications enable row level security;
alter table public.chat_room_members enable row level security;
alter table public.chat_message_reactions enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.direct_messages enable row level security;
alter table public.user_restrictions enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.content_reports enable row level security;
alter table public.user_appeals enable row level security;
alter table public.cosmetic_catalog enable row level security;
alter table public.user_cosmetics enable row level security;
alter table public.advertiser_applications enable row level security;
alter table public.ad_campaigns enable row level security;
alter table public.ad_events enable row level security;

-- Remove old pre-moderation insert rules and change feed semantics to immediate publication.
drop policy if exists "posts create pending" on public.posts;
drop policy if exists "posts public approved" on public.posts;
create policy "posts anon public feed" on public.posts
for select to anon
using (status = 'approved' and deleted_at is null and visibility = 'public');
create policy "posts authenticated feed and owner" on public.posts
for select to authenticated
using (
  deleted_at is null and (
    (author_id = (select auth.uid()) or private.is_admin())
    or (
      status = 'approved'
      and not private.is_blocked(author_id, (select auth.uid()))
      and (
        visibility = 'public'
        or (visibility = 'followers' and exists (
          select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = author_id
        ))
      )
    )
  )
);
create policy "posts authenticated immediate insert" on public.posts
for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'approved'
  and moderated_by is null
  and moderated_at is null
  and not private.is_restricted((select auth.uid()), 'post')
);

create policy "posts owner update" on public.posts
for update to authenticated
using (author_id = (select auth.uid()) and status = 'approved')
with check (author_id = (select auth.uid()) and status = 'approved');
create policy "posts admin update" on public.posts
for update to authenticated
using (private.is_admin())
with check (private.is_admin());

drop policy if exists "comments pending insert" on public.comments;
drop policy if exists "comments approved read" on public.comments;
create policy "comments anon read published" on public.comments
for select to anon using (
  status = 'approved' and deleted_at is null
  and exists (select 1 from public.posts p
    where p.id = post_id and p.status = 'approved'
      and p.deleted_at is null and p.visibility = 'public')
);
create policy "comments authenticated read" on public.comments
for select to authenticated using (
  (status = 'approved' and deleted_at is null
    and not private.is_blocked(author_id, (select auth.uid()))
    and exists (select 1 from public.posts p
      where p.id = post_id and p.status = 'approved' and p.deleted_at is null
        and (p.visibility = 'public' or p.author_id = (select auth.uid())
          or (p.visibility = 'followers' and exists (
            select 1 from public.user_follows f
            where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id
          )))))
  or author_id = (select auth.uid())
  or private.is_admin()
);
create policy "comments authenticated immediate insert" on public.comments
for insert to authenticated with check (
  author_id = (select auth.uid())
  and status = 'approved'
  and moderated_by is null
  and moderated_at is null
  and not private.is_restricted((select auth.uid()), 'comment')
  and exists (select 1 from public.posts p
    where p.id = post_id and p.status = 'approved'
      and p.deleted_at is null and p.comments_enabled = true
      and not private.is_blocked(p.author_id, (select auth.uid())))
);
create policy "comments owner update" on public.comments
for update to authenticated using (author_id = (select auth.uid()))
with check (author_id = (select auth.uid()));
create policy "comments admin moderate" on public.comments
for update to authenticated using (private.is_admin())
with check (private.is_admin());

drop policy if exists "chat pending insert" on public.chat_messages;
drop policy if exists "chat approved read" on public.chat_messages;
create policy "chat messages authenticated read published" on public.chat_messages
for select to authenticated using (
  (status = 'approved' and deleted_at is null
    and not private.is_blocked(author_id, (select auth.uid()))
    and exists (select 1 from public.chat_rooms r where r.id = room_id and r.is_active))
  or author_id = (select auth.uid())
  or private.is_admin()
);
create policy "chat messages authenticated immediate insert" on public.chat_messages
for insert to authenticated with check (
  author_id = (select auth.uid())
  and status = 'approved'
  and moderated_by is null
  and moderated_at is null
  and not private.is_restricted((select auth.uid()), 'chat')
  and exists (select 1 from public.chat_rooms r where r.id = room_id and r.is_active)
);
create policy "chat messages owner update" on public.chat_messages
for update to authenticated using (author_id = (select auth.uid()))
with check (author_id = (select auth.uid()));
create policy "chat messages admin moderate" on public.chat_messages
for update to authenticated using (private.is_admin())
with check (private.is_admin());

-- Existing like totals can be visible on public posts without exposing private saved-post lists.
drop policy if exists "likes read" on public.post_likes;
create policy "likes public read" on public.post_likes for select to anon, authenticated using (true);

-- Respect private profiles in the public directory.
drop policy if exists "profiles public read" on public.profiles;
create policy "profiles anon public directory" on public.profiles
for select to anon using (is_private = false);
create policy "profiles authenticated directory" on public.profiles
for select to authenticated using (
  id = (select auth.uid()) or private.is_admin()
  or (
    not private.is_blocked(id, (select auth.uid()))
    and (is_private = false or exists(select 1 from public.user_follows f
      where f.follower_id = (select auth.uid()) and f.followed_id = id))
  )
);

-- Split public catalogue read from admin-only inactive rows to avoid exposing admin helpers to anon.
drop policy if exists "badges public read" on public.badges;
create policy "badges anon active read" on public.badges for select to anon using (active = true);
create policy "badges authenticated read" on public.badges
for select to authenticated using (active = true or private.is_admin());
drop policy if exists "rooms public read" on public.chat_rooms;
create policy "rooms anon active read" on public.chat_rooms for select to anon using (is_active = true);
create policy "rooms authenticated read" on public.chat_rooms
for select to authenticated using (is_active = true or private.is_admin());

-- Social graph policies.
create policy "follows public read" on public.user_follows for select to anon, authenticated using (true);
create policy "follows own insert" on public.user_follows for insert to authenticated
with check (
  follower_id = (select auth.uid())
  and not private.is_blocked(follower_id, followed_id)
);
create policy "follows own delete" on public.user_follows for delete to authenticated
using (follower_id = (select auth.uid()));

create policy "blocks own read" on public.user_blocks for select to authenticated
using (blocker_id = (select auth.uid()));
create policy "blocks own insert" on public.user_blocks for insert to authenticated
with check (blocker_id = (select auth.uid()));
create policy "blocks own delete" on public.user_blocks for delete to authenticated
using (blocker_id = (select auth.uid()));

create policy "saves private read" on public.post_saves for select to authenticated
using (user_id = (select auth.uid()));
create policy "saves own insert" on public.post_saves for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists(select 1 from public.posts p where p.id = post_id and p.status = 'approved' and p.deleted_at is null)
);
create policy "saves own delete" on public.post_saves for delete to authenticated
using (user_id = (select auth.uid()));

create policy "post reactions public read" on public.post_reactions for select to anon, authenticated using (true);
create policy "post reactions own insert" on public.post_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.posts p where p.id = post_id and p.status = 'approved' and p.deleted_at is null
  and not private.is_blocked(p.author_id, (select auth.uid()))
));
create policy "post reactions own update" on public.post_reactions for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "post reactions own delete" on public.post_reactions for delete to authenticated
using (user_id = (select auth.uid()));

create policy "comment reactions public read" on public.comment_reactions for select to anon, authenticated using (true);
create policy "comment reactions own insert" on public.comment_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.comments c join public.posts p on p.id = c.post_id
  where c.id = comment_id and c.status = 'approved' and c.deleted_at is null
    and p.status = 'approved' and p.deleted_at is null
));
create policy "comment reactions own update" on public.comment_reactions for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "comment reactions own delete" on public.comment_reactions for delete to authenticated
using (user_id = (select auth.uid()));

-- Stories.
create policy "stories anon public read" on public.stories for select to anon
using (status = 'approved' and visibility = 'public' and expires_at > now());
create policy "stories authenticated read" on public.stories for select to authenticated
using (
  author_id = (select auth.uid()) or private.is_admin()
  or (status = 'approved' and expires_at > now()
    and not private.is_blocked(author_id, (select auth.uid()))
    and (
      visibility = 'public'
      or (visibility = 'followers' and exists (
        select 1 from public.user_follows f
        where f.follower_id = (select auth.uid()) and f.followed_id = author_id
      ))
    ))
);
create policy "stories owner insert" on public.stories for insert to authenticated
with check (author_id = (select auth.uid()) and status = 'approved' and expires_at <= now() + interval '24 hours 5 minutes'
  and not private.is_restricted((select auth.uid()), 'post'));
create policy "stories owner update" on public.stories for update to authenticated
using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "stories admin manage" on public.stories for all to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "story views owner read" on public.story_views for select to authenticated
using (exists(select 1 from public.stories s where s.id = story_id and s.author_id = (select auth.uid()))
  or viewer_id = (select auth.uid()) or private.is_admin());
create policy "story views own insert" on public.story_views for insert to authenticated
with check (viewer_id = (select auth.uid()) and exists (
  select 1 from public.stories s where s.id = story_id and s.status = 'approved'
  and s.expires_at > now() and s.author_id <> (select auth.uid())
));

-- Notification policies: inserts are server/trigger generated, never client supplied.
create policy "notifications recipient read" on public.notifications for select to authenticated
using (recipient_id = (select auth.uid()));
create policy "notifications recipient update" on public.notifications for update to authenticated
using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

-- Public room membership and reactions.
create policy "room members authenticated read" on public.chat_room_members for select to authenticated
using (true);
create policy "room members self join" on public.chat_room_members for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.chat_rooms r where r.id = room_id and r.is_active
));
create policy "room members own leave" on public.chat_room_members for delete to authenticated
using (user_id = (select auth.uid()) or private.is_admin());

create policy "chat reactions authenticated read" on public.chat_message_reactions for select to authenticated using (true);
create policy "chat reactions own insert" on public.chat_message_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.chat_messages m where m.id = message_id and m.status = 'approved' and m.deleted_at is null
));
create policy "chat reactions own update" on public.chat_message_reactions for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "chat reactions own delete" on public.chat_message_reactions for delete to authenticated
using (user_id = (select auth.uid()));

-- Private conversation policies.
create policy "conversation members read conversation" on public.conversations for select to authenticated
using (created_by = (select auth.uid()) or private.is_conversation_member(id, (select auth.uid())) or private.is_admin());
create policy "conversation creator insert" on public.conversations for insert to authenticated
with check (created_by = (select auth.uid()));
create policy "conversation creator update" on public.conversations for update to authenticated
using (created_by = (select auth.uid()) or private.is_admin())
with check (created_by = (select auth.uid()) or private.is_admin());

create policy "conversation members read members" on public.conversation_members for select to authenticated
using (private.is_conversation_member(conversation_id, (select auth.uid())) or private.is_admin());
create policy "conversation creator add members" on public.conversation_members for insert to authenticated
with check (
  exists(select 1 from public.conversations c
    where c.id = conversation_id and c.created_by = (select auth.uid()))
  and not private.is_blocked((select auth.uid()), user_id)
);
create policy "conversation member remove self" on public.conversation_members for delete to authenticated
using (user_id = (select auth.uid()) or private.is_admin());

create policy "direct messages members read" on public.direct_messages for select to authenticated
using (
  exists(select 1 from public.conversation_members cm
    where cm.conversation_id = conversation_id and cm.user_id = (select auth.uid()))
);
create policy "direct messages member send" on public.direct_messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and private.is_conversation_member(conversation_id, (select auth.uid()))
  and not private.is_restricted((select auth.uid()), 'chat')
  and not private.conversation_has_block(conversation_id, (select auth.uid()))
);
create policy "direct messages sender update" on public.direct_messages for update to authenticated
using (sender_id = (select auth.uid()))
with check (sender_id = (select auth.uid()));

create or replace function private.guard_direct_message()
returns trigger language plpgsql security definer set search_path = ''
as $
begin
  if (select auth.uid()) is not null and not private.is_admin() and (
    new.sender_id is distinct from old.sender_id
    or new.conversation_id is distinct from old.conversation_id
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'Message sender, conversation and timestamp cannot be changed';
  end if;
  return new;
end;
$;
revoke all on function private.guard_direct_message() from public, anon, authenticated;
drop trigger if exists direct_messages_guard_mutation on public.direct_messages;
create trigger direct_messages_guard_mutation before update on public.direct_messages
for each row execute function private.guard_direct_message();

-- Reports, restrictions and appeals.
create policy "restrictions own read" on public.user_restrictions for select to authenticated
using (user_id = (select auth.uid()) or private.is_admin());
create policy "restrictions admin manage" on public.user_restrictions for all to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "moderation actions user read" on public.moderation_actions for select to authenticated
using (target_user_id = (select auth.uid()) or private.is_admin());
create policy "moderation actions admin insert" on public.moderation_actions for insert to authenticated
with check (actor_id = (select auth.uid()) and private.is_admin());

create policy "reports reporter read" on public.content_reports for select to authenticated
using (reporter_id = (select auth.uid()) or private.is_admin());
create policy "reports authenticated insert" on public.content_reports for insert to authenticated
with check (reporter_id = (select auth.uid()) and status = 'new' and assigned_to is null and resolved_at is null);
create policy "reports admin update" on public.content_reports for update to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "appeals own read" on public.user_appeals for select to authenticated
using (user_id = (select auth.uid()) or private.is_admin());
create policy "appeals own insert" on public.user_appeals for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null);
create policy "appeals admin review" on public.user_appeals for update to authenticated
using (private.is_admin()) with check (private.is_admin());

-- Cosmetic catalogue: everyone can see available items; inventory is private.
create policy "cosmetics active public read" on public.cosmetic_catalog for select to anon
using (is_active = true);
create policy "cosmetics auth read" on public.cosmetic_catalog for select to authenticated
using (is_active = true or private.is_admin());
create policy "cosmetics admin manage" on public.cosmetic_catalog for all to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "cosmetic inventory owner read" on public.user_cosmetics for select to authenticated
using (user_id = (select auth.uid()) or private.is_admin());
create policy "cosmetic inventory admin grant" on public.user_cosmetics for insert to authenticated
with check (private.is_admin());
create policy "cosmetic inventory admin revoke" on public.user_cosmetics for delete to authenticated
using (private.is_admin());

-- Advertiser applications and campaigns.
create policy "advertiser applications own read" on public.advertiser_applications for select to authenticated
using (user_id = (select auth.uid()) or private.has_admin_role(array['owner','admin','ads_manager']));
create policy "advertiser applications own insert" on public.advertiser_applications for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null);
create policy "advertiser applications admin review" on public.advertiser_applications for update to authenticated
using (private.has_admin_role(array['owner','admin','ads_manager']))
with check (private.has_admin_role(array['owner','admin','ads_manager']));

create policy "ad campaigns public active read" on public.ad_campaigns for select to anon
using (status = 'approved' and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now()) and target_city = 'بیرجند');
create policy "ad campaigns auth read" on public.ad_campaigns for select to authenticated
using (
  (status = 'approved' and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now()) and target_city = 'بیرجند')
  or advertiser_id = (select auth.uid())
  or private.has_admin_role(array['owner','admin','ads_manager'])
);
create policy "ad campaigns advertiser submit" on public.ad_campaigns for insert to authenticated
with check (advertiser_id = (select auth.uid()) and status = 'pending_review' and reviewed_by is null);
create policy "ad campaigns advertiser edit pending" on public.ad_campaigns for update to authenticated
using (advertiser_id = (select auth.uid()) and status in ('pending_review','rejected'))
with check (advertiser_id = (select auth.uid()) and status in ('pending_review','rejected'));
create policy "ad campaigns admin manage" on public.ad_campaigns for all to authenticated
using (private.has_admin_role(array['owner','admin','ads_manager']))
with check (private.has_admin_role(array['owner','admin','ads_manager']));

create policy "ad events advertiser and admin read" on public.ad_events for select to authenticated
using (
  private.has_admin_role(array['owner','admin','ads_manager'])
  or exists(select 1 from public.ad_campaigns c
    where c.id = campaign_id and c.advertiser_id = (select auth.uid()))
);
-- No client INSERT/UPDATE/DELETE policy for ad_events: trusted Edge Function only.

-- Private bucket: public media is readable only when its owning content is public and approved.
create policy "owj media anon approved content read" on storage.objects
for select to anon using (
  bucket_id = 'owj-media' and (
    exists(select 1 from public.posts p where p.media_path = name
      and p.status = 'approved' and p.deleted_at is null and p.visibility = 'public')
    or exists(select 1 from public.stories s where s.media_path = name
      and s.status = 'approved' and s.visibility = 'public' and s.expires_at > now())
    or exists(select 1 from public.profiles p where p.avatar_path = name and p.is_private = false)
    or exists(select 1 from public.profiles p where p.profile_cover_path = name and p.is_private = false)
    or exists(select 1 from public.ad_campaigns a where a.creative_path = name and a.status = 'approved'
      and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now()))
    or exists(select 1 from public.chat_messages m where m.media_path = name
      and m.status = 'approved' and m.deleted_at is null)
  )
);

create policy "owj media authenticated read" on storage.objects
for select to authenticated using (
  bucket_id = 'owj-media' and (
    split_part(name, '/', 1) = (select auth.uid())::text
    or private.is_admin()
    or exists(select 1 from public.posts p where p.media_path = name
      and p.status = 'approved' and p.deleted_at is null
      and (p.visibility = 'public' or p.author_id = (select auth.uid())
        or exists(select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id)))
    or exists(select 1 from public.stories s where s.media_path = name
      and s.status = 'approved' and s.expires_at > now()
      and (s.author_id = (select auth.uid()) or s.visibility = 'public'
        or exists(select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = s.author_id)))
    or exists(select 1 from public.profiles p where
      (p.avatar_path = name or p.profile_cover_path = name)
      and (p.id = (select auth.uid()) or p.is_private = false
        or exists(select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.id)))
    or exists(select 1 from public.ad_campaigns a where a.creative_path = name and a.status = 'approved'
      and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now()))
    or exists(select 1 from public.chat_messages m where m.media_path = name
      and m.status = 'approved' and m.deleted_at is null
      and not private.is_blocked(m.author_id, (select auth.uid())))
    or exists(select 1 from public.direct_messages m where m.media_path = name
      and private.is_conversation_member(m.conversation_id, (select auth.uid())))
  )
);

create policy "owj media authenticated upload own folder" on storage.objects
for insert to authenticated with check (
  bucket_id = 'owj-media' and split_part(name, '/', 1) = (select auth.uid())::text
);
create policy "owj media authenticated update own folder" on storage.objects
for update to authenticated using (
  bucket_id = 'owj-media' and split_part(name, '/', 1) = (select auth.uid())::text
) with check (
  bucket_id = 'owj-media' and split_part(name, '/', 1) = (select auth.uid())::text
);
create policy "owj media authenticated delete own folder" on storage.objects
for delete to authenticated using (
  bucket_id = 'owj-media' and (
    split_part(name, '/', 1) = (select auth.uid())::text or private.is_admin()
  )
);

-- Notifications are produced by trusted triggers, never by client-supplied recipient ids.
create or replace function private.notify_post_like()
returns trigger language plpgsql security definer set search_path = ''
as $
declare post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is not null and post_author <> new.user_id then
    insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
    values(post_author, new.user_id, 'like', 'post', new.post_id, 'پستت پسندیده شد', 'یک نفر پستت را پسندید.');
  end if;
  return new;
end;
$;
create or replace function private.notify_new_comment()
returns trigger language plpgsql security definer set search_path = ''
as $
declare post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is not null and post_author <> new.author_id then
    insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
    values(post_author, new.author_id, 'comment', 'post', new.post_id, 'دیدگاه جدید', 'برای پستت دیدگاه ثبت شد.');
  end if;
  return new;
end;
$;
create or replace function private.notify_new_follow()
returns trigger language plpgsql security definer set search_path = ''
as $
begin
  insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
  values(new.followed_id, new.follower_id, 'follow', 'profile', new.follower_id, 'دنبال‌کنندهٔ جدید', 'یک کاربر دنبالت کرد.');
  return new;
end;
$;
revoke all on function private.notify_post_like() from public, anon, authenticated;
revoke all on function private.notify_new_comment() from public, anon, authenticated;
revoke all on function private.notify_new_follow() from public, anon, authenticated;

drop trigger if exists post_likes_notify_author on public.post_likes;
create trigger post_likes_notify_author after insert on public.post_likes
for each row execute function private.notify_post_like();
drop trigger if exists comments_notify_author on public.comments;
create trigger comments_notify_author after insert on public.comments
for each row execute function private.notify_new_comment();
drop trigger if exists follows_notify_user on public.user_follows;
create trigger follows_notify_user after insert on public.user_follows
for each row execute function private.notify_new_follow();

-- Account bans also gate authenticated reads/writes while outstanding JWTs expire.
-- Appeals, report status and restriction explanations remain accessible.
do $
declare
  target_table text;
  gated_tables text[] := array[
    'profiles','posts','post_likes','comments','account_requests','badges','user_badges',
    'chat_rooms','chat_messages','user_follows','user_blocks','post_saves','post_reactions',
    'comment_reactions','stories','story_views','notifications','chat_room_members',
    'chat_message_reactions','conversations','conversation_members','direct_messages',
    'cosmetic_catalog','user_cosmetics','advertiser_applications','ad_campaigns','ad_events'
  ];
begin
  foreach target_table in array gated_tables loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (not private.is_restricted((select auth.uid()), %L) or private.is_admin()) with check (not private.is_restricted((select auth.uid()), %L) or private.is_admin())',
      'account restriction gate', target_table, 'account', 'account'
    );
  end loop;
end $;

-- Explicit Data API grants: RLS remains the row-level boundary for every exposed table.
grant select on public.user_follows, public.post_reactions, public.comment_reactions,
  public.stories, public.cosmetic_catalog, public.ad_campaigns to anon;
grant select, insert, update, delete on public.user_follows, public.user_blocks,
  public.post_saves, public.post_reactions, public.comment_reactions, public.stories,
  public.story_views, public.notifications, public.chat_room_members,
  public.chat_message_reactions, public.conversations, public.conversation_members,
  public.direct_messages, public.user_restrictions, public.moderation_actions,
  public.content_reports, public.user_appeals, public.cosmetic_catalog,
  public.user_cosmetics, public.advertiser_applications, public.ad_campaigns
to authenticated;
grant select on public.ad_events to authenticated;
revoke insert, update, delete on public.ad_events from anon, authenticated;
grant all on public.ad_events to service_role;
grant usage, select on sequence public.ad_events_id_seq to service_role;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Add new admin functions to the Realtime publication where available.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages') then
      alter publication supabase_realtime add table public.chat_messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages') then
      alter publication supabase_realtime add table public.direct_messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end $$;

-- Existing SECURITY DEFINER trigger functions must not be callable through RPC.
revoke all on function public.guard_profile_privileges() from public, anon, authenticated;
revoke all on function public.handle_new_owj_user() from public, anon, authenticated;
revoke execute on function public.is_owj_admin() from public, anon;
grant execute on function public.is_owj_admin() to authenticated;

commit;
 then
    requested_username := null;
  end if;
  insert into public.profiles(id, display_name, username)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), 'کاربر اوج'),
    requested_username
  )
  on conflict (id) do nothing;
  return new;
end;
$;
revoke all on function public.handle_new_owj_user() from public, anon, authenticated;

-- Protect all trust / entitlement fields on profiles.
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() and (
    new.blue_tick is distinct from old.blue_tick or
    new.premium_tick is distinct from old.premium_tick or
    new.admin_tick is distinct from old.admin_tick or
    new.active_user is distinct from old.active_user or
    new.reputation is distinct from old.reputation or
    new.premium_expires_at is distinct from old.premium_expires_at or
    new.contact_email_verified is distinct from old.contact_email_verified
  ) then
    raise exception 'Trusted profile fields can only be changed by an administrator';
  end if;
  return new;
end;
$$;

-- Public content: immediate publishing, edit history and privacy modes.
alter table public.posts
  alter column status set default 'approved',
  alter column body set default '',
  alter column title set default 'گزارش تصویری',
  add column if not exists media_type text,
  add column if not exists media_size_bytes bigint,
  add column if not exists visibility text not null default 'public',
  add column if not exists comments_enabled boolean not null default true,
  add column if not exists view_count bigint not null default 0,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists published_at timestamptz not null default now(),
  add column if not exists location_label text;

alter table public.posts drop constraint if exists posts_body_check;
alter table public.posts add constraint posts_body_check
  check (char_length(body) <= 1500);

alter table public.posts drop constraint if exists posts_media_type_check;
alter table public.posts add constraint posts_media_type_check
  check (media_type is null or media_type in ('image', 'video'));

alter table public.posts drop constraint if exists posts_visibility_check;
alter table public.posts add constraint posts_visibility_check
  check (visibility in ('public', 'followers', 'private'));

alter table public.comments
  alter column status set default 'approved',
  add column if not exists parent_id uuid references public.comments(id) on delete cascade,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.chat_messages
  alter column status set default 'approved',
  alter column body set default '',
  add column if not exists reply_to_message_id uuid references public.chat_messages(id) on delete set null,
  add column if not exists media_path text,
  add column if not exists media_type text,
  add column if not exists media_size_bytes bigint,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check
  check (char_length(body) <= 1200 and (char_length(body) > 0 or media_path is not null));
alter table public.chat_messages drop constraint if exists chat_messages_media_type_check;
alter table public.chat_messages add constraint chat_messages_media_type_check
  check (media_type is null or media_type in ('image','video','audio','file'));

-- Social graph.
create table if not exists public.user_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followed_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint user_follows_not_self check (follower_id <> followed_id)
);
create index if not exists user_follows_followed_idx on public.user_follows(followed_id, created_at desc);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);

create or replace function private.is_blocked(user_a uuid, user_b uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $
begin
  if (select auth.uid()) is not null
     and (select auth.uid()) not in (user_a, user_b)
     and not private.is_admin() then
    raise exception 'Cannot inspect another pair of users';
  end if;
  return exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = user_a and b.blocked_id = user_b)
       or (b.blocker_id = user_b and b.blocked_id = user_a)
  );
end;
$;
grant execute on function private.is_blocked(uuid, uuid) to authenticated;
revoke all on function private.is_blocked(uuid, uuid) from public, anon;

create table if not exists public.post_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.post_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','laugh','wow','sad','support')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.comment_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  comment_id uuid not null references public.comments(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','laugh','wow','sad','support')),
  created_at timestamptz not null default now(),
  primary key (user_id, comment_id)
);

-- Stories expire automatically at query time; no background deletion is required.
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  media_path text not null,
  media_type text not null default 'image' check (media_type in ('image','video')),
  caption text check (char_length(caption) <= 300),
  visibility text not null default 'public' check (visibility in ('public','followers','close_friends')),
  status text not null default 'approved' check (status in ('approved','hidden','removed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  check (expires_at > created_at)
);
create index if not exists stories_feed_idx on public.stories(status, expires_at desc, created_at desc);

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

-- Notifications are private to each recipient.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'like','comment','reply','follow','mention','message','report_update',
    'request_update','badge_awarded','restriction','system'
  )),
  entity_type text,
  entity_id uuid,
  title text not null check (char_length(title) <= 120),
  body text check (char_length(body) <= 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_recipient_idx
  on public.notifications(recipient_id, created_at desc);

-- Public room membership / reactions.
create table if not exists public.chat_room_members (
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  role text not null default 'member' check (role in ('member','moderator','owner')),
  muted_until timestamptz,
  primary key (room_id, user_id)
);

create table if not exists public.chat_message_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','laugh','wow','sad','support')),
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

-- Private/direct conversations. Message access is limited to conversation members.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  conversation_type text not null default 'direct' check (conversation_type in ('direct','group')),
  title text check (char_length(title) <= 80),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  role text not null default 'member' check (role in ('member','admin')),
  muted_until timestamptz,
  primary key (conversation_id, user_id)
);

create or replace function private.is_conversation_member(target_conversation uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $
  select exists(select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation and cm.user_id = target_user);
$;
grant execute on function private.is_conversation_member(uuid, uuid) to authenticated;
revoke all on function private.is_conversation_member(uuid, uuid) from public, anon;

create or replace function private.conversation_has_block(target_conversation uuid, sender uuid)
returns boolean language sql stable security definer set search_path = ''
as $
  select exists(
    select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation
      and cm.user_id <> sender
      and private.is_blocked(cm.user_id, sender)
  );
$;
grant execute on function private.conversation_has_block(uuid, uuid) to authenticated;
revoke all on function private.conversation_has_block(uuid, uuid) from public, anon;

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  media_path text,
  media_type text check (media_type is null or media_type in ('image','video','audio','file')),
  reply_to_id uuid references public.direct_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  check (char_length(body) > 0 or media_path is not null)
);
create index if not exists direct_messages_conversation_idx
  on public.direct_messages(conversation_id, created_at desc);

-- Trust, enforcement and appeals.
create table if not exists public.user_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('post','comment','chat','account','advertising')),
  reason text not null check (char_length(reason) between 5 and 1000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id),
  revoke_reason text,
  check (expires_at is null or expires_at > created_at)
);

create or replace function private.is_restricted(target_user uuid, restriction_key text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $
begin
  if (select auth.uid()) is not null
     and (select auth.uid()) <> target_user
     and not private.is_admin() then
    raise exception 'Cannot inspect another user restriction';
  end if;
  return exists (
    select 1 from public.user_restrictions r
    where r.user_id = target_user
      and r.scope in (restriction_key, 'account')
      and r.revoked_at is null
      and (r.expires_at is null or r.expires_at > now())
  );
end;
$;
grant execute on function private.is_restricted(uuid, text) to authenticated;
revoke all on function private.is_restricted(uuid, text) from public, anon;
create index if not exists user_restrictions_active_idx
  on public.user_restrictions(user_id, scope, expires_at) where revoked_at is null;

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  target_user_id uuid references auth.users(id) on delete set null,
  target_type text not null check (target_type in ('user','post','comment','story','room_message','direct_message','ad','profile')),
  target_id uuid,
  action text not null check (action in (
    'warn','restrict_post','restrict_comment','restrict_chat','suspend','ban',
    'restore','hide_content','remove_content','remove_badge','revoke_tick',
    'grant_premium','revoke_premium','resolve_report'
  )),
  reason text not null check (char_length(reason) between 5 and 1000),
  expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists moderation_actions_target_idx
  on public.moderation_actions(target_user_id, created_at desc);

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique default (
    'OWJ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in (
    'post','comment','story','chat_message','direct_message','profile','user','advertisement','admin'
  )),
  target_id uuid not null,
  reported_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in (
    'spam','harassment','hate','impersonation','privacy','misinformation',
    'fake_weather_alert','unsafe_ad','nudity','violence','scam','other'
  )),
  details text check (char_length(details) <= 1500),
  evidence_path text,
  status text not null default 'new' check (status in ('new','in_review','resolved','dismissed')),
  assigned_to uuid references auth.users(id),
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists content_reports_queue_idx on public.content_reports(status, created_at desc);
create index if not exists content_reports_target_idx on public.content_reports(target_type, target_id);
create unique index if not exists content_reports_no_active_duplicate
  on public.content_reports(reporter_id, target_type, target_id)
  where status in ('new','in_review');

create table if not exists public.user_appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  restriction_id uuid references public.user_restrictions(id) on delete set null,
  report_id uuid references public.content_reports(id) on delete set null,
  reason text not null check (char_length(reason) between 10 and 1500),
  status text not null default 'pending' check (status in ('pending','in_review','accepted','rejected')),
  reviewed_by uuid references auth.users(id),
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists user_appeals_queue_idx on public.user_appeals(status, created_at desc);

-- Premium cosmetics are catalog items and user entitlements, not arbitrary client CSS.
create table if not exists public.cosmetic_catalog (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  cosmetic_type text not null check (cosmetic_type in (
    'avatar','avatar_frame','profile_theme','chat_theme','message_effect','sticker_pack'
  )),
  tier text not null default 'free' check (tier in ('free','premium')),
  asset_path text,
  config jsonb not null default '{}'::jsonb,
  is_animated boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.user_cosmetics (
  user_id uuid not null references auth.users(id) on delete cascade,
  cosmetic_id uuid not null references public.cosmetic_catalog(id) on delete cascade,
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, cosmetic_id)
);

insert into public.cosmetic_catalog(slug,name,description,cosmetic_type,tier,is_animated,config)
values
 ('avatar-default','آواتار ساده','ظاهر پایهٔ اوج','avatar','free',false,'{"palette":"sky"}'),
 ('frame-default','قاب آسمانی','قاب پایهٔ آواتار','avatar_frame','free',false,'{"style":"soft"}'),
 ('theme-sky','آسمان روشن','تم پایهٔ پروفایل','profile_theme','free',false,'{"theme":"sky"}'),
 ('chat-cloud','ابر سپید','تم پایهٔ حباب پیام','chat_theme','free',false,'{"theme":"cloud"}'),
 ('frame-sunrise','طلوع طلایی','قاب ویژهٔ پرمیوم','avatar_frame','premium',true,'{"style":"sunrise"}'),
 ('frame-rain','ابر بارانی','قاب متحرک پرمیوم','avatar_frame','premium',true,'{"style":"rain"}'),
 ('theme-desert-aurora','شفق کویر','تم ویژهٔ پروفایل','profile_theme','premium',true,'{"theme":"aurora"}'),
 ('chat-evening','غروب بیرجند','تم ویژهٔ حباب پیام','chat_theme','premium',false,'{"theme":"evening"}'),
 ('effect-spark','درخشش پیام','افکت ارسال پیام پرمیوم','message_effect','premium',true,'{"effect":"spark"}'),
 ('stickers-weather','استیکرهای هوا','بستهٔ استیکر ویژه','sticker_pack','premium',false,'{"pack":"weather"}')
on conflict (slug) do nothing;

create or replace function private.guard_profile_cosmetics()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_slug text;
begin
  foreach selected_slug in array array[
    new.avatar_preset_slug,
    new.avatar_frame_slug,
    new.profile_theme_slug,
    new.chat_theme_slug,
    new.message_effect_slug
  ] loop
    if selected_slug is not null and not exists (
      select 1
      from public.cosmetic_catalog c
      where c.slug = selected_slug
        and c.is_active = true
        and (
          c.tier = 'free'
          or exists (
            select 1 from public.user_cosmetics uc
            where uc.user_id = new.id and uc.cosmetic_id = c.id
          )
        )
    ) then
      raise exception 'Cosmetic is not available for this account';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists profiles_guard_cosmetics on public.profiles;
create trigger profiles_guard_cosmetics
before insert or update of avatar_preset_slug, avatar_frame_slug, profile_theme_slug, chat_theme_slug, message_effect_slug
on public.profiles
for each row execute function private.guard_profile_cosmetics();

revoke all on function private.guard_profile_cosmetics() from public, anon, authenticated;

-- Advertising is review-gated; public placements are time- and state-limited.
create table if not exists public.advertiser_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null check (char_length(business_name) between 2 and 120),
  contact_name text not null check (char_length(contact_name) between 2 and 80),
  contact_email text not null,
  contact_phone text,
  business_category text,
  description text check (char_length(description) <= 1500),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  advertiser_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid references public.advertiser_applications(id) on delete set null,
  title text not null check (char_length(title) between 3 and 120),
  body text check (char_length(body) <= 500),
  creative_path text,
  destination_url text,
  placement text not null check (placement in ('home_banner','feed_inline','weather_panel','explore_featured')),
  target_city text not null default 'بیرجند',
  status text not null default 'pending_review' check (status in ('pending_review','approved','paused','rejected','completed')),
  starts_at timestamptz,
  ends_at timestamptz,
  daily_impression_cap integer check (daily_impression_cap is null or daily_impression_cap > 0),
  total_budget numeric(12,2) check (total_budget is null or total_budget >= 0),
  premium_excluded boolean not null default true,
  reviewed_by uuid references auth.users(id),
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists ad_campaigns_public_idx
  on public.ad_campaigns(placement, target_city, starts_at, ends_at)
  where status = 'approved';

create table if not exists public.ad_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  event_type text not null check (event_type in ('impression','click')),
  viewer_id uuid references auth.users(id) on delete set null,
  placement text not null,
  event_day date not null default current_date,
  idempotency_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists ad_events_dedupe_idx
  on public.ad_events(campaign_id, event_type, viewer_id, event_day, idempotency_key)
  where idempotency_key is not null;
create index if not exists ad_events_campaign_date_idx on public.ad_events(campaign_id, created_at desc);

-- Re-use account_requests for manual premium / verification requests, with no automatic grants.
create unique index if not exists account_requests_one_pending_per_type
  on public.account_requests(user_id, request_type) where status = 'pending';

-- Updated timestamps.
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function private.touch_updated_at() from public, anon, authenticated;

drop trigger if exists content_reports_touch_updated_at on public.content_reports;
create trigger content_reports_touch_updated_at before update on public.content_reports
for each row execute function private.touch_updated_at();

drop trigger if exists ad_campaigns_touch_updated_at on public.ad_campaigns;
create trigger ad_campaigns_touch_updated_at before update on public.ad_campaigns
for each row execute function private.touch_updated_at();

-- A client may edit its own text/media fields, but cannot approve, moderate, or reassign content.
create or replace function private.guard_content_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if tg_table_name = 'posts' then
      if new.author_id is distinct from old.author_id
        or new.status is distinct from old.status
        or new.moderation_note is distinct from old.moderation_note
        or new.moderated_by is distinct from old.moderated_by
        or new.moderated_at is distinct from old.moderated_at then
        raise exception 'Only moderators may change post ownership or moderation fields';
      end if;
    elsif tg_table_name = 'comments' then
      if new.author_id is distinct from old.author_id
        or new.post_id is distinct from old.post_id
        or new.status is distinct from old.status
        or new.moderated_by is distinct from old.moderated_by
        or new.moderated_at is distinct from old.moderated_at then
        raise exception 'Only moderators may change comment ownership or moderation fields';
      end if;
    elsif tg_table_name = 'chat_messages' then
      if new.author_id is distinct from old.author_id
        or new.room_id is distinct from old.room_id
        or new.status is distinct from old.status
        or new.moderated_by is distinct from old.moderated_by
        or new.moderated_at is distinct from old.moderated_at then
        raise exception 'Only moderators may change message ownership or moderation fields';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists posts_guard_mutation on public.posts;
create trigger posts_guard_mutation before update on public.posts
for each row execute function private.guard_content_mutation();

drop trigger if exists comments_guard_mutation on public.comments;
create trigger comments_guard_mutation before update on public.comments
for each row execute function private.guard_content_mutation();

drop trigger if exists chat_messages_guard_mutation on public.chat_messages;
create trigger chat_messages_guard_mutation before update on public.chat_messages
for each row execute function private.guard_content_mutation();

revoke all on function private.guard_content_mutation() from public, anon, authenticated;

-- RLS for all new exposed tables.
alter table public.user_follows enable row level security;
alter table public.user_blocks enable row level security;
alter table public.post_saves enable row level security;
alter table public.post_reactions enable row level security;
alter table public.comment_reactions enable row level security;
alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table public.notifications enable row level security;
alter table public.chat_room_members enable row level security;
alter table public.chat_message_reactions enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.direct_messages enable row level security;
alter table public.user_restrictions enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.content_reports enable row level security;
alter table public.user_appeals enable row level security;
alter table public.cosmetic_catalog enable row level security;
alter table public.user_cosmetics enable row level security;
alter table public.advertiser_applications enable row level security;
alter table public.ad_campaigns enable row level security;
alter table public.ad_events enable row level security;

-- Remove old pre-moderation insert rules and change feed semantics to immediate publication.
drop policy if exists "posts create pending" on public.posts;
drop policy if exists "posts public approved" on public.posts;
create policy "posts anon public feed" on public.posts
for select to anon
using (status = 'approved' and deleted_at is null and visibility = 'public');
create policy "posts authenticated feed and owner" on public.posts
for select to authenticated
using (
  deleted_at is null and (
    (author_id = (select auth.uid()) or private.is_admin())
    or (
      status = 'approved'
      and not private.is_blocked(author_id, (select auth.uid()))
      and (
        visibility = 'public'
        or (visibility = 'followers' and exists (
          select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = author_id
        ))
      )
    )
  )
);
create policy "posts authenticated immediate insert" on public.posts
for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'approved'
  and moderated_by is null
  and moderated_at is null
  and not private.is_restricted((select auth.uid()), 'post')
);

create policy "posts owner update" on public.posts
for update to authenticated
using (author_id = (select auth.uid()) and status = 'approved')
with check (author_id = (select auth.uid()) and status = 'approved');
create policy "posts admin update" on public.posts
for update to authenticated
using (private.is_admin())
with check (private.is_admin());

drop policy if exists "comments pending insert" on public.comments;
drop policy if exists "comments approved read" on public.comments;
create policy "comments anon read published" on public.comments
for select to anon using (
  status = 'approved' and deleted_at is null
  and exists (select 1 from public.posts p
    where p.id = post_id and p.status = 'approved'
      and p.deleted_at is null and p.visibility = 'public')
);
create policy "comments authenticated read" on public.comments
for select to authenticated using (
  (status = 'approved' and deleted_at is null
    and not private.is_blocked(author_id, (select auth.uid()))
    and exists (select 1 from public.posts p
      where p.id = post_id and p.status = 'approved' and p.deleted_at is null
        and (p.visibility = 'public' or p.author_id = (select auth.uid())
          or (p.visibility = 'followers' and exists (
            select 1 from public.user_follows f
            where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id
          )))))
  or author_id = (select auth.uid())
  or private.is_admin()
);
create policy "comments authenticated immediate insert" on public.comments
for insert to authenticated with check (
  author_id = (select auth.uid())
  and status = 'approved'
  and moderated_by is null
  and moderated_at is null
  and not private.is_restricted((select auth.uid()), 'comment')
  and exists (select 1 from public.posts p
    where p.id = post_id and p.status = 'approved'
      and p.deleted_at is null and p.comments_enabled = true
      and not private.is_blocked(p.author_id, (select auth.uid())))
);
create policy "comments owner update" on public.comments
for update to authenticated using (author_id = (select auth.uid()))
with check (author_id = (select auth.uid()));
create policy "comments admin moderate" on public.comments
for update to authenticated using (private.is_admin())
with check (private.is_admin());

drop policy if exists "chat pending insert" on public.chat_messages;
drop policy if exists "chat approved read" on public.chat_messages;
create policy "chat messages authenticated read published" on public.chat_messages
for select to authenticated using (
  (status = 'approved' and deleted_at is null
    and not private.is_blocked(author_id, (select auth.uid()))
    and exists (select 1 from public.chat_rooms r where r.id = room_id and r.is_active))
  or author_id = (select auth.uid())
  or private.is_admin()
);
create policy "chat messages authenticated immediate insert" on public.chat_messages
for insert to authenticated with check (
  author_id = (select auth.uid())
  and status = 'approved'
  and moderated_by is null
  and moderated_at is null
  and not private.is_restricted((select auth.uid()), 'chat')
  and exists (select 1 from public.chat_rooms r where r.id = room_id and r.is_active)
);
create policy "chat messages owner update" on public.chat_messages
for update to authenticated using (author_id = (select auth.uid()))
with check (author_id = (select auth.uid()));
create policy "chat messages admin moderate" on public.chat_messages
for update to authenticated using (private.is_admin())
with check (private.is_admin());

-- Existing like totals can be visible on public posts without exposing private saved-post lists.
drop policy if exists "likes read" on public.post_likes;
create policy "likes public read" on public.post_likes for select to anon, authenticated using (true);

-- Respect private profiles in the public directory.
drop policy if exists "profiles public read" on public.profiles;
create policy "profiles anon public directory" on public.profiles
for select to anon using (is_private = false);
create policy "profiles authenticated directory" on public.profiles
for select to authenticated using (
  id = (select auth.uid()) or private.is_admin()
  or (
    not private.is_blocked(id, (select auth.uid()))
    and (is_private = false or exists(select 1 from public.user_follows f
      where f.follower_id = (select auth.uid()) and f.followed_id = id))
  )
);

-- Split public catalogue read from admin-only inactive rows to avoid exposing admin helpers to anon.
drop policy if exists "badges public read" on public.badges;
create policy "badges anon active read" on public.badges for select to anon using (active = true);
create policy "badges authenticated read" on public.badges
for select to authenticated using (active = true or private.is_admin());
drop policy if exists "rooms public read" on public.chat_rooms;
create policy "rooms anon active read" on public.chat_rooms for select to anon using (is_active = true);
create policy "rooms authenticated read" on public.chat_rooms
for select to authenticated using (is_active = true or private.is_admin());

-- Social graph policies.
create policy "follows public read" on public.user_follows for select to anon, authenticated using (true);
create policy "follows own insert" on public.user_follows for insert to authenticated
with check (
  follower_id = (select auth.uid())
  and not private.is_blocked(follower_id, followed_id)
);
create policy "follows own delete" on public.user_follows for delete to authenticated
using (follower_id = (select auth.uid()));

create policy "blocks own read" on public.user_blocks for select to authenticated
using (blocker_id = (select auth.uid()));
create policy "blocks own insert" on public.user_blocks for insert to authenticated
with check (blocker_id = (select auth.uid()));
create policy "blocks own delete" on public.user_blocks for delete to authenticated
using (blocker_id = (select auth.uid()));

create policy "saves private read" on public.post_saves for select to authenticated
using (user_id = (select auth.uid()));
create policy "saves own insert" on public.post_saves for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists(select 1 from public.posts p where p.id = post_id and p.status = 'approved' and p.deleted_at is null)
);
create policy "saves own delete" on public.post_saves for delete to authenticated
using (user_id = (select auth.uid()));

create policy "post reactions public read" on public.post_reactions for select to anon, authenticated using (true);
create policy "post reactions own insert" on public.post_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.posts p where p.id = post_id and p.status = 'approved' and p.deleted_at is null
  and not private.is_blocked(p.author_id, (select auth.uid()))
));
create policy "post reactions own update" on public.post_reactions for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "post reactions own delete" on public.post_reactions for delete to authenticated
using (user_id = (select auth.uid()));

create policy "comment reactions public read" on public.comment_reactions for select to anon, authenticated using (true);
create policy "comment reactions own insert" on public.comment_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.comments c join public.posts p on p.id = c.post_id
  where c.id = comment_id and c.status = 'approved' and c.deleted_at is null
    and p.status = 'approved' and p.deleted_at is null
));
create policy "comment reactions own update" on public.comment_reactions for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "comment reactions own delete" on public.comment_reactions for delete to authenticated
using (user_id = (select auth.uid()));

-- Stories.
create policy "stories anon public read" on public.stories for select to anon
using (status = 'approved' and visibility = 'public' and expires_at > now());
create policy "stories authenticated read" on public.stories for select to authenticated
using (
  author_id = (select auth.uid()) or private.is_admin()
  or (status = 'approved' and expires_at > now()
    and not private.is_blocked(author_id, (select auth.uid()))
    and (
      visibility = 'public'
      or (visibility = 'followers' and exists (
        select 1 from public.user_follows f
        where f.follower_id = (select auth.uid()) and f.followed_id = author_id
      ))
    ))
);
create policy "stories owner insert" on public.stories for insert to authenticated
with check (author_id = (select auth.uid()) and status = 'approved' and expires_at <= now() + interval '24 hours 5 minutes'
  and not private.is_restricted((select auth.uid()), 'post'));
create policy "stories owner update" on public.stories for update to authenticated
using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "stories admin manage" on public.stories for all to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "story views owner read" on public.story_views for select to authenticated
using (exists(select 1 from public.stories s where s.id = story_id and s.author_id = (select auth.uid()))
  or viewer_id = (select auth.uid()) or private.is_admin());
create policy "story views own insert" on public.story_views for insert to authenticated
with check (viewer_id = (select auth.uid()) and exists (
  select 1 from public.stories s where s.id = story_id and s.status = 'approved'
  and s.expires_at > now() and s.author_id <> (select auth.uid())
));

-- Notification policies: inserts are server/trigger generated, never client supplied.
create policy "notifications recipient read" on public.notifications for select to authenticated
using (recipient_id = (select auth.uid()));
create policy "notifications recipient update" on public.notifications for update to authenticated
using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

-- Public room membership and reactions.
create policy "room members authenticated read" on public.chat_room_members for select to authenticated
using (true);
create policy "room members self join" on public.chat_room_members for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.chat_rooms r where r.id = room_id and r.is_active
));
create policy "room members own leave" on public.chat_room_members for delete to authenticated
using (user_id = (select auth.uid()) or private.is_admin());

create policy "chat reactions authenticated read" on public.chat_message_reactions for select to authenticated using (true);
create policy "chat reactions own insert" on public.chat_message_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.chat_messages m where m.id = message_id and m.status = 'approved' and m.deleted_at is null
));
create policy "chat reactions own update" on public.chat_message_reactions for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "chat reactions own delete" on public.chat_message_reactions for delete to authenticated
using (user_id = (select auth.uid()));

-- Private conversation policies.
create policy "conversation members read conversation" on public.conversations for select to authenticated
using (created_by = (select auth.uid()) or private.is_conversation_member(id, (select auth.uid())) or private.is_admin());
create policy "conversation creator insert" on public.conversations for insert to authenticated
with check (created_by = (select auth.uid()));
create policy "conversation creator update" on public.conversations for update to authenticated
using (created_by = (select auth.uid()) or private.is_admin())
with check (created_by = (select auth.uid()) or private.is_admin());

create policy "conversation members read members" on public.conversation_members for select to authenticated
using (private.is_conversation_member(conversation_id, (select auth.uid())) or private.is_admin());
create policy "conversation creator add members" on public.conversation_members for insert to authenticated
with check (
  exists(select 1 from public.conversations c
    where c.id = conversation_id and c.created_by = (select auth.uid()))
  and not private.is_blocked((select auth.uid()), user_id)
);
create policy "conversation member remove self" on public.conversation_members for delete to authenticated
using (user_id = (select auth.uid()) or private.is_admin());

create policy "direct messages members read" on public.direct_messages for select to authenticated
using (
  exists(select 1 from public.conversation_members cm
    where cm.conversation_id = conversation_id and cm.user_id = (select auth.uid()))
);
create policy "direct messages member send" on public.direct_messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and private.is_conversation_member(conversation_id, (select auth.uid()))
  and not private.is_restricted((select auth.uid()), 'chat')
  and not private.conversation_has_block(conversation_id, (select auth.uid()))
);
create policy "direct messages sender update" on public.direct_messages for update to authenticated
using (sender_id = (select auth.uid()))
with check (sender_id = (select auth.uid()));

create or replace function private.guard_direct_message()
returns trigger language plpgsql security definer set search_path = ''
as $
begin
  if (select auth.uid()) is not null and not private.is_admin() and (
    new.sender_id is distinct from old.sender_id
    or new.conversation_id is distinct from old.conversation_id
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'Message sender, conversation and timestamp cannot be changed';
  end if;
  return new;
end;
$;
revoke all on function private.guard_direct_message() from public, anon, authenticated;
drop trigger if exists direct_messages_guard_mutation on public.direct_messages;
create trigger direct_messages_guard_mutation before update on public.direct_messages
for each row execute function private.guard_direct_message();

-- Reports, restrictions and appeals.
create policy "restrictions own read" on public.user_restrictions for select to authenticated
using (user_id = (select auth.uid()) or private.is_admin());
create policy "restrictions admin manage" on public.user_restrictions for all to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "moderation actions user read" on public.moderation_actions for select to authenticated
using (target_user_id = (select auth.uid()) or private.is_admin());
create policy "moderation actions admin insert" on public.moderation_actions for insert to authenticated
with check (actor_id = (select auth.uid()) and private.is_admin());

create policy "reports reporter read" on public.content_reports for select to authenticated
using (reporter_id = (select auth.uid()) or private.is_admin());
create policy "reports authenticated insert" on public.content_reports for insert to authenticated
with check (reporter_id = (select auth.uid()) and status = 'new' and assigned_to is null and resolved_at is null);
create policy "reports admin update" on public.content_reports for update to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "appeals own read" on public.user_appeals for select to authenticated
using (user_id = (select auth.uid()) or private.is_admin());
create policy "appeals own insert" on public.user_appeals for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null);
create policy "appeals admin review" on public.user_appeals for update to authenticated
using (private.is_admin()) with check (private.is_admin());

-- Cosmetic catalogue: everyone can see available items; inventory is private.
create policy "cosmetics active public read" on public.cosmetic_catalog for select to anon
using (is_active = true);
create policy "cosmetics auth read" on public.cosmetic_catalog for select to authenticated
using (is_active = true or private.is_admin());
create policy "cosmetics admin manage" on public.cosmetic_catalog for all to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy "cosmetic inventory owner read" on public.user_cosmetics for select to authenticated
using (user_id = (select auth.uid()) or private.is_admin());
create policy "cosmetic inventory admin grant" on public.user_cosmetics for insert to authenticated
with check (private.is_admin());
create policy "cosmetic inventory admin revoke" on public.user_cosmetics for delete to authenticated
using (private.is_admin());

-- Advertiser applications and campaigns.
create policy "advertiser applications own read" on public.advertiser_applications for select to authenticated
using (user_id = (select auth.uid()) or private.has_admin_role(array['owner','admin','ads_manager']));
create policy "advertiser applications own insert" on public.advertiser_applications for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null);
create policy "advertiser applications admin review" on public.advertiser_applications for update to authenticated
using (private.has_admin_role(array['owner','admin','ads_manager']))
with check (private.has_admin_role(array['owner','admin','ads_manager']));

create policy "ad campaigns public active read" on public.ad_campaigns for select to anon
using (status = 'approved' and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now()) and target_city = 'بیرجند');
create policy "ad campaigns auth read" on public.ad_campaigns for select to authenticated
using (
  (status = 'approved' and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now()) and target_city = 'بیرجند')
  or advertiser_id = (select auth.uid())
  or private.has_admin_role(array['owner','admin','ads_manager'])
);
create policy "ad campaigns advertiser submit" on public.ad_campaigns for insert to authenticated
with check (advertiser_id = (select auth.uid()) and status = 'pending_review' and reviewed_by is null);
create policy "ad campaigns advertiser edit pending" on public.ad_campaigns for update to authenticated
using (advertiser_id = (select auth.uid()) and status in ('pending_review','rejected'))
with check (advertiser_id = (select auth.uid()) and status in ('pending_review','rejected'));
create policy "ad campaigns admin manage" on public.ad_campaigns for all to authenticated
using (private.has_admin_role(array['owner','admin','ads_manager']))
with check (private.has_admin_role(array['owner','admin','ads_manager']));

create policy "ad events advertiser and admin read" on public.ad_events for select to authenticated
using (
  private.has_admin_role(array['owner','admin','ads_manager'])
  or exists(select 1 from public.ad_campaigns c
    where c.id = campaign_id and c.advertiser_id = (select auth.uid()))
);
-- No client INSERT/UPDATE/DELETE policy for ad_events: trusted Edge Function only.

-- Private bucket: public media is readable only when its owning content is public and approved.
create policy "owj media anon approved content read" on storage.objects
for select to anon using (
  bucket_id = 'owj-media' and (
    exists(select 1 from public.posts p where p.media_path = name
      and p.status = 'approved' and p.deleted_at is null and p.visibility = 'public')
    or exists(select 1 from public.stories s where s.media_path = name
      and s.status = 'approved' and s.visibility = 'public' and s.expires_at > now())
    or exists(select 1 from public.profiles p where p.avatar_path = name and p.is_private = false)
    or exists(select 1 from public.profiles p where p.profile_cover_path = name and p.is_private = false)
    or exists(select 1 from public.ad_campaigns a where a.creative_path = name and a.status = 'approved'
      and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now()))
  )
);

create policy "owj media authenticated read" on storage.objects
for select to authenticated using (
  bucket_id = 'owj-media' and (
    split_part(name, '/', 1) = (select auth.uid())::text
    or private.is_admin()
    or exists(select 1 from public.posts p where p.media_path = name
      and p.status = 'approved' and p.deleted_at is null
      and (p.visibility = 'public' or p.author_id = (select auth.uid())
        or exists(select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id)))
    or exists(select 1 from public.stories s where s.media_path = name
      and s.status = 'approved' and s.expires_at > now()
      and (s.author_id = (select auth.uid()) or s.visibility = 'public'
        or exists(select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = s.author_id)))
    or exists(select 1 from public.profiles p where
      (p.avatar_path = name or p.profile_cover_path = name)
      and (p.id = (select auth.uid()) or p.is_private = false
        or exists(select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.id)))
    or exists(select 1 from public.ad_campaigns a where a.creative_path = name and a.status = 'approved'
      and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now()))
  )
);

create policy "owj media authenticated upload own folder" on storage.objects
for insert to authenticated with check (
  bucket_id = 'owj-media' and split_part(name, '/', 1) = (select auth.uid())::text
);
create policy "owj media authenticated update own folder" on storage.objects
for update to authenticated using (
  bucket_id = 'owj-media' and split_part(name, '/', 1) = (select auth.uid())::text
) with check (
  bucket_id = 'owj-media' and split_part(name, '/', 1) = (select auth.uid())::text
);
create policy "owj media authenticated delete own folder" on storage.objects
for delete to authenticated using (
  bucket_id = 'owj-media' and (
    split_part(name, '/', 1) = (select auth.uid())::text or private.is_admin()
  )
);

-- Notifications are produced by trusted triggers, never by client-supplied recipient ids.
create or replace function private.notify_post_like()
returns trigger language plpgsql security definer set search_path = ''
as $
declare post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is not null and post_author <> new.user_id then
    insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
    values(post_author, new.user_id, 'like', 'post', new.post_id, 'پستت پسندیده شد', 'یک نفر پستت را پسندید.');
  end if;
  return new;
end;
$;
create or replace function private.notify_new_comment()
returns trigger language plpgsql security definer set search_path = ''
as $
declare post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is not null and post_author <> new.author_id then
    insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
    values(post_author, new.author_id, 'comment', 'post', new.post_id, 'دیدگاه جدید', 'برای پستت دیدگاه ثبت شد.');
  end if;
  return new;
end;
$;
create or replace function private.notify_new_follow()
returns trigger language plpgsql security definer set search_path = ''
as $
begin
  insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
  values(new.followed_id, new.follower_id, 'follow', 'profile', new.follower_id, 'دنبال‌کنندهٔ جدید', 'یک کاربر دنبالت کرد.');
  return new;
end;
$;
revoke all on function private.notify_post_like() from public, anon, authenticated;
revoke all on function private.notify_new_comment() from public, anon, authenticated;
revoke all on function private.notify_new_follow() from public, anon, authenticated;

drop trigger if exists post_likes_notify_author on public.post_likes;
create trigger post_likes_notify_author after insert on public.post_likes
for each row execute function private.notify_post_like();
drop trigger if exists comments_notify_author on public.comments;
create trigger comments_notify_author after insert on public.comments
for each row execute function private.notify_new_comment();
drop trigger if exists follows_notify_user on public.user_follows;
create trigger follows_notify_user after insert on public.user_follows
for each row execute function private.notify_new_follow();

-- Account bans also gate authenticated reads/writes while outstanding JWTs expire.
-- Appeals, report status and restriction explanations remain accessible.
do $
declare
  target_table text;
  gated_tables text[] := array[
    'profiles','posts','post_likes','comments','account_requests','badges','user_badges',
    'chat_rooms','chat_messages','user_follows','user_blocks','post_saves','post_reactions',
    'comment_reactions','stories','story_views','notifications','chat_room_members',
    'chat_message_reactions','conversations','conversation_members','direct_messages',
    'cosmetic_catalog','user_cosmetics','advertiser_applications','ad_campaigns','ad_events'
  ];
begin
  foreach target_table in array gated_tables loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (not private.is_restricted((select auth.uid()), %L) or private.is_admin()) with check (not private.is_restricted((select auth.uid()), %L) or private.is_admin())',
      'account restriction gate', target_table, 'account', 'account'
    );
  end loop;
end $;

-- Explicit Data API grants: RLS remains the row-level boundary for every exposed table.
grant select on public.user_follows, public.post_reactions, public.comment_reactions,
  public.stories, public.cosmetic_catalog, public.ad_campaigns to anon;
grant select, insert, update, delete on public.user_follows, public.user_blocks,
  public.post_saves, public.post_reactions, public.comment_reactions, public.stories,
  public.story_views, public.notifications, public.chat_room_members,
  public.chat_message_reactions, public.conversations, public.conversation_members,
  public.direct_messages, public.user_restrictions, public.moderation_actions,
  public.content_reports, public.user_appeals, public.cosmetic_catalog,
  public.user_cosmetics, public.advertiser_applications, public.ad_campaigns
to authenticated;
grant select on public.ad_events to authenticated;
revoke insert, update, delete on public.ad_events from anon, authenticated;
grant all on public.ad_events to service_role;
grant usage, select on sequence public.ad_events_id_seq to service_role;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Add new admin functions to the Realtime publication where available.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages') then
      alter publication supabase_realtime add table public.chat_messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages') then
      alter publication supabase_realtime add table public.direct_messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end $$;

-- Existing SECURITY DEFINER trigger functions must not be callable through RPC.
revoke all on function public.guard_profile_privileges() from public, anon, authenticated;
revoke all on function public.handle_new_owj_user() from public, anon, authenticated;
revoke execute on function public.is_owj_admin() from public, anon;
grant execute on function public.is_owj_admin() to authenticated;

commit;
