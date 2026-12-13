-- Enable explicitly global advertising campaigns.
drop policy if exists "ad campaigns authenticated read" on public.ad_campaigns;
create policy "ad campaigns authenticated read"
on public.ad_campaigns for select to authenticated
using (
  (status = 'approved'
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
    and target_city in ('بیرجند', 'همه شهرها'))
  or advertiser_id = (select auth.uid())
  or private.has_admin_role(array['owner','admin','ads_manager'])
);
drop policy if exists "ad campaigns public active read" on public.ad_campaigns;
create policy "ad campaigns public active read"
on public.ad_campaigns for select to anon
using (
  status = 'approved'
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
  and target_city in ('بیرجند', 'همه شهرها')
);
