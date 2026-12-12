
-- Tighten the new RPC and remove avoidable policy overlap.
create or replace function public.create_post_poll(
  p_post_id uuid,
  p_question text,
  p_options text[],
  p_allow_multiple boolean default false,
  p_ends_at timestamptz default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  post_author uuid;
  new_poll_id uuid;
  option_count integer;
  distinct_count integer;
begin
  if caller_id is null then raise exception 'Sign in is required to create a poll'; end if;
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

drop policy if exists "post polls author create" on public.post_polls;
create policy "post polls author create" on public.post_polls
for insert to authenticated
with check (
  exists (select 1 from public.posts p
    where p.id = post_id and p.author_id = (select auth.uid())
      and p.status = 'approved' and p.deleted_at is null)
);
drop policy if exists "post poll options author create" on public.post_poll_options;
create policy "post poll options author create" on public.post_poll_options
for insert to authenticated
with check (
  exists (
    select 1 from public.post_polls pp
    join public.posts p on p.id = pp.post_id
    where pp.id = poll_id and p.author_id = (select auth.uid())
      and p.status = 'approved' and p.deleted_at is null
  )
);
grant insert on public.post_polls, public.post_poll_options to authenticated;

-- One SELECT policy per role on these new tables; moderation writes stay separate.
drop policy if exists "weather observations verified read" on public.weather_observations;
drop policy if exists "weather observations reporter read" on public.weather_observations;
drop policy if exists "weather observations reporter submit" on public.weather_observations;
drop policy if exists "weather observations moderator manage" on public.weather_observations;
create policy "weather observations anon verified read"
on public.weather_observations for select to anon
using (status = 'verified');
create policy "weather observations authenticated read"
on public.weather_observations for select to authenticated
using (
  status = 'verified'
  or reporter_id = (select auth.uid())
  or private.has_admin_role(array['owner','admin','moderator'])
);
create policy "weather observations reporter submit"
on public.weather_observations for insert to authenticated
with check (
  reporter_id = (select auth.uid()) and status = 'pending'
  and verified_by is null and verified_at is null
);
create policy "weather observations moderator update"
on public.weather_observations for update to authenticated
using (private.has_admin_role(array['owner','admin','moderator']))
with check (private.has_admin_role(array['owner','admin','moderator']));
create policy "weather observations moderator delete"
on public.weather_observations for delete to authenticated
using (private.has_admin_role(array['owner','admin','moderator']));

drop policy if exists "weather alerts public active read" on public.weather_alerts;
drop policy if exists "weather alerts moderator manage" on public.weather_alerts;
create policy "weather alerts anon active read"
on public.weather_alerts for select to anon
using (status = 'published' and starts_at <= now() and (ends_at is null or ends_at > now()));
create policy "weather alerts authenticated read"
on public.weather_alerts for select to authenticated
using (
  (status = 'published' and starts_at <= now() and (ends_at is null or ends_at > now()))
  or private.has_admin_role(array['owner','admin','moderator'])
);
create policy "weather alerts moderator insert"
on public.weather_alerts for insert to authenticated
with check (private.has_admin_role(array['owner','admin','moderator']));
create policy "weather alerts moderator update"
on public.weather_alerts for update to authenticated
using (private.has_admin_role(array['owner','admin','moderator']))
with check (private.has_admin_role(array['owner','admin','moderator']));
create policy "weather alerts moderator delete"
on public.weather_alerts for delete to authenticated
using (private.has_admin_role(array['owner','admin','moderator']));

-- Add first-class moderation support for community weather observations.
alter table public.moderation_actions
  drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions
  add constraint moderation_actions_action_check check (action = any (array[
    'warn','restrict_post','restrict_comment','restrict_chat','suspend','ban','restore',
    'hide_content','remove_content','remove_badge','revoke_tick','grant_premium','revoke_premium',
    'grant_blue_tick','revoke_blue_tick','grant_admin_tick','revoke_admin_tick',
    'grant_active_user','revoke_active_user','grant_badge','revoke_badge','resolve_report',
    'verify_weather_post','unverify_weather_post','verify_weather_observation',
    'unverify_weather_observation','reject_weather_observation'
  ]::text[]));
alter table public.moderation_actions
  drop constraint if exists moderation_actions_target_type_check;
alter table public.moderation_actions
  add constraint moderation_actions_target_type_check check (target_type = any (array[
    'user','post','comment','story','room_message','direct_message','ad','profile','weather_observation'
  ]::text[]));

alter table public.content_reports
  drop constraint if exists content_reports_target_type_check;
alter table public.content_reports
  add constraint content_reports_target_type_check check (target_type = any (array[
    'post','comment','story','chat_message','direct_message','profile','user','advertisement','admin','weather_observation'
  ]::text[]));

-- RLS expressions evaluate auth.uid() once per statement rather than once per row.
drop policy if exists "requests owner insert" on public.account_requests;
create policy "requests owner insert" on public.account_requests
for insert to authenticated
with check (
  user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null
);
drop policy if exists "likes own delete" on public.post_likes;
create policy "likes own delete" on public.post_likes
for delete to authenticated
using (user_id = (select auth.uid()));
drop policy if exists "likes own insert" on public.post_likes;
create policy "likes own insert" on public.post_likes
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.posts p where p.id = post_id and p.status = 'approved')
);
drop policy if exists "posts owner delete pending" on public.posts;
create policy "posts owner delete pending" on public.posts
for delete to authenticated
using (author_id = (select auth.uid()) and status = 'pending');
drop policy if exists "profile owner update safe fields" on public.profiles;
create policy "profile owner update safe fields" on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));
