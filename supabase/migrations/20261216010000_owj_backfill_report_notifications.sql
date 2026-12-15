-- Backfill report notifications for recent reports created before notification triggers existed.
insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
select r.reported_user_id, 'restriction', 'report', r.id,
  'اطلاعیهٔ بررسی محتوا',
  'دربارهٔ یکی از محتواهای مرتبط با حساب شما گزارشی ثبت شده است. این گزارش هنوز به معنی اثبات تخلف نیست و برای بررسی به تیم اوج ارجاع شده است.'
from public.content_reports r
where r.created_at >= now() - interval '30 days'
  and r.reported_user_id is not null
  and r.reported_user_id <> r.reporter_id
  and not exists (
    select 1 from public.notifications n
    where n.recipient_id = r.reported_user_id
      and n.event_type = 'restriction'
      and n.entity_type = 'report'
      and n.entity_id = r.id
  );

insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
select r.reporter_id, 'report_update', 'report', r.id,
  'به‌روزرسانی گزارش شما',
  case r.status
    when 'in_review' then 'گزارش شما وارد مرحلهٔ بررسی شده است.'
    when 'resolved' then 'بررسی گزارش شما به پایان رسیده است.'
    when 'dismissed' then 'گزارش شما پس از بررسی رد شده است.'
    else 'وضعیت گزارش شما به‌روزرسانی شده است.'
  end
from public.content_reports r
where r.updated_at >= now() - interval '30 days'
  and r.status <> 'pending'
  and not exists (
    select 1 from public.notifications n
    where n.recipient_id = r.reporter_id
      and n.event_type = 'report_update'
      and n.entity_type = 'report'
      and n.entity_id = r.id
  );

insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
select r.reported_user_id, 'report_update', 'report', r.id,
  'به‌روزرسانی بررسی محتوا',
  case r.status
    when 'resolved' then 'بررسی گزارش مرتبط با محتوای شما به پایان رسید.'
    when 'dismissed' then 'گزارش مرتبط با محتوای شما پس از بررسی رد شد.'
    when 'in_review' then 'گزارش مرتبط با محتوای شما وارد مرحلهٔ بررسی شد.'
    else 'وضعیت بررسی گزارش مرتبط با محتوای شما به‌روزرسانی شد.'
  end
from public.content_reports r
where r.updated_at >= now() - interval '30 days'
  and r.status <> 'pending'
  and r.reported_user_id is not null
  and r.reported_user_id <> r.reporter_id
  and not exists (
    select 1 from public.notifications n
    where n.recipient_id = r.reported_user_id
      and n.event_type = 'report_update'
      and n.entity_type = 'report'
      and n.entity_id = r.id
  );
