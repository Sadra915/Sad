import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const html = await read("../community.html");
const ai = await read("../owj-ai.js");
const edge = await read("../supabase/functions/owj-ai/index.ts");
const migration = await read("../supabase/migrations/20261215180000_owj_ai_quota_and_security_hardening.sql");
const social = await read("../social-app.js");
const adminApp = await read("../admin-app.js");
const edgeLogin = await read("../supabase/functions/username-login/index.ts");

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
  assert.match(edge, /roomIds\.length && userId/);
  assert.match(edge, /\.from\("chat_messages"\).*\.eq\("status", "approved"\).*\.is\("deleted_at", null\)/s);
  assert.match(edge, /body\.action === "dm_auto_reply"/);
  assert.match(edge, /incoming\.sender_id !== userId/);
  assert.match(edge, /conversation_members/);
  assert.match(edge, /owj_ai_dm_replies/);
  assert.doesNotMatch(edge, /\.from\("direct_messages"\)\.select\("\*"/);
});

test("AI endpoint pins a low-cost model and enforces bounded prompts and completions", () => {
  assert.match(edge, /openai\/gpt-oss-20b/);
  assert.match(edge, /max_tokens: hasImage \? 1100 : 1400/);
  assert.match(edge, /slice\(0, 1200\)/);
  assert.match(edge, /consume_owj_ai_quota/);
  assert.match(edge, /tool_choice: "auto"/);
  assert.match(edge, /tool_call_id/);
  assert.match(edge, /owj_ai_tool_runs/);
  assert.match(edge, /for \(let round = 0; round < 3/);
  assert.match(edge, /social_publish_post/);
  assert.match(edge, /social_send_dm/);
  assert.match(edge, /ensureBotIdentity/);
  assert.match(edge, /admin_users/);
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

test("user notifications display report warnings and support read acknowledgements", () => {
  assert.match(html, /id="notificationsButton"/);
  assert.match(social, /async function openNotifications/);
  assert.match(social, /markAllNotificationsRead/);
  assert.match(social, /data-notification-read/);
});

test("report notifications never reveal the reporter and report submissions are rate limited", async () => {
  const reportMigration = await read("../supabase/migrations/20261215200000_owj_report_notifications.sql");
  assert.match(reportMigration, /notify_content_report_parties/);
  assert.match(reportMigration, /reported_user_id/);
  assert.match(reportMigration, /daily_report_limit_reached/);
  assert.match(reportMigration, /report_count < 10/);
  assert.doesNotMatch(reportMigration, /new\.reporter_id\s*,\s*'restriction'/);
});

test("admin warning and broadcast actions create actual notifications", async () => {
  const adminEdge = await read("../supabase/functions/admin-user-action/index.ts");
  const adminHtml = await read("../admin.html");
  const adminApp = await read("../admin-app.js");
  assert.match(adminEdge, /action === "broadcast"/);
  assert.match(adminEdge, /admin\.auth\.admin\.listUsers/);
  assert.match(adminEdge, /event_type: "restriction"/);
  assert.match(adminEdge, /event_type: "system"/);
  assert.match(adminHtml, /id="broadcastForm"/);
  assert.match(adminApp, /initBroadcastCenter/);
});

test("AI token reservations are reconciled against provider usage", async () => {
  const quotaMigration = await read("../supabase/migrations/20261215193000_owj_ai_quota_settlement_and_rpc_hardening.sql");
  assert.match(edge, /p_reserved_tokens: 1500/);
  assert.match(edge, /result\.usage\?\.total_tokens/);
  assert.match(edge, /settle_owj_ai_quota/);
  assert.match(quotaMigration, /reserved_tokens - p_reserved_tokens/);
});

test("Owj AI enriches weather answers with Open-Meteo, air quality and an independent MET Norway source", () => {
  assert.match(edge, /getLiveWeather/);
  assert.match(edge, /api\.open-meteo\.com\/v1\/forecast/);
  assert.match(edge, /air-quality-api\.open-meteo\.com/);
  assert.match(edge, /api\.met\.no\/weatherapi\/locationforecast/);
  assert.match(edge, /secondary_forecast/);
  assert.match(edge, /air_quality/);
});
test("ad clicks have a database-enforced daily cap independent of client idempotency keys", async () => {
  const hardening = await read("../supabase/migrations/20261215210000_owj_ad_security_and_integrity_hardening.sql");
  const adFunction = await read("../supabase/functions/record-ad-event/index.ts");
  assert.match(hardening, /daily_click_cap integer not null default 100/);
  assert.match(hardening, /ad_daily_click_counters/);
  assert.match(hardening, /daily_click_cap_reached/);
  assert.match(adFunction, /daily_\(\?:impression\|click\)_cap_reached/);
  assert.match(hardening, /daily_impression_cap_reached/);
  assert.match(adFunction, /allowedOrigins/);
});

test("DM edit timestamps are server generated and advertiser moderation fields are immutable", async () => {
  const hardening = await read("../supabase/migrations/20261215210000_owj_ad_security_and_integrity_hardening.sql");
  assert.match(hardening, /new\.edited_at := now\(\)/);
  assert.match(hardening, /new\.edited_at := old\.edited_at/);
  assert.match(hardening, /advertiser_cannot_change_review_metadata/);
  assert.match(hardening, /destination_url_must_use_https/);
});

test("site analytics uses an HMAC IP fingerprint and keeps the raw IP out of storage", async () => {
  const siteFunction = await read("../supabase/functions/record-site-event/index.ts");
  const hardening = await read("../supabase/migrations/20261215210000_owj_ad_security_and_integrity_hardening.sql");
  assert.match(siteFunction, /source_fingerprint/);
  assert.match(siteFunction, /HMAC/);
  assert.match(siteFunction, /ipCount/);
  assert.match(hardening, /site_events_source_fingerprint_created_idx/);
});

test("user-editable metadata cannot retain privilege-looking role fields", async () => {
  const hardening = await read("../supabase/migrations/20261215210000_owj_ad_security_and_integrity_hardening.sql");
  assert.match(hardening, /strip_user_supplied_privilege_metadata/);
  assert.match(hardening, /raw_user_meta_data/);
  assert.match(hardening, /is_admin/);
});

test("Owj AI enforces a provider-wide daily and per-minute budget", async () => {
  const globalQuota = await read("../supabase/migrations/20261215213000_owj_ai_global_provider_quota.sql");
  assert.match(edge, /consume_owj_ai_minute_quota/);
  assert.match(edge, /p_max_requests: 12/);
  assert.match(edge, /p_max_tokens: providerTokenLimit/);
  assert.match(globalQuota, /owj_ai_minute_usage/);
  assert.match(globalQuota, /p_max_tokens > 8000/);
});

test("Owj AI supports general-purpose questions while retaining its weather identity", () => {
  assert.match(edge, /دستیار عمومی و چندمنظوره/);
  assert.doesNotMatch(edge, /if \(!inScope\) return json\(422/);
  assert.match(edge, /cityMatch/);
});

test("anonymous users cannot read chat history or the public follow graph", async () => {
  const privacyMigration = await read("../supabase/migrations/20261215220000_owj_public_data_minimization.sql");
  assert.match(privacyMigration, /revoke select on public\.chat_messages from public, anon/i);
  assert.match(privacyMigration, /revoke select on public\.user_follows from public, anon, authenticated/i);
  assert.match(privacyMigration, /follower_id = \(select auth\.uid\(\)\)/i);
  assert.match(social, /if \(!currentUser\) \{/);
  assert.match(social, /if \(!requireAuth\(\)\) return;/);
});

test("public leaderboard omits account UUIDs and only exposes non-private profiles", async () => {
  const privacyMigration = await read("../supabase/migrations/20261215220000_owj_public_data_minimization.sql");
  assert.match(privacyMigration, /league_public_leaderboard/);
  assert.match(privacyMigration, /coalesce\(p\.is_private, false\) = false/);
  assert.doesNotMatch(privacyMigration.split("as select")[1] ?? "", /s\.user_id\s*,/i);
  assert.match(social, /from\("league_public_leaderboard"\)/);
});

test("report targets and reported accounts are derived from real database rows", async () => {
  const reportTargetMigration = await read("../supabase/migrations/20261215223000_owj_report_target_validation.sql");
  assert.match(reportTargetMigration, /invalid_report_target/);
  assert.match(reportTargetMigration, /new\.reported_user_id := v_reported_user/);
  assert.match(reportTargetMigration, /conversation_members/);
  assert.match(reportTargetMigration, /daily_report_limit_reached/);
});

test("username login is rate limited and resists account-enumeration timing", async () => {
  const login = await read("../supabase/functions/username-login/index.ts");
  const loginMigration = await read("../supabase/migrations/20261215230000_owj_login_abuse_protection.sql");
  assert.match(login, /consume_username_login_limit/);
  assert.match(login, /p_max_attempts: 20/);
  assert.match(login, /p_max_attempts: 8/);
  assert.match(login, /unknown-account@invalid\.owj/);
  assert.match(login, /380 \+ jitter/);
  assert.match(login, /allowedOrigins/);
  assert.match(loginMigration, /username_login_rate_limits/);
  assert.match(loginMigration, /interval '15 minutes'/);
});

test("public leaderboard view uses invoker security and a private curated function", async () => {
  const leaderboardMigration = await read("../supabase/migrations/20261215233000_owj_leaderboard_invoker_view.sql");
  assert.match(leaderboardMigration, /security_invoker = true/);
  assert.match(leaderboardMigration, /private\.get_public_league_rows/);
  assert.doesNotMatch(leaderboardMigration, /security_definer_view/i);
});

test("premium accounts receive a larger server-verified Owj AI quota", () => {
  assert.match(edge, /premium_tick,premium_expires_at/);
  assert.match(edge, /p_max_requests: 1000/);
  assert.match(edge, /isPremium \? 300000 : 120000/);
  assert.match(edge, /p_reserved_tokens: 1500, p_actual_tokens: actualTokens/);
});

test("email and username login, including admin login, use the rate-limited gateway", () => {
  assert.match(social, /functions\.invoke\("username-login"/);
  assert.match(adminApp, /functions\.invoke\("username-login"/);
  assert.match(edgeLogin, /const isEmail = identity\.includes\("@"/);
});

test("AI token quotas reset in three-day UTC windows and admins can grant bonus tokens", async () => {
  const quota = await read("../supabase/migrations/20261216000000_owj_ai_three_day_quota_and_token_grants.sql");
  const adminEdge = await read("../supabase/functions/admin-user-action/index.ts");
  const adminUi = await read("../admin-app.js");
  assert.match(quota, /owj_ai_period_start/);
  assert.match(quota, /date '2026-01-01'/);
  assert.match(quota, /owj_ai_token_grants/);
  assert.match(quota, /grant_owj_ai_tokens/);
  assert.match(edge, /get_owj_ai_token_bonus/);
  assert.match(adminEdge, /grant_owj_ai_tokens/);
  assert.match(adminUi, /grant_ai_tokens/);
});
test("AI long-term memory is private, account-scoped and user-clearable", async () => {
  const quota = await read("../supabase/migrations/20261216000000_owj_ai_three_day_quota_and_token_grants.sql");
  assert.match(quota, /owj_ai_user_memory/);
  assert.match(quota, /get_owj_ai_memory/);
  assert.match(quota, /save_owj_ai_memory/);
  assert.match(quota, /clear_owj_ai_memory/);
  assert.match(edge, /clear_owj_ai_memory/);
  assert.match(edge, /save_owj_ai_memory/);
  assert.match(edge, /get_owj_ai_memory/);
  assert.match(edge, /Access-Control-Allow-Methods.*GET, POST, DELETE, OPTIONS/);
  assert.match(ai, /owjAiClearMemory/);
});

test("AI abuse handling blocks repeat offenders, burns their quota and creates admin-visible reports", async () => {
  const quota = await read("../supabase/migrations/20261216000000_owj_ai_three_day_quota_and_token_grants.sql");
  const adminHtml = await read("../admin.html");
  const adminApp = await read("../admin-app.js");
  assert.match(edge, /register_owj_ai_abuse/);
  assert.match(edge, /get_owj_ai_block_status/);
  assert.match(edge, /abusiveTerms/);
  assert.match(quota, /owj_ai_moderation_reports/);
  assert.match(quota, /reserved_tokens = 250000/);
  assert.match(quota, /interval '24 hours'/);
  assert.match(adminHtml, /id="aiModeration"/);
  assert.match(adminApp, /loadAiModerationQueue/);
});

test("failed AI provider requests release reserved tokens and request slots", async () => {
  const quotaFix = await read("../supabase/migrations/20261216020000_owj_ai_failed_request_quota_release.sql");
  assert.match(quotaFix, /p_actual_tokens = 0 then greatest\(0, requests - 1\)/);
  assert.match(edge, /releaseQuotaReservations/);
  assert.match(edge, /p_actual_tokens: actualTokens/);
});

test("Owj AI quotas are account-scoped and token gifts increase each account budget", async () => {
  const capacity = await read("../supabase/migrations/20261216030000_owj_ai_per_account_token_capacity.sql");
  assert.match(edge, /if \(!userId\)/);
  assert.match(edge, /p_max_requests: 1000/);
  assert.match(edge, /isPremium \? 300000 : 120000/);
  assert.match(edge, /remaining_tokens: remainingTokens/);
  assert.match(edge, /Math\.min\(1000000, Number\(tokenBonus/);
  assert.match(capacity, /p_max_requests > 5000/);
  assert.match(capacity, /p_max_tokens > 2500000/);
  assert.match(capacity, /p_max_requests > 30/);
});
