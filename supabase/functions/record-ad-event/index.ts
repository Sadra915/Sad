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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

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
      return json(400, { error: "Invalid ad event" });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretKey = Deno.env.get("SUPABASE_SECRET_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !secretKey || !publishableKey) {
      return json(500, { error: "Ad tracking is not configured" });
    }

    let viewerId: string | null = null;
    const authorization = req.headers.get("Authorization");
    if (authorization) {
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
      .select("id,placement,target_city,status,starts_at,ends_at,daily_impression_cap,premium_excluded")
      .eq("id", campaignId)
      .eq("placement", placement)
      .in("target_city", ["بیرجند", "همه شهرها"])
      .eq("status", "approved")
      .maybeSingle();

    if (campaignError || !campaign ||
        (campaign.starts_at && new Date(campaign.starts_at) > now) ||
        (campaign.ends_at && new Date(campaign.ends_at) <= now)) {
      return json(404, { error: "Ad campaign is not active" });
    }

    if (viewerId && campaign.premium_excluded) {
      const { data: viewerProfile, error: viewerProfileError } = await admin
        .from("profiles").select("premium_tick,premium_expires_at").eq("id", viewerId).maybeSingle();
      if (viewerProfileError) return json(500, { error: "Could not verify ad eligibility" });
      const premiumActive = !!(viewerProfile?.premium_tick &&
        (!viewerProfile.premium_expires_at || new Date(viewerProfile.premium_expires_at) > now));
      if (premiumActive) return json(200, { recorded: false, reason: "premium_excluded" });
    }

    if (eventType === "impression" && campaign.daily_impression_cap) {
      const dayStart = new Date(now);
      dayStart.setHours(0, 0, 0, 0);
      const { count, error: countError } = await admin
        .from("ad_events")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId)
        .eq("event_type", "impression")
        .gte("created_at", dayStart.toISOString());
      if (countError) return json(500, { error: "Could not check campaign limit" });
      if ((count ?? 0) >= campaign.daily_impression_cap) {
        return json(200, { recorded: false, reason: "daily_cap" });
      }
    }

    const { error: insertError } = await admin.from("ad_events").insert({
      campaign_id: campaignId,
      event_type: eventType,
      viewer_id: viewerId,
      placement,
      idempotency_key: idempotencyKey,
    });

    // A duplicate idempotency key and a concurrent daily-cap rejection are safe no-ops.
    if (insertError?.code === "P0001" &&
        String(insertError.message ?? "").includes("daily_impression_cap_reached")) {
      return json(200, { recorded: false, reason: "daily_cap" });
    }
    if (insertError && insertError.code !== "23505") {
      console.error("ad event insert failed", insertError);
      return json(500, { error: "Could not record event" });
    }

    return json(200, { recorded: !insertError });
  } catch (error) {
    console.error("record-ad-event failure", error);
    return json(400, { error: "Invalid request" });
  }
});
