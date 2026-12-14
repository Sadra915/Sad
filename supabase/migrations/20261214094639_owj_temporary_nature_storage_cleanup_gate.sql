-- Temporary service-role-only token gate used to delete the retired Storage bucket via its API.
CREATE OR REPLACE FUNCTION public.owj_nature_bot_is_valid_token(p_token text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    p_token IS NOT NULL
    AND p_token <> ''
    AND EXISTS (
      SELECT 1
      FROM vault.decrypted_secrets s
      WHERE s.name = 'owj_nature_bot_token'
        AND s.decrypted_secret = p_token
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION public.owj_nature_bot_is_valid_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owj_nature_bot_is_valid_token(text) TO service_role;
