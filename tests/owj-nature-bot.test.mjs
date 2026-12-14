import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const social = await read("../social-app.js");
const worker = await read("../service-worker.js");
const styles = await read("../community.css");
const upload = await read("../supabase/functions/owj-media-upload/index.ts");
const retiredFunction = await read("../supabase/functions/sad-nature-bot/index.ts");
const retirementMigration = await read("../supabase/migrations/20261214130000_owj_remove_nature_bot.sql");

test("Explore keeps its title and normal user gallery, without the automatic nature bot", () => {
  const explore = html.split('id="view-explore"')[1]?.split('id="view-rooms"')[0] || "";
  assert.match(explore, /<h1>اکسپلور<\/h1>/);
  assert.match(explore, /id="exploreGallery"/);
  assert.match(explore, /id="exploreSearch"/);
  assert.doesNotMatch(explore, /nature-bot|natureBot|Wikimedia|ربات طبیعت|گالری خودکار طبیعت/i);
  assert.doesNotMatch(social, /NATURE_BOT_BUCKET|natureBot|startNatureBotRefresh|stopNatureBotRefresh|SadNatureBot/i);
  assert.doesNotMatch(worker, /owj-nature-bot|NATURE_MANIFEST_CACHE|NATURE_IMAGE_CACHE|natureManifestNetworkFirst|natureImageCacheFirst/i);
  assert.doesNotMatch(styles, /nature-bot|natureBot|Sad Nature Bot|Sad design/i);
  assert.match(styles, /animation:explore-skeleton-shimmer/);
  assert.match(styles, /@keyframes explore-skeleton-shimmer/);
  assert.match(styles, /\.explore-card,\.explore-skeleton\{/);
  assert.match(retiredFunction, /status: 410/);
  assert.match(retirementMigration, /cron\.unschedule/);
  assert.match(retirementMigration, /DROP FUNCTION IF EXISTS public\.owj_nature_bot_/);
});

test("the user media upload pipeline remains intact and independent", () => {
  assert.match(upload, /new Set\(\["weather", "posts", "stories", "chat", "avatars", "covers", "ads"\]\)/);
  assert.match(upload, /matchesSignature/);
  assert.match(upload, /req\.formData\(\)/);
  assert.match(upload, /file\.slice\(0,16\)\.arrayBuffer\(\)/);
  assert.doesNotMatch(upload, /owj-nature-bot-cache/);
});
