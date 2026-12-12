-- OWJ social platform foundation. Additive migration; does not alter weather tables.
create extension if not exists pgcrypto;
create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 username text unique check (username is null or username ~ '^[a-zA-Z0-9_]{3,24}' and char_length(username) between 3 and 24),
 display_name text not null default 'کاربر اوج' check (char_length(display_name) between 2 and 40),
 bio text not null default '' check (char_length(bio)<=300),
 avatar_path text,
 blue_tick boolean not null default false,
 premium_tick boolean not null default false,
 admin_tick boolean not null default false,
 active_user boolean not null default false,
 reputation integer not null default 0 check (reputation>=0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.admin_users (
 user_id uuid primary key references auth.users(id) on delete cascade,
 granted_at timestamptz not null default now(),
 granted_by uuid references auth.users(id)
);
create or replace function public.is_owj_admin() returns boolean language sql stable security definer set search_path=public as 'select exists(select 1 from public.admin_users where user_id=auth.uid())';
revoke all on function public.is_owj_admin() from public;
grant execute on function public.is_owj_admin() to authenticated;
create or replace function public.handle_new_owj_user() returns trigger language plpgsql security definer set search_path=public as '
begin
 insert into public.profiles(id,display_name) values(new.id,coalesce(nullif(new.raw_user_meta_data->>''display_name'',''''),''کاربر اوج'')) on conflict(id) do nothing;
 return new;
end;';
drop trigger if exists on_owj_auth_user_created on auth.users;
create trigger on_owj_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_owj_user();
create table if not exists public.posts (
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null references auth.users(id) on delete cascade,
 title text not null check(char_length(title) between 3 and 100),
 body text not null check(char_length(body) between 3 and 1500),
 kind text not null default 'general' check(kind in ('general','rain','dust','snow','storm')),
 city text not null,
 media_path text,
 status text not null default 'pending' check(status in ('pending','approved','rejected','hidden')),
 moderation_note text,
 moderated_by uuid references auth.users(id),
 moderated_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.post_likes (
 post_id uuid not null references public.posts(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(post_id,user_id)
);
create table if not exists public.comments (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.posts(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 body text not null check(char_length(body) between 1 and 1000),
 status text not null default 'pending' check(status in ('pending','approved','rejected','hidden')),
 created_at timestamptz not null default now(),
 moderated_by uuid references auth.users(id),
 moderated_at timestamptz
);
create table if not exists public.account_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 request_type text not null check(request_type in ('blue_tick','premium','active_user','admin_review')),
 reason text not null check(char_length(reason) between 5 and 1000),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 admin_note text,
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.badges (
 id text primary key,
 title text not null,
 description text not null,
 icon text not null,
 requirement jsonb not null default '{}'::jsonb,
 active boolean not null default true
);
create table if not exists public.user_badges (
 user_id uuid not null references auth.users(id) on delete cascade,
 badge_id text not null references public.badges(id) on delete cascade,
 awarded_by uuid references auth.users(id),
 awarded_at timestamptz not null default now(),
 primary key(user_id,badge_id)
);
create table if not exists public.chat_rooms (
 id uuid primary key default gen_random_uuid(),
 slug text unique not null,
 title text not null,
 city text,
 is_active boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.chat_messages (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references public.chat_rooms(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 body text not null check(char_length(body) between 1 and 1200),
 status text not null default 'pending' check(status in ('pending','approved','rejected','hidden')),
 created_at timestamptz not null default now(),
 moderated_by uuid references auth.users(id),
 moderated_at timestamptz
);
create table if not exists public.moderation_audit (
 id bigint generated always as identity primary key,
 admin_id uuid not null references auth.users(id),
 target_type text not null,
 target_id text not null,
 action text not null,
 note text,
 created_at timestamptz not null default now()
);
create index if not exists posts_public_feed_idx on public.posts(status,created_at desc);
create index if not exists comments_post_idx on public.comments(post_id,status,created_at);
create index if not exists chat_messages_room_idx on public.chat_messages(room_id,status,created_at);
create index if not exists account_requests_queue_idx on public.account_requests(status,created_at);
alter table public.profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.comments enable row level security;
alter table public.account_requests enable row level security;
alter table public.badges enable row level security;
alter table public.user_badges enable row level security;
alter table public.chat_rooms enable row level security;
alter table public.chat_messages enable row level security;
alter table public.moderation_audit enable row level security;
create policy "profiles public read" on public.profiles for select to anon,authenticated using(true);
create policy "profile owner update safe fields" on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy "profiles admin update" on public.profiles for update to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create or replace function public.guard_profile_privileges() returns trigger language plpgsql security definer set search_path=public as '
begin
 if not public.is_owj_admin() and (
   new.blue_tick is distinct from old.blue_tick or
   new.premium_tick is distinct from old.premium_tick or
   new.admin_tick is distinct from old.admin_tick or
   new.active_user is distinct from old.active_user or
   new.reputation is distinct from old.reputation
 ) then raise exception ''Privileged profile fields can only be changed by an administrator''; end if;
 return new;
end;';
drop trigger if exists guard_profile_privileges_trigger on public.profiles;
create trigger guard_profile_privileges_trigger before update on public.profiles for each row execute function public.guard_profile_privileges();
create policy "admins read admin list" on public.admin_users for select to authenticated using(public.is_owj_admin());
create policy "posts public approved" on public.posts for select to anon,authenticated using(status='approved' or author_id=auth.uid() or public.is_owj_admin());
create policy "posts create pending" on public.posts for insert to authenticated with check(author_id=auth.uid() and status='pending' and moderated_by is null and moderated_at is null);
create policy "posts admin update" on public.posts for update to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "posts owner delete pending" on public.posts for delete to authenticated using(author_id=auth.uid() and status='pending');
create policy "likes read" on public.post_likes for select to authenticated using(true);
create policy "likes own insert" on public.post_likes for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.posts p where p.id=post_id and p.status='approved'));
create policy "likes own delete" on public.post_likes for delete to authenticated using(user_id=auth.uid());
create policy "comments approved read" on public.comments for select to anon,authenticated using(status='approved' or author_id=auth.uid() or public.is_owj_admin());
create policy "comments pending insert" on public.comments for insert to authenticated with check(author_id=auth.uid() and status='pending');
create policy "comments admin moderate" on public.comments for update to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "requests owner read" on public.account_requests for select to authenticated using(user_id=auth.uid() or public.is_owj_admin());
create policy "requests owner insert" on public.account_requests for insert to authenticated with check(user_id=auth.uid() and status='pending' and reviewed_by is null);
create policy "requests admin review" on public.account_requests for update to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "badges public read" on public.badges for select to anon,authenticated using(active or public.is_owj_admin());
create policy "badges admin manage" on public.badges for all to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "user badges public read" on public.user_badges for select to anon,authenticated using(true);
create policy "user badges admin manage" on public.user_badges for all to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "rooms public read" on public.chat_rooms for select to anon,authenticated using(is_active or public.is_owj_admin());
create policy "rooms admin manage" on public.chat_rooms for all to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "chat approved read" on public.chat_messages for select to authenticated using(status='approved' or author_id=auth.uid() or public.is_owj_admin());
create policy "chat pending insert" on public.chat_messages for insert to authenticated with check(author_id=auth.uid() and status='pending');
create policy "chat admin moderate" on public.chat_messages for update to authenticated using(public.is_owj_admin()) with check(public.is_owj_admin());
create policy "audit admin read" on public.moderation_audit for select to authenticated using(public.is_owj_admin());
create policy "audit admin insert" on public.moderation_audit for insert to authenticated with check(public.is_owj_admin() and admin_id=auth.uid());
insert into public.badges(id,title,description,icon,requirement) values
('sky_eye','چشم آسمان','ثبت ۱۰ گزارش معتبر تأییدشده','🌤️','{"approved_reports":10}'),
('rain_watcher','دیده‌بان باران','ثبت ۵ گزارش بارش تأییدشده','🌧️','{"approved_rain_reports":5}'),
('snow_hunter','شکارچی برف','ثبت ۵ گزارش برف تأییدشده','❄️','{"approved_snow_reports":5}'),
('desert_guard','نگهبان کویر','ثبت ۱۰ گزارش گردوغبار تأییدشده','🏜️','{"approved_dust_reports":10}'),
('gold_reporter','گزارشگر طلایی','ثبت ۵۰ گزارش تأییدشده','🏆','{"approved_reports":50}')
on conflict(id) do nothing;
insert into public.chat_rooms(slug,title,city) values
('general','گفت‌وگوی عمومی اوج',null),
('birjand','اتاق بیرجند','بیرجند'),('qayen','اتاق قائن','قائن'),('ferdows','اتاق فردوس','فردوس'),
('tabas','اتاق طبس','طبس'),('nehbandan','اتاق نهبندان','نهبندان'),('sarbisheh','اتاق سربیشه','سربیشه'),
('boshrooyeh','اتاق بشرویه','بشرویه'),('khusf','اتاق خوسف','خوسف'),('sarayan','اتاق سرایان','سرایان'),('zirkuh','اتاق زیرکوه','زیرکوه')
on conflict(slug) do nothing;

-- Private media bucket; never expose user uploads as public objects.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('owj-media','owj-media',false,8388608,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=8388608,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
create policy "owj media owner upload" on storage.objects for insert to authenticated with check(bucket_id='owj-media' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "owj media owner read" on storage.objects for select to authenticated using(bucket_id='owj-media' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_owj_admin()));
create policy "owj media owner delete" on storage.objects for delete to authenticated using(bucket_id='owj-media' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_owj_admin()));
