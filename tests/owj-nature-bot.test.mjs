import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const social = await read("../social-app.js");
const worker = await read("../service-worker.js");
const migration = await read("../supabase/migrations/20261213160000_owj_sad_nature_bot.sql");
const bot = await read("../supabase/functions/sad-nature-bot/index.ts");
const upload = await read("../supabase/functions/owj-media-upload/index.ts");

test("Nature Bot has a dedicated Explore gallery, separate from user feed cards", () => {
  assert.match(html, /id="natureBotGrid"/);
  assert.match(html, /id="natureBotStatus"/);
  assert.match(html, /Sad Nature Bot/);
  assert.match(social, /NATURE_BOT_BUCKET = "owj-nature-bot-cache"/);
  assert.match(social, /function renderNatureBotGallery/);
  assert.match(social, /function openNatureBotImage/);
  assert.match(social, /async function loadNatureBotFeed/);
  assert.match(social, /setInterval\(\(\) => \{[\s\S]*?\}, 3 \* 60 \* 60 \* 1000\)/);
  assert.match(social, /activeView === "explore"/);
});

test("only fixed HTTPS Wikimedia Commons image URLs enter the gallery", () => {
  assert.match(social, /url\.hostname === "upload\.wikimedia\.org"/);
  assert.match(social, /url\.hostname === "commons\.wikimedia\.org"/);
  assert.match(bot, /https:\/\/commons\.wikimedia\.org\/w\/api\.php/);
  assert.match(bot, /USER_AGENT = "SadNatureBot/);
  assert.match(bot, /maxlag: "5"/);
  assert.match(bot, /upload\.wikimedia\.org/);
  assert.match(bot, /isReusableLicense/);
  assert.ok(bot.includes('"image/jpeg"'));
  assert.ok(bot.includes('"image/png"'));
  assert.ok(bot.includes('"image/webp"'));
  assert.ok(bot.includes("symbol|icon|logo|flag"));
  assert.ok(social.includes("const isPhoto"));
  assert.match(bot, /safeLicenseUrl/);
  assert.match(social, /عکاس:/);
  assert.match(social, /مجوز:/);
});

test("bot stores one JSON manifest only; no image files or social posts are inserted", () => {
  assert.match(migration, /'owj-nature-bot-cache'[\s\S]*?ARRAY\['application\/json'\]::text\[\]/);
  assert.match(bot, /const MANIFEST_PATH = "current\.json"/);
  assert.match(bot, /storage\.from\(BUCKET\)\.upload\(MANIFEST_PATH/);
  assert.match(bot, /type: "application\/json; charset=utf-8"/);
  assert.doesNotMatch(bot, /from\(["']posts["']\)/);
  assert.doesNotMatch(bot, /from\(["']owj-media["']\)/);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+public\.posts/i);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+public\.media/i);
  assert.match(migration, /private\.owj_nature_bot_runtime/);
  assert.match(migration, /vault\.create_secret/);
  assert.match(migration, /cron\.schedule\([\s\S]*?'\* \* \* \* \*'/);
});

test("the existing user upload pipeline remains file-only and separate", () => {
  assert.match(upload, /new Set\(\["weather", "posts", "stories", "chat", "avatars", "covers", "ads"\]\)/);
  assert.match(upload, /matchesSignature/);
  assert.match(upload, /req\.formData\(\)/);
  assert.match(upload, /file\.slice\(0,16\)\.arrayBuffer\(\)/);
  assert.doesNotMatch(upload, /owj-nature-bot-cache/);
  assert.doesNotMatch(upload, /imageUrl|sourceUrl|Wikimedia Commons|Nature Bot/);
});

test("service worker has a dedicated bounded cache only for Commons bot images", () => {
  assert.match(worker, /NATURE_MANIFEST_CACHE = "owj-nature-bot-manifest-v1"/);
  assert.match(worker, /NATURE_IMAGE_CACHE = "owj-nature-bot-images-v1"/);
  assert.match(worker, /NATURE_IMAGE_CACHE_LIMIT = 90/);
  assert.match(worker, /NATURE_IMAGE_CACHE_MAX_AGE = 30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(worker, /natureManifestNetworkFirst/);
  assert.match(worker, /natureImageCacheFirst/);
  assert.match(worker, /response\.type === "opaque"/);
  assert.match(worker, /await cache\.put\(request, response\.clone\(\)\)/);
  assert.match(worker, /url\.hostname === "upload\.wikimedia\.org"/);
  assert.match(worker, /key !== NATURE_MANIFEST_CACHE && key !== NATURE_IMAGE_CACHE/);
});
