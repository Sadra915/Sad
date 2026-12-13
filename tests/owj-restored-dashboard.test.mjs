import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const index = await read("../index.html");
const home = await read("../home.html");
const dashboard = await read("../dashboard.html");
const config = await read("../config.js");
const community = await read("../community.html");
const social = await read("../social-app.js");
const map = await read("../map.js");
const api = await read("../api.js");
const app = await read("../app.js");
const sw = await read("../service-worker.js");

test("public root redirects to the current home while the full weather dashboard remains available", () => {
  assert.match(index, /location\\.replace\\("\\.\\/home\\.html"/);
  assert.match(index, /href="\\.\\/home\\.html"/);
  for (const asset of ["style-2.css", "runtime-config.js", "config.js", "state.js", "api.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(dashboard.includes(asset), `missing restored dashboard asset: ${asset}`);
  }
  assert.match(dashboard, /id="mapView"/);
  assert.match(dashboard, /id="chartTemp"/);
  assert.match(home, /href="\\.\\/dashboard\\.html"/);
  assert.ok(sw.includes("./dashboard.html"));
});

test("South Khorasan city inventory includes all 28 localities, including Birjand", () => {
  const block = config.match(/const CITIES = \\[([\\s\\S]*?)\\];/)?.[1] ?? "";
  const entries = [...block.matchAll(/\\{ id: "([^"]+)",\\s*name: "([^"]+)",\\s*lat: ([\\d.]+),\\s*lon: ([\\d.]+)/g)];
  assert.equal(entries.length, 28);
  assert.match(config, /const PROVINCE_CITIES = CITIES;/);
  assert.match(map, /تمام نقاط شهری تعریف‌شده در PROVINCE_CITIES/);
  assert.match(app, /OwjApi\\.fetchAll\\(PROVINCE_CITIES\\)/);
  assert.match(social, /const PROVINCE_CITY_NAMES = \\["بیرجند"/);
  assert.match(community, /<option value="بیرجند">بیرجند<\\/option>/);
});

test("community posts retain their selected city in the feed and composer city inventory", () => {
  assert.match(social, /supabase\\.from\\("posts"\\)\\.insert\\(row\\)/);
  assert.match(social, /post\\.city \\|\\| "خراسان جنوبی"/);
  assert.match(social, /PROVINCE_CITY_NAMES\\.includes\\(String\\(data\\.city/);
});

test("weather requests are batched to avoid a province-wide request burst", () => {
  assert.match(api, /const batchSize = 5/);
  assert.match(api, /for \\(let offset = 0; offset < cities\\.length; offset \\+= batchSize\\)/);
});

test("service worker caches all modules required by the restored dashboard", () => {
  assert.match(sw, /const CACHE_VERSION = "owj-v[0-9]+[^"]*";/);
  for (const asset of ["style-2.css", "weathercodes.js", "state.js", "dust.js", "advice.js", "alerts.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(sw.includes(asset), `service worker does not cache ${asset}`);
  }
});
