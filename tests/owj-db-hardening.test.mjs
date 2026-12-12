import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261212172443_owj_secure_media_and_profile_entitlements.sql", import.meta.url),
  "utf8"
);

test("service role receives server-side public schema access only", () => {
  assert.match(migration, /GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role/);
  assert.match(migration, /ALTER DEFAULT PRIVILEGES IN SCHEMA public[\s\S]*GRANT ALL PRIVILEGES ON TABLES TO service_role/);
});

test("browser cannot update premium, trust, reputation or moderation profile fields", () => {
  assert.match(migration, /REVOKE UPDATE ON TABLE public\.profiles FROM authenticated/);
  assert.match(migration, /GRANT UPDATE \([\s\S]*username,[\s\S]*display_name,[\s\S]*bio,[\s\S]*avatar_path,[\s\S]*profile_cover_path,[\s\S]*is_private[\s\S]*\) ON TABLE public\.profiles TO authenticated/);
});

test("video entitlements are restrictive on all publishing surfaces", () => {
  for (const table of ["posts", "stories", "chat_messages", "direct_messages"]) {
    assert.match(migration, new RegExp(`CREATE POLICY "[^"]+"\\s+ON public\\.${table} AS RESTRICTIVE FOR INSERT`));
  }
  assert.match(migration, /premium_tick = true/);
  assert.match(migration, /premium_expires_at IS NULL OR p\.premium_expires_at > now\(\)/);
});

test("duplicate storage upload policies are removed and videos are gated", () => {
  assert.match(migration, /DROP POLICY IF EXISTS "owj media own upload"/);
  assert.match(migration, /DROP POLICY IF EXISTS "owj media owner upload"/);
  assert.match(migration, /storage\.objects AS RESTRICTIVE FOR INSERT TO authenticated/);
  assert.match(migration, /metadata->>'mimetype'/);
});

test("premium cosmetic equip uses a protected server-side entitlement function", () => {
  assert.match(migration, /private\.equip_profile_cosmetic/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.equip_profile_cosmetic\(uuid\) TO authenticated/);
});
