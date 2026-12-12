
-- Owj: weather intelligence and community engagement expansion.
-- Additive migration: preserves existing content and seed data.

create table if not exists public.weather_observations (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  city text not null default 'بیرجند',
  neighborhood text,
  observation_type text not null check (observation_type in
    ('rain','snow','dust','wind','fog','heat','cold','storm','hail','other')),
  description text not null check (char_length(btrim(description)) between 5 and 700),
  observed_at timestamptz not null default now(),
  latitude numeric(9,6),
  longitude numeric(9,6),
  temperature_c numeric(5,2),
  wind_speed_kmh numeric(6,2),
  precipitation_mm numeric(7,2),
  media_path text,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  moderator_note text,
  created_at timestamptz not null default now(),
  constraint weather_observations_latitude_range check (latitude is null or latitude between -90 and 90),
  constraint weather_observations_longitude_range check (longitude is null or longitude between -180 and 180),
  constraint weather_observations_temperature_range check (temperature_c is null or temperature_c between -90 and 65),
  constraint weather_observations_wind_range check (wind_speed_kmh is null or wind_speed_kmh between 0 and 400),
  constraint weather_observations_precipitation_range check (precipitation_mm is null or precipitation_mm between 0 and 1500),
  constraint weather_observations_verification_pair check (
    (status = 'verified' and verified_by is not null and verified_at is not null)
    or (status <> 'verified' and verified_by is null and verified_at is null)
  )
);

create index if not exists weather_observations_verified_feed_idx
  on public.weather_observations (city, observed_at desc)
  where status = 'verified';
create index if not exists weather_observations_review_queue_idx
  on public.weather_observations (status, created_at desc);
create index if not exists weather_observations_reporter_idx
  on public.weather_observations (reporter_id, created_at desc);

create table if not exists public.weather_alerts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 5 and 140),
  body text not null check (char_length(btrim(body)) between 10 and 3000),
  alert_type text not null check (alert_type in
    ('rain','snow','dust','wind','heat','cold','storm','flood','road','general')),
  severity text not null default 'info' check (severity in ('info','watch','warning','emergency')),
  city text not null default 'بیرجند',
  neighborhood text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft','published','expired','cancelled')),
  source_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint weather_alerts_time_order check (ends_at is null or ends_at > starts_at)
);
create index if not exists weather_alerts_active_idx
  on public.weather_alerts (city, severity, starts_at desc)
  where status = 'published';

create table if not exists public.weather_saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 60),
  city text not null,
  country text not null default 'ایران',
  latitude numeric(9,6) not null check (latitude between -90 and 90),
  longitude numeric(9,6) not null check (longitude between -180 and 180),
  timezone text not null default 'Asia/Tehran',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists weather_saved_places_user_idx
  on public.weather_saved_places (user_id, created_at);
create unique index if not exists weather_saved_places_one_default
  on public.weather_saved_places (user_id) where is_default = true;

create table if not exists public.user_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  push_enabled boolean not null default true,
  email_enabled boolean not null default false,
  categories jsonb not null default
    '{"weather_alerts":true,"comments":true,"likes":true,"follows":true,"messages":true,"community":true}'::jsonb,
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text not null default 'Asia/Tehran',
  updated_at timestamptz not null default now(),
  constraint notification_categories_object check (jsonb_typeof(categories) = 'object')
);

create table if not exists public.post_polls (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references public.posts(id) on delete cascade,
  question text not null check (char_length(btrim(question)) between 5 and 120),
  allow_multiple boolean not null default false,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.post_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.post_polls(id) on delete cascade,
  option_text text not null check (char_length(btrim(option_text)) between 1 and 60),
  position smallint not null check (position between 1 and 6),
  created_at timestamptz not null default now(),
  unique (poll_id, position),
  unique (poll_id, option_text)
);
create table if not exists public.post_poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.post_polls(id) on delete cascade,
  option_id uuid not null references public.post_poll_options(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (poll_id, option_id, voter_id)
);
create index if not exists post_poll_votes_poll_idx on public.post_poll_votes (poll_id, option_id);
create index if not exists post_poll_votes_voter_idx on public.post_poll_votes (voter_id, created_at desc);

create or replace function private.guard_weather_observation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is null or new.reporter_id <> (select auth.uid()) then
      raise exception 'Observation reporter must match the signed-in user';
    end if;
    if new.status <> 'pending' or new.verified_by is not null or new.verified_at is not null then
      raise exception 'New observations must enter the pending review queue';
    end if;
    if new.observed_at > now() + interval '10 minutes'
       or new.observed_at < now() - interval '7 days' then
      raise exception 'Observation time is outside the allowed reporting window';
    end if;
  elsif tg_op = 'UPDATE' then
    if not private.is_admin()
       and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
      raise exception 'Only moderators may review weather observations';
    end if;
    if new.reporter_id <> old.reporter_id then
      raise exception 'Observation ownership cannot be changed';
    end if;
    if new.status = 'verified' then
      if new.verified_by is null then
        new.verified_by := (select auth.uid());
      end if;
      if new.verified_by is null then
        raise exception 'A moderator identity is required to verify an observation';
      end if;
      new.verified_at := coalesce(new.verified_at, now());
    else
      new.verified_by := null;
      new.verified_at := null;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_weather_observation() from public, anon, authenticated;

drop trigger if exists weather_observations_guard on public.weather_observations;
create trigger weather_observations_guard
before insert or update on public.weather_observations
for each row execute function private.guard_weather_observation();

create or replace function private.award_weather_observation_badges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  total_verified integer;
  rain_verified integer;
  dust_verified integer;
  snow_verified integer;
  storm_verified integer;
begin
  if new.status <> 'verified' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'verified' then return new; end if;

  select
    count(*),
    count(*) filter (where observation_type = 'rain'),
    count(*) filter (where observation_type = 'dust'),
    count(*) filter (where observation_type = 'snow'),
    count(*) filter (where observation_type in ('storm','hail'))
  into total_verified, rain_verified, dust_verified, snow_verified, storm_verified
  from public.weather_observations
  where reporter_id = new.reporter_id and status = 'verified';

  if total_verified >= 10 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'sky_eye',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  if total_verified >= 50 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'gold_reporter',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  if rain_verified >= 5 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'rain_watcher',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  if dust_verified >= 10 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'desert_guard',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  if snow_verified >= 5 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'snow_hunter',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  if storm_verified >= 3 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'storm_spotter',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  if total_verified >= 5 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'community_meteorologist',new.verified_by)
    on conflict (user_id,badge_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.award_weather_observation_badges() from public, anon, authenticated;
drop trigger if exists award_weather_observation_badges on public.weather_observations;
create trigger award_weather_observation_badges
after update of status on public.weather_observations
for each row execute function private.award_weather_observation_badges();

insert into public.badges (id,title,description,icon,requirement,active)
values
  ('storm_spotter','دیده‌بان توفان','ثبت سه گزارش تأییدشده از توفان یا تگرگ','⛈️','{"verified_storm_reports":3}'::jsonb,true),
  ('community_meteorologist','هواشناس مردمی','ثبت پنج گزارش هواشناسی تأییدشده','🌦️','{"verified_weather_reports":5}'::jsonb,true)
on conflict (id) do update set
  title=excluded.title,
  description=excluded.description,
  icon=excluded.icon,
  requirement=excluded.requirement,
  active=true;

create or replace function private.guard_saved_weather_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_count integer;
begin
  if (select auth.uid()) is null or new.user_id <> (select auth.uid()) then
    raise exception 'Saved place owner must match the signed-in user';
  end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
    select count(*) into saved_count
    from public.weather_saved_places where user_id = new.user_id;
    if saved_count >= 10 then
      raise exception 'A maximum of 10 saved weather places is allowed';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_saved_weather_place() from public, anon, authenticated;
drop trigger if exists weather_saved_places_guard on public.weather_saved_places;
create trigger weather_saved_places_guard
before insert or update on public.weather_saved_places
for each row execute function private.guard_saved_weather_place();

create or replace function private.touch_notification_preferences()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_notification_preferences() from public, anon, authenticated;
drop trigger if exists user_notification_preferences_touch on public.user_notification_preferences;
create trigger user_notification_preferences_touch
before update on public.user_notification_preferences
for each row execute function private.touch_notification_preferences();

create or replace function public.create_post_poll(
  p_post_id uuid,
  p_question text,
  p_options text[],
  p_allow_multiple boolean default false,
  p_ends_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  post_author uuid;
  new_poll_id uuid;
  option_count integer;
  distinct_count integer;
begin
  if caller_id is null then
    raise exception 'Sign in is required to create a poll';
  end if;
  if p_question is null or char_length(btrim(p_question)) not between 5 and 120 then
    raise exception 'Poll question must contain 5 to 120 characters';
  end if;
  option_count := coalesce(array_length(p_options, 1), 0);
  if option_count < 2 or option_count > 6 then
    raise exception 'A poll must contain between 2 and 6 options';
  end if;
  select count(distinct lower(btrim(value))) into distinct_count
  from unnest(p_options) as value
  where value is not null and char_length(btrim(value)) between 1 and 60;
  if distinct_count <> option_count then
    raise exception 'Poll options must be unique and contain 1 to 60 characters';
  end if;
  if p_ends_at is not null and p_ends_at <= now() then
    raise exception 'Poll end time must be in the future';
  end if;

  select author_id into post_author
  from public.posts
  where id = p_post_id and deleted_at is null and status = 'approved';
  if post_author is distinct from caller_id then
    raise exception 'Only the author of a published post can attach a poll';
  end if;

  insert into public.post_polls(post_id,question,allow_multiple,ends_at)
  values(p_post_id,btrim(p_question),coalesce(p_allow_multiple,false),p_ends_at)
  returning id into new_poll_id;

  insert into public.post_poll_options(poll_id,option_text,position)
  select new_poll_id,btrim(opt),ordinality::smallint
  from unnest(p_options) with ordinality as options(opt,ordinality);

  return new_poll_id;
end;
$$;
revoke all on function public.create_post_poll(uuid,text,text[],boolean,timestamptz) from public, anon;
grant execute on function public.create_post_poll(uuid,text,text[],boolean,timestamptz) to authenticated;

create or replace function private.guard_post_poll_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  poll_allows_multiple boolean;
  poll_ends_at timestamptz;
begin
  if (select auth.uid()) is null or new.voter_id <> (select auth.uid()) then
    raise exception 'Poll voter must match the signed-in user';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.poll_id::text || ':' || new.voter_id::text, 0));

  select allow_multiple,ends_at into poll_allows_multiple,poll_ends_at
  from public.post_polls where id = new.poll_id;
  if not found then raise exception 'Poll does not exist'; end if;
  if poll_ends_at is not null and poll_ends_at <= now() then
    raise exception 'This poll is closed';
  end if;
  if not exists (
    select 1 from public.post_poll_options
    where id = new.option_id and poll_id = new.poll_id
  ) then
    raise exception 'Poll option does not belong to this poll';
  end if;
  if not poll_allows_multiple and exists (
    select 1 from public.post_poll_votes
    where poll_id = new.poll_id and voter_id = new.voter_id
  ) then
    raise exception 'Only one option may be selected in this poll';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_post_poll_vote() from public, anon, authenticated;
drop trigger if exists post_poll_votes_guard on public.post_poll_votes;
create trigger post_poll_votes_guard
before insert on public.post_poll_votes
for each row execute function private.guard_post_poll_vote();

-- Atomic ad impression cap. The trigger serializes concurrent increments per campaign/day.
create table if not exists private.ad_daily_impression_counters (
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  event_day date not null,
  impression_count integer not null default 0 check (impression_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (campaign_id,event_day)
);
alter table private.ad_daily_impression_counters enable row level security;

insert into private.ad_daily_impression_counters(campaign_id,event_day,impression_count)
select campaign_id,event_day,count(*)::integer
from public.ad_events
where event_type = 'impression'
group by campaign_id,event_day
on conflict (campaign_id,event_day) do update
set impression_count = greatest(private.ad_daily_impression_counters.impression_count, excluded.impression_count),
    updated_at = now();

create or replace function private.enforce_ad_daily_impression_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap integer;
  current_count integer;
begin
  if new.event_type <> 'impression' then return new; end if;

  select daily_impression_cap into cap
  from public.ad_campaigns where id = new.campaign_id;

  if cap is null or cap <= 0 then return new; end if;

  insert into private.ad_daily_impression_counters(campaign_id,event_day,impression_count)
  values(new.campaign_id,new.event_day,1)
  on conflict (campaign_id,event_day) do update
    set impression_count = private.ad_daily_impression_counters.impression_count + 1,
        updated_at = now()
    where private.ad_daily_impression_counters.impression_count < cap
  returning impression_count into current_count;

  if current_count is null then
    raise exception using errcode = 'P0001', message = 'daily_impression_cap_reached';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_ad_daily_impression_cap() from public, anon, authenticated;
drop trigger if exists ad_events_daily_cap_guard on public.ad_events;
create trigger ad_events_daily_cap_guard
before insert on public.ad_events
for each row execute function private.enforce_ad_daily_impression_cap();

-- Row-level security for every new public table.
alter table public.weather_observations enable row level security;
alter table public.weather_alerts enable row level security;
alter table public.weather_saved_places enable row level security;
alter table public.user_notification_preferences enable row level security;
alter table public.post_polls enable row level security;
alter table public.post_poll_options enable row level security;
alter table public.post_poll_votes enable row level security;

drop policy if exists "weather observations verified read" on public.weather_observations;
create policy "weather observations verified read"
on public.weather_observations for select to anon, authenticated
using (status = 'verified');
drop policy if exists "weather observations reporter read" on public.weather_observations;
create policy "weather observations reporter read"
on public.weather_observations for select to authenticated
using (reporter_id = (select auth.uid()));
drop policy if exists "weather observations reporter submit" on public.weather_observations;
create policy "weather observations reporter submit"
on public.weather_observations for insert to authenticated
with check (
  reporter_id = (select auth.uid()) and status = 'pending'
  and verified_by is null and verified_at is null
);
drop policy if exists "weather observations moderator manage" on public.weather_observations;
create policy "weather observations moderator manage"
on public.weather_observations for all to authenticated
using (private.has_admin_role(array['owner','admin','moderator']))
with check (private.has_admin_role(array['owner','admin','moderator']));

drop policy if exists "weather alerts public active read" on public.weather_alerts;
create policy "weather alerts public active read"
on public.weather_alerts for select to anon, authenticated
using (
  status = 'published' and starts_at <= now()
  and (ends_at is null or ends_at > now())
);
drop policy if exists "weather alerts moderator manage" on public.weather_alerts;
create policy "weather alerts moderator manage"
on public.weather_alerts for all to authenticated
using (private.has_admin_role(array['owner','admin','moderator']))
with check (private.has_admin_role(array['owner','admin','moderator']));

drop policy if exists "weather saved places owner manage" on public.weather_saved_places;
create policy "weather saved places owner manage"
on public.weather_saved_places for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "notification preferences owner manage" on public.user_notification_preferences;
create policy "notification preferences owner manage"
on public.user_notification_preferences for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "post polls visible read" on public.post_polls;
create policy "post polls visible read"
on public.post_polls for select to anon, authenticated
using (
  exists (
    select 1 from public.posts p
    where p.id = post_polls.post_id and p.status = 'approved'
      and p.deleted_at is null
      and (p.visibility = 'public'
        or p.author_id = (select auth.uid())
        or (p.visibility = 'followers' and exists (
          select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id
        )))
  )
);

drop policy if exists "post poll options visible read" on public.post_poll_options;
create policy "post poll options visible read"
on public.post_poll_options for select to anon, authenticated
using (
  exists (
    select 1 from public.post_polls pp
    join public.posts p on p.id = pp.post_id
    where pp.id = post_poll_options.poll_id and p.status = 'approved'
      and p.deleted_at is null
      and (p.visibility = 'public'
        or p.author_id = (select auth.uid())
        or (p.visibility = 'followers' and exists (
          select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id
        )))
  )
);

drop policy if exists "post poll votes visible read" on public.post_poll_votes;
create policy "post poll votes visible read"
on public.post_poll_votes for select to anon, authenticated
using (
  voter_id = (select auth.uid())
  or exists (
    select 1 from public.post_polls pp
    join public.posts p on p.id = pp.post_id
    where pp.id = post_poll_votes.poll_id and p.status = 'approved'
      and p.deleted_at is null and p.visibility = 'public'
  )
);
drop policy if exists "post poll votes owner cast" on public.post_poll_votes;
create policy "post poll votes owner cast"
on public.post_poll_votes for insert to authenticated
with check (
  voter_id = (select auth.uid())
  and exists (
    select 1 from public.post_polls pp
    join public.posts p on p.id = pp.post_id
    where pp.id = post_poll_votes.poll_id and p.status = 'approved'
      and p.deleted_at is null
      and (p.visibility = 'public'
        or p.author_id = (select auth.uid())
        or (p.visibility = 'followers' and exists (
          select 1 from public.user_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id
        )))
  )
);
drop policy if exists "post poll votes owner remove" on public.post_poll_votes;
create policy "post poll votes owner remove"
on public.post_poll_votes for delete to authenticated
using (voter_id = (select auth.uid()));

grant select on public.weather_observations, public.weather_alerts,
  public.post_polls, public.post_poll_options, public.post_poll_votes to anon;
grant select, insert on public.weather_observations to authenticated;
grant update on public.weather_observations to authenticated;
grant select on public.weather_alerts to authenticated;
grant insert, update, delete on public.weather_alerts to authenticated;
grant select, insert, update, delete on public.weather_saved_places to authenticated;
grant select, insert, update on public.user_notification_preferences to authenticated;
grant select on public.post_polls, public.post_poll_options, public.post_poll_votes to authenticated;
grant insert, delete on public.post_poll_votes to authenticated;

-- The existing private media bucket stays private; verified observation evidence
-- becomes readable through Storage only after verification or by its owner/moderators.
drop policy if exists "owj weather evidence public verified" on storage.objects;
create policy "owj weather evidence public verified" on storage.objects
for select to anon, authenticated
using (
  bucket_id = 'owj-media'
  and exists (
    select 1 from public.weather_observations w
    where w.media_path = storage.objects.name and w.status = 'verified'
  )
);
drop policy if exists "owj weather evidence owner moderator" on storage.objects;
create policy "owj weather evidence owner moderator" on storage.objects
for select to authenticated
using (
  bucket_id = 'owj-media'
  and exists (
    select 1 from public.weather_observations w
    where w.media_path = storage.objects.name
      and (w.reporter_id = (select auth.uid()) or private.is_admin())
  )
);

-- Public helper is deliberately executable only by signed-in users.
