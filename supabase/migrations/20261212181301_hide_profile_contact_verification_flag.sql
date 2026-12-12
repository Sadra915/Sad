-- Keep the contact-email verification state private.
-- Browser clients receive only the profile columns required by the application.
REVOKE SELECT ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, username, display_name, bio, avatar_path,
  blue_tick, premium_tick, admin_tick, active_user, reputation,
  created_at, updated_at, profile_cover_path, avatar_preset_slug,
  avatar_frame_slug, profile_theme_slug, chat_theme_slug,
  message_effect_slug, is_private, premium_expires_at
) ON TABLE public.profiles TO anon, authenticated;
