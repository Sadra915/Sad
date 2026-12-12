-- The function is referenced by authenticated RLS policies on user_badges and Storage.
-- Keep it SECURITY DEFINER with a fixed empty search_path, and grant only authenticated callers.
CREATE OR REPLACE FUNCTION public.is_owj_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = (SELECT auth.uid())
  );
$function$;

REVOKE EXECUTE ON FUNCTION public.is_owj_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_owj_admin() TO authenticated;
