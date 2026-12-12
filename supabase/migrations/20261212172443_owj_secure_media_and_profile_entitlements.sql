-- OWJ production hardening: grant the server-only role table access, protect profile entitlements,
-- enforce Premium-only video insertion at the database and Storage layers, and secure cosmetic equip.

-- Edge Functions use the server-only service_role key. It is never shipped to browser code.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO service_role;

-- The browser may edit only profile presentation and identity fields.
REVOKE UPDATE ON TABLE public.profiles FROM authenticated;
GRANT UPDATE (
  username,
  display_name,
  bio,
  avatar_path,
  profile_cover_path,
  is_private
) ON TABLE public.profiles TO authenticated;

-- The owner/admin Edge Function must be able to read and update profile entitlements.
GRANT SELECT, UPDATE ON TABLE public.profiles TO service_role;

-- Cosmetic selection is a controlled server-side operation; a user cannot directly edit entitlement columns.
CREATE OR REPLACE FUNCTION private.equip_profile_cosmetic(p_cosmetic_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_slug text;
  v_type text;
  v_tier text;
  v_is_premium boolean := false;
  v_is_owned boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT c.slug, c.cosmetic_type, c.tier
    INTO v_slug, v_type, v_tier
  FROM public.cosmetic_catalog AS c
  WHERE c.id = p_cosmetic_id AND c.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cosmetic is unavailable';
  END IF;

  IF v_tier = 'premium' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles AS p
      WHERE p.id = v_user_id
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    ) INTO v_is_premium;

    SELECT EXISTS (
      SELECT 1
      FROM public.user_cosmetics AS uc
      WHERE uc.user_id = v_user_id AND uc.cosmetic_id = p_cosmetic_id
    ) INTO v_is_owned;

    IF NOT v_is_premium AND NOT v_is_owned THEN
      RAISE EXCEPTION 'Premium cosmetic entitlement required';
    END IF;
  END IF;

  CASE v_type
    WHEN 'avatar' THEN
      UPDATE public.profiles SET avatar_preset_slug = v_slug WHERE id = v_user_id;
    WHEN 'avatar_frame' THEN
      UPDATE public.profiles SET avatar_frame_slug = v_slug WHERE id = v_user_id;
    WHEN 'profile_theme' THEN
      UPDATE public.profiles SET profile_theme_slug = v_slug WHERE id = v_user_id;
    WHEN 'chat_theme' THEN
      UPDATE public.profiles SET chat_theme_slug = v_slug WHERE id = v_user_id;
    WHEN 'message_effect' THEN
      UPDATE public.profiles SET message_effect_slug = v_slug WHERE id = v_user_id;
    ELSE
      RAISE EXCEPTION 'This cosmetic type cannot be equipped';
  END CASE;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION private.equip_profile_cosmetic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.equip_profile_cosmetic(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.equip_profile_cosmetic(p_cosmetic_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.equip_profile_cosmetic(p_cosmetic_id);
$function$;

REVOKE ALL ON FUNCTION public.equip_profile_cosmetic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equip_profile_cosmetic(uuid) TO authenticated;

-- Restrictive rules are ANDed with current permissive owner/moderation policies.
-- They prevent the broad ownership policies from bypassing the Premium video entitlement.
CREATE POLICY "posts video entitlement insert gate"
ON public.posts AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "posts video entitlement update gate"
ON public.posts AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "stories video entitlement insert gate"
ON public.stories AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "stories video entitlement update gate"
ON public.stories AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "chat messages video entitlement insert gate"
ON public.chat_messages AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "chat messages video entitlement update gate"
ON public.chat_messages AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "direct messages video entitlement insert gate"
ON public.direct_messages AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

CREATE POLICY "direct messages video entitlement update gate"
ON public.direct_messages AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (
  private.is_admin()
  OR media_type IS DISTINCT FROM 'video'
  OR (
    media_path IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    )
  )
);

-- Remove both duplicate permissive upload policies. A duplicate permissive policy can widen access via OR.
DROP POLICY IF EXISTS "owj media own upload" ON storage.objects;
DROP POLICY IF EXISTS "owj media owner upload" ON storage.objects;

CREATE POLICY "owj media own upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'owj-media'
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
);

CREATE POLICY "owj media premium video upload gate"
ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  bucket_id <> 'owj-media'
  OR NOT (
    lower(name) ~ '\.(mp4|webm)$'
    OR COALESCE(lower(metadata->>'mimetype'), '') LIKE 'video/%'
  )
  OR private.is_admin()
  OR EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = (SELECT auth.uid())
      AND p.premium_tick = true
      AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
  )
);

CREATE POLICY "owj media premium video replace gate"
ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (
  bucket_id <> 'owj-media'
  OR NOT (
    lower(name) ~ '\.(mp4|webm)$'
    OR COALESCE(lower(metadata->>'mimetype'), '') LIKE 'video/%'
  )
  OR private.is_admin()
  OR EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = (SELECT auth.uid())
      AND p.premium_tick = true
      AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
  )
);
