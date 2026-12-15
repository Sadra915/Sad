-- Public chat rooms remain discoverable, but reading chat history requires an authenticated account.
drop policy if exists "chat messages anon read public rooms" on public.chat_messages;
revoke select on public.chat_messages from public, anon;
grant select on public.chat_messages to authenticated;

-- The social client only needs a member's own outgoing follow edges.
drop policy if exists "follows public read" on public.user_follows;
drop policy if exists "follows own read" on public.user_follows;
create policy "follows own read" on public.user_follows
for select to authenticated using (follower_id = (select auth.uid()));
revoke select on public.user_follows from public, anon, authenticated;
grant select on public.user_follows to authenticated;

-- Expose a curated leaderboard without public account UUIDs.
create or replace view public.league_public_leaderboard
with (security_barrier = true)
as
select
  s.week_start,
  p.username,
  p.display_name,
  p.blue_tick,
  p.premium_tick,
  s.points,
  s.contribution_count,
  (s.user_id = auth.uid()) as is_me
from public.league_weekly_scores s
join public.profiles p on p.id = s.user_id
where coalesce(p.is_private, false) = false;

revoke all on public.league_public_leaderboard from public;
grant select on public.league_public_leaderboard to anon, authenticated;
revoke select on public.league_weekly_scores from public, anon, authenticated;
