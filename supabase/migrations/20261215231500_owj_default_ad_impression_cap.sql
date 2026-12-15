create or replace function private.enforce_ad_daily_impression_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_cap integer; v_count integer;
begin
  if new.event_type = 'impression' then
    select coalesce(daily_impression_cap, 5000) into v_cap from public.ad_campaigns where id = new.campaign_id;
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
