import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const migration = await read("../supabase/migrations/20261213075140_owj_leagues_watchlist_and_social_restrictions.sql");
const restrictionMigration = await read("../supabase/migrations/20261213082239_owj_complete_account_restriction_write_gates.sql");
const edge = await read("../supabase/functions/admin-user-action/index.ts");
const admin = await read("../admin-app.js");
const community = await read("../community.html");
const social = await read("../social-app.js");
const styles = await read("../community.css");
const sw = await read("../service-worker.js");

test("league scoring is server-triggered, unique per contribution and daily capped", () => {
  assert.match(migration, /unique \(event_type, entity_id\)/);
  assert.match(migration, /today_count >= daily_limit/);
  assert.match(migration, /create trigger owj_score_new_post/);
  assert.match(migration, /create trigger owj_score_verified_weather_observation/);
});

test("premium watchlist limits are enforced by the database", () => {
  assert.match(migration, /allowed_count integer := 3/);
  assert.match(migration, /allowed_count := 20/);
  assert.match(migration, /create trigger owj_weather_watchlist_limit/);
});

test("social restriction is enforced for interactions", () => {
  assert.match(edge, /restrict_social: "social"/);
  assert.match(migration, /social restriction gate/);
  assert.match(admin, /value="restrict_social"/);
});

test("temporary bans expire in the database as well as Auth", () => {
  assert.match(edge, /action === "ban" && durationHours > 0/);
  assert.match(restrictionMigration, /weather_saved_places/);
  assert.match(restrictionMigration, /weather_observations/);
  assert.match(restrictionMigration, /as restrictive for all to authenticated/);
});

test("league and premium screens are connected to real data", () => {
  assert.match(community, /id="view-league"/);
  assert.match(community, /id="requestBlueTick"/);
  assert.match(social, /async function loadLeague\(\)/);
  assert.match(social, /league_weekly_scores/);
  assert.match(styles, /\.league-row/);
  assert.match(sw, /owj-v31-stories-weather-profile-fix/);
});
