import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const ai = await read("../owj-ai.js");
const edge = await read("../supabase/functions/owj-ai/index.ts");
const migration = await read("../supabase/migrations/20261215180000_owj_ai_quota_and_security_hardening.sql");
const social = await read("../social-app.js");

test("Owj AI view is wired into community navigation and cached shell", async () => {
  const worker = await read("../service-worker.js");
  assert.match(html, /id="view-ai"/);
  assert.match(html, /owj-ai\.js/);
  assert.match(worker, /owj-ai\.js/);
  assert.match(social, /"ai"/);
});

test("AI browser client calls only the server-side function and does not embed provider secrets", () => {
  assert.match(ai, /functions\/v1\/owj-ai/);
  assert.doesNotMatch(ai, /gsk_[A-Za-z0-9]+|GROQ_API_KEY/);
});

test("AI server scopes retrieved context to approved public content and excludes private messages", () => {
  assert.match(edge, /\.eq\("status", "approved"\).*\.eq\("visibility", "public"\)/s);
  assert.match(edge, /\.from\("chat_rooms"\).*\.eq\("is_active", true\)/s);
  assert.match(edge, /\.from\("chat_messages"\).*\.eq\("status", "approved"\).*\.is\("deleted_at", null\)/s);
  assert.doesNotMatch(edge, /direct_messages|conversation_members|service_role.*profiles/i);
});

test("AI endpoint pins a low-cost model and enforces bounded prompts and completions", () => {
  assert.match(edge, /openai\/gpt-oss-20b/);
  assert.match(edge, /max_tokens: 350/);
  assert.match(edge, /slice\(0, 1200\)/);
  assert.match(edge, /consume_owj_ai_quota/);
});

test("poll API exposes aggregates rather than voter identities", () => {
  assert.match(migration, /get_owj_poll_results/);
  assert.match(migration, /revoke select on public\.post_poll_votes from anon, authenticated/i);
  assert.match(social, /rpc\("get_owj_poll_results"/);
  assert.doesNotMatch(social, /from\("post_poll_votes"\)\.select/);
});

test("public post grants omit internal moderation columns", () => {
  assert.match(migration, /revoke select on public\.posts from anon, authenticated/i);
  assert.doesNotMatch(migration.split("grant select (")[2] ?? "", /moderation_note|moderated_by|moderated_at/);
});
