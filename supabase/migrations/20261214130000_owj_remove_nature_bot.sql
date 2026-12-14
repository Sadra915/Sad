-- Retire the automatic nature gallery scheduler and its private runtime helpers.
DO $$
DECLARE
  existing_job bigint;
BEGIN
  SELECT jobid INTO existing_job
  FROM cron.job
  WHERE jobname = 'owj-sad-nature-bot-every-three-hours'
  LIMIT 1;
  IF existing_job IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job);
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.owj_nature_bot_is_valid_token(text);
DROP FUNCTION IF EXISTS public.owj_nature_bot_claim_rotation();
DROP FUNCTION IF EXISTS public.owj_nature_bot_release_rotation();
DROP TABLE IF EXISTS private.owj_nature_bot_runtime;
