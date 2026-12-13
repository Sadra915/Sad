import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source=await readFile(new URL("../supabase/functions/owj-media-upload/index.ts",import.meta.url),"utf8");
const migration=await readFile(new URL("../supabase/migrations/20261212173810_owj_secure_upload_pipeline.sql",import.meta.url),"utf8");
const frontend=await readFile(new URL("../social-app.js",import.meta.url),"utf8");

test("browser media uploads call the secure Edge Function",()=>{
  assert.match(frontend,/functions\.invoke\("owj-media-upload"/);
  assert.doesNotMatch(frontend,/storage\.from\("owj-media"\)\.upload\(/);
});
test("Edge Function authenticates and reads current Premium entitlement from the database",()=>{
  assert.match(source,/caller\.auth\.getUser\(\)/);
  assert.match(source,/from\("profiles"\)/);
  assert.match(source,/premium_tick,premium_expires_at/);
  assert.match(source,/from\("admin_users"\)/);
});
test("Edge Function rejects Free videos and non-WebP Free images, and validates file bytes",()=>{
  assert.match(source,/type\.startsWith\("video\/"\) && !originalAllowed/);
  assert.match(source,/!originalAllowed && type!=="image\/webp"/);
  assert.match(source,/matchesSignature\(type,bytes\)/);
  assert.match(source,/FREE_IMAGE_BYTES/);
  assert.match(source,/PREMIUM_MEDIA_BYTES/);
  assert.ok(source.indexOf("matchesSignature(type,bytes)")<source.indexOf('.storage.from("owj-media").upload'));
});
test("direct authenticated Storage uploads and replacements are disabled",()=>{
  assert.match(migration,/DROP POLICY IF EXISTS "owj media own upload"/);
  assert.match(migration,/DROP POLICY IF EXISTS "owj media owner upload"/);
  assert.match(migration,/DROP POLICY IF EXISTS "owj media own replace"/);
});


test("advertising uploads require owner, admin or ads_manager and images only", () => {
  assert.match(source, /"covers", "ads"/);
  assert.match(source, /select\("user_id,role"\)/);
  assert.match(source, /canManageAds/);
  assert.match(source, /folder==="ads" && !file\.type\.toLowerCase\(\)\.startsWith\("image\/"\)/);
});
