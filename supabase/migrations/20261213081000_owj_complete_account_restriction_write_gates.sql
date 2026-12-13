do $$
declare
  target_table text;
begin
  foreach target_table in array array['weather_saved_places','weather_observations','post_polls','post_poll_options','user_notification_preferences']
  loop
    execute format('drop policy if exists %I on public.%I','account restriction gate',target_table);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (not private.is_restricted((select auth.uid()), %L) or private.is_admin()) with check (not private.is_restricted((select auth.uid()), %L) or private.is_admin())',
      'account restriction gate',target_table,'account','account'
    );
  end loop;
end
$$;
