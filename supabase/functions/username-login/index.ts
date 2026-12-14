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
    const { username, password } = await req.json();
    if (typeof username !== "string" || typeof password !== "string" ||
        !/^[a-zA-Z0-9_]{3,24}$/.test(username) || password.length < 8 || password.length > 128) {
      return json(400, { error: "نام کاربری یا رمز عبور نامعتبر است." });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretKey = Deno.env.get("SUPABASE_SECRET_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_ANON_KEY");

    if (!url || !secretKey || !publishableKey) {
      console.error("Missing Supabase function environment configuration");
      return json(500, { error: "سرویس ورود فعلاً در دسترس نیست." });
    }

    const admin = createClient(url, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id")
      .eq("username", username.toLowerCase())
      .maybeSingle();

    if (profileError || !profile?.id) {
      return json(401, { error: "نام کاربری یا رمز عبور نادرست است." });
    }

    const { data: userResult, error: userError } = await admin.auth.admin.getUserById(profile.id);
    const email = userResult?.user?.email;
    if (userError || !email) {
      return json(401, { error: "نام کاربری یا رمز عبور نادرست است." });
    }

    const publicClient = createClient(url, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: sessionData, error: signInError } = await publicClient.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError || !sessionData.session) {
      if (/banned|user is banned/i.test(String(signInError?.message || ""))) {
        return json(403, { error: "این حساب مسدود شده است. برای ثبت اعتراض به صفحه بازبینی منتقل می‌شوی.", banned: true });
      }
      return json(401, { error: "نام کاربری یا رمز عبور نادرست است." });
    }

    return json(200, {
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      expires_at: sessionData.session.expires_at,
      token_type: sessionData.session.token_type,
      user: sessionData.user,
    });
  } catch (error) {
    console.error("username-login failure", error);
    return json(400, { error: "درخواست ورود قابل پردازش نیست." });
  }
});
