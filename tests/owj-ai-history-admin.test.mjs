import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const page = await read("../ai.html");
const pageCss = await read("../owj-ai.css");
const pageJs = await read("../owj-ai-page.js");
const community = await read("../community.html");
const home = await read("../home.html");
const worker = await read("../service-worker.js");
const edge = await read("../supabase/functions/owj-ai/index.ts");
const historyMigration = await read("../supabase/migrations/20261215144717_owj_ai_persistent_conversation_history.sql");
const scoreMigration = await read("../supabase/migrations/20261215145119_owj_admin_adjust_score_audit_action.sql");
const adminAction = await read("../supabase/functions/admin-user-action/index.ts");
const adminHistory = await read("../supabase/functions/admin-user-history/index.ts");
const adminCenter = await read("../admin-user-center.js");

test("standalone AI workspace is linked from home and community navigation", () => {
  assert.match(page, /هوش مصنوعی اوج/);
  assert.match(home, /href="\.\/ai\.html"/);
  assert.match(community, /href="\.\/ai\.html"/);
  assert.match(worker, /"\.\/ai\.html","\.\/owj-ai\.css","\.\/owj-ai-page\.js"/);
});

test("standalone AI page includes accessible chat, conversation history and responsive motion styling", () => {
  assert.match(page, /id="chatForm"/);
  assert.match(page, /id="conversationList"/);
  assert.match(page, /id="newChat"/);
  assert.match(page, /id="clearMemory"/);
  assert.match(pageCss, /prefers-reduced-motion:reduce/);
  assert.match(pageCss, /@media\(max-width:760px\)/);
  assert.match(pageJs, /textContent/);
  assert.match(pageJs, /action=conversations/);
  assert.match(pageJs, /action=history/);
});

test("persistent AI conversation tables are RLS-enabled and inaccessible to client roles", () => {
  assert.match(historyMigration, /create table if not exists public\.owj_ai_conversations/i);
  assert.match(historyMigration, /create table if not exists public\.owj_ai_messages/i);
  assert.match(historyMigration, /enable row level security/i);
  assert.match(historyMigration, /revoke all on table public\.owj_ai_conversations, public\.owj_ai_messages from public, anon, authenticated/i);
  assert.match(historyMigration, /grant all on table public\.owj_ai_conversations, public\.owj_ai_messages to service_role/i);
});

test("AI history reads and deletes require a valid JWT and enforce conversation ownership", () => {
  assert.match(edge, /admin\.auth\.getUser\(auth\.slice\(7\)\)/);
  assert.match(edge, /\.eq\("user_id", authData\.user\.id\)/);
  assert.match(edge, /action === "history"/);
  assert.match(edge, /req\.method === "DELETE"/);
  assert.match(edge, /\.eq\("id", conversationId\)\.eq\("user_id", authData\.user\.id\)/);
});

test("authenticated AI chats use server-persisted history rather than trusting browser history", () => {
  assert.match(edge, /persistedHistory/);
  assert.match(edge, /\.from\("owj_ai_messages"\)/);
  assert.match(edge, /\.insert\(\[/);
  assert.match(edge, /conversation_id: conversationId/);
  assert.match(edge, /history_saved: historySaved/);
  assert.match(edge, /userId \? persistedHistory\.slice\(-16\)/);
});

test("score adjustment is administrator-only, validated and written to the moderation audit log", () => {
  assert.match(adminAction, /"adjust_score"/);
  assert.match(adminAction, /scoreType === "league" \|\| scoreType === "both"/);
  assert.match(adminAction, /scoreType === "reputation" \|\| scoreType === "both"/);
  assert.match(adminAction, /actionMetadata = scoreMetadata/);
  assert.match(scoreMigration, /'adjust_score'/);
  assert.match(adminCenter, /action:"adjust_score"/);
});

test("user history endpoint restricts access to owner/admin and returns score, moderation, restriction and appeal records", () => {
  assert.match(adminHistory, /\["owner","admin"\]/);
  assert.match(adminHistory, /moderation_actions/);
  assert.match(adminHistory, /league_score_events/);
  assert.match(adminHistory, /user_restrictions/);
  assert.match(adminHistory, /user_appeals/);
  assert.match(adminCenter, /admin-user-history/);
  assert.match(adminCenter, /تاریخچهٔ کامل اقدامات و امتیازها/);
});

test("service worker cache version is bumped for the standalone AI assets", () => {
  assert.match(worker, /owj-v73-rich-output-analytics/);
  assert.match(pageCss, /quiet, minimal interface pass/);
  assert.match(pageCss, /\.insight-rail\{display:none!important\}/);
  assert.match(page, /owj-ai\.css\?v=20261216-rich-output/);
  assert.match(page, /owj-ai-page\.js\?v=20261216-rich-output/);
});

test("standalone Owj AI page displays the remaining personal token balance", async () => {
  const pageScript = await read("../owj-ai-page.js");
  assert.match(pageScript, /data\.remaining_tokens/);
  assert.match(pageScript, /توکن باقی‌مانده/);
});

test("AI answers render markdown tables and interactive chart payloads safely", () => {
  assert.match(pageJs, /function renderRichAnswer/);
  assert.match(pageJs, /owj-ai-answer-table/);
  assert.match(pageJs, /data\?\.type===\"chart\"/);
  assert.match(pageJs, /paragraph\.map\(line=>line\.replace/);
});
test("AI quota endpoint and admin analytics are implemented server-side", () => {
  assert.match(edge, /action === \"quota\"/);
  assert.match(edge, /action === \"admin_analytics\"/);
  assert.match(edge, /owj_ai_usage_logs/);
  assert.match(edge, /Groq rate limit persisted/);
});

test("AI backend exposes an image-backed story tool with expiry", () => {
  assert.match(edge, /social_publish_story/);
  assert.match(edge, /stories\/owj-ai/);
  assert.match(edge, /expires_at:new Date\(Date\.now\(\)\+24\*60\*60\*1000\)/);
});
test("annual site and AI metrics are wired into owner dashboard", () => {
  const adminApp = readFile(new URL("../admin-app.js", import.meta.url), "utf8");
  return adminApp.then(content => {
    assert.match(content, /loadAnnualAnalytics/);
    assert.match(content, /admin_analytics/);
  });
});

test("annual AI usage migration is RLS protected and admin-only", async () => { const migration = await read("../supabase/migrations/20261216143000_owj_ai_usage_annual_metrics.sql"); assert.match(migration,/enable row level security/i); assert.match(migration,/grant execute on function public\.get_owj_annual_metrics\(\) to service_role/i); });
