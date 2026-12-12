-- Enforce the Free-tier image format and size limit at Supabase Storage itself.
-- Free accounts may upload only optimized WebP images up to 15 MiB.
-- Active Premium accounts keep original supported media up to the bucket's 25 MiB limit.

CREATE POLICY "owj media free webp size insert gate"
ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  bucket_id <> 'owj-media'
  OR private.is_admin()
  OR EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = (SELECT auth.uid())
      AND p.premium_tick = true
      AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
  )
  OR (
    lower(name) ~ '\.webp$'
    AND lower(COALESCE(metadata->>'mimetype', '')) = 'image/webp'
    AND CASE
      WHEN COALESCE(metadata->>'size', '') ~ '^[0-9]{1,18}$'
      THEN (metadata->>'size')::bigint <= 15728640
      ELSE false
    END
  )
);

CREATE POLICY "owj media free webp size replace gate"
ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (
  bucket_id <> 'owj-media'
  OR private.is_admin()
  OR EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = (SELECT auth.uid())
      AND p.premium_tick = true
      AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
  )
  OR (
    lower(name) ~ '\.webp$'
    AND lower(COALESCE(metadata->>'mimetype', '')) = 'image/webp'
    AND CASE
      WHEN COALESCE(metadata->>'size', '') ~ '^[0-9]{1,18}$'
      THEN (metadata->>'size')::bigint <= 15728640
      ELSE false
    END
  )
);
