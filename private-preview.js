import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const form = document.querySelector("#loginForm");
const button = document.querySelector("#submitButton");
const signupButton = document.querySelector("#signupButton");
const signupFields = document.querySelector("#signupFields");
const statusBox = document.querySelector("#status");
const forgotButton = document.querySelector("#forgotButton");
const resendConfirmationButton = document.querySelector("#resendConfirmationButton");
const recoveryPanel = document.querySelector("#recoveryPanel");
const savePasswordButton = document.querySelector("#savePasswordButton");
const recoveryPassword = document.querySelector("#recoveryPassword");
const config = window.OWJ_CONFIG ?? {};
const PRIVATE_CALLBACK_URL = "https://sadra915.github.io/Sad/private-preview.html";
let client = null;
let signupMode = false;
let recoveryMode = false;
let recoverySession = null;
let confirmationCooldownUntil = 0;
let confirmationCooldownTimer = null;

function show(message, error = false) {
  if (!statusBox) return;
  statusBox.textContent = message;
  statusBox.classList.toggle("error", error);
}
function setBusy(busy) {
  button.disabled = busy;
  signupButton.disabled = busy;
  if (forgotButton) forgotButton.disabled = busy;
  if (resendConfirmationButton) resendConfirmationButton.disabled = busy || Date.now() < confirmationCooldownUntil;
}
function getEmail() {
  return String(document.querySelector("#email")?.value || "").trim();
}
function startConfirmationCooldown(seconds = 60) {
  confirmationCooldownUntil = Date.now() + Math.max(1, seconds) * 1000;
  if (confirmationCooldownTimer) clearInterval(confirmationCooldownTimer);
  const tick = () => {
    const remaining = Math.max(0, Math.ceil((confirmationCooldownUntil - Date.now()) / 1000));
    if (resendConfirmationButton) {
      resendConfirmationButton.disabled = remaining > 0;
      resendConfirmationButton.textContent = remaining > 0
        ? `ارسال مجدد ایمیل تأیید (${remaining} ثانیه)`
        : "ارسال مجدد ایمیل تأیید";
    }
    if (!remaining && confirmationCooldownTimer) {
      clearInterval(confirmationCooldownTimer);
      confirmationCooldownTimer = null;
    }
  };
  tick();
  confirmationCooldownTimer = setInterval(tick, 1000);
}
function hasAuthCallback() {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return query.has("code") || query.has("token_hash") ||
    hash.has("access_token") || hash.has("error") || hash.get("type") === "recovery" ||
    query.get("type") === "recovery";
}
function enterRecovery(session) {
  recoveryMode = true;
  recoverySession = session || recoverySession;
  recoveryPanel.hidden = false;
  form.hidden = true;
  if (resendConfirmationButton) resendConfirmationButton.hidden = true;
  show("لینک بازیابی تأیید شد. یک رمز جدید و قوی انتخاب کن.");
}
async function verifyOwnerSession(session, context = "ورود") {
  if (!client || !session?.user) throw new Error("نشست معتبر پیدا نشد؛ دوباره وارد شو.");
  setBusy(true);
  try {
    const { data: role, error: roleError } = await client.from("admin_users")
      .select("role").eq("user_id", session.user.id).maybeSingle();
    if (roleError) {
      show("نشست برقرار است، اما بررسی نقش مالک از دیتابیس ناموفق بود. اتصال را بررسی و دوباره تلاش کن.", true);
      return false;
    }
    if (role?.role !== "owner") {
      await client.auth.signOut();
      show("این حساب نقش مالک ندارد؛ ورود به نسخهٔ خصوصی رد شد.", true);
      return false;
    }
    show(context + " تأیید شد. در حال ورود به اوج…");
    window.location.replace("./home.html");
    return true;
  } finally {
    setBusy(false);
  }
}
function handleAuthError(error) {
  const message = String(error?.message || "");
  const wait = message.match(/after\s+(\d+)\s*seconds?/i);
  if (error?.code === "invalid_credentials" || error?.code === "email_not_confirmed") {
    if (resendConfirmationButton) resendConfirmationButton.hidden = false;
    show("ورود انجام نشد: رمز عبور نادرست است یا ایمیل هنوز تأیید نشده. اگر رمز را فراموش کرده‌ای، «فراموشی رمز عبور» را بزن؛ اگر ایمیل را تأیید نکرده‌ای، می‌توانی درخواست ارسال دوبارهٔ لینک تأیید بدهی.", true);
    return;
  }
  if (/security purposes|rate limit|too many requests|over_email_send_rate_limit/i.test(message)) {
    const cooldown = wait ? Number(wait[1]) + 2 : 60;
    startConfirmationCooldown(cooldown);
    show(wait
      ? "برای امنیت حساب، ارسال ایمیل محدود شده است. " + wait[1] + " ثانیه صبر کن و سپس فقط یک بار درخواست بده."
      : "سرویس ایمیل درخواست‌های اخیر را محدود کرده است. دکمهٔ ارسال دوباره موقتاً غیرفعال شد؛ چند دقیقه صبر کن و دوباره تلاش کن.", true);
    return;
  }
  show(message || "عملیات ناموفق بود. اطلاعات حساب و اتصال را بررسی کن.", true);
}

if (!config.supabaseUrl || !config.publishableKey) {
  show("اتصال به دیتابیس اوج برقرار نیست. تنظیمات عمومی را بررسی کنید.", true);
  setBusy(true);
} else {
  client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      enterRecovery(session);
    } else if (event === "SIGNED_IN" && hasAuthCallback()) {
      setTimeout(() => {
        if (!recoveryMode) verifyOwnerSession(session, "تأیید ایمیل");
      }, 250);
    }
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      show("خواندن نشست قبلی ناموفق بود. دوباره تلاش کن.", true);
      return;
    }
    if (data.session && !hasAuthCallback() && !recoveryMode) {
      show("نشست قبلی پیدا شد؛ نقش مالک در حال بررسی است.");
      return verifyOwnerSession(data.session, "نشست مالک");
    }
    if (hasAuthCallback() && !recoveryMode) {
      show("در حال تأیید لینک امن ایمیل…");
    }
  }).catch(error => {
    console.error("Private preview session check:", error);
    show("بررسی نشست انجام نشد. صفحه را یک بار تازه‌سازی کن.", true);
  });
}

signupButton.addEventListener("click", () => {
  signupMode = !signupMode;
  signupFields.hidden = !signupMode;
  button.textContent = signupMode ? "ساخت حساب" : "ورود امن به نسخهٔ خصوصی";
  signupButton.textContent = signupMode ? "بازگشت به ورود" : "ساخت حساب جدید";
  show(signupMode
    ? "پس از ساخت حساب، برای فعال‌شدن پیش‌نمایش خصوصی باید نقش مالک به‌صورت امن اختصاص داده شود."
    : "فقط حساب مالک می‌تواند وارد نسخهٔ خصوصی شود.");
});

forgotButton?.addEventListener("click", async () => {
  if (!client) return;
  const email = getEmail();
  if (!email) {
    show("ابتدا ایمیل حسابت را وارد کن.", true);
    document.querySelector("#email").focus();
    return;
  }
  forgotButton.disabled = true;
  forgotButton.textContent = "در حال ارسال…";
  try {
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: PRIVATE_CALLBACK_URL
    });
    if (error) throw error;
    show("درخواست بازیابی ثبت شد. صندوق ورودی و پوشهٔ Spam را بررسی کن و لینک را روی همین سایت باز کن.");
  } catch (error) {
    handleAuthError(error);
  } finally {
    forgotButton.disabled = false;
    forgotButton.textContent = "فراموشی رمز عبور؟ ارسال لینک بازیابی";
  }
});

resendConfirmationButton?.addEventListener("click", async () => {
  if (!client || Date.now() < confirmationCooldownUntil) return;
  const email = getEmail();
  if (!email) {
    show("ابتدا ایمیل حساب مالک را وارد کن.", true);
    document.querySelector("#email").focus();
    return;
  }
  resendConfirmationButton.disabled = true;
  resendConfirmationButton.textContent = "در حال ارسال…";
  try {
    const { error } = await client.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: PRIVATE_CALLBACK_URL }
    });
    if (error) throw error;
    startConfirmationCooldown(60);
    show("درخواست ارسال ایمیل تأیید پذیرفته شد. صندوق ورودی و Spam را بررسی کن؛ پس از باز کردن لینک، نقش مالک به‌صورت خودکار بررسی می‌شود.");
  } catch (error) {
    handleAuthError(error);
  } finally {
    resendConfirmationButton.disabled = false;
    resendConfirmationButton.textContent = "ارسال مجدد ایمیل تأیید";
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
      throw new Error("رمز تغییر کرد، اما این حساب نقش مالک ندارد؛ ورود خصوصی مجاز نیست.");
    }
    show("رمز عبور با موفقیت تغییر کرد. در حال ورود به حساب مالک…");
    window.location.replace("./home.html");
  } catch (error) {
    handleAuthError(error);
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
      if (password.length < 8) throw new Error("رمز عبور باید حداقل ۸ نویسه داشته باشد.");
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { username, display_name: displayName },
          emailRedirectTo: PRIVATE_CALLBACK_URL
        }
      });
      if (error) throw error;
      show(data.session
        ? "حساب ساخته شد. برای فعال‌کردن پیش‌نمایش خصوصی، نقش مالک باید جداگانه بررسی شود."
        : "ایمیل تأیید ارسال شد. صندوق ورودی و Spam را بررسی و لینک را باز کن؛ ساخت حساب به‌تنهایی دسترسی مالک نمی‌دهد.");
      return;
    }

    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data.user) throw new Error("حساب کاربری پیدا نشد.");
    await verifyOwnerSession(data.session, "دسترسی مالک");
  } catch (error) {
    console.error("Private preview sign-in:", error);
    handleAuthError(error);
  } finally {
    setBusy(false);
  }
});
