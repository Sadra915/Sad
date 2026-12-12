import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const form = document.querySelector("#loginForm");
const button = document.querySelector("#submitButton");
const statusBox = document.querySelector("#status");
const forgotButton = document.querySelector("#forgotButton");
const recoveryPanel = document.querySelector("#recoveryPanel");
const savePasswordButton = document.querySelector("#savePasswordButton");
const recoveryPassword = document.querySelector("#recoveryPassword");
const config = window.OWJ_CONFIG ?? {};
const PRIVATE_CALLBACK_URL = "https://sadra915.github.io/Sad/private-preview.html";
let client = null;
let recoveryMode = false;
let recoverySession = null;
function show(message, error = false) {
  if (!statusBox) return;
  statusBox.textContent = message;
  statusBox.classList.toggle("error", error);
}
function setBusy(busy) {
  button.disabled = busy;

  if (forgotButton) forgotButton.disabled = busy;

}
function getEmail() {
  return String(document.querySelector("#email")?.value || "").trim();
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
        if (!recoveryMode) verifyOwnerSession(session, "ورود مالک");
      }, 250);
    }
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      show("خواندن نشست قبلی ناموفق بود. دوباره تلاش کن.", true);
      return;
    }
    if (data.session && !hasAuthCallback() && !recoveryMode) {
      show("نشست قبلی پیدا شد؛ دسترسی مالک در حال بررسی است.");
      return verifyOwnerSession(data.session, "نشست مالک");
    }
    if (hasAuthCallback() && !recoveryMode) {
      show("در حال بررسی نشست امن…");
    }
  }).catch(error => {
    console.error("Private preview session check:", error);
    show("بررسی نشست انجام نشد. صفحه را یک بار تازه‌سازی کن.", true);
  });
}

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
