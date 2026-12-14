-- Remove the temporary service-role-only Storage cleanup gate.
DROP FUNCTION IF EXISTS public.owj_nature_bot_is_valid_token(text);
