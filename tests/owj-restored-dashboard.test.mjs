import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const index = await read("../index.html");
const home = await read("../home.html");
const homeJs = await read("../home.js");
const dashboard = await read("../dashboard.html");
const config = await read("../config.js");
const community = await read("../community.html");
const social = await read("../social-app.js");
const map = await read("../map.js");
const api = await read("../api.js");
const app = await read("../app.js");
const sw = await read("../service-worker.js");

test("public root redirects to the current home while the full weather dashboard remains available", () => {
  assert.ok(index.includes('location.replace("./home.html"'));
  assert.ok(index.includes('href="./home.html"'));
  for (const asset of ["style-2.css", "runtime-config.js", "config.js", "state.js", "api.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(dashboard.includes(asset), "missing restored dashboard asset: " + asset);
  }
  assert.ok(dashboard.includes('id="mapView"'));
  assert.ok(dashboard.includes('id="chartTemp"'));
  assert.ok(home.includes('href="./dashboard.html"'));
  assert.ok(sw.includes("./dashboard.html"));
});

test("South Khorasan city inventory includes all 28 localities, including Birjand", () => {
  const block = config.split("const CITIES = [")[1]?.split("];")[0] ?? "";
  const entries = block.match(/\{\s*id:/g) ?? [];
  assert.equal(entries.length, 28);
  assert.ok(config.includes("const PROVINCE_CITIES = CITIES;"));
  assert.ok(map.includes("تمام نقاط شهری تعریف‌شده در PROVINCE_CITIES"));
  assert.ok(app.includes("OwjApi.fetchAll(PROVINCE_CITIES)"));
  assert.ok(social.includes('const PROVINCE_CITY_NAMES = ["بیرجند"'));
  assert.ok(community.includes('<option value="بیرجند">بیرجند</option>'));
});

test("community posts retain their selected city in the feed and composer city inventory", () => {
  assert.ok(social.includes('supabase.from("posts").insert(row)'));
  assert.ok(social.includes('post.city || "خراسان جنوبی"'));
  assert.ok(social.includes("PROVINCE_CITY_NAMES.includes(String(data.city"));
});

test("weather requests are batched to avoid a province-wide request burst", () => {
  assert.ok(api.includes("const batchSize = 5"));
  assert.ok(api.includes("for (let offset = 0; offset < cities.length; offset += batchSize)"));
});

test("service worker caches all modules required by the restored dashboard", () => {
  assert.ok(sw.includes('const CACHE_VERSION = "owj-v31-stories-weather-profile-fix";'));
  for (const asset of ["style-2.css", "weathercodes.js", "state.js", "dust.js", "advice.js", "alerts.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(sw.includes(asset), "service worker does not cache " + asset);
  }
});

test("social stories and profile image controls remain parseable and available", () => {
  assert.ok(social.includes("async function avatarMarkup("));
  assert.ok(social.includes("async function loadProfileView("));
  assert.ok(!social.includes("async async function"));
  assert.ok(social.includes('id="storyMediaInput"'));
  assert.ok(social.includes('button class="modal-submit" type="submit"'));
  assert.ok(social.includes('id="removeAvatarButton"'));
  assert.ok(social.includes(".update({ avatar_path: null })"));
});

test("home weather explorer exposes selectable hourly metrics for every province city", () => {
  assert.ok(home.includes('id="weatherCitySelect"'));
  assert.ok(home.includes('id="weatherMetricSelect"'));
  assert.ok(home.includes('value="relative_humidity_2m"'));
  assert.ok(home.includes('value="wind_direction_10m"'));
  assert.ok(homeJs.includes("const hourlyOnly="));
  assert.ok(homeJs.includes("weatherRequestId"));
  assert.ok(homeJs.includes("PROVINCE_CITIES.map(item"));
});
