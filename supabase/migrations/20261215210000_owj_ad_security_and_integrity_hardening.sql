-- Server-authoritative DM edit timestamps; clients cannot forge edited_at.
create or replace function private.guard_direct_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and (select auth.uid()) is not null then
    new.sender_id := (select auth.uid());
    new.created_at := now();
    new.edited_at := null;
  elsif tg_op = 'UPDATE' and (select auth.uid()) is not null and not private.is_admin() then
    if new.sender_id is distinct from old.sender_id
      or new.conversation_id is distinct from old.conversation_id
      or new.created_at is distinct from old.created_at then
      raise exception 'Message sender, conversation and timestamp cannot be changed';
    end if;
    if new.body is distinct from old.body then
      new.edited_at := now();
    else
      new.edited_at := old.edited_at;
    end if;
  end if;
  return new;
end;
$$;

-- Prevent advertiser updates from changing moderation decisions and require HTTPS destinations.
create or replace function private.guard_ad_campaign_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.destination_url is not null and new.destination_url !~* '^https://[^[:space:]]+$' then
    raise exception 'destination_url_must_use_https' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE'
    and coalesce(auth.role(), '') <> 'service_role'
    and not private.has_admin_role(array['owner','admin','ads_manager']::text[])
    and (
      new.reviewed_by is distinct from old.reviewed_by
      or new.review_note is distinct from old.review_note
      or new.reviewed_at is distinct from old.reviewed_at
    ) then
    raise exception 'advertiser_cannot_change_review_metadata' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_ad_campaign_integrity() from public, anon, authenticated;
drop trigger if exists ad_campaign_integrity_guard on public.ad_campaigns;
create trigger ad_campaign_integrity_guard
before insert or update on public.ad_campaigns
for each row execute function private.guard_ad_campaign_integrity();

-- Bound click events independently from impressions; client-generated UUIDs cannot bypass the DB cap.
alter table public.ad_campaigns
  add column if not exists daily_click_cap integer not null default 100
  check (daily_click_cap between 1 and 100000);

create table if not exists private.ad_daily_click_counters (
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  event_day date not null,
  click_count integer not null default 0 check (click_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (campaign_id, event_day)
);
revoke all on private.ad_daily_click_counters from public, anon, authenticated;

create or replace function private.enforce_ad_daily_impression_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_cap integer; v_count integer;
begin
  if new.event_type = 'impression' then
    select daily_impression_cap into v_cap from public.ad_campaigns where id = new.campaign_id;
    if v_cap is null or v_cap <= 0 then return new; end if;
    insert into private.ad_daily_impression_counters(campaign_id,event_day,impression_count)
    values(new.campaign_id,new.event_day,1)
    on conflict (campaign_id,event_day) do update
      set impression_count = private.ad_daily_impression_counters.impression_count + 1, updated_at = now()
      where private.ad_daily_impression_counters.impression_count < v_cap
    returning impression_count into v_count;
    if v_count is null then raise exception using errcode = 'P0001', message = 'daily_impression_cap_reached'; end if;
  elsif new.event_type = 'click' then
    select daily_click_cap into v_cap from public.ad_campaigns where id = new.campaign_id;
    insert into private.ad_daily_click_counters(campaign_id,event_day,click_count)
    values(new.campaign_id,new.event_day,1)
    on conflict (campaign_id,event_day) do update
      set click_count = private.ad_daily_click_counters.click_count + 1, updated_at = now()
      where private.ad_daily_click_counters.click_count < v_cap
    returning click_count into v_count;
    if v_count is null then raise exception using errcode = 'P0001', message = 'daily_click_cap_reached'; end if;
  end if;
  return new;
end;
$$;

-- Privacy-minimized IP fingerprint for analytics rate limiting; no raw IP is stored.
alter table public.site_events add column if not exists source_fingerprint text;
create index if not exists site_events_source_fingerprint_created_idx
  on public.site_events(source_fingerprint, created_at desc)
  where source_fingerprint is not null;

-- Remove privilege-looking user metadata on creation and every subsequent update.
create or replace function private.strip_user_supplied_privilege_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb)
    - array['role','is_admin','admin','owner','is_owner','moderator','is_moderator','permissions','admin_role'];
  return new;
end;
$$;
revoke all on function private.strip_user_supplied_privilege_metadata() from public, anon, authenticated;
drop trigger if exists strip_user_supplied_privilege_metadata_trigger on auth.users;
create trigger strip_user_supplied_privilege_metadata_trigger
before insert or update of raw_user_meta_data on auth.users
for each row execute function private.strip_user_supplied_privilege_metadata();
update auth.users
set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
  - array['role','is_admin','admin','owner','is_owner','moderator','is_moderator','permissions','admin_role']
where coalesce(raw_user_meta_data, '{}'::jsonb) ?| array['role','is_admin','admin','owner','is_owner','moderator','is_moderator','permissions','admin_role'];
