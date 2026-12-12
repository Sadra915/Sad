import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const launchAt = new Date("2026-12-12T22:00:00+03:30").getTime();
if (Date.now() < launchAt) {
  try {
    const config = window.OWJ_CONFIG ?? {};
    if (!config.supabaseUrl || !config.publishableKey) throw new Error("Missing backend configuration");
    const client = createClient(config.supabaseUrl, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData.session?.user) throw new Error("Owner session required");
    const { data: role, error: roleError } = await client.from("admin_users")
      .select("role").eq("user_id", sessionData.session.user.id).maybeSingle();
    if (roleError || role?.role !== "owner") throw new Error("Owner role required");
    document.documentElement.classList.remove("launch-pending");
  } catch {
    location.replace("./index.html");
  }
} else {
  document.documentElement.classList.remove("launch-pending");
}
