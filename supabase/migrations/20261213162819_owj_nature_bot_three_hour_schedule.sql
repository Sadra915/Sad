-- Move the existing Sad Nature Bot job from a one-minute cadence to every three hours.
-- Copy the existing command so the Vault-held token and Edge Function invocation remain unchanged.
DO $$
DECLARE
  v_command text;
  v_old_job_id bigint;
BEGIN
  SELECT command INTO v_command
    FROM cron.job
   WHERE jobname IN ('owj-sad-nature-bot-every-minute','owj-sad-nature-bot-every-three-hours')
   ORDER BY CASE WHEN jobname='owj-sad-nature-bot-every-three-hours' THEN 0 ELSE 1 END
   LIMIT 1;
  IF v_command IS NULL THEN
    RAISE EXCEPTION 'Existing Sad Nature Bot cron command was not found; refusing to create a replacement.';
  END IF;
  PERFORM cron.schedule('owj-sad-nature-bot-every-three-hours','0 */3 * * *',v_command);
  FOR v_old_job_id IN SELECT jobid FROM cron.job WHERE jobname='owj-sad-nature-bot-every-minute'
  LOOP
    PERFORM cron.unschedule(v_old_job_id);
  END LOOP;
END;
$$;
