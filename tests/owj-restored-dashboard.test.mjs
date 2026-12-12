import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const index = await read("../index.html");
const config = await read("../config.js");
const map = await read("../map.js");
const sw = await read("../service-worker.js");
const social = await read("../social-app.js");
const community = await read("../community.html");
const communityCss = await read("../community.css");

test("public homepage restores the full weather dashboard and links to community", () => {
  for (const asset of ["style-2.css", "runtime-config.js", "config.js", "state.js", "api.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(index.includes(asset), `missing restored dashboard asset: ${asset}`);
  }
  assert.match(index, /href="\.\/community\.html"/);
  assert.doesNotMatch(index, /location\.replace\("\.\/home\.html"\)/);
  assert.doesNotMatch(index, /site-features\.js/);
});

test("South Khorasan city list includes non-Birjand localities with coordinates", () => {
  const block = config.match(/const CITIES = \[([\s\S]*?)\];/)?.[1] ?? "";
  const entries = [...block.matchAll(/\{ id: "([^"]+)", name: "([^"]+)", lat: ([\d.]+), lon: ([\d.]+)/g)];
  const ids = new Set(entries.map(match => match[1]));
  assert.ok(entries.length >= 27, `expected province coverage, found ${entries.length}`);
  for (const id of ["birjand", "qayen", "arianshahr", "asadiyeh", "ayask", "deyhuk", "eresk", "esfeden", "eshqabad", "eslamiyeh", "gazik", "qohestan", "hajiabad", "khezri", "mud", "nimbolook", "seh-qaleh", "shusf", "tabas-masina", "zohan"]) {
    assert.ok(ids.has(id), `missing city id: ${id}`);
  }
  assert.match(config, /DEFAULT_CITY: "birjand"/);
  assert.match(map, /all[eٔ ]* نقاط شهری تعریف‌شده در CITIES/);
});

test("service worker caches the restored weather app modules and invalidates old shell", () => {
  assert.match(sw, /owj-v23-restored-dashboard/);
  for (const asset of ["style-2.css", "weathercodes.js", "state.js", "dust.js", "advice.js", "alerts.js", "ui.js", "map.js", "charts.js", "effects.js", "app.js"]) {
    assert.ok(sw.includes(asset), `service worker does not cache ${asset}`);
  }
});

test("community supports city-scoped posts and observations, and profile updates verify persistence", () => {
  assert.match(community, /\.\/config\.js/);
  assert.match(community, /class="nav-icon"/);
  assert.match(social, /function cityOptionsMarkup/);
  assert.match(social, /city: String\(data\.city \?\? ""\)\.trim\(\)/);
  assert.match(social, /city: String\(values\.city \?\? ""\)\.trim\(\)/);
  assert.match(social, /\.select\("id,display_name,username"\)/);
  assert.match(social, /if \(!savedProfile\)/);
  assert.match(communityCss, /body\.dark \.nav-link/);
});
