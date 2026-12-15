-- Owj 7.1: improve existing social notifications, bounded catch-up and release note.
-- Existing notification triggers are retained and their handlers are upgraded in place.
with duplicates as (
  select ctid, row_number() over (
    partition by recipient_id,event_type,actor_id,entity_type,entity_id
    order by created_at desc,id desc
  ) rn
  from public.notifications
  where event_type in ('like','comment','follow')
    and actor_id is not null and entity_id is not null
)
delete from public.notifications n using duplicates d
where n.ctid=d.ctid and d.rn>1;

create unique index if not exists notifications_social_event_once_idx
  on public.notifications(recipient_id,event_type,actor_id,entity_type,entity_id)
  where event_type in ('like','comment','follow')
    and actor_id is not null and entity_id is not null;

create or replace function private.notify_post_like()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare post_author uuid;
begin
  select p.author_id into post_author from public.posts p
  where p.id=new.post_id and p.status='approved' and p.deleted_at is null;
  if post_author is not null and post_author<>new.user_id then
    insert into public.notifications(recipient_id,actor_id,event_type,entity_type,entity_id,title,body)
    values(post_author,new.user_id,'like','post',new.post_id,'پستت پسندیده شد','یک کاربر پستت را پسندید.')
    on conflict (recipient_id,event_type,actor_id,entity_type,entity_id)
      where event_type in ('like','comment','follow') and actor_id is not null and entity_id is not null
      do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_post_like() from public,anon,authenticated;

create or replace function private.notify_new_comment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare post_author uuid;
begin
  if new.status<>'approved' or new.deleted_at is not null then return new; end if;
  select p.author_id into post_author from public.posts p
  where p.id=new.post_id and p.status='approved' and p.deleted_at is null;
  if post_author is not null and post_author<>new.author_id then
    insert into public.notifications(recipient_id,actor_id,event_type,entity_type,entity_id,title,body)
    values(post_author,new.author_id,'comment','comment',new.id,'دیدگاه جدید برای پستت',
      left(coalesce(new.body,'برای پستت دیدگاه جدیدی ثبت شد.'),500))
    on conflict (recipient_id,event_type,actor_id,entity_type,entity_id)
      where event_type in ('like','comment','follow') and actor_id is not null and entity_id is not null
      do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_new_comment() from public,anon,authenticated;

create or replace function private.notify_new_follow()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.followed_id is not null and new.follower_id is not null and new.followed_id<>new.follower_id then
    insert into public.notifications(recipient_id,actor_id,event_type,entity_type,entity_id,title,body)
    values(new.followed_id,new.follower_id,'follow','profile',new.follower_id,'دنبال‌کنندهٔ جدید','یک کاربر جدید تو را دنبال کرد.')
    on conflict (recipient_id,event_type,actor_id,entity_type,entity_id)
      where event_type in ('like','comment','follow') and actor_id is not null and entity_id is not null
      do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_new_follow() from public,anon,authenticated;

-- Catch up on the last 30 days, capped at 30 recent social events per account.
with activity as (
  select p.author_id recipient_id,l.user_id actor_id,'like'::text event_type,
         'post'::text entity_type,l.post_id entity_id,l.created_at,
         'پستت پسندیده شد'::text title,'یک کاربر پستت را پسندید.'::text body
  from public.post_likes l join public.posts p on p.id=l.post_id
  where l.created_at>=now()-interval '30 days' and p.status='approved' and p.deleted_at is null
  union all
  select p.author_id,c.author_id,'comment','comment',c.id,c.created_at,
         'دیدگاه جدید برای پستت',left(coalesce(c.body,'برای پستت دیدگاه جدیدی ثبت شد.'),500)
  from public.comments c join public.posts p on p.id=c.post_id
  where c.created_at>=now()-interval '30 days' and c.status='approved'
    and c.deleted_at is null and p.status='approved' and p.deleted_at is null
    and not exists (
      select 1 from public.notifications n
      where n.recipient_id=p.author_id and n.actor_id=c.author_id
        and n.event_type='comment' and n.entity_type='post' and n.entity_id=c.post_id
        and n.created_at between c.created_at-interval '5 minutes' and c.created_at+interval '5 minutes'
    )
  union all
  select f.followed_id,f.follower_id,'follow','profile',f.follower_id,f.created_at,
         'دنبال‌کنندهٔ جدید','یک کاربر جدید تو را دنبال کرد.'
  from public.user_follows f where f.created_at>=now()-interval '30 days'
), ranked as (
  select *,row_number() over(partition by recipient_id order by created_at desc,entity_id) rn
  from activity where recipient_id is not null and actor_id is not null and recipient_id<>actor_id
)
insert into public.notifications(recipient_id,actor_id,event_type,entity_type,entity_id,title,body,created_at)
select recipient_id,actor_id,event_type,entity_type,entity_id,title,body,created_at
from ranked where rn<=30
on conflict (recipient_id,event_type,actor_id,entity_type,entity_id)
  where event_type in ('like','comment','follow') and actor_id is not null and entity_id is not null
  do nothing;


-- New achievement: verify reports from three distinct cities in the province.
insert into public.badges(id,title,description,icon,requirement,active)
values('province_sky_scout','دیده‌بان آسمان استان','ثبت گزارش هواشناسی تأییدشده از سه شهر متفاوت خراسان جنوبی','🧭','{"verified_cities":3}'::jsonb,true)
on conflict (id) do update set
  title=excluded.title,description=excluded.description,icon=excluded.icon,
  requirement=excluded.requirement,active=true;

create or replace function private.award_province_sky_scout_badge()
returns trigger language plpgsql security definer set search_path = ''
as $
declare v_city_count integer; v_awarded integer;
begin
  if new.status<>'verified' then return new; end if;
  if tg_op='UPDATE' and old.status='verified' then return new; end if;
  select count(distinct city)::integer into v_city_count
  from public.weather_observations
  where reporter_id=new.reporter_id and status='verified';
  if v_city_count>=3 then
    insert into public.user_badges(user_id,badge_id,awarded_by)
    values(new.reporter_id,'province_sky_scout',new.verified_by)
    on conflict do nothing;
    get diagnostics v_awarded = row_count;
    if v_awarded>0 then
      insert into public.notifications(recipient_id,event_type,entity_type,title,body)
      values(new.reporter_id,'badge_awarded','badge','نشان جدید گرفتی 🧭',
        'نشان «دیده‌بان آسمان استان» برای گزارش‌های تأییدشده از سه شهر متفاوت به تو تعلق گرفت.');
    end if;
  end if;
  return new;
end;
$;
revoke all on function private.award_province_sky_scout_badge() from public,anon,authenticated;
drop trigger if exists award_province_sky_scout_badge on public.weather_observations;
create trigger award_province_sky_scout_badge
after update of status on public.weather_observations
for each row execute function private.award_province_sky_scout_badge();

-- Award the new badge to existing users who already meet its verified-city requirement.
with awarded as (
  insert into public.user_badges(user_id,badge_id,awarded_by)
  select reporter_id,'province_sky_scout',null
  from public.weather_observations
  where status='verified'
  group by reporter_id
  having count(distinct city)>=3
  on conflict do nothing
  returning user_id
)
insert into public.notifications(recipient_id,event_type,entity_type,title,body)
select user_id,'badge_awarded','badge','نشان جدید گرفتی 🧭',
       'نشان «دیده‌بان آسمان استان» برای گزارش‌های تأییدشده از سه شهر متفاوت به تو تعلق گرفت.'
from awarded;

-- Announce the release once to every existing account.
insert into public.notifications(recipient_id,event_type,entity_type,title,body)
select u.id,'system','release','اوج نسخهٔ ۷٫۱ منتشر شد',
       'اعلان لایک، دیدگاه و دنبال‌کننده؛ جبران اعلان‌های ۳۰ روز اخیر؛ حذف پست و پیام؛ دستیار هواشناسی با منابع و کیفیت هوای بیشتر؛ نشان جدید دیده‌بان آسمان استان.'
from auth.users u
where not exists (
  select 1 from public.notifications n where n.recipient_id=u.id
    and n.event_type='system' and n.entity_type='release'
    and n.title='اوج نسخهٔ ۷٫۱ منتشر شد'
);
