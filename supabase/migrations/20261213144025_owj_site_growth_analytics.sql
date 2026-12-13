create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  session_id uuid not null,
  event_type text not null check (event_type in ('page_view','auth_opened','signup_completed','post_published','cta_clicked')),
  page_path text not null check (char_length(page_path) between 1 and 180),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 160),
  utm_source text check (utm_source is null or char_length(utm_source) <= 80),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 80),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 100),
  event_label text check (event_label is null or char_length(event_label) <= 80),
  created_at timestamptz not null default now()
);

create index if not exists site_events_created_at_idx on public.site_events(created_at desc);
create index if not exists site_events_type_created_idx on public.site_events(event_type, created_at desc);
create index if not exists site_events_session_created_idx on public.site_events(session_id, created_at desc);

alter table public.site_events enable row level security;

revoke all on table public.site_events from anon, authenticated;
grant select on table public.site_events to authenticated;
grant all on table public.site_events to service_role;
grant usage, select on sequence public.site_events_id_seq to service_role;

drop policy if exists "site events owner and admin read" on public.site_events;
create policy "site events owner and admin read"
on public.site_events for select to authenticated
using (private.has_admin_role(array['owner','admin','ads_manager']));

comment on table public.site_events is 'Privacy-minimized first-party growth funnel events. No raw IP, email, or user ID is stored.';
