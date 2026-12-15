-- Validate report targets on the server and derive the reported account from the actual row.
create or replace function private.enforce_content_report_daily_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reported_user uuid;
  v_count integer;
begin
  case new.target_type
    when 'post' then
      select author_id into v_reported_user from public.posts where id = new.target_id and deleted_at is null;
    when 'comment' then
      select author_id into v_reported_user from public.comments where id = new.target_id and deleted_at is null;
    when 'story' then
      select author_id into v_reported_user from public.stories where id = new.target_id;
    when 'chat_message' then
      select author_id into v_reported_user from public.chat_messages where id = new.target_id and deleted_at is null;
    when 'direct_message' then
      select dm.sender_id into v_reported_user
      from public.direct_messages dm
      where dm.id = new.target_id and dm.deleted_at is null
        and exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = dm.conversation_id and cm.user_id = new.reporter_id
        );
    when 'profile', 'user' then
      select id into v_reported_user from auth.users where id = new.target_id;
    when 'advertisement' then
      select advertiser_id into v_reported_user from public.ad_campaigns where id = new.target_id;
    when 'admin' then
      select user_id into v_reported_user from public.admin_users where user_id = new.target_id;
    when 'weather_observation' then
      select reporter_id into v_reported_user from public.weather_observations where id = new.target_id;
    else
      v_reported_user := null;
  end case;
  if not found or v_reported_user is null then
    raise exception 'invalid_report_target' using errcode = '23503';
  end if;
  new.reported_user_id := v_reported_user;

  insert into private.content_report_daily_usage(reporter_id, usage_day, report_count)
  values (new.reporter_id, timezone('utc', now())::date, 1)
  on conflict (reporter_id, usage_day) do update
    set report_count = private.content_report_daily_usage.report_count + 1
    where private.content_report_daily_usage.report_count < 10
  returning report_count into v_count;
  if not found then
    raise exception 'daily_report_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_content_report_daily_limit() from public, anon, authenticated;
