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
  assert.match(admin, /const expected = form\\.badge_action === "grant_badge" \\? isGranted : !isGranted/);
  assert.match(edge, /badgeAuditWarning/);
  assert.match(edge, /onConflict: "user_id,badge_id"/);
});

test("ads render in short feeds instead of requiring five posts", () => {
  assert.doesNotMatch(social, /postCount < 5/);
  assert.match(social, /postCards\\[1\\] \\|\\| postCards\\[0\\]/);
});

test("admin only offers supported placement and renews expired campaigns", () => {
  assert.match(admin, /option value="feed_inline"/);
  assert.doesNotMatch(admin, /option value="home_banner"/);
  assert.match(admin, /data-repair/);
  assert.match(admin, /target_city: "همه شهرها"/);
  assert.match(admin, /name="premium_excluded" type="checkbox">/);
});

test("admin and feed assets use the new cache versions", () => {
  assert.match(html, /admin-app\\.js\\?v=20261213c/);
  assert.match(html, /social-app\\.js\\?v=20261213c/);
  assert.match(sw, /owj-v34-live-ads-badges/);
});
