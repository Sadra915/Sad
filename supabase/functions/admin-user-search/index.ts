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
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json(401, { error: "ورود مدیر لازم است." });

    const url = Deno.env.get("SUPABASE_URL");
    const secretKey = Deno.env.get("SUPABASE_SECRET_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !secretKey || !publishableKey) return json(500, { error: "Server is not configured" });

    const callerClient = createClient(url, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: caller, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !caller.user) return json(401, { error: "نشست مدیر معتبر نیست." });

    const admin = createClient(url, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: role, error: roleError } = await admin.from("admin_users")
      .select("role").eq("user_id", caller.user.id).maybeSingle();
    if (roleError || !role || !["owner", "admin", "moderator", "support"].includes(role.role)) {
      return json(403, { error: "اجازهٔ جست‌وجوی کاربران را ندارید." });
    }

    const body = await req.json();
    const search = String(body.search ?? "").trim().slice(0, 60);
    if (search.length < 2) return json(200, { users: [] });

    const safeTerm = search.replace(/[%,()]/g, " ").trim();
    const matchedProfiles: Record<string, any>[] = [];
    if (safeTerm) {
      const { data, error } = await admin.from("profiles")
        .select("id,username,display_name,blue_tick,premium_tick,admin_tick,active_user,reputation,created_at")
        .or(`username.ilike.%${safeTerm}%,display_name.ilike.%${safeTerm}%`)
        .limit(25);
      if (error) throw error;
      matchedProfiles.push(...(data ?? []));
    }

    const matchesById = new Map(matchedProfiles.map(profile => [profile.id, profile]));
    const users: any[] = [];
    const lowerTerm = search.toLowerCase();
    for (let page = 1; page <= 5 && users.length < 25; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
      if (error) throw error;
      const batch = data.users ?? [];
      for (const user of batch) {
        const profile = matchesById.get(user.id);
        const email = String(user.email ?? "");
        const profileMatch = !!profile;
        const emailMatch = email.toLowerCase().includes(lowerTerm);
        if (!profileMatch && !emailMatch) continue;
        users.push({
          id: user.id,
          email,
          username: profile?.username ?? null,
          display_name: profile?.display_name ?? user.user_metadata?.display_name ?? "کاربر اوج",
          blue_tick: profile?.blue_tick ?? false,
          premium_tick: profile?.premium_tick ?? false,
          admin_tick: profile?.admin_tick ?? false,
          active_user: profile?.active_user ?? false,
          reputation: profile?.reputation ?? 0,
          created_at: user.created_at,
          last_sign_in_at: user.last_sign_in_at,
          banned_until: user.banned_until,
          email_confirmed_at: user.email_confirmed_at,
        });
        if (users.length >= 25) break;
      }
      if (batch.length < 100) break;
    }

    const unique = [...new Map(users.map(user => [user.id, user])).values()].slice(0, 25);
    return json(200, { users: unique });
  } catch (error) {
    console.error("admin-user-search failure", error);
    return json(400, { error: "جست‌وجوی کاربران انجام نشد." });
  }
});
