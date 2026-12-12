import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io",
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
  suspend: "account",
  ban: "account",
};

const moderatorActions = new Set([
  "warn", "restrict_post", "restrict_comment", "restrict_chat",
  "suspend", "ban", "restore",
]);
const adminActions = new Set([
  "grant_premium", "revoke_premium", "grant_blue_tick", "revoke_blue_tick",
  "grant_badge", "revoke_badge",
]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json(401, { error: "ورود مدیر لازم است." });

    const url = Deno.env.get("SUPABASE_URL");
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const secretKey = keys.default;
    const publishableKey = publishableKeys.default;
    if (!url || !secretKey || !publishableKey) return json(500, { error: "Server is not configured" });

    const callerClient = createClient(url, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) return json(401, { error: "نشست مدیر معتبر نیست." });

    const admin = createClient(url, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerRole, error: roleError } = await admin
      .from("admin_users")
      .select("role")
      .eq("user_id", callerData.user.id)
      .maybeSingle();

    if (roleError || !callerRole?.role) return json(403, { error: "دسترسی مدیریتی ندارید." });

    const body = await req.json();
    const targetUserId = String(body.target_user_id ?? "");
    const action = String(body.action ?? "");
    const reason = String(body.reason ?? "").trim();
    const durationHours = Number(body.duration_hours ?? 0);

    if (!/^[0-9a-f-]{36}$/i.test(targetUserId) ||
        targetUserId === callerData.user.id ||
        reason.length < 5 || reason.length > 1000) {
      return json(400, { error: "اطلاعات اقدام مدیریتی معتبر نیست." });
    }

    const isOwner = callerRole.role === "owner";
    const isAdmin = isOwner || callerRole.role === "admin";
    const isModerator = ["owner", "admin", "moderator"].includes(callerRole.role);
    if ((moderatorActions.has(action) && !isModerator) ||
        (adminActions.has(action) && !isAdmin) ||
        (action === "grant_admin_tick" && !isOwner) ||
        (!moderatorActions.has(action) && !adminActions.has(action) && action !== "grant_admin_tick" && action !== "revoke_admin_tick")) {
      return json(403, { error: "این سطح دسترسی برای اقدام انتخاب‌شده کافی نیست." });
    }
    if ((action === "grant_admin_tick" || action === "revoke_admin_tick") && !isOwner) {
      return json(403, { error: "فقط مالک اصلی می‌تواند نشان مدیر را تغییر دهد." });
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
    if (action === "suspend" || action === "ban") {
      const banDuration = durationHours > 0 ? `${durationHours}h` : "876000h";
      const { error: authBanError } = await admin.auth.admin.updateUserById(targetUserId, {
        ban_duration: banDuration,
      });
      if (authBanError) throw authBanError;
      actionMetadata = { auth_ban_duration: banDuration };
    } else if (action === "restore") {
      const { error: unbanError } = await admin.auth.admin.updateUserById(targetUserId, {
        ban_duration: "none",
      });
      if (unbanError) throw unbanError;
      actionMetadata = { auth_ban_duration: "none" };
    }

    if (restrictionScopes[action]) {
      const { error } = await admin.from("user_restrictions").insert({
        user_id: targetUserId,
        scope: restrictionScopes[action],
        reason,
        created_by: callerData.user.id,
        expires_at: expiresAt,
      });
      if (error) throw error;
      actionMetadata = { ...actionMetadata, scope: restrictionScopes[action], expires_at: expiresAt };
    } else if (action === "restore") {
      const { error } = await admin.from("user_restrictions")
        .update({ revoked_at: now, revoked_by: callerData.user.id, revoke_reason: reason })
        .eq("user_id", targetUserId)
        .is("revoked_at", null);
      if (error) throw error;
    } else if (action === "grant_premium" || action === "revoke_premium") {
      const premiumUntil = action === "grant_premium" && expiresAt ? expiresAt : null;
      const { error } = await admin.from("profiles").update({
        premium_tick: action === "grant_premium",
        premium_expires_at: premiumUntil,
      }).eq("id", targetUserId);
      if (error) throw error;
      actionMetadata = { premium_expires_at: premiumUntil };
    } else if (action === "grant_blue_tick" || action === "revoke_blue_tick" ||
               action === "grant_admin_tick" || action === "revoke_admin_tick") {
      const field = action.includes("blue_tick") ? "blue_tick" : "admin_tick";
      const { error } = await admin.from("profiles").update({
        [field]: action.startsWith("grant_"),
      }).eq("id", targetUserId);
      if (error) throw error;
      actionMetadata = { field, enabled: action.startsWith("grant_") };
    } else if (action === "grant_badge" || action === "revoke_badge") {
      const badgeId = String(body.badge_id ?? "");
      if (!badgeId || badgeId.length > 80) return json(400, { error: "شناسهٔ نشان معتبر نیست." });
      if (action === "grant_badge") {
        const { error } = await admin.from("user_badges").upsert({
          user_id: targetUserId, badge_id: badgeId, awarded_by: callerData.user.id,
        });
        if (error) throw error;
      } else {
        const { error } = await admin.from("user_badges").delete()
          .eq("user_id", targetUserId).eq("badge_id", badgeId);
        if (error) throw error;
      }
      actionMetadata = { badge_id: badgeId };
    }

    const { error: auditError } = await admin.from("moderation_actions").insert({
      actor_id: callerData.user.id,
      target_user_id: targetUserId,
      target_type: "user",
      target_id: targetUserId,
      action,
      reason,
      expires_at: expiresAt,
      metadata: actionMetadata,
    });
    if (auditError) throw auditError;

    return json(200, { success: true, action, target_user_id: targetUserId });
  } catch (error) {
    console.error("admin-user-action failure", error);
    return json(400, { error: "اقدام مدیریتی انجام نشد. دسترسی و اطلاعات را بررسی کنید." });
  }
});
