import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("OWJ_ALLOWED_ORIGIN") ?? Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const restrictionScopes: Record<string, string> = {
  restrict_post: "post",
  restrict_comment: "comment",
  restrict_chat: "chat",
  restrict_social: "social",
  suspend: "account",
  ban: "account",
};

const moderatorActions = new Set([
  "warn", "restrict_post", "restrict_comment", "restrict_chat", "restrict_social",
  "suspend", "ban", "restore", "hide_content", "remove_content", "resolve_report",
  "verify_weather_post", "unverify_weather_post",
  "verify_weather_observation", "unverify_weather_observation", "reject_weather_observation", "resolve_appeal",
  "approve_post", "reject_post", "delete_weather_alert",
]);

const administratorActions = new Set([
  "grant_premium", "revoke_premium", "grant_blue_tick", "revoke_blue_tick",
  "grant_active_user", "revoke_active_user", "grant_badge", "revoke_badge", "grant_ai_tokens", "adjust_score", "broadcast",
]);

function validUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

async function updateContent(
  admin: any,
  targetType: string,
  targetId: string,
  action: string,
) {
  const update = action === "hide_content" || targetType === "story"
    ? { status: "hidden" }
    : { status: "hidden", deleted_at: new Date().toISOString() };

  const tableByType: Record<string, string> = {
    post: "posts",
    comment: "comments",
    story: "stories",
    chat_message: "chat_messages",
  };

  if (targetType === "direct_message") {
    const { error } = await admin.from("direct_messages")
      .update({ deleted_at: new Date().toISOString() }).eq("id", targetId);
    if (error) throw error;
    return;
  }
  if (targetType === "profile") {
    const { error } = await admin.from("profiles")
      .update({ is_private: true }).eq("id", targetId);
    if (error) throw error;
    return;
  }
  if (targetType === "advertisement") {
    const { error } = await admin.from("ad_campaigns")
      .update({ status: action === "hide_content" ? "paused" : "rejected" })
      .eq("id", targetId);
    if (error) throw error;
    return;
  }
  const table = tableByType[targetType];
  if (!table) throw new Error("Unsupported content type");
  const { error } = await admin.from(table).update(update).eq("id", targetId);
  if (error) throw error;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  let stage = "request";
  try {
    stage = "authentication";
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return json(401, { error: "ورود مدیر لازم است." });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretKey = Deno.env.get("SUPABASE_SECRET_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !secretKey || !publishableKey) {
      return json(500, { error: "Server is not configured" });
    }

    const callerClient = createClient(url, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) {
      return json(401, { error: "نشست مدیر معتبر نیست." });
    }

    const admin = createClient(url, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerRole, error: roleError } = await admin
      .from("admin_users")
      .select("role")
      .eq("user_id", callerData.user.id)
      .maybeSingle();

    if (roleError || !callerRole?.role) {
      return json(403, { error: "دسترسی مدیریتی ندارید." });
    }

    const body = await req.json();
    const targetUserId = body.target_user_id == null ? null : String(body.target_user_id);
    const targetId = body.target_id == null ? null : String(body.target_id);
    const targetType = String(body.target_type ?? "user");
    const action = String(body.action ?? "");
    const reason = String(body.reason ?? "").trim();
    const durationHours = Number(body.duration_hours ?? 0);

    if ((targetUserId !== null && !validUuid(targetUserId)) ||
        (targetId !== null && !validUuid(targetId)) ||
        (targetUserId === null && !["hide_content", "remove_content", "resolve_report", "resolve_appeal", "verify_weather_post", "unverify_weather_post", "verify_weather_observation", "unverify_weather_observation", "reject_weather_observation", "approve_post", "reject_post", "delete_weather_alert", "broadcast"].includes(action)) ||
        reason.length < 5 || reason.length > 1000) {
      return json(400, { error: "اطلاعات اقدام مدیریتی معتبر نیست." });
    }

    const role = String(callerRole.role);
    const isOwner = role === "owner";
    const isAdmin = isOwner || role === "admin";
    const isModerator = ["owner", "admin", "moderator"].includes(role);
    const isAdsManager = ["owner", "admin", "ads_manager"].includes(role);

    if (targetUserId === callerData.user.id && !isOwner) {
      return json(403, { error: "فقط مالک اصلی می‌تواند برای حساب خودش نشان ثبت کند." });
    }

    if (targetUserId && targetUserId !== callerData.user.id) {
      const { data: targetStaff, error: targetStaffError } = await admin
        .from("admin_users")
        .select("role")
        .eq("user_id", targetUserId)
        .maybeSingle();
      if (targetStaffError) return json(500, { error: "بررسی سطح دسترسی کاربر مقصد انجام نشد." });
      const targetRole = targetStaff?.role ?? null;
      if (
        targetRole === "owner" ||
        (targetRole === "admin" && !isOwner) ||
        (["moderator", "support", "ads_manager"].includes(targetRole) && !isAdmin)
      ) {
        return json(403, { error: "برای انجام اقدام روی این عضو تیم، سطح دسترسی بالاتری لازم است." });
      }
    }

    if (action === "remove_content" && !isAdmin) {
      return json(403, { error: "حذف محتوا فقط برای مدیران و مالکان مجاز است." });
    }

    if ((moderatorActions.has(action) && !isModerator) ||
        (administratorActions.has(action) && !isAdmin) ||
        (action === "resolve_report" && !isModerator) ||
        (action === "resolve_appeal" && !isModerator) ||
        (action === "grant_admin_tick" || action === "revoke_admin_tick") && !isOwner ||
        (!moderatorActions.has(action) && !administratorActions.has(action) &&
          action !== "grant_admin_tick" && action !== "revoke_admin_tick")) {
      return json(403, { error: "این سطح دسترسی برای اقدام انتخاب‌شده کافی نیست." });
    }

    if (action === "resolve_report" && !validUuid(body.report_id)) {
      return json(400, { error: "شناسهٔ گزارش معتبر نیست." });
    }
    if (action === "resolve_appeal" && !validUuid(body.appeal_id)) {
      return json(400, { error: "شناسهٔ اعتراض معتبر نیست." });
    }
    if (["approve_post", "reject_post"].includes(action) &&
        (targetType !== "post" || !validUuid(targetId))) {
      return json(400, { error: "برای بررسی باید یک پست معتبر انتخاب شود." });
    }
    if (action === "adjust_score" && (
        !targetUserId || !Number.isInteger(Number(body.points)) || Number(body.points) < 0 || Number(body.points) > 1000000 ||
        !["league", "reputation", "both"].includes(String(body.score_type ?? "league"))
    )) return json(400, { error: "مقدار یا نوع امتیاز معتبر نیست." });
    if (action === "grant_ai_tokens" && (
        !targetUserId || !Number.isInteger(Number(body.tokens)) ||
        Number(body.tokens) < 1 || Number(body.tokens) > 100000
    )) {
      return json(400, { error: "مقدار توکن هدیه باید بین ۱ تا ۱۰۰٬۰۰۰ باشد." });
    }
    if (action === "broadcast" && (
        targetType !== "system" || targetId !== null ||
        typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 120 ||
        typeof body.message !== "string" || !body.message.trim() || body.message.trim().length > 500 || body.confirm_all !== true
    )) {
      return json(400, { error: "عنوان یا متن پیام همگانی معتبر نیست." });
    }
    if (action === "delete_weather_alert" &&
        (targetType !== "weather_alert" || !validUuid(targetId))) {
      return json(400, { error: "شناسهٔ هشدار هواشناسی معتبر نیست." });
    }
    if ((action === "verify_weather_post" || action === "unverify_weather_post") &&
        (targetType !== "post" || !validUuid(targetId))) {
      return json(400, { error: "برای تأیید هواشناسی باید یک پست معتبر انتخاب شود." });
    }
    if (["verify_weather_observation", "unverify_weather_observation", "reject_weather_observation"].includes(action) &&
        (targetType !== "weather_observation" || !validUuid(targetId))) {
      return json(400, { error: "شناسهٔ گزارش هواشناسی معتبر نیست." });
    }
    if ((action === "hide_content" || action === "remove_content") &&
        (!validUuid(targetId) || !["post", "comment", "story", "chat_message", "direct_message", "advertisement", "profile"].includes(targetType))) {
      return json(400, { error: "شناسه یا نوع محتوا معتبر نیست." });
    }
    if (targetType === "advertisement" && !isAdsManager) {
      return json(403, { error: "برای مدیریت تبلیغ دسترسی لازم را ندارید." });
    }

    const now = new Date().toISOString();
    let expiresAt: string | null = null;
    if (durationHours > 0) {
      if (!Number.isFinite(durationHours) || durationHours > 24 * 365) {
        return json(400, { error: "مدت محدودیت معتبر نیست." });
      }
      expiresAt = new Date(Date.now() + durationHours * 3600000).toISOString();
    }
    if (action === "suspend" && durationHours <= 0) {
      return json(400, { error: "برای تعلیق موقت باید مدت محرومیت را مشخص کنید." });
    }

    let actionMetadata: Record<string, unknown> = {};
    let badgeVerified: boolean | null = null;

    if (action === "adjust_score") {
      stage = "adjust_score";
      const scoreType = String(body.score_type ?? "league");
      const nextPoints = Number(body.points);
      const scoreMetadata: Record<string, unknown> = { score_type: scoreType, points: nextPoints };
      if (scoreType === "league" || scoreType === "both") {
        const nowDate = new Date();
        const weekday = (nowDate.getUTCDay() + 6) % 7;
        nowDate.setUTCDate(nowDate.getUTCDate() - weekday);
        const weekStart = nowDate.toISOString().slice(0, 10);
        const { data: previousScore, error: scoreLookupError } = await admin.from("league_weekly_scores")
          .select("points,contribution_count").eq("user_id", targetUserId).eq("week_start", weekStart).maybeSingle();
        if (scoreLookupError) throw scoreLookupError;
        const { error: scoreUpdateError } = await admin.from("league_weekly_scores").upsert({
          user_id: targetUserId, week_start: weekStart, points: nextPoints,
          contribution_count: Number(previousScore?.contribution_count ?? 0), updated_at: now,
        }, { onConflict: "week_start,user_id" });
        if (scoreUpdateError) throw scoreUpdateError;
        scoreMetadata.week_start = weekStart;
        scoreMetadata.previous_league_points = Number(previousScore?.points ?? 0);
        scoreMetadata.league_points = nextPoints;
      }
      if (scoreType === "reputation" || scoreType === "both") {
        const { data: previousProfile, error: profileLookupError } = await admin.from("profiles")
          .select("reputation").eq("id", targetUserId).maybeSingle();
        if (profileLookupError || !previousProfile) throw profileLookupError ?? new Error("profile_not_found");
        const { error: reputationUpdateError } = await admin.from("profiles")
          .update({ reputation: nextPoints }).eq("id", targetUserId);
        if (reputationUpdateError) throw reputationUpdateError;
        scoreMetadata.previous_reputation = Number(previousProfile.reputation ?? 0);
        scoreMetadata.reputation = nextPoints;
      }
      actionMetadata = scoreMetadata;
    } else if (action === "grant_ai_tokens") {
      stage = "grant_ai_tokens";
      const { data: totalTokens, error: grantError } = await admin.rpc("grant_owj_ai_tokens", {
        p_user_id: targetUserId,
        p_tokens: Number(body.tokens),
        p_reason: reason,
        p_admin_id: callerData.user.id,
      });
      if (grantError) throw grantError;
      actionMetadata = { granted_tokens: Number(body.tokens), period_total_tokens: Number(totalTokens ?? 0), reset_cycle_days: 3 };
    } else if (action === "verify_weather_post" || action === "unverify_weather_post") {
      const verified = action === "verify_weather_post";
      const { data: post, error: postError } = await admin.from("posts")
        .select("id,author_id,kind,weather_verified")
        .eq("id", targetId)
        .maybeSingle();
      if (postError || !post) return json(404, { error: "گزارش موردنظر پیدا نشد." });
      if (!["rain", "dust", "snow", "storm"].includes(post.kind)) {
        return json(400, { error: "فقط گزارش‌های هواشناسی می‌توانند نشان اعتبار بگیرند." });
      }
      const { error } = await admin.from("posts").update({
        weather_verified: verified,
        weather_verified_by: verified ? callerData.user.id : null,
        weather_verified_at: verified ? now : null,
      }).eq("id", targetId);
      if (error) throw error;
      actionMetadata = { target_type: "post", target_id: targetId, weather_verified: verified, kind: post.kind };
    } else if (["verify_weather_observation", "unverify_weather_observation", "reject_weather_observation"].includes(action)) {
      const nextStatus = action === "verify_weather_observation" ? "verified"
        : action === "reject_weather_observation" ? "rejected" : "pending";
      const { data: observation, error: observationError } = await admin
        .from("weather_observations")
        .select("id,reporter_id,observation_type,status")
        .eq("id", targetId)
        .maybeSingle();
      if (observationError || !observation) return json(404, { error: "گزارش مردمی پیدا نشد." });
      const { error } = await admin.from("weather_observations").update({
        status: nextStatus,
        verified_by: nextStatus === "verified" ? callerData.user.id : null,
        verified_at: nextStatus === "verified" ? now : null,
        moderator_note: reason,
      }).eq("id", targetId);
      if (error) throw error;
      actionMetadata = {
        target_type: "weather_observation",
        target_id: targetId,
        reporter_id: observation.reporter_id,
        observation_type: observation.observation_type,
        previous_status: observation.status,
        status: nextStatus,
      };
    } else if (action === "hide_content" || action === "remove_content") {
      await updateContent(admin, targetType, targetId!, action);
      actionMetadata = { target_type: targetType, target_id: targetId };
    } else if (action === "resolve_report") {
      const reportStatus = String(body.report_status ?? "");
      if (!["resolved", "dismissed"].includes(reportStatus)) {
        return json(400, { error: "وضعیت نهایی گزارش معتبر نیست." });
      }
      const { error } = await admin.from("content_reports").update({
        status: reportStatus,
        resolution_note: reason,
        resolved_at: now,
        assigned_to: callerData.user.id,
      }).eq("id", String(body.report_id));
      if (error) throw error;
      actionMetadata = { report_id: body.report_id, report_status: reportStatus };
    } else if (action === "approve_post" || action === "reject_post") {
      stage = "post_moderation_lookup";
      const { data: post, error: postLookupError } = await admin.from("posts")
        .select("id,status,author_id").eq("id", targetId).maybeSingle();
      if (postLookupError) throw postLookupError;
      if (!post) return json(404, { error: "پست موردنظر پیدا نشد." });
      if (post.status !== "pending") return json(409, { error: "این پست دیگر در صف بررسی نیست؛ فهرست را بازخوانی کن." });
      const nextStatus = action === "approve_post" ? "approved" : "rejected";
      stage = "post_moderation_update";
      const { data: updatedPost, error: updatePostError } = await admin.from("posts")
        .update({
          status: nextStatus,
          moderation_note: reason,
          moderated_by: callerData.user.id,
          moderated_at: now,
          ...(nextStatus === "approved" ? { published_at: now } : {}),
        })
        .eq("id", targetId).eq("status", "pending")
        .select("id,status,moderated_at").maybeSingle();
      if (updatePostError) throw updatePostError;
      if (!updatedPost || updatedPost.status !== nextStatus) {
        return json(409, { error: "تغییر وضعیت پست تأیید نشد؛ دوباره فهرست را بارگذاری کن." });
      }
      actionMetadata = { target_type: "post", target_id: targetId, previous_status: "pending", status: nextStatus };
    } else if (action === "delete_weather_alert") {
      stage = "weather_alert_delete";
      const { data: deletedAlert, error: deleteAlertError } = await admin.from("weather_alerts")
        .delete().eq("id", targetId).select("id,title").maybeSingle();
      if (deleteAlertError) throw deleteAlertError;
      if (!deletedAlert) return json(404, { error: "هشدار پیدا نشد یا قبلاً حذف شده است." });
      actionMetadata = { weather_alert_id: deletedAlert.id, title: deletedAlert.title, deleted: true };
    } else if (action === "resolve_appeal") {
      const appealStatus = String(body.appeal_status ?? "");
      if (!["accepted", "rejected"].includes(appealStatus)) return json(400, { error: "نتیجهٔ اعتراض معتبر نیست." });
      const { data: appeal, error: appealLookupError } = await admin.from("user_appeals")
        .select("id,user_id,restriction_id,status").eq("id", String(body.appeal_id)).maybeSingle();
      if (appealLookupError) throw appealLookupError;
      if (!appeal || !["pending", "in_review"].includes(appeal.status)) return json(404, { error: "اعتراض باز پیدا نشد." });
      if (appealStatus === "accepted") {
        const { error: unbanError } = await admin.auth.admin.updateUserById(appeal.user_id, { ban_duration: "none" });
        if (unbanError) throw unbanError;
        const { error: restrictionRevokeError } = await admin.from("user_restrictions").update({
          revoked_at: now, revoked_by: callerData.user.id, revoke_reason: "اعتراض پذیرفته شد: " + reason,
        }).eq("user_id", appeal.user_id).eq("scope", "account").is("revoked_at", null);
        if (restrictionRevokeError) throw restrictionRevokeError;
      }
      const { error: appealUpdateError } = await admin.from("user_appeals").update({
        status: appealStatus, review_note: reason, reviewed_by: callerData.user.id, reviewed_at: now,
      }).eq("id", appeal.id);
      if (appealUpdateError) throw appealUpdateError;
      actionMetadata = { appeal_id: appeal.id, appeal_status: appealStatus, target_user_id: appeal.user_id };
    } else if (action === "suspend" || action === "ban") {
      stage = "restriction_insert";
      const restrictionExpiresAt = action === "suspend" || (action === "ban" && durationHours > 0) ? expiresAt : null;
      const { data: restriction, error: restrictionInsertError } = await admin.from("user_restrictions").insert({
        user_id: targetUserId,
        scope: "account",
        reason,
        created_by: callerData.user.id,
        expires_at: restrictionExpiresAt,
      }).select("id").single();
      if (restrictionInsertError) throw restrictionInsertError;

      const banDuration = action === "suspend"
        ? `${durationHours}h`
        : (durationHours > 0 ? `${durationHours}h` : "876000h");
      stage = "auth_ban";
      const { error: authBanError } = await admin.auth.admin.updateUserById(targetUserId!, { ban_duration: banDuration });
      if (authBanError) {
        await admin.from("user_restrictions").update({
          revoked_at: now, revoked_by: callerData.user.id, revoke_reason: "Rollback: Auth ban failed",
        }).eq("id", restriction.id);
        throw authBanError;
      }
      stage = "ban_verification";
      const { data: bannedUser, error: bannedUserError } = await admin.auth.admin.getUserById(targetUserId!);
      if (bannedUserError) throw bannedUserError;
      if (!bannedUser.user?.banned_until || new Date(bannedUser.user.banned_until).getTime() <= Date.now()) {
        await admin.auth.admin.updateUserById(targetUserId!, { ban_duration: "none" });
        await admin.from("user_restrictions").update({
          revoked_at: now, revoked_by: callerData.user.id, revoke_reason: "Rollback: ban verification failed",
        }).eq("id", restriction.id);
        throw new Error("auth_ban_verification_failed");
      }
      actionMetadata = { auth_ban_duration: banDuration, expires_at: restrictionExpiresAt, restriction_id: restriction.id, verified: true };
    } else if (restrictionScopes[action]) {
      const { error } = await admin.from("user_restrictions").insert({
        user_id: targetUserId,
        scope: restrictionScopes[action],
        reason,
        created_by: callerData.user.id,
        expires_at: expiresAt,
      });
      if (error) throw error;
      actionMetadata = { scope: restrictionScopes[action], expires_at: expiresAt };
    } else if (action === "restore") {
      stage = "restore_restriction_lookup";
      const { data: activeRows, error: activeRowsError } = await admin.from("user_restrictions")
        .select("id").eq("user_id", targetUserId).is("revoked_at", null);
      if (activeRowsError) throw activeRowsError;
      const restrictionIds = (activeRows ?? []).map((row: {id:string}) => row.id);
      stage = "restore_restrictions";
      if (restrictionIds.length) {
        const { error: revokeError } = await admin.from("user_restrictions")
          .update({ revoked_at: now, revoked_by: callerData.user.id, revoke_reason: reason })
          .in("id", restrictionIds);
        if (revokeError) throw revokeError;
      }
      stage = "restore_auth";
      const { error: unbanError } = await admin.auth.admin.updateUserById(targetUserId!, { ban_duration: "none" });
      if (unbanError) {
        if (restrictionIds.length) {
          await admin.from("user_restrictions").update({ revoked_at: null, revoked_by: null, revoke_reason: null }).in("id", restrictionIds);
        }
        throw unbanError;
      }
      stage = "restore_verification";
      const [{ data: restoredUser, error: restoredUserError }, { data: remainingRows, error: remainingRowsError }] = await Promise.all([
        admin.auth.admin.getUserById(targetUserId!),
        admin.from("user_restrictions").select("id,expires_at").eq("user_id", targetUserId).is("revoked_at", null),
      ]);
      if (restoredUserError) throw restoredUserError;
      if (remainingRowsError) throw remainingRowsError;
      const authStillBanned = !!restoredUser.user?.banned_until && new Date(restoredUser.user.banned_until).getTime() > Date.now();
      const activeStillExists = (remainingRows ?? []).some((row: {expires_at:string|null}) => !row.expires_at || new Date(row.expires_at).getTime() > Date.now());
      if (authStillBanned || activeStillExists) throw new Error("restore_verification_failed");
      actionMetadata = { auth_ban_duration: "none", revoked_restrictions: restrictionIds.length, verified: true };
    } else if (action === "grant_premium" || action === "revoke_premium") {
      const isGrant = action === "grant_premium";
      const premiumUntil = isGrant ? expiresAt : null;
      const { error } = await admin.from("profiles").update({
        premium_tick: isGrant,
        premium_expires_at: premiumUntil,
      }).eq("id", targetUserId);
      if (error) throw error;

      const { data: premiumItems, error: itemsError } = await admin
        .from("cosmetic_catalog").select("id").eq("tier", "premium");
      if (itemsError) throw itemsError;
      if (isGrant && premiumItems?.length) {
        const { error: grantError } = await admin.from("user_cosmetics").upsert(
          premiumItems.map((item: { id: string }) => ({
            user_id: targetUserId,
            cosmetic_id: item.id,
            granted_by: callerData.user.id,
          })),
          { onConflict: "user_id,cosmetic_id" },
        );
        if (grantError) throw grantError;
      } else if (!isGrant && premiumItems?.length) {
        const premiumIds = premiumItems.map((item: { id: string }) => item.id);
        const { error: revokeError } = await admin.from("user_cosmetics")
          .delete().eq("user_id", targetUserId).in("cosmetic_id", premiumIds);
        if (revokeError) throw revokeError;
        const { error: resetError } = await admin.from("profiles").update({
          avatar_frame_slug: "frame-default",
          profile_theme_slug: "theme-sky",
          chat_theme_slug: "chat-cloud",
          message_effect_slug: null,
        }).eq("id", targetUserId);
        if (resetError) throw resetError;
      }
      actionMetadata = { premium_expires_at: premiumUntil, cosmetics_granted: isGrant };
    } else if (action === "grant_blue_tick" || action === "revoke_blue_tick" ||
               action === "grant_admin_tick" || action === "revoke_admin_tick" ||
               action === "grant_active_user" || action === "revoke_active_user") {
      if (action.includes("admin_tick")) {
        const { data: targetAdmin, error: targetAdminError } = await admin
          .from("admin_users").select("user_id").eq("user_id", targetUserId).maybeSingle();
        if (targetAdminError) throw targetAdminError;
        if (!targetAdmin) return json(400, { error: "نشان مدیر فقط برای اعضای واقعی تیم قابل اعطا است." });
      }
      const field = action.includes("blue_tick") ? "blue_tick" :
        action.includes("admin_tick") ? "admin_tick" : "active_user";
      const enabled = action.startsWith("grant_");
      const { error } = await admin.from("profiles")
        .update({ [field]: enabled }).eq("id", targetUserId);
      if (error) throw error;
      actionMetadata = { field, enabled };
    } else if (action === "grant_badge" || action === "revoke_badge") {
      const badgeId = String(body.badge_id ?? "");
      if (!badgeId || badgeId.length > 80) {
        return json(400, { error: "شناسهٔ نشان معتبر نیست." });
      }
      stage = "badge_lookup";
      if (action === "grant_badge") {
        const { data: badge, error: badgeError } = await admin.from("badges")
          .select("id,active").eq("id", badgeId).maybeSingle();
        if (badgeError) throw badgeError;
        if (!badge || !badge.active) return json(400, { error: "نشان انتخاب‌شده وجود ندارد یا غیرفعال است." });
        stage = "badge_upsert";
        const { error } = await admin.from("user_badges").upsert({
          user_id: targetUserId, badge_id: badgeId, awarded_by: callerData.user.id,
        }, { onConflict: "user_id,badge_id" });
        if (error) throw error;
      } else {
        stage = "badge_revoke";
        const { error } = await admin.from("user_badges").delete()
          .eq("user_id", targetUserId).eq("badge_id", badgeId);
        if (error) throw error;
      }
      const { data: verifiedBadge, error: badgeVerifyError } = await admin.from("user_badges")
        .select("badge_id").eq("user_id", targetUserId).eq("badge_id", badgeId).maybeSingle();
      if (badgeVerifyError) throw badgeVerifyError;
      badgeVerified = !!verifiedBadge;
      if (badgeVerified !== (action === "grant_badge")) throw new Error("badge_persistence_verification_failed");
      actionMetadata = { badge_id: badgeId, verified: badgeVerified };
    } else if (action === "warn") {
      const { error: warningError } = await admin.from("notifications").insert({
        recipient_id: targetUserId,
        actor_id: callerData.user.id,
        event_type: "restriction",
        entity_type: "user",
        entity_id: targetUserId,
        title: "اخطار از طرف مدیریت اوج",
        body: reason.slice(0, 500),
      });
      if (warningError) throw warningError;
      actionMetadata = { warning: true, notification_sent: true };
    } else if (action === "broadcast") {
      if (!isAdmin) return json(403, { error: "ارسال پیام همگانی فقط برای مدیر و مالک مجاز است." });
      let page = 1;
      let sent = 0;
      while (true) {
        const { data: usersPage, error: usersError } = await admin.auth.admin.listUsers({ page, perPage: 500 });
        if (usersError) throw usersError;
        const users = usersPage.users ?? [];
        if (!users.length) break;
        const rows = users.map((user: any) => ({
          recipient_id: user.id,
          actor_id: callerData.user.id,
          event_type: "system",
          entity_type: "system",
          title: String(body.title).trim(),
          body: String(body.message).trim(),
        }));
        const { error: insertError } = await admin.from("notifications").insert(rows);
        if (insertError) throw insertError;
        sent += rows.length;
        if (users.length < 500) break;
        page += 1;
      }
      actionMetadata = { broadcast: true, recipients: sent };
    }

    stage = "audit_insert";
    const { error: auditError } = await admin.from("moderation_actions").insert({
      actor_id: callerData.user.id,
      target_user_id: targetUserId,
      target_type: targetType === "chat_message" ? "room_message" : targetType === "advertisement" ? "ad" : targetType,
      target_id: targetId ?? targetUserId,
      action: action === "resolve_appeal"
        ? (actionMetadata.appeal_status === "accepted" ? "restore" : "warn")
        : action,
      reason,
      expires_at: expiresAt,
      metadata: action === "resolve_appeal" ? { ...actionMetadata, audit_action: "resolve_appeal" } : actionMetadata,
    });
    const auditWarning = !!auditError;
    if (auditWarning) console.error("Admin action succeeded but moderation audit insert failed", { action, code: auditError.code, message: auditError.message });

    return json(200, {
      success: true,
      action,
      target_user_id: targetUserId,
      target_id: targetId,
      audit_warning: auditWarning,
      badge_verified: badgeVerified,
      metadata: actionMetadata,
    });
  } catch (error) {
    const err = error as { message?: string; code?: string; details?: string };
    console.error("admin-user-action failure", { stage, code: err?.code, message: err?.message, details: err?.details });
    return json(400, {
      error: "اقدام مدیریتی انجام نشد.",
      stage,
      code: err?.code ?? null,
      detail: err?.message ?? "خطای نامشخص پایگاه داده",
    });
  }
});
