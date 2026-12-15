import { createClient } from "@supabase/supabase-js";

const allowedOrigins = new Set(
  (Deno.env.get("OWJ_ALLOWED_ORIGIN") ?? Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io")
    .split(",").map(value => value.trim()).filter(Boolean),
);
const cors = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Headers": "apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
function json(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(signature)].map(value => value.toString(16).padStart(2, "0")).join("");
}
function clean(value: unknown, max: number, pattern: RegExp): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, max);
  return text && pattern.test(text) ? text : null;
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
    return new Response("ok", { headers: cors(origin) });
  }
  if (origin && !allowedOrigins.has(origin)) return json(403, { error: "Origin not allowed" }, origin);
  if (req.method !== "POST") return json(405, { error: "Method not allowed" }, origin);
  try {
    const body = await req.json();
    const sessionId = String(body.session_id ?? "");
    const eventType = String(body.event_type ?? "");
    const pagePath = clean(body.page_path, 180, /^\/[A-Za-z0-9._~!$&'()*+,;=:@%\/-]*$/);
    const referrerHost = clean(body.referrer_host, 160, /^[A-Za-z0-9.-]+$/);
    const utmSource = clean(body.utm_source, 80, /^[A-Za-z0-9_.-]+$/);
    const utmMedium = clean(body.utm_medium, 80, /^[A-Za-z0-9_.-]+$/);
    const utmCampaign = clean(body.utm_campaign, 100, /^[A-Za-z0-9_.-]+$/);
    const eventLabel = clean(body.event_label, 80, /^[A-Za-z0-9_.:-]+$/);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId) ||
        !["page_view", "auth_opened", "signup_completed", "post_published", "cta_clicked"].includes(eventType) ||
        !pagePath) {
      return json(400, { error: "Invalid analytics event" }, origin);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const secretRaw = Deno.env.get("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let secretKey = secretRaw;
    try { secretKey = JSON.parse(secretRaw ?? "{}").default ?? secretRaw; } catch { /* legacy service key */ }
    if (!url || !secretKey) return json(500, { error: "Analytics service is not configured" }, origin);
    const admin = createClient(url, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const fingerprint = await hmac(ip + "|" + (req.headers.get("user-agent") ?? ""), secretKey);
    const { count: ipCount, error: ipRateError } = await admin.from("site_events")
      .select("id", { count: "exact", head: true }).eq("source_fingerprint", fingerprint).gte("created_at", fiveMinutesAgo);
    if (ipRateError) throw ipRateError;
    if ((ipCount ?? 0) >= 300) return json(429, { error: "Network event rate limit exceeded" }, origin);
    const { count, error: rateError } = await admin.from("site_events")
      .select("id", { count: "exact", head: true })
      .eq("session_id", sessionId).gte("created_at", fiveMinutesAgo);
    if (rateError) throw rateError;
    if ((count ?? 0) >= 60) return json(429, { error: "Event rate limit exceeded" }, origin);
    const { error } = await admin.from("site_events").insert({
      session_id: sessionId,
      event_type: eventType,
      page_path: pagePath,
      referrer_host: referrerHost,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      event_label: eventLabel,
      source_fingerprint: fingerprint,
    });
    if (error) throw error;
    return json(201, { recorded: true }, origin);
  } catch (error) {
    console.error("record-site-event failed", { message: String((error as Error)?.message ?? error) });
    return json(400, { error: "Could not record event" }, origin);
  }
});
