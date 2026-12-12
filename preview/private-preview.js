import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const form = document.querySelector("#loginForm");
const button = document.querySelector("#submitButton");
const statusBox = document.querySelector("#status");
const config = window.OWJ_CONFIG ?? {};
let client = null;

function show(message, error = false) {
  statusBox.textContent = message;
  statusBox.classList.toggle("error", error);
}
function setBusy(busy) {
  button.disabled = busy;
  button.textContent = busy ? "در حال بررسی دسترسی…" : "ورود امن به نسخهٔ آزمایشی";
}
if (!config.supabaseUrl || !config.publishableKey) {
  show("اتصال محیط آزمایشی هنوز تنظیم نشده است. تا زمان اتصال پروژهٔ staging، ورود غیرفعال می‌ماند.", true);
  button.disabled = true;
} else {
  client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  client.auth.getSession().then(({data}) => {
    if (data.session) show("نشست قبلی پیدا شد؛ برای ورود دوباره نقش مالک بررسی می‌شود.");
  });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) return;
  setBusy(true);
  show("در حال احراز هویت و بررسی نقش مالک…");
  try {
    const email = String(new FormData(form).get("email") ?? "").trim();
    const password = String(new FormData(form).get("password") ?? "");
    const {data, error} = await client.auth.signInWithPassword({email, password});
    if (error) throw error;
    if (!data.user) throw new Error("حساب کاربری پیدا نشد.");
    const {data: role, error: roleError} = await client
      .from("admin_users")
      .select("role")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (roleError) throw roleError;
    if (role?.role !== "owner") {
      await client.auth.signOut();
      throw new Error("این حساب دسترسی مالک ندارد؛ ورود به نسخهٔ خصوصی رد شد.");
    }
    show("دسترسی مالک تأیید شد. در حال ورود به محیط آزمایشی…");
    window.location.replace("./community.html?private=1");
  } catch (error) {
    show(error?.message || "ورود ناموفق بود. اطلاعات حساب را بررسی کن.", true);
  } finally {
    setBusy(false);
  }
});
