import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sw = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261212181009_revoke_unsafe_public_table_privileges.sql", import.meta.url), "utf8");

test("offline shell precaches all production weather modules", () => {
  for (const asset of ["./home.html", "./config.js", "./api.js", "./home.js", "./weather-alerts.js"]) {
    assert.ok(sw.includes(JSON.stringify(asset)), `Missing offline asset: ${asset}`);
  }
});

test("service worker cache version changes when shell assets change", () => {
  assert.match(sw, /owj-v21-offline-modules-security/);
  assert.doesNotMatch(sw, /owj-v20-private-login/);
});

test("database hardening migration revokes RLS-bypassing browser privileges", () => {
  assert.match(migration, /REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public/i);
  assert.match(migration, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public/i);
  assert.match(migration, /FROM PUBLIC, anon, authenticated/i);
});

const adminAction = await readFile(new URL("../supabase/functions/admin-user-action/index.ts", import.meta.url), "utf8");
const usernameLogin = await readFile(new URL("../supabase/functions/username-login/index.ts", import.meta.url), "utf8");

test("moderation actions enforce administrator hierarchy", () => {
  assert.match(adminAction, /targetRole === "owner"/);
  assert.match(adminAction, /targetRole === "admin" && !isOwner/);
  assert.match(adminAction, /includes\(targetRole\) && !isAdmin/);
});

test("username login treats underscores literally instead of ILIKE wildcards", () => {
  assert.match(usernameLogin, /\.eq\("username", username\.toLowerCase\(\)\)/);
  assert.doesNotMatch(usernameLogin, /\.ilike\("username", username\)/);
});
