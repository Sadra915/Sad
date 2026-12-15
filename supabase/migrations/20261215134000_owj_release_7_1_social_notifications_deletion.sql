-- Owj 7.1: social activity notifications, bounded historical catch-up and release note.
create unique index if not exists notifications_social_event_once_idx
  on public.notifications(recipient_id, event_type, actor_id, entity_type, entity_id)
  where event_type in ('like','comment','follow')
    and actor_id is not null and entity_id is not null;

create or replace function private.notify_social_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_actor uuid;
  v_entity_type text;
  v_entity_id uuid;
  v_event_type text;
  v_title text;
  v_body text;
begin
  if tg_table_name = 'post_likes' then
    select p.author_id into v_recipient from public.posts p
      where p.id = new.post_id and p.status = 'approved' and p.deleted_at is null;
    v_actor := new.user_id; v_entity_type := 'post'; v_entity_id := new.post_id;
    v_event_type := 'like'; v_title := 'پستت پسندیده شد'; v_body := 'یک کاربر پستت را پسندید.';
  elsif tg_table_name = 'comments' then
    if new.status <> 'approved' or new.deleted_at is not null then return new; end if;
    select p.author_id into v_recipient from public.posts p
      where p.id = new.post_id and p.status = 'approved' and p.deleted_at is null;
    v_actor := new.author_id; v_entity_type := 'comment'; v_entity_id := new.id;
    v_event_type := 'comment'; v_title := 'دیدگاه جدید برای پستت';
    v_body := left(coalesce(new.body, 'برای پستت دیدگاه جدیدی ثبت شد.'), 500);
  elsif tg_table_name = 'user_follows' then
    v_recipient := new.followed_id; v_actor := new.follower_id;
    v_entity_type := 'profile'; v_entity_id := new.followed_id;
    v_event_type := 'follow'; v_title := 'دنبال‌کنندهٔ جدید';
    v_body := 'یک کاربر جدید تو را دنبال کرد.';
  else
    return new;
  end if;
  if v_recipient is null or v_actor is null or v_recipient = v_actor then return new; end if;
  insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body)
  values (v_recipient, v_actor, v_event_type, v_entity_type, v_entity_id, v_title, v_body)
  on conflict (recipient_id, event_type, actor_id, entity_type, entity_id)
    where event_type in ('like','comment','follow') and actor_id is not null and entity_id is not null
    do nothing;
  return new;
end;
$$;
revoke all on function private.notify_social_activity() from public, anon, authenticated;

drop trigger if exists post_like_notification_trigger on public.post_likes;
create trigger post_like_notification_trigger after insert on public.post_likes
for each row execute function private.notify_social_activity();
drop trigger if exists comment_notification_trigger on public.comments;
create trigger comment_notification_trigger after insert on public.comments
for each row execute function private.notify_social_activity();
drop trigger if exists follow_notification_trigger on public.user_follows;
create trigger follow_notification_trigger after insert on public.user_follows
for each row execute function private.notify_social_activity();

-- Catch up on the last 30 days, capped at 30 recent social events per account.
with activity as (
  select p.author_id recipient_id, l.user_id actor_id, 'like'::text event_type,
         'post'::text entity_type, l.post_id entity_id, l.created_at,
         'پستت پسندیده شد'::text title, 'یک کاربر پستت را پسندید.'::text body
  from public.post_likes l join public.posts p on p.id=l.post_id
  where l.created_at >= now()-interval '30 days' and p.status='approved' and p.deleted_at is null
  union all
  select p.author_id, c.author_id, 'comment', 'comment', c.id, c.created_at,
         'دیدگاه جدید برای پستت', left(coalesce(c.body,'برای پستت دیدگاه جدیدی ثبت شد.'),500)
  from public.comments c join public.posts p on p.id=c.post_id
  where c.created_at >= now()-interval '30 days' and c.status='approved'
    and c.deleted_at is null and p.status='approved' and p.deleted_at is null
  union all
  select f.followed_id, f.follower_id, 'follow', 'profile', f.followed_id, f.created_at,
         'دنبال‌کنندهٔ جدید', 'یک کاربر جدید تو را دنبال کرد.'
  from public.user_follows f where f.created_at >= now()-interval '30 days'
), ranked as (
  select *, row_number() over(partition by recipient_id order by created_at desc, entity_id) rn
  from activity where recipient_id is not null and actor_id is not null and recipient_id<>actor_id
)
insert into public.notifications(recipient_id, actor_id, event_type, entity_type, entity_id, title, body, created_at)
select recipient_id, actor_id, event_type, entity_type, entity_id, title, body, created_at
from ranked where rn<=30
on conflict (recipient_id, event_type, actor_id, entity_type, entity_id)
  where event_type in ('like','comment','follow') and actor_id is not null and entity_id is not null
  do nothing;

-- Announce the release once to every existing account.
insert into public.notifications(recipient_id, event_type, entity_type, title, body)
select u.id, 'system', 'release', 'اوج نسخهٔ ۷٫۱ منتشر شد',
       'اعلان لایک، دیدگاه و دنبال‌کننده؛ جبران اعلان‌های ۳۰ روز اخیر؛ حذف پست و پیام؛ دستیار هواشناسی با منابع و کیفیت هوای بیشتر.'
from auth.users u
where not exists (
  select 1 from public.notifications n
  where n.recipient_id=u.id and n.event_type='system'
    and n.entity_type='release' and n.title='اوج نسخهٔ ۷٫۱ منتشر شد'
);
