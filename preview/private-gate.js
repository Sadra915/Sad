import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const config = window.OWJ_CONFIG ?? {};
const isGatePage = location.pathname.endsWith("/private-preview.html");
if (!isGatePage) {
  document.documentElement.classList.add("private-pending");
  const deny = () => location.replace("./private-preview.html");
  try {
    if (!config.supabaseUrl || !config.publishableKey) throw new Error("Preview backend is not configured");
    const client = createClient(config.supabaseUrl, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData.session?.user) throw new Error("Owner session required");
    const { data: role, error: roleError } = await client.from("admin_users")
      .select("role").eq("user_id", sessionData.session.user.id).maybeSingle();
    if (roleError || role?.role !== "owner") throw new Error("Owner role required");
    document.documentElement.classList.remove("private-pending");
  } catch {
    deny();
  }
}
