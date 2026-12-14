import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const social = await read("../social-app.js");
const styles = await read("../community.css");
const worker = await read("../service-worker.js");
const upload = await read("../supabase/functions/owj-media-upload/index.ts");

test("Explore has a dedicated real-data masonry interface and user search", () => {
  assert.match(html, /id="exploreGallery"/);
  assert.match(html, /id="explorePeopleResults"/);
  assert.match(html, /id="exploreHashtags"/);
  assert.match(html, /data-explore-content="images"/);
  assert.match(html, /data-explore-content="videos"/);
  assert.match(html, /data-explore-content="popular"/);
  assert.match(social, /async function loadExploreGallery/);
  assert.match(social, /async function loadExplorePeople/);
  assert.match(social, /username\.ilike/);
  assert.match(styles, /\.explore-grid\{columns:4/);
  assert.match(styles, /@media\(max-width:700px\)\{\.explore-hero/);
});
test("Explore queries approved, public and non-deleted posts and honors profile RLS", () => {
  assert.match(social, /\.eq\("status", "approved"\)\.is\("deleted_at", null\)\.eq\("visibility", "public"\)/);
  assert.match(social, /async function openExplorePostDetail/);
  assert.match(social, /async function openExplorePublicProfile/);
  assert.match(social, /wirePostActions\(content\)/);
});
test("Explore reuses existing post actions, lazy media loading and pagination", () => {
  assert.match(social, /toggleLike/);
  assert.match(social, /submitComment/);
  assert.match(social, /savePost/);
  assert.match(social, /sharePost/);
  assert.match(social, /loadExploreGallery\(true\)/);
  assert.match(social, /new IntersectionObserver/);
  assert.match(social, /loading="lazy" decoding="async"/);
  assert.match(worker, /owj-v41-explore-cleanup/);
  assert.doesNotMatch(upload, /exploreGallery|data-explore-post|Wikimedia Commons|Nature Bot/);
});
test("Explore has no automatic nature gallery", () => {
  const start = html.indexOf('<section id="view-explore"');
  const end = html.indexOf('<section id="view-rooms"', start);
  assert.doesNotMatch(html.slice(start, end), /nature-bot|natureBot|Wikimedia|ربات طبیعت/i);
  assert.match(html.slice(start, end), /<h1>اکسپلور<\/h1>/);
});
