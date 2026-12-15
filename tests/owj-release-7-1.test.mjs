import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const social = await read("../social-app.js");
const ai = await read("../supabase/functions/owj-ai/index.ts");
const migration = await read("../supabase/migrations/20261215134000_owj_release_7_1_social_notifications_deletion.sql");
const html = await read("../community.html");
const sw = await read("../service-worker.js");

test("7.1 notifies users for likes, comments and follows", () => {
  assert.match(migration, /function private\.notify_post_like/);
  assert.match(migration, /function private\.notify_new_comment/);
  assert.match(migration, /function private\.notify_new_follow/);
  assert.doesNotMatch(migration, /create trigger .*notification_trigger/i);
  assert.match(migration, /notifications_social_event_once_idx/);
});
test("7.1 backfills prior social activity with a per-user cap", () => {
  assert.match(migration, /interval '30 days'/);
  assert.match(migration, /row_number\(\) over\(partition by recipient_id/);
  assert.match(migration, /where rn<=30/);
});
test("release announcement is sent once to existing accounts", () => {
  assert.match(migration, /اوج نسخهٔ ۷٫۱ منتشر شد/);
  assert.match(migration, /where not exists/);
});
test("users can delete only their own posts, comments and public room messages", () => {
  assert.match(social, /async function deleteOwnContent/);
  assert.match(social, /\.eq\("author_id", currentUser\.id\)/);
  assert.match(social, /data-delete-post/);
  assert.match(social, /data-delete-comment/);
  assert.match(social, /data-delete-chat-message/);
});
test("AI uses an independent weather provider and air quality data", () => {
  assert.match(ai, /api\.met\.no\/weatherapi\/locationforecast/);
  assert.match(ai, /air-quality-api\.open-meteo\.com/);
  assert.match(ai, /secondary_forecast/);
  assert.match(ai, /air_quality/);
});
test("release 7.1 is visible and service-worker cache is bumped", () => {
  assert.match(html, /release-version/);
  assert.match(html, /۷٫۱/);
  assert.match(sw, /owj-v51-release-7-1-weather-social/);
});

test("7.1 awards a new badge after verified observations from three distinct cities", () => {
  assert.match(migration, /province_sky_scout/);
  assert.match(migration, /count\(distinct city\)/);
  assert.match(migration, /award_province_sky_scout_badge/);
  assert.match(migration, /badge_awarded/);
  assert.match(migration, /having count\(distinct city\)>=3/);
});
