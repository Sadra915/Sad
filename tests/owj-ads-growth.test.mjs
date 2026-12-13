import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const ads = await read("../ads.js");
const analytics = await read("../analytics.js");
const social = await read("../social-app.js");
const endpoint = await read("../supabase/functions/record-site-event/index.ts");
const migration = await read("../supabase/migrations/20261213144025_owj_site_growth_analytics.sql");
const upload = await read("../supabase/functions/owj-media-upload/index.ts");

test("site growth events store session attribution and conversion funnel data without personal identifiers", () => {
  assert.match(migration, /session_id uuid not null/);
  assert.match(migration, /utm_source text/);
  assert.match(migration, /referrer_host text/);
  assert.match(migration, /event_type text not null/);
  assert.doesNotMatch(migration, /\b(?:ip_address|email|user_id)\s+(?:uuid|text|varchar|inet)\b/i);
  assert.match(endpoint, /from\("site_events"\)/);
  assert.match(endpoint, /Event rate limit exceeded/);
  assert.doesNotMatch(endpoint, /cf_connecting_ip|x-forwarded-for|user-agent/i);
  assert.match(analytics, /track\("page_view"\)/);
  assert.match(social, /track\("signup_completed"/);
});

test("non-feed ad placements load approved campaign creatives and log visible impressions", () => {
  for (const placement of ["home_banner", "weather_panel", "explore_featured"]) {
    assert.ok(ads.includes(placement), "missing placement " + placement);
  }
  assert.match(ads, /createSignedUrl\(campaign\.creative_path/);
  assert.match(ads, /IntersectionObserver/);
  assert.match(ads, /record-ad-event/);
  assert.match(ads, /premium_excluded/);
});

test("ad creative uploads are constrained to image files and approved management roles", () => {
  assert.match(upload, /"covers", "ads"/);
  assert.match(upload, /canManageAds/);
  assert.match(upload, /folder==="ads" && !file\.type\.toLowerCase\(\)\.startsWith\("image\/"\)/);
});
