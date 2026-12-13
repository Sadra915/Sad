import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const runtime = await readFile(new URL("../runtime-config.js", import.meta.url), "utf8");
const featureFiles = ["site-features.js", "report-form.js"];
const edgeFiles = [
  "../supabase/functions/username-login/index.ts",
  "../supabase/functions/record-ad-event/index.ts",
  "../supabase/functions/admin-user-action/index.ts",
  "../supabase/functions/admin-user-search/index.ts",
  "../supabase/functions/owj-media-upload/index.ts",
  "../supabase/functions/record-site-event/index.ts",
];

test("all optional legacy frontend modules use the canonical OWJ runtime config", async () => {
  assert.match(runtime, /window\.OWJ_CONFIG/);
  for (const file of featureFiles) {
    const source = await readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.match(source, /window\.OWJ_CONFIG/);
    assert.match(source, /createClient\(OWJ_CONFIG\.supabaseUrl, OWJ_CONFIG\.publishableKey\)/);
    assert.doesNotMatch(source, /ukghbwqfgibsxcsundkt/);
  }
});

test("Edge Functions prefer OWJ_ALLOWED_ORIGIN and retain the legacy alias during migration", async () => {
  for (const file of edgeFiles) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.match(source, /Deno\.env\.get\("OWJ_ALLOWED_ORIGIN"\)/);
    assert.match(source, /Deno\.env\.get\("HAVA_ALLOWED_ORIGIN"\)/);
  }
});
