-- Harden legacy foundation policies by routing all admin checks through the
-- non-exposed private helper. The public wrapper is no longer callable via RPC.
begin;
drop policy if exists "requests admin review" on public.account_requests;
create policy "requests admin review" on public.account_requests
for update to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists "requests owner read" on public.account_requests;
create policy "requests owner read" on public.account_requests
for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

drop policy if exists "admins read admin list" on public.admin_users;
create policy "admins read admin list" on public.admin_users
for select to authenticated using (private.is_admin());

drop policy if exists "badges admin manage" on public.badges;
create policy "badges admin manage" on public.badges
for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists "badges public read" on public.badges;
create policy "badges public read" on public.badges
for select to anon, authenticated using (active = true);

drop policy if exists "rooms admin manage" on public.chat_rooms;
create policy "rooms admin manage" on public.chat_rooms
for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists "rooms public read" on public.chat_rooms;
create policy "rooms public read" on public.chat_rooms
for select to anon, authenticated using (is_active = true);

drop policy if exists "audit admin insert" on public.moderation_audit;
create policy "audit admin insert" on public.moderation_audit
for insert to authenticated with check (private.is_admin() and admin_id = (select auth.uid()));

drop policy if exists "audit admin read" on public.moderation_audit;
create policy "audit admin read" on public.moderation_audit
for select to authenticated using (private.is_admin());

drop policy if exists "profiles admin update" on public.profiles;
create policy "profiles admin update" on public.profiles
for update to authenticated using (private.is_admin()) with check (private.is_admin());

revoke all on function public.is_owj_admin() from public, anon, authenticated;
commit;
