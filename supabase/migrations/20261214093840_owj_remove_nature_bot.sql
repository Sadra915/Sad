-- Retire the automated nature gallery scheduler and private runtime helpers.
DO $$
DECLARE
  nature_job_id bigint;
BEGIN
  SELECT jobid INTO nature_job_id
  FROM cron.job
  WHERE jobname = 'owj-sad-nature-bot-every-three-hours';

  IF nature_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(nature_job_id);
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.owj_nature_bot_is_valid_token(text);
DROP FUNCTION IF EXISTS public.owj_nature_bot_claim_rotation();
DROP FUNCTION IF EXISTS public.owj_nature_bot_release_rotation();
DROP TABLE IF EXISTS private.owj_nature_bot_runtime;

-- The dedicated cache bucket is removed through the Supabase Storage API;
-- direct DELETE statements against storage.objects are deliberately avoided.
