import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("OWJ_ALLOWED_ORIGIN") ?? Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json(401, { error: "ورود مدیر لازم است." });
    const url = Deno.env.get("SUPABASE_URL");
    const secret = Deno.env.get("SUPABASE_SECRET_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishable = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
      ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default
      : Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !secret || !publishable) return json(500, { error: "Server is not configured" });
    const callerClient = createClient(url, publishable, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: caller, error: authError } = await callerClient.auth.getUser();
    if (authError || !caller.user) return json(401, { error: "نشست مدیر معتبر نیست." });
    const admin = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: role, error: roleError } = await admin.from("admin_users").select("role").eq("user_id", caller.user.id).maybeSingle();
    if (roleError || !role || !["owner", "admin"].includes(role.role)) return json(403, { error: "فقط مدیران و مالک اصلی می‌توانند فهرست کامل کاربران را ببینند." });
    const body = await req.json().catch(() => ({}));
    const page = Math.max(1, Math.min(10000, Number.parseInt(String(body.page ?? "1"), 10) || 1));
    const perPage = 40;
    const { data: result, error: listError } = await admin.auth.admin.listUsers({ page, perPage });
    if (listError) throw listError;
    const authUsers = result.users ?? [];
    const ids = authUsers.map(user => user.id);
    const [profilesResult, restrictionsResult, staffResult] = await Promise.all([
      ids.length ? admin.from("profiles").select("id,username,display_name,reputation,created_at,blue_tick,premium_tick,active_user").in("id", ids) : Promise.resolve({data:[],error:null}),
      ids.length ? admin.from("user_restrictions").select("id,user_id,scope,reason,expires_at,created_at").in("user_id", ids).is("revoked_at", null).order("created_at", {ascending:false}) : Promise.resolve({data:[],error:null}),
      ids.length ? admin.from("admin_users").select("user_id,role").in("user_id", ids) : Promise.resolve({data:[],error:null}),
    ]);
    if (profilesResult.error) throw profilesResult.error;
    if (restrictionsResult.error) throw restrictionsResult.error;
    if (staffResult.error) throw staffResult.error;
    const profiles = new Map((profilesResult.data ?? []).map((row: any) => [row.id, row]));
    const restrictions = new Map<string, any[]>();
    for (const row of restrictionsResult.data ?? []) {
      if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) continue;
      const list = restrictions.get(row.user_id) ?? [];
      list.push(row);
      restrictions.set(row.user_id, list);
    }
    const staff = new Map((staffResult.data ?? []).map((row: any) => [row.user_id, row.role]));
    const users = authUsers.map(user => {
      const profile: any = profiles.get(user.id) ?? {};
      return {
        id: user.id,
        email: user.email ?? null,
        username: profile.username ?? null,
        display_name: profile.display_name ?? user.user_metadata?.display_name ?? "کاربر اوج",
        reputation: profile.reputation ?? 0,
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at,
        banned_until: user.banned_until ?? null,
        email_confirmed_at: user.email_confirmed_at ?? null,
        blue_tick: !!profile.blue_tick,
        premium_tick: !!profile.premium_tick,
        active_user: !!profile.active_user,
        staff_role: staff.get(user.id) ?? null,
        restrictions: restrictions.get(user.id) ?? [],
      };
    });
    return json(200, { users, page, per_page: perPage, has_more: authUsers.length === perPage });
  } catch (error) {
    console.error("admin-user-directory failure", error);
    return json(400, { error: "دریافت فهرست کاربران انجام نشد." });
  }
});