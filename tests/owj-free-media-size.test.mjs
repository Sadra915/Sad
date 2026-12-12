import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261212173000_owj_enforce_free_media_webp_and_size.sql", import.meta.url),
  "utf8"
);

test("Free tier Storage upload requires WebP", () => {
  assert.match(migration, /storage\.objects AS RESTRICTIVE FOR INSERT TO authenticated/);
  assert.match(migration, /lower\(name\) ~ '\\\\.webp\$'/);
  assert.match(migration, /metadata->>'mimetype'.*image\/webp/);
});

test("Free tier Storage upload is capped at 15 MiB and fails closed on missing size", () => {
  assert.match(migration, /15728640/);
  assert.match(migration, /ELSE false/);
  assert.match(migration, /metadata->>'size'/);
});

test("Premium and server admin can keep original media subject to the bucket limit", () => {
  assert.match(migration, /private\.is_admin\(\)/);
  assert.match(migration, /p\.premium_tick = true/);
  assert.match(migration, /p\.premium_expires_at IS NULL OR p\.premium_expires_at > now\(\)/);
});

test("Free restrictions also apply to Storage object replacement", () => {
  assert.match(migration, /storage\.objects AS RESTRICTIVE FOR UPDATE TO authenticated/);
});
