-- Notify the reported account without exposing the reporter's identity.
create or replace function private.notify_content_report_parties()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_status text;
begin
  v_reason := case new.reason
    when 'spam' then 'اسپم یا تبلیغات ناخواسته'
    when 'harassment' then 'آزار یا توهین'
    when 'nudity' then 'محتوای جنسی نامناسب'
    when 'hate' then 'محتوای نفرت‌پراکن'
    when 'impersonation' then 'جعل هویت'
    when 'privacy' then 'نقض حریم خصوصی'
    when 'misinformation' then 'اطلاعات نادرست'
    when 'fake_weather_alert' then 'هشدار هواشناسی نادرست'
    when 'unsafe_ad' then 'تبلیغ ناامن'
    when 'nudity' then 'محتوای نامناسب'
    when 'violence' then 'محتوای خشونت‌آمیز'
    when 'scam' then 'کلاهبرداری'
    else 'سایر موارد'
  end;

  if tg_op = 'INSERT' then
    if new.reported_user_id is not null and new.reported_user_id <> new.reporter_id then
      insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
      values (
        new.reported_user_id, 'restriction', 'report', new.id,
        'اطلاعیهٔ بررسی محتوا',
        'دربارهٔ یکی از محتواهای مرتبط با حساب شما گزارشی با موضوع «' || v_reason || '» ثبت شده است. این گزارش هنوز به معنی اثبات تخلف نیست و برای بررسی به تیم اوج ارجاع شده است.'
      );
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    v_status := case new.status
      when 'in_review' then 'گزارش وارد مرحلهٔ بررسی شد.'
      when 'resolved' then 'بررسی گزارش به پایان رسید.'
      when 'dismissed' then 'گزارش پس از بررسی رد شد.'
      else 'وضعیت گزارش تغییر کرد.'
    end;
    insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
    values (new.reporter_id, 'report_update', 'report', new.id, 'به‌روزرسانی گزارش شما', v_status);
    if new.reported_user_id is not null and new.reported_user_id <> new.reporter_id then
      insert into public.notifications(recipient_id, event_type, entity_type, entity_id, title, body)
      values (new.reported_user_id, 'report_update', 'report', new.id, 'به‌روزرسانی بررسی محتوا',
        case new.status when 'resolved' then 'بررسی گزارش مرتبط با محتوای شما به پایان رسید.'
          when 'dismissed' then 'گزارش مرتبط با محتوای شما پس از بررسی رد شد.'
          else 'وضعیت بررسی گزارش مرتبط با محتوای شما به‌روزرسانی شد.' end);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_content_report_parties() from public, anon, authenticated;

drop trigger if exists content_report_notification_trigger on public.content_reports;
create trigger content_report_notification_trigger
after insert or update of status on public.content_reports
for each row execute function private.notify_content_report_parties();

-- Atomic per-account daily report quota to stop report flooding.
create table if not exists private.content_report_daily_usage (
  reporter_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null,
  report_count integer not null default 0 check (report_count >= 0),
  primary key (reporter_id, usage_day)
);
revoke all on private.content_report_daily_usage from public, anon, authenticated;

create or replace function private.enforce_content_report_daily_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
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
drop trigger if exists content_report_daily_limit_trigger on public.content_reports;
create trigger content_report_daily_limit_trigger
before insert on public.content_reports
for each row execute function private.enforce_content_report_daily_limit();
