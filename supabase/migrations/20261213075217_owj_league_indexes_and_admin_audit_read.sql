drop index if exists public.account_requests_one_pending_per_type_idx;
drop index if exists public.user_restrictions_active_user_scope_idx;
create index if not exists league_weekly_scores_user_idx
  on public.league_weekly_scores(user_id);
grant select on public.league_score_events to authenticated;
drop policy if exists "league score events admin read" on public.league_score_events;
create policy "league score events admin read"
  on public.league_score_events for select to authenticated
  using (private.is_admin());
