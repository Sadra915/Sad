import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
const admin = await read("../admin-app.js");
const adminUserCenter = await read("../admin-user-center.js");
const social = await read("../social-app.js");
const ads = await read("../ads.js");
const analytics = await read("../analytics.js");
const home = await read("../home.html");
const homeJs = await read("../home.js");
const community = await read("../community.html");
const migration = await read("../supabase/migrations/20261213144025_owj_site_growth_analytics.sql");
const eventFunction = await read("../supabase/functions/record-site-event/index.ts");
const edge = await read("../supabase/functions/admin-user-action/index.ts");
const html = await read("../admin.html");
const sw = await read("../service-worker.js");
const regressionMigration = await read("../supabase/migrations/20261213133827_owj_social_write_regressions.sql");
const secureFollowMigration = await read("../supabase/migrations/20261213134106_owj_secure_follow_status.sql");

test("badge award is verified against the persisted user_badges row", () => {
  assert.ok(admin.includes('typeof data?.badge_verified === "boolean"'));
  assert.ok(edge.includes("badge_verified: badgeVerified"));
  assert.ok(edge.includes("auditWarning"));
  assert.ok(edge.includes('onConflict: "user_id,badge_id"'));
});

test("ads render in short feeds instead of requiring five posts", () => {
  assert.ok(!social.includes("postCount < 5"));
  assert.ok(social.includes("postCards[1] || postCards[0]"));
});

test("admin only offers supported placement and renews expired campaigns", () => {
  assert.ok(admin.includes('option value="feed_inline"'));
  assert.ok(admin.includes('option value="home_banner"'));
  assert.ok(admin.includes('option value="weather_panel"'));
  assert.ok(admin.includes('option value="explore_featured"'));
  assert.ok(admin.includes('name="creative_image" type="file"'));
  assert.ok(admin.includes("creative_path: creativePath"));
  assert.ok(admin.includes("data-repair"));
  assert.ok(admin.includes('option value="همه شهرها"'));
  assert.ok(admin.includes('name="premium_excluded" type="checkbox">'));
});

test("admin and feed assets use the new cache versions", () => {
  assert.ok(html.includes("admin-app.js?v=20261215e"));
  assert.ok(html.includes("admin-user-center.js?v=20261215-ai-audit"));
  assert.ok(sw.includes("owj-v73-rich-output-analytics"));
  assert.ok(html.includes("service-worker.js?v=20261215e"));
});

test("admin moderation actions use in-panel forms instead of browser prompt dialogs", () => {
  assert.doesNotMatch(admin, /\b(?:prompt|confirm)\s*\(/);
  assert.doesNotMatch(adminUserCenter, /\b(?:prompt|confirm)\s*\(/);
  assert.ok(admin.includes("function askAdminNote("));
  assert.ok(admin.includes("function askAdminConfirm("));
  assert.ok(adminUserCenter.includes("function askReason("));
  assert.ok(adminUserCenter.includes("async function reviewAppeal(id,status,triggerButton)"));
  assert.ok(adminUserCenter.includes('action:"restore"'));
  assert.ok(adminUserCenter.includes('action:"resolve_appeal"'));
  assert.ok(adminUserCenter.includes("در حال ثبت…"));
});

test("JPEG stories use the media policy contract instead of a nonexistent allowed flag", () => {
  const storyComposer = social.slice(social.indexOf("async function openStoryComposer"));
  assert.ok(!storyComposer.includes("decision.allowed"));
  assert.ok(storyComposer.includes("getMediaDecision(file, isPremiumAccount());"));
  assert.ok(storyComposer.includes("catch (error)"));
});

test("post scoring can update reputation only from nested trusted trigger execution", () => {
  assert.ok(regressionMigration.toLowerCase().includes("pg_trigger_depth() <= 1"));
  assert.ok(regressionMigration.toLowerCase().includes("trusted profile fields can only be changed by an administrator"));
});

test("anonymous poll visibility checks use a safe follow-status function", () => {
  assert.ok(secureFollowMigration.toLowerCase().includes("private.owj_is_following_user(p.author_id)"));
  assert.ok(secureFollowMigration.includes("GRANT USAGE ON SCHEMA private TO anon"));
  assert.ok(secureFollowMigration.includes("DROP FUNCTION public.owj_is_following_user(uuid)"));
  assert.ok(regressionMigration.toLowerCase().includes("create policy \"post polls visible read\""));
  assert.ok(regressionMigration.toLowerCase().includes("create policy \"post poll options visible read\""));
});

test("admin actions reveal server-side failure details and validate suspension duration", () => {
  assert.ok(admin.includes("error.context.clone().json()"));
  assert.ok(admin.includes("برای تعلیق موقت، مقدار مدت را وارد کن."));
  assert.ok(admin.includes("مرحله: "));
});

test("chat opens the most recently active room before falling back to the configured city", () => {
  const roomLoader = social.slice(
    social.indexOf("async function loadRooms()"),
    social.indexOf("async function selectRoom"),
  );
  assert.ok(roomLoader.includes('supabase.from("chat_messages")'));
  assert.ok(roomLoader.includes('.order("created_at", { ascending: false })'));
  assert.ok(roomLoader.includes("const latestRoom = data.find(room => room.id === latestMessage?.room_id);"));
  assert.ok(roomLoader.includes("selectRoom(latestRoom?.id || preferredCityRoom?.id || data[0].id);"));
});


test("admin iterates repeated action controls with querySelectorAll collections", () => {
  assert.ok(admin.includes('$$("[data-resolve-report]")'));
  assert.ok(admin.includes('$$("[data-remove-report]")'));
  assert.ok(admin.includes('$("[data-verify-weather]", panel)'));
  assert.ok(admin.includes('$("[data-review-observation]", panel)'));
  assert.ok(admin.includes('$("[data-moderate-post]",panel)'));
  assert.ok(admin.includes('$("[data-cancel-weather-alert]", panel)'));
  assert.ok(admin.includes('$("[data-delete-weather-alert]", panel)'));
});


test("owner can use administrative actions on their own account while other staff remain blocked", () => {
  const validationStart = edge.indexOf("if ((targetUserId !== null");
  const roleStart = edge.indexOf("const role = String(callerRole.role);", validationStart);
  assert.ok(validationStart >= 0 && roleStart > validationStart);
  const preRoleValidation = edge.slice(validationStart, roleStart);
  assert.ok(!preRoleValidation.includes("targetUserId === callerData.user.id"));
  assert.ok(edge.includes('if (targetUserId === callerData.user.id && !isOwner)'));
});

test("admin moderation failures expose server stage and database detail to the panel", () => {
  assert.ok(admin.includes("async function adminActionFailure(data, error, fallback)"));
  assert.ok(admin.includes("failure?.stage ? \"مرحله: \" + failure.stage"));
  assert.ok(admin.includes("failure?.detail || \"\""));
});


test("admin campaign reactivation preserves placement and audience settings", () => {
  const block = admin.slice(admin.indexOf("async function loadCampaigns()"), admin.indexOf("async function compressAdImage()"));
  assert.ok(block.includes("status: \"approved\""));
  assert.ok(!block.includes('placement: "feed_inline"'));
  assert.ok(!block.includes('target_city: "همه شهرها"'));
  assert.ok(block.includes("campaign.creative_path"));
});

test("advertising inventory renders all non-feed placements on public pages", () => {
  for (const id of ["ad-home-banner","ad-weather-panel","ad-explore-featured"]) {
    assert.ok(home.includes('id="' + id + '"'));
    assert.ok(community.includes('id="' + id + '"'));
  }
  for (const placement of ["home_banner","weather_panel","explore_featured"]) assert.ok(ads.includes(placement));
  assert.ok(ads.includes("createSignedUrl(campaign.creative_path"));
  assert.ok(ads.includes('record-ad-event'));
});

test("growth analytics captures page views and signup funnel without storing personal data", () => {
  assert.ok(analytics.includes('track("page_view")'));
  assert.ok(analytics.includes("utm_source: cleanUtm"));
  assert.ok(eventFunction.includes('from("site_events")'));
  assert.ok(migration.includes("session_id uuid not null"));
  assert.doesNotMatch(migration, /\\b(?:ip_address|email|user_id)\\s+(?:uuid|text|varchar|inet)\\b/i);
});

test("new visitor CTA opens signup mode directly", () => {
  assert.ok(homeJs.includes('community.html?signup=1'));
  assert.ok(social.includes('query.get("signup") === "1"'));
  assert.ok(social.includes('track("signup_completed"'));
});


test("admin user center initializes on sign-in even when the panel was opened before login", () => {
  const subscribe = adminUserCenter.indexOf("client.auth.onAuthStateChange");
  const getSession = adminUserCenter.indexOf("client.auth.getSession");
  assert.ok(subscribe >= 0 && getSession > subscribe);
  assert.ok(adminUserCenter.includes("async function activateSession(session)"));
  assert.ok(adminUserCenter.includes("initializedUserId===userId||pendingUserId===userId"));
  assert.ok(adminUserCenter.includes("Promise.resolve().then(()=>activateSession(session))"));
});

test("ban and restore actions verify persisted account state and show pending feedback", () => {
  assert.ok(adminUserCenter.includes("در حال رفع محدودیت…"));
  assert.ok(adminUserCenter.includes("در حال اعمال بن…"));
  assert.ok(adminUserCenter.includes("رفع بن و تمام محدودیت‌ها تأیید شد."));
  assert.ok(adminUserCenter.includes("بن حساب اعمال و تأیید شد."));
  assert.ok(admin.includes("user_restrictions").valueOf());
  assert.ok(admin.includes("در حال اجرای عملیات…"));
  assert.ok(admin.includes("Promise.allSettled"));
});

test("pending posts have explicit approve/reject actions and a verified status history", () => {
  assert.ok(admin.includes('eq("status","pending")'));
  assert.ok(admin.includes('action,reason:reason.trim()'));
  assert.ok(edge.includes('"approve_post", "reject_post"'));
  assert.ok(edge.includes('status: nextStatus'));
  assert.ok(edge.includes('moderation_note: reason'));
  assert.ok(admin.includes("وضعیت: <b style=\"color:#438d6b\">تأیید شده</b>"));
  assert.ok(admin.includes("async function loadModeratedPostsHistory()"));
  assert.ok(admin.includes("id=\"moderatedPostsList\""));
});

test("weather alert deletion is a confirmed, audited server action with read-after-delete verification", () => {
  assert.ok(admin.includes("async function deleteWeatherAlert(alertId, button)"));
  assert.ok(admin.includes('action:"delete_weather_alert"'));
  assert.ok(admin.includes("if(remaining)throw new Error"));
  assert.ok(edge.includes('"delete_weather_alert"'));
  assert.ok(edge.includes('.from("weather_alerts")'));
  assert.ok(edge.includes("audit_warning: auditWarning"));
});

test("admin feedback is announced accessibly and old fake preview click handlers are removed", () => {
  assert.ok(admin.includes('node.setAttribute("aria-live", "polite")'));
  assert.ok(admin.includes("6500"));
  assert.doesNotMatch(html, /button\.textContent=button\.classList\.contains\("approve"\)/);
  assert.ok(html.includes("admin-app.js?v=20261215e"));
});
