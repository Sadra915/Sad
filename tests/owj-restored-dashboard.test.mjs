import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const index = await read("../index.html");
const config = await read("../config.js");
const map = await read("../map.js");
const api = await read("../api.js");
const app = await read("../app.js");
const sw = await read("../service-worker.js");

test("public homepage restores the full weather dashboard and links to the current home and community", () => {
  for (const asset of ["style-2.css", "runtime-config.js", "config.js", "state.js", "api.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(index.includes(asset), `missing restored dashboard asset: ${asset}`);
  }
  assert.match(index, /href="\.\/home\.html"/);
  assert.match(index, /href="\.\/community\.html"/);
  assert.match(index, /id="mapView"/);
  assert.match(index, /id="chartTemp"/);
  assert.doesNotMatch(index, /location\.replace\("\.\/home\.html"\)/);
});

test("South Khorasan city inventory includes 27 non-Birjand localities with coordinates", () => {
  const block = config.match(/const CITIES = \[([\s\S]*?)\];/)?.[1] ?? "";
  const entries = [...block.matchAll(/\{ id: "([^"]+)",\s*name: "([^"]+)",\s*lat: ([\d.]+),\s*lon: ([\d.]+)/g)];
  assert.equal(entries.length, 28);
  assert.match(config, /const PROVINCE_CITIES = CITIES\.filter\(city => !city\.isCapital\)/);
  assert.match(map, /تمام نقاط شهری تعریف‌شده در PROVINCE_CITIES/);
  assert.match(app, /OwjApi\.fetchAll\(PROVINCE_CITIES\)/);
});

test("weather requests are batched to avoid a province-wide request burst", () => {
  assert.match(api, /const batchSize = 5/);
  assert.match(api, /for \(let offset = 0; offset < cities\.length; offset \+= batchSize\)/);
});

test("service worker caches all modules required by the restored dashboard", () => {
  assert.match(sw, /const CACHE_VERSION = "owj-v[0-9]+[^"]*";/);
  for (const asset of ["style-2.css", "weathercodes.js", "state.js", "dust.js", "advice.js", "alerts.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(sw.includes(asset), `service worker does not cache ${asset}`);
  }
});
