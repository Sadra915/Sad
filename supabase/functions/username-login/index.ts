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
async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(signature)].map(value => value.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return origin && !allowedOrigins.has(origin)
    ? new Response("Origin not allowed", { status: 403 })
    : new Response("ok", { headers: corsHeaders(origin) });
  if (origin && !allowedOrigins.has(origin)) return json(403, { error: "Origin not allowed" }, origin);
  if (req.method !== "POST") return json(405, { error: "Method not allowed" }, origin);
  if (Number(req.headers.get("content-length") ?? 0) > 2048) return json(413, { error: "درخواست بیش از اندازه بزرگ است." }, origin);

  const startedAt = Date.now();
  const respond = async (status: number, body: Record<string, unknown>) => {
    const jitter = crypto.getRandomValues(new Uint8Array(1))[0] % 80;
    const wait = Math.max(0, 380 + jitter - (Date.now() - startedAt));
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    return json(status, body, origin);
  };

  try {
    const body = await req.json();
    const identity = typeof body.identity === "string" ? body.identity.trim() : typeof body.username === "string" ? body.username.trim() : "";
    const isEmail = identity.includes("@");
    const validIdentity = isEmail
      ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity) && identity.length <= 254
      : /^[a-zA-Z0-9_]{3,24}$/.test(identity);
    const password = body.password;
    if (!validIdentity || typeof password !== "string" || password.length < 8 || password.length > 128) {
      return await respond(400, { error: "نام کاربری یا رمز عبور نامعتبر است." });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretRaw = Deno.env.get("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let secretKey = secretRaw;
    try { secretKey = JSON.parse(secretRaw ?? "{}").default ?? secretRaw; } catch { /* legacy service key */ }
    const publishableRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY");
    let publishableKey = publishableRaw;
    try { publishableKey = JSON.parse(publishableRaw ?? "{}").default ?? publishableRaw; } catch { /* legacy anon key */ }
    if (!url || !secretKey || !publishableKey) {
      console.error("Missing Supabase function environment configuration");
      return await respond(500, { error: "سرویس ورود فعلاً در دسترس نیست." });
    }

    const admin = createClient(url, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const salt = Deno.env.get("OWJ_LOGIN_QUOTA_SECRET") ?? secretKey;
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const ipHash = await hmac("login-ip:" + ip + "|" + (req.headers.get("user-agent") ?? ""), salt);
    const identityHash = await hmac("login-identity:" + identity.toLowerCase(), salt);
    const ipLimit = await admin.rpc("consume_username_login_limit", { p_key_hash: ipHash, p_max_attempts: 20 });
    if (ipLimit.error) throw ipLimit.error;
    const userLimit = await admin.rpc("consume_username_login_limit", { p_key_hash: identityHash, p_max_attempts: 8 });
    if (userLimit.error) throw userLimit.error;
    if (!ipLimit.data?.allowed || !userLimit.data?.allowed) {
      const retry = Math.max(Number(ipLimit.data?.retry_after_seconds ?? 0), Number(userLimit.data?.retry_after_seconds ?? 0));
      return await respond(429, { error: "تعداد تلاش‌های ورود زیاد است؛ کمی بعد دوباره تلاش کن.", retry_after_seconds: retry });
    }

    const publicClient = createClient(url, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
    let email = identity;
    if (!isEmail) {
      const { data: profile, error: profileError } = await admin
        .from("profiles").select("id").eq("username", identity.toLowerCase()).maybeSingle();
      if (profileError || !profile?.id) {
        await publicClient.auth.signInWithPassword({ email: "unknown-account@invalid.owj", password });
        return await respond(401, { error: "نام کاربری یا رمز عبور نادرست است." });
      }
      const { data: userResult, error: userError } = await admin.auth.admin.getUserById(profile.id);
      email = userResult?.user?.email ?? "";
      if (userError || !email) {
        await publicClient.auth.signInWithPassword({ email: "unknown-account@invalid.owj", password });
        return await respond(401, { error: "نام کاربری یا رمز عبور نادرست است." });
      }
    }
    const { data: sessionData, error: signInError } = await publicClient.auth.signInWithPassword({ email, password });
    if (signInError || !sessionData.session) {
      if (/banned|user is banned/i.test(String(signInError?.message || ""))) {
        return await respond(403, { error: "این حساب مسدود شده است. برای ثبت اعتراض به صفحه بازبینی منتقل می‌شوی.", banned: true });
      }
      return await respond(401, { error: "نام کاربری یا رمز عبور نادرست است." });
    }

    return await respond(200, {
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      expires_at: sessionData.session.expires_at,
      token_type: sessionData.session.token_type,
      user: sessionData.user,
    });
  } catch (error) {
    console.error("username-login failure", { message: String((error as Error)?.message ?? error) });
    return await respond(400, { error: "درخواست ورود قابل پردازش نیست." });
  }
});
