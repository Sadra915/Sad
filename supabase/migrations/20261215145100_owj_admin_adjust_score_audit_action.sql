-- Permit the audited score-adjustment action used by the owner/admin server endpoint.
alter table public.moderation_actions
  drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions
  add constraint moderation_actions_action_check check (
    action = any (array[
      'warn','restrict_post','restrict_comment','restrict_chat','suspend','ban','restore',
      'hide_content','remove_content','remove_badge','revoke_tick','grant_premium','revoke_premium',
      'grant_blue_tick','revoke_blue_tick','grant_admin_tick','revoke_admin_tick',
      'grant_active_user','revoke_active_user','grant_badge','revoke_badge','resolve_report',
      'verify_weather_post','unverify_weather_post','verify_weather_observation',
      'unverify_weather_observation','reject_weather_observation','adjust_score'
    ]::text[])
  );
