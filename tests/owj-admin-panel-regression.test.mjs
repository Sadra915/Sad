import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const admin = await read("../admin-app.js");
const edge = await read("../supabase/functions/admin-user-action/index.ts");
const html = await read("../admin.html");
const sw = await read("../service-worker.js");

test("admin badge controls surface backend and database errors", () => {
  assert.match(admin, /id="adminBadgeForm"/);
  assert.match(admin, /ownedBadgeResult\.error/);
  assert.match(admin, /data\?\.detail/);
  assert.match(admin, /در حال ثبت/);
});

test("badge award uses the real composite primary key and records its audit stage", () => {
  assert.match(edge, /stage = "badge_upsert"/);
  assert.match(edge, /onConflict: "user_id,badge_id"/);
  assert.match(edge, /stage = "audit_insert"/);
  assert.match(edge, /detail: err\?\.message/);
});

test("owner may manage own badges but other self-actions remain blocked", () => {
  assert.match(edge, /targetUserId === callerData\.user\.id && !\["grant_badge", "revoke_badge"\]/);
  assert.match(edge, /فقط مالک اصلی می‌تواند برای حساب خودش نشان ثبت کند/);
});

test("admin assets are cache-busted together", () => {
  assert.match(html, /admin-app\.js\?v=20261213b/);
  assert.match(sw, /owj-v33-admin-panel-reliability/);
});
