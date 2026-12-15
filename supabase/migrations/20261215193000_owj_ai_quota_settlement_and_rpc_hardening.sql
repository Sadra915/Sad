create or replace function public.settle_owj_ai_quota(
  p_quota_key text,
  p_reserved_tokens integer,
  p_actual_tokens integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if length(coalesce(p_quota_key,'')) <> 64
    or p_reserved_tokens < 1 or p_reserved_tokens > 10000
    or p_actual_tokens < 0 or p_actual_tokens > 10000 then
    raise exception 'invalid quota settlement';
  end if;
  update private.owj_ai_daily_usage
  set reserved_tokens = greatest(0, reserved_tokens - p_reserved_tokens) + p_actual_tokens,
      updated_at = now()
  where quota_key = p_quota_key and usage_day = timezone('utc', now())::date;
end;
$$;
revoke all on function public.settle_owj_ai_quota(text, integer, integer) from public, anon, authenticated;
grant execute on function public.settle_owj_ai_quota(text, integer, integer) to service_role;

-- Keep the privileged implementation outside the exposed Data API schema.
create or replace function private.get_owj_poll_results_impl(p_poll_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if not exists (
    select 1 from public.post_polls pp join public.posts p on p.id = pp.post_id
    where pp.id = p_poll_id and p.status = 'approved' and p.deleted_at is null and p.visibility = 'public'
  ) then
    raise exception 'poll_not_available' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', po.id, 'text', po.option_text, 'votes', coalesce(v.cnt,0)) order by po.position)
      from public.post_poll_options po left join (select option_id, count(*)::integer cnt from public.post_poll_votes where poll_id = p_poll_id group by option_id) v on v.option_id = po.id where po.poll_id = p_poll_id), '[]'::jsonb),
    'total_votes', (select count(*)::integer from public.post_poll_votes where poll_id = p_poll_id),
    'my_votes', coalesce((select jsonb_agg(option_id) from public.post_poll_votes where poll_id = p_poll_id and voter_id = auth.uid()), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function private.get_owj_poll_results_impl(uuid) from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.get_owj_poll_results_impl(uuid) to anon, authenticated;

create or replace function public.get_owj_poll_results(p_poll_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.get_owj_poll_results_impl(p_poll_id);
$$;
revoke all on function public.get_owj_poll_results(uuid) from public;
grant execute on function public.get_owj_poll_results(uuid) to anon, authenticated;
