-- Browser media writes now go through the authenticated Edge Function.
-- The Edge Function checks the live tier and actual file bytes before server-side Storage upload.
DROP POLICY IF EXISTS "owj media own upload" ON storage.objects;
DROP POLICY IF EXISTS "owj media owner upload" ON storage.objects;
DROP POLICY IF EXISTS "owj media own replace" ON storage.objects;
