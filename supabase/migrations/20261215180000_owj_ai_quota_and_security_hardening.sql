create schema if not exists private;

create table if not exists private.owj_ai_daily_usage (
  quota_key text not null,
  usage_day date not null default (timezone('utc', now())::date),
  requests integer not null default 0 check (requests >= 0),
  reserved_tokens integer not null default 0 check (reserved_tokens >= 0),
  updated_at timestamptz not null default now(),
  primary key (quota_key, usage_day)
);
revoke all on private.owj_ai_daily_usage from public, anon, authenticated;

create or replace function public.consume_owj_ai_quota(
  p_quota_key text,
  p_max_requests integer,
  p_max_tokens integer,
  p_reserved_tokens integer default 1000
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_row private.owj_ai_daily_usage%rowtype;
begin
  if p_reserved_tokens > p_max_tokens then return jsonb_build_object('allowed', false); end if;
  if length(coalesce(p_quota_key,'')) <> 64 or p_max_requests < 1 or p_max_requests > 100 or p_max_tokens < 1 or p_max_tokens > 50000 or p_reserved_tokens < 1 or p_reserved_tokens > 5000 then
    raise exception 'invalid quota parameters';
  end if;
  insert into private.owj_ai_daily_usage(quota_key, usage_day, requests, reserved_tokens)
  values (p_quota_key, timezone('utc', now())::date, 1, p_reserved_tokens)
  on conflict (quota_key, usage_day) do update
    set requests = private.owj_ai_daily_usage.requests + 1,
        reserved_tokens = private.owj_ai_daily_usage.reserved_tokens + p_reserved_tokens,
        updated_at = now()
    where private.owj_ai_daily_usage.requests < p_max_requests
      and private.owj_ai_daily_usage.reserved_tokens + p_reserved_tokens <= p_max_tokens
  returning * into v_row;
  if not found then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'remaining_requests', greatest(0, p_max_requests - v_row.requests));
end;
$$;
revoke all on function public.consume_owj_ai_quota(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_owj_ai_quota(text, integer, integer, integer) to service_role;

-- Restore safe profile reads for authenticated users without granting sensitive columns.
revoke select on public.profiles from anon, authenticated;
grant select (id, username, display_name, bio, avatar_path, blue_tick, premium_tick, admin_tick, active_user, reputation, created_at, updated_at, profile_cover_path, avatar_preset_slug, avatar_frame_slug, profile_theme_slug, chat_theme_slug, message_effect_slug, is_private, premium_expires_at, sticker_pack_slug) on public.profiles to anon, authenticated;

-- Hide internal moderation metadata from the public Data API while retaining public post fields.
revoke select on public.posts from anon, authenticated;
grant select (id, author_id, title, body, kind, city, media_path, status, created_at, media_type, media_size_bytes, visibility, comments_enabled, view_count, edited_at, deleted_at, published_at, location_label, weather_verified, weather_verified_at) on public.posts to anon, authenticated;


-- Poll voter identities are private; expose only aggregate counts and the caller's own choices.
create or replace function public.get_owj_poll_results(p_poll_id uuid)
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
revoke all on function public.get_owj_poll_results(uuid) from public;
grant execute on function public.get_owj_poll_results(uuid) to anon, authenticated;
revoke select on public.post_poll_votes from anon, authenticated;
drop policy if exists "post poll votes visible read" on public.post_poll_votes;
