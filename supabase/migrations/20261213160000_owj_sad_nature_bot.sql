-- Sad Nature Bot: one private rotation lock + one JSON feed cache.
-- No image bytes or social posts are written to the database or Storage.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE SCHEMA IF NOT EXISTS net;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA net;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'owj-nature-bot-cache',
  'owj-nature-bot-cache',
  true,
  1048576,
  ARRAY['application/json']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 1048576,
  allowed_mime_types = ARRAY['application/json']::text[];

COMMENT ON TABLE storage.buckets IS 'Storage bucket list; owj-nature-bot-cache stores only the single JSON manifest, never photo files.';

CREATE TABLE IF NOT EXISTS private.owj_nature_bot_runtime (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  locked_until timestamptz NOT NULL DEFAULT '-infinity'::timestamptz
);

INSERT INTO private.owj_nature_bot_runtime (singleton, locked_until)
VALUES (true, '-infinity'::timestamptz)
ON CONFLICT (singleton) DO NOTHING;

REVOKE ALL ON TABLE private.owj_nature_bot_runtime FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.owj_nature_bot_runtime TO service_role;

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

CREATE OR REPLACE FUNCTION public.owj_nature_bot_claim_rotation()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  affected integer;
BEGIN
  UPDATE private.owj_nature_bot_runtime
  SET locked_until = clock_timestamp() + interval '110 seconds'
  WHERE singleton = true
    AND locked_until < clock_timestamp();

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.owj_nature_bot_release_rotation()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  UPDATE private.owj_nature_bot_runtime
  SET locked_until = '-infinity'::timestamptz
  WHERE singleton = true;
$function$;

REVOKE ALL ON FUNCTION public.owj_nature_bot_is_valid_token(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.owj_nature_bot_claim_rotation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.owj_nature_bot_release_rotation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owj_nature_bot_is_valid_token(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.owj_nature_bot_claim_rotation() TO service_role;
GRANT EXECUTE ON FUNCTION public.owj_nature_bot_release_rotation() TO service_role;

-- Generated inside Vault; never placed in the repository or browser code.
SELECT vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'owj_nature_bot_token',
  'Private scheduler token for Sad Nature Bot rotation'
);

DO $$
DECLARE
  existing_job bigint;
BEGIN
  FOR existing_job IN
    SELECT jobid FROM cron.job WHERE jobname = 'owj-sad-nature-bot-every-minute'
  LOOP
    PERFORM cron.unschedule(existing_job);
  END LOOP;
END;
$$;

SELECT cron.schedule(
  'owj-sad-nature-bot-every-minute',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://cjukubapascypcwplknx.supabase.co/functions/v1/sad-nature-bot',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_LDDCxsFKUgqP6qgTTf4Npw_FjgKCgmB',
        'x-owj-bot-token', (
          SELECT decrypted_secret
          FROM vault.decrypted_secrets
          WHERE name = 'owj_nature_bot_token'
        )
      ),
      body := '{"action":"rotate"}'::jsonb,
      timeout_milliseconds := 25000
    );
  $job$
);
