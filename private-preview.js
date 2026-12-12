import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const form = document.querySelector("#loginForm");
const button = document.querySelector("#submitButton");
const signupButton = document.querySelector("#signupButton");
const signupFields = document.querySelector("#signupFields");
const statusBox = document.querySelector("#status");
const forgotButton = document.querySelector("#forgotButton");
const recoveryPanel = document.querySelector("#recoveryPanel");
const savePasswordButton = document.querySelector("#savePasswordButton");
const recoveryPassword = document.querySelector("#recoveryPassword");
const config = window.OWJ_CONFIG ?? {};
let client = null;
let signupMode = false;
let recoveryMode = false;
let recoverySession = null;

function show(message, error = false) {
  statusBox.textContent = message;
  statusBox.classList.toggle("error", error);
}
function setBusy(busy) {
  button.disabled = busy;
  signupButton.disabled = busy;
  if (forgotButton) forgotButton.disabled = busy;
  button.textContent = busy ? "در حال بررسی…" : signupMode ? "ساخت حساب" : "ورود امن به نسخهٔ خصوصی";
}
function enterRecovery(session) {
  recoveryMode = true;
  recoverySession = session || recoverySession;
  recoveryPanel.hidden = false;
  form.hidden = true;
  show("لینک بازیابی تأیید شد. یک رمز جدید و قوی انتخاب کن.");
}
if (!config.supabaseUrl || !config.publishableKey) {
  show("اتصال به دیتابیس اوج برقرار نیست. تنظیمات عمومی را بررسی کنید.", true);
  button.disabled = true;
  signupButton.disabled = true;
  if (forgotButton) forgotButton.disabled = true;
} else {
  client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  client.auth.getSession().then(({data}) => {
    if (data.session) show("نشست قبلی پیدا شد؛ نقش مالک برای ورود بررسی می‌شود.");
  });
  client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") enterRecovery(session);
  });
}
signupButton.addEventListener("click", () => {
  signupMode = !signupMode;
  signupFields.hidden = !signupMode;
  button.textContent = signupMode ? "ساخت حساب" : "ورود امن به نسخهٔ خصوصی";
  signupButton.textContent = signupMode ? "بازگشت به ورود" : "ساخت حساب جدید";
  show(signupMode
    ? "پس از ساخت حساب، برای فعال‌شدن دسترسی خصوصی باید نقش مالک به‌صورت امن اختصاص داده شود."
    : "فقط حساب مالک می‌تواند وارد نسخهٔ خصوصی شود.");
});
forgotButton?.addEventListener("click", async () => {
  if (!client) return;
  const email = String(document.querySelector("#email").value || "").trim();
  if (!email) {
    show("ابتدا ایمیل حسابت را وارد کن.", true);
    document.querySelector("#email").focus();
    return;
  }
  forgotButton.disabled = true;
  forgotButton.textContent = "در حال ارسال…";
  try {
    const redirectTo = new URL("./private-preview.html", window.location.href).href;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    show("اگر این ایمیل در اوج ثبت شده باشد، لینک بازیابی برای آن ارسال می‌شود. صندوق ورودی و پوشهٔ Spam را بررسی کن.");
  } catch (error) {
    show(error?.message || "ارسال لینک بازیابی انجام نشد. کمی بعد دوباره تلاش کن.", true);
  } finally {
    forgotButton.disabled = false;
    forgotButton.textContent = "فراموشی رمز عبور؟ ارسال لینک بازیابی";
  }
});
savePasswordButton?.addEventListener("click", async () => {
  if (!client || !recoveryMode) return;
  const password = recoveryPassword.value;
  if (password.length < 8) {
    show("رمز جدید باید حداقل ۸ نویسه داشته باشد.", true);
    return;
  }
  savePasswordButton.disabled = true;
  savePasswordButton.textContent = "در حال ذخیره…";
  try {
    const { data, error } = await client.auth.updateUser({ password });
    if (error) throw error;
    const user = data.user || recoverySession?.user;
    if (!user) throw new Error("نشست بازیابی پیدا نشد؛ لینک ایمیل را دوباره باز کن.");
    const { data: role, error: roleError } = await client.from("admin_users")
      .select("role").eq("user_id", user.id).maybeSingle();
    if (roleError) throw roleError;
    if (role?.role !== "owner") {
      await client.auth.signOut();
      throw new Error("رمز تغییر کرد، اما این حساب نقش مالک ندارد؛ برای بررسی با پشتیبانی اوج تماس بگیر.");
    }
    show("رمز عبور با موفقیت تغییر کرد. در حال ورود به حساب مالک…");
    window.location.replace("./home.html");
  } catch (error) {
    show(error?.message || "تغییر رمز انجام نشد. لینک بازیابی ممکن است منقضی شده باشد.", true);
  } finally {
    savePasswordButton.disabled = false;
    savePasswordButton.textContent = "ذخیره رمز جدید و ورود";
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) return;
  setBusy(true);
  try {
    const values = new FormData(form);
    const email = String(values.get("email") ?? "").trim();
    const password = String(values.get("password") ?? "");
    if (signupMode) {
      const username = String(values.get("username") ?? "").trim();
      const displayName = String(values.get("displayName") ?? "").trim();
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) throw new Error("نام کاربری باید ۳ تا ۲۴ نویسه و فقط شامل حروف انگلیسی، عدد یا زیرخط باشد.");
      if (displayName.length < 2 || displayName.length > 40) throw new Error("نام نمایشی باید بین ۲ تا ۴۰ نویسه باشد.");
      if (password.length < 8) throw new Error("رمز عبور باید حداقل ۸ نویسه باشد.");
      const {data,error}=await client.auth.signUp({
        email,password,options:{data:{username,display_name:displayName}}
      });
      if(error) throw error;
      show(data.session
        ? "حساب ساخته شد. برای فعال‌کردن پیش‌نمایش خصوصی، حساب باید به نقش مالک ارتقا پیدا کند."
        : "درخواست ثبت‌نام ثبت شد. اگر تأیید ایمیل فعال باشد، ایمیل را تأیید کن؛ سپس برای فعال‌سازی نقش مالک خبر بده.");
      return;
    }
    const {data,error}=await client.auth.signInWithPassword({email,password});
    if(error) throw error;
    if(!data.user) throw new Error("حساب کاربری پیدا نشد.");
    const {data:role,error:roleError}=await client.from("admin_users")
      .select("role").eq("user_id",data.user.id).maybeSingle();
    if(roleError) throw roleError;
    if(role?.role!=="owner"){
      await client.auth.signOut();
      throw new Error("این حساب هنوز نقش مالک ندارد؛ ورود خصوصی رد شد.");
    }
    show("دسترسی مالک تأیید شد. در حال ورود به اوج…");
    window.location.replace("./home.html");
  } catch(error) {
    const message = String(error?.message || "");
    const wait = message.match(/after\s+(\d+)\s*seconds?/i);
    if (/security purposes|rate limit|too many requests/i.test(message)) {
      show(wait
        ? `برای امنیت حساب، درخواست ثبت‌نام موقتاً محدود شده است. لطفاً ${wait[1]} ثانیه صبر کن و فقط یک بار دوباره تلاش کن؛ این خطا به معنی خراب‌بودن حساب نیست.`
        : "برای امنیت حساب، درخواست‌ها موقتاً محدود شده‌اند. کمی صبر کن و فقط یک بار دوباره تلاش کن.", true);
    } else {
      show(message || "عملیات ناموفق بود. اطلاعات حساب را بررسی کن.", true);
    }
  } finally {
    setBusy(false);
  }
});
