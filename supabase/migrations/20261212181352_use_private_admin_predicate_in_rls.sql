-- Use the non-exposed, hardened private predicate in RLS policies.
-- This avoids publishing a SECURITY DEFINER admin-check RPC in the public Data API.
ALTER POLICY "user badges admin manage" ON public.user_badges
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

ALTER POLICY "owj media owner read" ON storage.objects
  USING (
    bucket_id = 'owj-media'
    AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR private.is_admin())
  );

ALTER POLICY "owj media owner delete" ON storage.objects
  USING (
    bucket_id = 'owj-media'
    AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR private.is_admin())
  );

DROP FUNCTION public.is_owj_admin();
