-- Move follow-state lookup out of the exposed public API schema.
-- Only this narrowly scoped helper is callable by anon/authenticated, and it
-- reports the caller's own follow state; it never exposes user_follows rows.

CREATE OR REPLACE FUNCTION private.owj_is_following_user(p_followed_id uuid)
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

REVOKE ALL ON FUNCTION private.owj_is_following_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO anon;
GRANT EXECUTE ON FUNCTION private.owj_is_following_user(uuid) TO anon, authenticated;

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
        OR (p.visibility = 'followers' AND private.owj_is_following_user(p.author_id))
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
        OR (p.visibility = 'followers' AND private.owj_is_following_user(p.author_id))
      )
  )
);

DROP FUNCTION public.owj_is_following_user(uuid);
