import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const css = await read("../community.css");
const social = await read("../social-app.js");
const migration = await read("../supabase/migrations/20261213145005_owj_social_reactions_and_premium_studio.sql");
const worker = await read("../service-worker.js");

test("Premium Studio and notification inbox are first-class community views", () => {
  assert.ok(html.includes('id="view-studio"'));
  assert.ok(html.includes('id="studioPreview"'));
  assert.ok(html.includes('id="studioSelectedItems"'));
  assert.ok(html.includes('id="view-notifications"'));
  assert.ok(html.includes('id="notificationsList"'));
  assert.ok(html.includes('id="notificationBadge"'));
  assert.ok(social.includes("async function loadStyleStudio()"));
  assert.ok(social.includes("async function markAllNotificationsRead()"));
});

test("post and story reactions are persisted through the Supabase tables", () => {
  assert.ok(social.includes('from("post_reactions")'));
  assert.ok(social.includes('from("story_reactions")'));
  assert.ok(social.includes("async function togglePostReaction"));
  assert.ok(social.includes("async function toggleStoryReaction"));
  assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.story_reactions"));
  assert.ok(migration.includes("private.notify_social_reaction"));
});

test("Premium sticker pack can be equipped and used in room chat", () => {
  assert.ok(social.includes('"sticker_pack"].includes(item.cosmetic_type)'));
  assert.ok(social.includes("profile?.sticker_pack_slug"));
  assert.ok(social.includes("function openStickerPicker()"));
  assert.ok(html.includes('id="stickerPickerButton"'));
  assert.ok(migration.includes("WHEN 'sticker_pack' THEN UPDATE public.profiles SET sticker_pack_slug = v_slug"));
});

test("Premium cosmetics are granted to existing active Premium members", () => {
  assert.ok(migration.includes("INSERT INTO public.user_cosmetics(user_id, cosmetic_id, granted_by)"));
  assert.ok(migration.includes("'frame-rainbow-halo'"));
  assert.ok(migration.includes("'stickers-night-sky'"));
});

test("social motion is subtle and respects reduced-motion preference", () => {
  assert.ok(css.includes("@media(prefers-reduced-motion:reduce)"));
  assert.ok(css.includes("@keyframes owj-message-pop"));
  assert.ok(css.includes(".premium-author-card"));
  assert.ok(css.includes(".story-reaction-bar"));
  assert.ok(css.includes(".studio-preview-panels"));
  assert.ok(css.includes(".notification-card"));
  assert.ok(worker.includes("owj-v40-social-premium-studio"));
});

test("social app version is cache-busted when Studio ships", () => {
  assert.ok(html.includes("social-app.js?v=20261213g"));
});
