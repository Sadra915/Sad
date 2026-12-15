import { createClient } from "@supabase/supabase-js";

const allowedOrigins = new Set(
  (Deno.env.get("OWJ_ALLOWED_ORIGIN") ?? Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io")
    .split(",").map(value => value.trim()).filter(Boolean),
);
const corsHeaders = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
function json(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return origin && !allowedOrigins.has(origin)
    ? new Response("Origin not allowed", { status: 403 })
    : new Response("ok", { headers: corsHeaders(origin) });
  if (origin && !allowedOrigins.has(origin)) return json(403, { error: "Origin not allowed" }, origin);
  if (req.method !== "POST") return json(405, { error: "Method not allowed" }, origin);

  try {
    const body = await req.json();
    const campaignId = String(body.campaign_id ?? "");
    const eventType = String(body.event_type ?? "");
    const placement = String(body.placement ?? "");
    const idempotencyKey = String(body.idempotency_key ?? "");

    if (!/^[0-9a-f-]{36}$/i.test(campaignId) ||
        !["impression", "click"].includes(eventType) ||
        !["home_banner", "feed_inline", "weather_panel", "explore_featured"].includes(placement) ||
        !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
      return json(400, { error: "Invalid ad event" }, origin);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretKey = Deno.env.get("SUPABASE_SECRET_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !secretKey || !publishableKey) {
      return json(500, { error: "Ad tracking is not configured" }, origin);
    }

    let viewerId: string | null = null;
    const authorization = req.headers.get("Authorization");
    if (authorization?.startsWith("Bearer ")) {
      const userClient = createClient(url, publishableKey, {
        global: { headers: { Authorization: authorization } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data } = await userClient.auth.getUser();
      viewerId = data.user?.id ?? null;
    }

    const admin = createClient(url, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const now = new Date();
    const { data: campaign, error: campaignError } = await admin
      .from("ad_campaigns")
      .select("id,placement,target_city,status,starts_at,ends_at,daily_impression_cap,daily_click_cap,premium_excluded")
      .eq("id", campaignId)
      .eq("placement", placement)
      .in("target_city", ["بیرجند", "همه شهرها"])
      .eq("status", "approved")
      .maybeSingle();

    if (campaignError || !campaign ||
        (campaign.starts_at && new Date(campaign.starts_at) > now) ||
        (campaign.ends_at && new Date(campaign.ends_at) <= now)) {
      return json(404, { error: "Ad campaign is not active" }, origin);
    }

    if (viewerId && campaign.premium_excluded) {
      const { data: viewerProfile, error: viewerProfileError } = await admin
        .from("profiles").select("premium_tick,premium_expires_at").eq("id", viewerId).maybeSingle();
      if (viewerProfileError) return json(500, { error: "Could not verify ad eligibility" }, origin);
      const premiumActive = !!(viewerProfile?.premium_tick &&
        (!viewerProfile.premium_expires_at || new Date(viewerProfile.premium_expires_at) > now));
      if (premiumActive) return json(200, { recorded: false, reason: "premium_excluded" }, origin);
    }

    const { error: insertError } = await admin.from("ad_events").insert({
      campaign_id: campaignId,
      event_type: eventType,
      viewer_id: viewerId,
      placement,
      idempotency_key: idempotencyKey,
    });

    if (insertError?.code === "P0001" &&
        /daily_(?:impression|click)_cap_reached/.test(String(insertError.message ?? ""))) {
      return json(200, { recorded: false, reason: "daily_cap" }, origin);
    }
    if (insertError && insertError.code !== "23505") {
      console.error("ad event insert failed", { code: insertError.code, message: insertError.message });
      return json(500, { error: "Could not record event" }, origin);
    }

    return json(200, { recorded: !insertError }, origin);
  } catch (error) {
    console.error("record-ad-event failure", { message: String((error as Error)?.message ?? error) });
    return json(400, { error: "Invalid request" }, origin);
  }
});
