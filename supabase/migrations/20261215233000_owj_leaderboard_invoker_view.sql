create or replace function private.get_public_league_rows()
returns table (
  week_start date,
  username text,
  display_name text,
  blue_tick boolean,
  premium_tick boolean,
  points integer,
  contribution_count integer,
  is_me boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.week_start, p.username, p.display_name, p.blue_tick, p.premium_tick,
         s.points, s.contribution_count, (s.user_id = auth.uid())
  from public.league_weekly_scores s
  join public.profiles p on p.id = s.user_id
  where coalesce(p.is_private, false) = false;
$$;
revoke all on function private.get_public_league_rows() from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.get_public_league_rows() to anon, authenticated;

create or replace view public.league_public_leaderboard
with (security_invoker = true, security_barrier = true)
as select * from private.get_public_league_rows();

revoke all on public.league_public_leaderboard from public;
grant select on public.league_public_leaderboard to anon, authenticated;
