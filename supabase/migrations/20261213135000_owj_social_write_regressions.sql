-- Repair authenticated post creation and anonymous poll reads without weakening profile entitlements
-- 1) League scoring is executed by private SECURITY DEFINER trigger routines.
--    Its nested profile update may change reputation only; all entitlement fields
--    remain protected, and direct client updates still fail at trigger depth 1.

CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_admin() AND (
    NEW.blue_tick IS DISTINCT FROM OLD.blue_tick OR
    NEW.premium_tick IS DISTINCT FROM OLD.premium_tick OR
    NEW.admin_tick IS DISTINCT FROM OLD.admin_tick OR
    NEW.active_user IS DISTINCT FROM OLD.active_user OR
    (NEW.reputation IS DISTINCT FROM OLD.reputation AND pg_trigger_depth() <= 1) OR
    NEW.premium_expires_at IS DISTINCT FROM OLD.premium_expires_at OR
    NEW.contact_email_verified IS DISTINCT FROM OLD.contact_email_verified
  ) THEN
    RAISE EXCEPTION 'Trusted profile fields can only be changed by an administrator';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profile_privileges() FROM PUBLIC, anon, authenticated;

-- 2) Anonymous poll visibility policies must not query user_follows directly:
--    anon intentionally has no SELECT privilege on that table. This helper returns
--    only the calling user's own follow state and returns false for anonymous users.

CREATE OR REPLACE FUNCTION public.owj_is_following_user(p_followed_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.user_follows AS f
       WHERE f.follower_id = (SELECT auth.uid())
         AND f.followed_id = p_followed_id
     );
$function$;

REVOKE ALL ON FUNCTION public.owj_is_following_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owj_is_following_user(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS "post polls visible read" ON public.post_polls;
CREATE POLICY "post polls visible read"
ON public.post_polls
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.posts AS p
    WHERE p.id = post_polls.post_id
      AND p.status = 'approved'
      AND p.deleted_at IS NULL
      AND (
        p.visibility = 'public'
        OR p.author_id = (SELECT auth.uid())
        OR (p.visibility = 'followers' AND public.owj_is_following_user(p.author_id))
      )
  )
);

DROP POLICY IF EXISTS "post poll options visible read" ON public.post_poll_options;
CREATE POLICY "post poll options visible read"
ON public.post_poll_options
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.post_polls AS pp
    JOIN public.posts AS p ON p.id = pp.post_id
    WHERE pp.id = post_poll_options.poll_id
      AND p.status = 'approved'
      AND p.deleted_at IS NULL
      AND (
        p.visibility = 'public'
        OR p.author_id = (SELECT auth.uid())
        OR (p.visibility = 'followers' AND public.owj_is_following_user(p.author_id))
      )
  )
);
