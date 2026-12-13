import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const admin = await read("../admin-app.js");
const social = await read("../social-app.js");
const edge = await read("../supabase/functions/admin-user-action/index.ts");
const html = await read("../admin.html");
const sw = await read("../service-worker.js");

test("badge award is verified against the persisted user_badges row", () => {
  assert.ok(admin.includes('typeof data?.badge_verified === "boolean"'));
  assert.ok(edge.includes("badge_verified: badgeVerified"));
  assert.ok(edge.includes("badgeAuditWarning"));
  assert.ok(edge.includes('onConflict: "user_id,badge_id"'));
});

test("ads render in short feeds instead of requiring five posts", () => {
  assert.ok(!social.includes("postCount < 5"));
  assert.ok(social.includes("postCards[1] || postCards[0]"));
});

test("admin only offers supported placement and renews expired campaigns", () => {
  assert.ok(admin.includes('option value="feed_inline"'));
  assert.ok(!admin.includes('option value="home_banner"'));
  assert.ok(admin.includes("data-repair"));
  assert.ok(admin.includes('target_city: "همه شهرها"'));
  assert.ok(admin.includes('name="premium_excluded" type="checkbox">'));
});

test("admin and feed assets use the new cache versions", () => {
  assert.ok(html.includes("admin-app.js?v=20261213c"));
  assert.ok(sw.includes("owj-v34-live-ads-badges"));
});
