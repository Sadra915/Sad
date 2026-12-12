import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const form = document.querySelector("#loginForm");
const button = document.querySelector("#submitButton");
const signupForm = document.querySelector("#signupForm");
const signupButton = document.querySelector("#signupButton");
const toggleSignup = document.querySelector("#toggleSignup");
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
  show("اتصال دیتابیس اوج هنوز تنظیم نشده است. ورود و ثبت‌نام غیرفعال است.", true);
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
    window.location.replace("./private-hub.html");
  } catch (error) {
    show(error?.message || "ورود ناموفق بود. اطلاعات حساب را بررسی کن.", true);
  } finally {
    setBusy(false);
  }
});

toggleSignup?.addEventListener("click", () => {
  const opening = signupForm.hidden;
  signupForm.hidden = !opening;
  form.hidden = opening;
  toggleSignup.textContent = opening ? "بازگشت به ورود" : "حساب نداری؟ ساخت حساب جدید";
  show(opening
    ? "حساب بساز؛ دسترسی مالک پس از بررسی و ثبت نقش owner فعال می‌شود."
    : "برای ورود، اطلاعات حساب مالک را وارد کن.");
});

signupForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) return;
  signupButton.disabled = true;
  signupButton.textContent = "در حال ساخت حساب…";
  show("در حال ایجاد حساب و پروفایل اوج…");
  try {
    const values = Object.fromEntries(new FormData(signupForm));
    const username = String(values.username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new Error("نام کاربری باید ۳ تا ۲۴ نویسهٔ انگلیسی، عدد یا زیرخط باشد.");
    const { data, error } = await client.auth.signUp({
      email: String(values.email ?? "").trim(),
      password: String(values.password ?? ""),
      options: { data: { display_name: String(values.display_name ?? "").trim(), username } },
    });
    if (error) throw error;
    if (data.session) await client.auth.signOut();
    show("حساب ساخته شد. برای حفظ امنیت، هیچ حسابی خودکار مدیر نمی‌شود. نام کاربری «@" + username + "» را برای فعال‌سازی نقش مالک ارسال کن؛ بعد از آن لینک خصوصی باز می‌شود.");
    signupForm.reset();
  } catch (error) {
    show(error?.message || "ساخت حساب ناموفق بود.", true);
  } finally {
    signupButton.disabled = false;
    signupButton.textContent = "ساخت حساب اوج";
  }
});
