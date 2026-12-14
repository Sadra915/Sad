import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const social = await read("../social-app.js");
const styles = await read("../community.css");
const worker = await read("../service-worker.js");
const upload = await read("../supabase/functions/owj-media-upload/index.ts");

test("automatic nature gallery is absent from the Explore page", () => {
  const start = html.indexOf('<section id="view-explore"');
  const end = html.indexOf('<section id="view-rooms"', start);
  assert.ok(start >= 0 && end > start, "Explore section boundaries must exist");
  const explore = html.slice(start, end);
  assert.doesNotMatch(explore, /nature-bot|natureBot|Wikimedia|گالری خودکار طبیعت|ربات طبیعت|تصویر تازه هر ۳ ساعت/i);
  assert.match(explore, /<h1>اکسپلور<\/h1>/);
  assert.match(explore, /id="exploreGallery"/);
});

test("Explore client, styles and service worker do not load or cache the automatic nature gallery", () => {
  assert.doesNotMatch(social, /natureBot|NATURE_BOT|Wikimedia Commons|loadNatureBotFeed|startNatureBotRefresh|wireNatureBotGallery/i);
  assert.doesNotMatch(styles, /nature-bot|natureBot|Sad Nature Bot/i);
  assert.doesNotMatch(worker, /owj-nature-bot|NATURE_IMAGE_CACHE|NATURE_MANIFEST_CACHE|natureManifestNetworkFirst|natureImageCacheFirst/i);
  assert.match(worker, /owj-v41-explore-cleanup/);
});

test("the normal user media upload pipeline remains intact", () => {
  assert.match(upload, /new Set\(\["weather", "posts", "stories", "chat", "avatars", "covers", "ads"\]\)/);
  assert.match(upload, /matchesSignature/);
  assert.match(upload, /req\.formData\(\)/);
  assert.match(upload, /file\.slice\(0,16\)\.arrayBuffer\(\)/);
  assert.doesNotMatch(upload, /owj-nature-bot-cache|Wikimedia Commons|Nature Bot/);
});
