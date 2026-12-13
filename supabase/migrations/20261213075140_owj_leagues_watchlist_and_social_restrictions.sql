alter table public.user_restrictions
  drop constraint if exists user_restrictions_scope_check;
alter table public.user_restrictions
  add constraint user_restrictions_scope_check
  check (scope = any (array['post','comment','chat','account','advertising','social']::text[]));

create index if not exists user_restrictions_active_user_scope_idx
  on public.user_restrictions(user_id, scope, expires_at)
  where revoked_at is null;

drop index if exists public.account_requests_one_pending_per_type_idx;
create unique index account_requests_one_pending_per_type_idx
  on public.account_requests(user_id, request_type)
  where status='pending';

create unique index if not exists weather_saved_places_user_city_uidx
  on public.weather_saved_places(user_id, city);

create table if not exists public.league_weekly_scores (
  week_start date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  points integer not null default 0 check (points >= 0),
  contribution_count integer not null default 0 check (contribution_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (week_start, user_id)
);

create index if not exists league_weekly_scores_points_idx
  on public.league_weekly_scores(week_start, points desc, user_id);

create table if not exists public.league_score_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  event_type text not null check (event_type in ('post','comment','verified_weather_observation','verified_weather_post')),
  entity_id uuid not null,
  points integer not null check (points > 0),
  created_at timestamptz not null default now(),
  unique (event_type, entity_id)
);

create index if not exists league_score_events_user_created_idx
  on public.league_score_events(user_id, created_at desc);

alter table public.league_weekly_scores enable row level security;
alter table public.league_score_events enable row level security;
revoke all on public.league_weekly_scores from public, anon, authenticated;
grant select on public.league_weekly_scores to anon, authenticated;
revoke all on public.league_score_events from public, anon, authenticated;
drop policy if exists "league weekly public read" on public.league_weekly_scores;
create policy "league weekly public read"
  on public.league_weekly_scores for select to anon, authenticated
  using (true);

create or replace function private.evaluate_league_badges(target_user uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  total_points integer := 0;
  total_weather integer := 0;
  rain_count integer := 0;
  snow_count integer := 0;
  dust_count integer := 0;
  storm_count integer := 0;
begin
  select coalesce(reputation,0) into total_points
  from public.profiles where id=target_user;

  insert into public.user_badges(user_id,badge_id)
  select target_user, badge_id
  from (values
    ('league_rising',25),
    ('league_silver',100),
    ('league_gold',300),
    ('league_platinum',750),
    ('league_diamond',1500),
    ('league_legend',3000)
  ) as thresholds(badge_id,threshold_points)
  where total_points >= threshold_points
  on conflict (user_id,badge_id) do nothing;

  select
    count(*),
    count(*) filter(where report_kind='rain'),
    count(*) filter(where report_kind='snow'),
    count(*) filter(where report_kind='dust'),
    count(*) filter(where report_kind='storm')
  into total_weather,rain_count,snow_count,dust_count,storm_count
  from (
    select kind as report_kind
    from public.posts
    where author_id=target_user and weather_verified=true and deleted_at is null
    union all
    select observation_type as report_kind
    from public.weather_observations
    where reporter_id=target_user and status='verified'
  ) verified_reports;

  if total_weather >= 5 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'community_meteorologist')
    on conflict do nothing;
  end if;
  if total_weather >= 10 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'sky_eye')
    on conflict do nothing;
  end if;
  if total_weather >= 50 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'gold_reporter')
    on conflict do nothing;
  end if;
  if rain_count >= 5 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'rain_watcher')
    on conflict do nothing;
  end if;
  if snow_count >= 5 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'snow_hunter')
    on conflict do nothing;
  end if;
  if dust_count >= 10 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'desert_guard')
    on conflict do nothing;
  end if;
  if storm_count >= 3 then
    insert into public.user_badges(user_id,badge_id) values(target_user,'storm_spotter')
    on conflict do nothing;
  end if;
end;
$function$;

create or replace function private.award_league_points(
  target_user uuid,
  event_key text,
  entity_key uuid,
  awarded_points integer,
  daily_limit integer
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  current_week date := date_trunc('week', now() at time zone 'UTC')::date;
  current_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  today_count integer := 0;
  inserted_event uuid;
begin
  if target_user is null or entity_key is null or awarded_points <= 0 then return; end if;

  select count(*) into today_count
  from public.league_score_events
  where user_id=target_user and event_type=event_key and created_at >= current_day;

  if today_count >= daily_limit then return; end if;

  insert into public.league_score_events(user_id,week_start,event_type,entity_id,points)
  values(target_user,current_week,event_key,entity_key,awarded_points)
  on conflict(event_type,entity_id) do nothing
  returning id into inserted_event;

  if inserted_event is null then return; end if;

  insert into public.league_weekly_scores(week_start,user_id,points,contribution_count,updated_at)
  values(current_week,target_user,awarded_points,1,now())
  on conflict(week_start,user_id) do update
    set points=public.league_weekly_scores.points+excluded.points,
        contribution_count=public.league_weekly_scores.contribution_count+1,
        updated_at=now();

  update public.profiles
  set reputation=greatest(0,reputation)+awarded_points, updated_at=now()
  where id=target_user;

  perform private.evaluate_league_badges(target_user);
end;
$function$;

create or replace function private.score_new_post()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.status='approved' and new.deleted_at is null then
    perform private.award_league_points(new.author_id,'post',new.id,3,3);
  end if;
  return new;
end;
$function$;

create or replace function private.score_new_comment()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.status='approved' and new.deleted_at is null then
    perform private.award_league_points(new.author_id,'comment',new.id,1,8);
  end if;
  return new;
end;
$function$;

create or replace function private.score_verified_weather_observation()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.status='verified' and old.status is distinct from 'verified' then
    perform private.award_league_points(new.reporter_id,'verified_weather_observation',new.id,12,10);
  end if;
  return new;
end;
$function$;

create or replace function private.score_verified_weather_post()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.weather_verified=true and old.weather_verified is distinct from true then
    perform private.award_league_points(new.author_id,'verified_weather_post',new.id,10,10);
  end if;
  return new;
end;
$function$;

drop trigger if exists owj_score_new_post on public.posts;
create trigger owj_score_new_post after insert on public.posts
for each row execute function private.score_new_post();

drop trigger if exists owj_score_new_comment on public.comments;
create trigger owj_score_new_comment after insert on public.comments
for each row execute function private.score_new_comment();

drop trigger if exists owj_score_verified_weather_observation on public.weather_observations;
create trigger owj_score_verified_weather_observation after update of status on public.weather_observations
for each row execute function private.score_verified_weather_observation();

drop trigger if exists owj_score_verified_weather_post on public.posts;
create trigger owj_score_verified_weather_post after update of weather_verified on public.posts
for each row execute function private.score_verified_weather_post();

revoke all on function private.evaluate_league_badges(uuid) from public, anon, authenticated;
revoke all on function private.award_league_points(uuid,text,uuid,integer,integer) from public, anon, authenticated;
revoke all on function private.score_new_post() from public, anon, authenticated;
revoke all on function private.score_new_comment() from public, anon, authenticated;
revoke all on function private.score_verified_weather_observation() from public, anon, authenticated;
revoke all on function private.score_verified_weather_post() from public, anon, authenticated;

create or replace function private.enforce_weather_watchlist_limit()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  is_premium boolean := false;
  saved_count integer := 0;
  allowed_count integer := 3;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));

  select (premium_tick and (premium_expires_at is null or premium_expires_at > now()))
  into is_premium from public.profiles where id=new.user_id;

  if coalesce(is_premium,false) then allowed_count := 20; end if;

  select count(*) into saved_count
  from public.weather_saved_places w
  where w.user_id=new.user_id and (tg_op='INSERT' or w.id <> new.id);

  if saved_count >= allowed_count then
    raise exception 'سقف مکان‌های ذخیره‌شده برای این حساب % مورد است.', allowed_count
      using errcode='23514';
  end if;
  return new;
end;
$function$;

drop trigger if exists owj_weather_watchlist_limit on public.weather_saved_places;
create trigger owj_weather_watchlist_limit before insert or update of user_id,city
on public.weather_saved_places for each row execute function private.enforce_weather_watchlist_limit();

revoke all on function private.enforce_weather_watchlist_limit() from public,anon,authenticated;

drop policy if exists "social restriction gate" on public.user_follows;
create policy "social restriction gate" on public.user_follows as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
drop policy if exists "social restriction gate" on public.post_likes;
create policy "social restriction gate" on public.post_likes as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
drop policy if exists "social restriction gate" on public.post_saves;
create policy "social restriction gate" on public.post_saves as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
drop policy if exists "social restriction gate" on public.post_reactions;
create policy "social restriction gate" on public.post_reactions as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
drop policy if exists "social restriction gate" on public.comment_reactions;
create policy "social restriction gate" on public.comment_reactions as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
drop policy if exists "social restriction gate" on public.story_views;
create policy "social restriction gate" on public.story_views as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
drop policy if exists "social restriction gate" on public.post_poll_votes;
create policy "social restriction gate" on public.post_poll_votes as restrictive for insert to authenticated
with check (not private.is_restricted((select auth.uid()),'social') or private.is_admin());
