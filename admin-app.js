import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const CFG = window.OWJ_CONFIG ?? {};
let supabase = null;
let adminUser = null;
let adminRole = null;
let toastTimer = null;

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function notice(message, error = false) {
  let node = $("#adminToast");
  if (!node) {
    node = document.createElement("div");
    node.id = "adminToast";
    node.style.cssText = "position:fixed;bottom:22px;left:22px;z-index:9999;background:#24465b;color:#fff;padding:11px 15px;border-radius:12px;font:10px Vazirmatn,Tahoma;box-shadow:0 12px 30px #17324733;max-width:85vw";
    document.body.append(node);
  }
  node.style.background = error ? "#a9575b" : "#24465b";
  node.setAttribute("role", error ? "alert" : "status");
  node.setAttribute("aria-live", "polite");
  node.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), 6500);
}

function showModal(title, html) {
  let backdrop = $("#adminModal");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "adminModal";
    backdrop.style.cssText = "position:fixed;inset:0;z-index:9000;background:#16324655;backdrop-filter:blur(6px);display:grid;place-items:center;padding:16px";
    backdrop.innerHTML = '<section style="background:#fff;border-radius:20px;padding:22px;width:min(480px,100%);max-height:85vh;overflow:auto;position:relative"><button id="adminModalClose" style="position:absolute;left:12px;top:10px;border:0;border-radius:8px;background:#eff4f6;padding:6px 10px">×</button><p style="font:9px Vazirmatn;color:#8ba0ad">اوج · مدیریت</p><h2 id="adminModalTitle" style="font:700 18px Vazirmatn;margin:3px 0 15px"></h2><div id="adminModalBody"></div></section>';
    document.body.append(backdrop);
    backdrop.addEventListener("click", event => { if (event.target === backdrop) backdrop.remove(); });
    $("#adminModalClose", backdrop).addEventListener("click", () => backdrop.remove());
  }
  $("#adminModalTitle", backdrop).textContent = title;
  $("#adminModalBody", backdrop).innerHTML = html;
}
function closeModal() { $("#adminModal")?.remove(); }
function askAdminNote(title, message, initialValue = "", submitLabel = "ثبت") {
  return new Promise(resolve => {
    showModal(title, `<form id="adminNoteForm" style="display:grid;gap:12px;font:10px Vazirmatn">
      <p style="margin:0;color:#6f8796;line-height:1.9">${escapeHtml(message)}</p>
      <label style="display:grid;gap:7px">دلیل / یادداشت
        <textarea id="adminNoteText" name="reason" minlength="5" maxlength="1000" required rows="4" style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #dce7ec;border-radius:12px;font:11px Vazirmatn;resize:vertical">${escapeHtml(initialValue)}</textarea>
      </label>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="back" id="adminNoteCancel">انصراف</button><button type="submit" class="modal-submit" id="adminNoteSubmit" disabled>${escapeHtml(submitLabel)}</button></div>
    </form>`);
    const backdrop = $("#adminModal"), form = $("#adminNoteForm"), textarea = $("#adminNoteText"), submit = $("#adminNoteSubmit");
    let settled = false;
    const finish = value => { if (settled) return; settled = true; closeModal(); resolve(value); };
    const update = () => { submit.disabled = textarea.value.trim().length < 5; };
    textarea.addEventListener("input", update);
    form.addEventListener("submit", event => { event.preventDefault(); const value = textarea.value.trim(); if (value.length < 5) { notice("دلیل باید حداقل ۵ نویسه باشد.", true); return; } finish(value); });
    $("#adminNoteCancel", backdrop).onclick = () => finish(null);
    $("#adminModalClose", backdrop).onclick = () => finish(null);
    backdrop.onclick = event => { if (event.target === backdrop) finish(null); };
    update(); textarea.focus();
  });
}
function askAdminConfirm(title, message, confirmLabel = "تأیید") {
  return new Promise(resolve => {
    showModal(title, `<div style="display:grid;gap:14px;font:11px Vazirmatn"><p style="margin:0;line-height:2;color:#536d7c">${escapeHtml(message)}</p><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="back" id="adminConfirmCancel">انصراف</button><button type="button" class="reject" id="adminConfirmSubmit">${escapeHtml(confirmLabel)}</button></div></div>`);
    const backdrop = $("#adminModal");
    let settled = false;
    const finish = value => { if (settled) return; settled = true; closeModal(); resolve(value); };
    $("#adminConfirmCancel", backdrop).onclick = () => finish(false);
    $("#adminConfirmSubmit", backdrop).onclick = () => finish(true);
    $("#adminModalClose", backdrop).onclick = () => finish(false);
    backdrop.onclick = event => { if (event.target === backdrop) finish(false); };
  });
}

function ready() { return !!supabase; }
function roleCanManageAds() { return ["owner", "admin", "ads_manager"].includes(adminRole); }
function roleCanManageUsers() { return ["owner", "admin"].includes(adminRole); }
function roleCanModerate() { return ["owner", "admin", "moderator"].includes(adminRole); }
function requireRole(allowed) {
  if (!allowed.includes(adminRole)) {
    notice("سطح دسترسی لازم را نداری.", true);
    return false;
  }
  return true;
}

async function adminActionFailure(data, error, fallback) {
  let failure = data;
  if (error?.context instanceof Response) {
    try { failure = await error.context.clone().json(); } catch { failure = data; }
  }
  const detail = [
    failure?.stage ? "مرحله: " + failure.stage : "",
    failure?.code ? "کد: " + failure.code : "",
    failure?.detail || "",
  ].filter(Boolean).join(" · ");
  return (failure?.error || error?.message || fallback) + (detail ? " · " + detail : "");
}

async function ensureAdmin() {
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;
  if (!user) return false;
  const { data: row, error } = await supabase.from("admin_users")
    .select("role,display_title").eq("user_id", user.id).maybeSingle();
  if (error || !row?.role) {
    await supabase.auth.signOut();
    notice("این حساب دسترسی مدیریت اوج ندارد.", true);
    return false;
  }
  adminUser = user;
  adminRole = row.role;
  initSecurityCenter();
  $("#loginButton").textContent = "خروج از پنل";
  $("#loginButton").dataset.mode = "logout";
  $(".top h1").textContent = (row.display_title || "مدیر اوج") + " 👋";
  const warning = $(".warning");
  if (warning) warning.textContent = "ورود موفق · نقش: " + roleLabel(adminRole) + " · همهٔ اقدامات حساس سمت سرور ثبت می‌شوند.";
  return true;
}
function roleLabel(role) {
  return ({owner:"مالک اصلی",admin:"مدیر",moderator:"ناظر",support:"پشتیبانی",ads_manager:"مدیر تبلیغات"})[role] || role;
}

function installAdminControls() {
  const actions = $(".top-actions");
  if (actions && !$("#adminThemeToggle")) {
    const theme = document.createElement("button");
    theme.id = "adminThemeToggle";
    theme.className = "back";
    theme.type = "button";
    theme.textContent = localStorage.getItem("owj-admin-theme") === "dark" ? "☀ روشن" : "☾ تیره";
    document.body.classList.toggle("dark", localStorage.getItem("owj-admin-theme") === "dark");
    theme.addEventListener("click", () => {
      const dark = document.body.classList.toggle("dark");
      localStorage.setItem("owj-admin-theme", dark ? "dark" : "light");
      theme.textContent = dark ? "☀ روشن" : "☾ تیره";
    });
    actions.prepend(theme);
  }
  if (actions && !$("#loginButton")) {
    const button = document.createElement("button");
    button.id = "loginButton";
    button.className = "back";
    button.textContent = "ورود مدیر";
    actions.prepend(button);
    button.addEventListener("click", async () => {
      if (button.dataset.mode === "logout") {
        await supabase.auth.signOut();
        adminUser = null;
        adminRole = null;
        button.dataset.mode = "";
        button.textContent = "ورود مدیر";
        notice("از پنل خارج شدی.");
        location.reload();
        return;
      }
      openLogin();
    });
  }
}
function openLogin() {
  if (!ready()) return notice("URL و Publishable Key دیتابیس اوج هنوز تنظیم نشده است.", true);
  showModal("ورود امن مدیر", `
    <form id="adminLoginForm" style="display:grid;gap:10px;font:10px Vazirmatn">
      <label>ایمیل<input name="email" type="email" required autocomplete="username" style="display:block;width:100%;margin-top:5px;padding:10px;border:1px solid #e3edf1;border-radius:10px"></label>
      <label>رمز عبور<input name="password" type="password" required autocomplete="current-password" style="display:block;width:100%;margin-top:5px;padding:10px;border:1px solid #e3edf1;border-radius:10px"></label>
      <button style="border:0;border-radius:10px;padding:11px;background:#639fba;color:#fff">ورود و بررسی نقش</button>
      <small style="font-size:8px;color:#91a2ad;line-height:1.8">پس از ورود، نقش حساب از جدول admin_users بررسی می‌شود؛ حساب عادی به پنل دسترسی نخواهد داشت.</small>
    </form>`);
  $("#adminLoginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const { data: response, error } = await supabase.functions.invoke("username-login", {
      body: { identity: String(data.email).trim(), password: String(data.password) },
    });
    if (error || !response?.access_token || !response?.refresh_token) {
      return notice(response?.error || error?.message || "ورود مدیر ناموفق بود.", true);
    }
    const sessionResult = await supabase.auth.setSession({
      access_token: response.access_token,
      refresh_token: response.refresh_token,
    });
    if (sessionResult.error) return notice("ساخت نشست مدیر ناموفق بود.", true);
    const valid = await ensureAdmin();
    if (!valid) return;
    closeModal();
    initSecurityCenter();
    initBroadcastCenter();
    await loadDashboard();
    notice("ورود مدیر با موفقیت انجام شد.");
  });
}

async function count(table, filters = []) {
  let query = supabase.from(table).select("*", { count: "exact", head: true });
  for (const [method, column, value] of filters) query = query[method](column, value);
  const { count: total, error } = await query;
  if (error) {
    console.warn("Admin count failed:", table, error.message);
    return null;
  }
  return total ?? 0;
}
async function loadAiModerationQueue() {
  const allowed = ["owner", "admin", "moderator"].includes(adminRole);
  const nav = $("#aiModerationNav"), section = $("#aiModeration"), host = $("#aiModerationList");
  if (nav) nav.hidden = !allowed;
  if (section) section.hidden = !allowed;
  if (!allowed || !host) return;
  const { data, error } = await supabase.from("owj_ai_moderation_reports")
    .select("id,user_id,excerpt,matched_terms,strike_count,blocked_until,status,created_at")
    .order("created_at", { ascending: false }).limit(50);
  if (error) { host.innerHTML = '<p class="footnote">دریافت گزارش‌های دستیار ناموفق بود: ' + escapeHtml(error.message) + '</p>'; return; }
  if (!data?.length) { host.innerHTML = '<p class="footnote">هنوز گزارشی ثبت نشده است.</p>'; return; }
  host.innerHTML = data.map(item => `
    <article class="queue-item" style="display:flex;gap:12px;align-items:flex-start;padding:12px;border-bottom:1px solid #edf1f3">
      <div class="thumb text">🤖</div>
      <div class="queue-info" style="flex:1;min-width:0">
        <b>${Number(item.strike_count) >= 2 ? "دسترسی مسدودشده" : "اخطار اولیه"} · ${escapeHtml(item.user_id.slice(0,8))}</b>
        <p style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(item.excerpt)}</p>
        <small>واژه‌ها: ${escapeHtml((item.matched_terms || []).join("، "))} · ${escapeHtml(new Date(item.created_at).toLocaleString("fa-IR"))}</small>
        ${item.blocked_until ? `<small style="display:block">مسدود تا ${escapeHtml(new Date(item.blocked_until).toLocaleString("fa-IR"))}</small>` : ""}
      </div>
      ${item.status === "new" ? `<button class="back" data-ai-report-review="${escapeHtml(item.id)}">بررسی شد</button>` : '<span class="footnote">بررسی‌شده</span>'}
    </article>`).join("");
  $("[data-ai-report-review]").forEach(button => button.addEventListener("click", async () => {
    button.disabled = true;
    const { data: updated, error: updateError } = await supabase.from("owj_ai_moderation_reports")
      .update({ status: "reviewed", reviewed_by: adminUser.id, reviewed_at: new Date().toISOString() })
      .eq("id", button.dataset.aiReportReview).eq("status", "new").select("id").maybeSingle();
    if (updateError || !updated?.id) { notice("ثبت بررسی گزارش انجام نشد.", true); button.disabled = false; return; }
    notice("گزارش دستیار بررسی شد.");
    await loadAiModerationQueue();
  }));
}

async function loadAnnualAnalytics(){
 if(!adminUser||!["owner","admin"].includes(adminRole))return;
 let host=document.getElementById("owjAnnualAnalytics");
 if(!host){host=document.createElement("section");host.id="owjAnnualAnalytics";host.className="section panel";host.innerHTML='<div class="section-title"><h2>آمار سالانهٔ سایت و هوش مصنوعی</h2><small>از ابتدای سال جاری تا امروز</small></div><div id="owjAnnualAnalyticsBody" class="stats-grid"><p class="footnote">در حال دریافت آمار…</p></div>';$("#overview")?.append(host);}
 const body=document.getElementById("owjAnnualAnalyticsBody");if(!body)return;
 try{const {data:{session}}=await supabase.auth.getSession();const response=await fetch(CFG.supabaseUrl+"/functions/v1/owj-ai?action=admin_analytics",{headers:{apikey:CFG.publishableKey,Authorization:"Bearer "+session.access_token},cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"دریافت آمار ناموفق بود");
 const cards=[["بازدید صفحه‌ها",data.page_views],["نشست‌های یکتا",data.unique_sessions],["درخواست‌های هوش مصنوعی",data.ai?.requests],["توکن مصرف‌شده",data.ai?.tokens],["اجرای ابزارها",data.ai?.toolCalls],["پاسخ موفق",data.ai?.success]];
 body.innerHTML=cards.map(([label,value])=>'<div class="stat"><strong>'+Number(value||0).toLocaleString("fa-IR")+'</strong><small>'+label+'</small></div>').join("");
 }catch(error){body.textContent="آمار بارگذاری نشد: "+String(error.message||error);}
}

async function loadDashboard() {
  if (!adminUser) return;
  await loadAnnualAnalytics();
  const [users, posts, reports, requests, messages, ads] = await Promise.all([
    count("profiles"),
    count("posts", [["eq","status","approved"]]),
    count("content_reports", [["in","status",["new","in_review"]]]),
    count("account_requests", [["eq","status","pending"]]),
    count("chat_messages"),
    count("ad_campaigns", [["eq","status","approved"]]),
  ]);
  const numbers = [users, reports, requests, posts];
  $$(".stat strong").forEach((node, index) => {
    node.textContent = numbers[index] == null ? "—" : Number(numbers[index]).toLocaleString("fa-IR");
  });
  const statSmall = $$(".stat small");
  if (statSmall[0]) statSmall[0].textContent = "کاربران ثبت‌شده";
  if (statSmall[1]) statSmall[1].textContent = "گزارش‌های باز";
  if (statSmall[2]) statSmall[2].textContent = "درخواست‌های در انتظار";
  if (statSmall[3]) statSmall[3].textContent = "پست‌های منتشرشده";
  const extra = document.getElementById("adminExtraStats");
  if (extra) extra.innerHTML = `
    <div class="ad-row"><span>پیام‌های ثبت‌شده</span><b>${messages == null ? "—" : messages.toLocaleString("fa-IR")}</b></div>
    <div class="ad-row"><span>کمپین‌های فعال</span><b>${ads == null ? "—" : ads.toLocaleString("fa-IR")}</b></div>`;
  const sections=await Promise.allSettled([loadReportQueue(),loadRequests(),loadCampaigns(),loadModerationHistory(),loadPendingPosts(),loadModeratedPostsHistory(),loadWeatherVerificationQueue(),loadVerifiedWeatherPosts(),loadWeatherAlertsAdmin(),loadAiModerationQueue()]);
  const failures=sections.filter(result=>result.status==="rejected");
  if(failures.length)notice(failures.length+" بخش پنل کامل بارگذاری نشد؛ جزئیات خطا را در کنسول بررسی کن.",true);
}

function injectUserManagement() {
  if ($("#adminUserPanel")) return;
  const section = document.createElement("section");
  section.id = "adminUserPanel";
  section.className = "section panel";
  section.innerHTML = `
    <div class="section-title"><h2>جست‌وجو و مدیریت کاربران</h2><small>نام کاربری، نام نمایشی یا ایمیل</small></div>
    <form id="adminUserSearchForm" style="display:flex;gap:8px;margin-bottom:12px">
      <input id="adminUserSearch" minlength="2" placeholder="جست‌وجوی کاربر…" style="flex:1;min-width:0;border:1px solid #e4edf1;border-radius:10px;padding:10px;font:10px Vazirmatn">
      <button class="back">جست‌وجو</button>
    </form>
    <div id="adminUserResults" class="table-wrap"><p class="footnote">برای شروع، یک نام یا ایمیل وارد کن.</p></div>`;
  $("#users")?.insertAdjacentElement("afterend", section);
  $("#adminUserSearchForm").addEventListener("submit", searchUsers);
}
async function searchUsers(event) {
  event.preventDefault();
  if (!requireRole(["owner","admin","moderator","support"])) return;
  const term = $("#adminUserSearch").value.trim();
  if (term.length < 2) return notice("حداقل دو نویسه وارد کن.", true);
  $("#adminUserResults").innerHTML = '<p class="footnote">در حال جست‌وجو…</p>';
  const { data, error } = await supabase.functions.invoke("admin-user-search", { body: { search: term } });
  if (error || !data?.users) {
    $("#adminUserResults").innerHTML = '<p class="footnote">جست‌وجو ناموفق بود. تابع سروری جست‌وجوی مدیر باید فعال باشد.</p>';
    return;
  }
  if (!data.users.length) {
    $("#adminUserResults").innerHTML = '<p class="footnote">کاربری پیدا نشد.</p>';
    return;
  }
  $("#adminUserResults").innerHTML = `
    <table><thead><tr><th>کاربر</th><th>ایمیل</th><th>وضعیت</th><th>اعتبار</th><th>اقدامات</th></tr></thead>
    <tbody>${data.users.map(user => `
      <tr data-user-row="${escapeHtml(user.id)}">
        <td><div class="person"><span class="person-avatar">${escapeHtml((user.display_name || "ا").slice(0,1))}</span><span>${escapeHtml(user.display_name)}<small style="display:block;color:#a0afb7">@${escapeHtml(user.username || "—")}</small></span></div></td>
        <td>${escapeHtml(user.email || "—")}</td>
        <td>${user.banned_until ? '<span style="color:#bb7774">مسدود</span>' : '<span class="status">فعال</span>'}</td>
        <td>${Number(user.reputation || 0).toLocaleString("fa-IR")}</td>
        <td><button class="back" data-user-actions="${escapeHtml(user.id)}" data-user-name="${escapeHtml(user.display_name)}">مدیریت</button></td>
      </tr>`).join("")}</tbody></table>`;
  $$("[data-user-actions]").forEach(button => button.addEventListener("click", () =>
    openUserActions(button.dataset.userActions, button.dataset.userName)));
}
async function openUserActions(userId, displayName) {
  if (!requireRole(["owner","admin"])) return;
  showModal("مدیریت " + displayName, `
    <form id="userActionForm" style="display:grid;gap:10px;font:10px Vazirmatn">
      <label>اقدام<select name="action" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px">
        <option value="warn">اخطار</option><option value="restrict_post">محدودیت انتشار</option><option value="restrict_comment">محدودیت دیدگاه</option><option value="restrict_chat">محدودیت چت</option><option value="restrict_social">محدودیت تعامل اجتماعی</option><option value="suspend">تعلیق موقت حساب</option><option value="ban">بن حساب (دائمی یا مدت‌دار)</option><option value="restore">رفع تمام محدودیت‌ها و بن</option><option value="grant_blue_tick">اعطای تیک آبی</option><option value="revoke_blue_tick">لغو تیک آبی</option><option value="grant_premium">اعطای پرمیوم</option><option value="revoke_premium">لغو پرمیوم</option><option value="grant_active_user">اعطای نشان کاربر فعال</option><option value="revoke_active_user">لغو نشان کاربر فعال</option><option value="grant_ai_tokens">هدیه توکن هوش مصنوعی</option>
      </select></label>
      <label>مدت اقدام<select name="duration_unit" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"><option value="hours">ساعت</option><option value="days" selected>روز</option><option value="weeks">هفته</option><option value="months">ماه (۳۰ روز)</option></select></label>
      <label>مقدار مدت<input type="number" min="1" max="365" name="duration_value" placeholder="خالی = دائمی (برای بن/پرمیوم)" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"></label><label>تعداد توکن هدیه (فقط برای هدیهٔ توکن)<input type="number" min="1" max="100000" name="ai_tokens" placeholder="مثلاً ۵۰۰۰" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"></label>
      <small style="color:#8da0ab;line-height:1.8">برای تعلیق، مدت الزامی است. بن و پرمیوم می‌توانند دائمی باشند یا در زمان تعیین‌شده منقضی شوند. تعامل اجتماعی شامل پسندیدن، دنبال‌کردن و رأی‌دادن است.</small>
      <label>دلیل اقدام (اجباری)<textarea name="reason" minlength="5" maxlength="1000" required style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"></textarea></label>
      <button class="modal-submit">ثبت اقدام و تاریخچه</button>
    </form>`);
  const badgeHost = document.createElement("section");
  badgeHost.id = "adminBadgeHost";
  badgeHost.style.cssText = "border-top:1px solid #e8eff2;margin-top:14px;padding-top:12px";
  badgeHost.innerHTML = '<b style="font:700 11px Vazirmatn">اعطای نشان اختصاصی</b><p class="footnote">در حال دریافت فهرست نشان‌ها…</p>';
  $("#adminModalBody").append(badgeHost);
  const [badgeResult, ownedBadgeResult] = await Promise.all([
    supabase.from("badges").select("id,title,icon,active").order("title"),
    supabase.from("user_badges").select("badge_id").eq("user_id", userId),
  ]);
  if (badgeHost.isConnected) {
    if (badgeResult.error || ownedBadgeResult.error) {
      const problem = badgeResult.error?.message || ownedBadgeResult.error?.message || "خطای نامشخص";
      badgeHost.innerHTML = '<p class="footnote" style="color:#b65d62">فهرست نشان‌ها بارگذاری نشد: ' + escapeHtml(problem) + '</p>';
    } else if (!(badgeResult.data || []).length) {
      badgeHost.innerHTML = '<p class="footnote">هنوز هیچ نشانی در فهرست نشان‌های اوج تعریف نشده است.</p>';
    } else {
      const owned = new Set((ownedBadgeResult.data || []).map(item => item.badge_id));
      badgeHost.innerHTML = `
        <form id="adminBadgeForm" style="display:grid;gap:8px;margin-top:9px;font:10px Vazirmatn">
          <label>نشان<select name="badge_id" required style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px">
            ${(badgeResult.data || []).map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.icon || "✦")} ${escapeHtml(item.title)} ${owned.has(item.id) ? "· اعطا شده" : ""}${item.active ? "" : " · غیرفعال"}</option>`).join("")}
          </select></label>
          <label>عملیات<select name="badge_action" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"><option value="grant_badge">اعطای نشان</option><option value="revoke_badge">لغو نشان</option></select></label>
          <label>دلیل ثبت<textarea name="badge_reason" required minlength="5" maxlength="1000" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"></textarea></label>
          <button class="modal-submit" type="submit">ثبت نشان</button>
        </form>`;
      $("#adminBadgeForm")?.addEventListener("submit", async event => {
        event.preventDefault();
        if (!requireRole(["owner","admin"])) return;
        const form = Object.fromEntries(new FormData(event.currentTarget));
        const submit = event.currentTarget.querySelector('button[type="submit"]');
        if (submit) { submit.disabled = true; submit.textContent = "در حال ثبت…"; }
        const { data, error } = await supabase.functions.invoke("admin-user-action", {
          body: { target_user_id: userId, target_type: "user", action: form.badge_action, badge_id: form.badge_id, reason: String(form.badge_reason).trim() },
        });
        let failure = data;
        if (!failure && error?.context instanceof Response) {
          try { failure = await error.context.clone().json(); } catch { failure = null; }
        }
        const { data: verifyRows, error: verifyError } = await supabase.from("user_badges").select("badge_id").eq("user_id", userId).eq("badge_id", form.badge_id);
        const isGranted = (verifyRows || []).length > 0;
        const expected = typeof data?.badge_verified === "boolean"
          ? data.badge_verified === (form.badge_action === "grant_badge")
          : (form.badge_action === "grant_badge" ? isGranted : !isGranted);
        if (!expected) {
          if (submit) { submit.disabled = false; submit.textContent = "ثبت نشان"; }
          const detail = [
            failure?.stage ? "مرحله: " + failure.stage : "",
            failure?.code ? "کد: " + failure.code : "",
            failure?.detail || verifyError?.message || "",
          ].filter(Boolean).join(" · ");
          return notice((failure?.error || error?.message || "تغییر نشان در پایگاه داده تأیید نشد.") + (detail ? " · " + detail : ""), true);
        }
        notice((form.badge_action === "grant_badge" ? "نشان در حساب کاربر ثبت شد." : "نشان از حساب کاربر برداشته شد.") + (data?.audit_warning ? " (ثبت تاریخچه مدیریتی با هشدار مواجه شد.)" : ""));
        await openUserActions(userId, displayName);
      });
    }
  }
  const restrictionHost = document.createElement("div");
  restrictionHost.id = "userRestrictionStatus";
  restrictionHost.className = "footnote";
  restrictionHost.textContent = "در حال دریافت محدودیت‌های فعال…";
  $("#adminModalBody").prepend(restrictionHost);
  const { data: activeRestrictions, error: restrictionError } = await supabase.from("user_restrictions")
    .select("id,scope,reason,expires_at,created_at").eq("user_id", userId)
    .is("revoked_at", null).order("created_at", { ascending: false }).limit(12);
  if (restrictionHost.isConnected) {
    const labels = {account:"بن کامل حساب",post:"محدودیت انتشار",comment:"محدودیت دیدگاه",chat:"محدودیت گفتگو",social:"محدودیت تعامل اجتماعی",advertising:"محدودیت تبلیغات"};
    restrictionHost.innerHTML = restrictionError
      ? "وضعیت محدودیت‌ها قابل دریافت نیست."
      : (activeRestrictions ?? []).filter(item => !item.expires_at || new Date(item.expires_at) > new Date()).map(item =>
        `<div style="padding:8px;margin:5px 0;border-radius:9px;background:#fff3e8;color:#946d48"><b>${escapeHtml(labels[item.scope] || item.scope)}</b> · ${item.expires_at ? "تا " + escapeHtml(new Date(item.expires_at).toLocaleString("fa-IR")) : "بدون تاریخ پایان"}<small style="display:block">${escapeHtml(item.reason)}</small></div>`
      ).join("") || "محدودیت فعالی برای این حساب ثبت نشده است.";
  }
  $("#userActionForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form=event.currentTarget,submit=form.querySelector('button[type="submit"]');
    const formData = Object.fromEntries(new FormData(form));
    const durationValue = Number(formData.duration_value || 0);
    const durationFactor = ({hours:1,days:24,weeks:168,months:720})[formData.duration_unit] || 1;
    const durationHours = durationValue > 0 ? durationValue * durationFactor : 0;
    if (durationHours > 8760) return notice("حداکثر مدت قابل تنظیم ۳۶۵ روز است.", true);
    if (formData.action === "suspend" && durationHours <= 0) return notice("برای تعلیق موقت، مقدار مدت را وارد کن.", true);
    if (formData.action === "grant_ai_tokens" && (!Number.isInteger(Number(formData.ai_tokens)) || Number(formData.ai_tokens) < 1 || Number(formData.ai_tokens) > 100000)) return notice("تعداد توکن هدیه باید بین ۱ تا ۱۰۰٬۰۰۰ باشد.", true);
    if (userId === adminUser?.id && !["grant_badge", "revoke_badge"].includes(formData.action)) return notice("این عملیات روی حساب خود مدیر مجاز نیست؛ یک کاربر دیگر را انتخاب کن.", true);
    if(submit){submit.disabled=true;submit.textContent="در حال اجرای عملیات…";}
    try{
      const { data, error } = await supabase.functions.invoke("admin-user-action", {body:{target_user_id:userId,target_type:"user",action:formData.action,duration_hours:durationHours,tokens:Number(formData.ai_tokens||0),reason:String(formData.reason).trim()}});
      if (error || !data?.success) throw new Error(await adminActionFailure(data,error,"اقدام مدیریتی انجام نشد."));
      if(["ban","suspend","restore","restrict_post","restrict_comment","restrict_chat","restrict_social"].includes(formData.action)){
        const {data:rows,error:verifyError}=await supabase.from("user_restrictions").select("id,scope,expires_at").eq("user_id",userId).is("revoked_at",null);
        if(verifyError)throw verifyError;
        const active=(rows||[]).filter(row=>!row.expires_at||new Date(row.expires_at)>new Date());
        if(formData.action==="restore"&&active.length)throw new Error("رفع محدودیت تأیید نشد؛ هنوز محدودیت فعالی وجود دارد.");
        if(formData.action!=="restore"&&!active.some(row=>row.scope==="account"||row.scope===({restrict_post:"post",restrict_comment:"comment",restrict_chat:"chat",restrict_social:"social"}[formData.action])))throw new Error("اقدام در پاسخ سرور موفق بود اما محدودیت در دیتابیس پیدا نشد.");
      }
      closeModal();notice(data.audit_warning?"عملیات انجام شد؛ ثبت تاریخچه مدیریتی با هشدار مواجه شد.":"عملیات مدیریتی با موفقیت ثبت و بررسی شد.");
      await loadDashboard();const searchForm=$("#adminUserSearchForm");if(searchForm)await searchUsers({preventDefault(){},currentTarget:searchForm});
    }catch(error){notice(error.message,true);}
    finally{if(submit?.isConnected){submit.disabled=false;submit.textContent="ثبت اقدام و تاریخچه";}}
  });
}

async function loadReportQueue() {
  if (!adminUser) return;
  const { data, error } = await supabase.from("content_reports")
    .select("id,tracking_code,reporter_id,target_type,target_id,reported_user_id,reason,details,status,created_at")
    .in("status", ["new","in_review"]).order("created_at", { ascending: false }).limit(50);
  if (error) {
    $("#queue").innerHTML = '<p class="footnote">گزارش‌ها بارگذاری نشدند. بررسی دسترسی دیتابیس اوج لازم است.</p>';
    return;
  }
  if (!data?.length) {
    $("#queue").innerHTML = '<p class="footnote">گزارش باز و رسیدگی‌نشده‌ای وجود ندارد.</p>';
    return;
  }
  $("#queue").innerHTML = data.map(report => `
    <article class="queue-item" data-report-id="${escapeHtml(report.id)}">
      <div class="thumb text">⚑</div>
      <div class="queue-info"><b>${escapeHtml(report.target_type)} · ${escapeHtml(report.reason)}</b><p>${escapeHtml(report.details || "بدون توضیح تکمیلی")}</p><small>${escapeHtml(report.tracking_code)} · ${escapeHtml(new Date(report.created_at).toLocaleString("fa-IR"))} · ${escapeHtml(report.status)}</small></div>
      <div class="actions"><button class="approve" data-hide-report="${escapeHtml(report.id)}" data-target-type="${escapeHtml(report.target_type)}" data-target-id="${escapeHtml(report.target_id)}" data-reported-user="${escapeHtml(report.reported_user_id || "")}">مخفی‌سازی</button>${["post","comment","story","chat_message","direct_message","advertisement"].includes(report.target_type) ? `<button class="reject" data-remove-report="${escapeHtml(report.id)}" data-target-type="${escapeHtml(report.target_type)}" data-target-id="${escapeHtml(report.target_id)}" data-reported-user="${escapeHtml(report.reported_user_id || "")}">حذف محتوا</button>` : ""}<button class="report" data-resolve-report="${escapeHtml(report.id)}">بستن</button></div>
    </article>`).join("");
  $$("[data-hide-report]").forEach(button => button.addEventListener("click", () =>
    moderateReportedContent(button.dataset.hideReport, button.dataset.targetType, button.dataset.targetId, button.dataset.reportedUser)));
  $$("[data-resolve-report]").forEach(button => button.addEventListener("click", () => resolveReport(button.dataset.resolveReport, "resolved")));
  $$("[data-remove-report]").forEach(button => button.addEventListener("click", () => removeReportedContent(button.dataset.removeReport, button.dataset.targetType, button.dataset.targetId, button.dataset.reportedUser)));
}
async function moderateReportedContent(reportId, targetType, targetId, targetUserId) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const reason = await askAdminNote("مخفی‌سازی محتوای گزارش‌شده", "محتوا از دید کاربران خارج می‌شود. برای ثبت سابقه، دلیل را بنویس.", "", "مخفی‌سازی محتوا");
  if (!reason) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: {
      target_user_id: targetUserId || null,
      target_type: targetType,
      target_id: targetId,
      action: "hide_content",
      reason: reason.trim(),
    },
  });
  if (error || !data?.success) return notice(await adminActionFailure(data, error, "مخفی‌سازی انجام نشد."), true);
  await resolveReport(reportId, "resolved", "محتوا پس از بررسی مخفی شد.");
}
async function removeReportedContent(reportId, targetType, targetId, targetUserId) {
  if (!requireRole(["owner","admin"])) return;
  const reason = await askAdminNote("حذف محتوای گزارش‌شده", "این محتوا از دسترس کاربران خارج و به‌صورت حذف‌شده علامت‌گذاری می‌شود. برای ثبت سابقه، دلیل حذف را بنویس.", "", "حذف محتوا و بستن گزارش");
  if (!reason) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: { target_user_id: targetUserId || null, target_type: targetType, target_id: targetId, action: "remove_content", reason: reason.trim() },
  });
  if (error || !data?.success) return notice(await adminActionFailure(data, error, "حذف محتوا انجام نشد."), true);
  await resolveReport(reportId, "resolved", "محتوا پس از بررسی مدیر حذف شد: " + reason.trim());
}
async function resolveReport(reportId, reportStatus, reason = "گزارش بررسی شد.") {
  if (!requireRole(["owner","admin","moderator"])) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: {
      action: "resolve_report",
      report_id: reportId,
      report_status: reportStatus,
      reason,
      target_type: "user",
    },
  });
  if (error || !data?.success) return notice(await adminActionFailure(data, error, "بستن گزارش ناموفق بود."), true);
  notice("گزارش به‌روزرسانی شد.");
  await loadReportQueue();
  await loadDashboard();
}

async function loadRequests() {
  if (!adminUser) return;
  const { data, error } = await supabase.from("account_requests")
    .select("id,user_id,request_type,reason,status,created_at")
    .eq("status", "pending").order("created_at", { ascending: false }).limit(40);
  if (error) {
    $("#requests").insertAdjacentHTML("beforeend", '<p class="footnote">درخواست‌ها در دسترس نیستند.</p>');
    return;
  }
  const panel = $("#requestQueue");
  if (!panel) return;
  if (!data?.length) {
    panel.innerHTML = '<p class="footnote">درخواست در انتظاری وجود ندارد.</p>';
    return;
  }
  const ids = [...new Set(data.map(item => item.user_id))];
  const { data: profiles } = await supabase.from("profiles").select("id,display_name,username").in("id", ids);
  const map = new Map((profiles ?? []).map(item => [item.id, item]));
  panel.innerHTML = data.map(item => {
    const user = map.get(item.user_id);
    return `
      <article class="queue-item">
        <div class="thumb">✦</div>
        <div class="queue-info"><b>${escapeHtml(requestLabel(item.request_type))} · ${escapeHtml(user?.display_name || "کاربر اوج")}</b><p>${escapeHtml(item.reason)}</p><small>@${escapeHtml(user?.username || "—")} · ${escapeHtml(new Date(item.created_at).toLocaleString("fa-IR"))}</small></div>
        <div class="actions"><button class="approve" data-approve-request="${escapeHtml(item.id)}" data-user-id="${escapeHtml(item.user_id)}" data-type="${escapeHtml(item.request_type)}">تأیید</button><button class="reject" data-reject-request="${escapeHtml(item.id)}">رد</button></div>
      </article>`;
  }).join("");
  $$("[data-approve-request]").forEach(button => button.addEventListener("click", () =>
    reviewRequest(button.dataset.approveRequest, button.dataset.userId, button.dataset.type, "approved")));
  $$("[data-reject-request]").forEach(button => button.addEventListener("click", () =>
    reviewRequest(button.dataset.rejectRequest, null, null, "rejected")));
}
function requestLabel(type) {
  return ({blue_tick:"تیک آبی",premium:"عضویت پرمیوم",active_user:"کاربر فعال",admin_review:"بررسی مدیریتی"})[type] || type;
}
async function reviewRequest(requestId, userId, type, status) {
  if (!requireRole(["owner","admin"])) return;
  if (status === "approved" && userId) {
    const action = ({blue_tick:"grant_blue_tick",premium:"grant_premium",active_user:"grant_active_user"})[type];
    if (action) {
      const reason = "اعطای دسترسی پس از تأیید درخواست کاربر.";
      const { data, error } = await supabase.functions.invoke("admin-user-action", {
        body: { target_user_id: userId, target_type: "user", action, reason },
      });
      if (error || !data?.success) return notice(await adminActionFailure(data, error, "اعطای نشان انجام نشد."), true);
    }
  }
  const { error } = await supabase.from("account_requests").update({
    status,
    admin_note: status === "approved" ? "درخواست توسط مدیر تأیید شد." : "درخواست توسط مدیر رد شد.",
    reviewed_by: adminUser.id,
    reviewed_at: new Date().toISOString(),
  }).eq("id", requestId);
  if (error) return notice(error.message, true);
  notice(status === "approved" ? "درخواست تأیید شد." : "درخواست رد شد.");
  await loadRequests();
  await loadDashboard();
}

async function loadGrowthMetrics() {
  let panel = $("#growthMetrics");
  const campaignPanel = $("#campaignList");
  if (!campaignPanel || !adminUser) return;
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "growthMetrics";
    panel.className = "section panel";
    panel.style.cssText = "margin:0 0 15px;padding:14px;border:1px solid #e6edf1;border-radius:16px;background:#fff";
    panel.innerHTML = '<div class="section-title"><h2>ورود و رشد کاربران · ۷ روز اخیر</h2><small>آمار از زمان فعال شدن سنجش بازدید؛ بدون IP و اطلاعات تماس</small></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px"><div><b data-growth="views">—</b><small>بازدید صفحه</small></div><div><b data-growth="visitors">—</b><small>نشست یکتا</small></div><div><b data-growth="signups">—</b><small>ثبت‌نام موفق</small></div><div><b data-growth="posts">—</b><small>اولین پست‌ها</small></div></div><p data-growth-sources class="footnote" style="margin:10px 0 0">در حال دریافت آمار…</p>';
    campaignPanel.insertAdjacentElement("beforebegin", panel);
  }
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data, error } = await supabase.from("site_events")
    .select("session_id,event_type,utm_source,created_at")
    .gte("created_at", since).limit(5000);
  if (error) {
    $("[data-growth-sources]", panel).textContent = "آمار بازدید در دسترس نیست: " + error.message;
    return;
  }
  const events = data ?? [];
  const pageViews = events.filter(item => item.event_type === "page_view");
  const sessions = new Set(pageViews.map(item => item.session_id));
  const signups = events.filter(item => item.event_type === "signup_completed").length;
  const posts = events.filter(item => item.event_type === "post_published").length;
  $('[data-growth="views"]', panel).textContent = pageViews.length.toLocaleString("fa-IR");
  $('[data-growth="visitors"]', panel).textContent = sessions.size.toLocaleString("fa-IR");
  $('[data-growth="signups"]', panel).textContent = signups.toLocaleString("fa-IR");
  $('[data-growth="posts"]', panel).textContent = posts.toLocaleString("fa-IR");
  const sources = new Map();
  for (const event of pageViews) {
    const source = event.utm_source || "مستقیم / بدون برچسب";
    sources.set(source, (sources.get(source) ?? 0) + 1);
  }
  const top = [...sources.entries()].sort((a,b) => b[1] - a[1]).slice(0,4)
    .map(([source,count]) => escapeHtml(source) + ": " + count.toLocaleString("fa-IR")).join(" · ");
  $("[data-growth-sources]", panel).textContent = top
    ? "منابع ورودی: " + top
    : "هنوز بازدید ثبت‌شده‌ای برای این بازه ثبت نشده است.";
}

async function loadCampaigns() {
  const panel = $("#campaignList");
  if (!panel || !adminUser) return;
  await loadGrowthMetrics();
  const { data, error } = await supabase.from("ad_campaigns")
    .select("id,title,body,creative_path,destination_url,placement,status,target_city,starts_at,ends_at,daily_impression_cap,total_budget,premium_excluded,created_at")
    .order("created_at", { ascending: false }).limit(30);
  if (error) {
    panel.innerHTML = '<p class="footnote">دسترسی تبلیغات محدود است یا داده‌ای موجود نیست.</p>';
    return;
  }
  const campaignIds = (data || []).map(item => item.id);
  const eventResult = campaignIds.length ? await supabase.from("ad_events").select("campaign_id,event_type").in("campaign_id", campaignIds) : { data: [], error: null };
  const eventCounts = new Map();
  (eventResult.data || []).forEach(event => {
    const current = eventCounts.get(event.campaign_id) || { impressions: 0, clicks: 0 };
    if (event.event_type === "impression") current.impressions++;
    if (event.event_type === "click") current.clicks++;
    eventCounts.set(event.campaign_id, current);
  });
  const campaignRows = await Promise.all((data ?? []).map(async campaign => ({
    ...campaign,
    creativeUrl: campaign.creative_path
      ? (await supabase.storage.from("owj-media").createSignedUrl(campaign.creative_path, 900)).data?.signedUrl ?? ""
      : "",
  })));
  panel.innerHTML = campaignRows.map(campaign => {
    const metrics = eventCounts.get(campaign.id) || { impressions: 0, clicks: 0 };
    const ctr = metrics.impressions ? (metrics.clicks / metrics.impressions * 100).toFixed(1) : "0.0";
    const expired = !!(campaign.ends_at && new Date(campaign.ends_at) <= new Date());
    const needsFeedActivation = campaign.status !== "approved" || expired;
    return `
    <div class="ad-row"><span style="display:flex;align-items:flex-start;gap:10px">${campaign.creativeUrl ? `<img src="${escapeHtml(campaign.creativeUrl)}" alt="" style="width:76px;height:60px;object-fit:cover;border-radius:10px;flex-shrink:0">` : `<span style="width:76px;height:60px;border-radius:10px;display:grid;place-items:center;background:#edf4f7;color:#7194a6;flex-shrink:0">بدون عکس</span>`}<span><b>${escapeHtml(campaign.title)}</b><small style="display:block;color:#9aaab4">${escapeHtml(campaign.placement)} · ${escapeHtml(campaign.target_city)} · ${escapeHtml(campaign.status)}${expired ? " · پایان‌یافته" : ""}<br>نمایش: ${metrics.impressions.toLocaleString("fa-IR")} · کلیک: ${metrics.clicks.toLocaleString("fa-IR")} · CTR: ${ctr}%<br>سقف روزانه: ${campaign.daily_impression_cap ?? "—"} · بودجه ثبت‌شده: ${campaign.total_budget ?? "—"} · ${campaign.premium_excluded ? "بدون نمایش به پرمیوم" : "نمایش برای همه"}</small></span></span><span><button class="back" data-toggle-ad="${escapeHtml(campaign.id)}" data-state="${escapeHtml(campaign.status)}" data-repair="${needsFeedActivation ? "true" : "false"}" data-expired="${expired ? "true" : "false"}">${needsFeedActivation ? (expired ? "تمدید و فعال‌سازی" : "فعال‌سازی") : "توقف"}</button></span></div>`;
  }).join("") || '<p class="footnote">کمپینی ثبت نشده است.</p>';
  $$("[data-toggle-ad]").forEach(button => button.addEventListener("click", async () => {
    if (!requireRole(["owner","admin","ads_manager"])) return;
    const repair = button.dataset.repair === "true";
    const patch = repair
      ? { status: "approved", ...(button.dataset.expired === "true" ? { starts_at: new Date().toISOString(), ends_at: null } : {}), reviewed_by: adminUser.id, reviewed_at: new Date().toISOString(), review_note: "فعال‌سازی از پنل تبلیغات؛ جایگاه، شهر هدف و تنظیمات کمپین حفظ شدند." }
      : { status: "paused", reviewed_by: adminUser.id, reviewed_at: new Date().toISOString(), review_note: "توقف از پنل مدیریت." };
    const { error: updateError } = await supabase.from("ad_campaigns")
      .update(patch)
      .eq("id", button.dataset.toggleAd);
    if (updateError) return notice(updateError.message, true);
    notice("وضعیت کمپین تغییر کرد.");
    await loadCampaigns();
  }));
}
async function compressAdImage(file) {
  if (!(file instanceof File) || !["image/jpeg","image/png","image/webp"].includes(file.type)) {
    throw new Error("برای تبلیغ فقط تصویر JPG، PNG یا WebP انتخاب کن.");
  }
  if (file.size > 15 * 1024 * 1024) throw new Error("حجم تصویر تبلیغ نباید بیشتر از ۱۵ مگابایت باشد.");
  if (typeof createImageBitmap !== "function") return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("امکان آماده‌سازی تصویر وجود ندارد.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.84));
    if (!blob) throw new Error("بهینه‌سازی تصویر ناموفق بود.");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", {
      type: "image/webp", lastModified: Date.now(),
    });
  } finally {
    bitmap.close?.();
  }
}

async function uploadAdCreative(file) {
  const optimized = await compressAdImage(file);
  const body = new FormData();
  body.set("folder", "ads");
  body.set("file", optimized, optimized.name);
  const { data, error } = await supabase.functions.invoke("owj-media-upload", { body });
  if (error || !data?.path || data.type !== "image") {
    let detail = data?.error || error?.message || "آپلود تصویر تبلیغ ناموفق بود.";
    if (error?.context instanceof Response) {
      try { detail = (await error.context.clone().json())?.error || detail; } catch { /* use fallback */ }
    }
    throw new Error(detail);
  }
  return data.path;
}

function openNewCampaign() {
  if (!requireRole(["owner","admin","ads_manager"])) return;
  const markup =
    '<form id="newCampaignForm" style="display:grid;gap:9px;font:10px Vazirmatn">' +
    '<label>عنوان<input name="title" required minlength="3" maxlength="120" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>' +
    '<label>متن تبلیغ<textarea name="body" maxlength="500" placeholder="توضیح کوتاه و روشن" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></textarea></label>' +
    '<label>تصویر تبلیغ (اختیاری · JPG/PNG/WebP)<input name="creative_image" type="file" accept="image/jpeg,image/png,image/webp" style="display:block;width:100%;padding:8px;border:1px dashed #b9ccd6;border-radius:10px"></label>' +
    '<div id="adCreativePreview" style="display:none"><img alt="پیش‌نمایش تصویر تبلیغ" style="display:block;max-width:100%;max-height:180px;object-fit:contain;border-radius:12px"></div>' +
    '<label>پیوند مقصد<input name="destination_url" type="url" placeholder="https://..." style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>' +
    '<label>جایگاه نمایش<select name="placement" required style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px">' +
    '<option value="home_banner">بنر بالای صفحهٔ اصلی</option><option value="feed_inline">بین پست‌های فید</option><option value="weather_panel">پنل هواشناسی</option><option value="explore_featured">بخش ویژهٔ اکسپلور</option></select></label>' +
    '<label>محدوده نمایش<select name="target_city" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"><option value="همه شهرها">همه شهرها</option><option value="بیرجند">فقط بیرجند</option></select></label>' +
    '<label>بودجه کل کمپین<input name="total_budget" type="number" min="0" step="1000" placeholder="اختیاری · صرفاً اطلاعاتی" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>' +
    '<label style="display:flex;align-items:center;gap:8px"><input name="premium_excluded" type="checkbox"> عدم نمایش به کاربران پرمیوم</label>' +
    '<label>شروع<input name="starts_at" type="datetime-local" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>' +
    '<label>پایان<input name="ends_at" type="datetime-local" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>' +
    '<label>سقف نمایش روزانه<input name="daily_impression_cap" type="number" min="1" placeholder="بدون سقف" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>' +
    '<small class="footnote">بودجه در این نسخه فقط ثبت می‌شود و پرداخت خودکار انجام نمی‌دهد.</small>' +
    '<button class="modal-submit" type="submit">ثبت و انتشار کمپین</button></form>';
  showModal("ایجاد کمپین تبلیغاتی", markup);
  const formEl = $("#newCampaignForm");
  const imageInput = $('input[name="creative_image"]', formEl);
  let previewUrl = null;
  imageInput.addEventListener("change", () => {
    const file = imageInput.files?.[0];
    const preview = $("#adCreativePreview", formEl);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = file ? URL.createObjectURL(file) : null;
    preview.hidden = !file;
    preview.style.display = file ? "block" : "none";
    $("img", preview).src = previewUrl || "";
  });
  formEl.addEventListener("submit", async event => {
    event.preventDefault();
    if (!requireRole(["owner","admin","ads_manager"])) return;
    const button = $('button[type="submit"]', formEl);
    button.disabled = true;
    button.textContent = "در حال ذخیره کمپین…";
    let creativePath = null;
    try {
      const values = Object.fromEntries(new FormData(formEl));
      const destination = String(values.destination_url || "").trim();
      if (destination) {
        const url = new URL(destination);
        if (!["https:","http:"].includes(url.protocol)) throw new Error("پیوند مقصد باید با https یا http شروع شود.");
      }
      if (values.starts_at && values.ends_at && new Date(values.ends_at) <= new Date(values.starts_at)) {
        throw new Error("زمان پایان باید بعد از زمان شروع باشد.");
      }
      const file = imageInput.files?.[0];
      if (file) {
        button.textContent = "در حال آپلود تصویر امن…";
        creativePath = await uploadAdCreative(file);
      }
      button.textContent = "در حال ثبت کمپین…";
      const { error: insertError } = await supabase.from("ad_campaigns").insert({
        advertiser_id: adminUser.id,
        title: String(values.title).trim(),
        body: String(values.body || "").trim(),
        creative_path: creativePath,
        destination_url: destination || null,
        placement: values.placement,
        target_city: values.target_city || "همه شهرها",
        status: "approved",
        starts_at: values.starts_at ? new Date(values.starts_at).toISOString() : new Date().toISOString(),
        ends_at: values.ends_at ? new Date(values.ends_at).toISOString() : null,
        daily_impression_cap: values.daily_impression_cap ? Number(values.daily_impression_cap) : null,
        total_budget: values.total_budget ? Number(values.total_budget) : null,
        premium_excluded: values.premium_excluded === "on",
        reviewed_by: adminUser.id,
        reviewed_at: new Date().toISOString(),
        review_note: "ایجاد و تأیید توسط مدیر.",
      });
      if (insertError) {
        if (creativePath) await supabase.storage.from("owj-media").remove([creativePath]);
        throw new Error(insertError.message);
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      closeModal();
      notice("کمپین با جایگاه انتخاب‌شده ثبت و فعال شد.");
      await loadCampaigns();
      await loadDashboard();
    } catch (error) {
      button.disabled = false;
      button.textContent = "ثبت و انتشار کمپین";
      notice(error.message || "ثبت کمپین ناموفق بود.", true);
    }
  });
}

async function loadPendingPosts() {
  const panel=$("#pendingPostsList");if(!panel||!adminUser)return;
  if(!requireRole(["owner","admin","moderator"])){panel.textContent="برای بررسی پست‌ها دسترسی ناظر یا مدیر لازم است.";return;}
  panel.innerHTML='<p class="footnote">در حال دریافت پست‌های در انتظار…</p>';
  const {data,error}=await supabase.from("posts").select("id,author_id,title,body,kind,city,created_at").eq("status","pending").is("deleted_at",null).order("created_at",{ascending:true}).limit(50);
  if(error){panel.textContent="صف پست‌ها بارگذاری نشد: "+error.message;return;}
  if(!data?.length){panel.innerHTML='<p class="footnote">هیچ پستی در انتظار تأیید نیست.</p>';return;}
  panel.innerHTML=data.map(post=>`
    <article class="queue-item" data-pending-post="${escapeHtml(post.id)}">
      <div class="thumb text">▧</div>
      <div class="queue-info"><b>${escapeHtml(post.title||"پست بدون عنوان")}</b><p>${escapeHtml(post.body||"بدون توضیحات")}</p><small>${escapeHtml(post.kind)} · ${escapeHtml(post.city||"—")} · ${escapeHtml(new Date(post.created_at).toLocaleString("fa-IR"))} · <span class="warning">در انتظار تأیید</span></small></div>
      <div class="actions"><button class="approve" data-moderate-post="${escapeHtml(post.id)}" data-post-action="approve_post">تأیید و انتشار</button><button class="reject" data-moderate-post="${escapeHtml(post.id)}" data-post-action="reject_post">رد پست</button></div>
    </article>`).join("");
  $$("[data-moderate-post]",panel).forEach(button=>button.addEventListener("click",()=>moderatePendingPost(button.dataset.moderatePost,button.dataset.postAction,button)));
}
async function moderatePendingPost(postId,action,button){
  if(!requireRole(["owner","admin","moderator"]))return;
  const approve=action==="approve_post";
  const reason=await askAdminNote(approve?"تأیید و انتشار پست":"رد پست",approve?"پس از بررسی، دلیل تأیید و انتشار را ثبت کن.":"دلیل رد پست برای سابقه مدیریتی ثبت می‌شود.",approve?"پست بررسی و تأیید شد.":"محتوا با معیارهای انتشار مطابقت نداشت.",approve?"تأیید و انتشار":"رد پست");
  if(!reason)return;
  const oldText=button?.textContent;if(button){button.disabled=true;button.textContent="در حال ثبت…";}
  try{
    const {data,error}=await supabase.functions.invoke("admin-user-action",{body:{target_user_id:null,target_type:"post",target_id:postId,action,reason:reason.trim()}});
    if(error||!data?.success)throw new Error(await adminActionFailure(data,error,"بررسی پست انجام نشد."));
    const {data:post,error:verifyError}=await supabase.from("posts").select("status,moderated_at").eq("id",postId).maybeSingle();
    if(verifyError)throw verifyError;const expected=approve?"approved":"rejected";
    if(post?.status!==expected||!post.moderated_at)throw new Error("وضعیت نهایی پست در دیتابیس تأیید نشد.");
    notice(approve?"پست تأیید و منتشر شد؛ وضعیت آن در دیتابیس تأیید شد.":"پست رد شد و وضعیت آن ثبت شد.");
    await Promise.all([loadPendingPosts(),loadModeratedPostsHistory(),loadModerationHistory(),loadDashboard()]);
  }catch(error){notice(error.message,true);}
  finally{if(button?.isConnected){button.disabled=false;button.textContent=oldText||"ثبت";}}
}
async function loadModeratedPostsHistory(){
  const panel=$("#moderatedPostsList");if(!panel||!adminUser)return;
  const {data,error}=await supabase.from("posts").select("id,title,status,moderation_note,moderated_at").not("moderated_at","is",null).order("moderated_at",{ascending:false}).limit(20);
  if(error){panel.textContent="تاریخچه تأیید پست‌ها بارگذاری نشد: "+error.message;return;}
  const labels={approved:"تأیید شده",rejected:"رد شده",hidden:"مخفی شده"};
  panel.innerHTML=(data||[]).map(post=>`<article class="queue-item"><div class="thumb text">${post.status==="approved"?"✓":"×"}</div><div class="queue-info"><b>${escapeHtml(post.title||"پست بدون عنوان")}</b><p>${escapeHtml(post.moderation_note||"بدون یادداشت مدیر")}</p><small>وضعیت: <b style="color:${post.status==="approved"?"#438d6b":"#b65d62"}">${escapeHtml(labels[post.status]||post.status)}</b> · ${escapeHtml(new Date(post.moderated_at).toLocaleString("fa-IR"))}</small></div></article>`).join("")||'<p class="footnote">هنوز پستی در این بخش بررسی و تعیین‌تکلیف نشده است.</p>';
}
async function loadVerifiedWeatherPosts(){
  const panel=$("#verifiedWeatherList");if(!panel||!adminUser)return;
  const {data,error}=await supabase.from("posts").select("id,title,kind,city,weather_verified_at").eq("weather_verified",true).is("deleted_at",null).order("weather_verified_at",{ascending:false}).limit(20);
  if(error){panel.textContent="سوابق تأییدشده بارگذاری نشد: "+error.message;return;}
  panel.innerHTML=(data||[]).map(post=>`<article class="queue-item"><div class="thumb text">✓</div><div class="queue-info"><b>${escapeHtml(post.title||"گزارش هواشناسی")}</b><p>${escapeHtml(post.kind)} · ${escapeHtml(post.city||"—")}</p><small>وضعیت: <b style="color:#438d6b">تأیید شده</b> · ${escapeHtml(post.weather_verified_at?new Date(post.weather_verified_at).toLocaleString("fa-IR"):"—")}</small></div></article>`).join("")||'<p class="footnote">هنوز گزارش هواشناسی تأییدشده‌ای وجود ندارد.</p>';
}
async function loadWeatherVerificationQueue() {
  const panel = $("#weatherVerificationList");
  if (!panel || !adminUser) return;
  if (!requireRole(["owner","admin","moderator"])) {
    panel.innerHTML = '<p class="footnote">برای اعتبارسنجی گزارش‌ها دسترسی ناظر یا مدیر لازم است.</p>';
    return;
  }
  const [postsResult, observationsResult] = await Promise.all([
    supabase.from("posts")
      .select("id,author_id,title,body,kind,city,location_label,media_path,media_type,created_at")
      .eq("status", "approved").eq("city", "بیرجند").eq("weather_verified", false)
      .in("kind", ["rain","dust","snow","storm"]).is("deleted_at", null)
      .order("created_at", { ascending: false }).limit(25),
    supabase.from("weather_observations")
      .select("id,reporter_id,observation_type,description,city,neighborhood,observed_at,media_path,created_at")
      .eq("status", "pending").eq("city", "بیرجند")
      .order("created_at", { ascending: false }).limit(25),
  ]);
  if (postsResult.error || observationsResult.error) {
    panel.innerHTML = '<p class="footnote">صف اعتبارسنجی بارگذاری نشد.</p>';
    return;
  }
  const postRows = await Promise.all((postsResult.data ?? []).map(async post => {
    let media = "";
    if (post.media_path) {
      const { data: signed } = await supabase.storage.from("owj-media").createSignedUrl(post.media_path, 900);
      media = signed?.signedUrl || "";
    }
    const label = ({rain:"بارش",dust:"گردوغبار",snow:"برف",storm:"باد و طوفان"})[post.kind] || post.kind;
    return `
      <article class="queue-item">
        <div class="thumb">${media ? `<img src="${escapeHtml(media)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:12px">` : "☁"}</div>
        <div class="queue-info"><b>${escapeHtml(label)} · ${escapeHtml(post.title)}</b><p>${escapeHtml(post.body || "بدون توضیحات")}</p><small>${escapeHtml(post.location_label || "بیرجند")} · ${escapeHtml(new Date(post.created_at).toLocaleString("fa-IR"))}</small></div>
        <div class="actions"><button class="approve" data-verify-weather="${escapeHtml(post.id)}" data-author-id="${escapeHtml(post.author_id)}">تأیید اعتبار هواشناسی</button></div>
      </article>`;
  }));
  const observationRows = await Promise.all((observationsResult.data ?? []).map(async item => {
    let media = "";
    if (item.media_path) {
      const { data: signed } = await supabase.storage.from("owj-media").createSignedUrl(item.media_path, 900);
      media = signed?.signedUrl || "";
    }
    const label = ({rain:"بارش",snow:"برف",dust:"گردوغبار",wind:"باد",fog:"مه",heat:"گرما",cold:"سرما",storm:"توفان",hail:"تگرگ",other:"سایر"})[item.observation_type] || item.observation_type;
    return `
      <article class="queue-item">
        <div class="thumb">${media ? `<img src="${escapeHtml(media)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:12px">` : "🌦️"}</div>
        <div class="queue-info"><b>گزارش مردمی · ${escapeHtml(label)}</b><p>${escapeHtml(item.description)}</p><small>${escapeHtml(item.neighborhood || item.city)} · ${escapeHtml(new Date(item.observed_at).toLocaleString("fa-IR"))}</small></div>
        <div class="actions"><button class="approve" data-review-observation="${escapeHtml(item.id)}" data-review-action="verify_weather_observation">تأیید</button><button class="back" data-review-observation="${escapeHtml(item.id)}" data-review-action="reject_weather_observation">رد گزارش</button></div>
      </article>`;
  }));
  const rows = [...observationRows, ...postRows];
  panel.innerHTML = rows.join("") || '<p class="footnote">گزارش هواشناسیِ جدیدی برای اعتبارسنجی وجود ندارد.</p>';
  $$("[data-verify-weather]", panel).forEach(button => button.addEventListener("click", () =>
    verifyWeatherPost(button.dataset.verifyWeather, button.dataset.authorId, button)));
  $$("[data-review-observation]", panel).forEach(button => button.addEventListener("click", () =>
    reviewWeatherObservation(button.dataset.reviewObservation, button.dataset.reviewAction)));
}
async function reviewWeatherObservation(observationId, action) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const approved = action === "verify_weather_observation";
  const reason = await askAdminNote(approved ? "تأیید گزارش هواشناسی" : "رد گزارش هواشناسی", approved
    ? "پس از بررسی محتوا و شواهد، دلیل تأیید را ثبت کن." : "دلیل رد گزارش را برای سابقهٔ مدیریتی ثبت کن.", approved
    ? "گزارش از نظر محتوای هواشناسی بررسی شد." : "گزارش شواهد کافی برای تأیید ندارد.", approved ? "تأیید گزارش" : "رد گزارش");
  if (!reason) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: {
      target_user_id: null,
      target_type: "weather_observation",
      target_id: observationId,
      action,
      reason: reason.trim(),
    },
  });
  if (error || !data?.success) return notice(await adminActionFailure(data, error, "بررسی گزارش انجام نشد."), true);
  notice(approved ? "گزارش مردمی تأیید شد." : "گزارش مردمی رد شد.");
  await loadWeatherVerificationQueue();
  await loadModerationHistory();
}
async function verifyWeatherPost(postId, authorId, button) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const reason = await askAdminNote("تأیید اعتبار هواشناسی", "گزارش را بررسی کن و دلیل تأیید را برای سابقهٔ مدیریتی ثبت کن.", "گزارش از نظر محتوای هواشناسی بررسی شد.", "تأیید گزارش");
  if (!reason) return;
  const oldText=button?.textContent;if(button){button.disabled=true;button.textContent="در حال تأیید…";}
  try{
    const {data,error}=await supabase.functions.invoke("admin-user-action",{body:{target_user_id:authorId,target_type:"post",target_id:postId,action:"verify_weather_post",reason:reason.trim()}});
    if(error||!data?.success)throw new Error(await adminActionFailure(data,error,"تأیید گزارش انجام نشد."));
    const {data:verified,error:verifyError}=await supabase.from("posts").select("weather_verified").eq("id",postId).maybeSingle();
    if(verifyError)throw verifyError;if(!verified?.weather_verified)throw new Error("وضعیت تأیید هواشناسی در دیتابیس ثبت نشده است.");
    notice(data.audit_warning?"اعتبار هواشناسی تأیید شد؛ ثبت تاریخچه هشدار دارد.":"اعتبار هواشناسی تأیید و وضعیت آن ثبت شد.");
    await Promise.all([loadWeatherVerificationQueue(),loadVerifiedWeatherPosts(),loadModerationHistory()]);
  }catch(error){notice(error.message,true);}
  finally{if(button?.isConnected){button.disabled=false;button.textContent=oldText||"تأیید اعتبار هواشناسی";}}
}

async function loadModerationHistory() {
  const panel = $("#moderationHistory");
  if (!panel || !adminUser) return;
  const { data, error } = await supabase.from("moderation_actions")
    .select("id,actor_id,target_user_id,target_type,target_id,action,reason,created_at")
    .order("created_at", { ascending: false }).limit(12);
  if (error) {
    panel.innerHTML = '<p class="footnote">سوابق مدیریتی در دسترس نیستند.</p>';
    return;
  }
  panel.innerHTML = (data ?? []).map(item => `
    <div class="activity-row"><span class="activity-dot">✓</span><p>${escapeHtml(item.action)} · ${escapeHtml(item.reason)}<small>${escapeHtml(new Date(item.created_at).toLocaleString("fa-IR"))}</small></p></div>`).join("") || '<p class="footnote">هنوز اقدامی ثبت نشده است.</p>';
}

async function loadWeatherAlertsAdmin() {
  const panel = $("#weatherAlertsAdminList");
  if (!panel || !adminUser) return;
  if (!requireRole(["owner","admin","moderator"])) {
    panel.innerHTML = '<p class="footnote">برای مدیریت هشدارها دسترسی ناظر یا مدیر لازم است.</p>';
    return;
  }
  const { data, error } = await supabase.from("weather_alerts")
    .select("id,title,severity,alert_type,neighborhood,starts_at,ends_at,status")
    .order("created_at", { ascending: false }).limit(25);
  if (error) {
    panel.innerHTML = '<p class="footnote">هشدارهای هواشناسی بارگذاری نشدند.</p>';
    return;
  }
  const labels = {info:"اطلاعیه",watch:"پایش",warning:"هشدار",emergency:"اضطراری"};
  panel.innerHTML = (data ?? []).map(item => `
    <article class="queue-item">
      <div class="thumb text">☁</div>
      <div class="queue-info"><b>${escapeHtml(item.title)}</b><p>${escapeHtml(labels[item.severity] || item.severity)} · ${escapeHtml(item.alert_type)} · ${escapeHtml(item.neighborhood || "بیرجند")}</p><small>${escapeHtml(item.status)} · ${escapeHtml(new Date(item.starts_at).toLocaleString("fa-IR"))}</small></div>
      <div class="actions">${item.status === "published" ? `<button class="reject" data-cancel-weather-alert="${escapeHtml(item.id)}">لغو انتشار</button>` : '<span class="footnote">بسته شده</span>'}<button class="reject" data-delete-weather-alert="${escapeHtml(item.id)}" style="background:#fff0ed;color:#a9575b">حذف دائمی</button></div>
    </article>`).join("") || '<p class="footnote">هنوز هشداری ثبت نشده است.</p>';
  $$("[data-cancel-weather-alert]", panel).forEach(button => button.addEventListener("click", () => cancelWeatherAlert(button.dataset.cancelWeatherAlert, button)));
  $$("[data-delete-weather-alert]", panel).forEach(button => button.addEventListener("click", () => deleteWeatherAlert(button.dataset.deleteWeatherAlert, button)));
}
async function cancelWeatherAlert(alertId, button) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const confirmed = await askAdminConfirm("لغو هشدار هواشناسی", "این هشدار از دید عموم خارج می‌شود و وضعیت آن به «لغو‌شده» تغییر می‌کند؛ سابقه حذف نمی‌شود.", "لغو انتشار");
  if (!confirmed) return;
  const oldText=button?.textContent;if(button){button.disabled=true;button.textContent="در حال لغو…";}
  try {
    const { error } = await supabase.from("weather_alerts").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", alertId);
    if (error) throw error;
    const { data: row, error: verifyError } = await supabase.from("weather_alerts").select("status").eq("id",alertId).maybeSingle();
    if(verifyError)throw verifyError;if(row?.status!=="cancelled")throw new Error("وضعیت لغو هشدار در دیتابیس تأیید نشد.");
    notice("هشدار لغو و وضعیت آن تأیید شد.");await loadWeatherAlertsAdmin();
  } catch(error){notice("لغو هشدار ناموفق بود: "+error.message,true);}
  finally{if(button?.isConnected){button.disabled=false;button.textContent=oldText||"لغو انتشار";}}
}
async function deleteWeatherAlert(alertId, button) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const reason=await askAdminNote("حذف دائمی هشدار", "این هشدار برای همیشه از فهرست و خروجی عمومی حذف می‌شود و قابل بازگشت نیست؛ دلیل حذف را ثبت کن.", "حذف دائمی هشدار", "حذف دائمی");
  if(!reason)return;
  const oldText=button?.textContent;if(button){button.disabled=true;button.textContent="در حال حذف…";}
  try{
    const {data,error}=await supabase.functions.invoke("admin-user-action",{body:{target_user_id:null,target_type:"weather_alert",target_id:alertId,action:"delete_weather_alert",reason:reason.trim()}});
    if(error||!data?.success)throw new Error(await adminActionFailure(data,error,"حذف هشدار انجام نشد."));
    const {data:remaining,error:verifyError}=await supabase.from("weather_alerts").select("id").eq("id",alertId).maybeSingle();
    if(verifyError)throw verifyError;if(remaining)throw new Error("هشدار هنوز در دیتابیس وجود دارد؛ حذف تأیید نشد.");
    notice(data.audit_warning?"هشدار حذف شد؛ ثبت تاریخچه مدیریتی با هشدار مواجه شد.":"هشدار برای همیشه حذف شد و نتیجه تأیید شد.");
    await Promise.all([loadWeatherAlertsAdmin(),loadModerationHistory()]);
  }catch(error){notice(error.message,true);}
  finally{if(button?.isConnected){button.disabled=false;button.textContent=oldText||"حذف دائمی";}}
}
function openNewWeatherAlert() {
  if (!requireRole(["owner","admin","moderator"])) return;
  showModal("انتشار هشدار هواشناسی", `
    <form id="newWeatherAlertForm" style="display:grid;gap:9px;font:10px Vazirmatn">
      <label>عنوان هشدار<input name="title" required minlength="5" maxlength="140" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <label>متن هشدار<textarea name="body" required minlength="10" maxlength="3000" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></textarea></label>
      <label>نوع هشدار<select name="alert_type" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"><option value="rain">بارش</option><option value="snow">برف</option><option value="dust">گردوغبار</option><option value="wind">باد شدید</option><option value="heat">گرما</option><option value="cold">سرما</option><option value="storm">طوفان</option><option value="flood">سیلاب</option><option value="road">وضعیت جاده</option><option value="general">عمومی</option></select></label>
      <label>شدت<select name="severity" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"><option value="info">اطلاعیه</option><option value="watch">پایش</option><option value="warning">هشدار</option><option value="emergency">اضطراری</option></select></label>
      <label>محله (اختیاری)<input name="neighborhood" maxlength="80" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <label>پایان اعتبار (اختیاری)<input name="ends_at" type="datetime-local" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <button class="modal-submit">انتشار هشدار</button>
    </form>`);
  $("#newWeatherAlertForm").addEventListener("submit", async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const endsAt = values.ends_at ? new Date(values.ends_at).toISOString() : null;
    if (endsAt && new Date(endsAt) <= new Date()) return notice("زمان پایان باید در آینده باشد.", true);
    const { error } = await supabase.from("weather_alerts").insert({
      created_by: adminUser.id,
      title: String(values.title).trim(),
      body: String(values.body).trim(),
      alert_type: values.alert_type,
      severity: values.severity,
      city: "بیرجند",
      neighborhood: String(values.neighborhood || "").trim() || null,
      starts_at: new Date().toISOString(),
      ends_at: endsAt,
      status: "published",
      source_label: "مدیریت اوج"
    });
    if (error) return notice(error.message, true);
    closeModal();
    notice("هشدار هواشناسی منتشر شد.");
    await loadWeatherAlertsAdmin();
  });
}

function injectLivePanels() {
  if (!$("#requestQueue")) $("#requests .panel")?.insertAdjacentHTML("beforeend", '<div id="requestQueue"></div>');
  if (!$("#campaignQueue")) {
    const panel = document.createElement("div");
    panel.id = "campaignQueue";
    panel.className = "panel";
    panel.style.marginTop = "12px";
    panel.innerHTML = '<div class="section-title"><h2>کمپین‌های تبلیغاتی</h2><button class="back" id="newCampaign">ایجاد کمپین</button></div><div id="campaignList"></div>';
    $("#ads")?.append(panel);
    $("#newCampaign").addEventListener("click", openNewCampaign);
  }
  if (!$("#moderationHistory")) {
    const panel = document.createElement("div");
    panel.id = "moderationHistory";
    panel.className = "activity";
    $("#users")?.insertAdjacentElement("afterend", panel);
  }
  if (!$("#postModerationQueue")) {
    const panel = document.createElement("section");
    panel.id = "postModerationQueue";
    panel.className = "section panel";
    panel.innerHTML = '<div class="section-title"><h2>صف تأیید پست‌ها</h2><small>تغییر وضعیت انتشار پست‌های در انتظار بررسی</small></div><div id="pendingPostsList"></div><div class="section-title" style="margin-top:18px"><h3 style="margin:0">آخرین وضعیت پست‌های بررسی‌شده</h3><small>نتیجهٔ تأیید یا رد پس از عملیات</small></div><div id="moderatedPostsList"></div>';
    $("#content")?.insertAdjacentElement("afterend", panel);
  }
  if (!$("#weatherVerificationQueue")) {
    const panel = document.createElement("section");
    panel.id = "weatherVerificationQueue";
    panel.className = "section panel";
    panel.innerHTML = '<div class="section-title"><h2>اعتبارسنجی گزارش‌های هواشناسی</h2><small>این تأیید، اعتبار علمی گزارش را ثبت می‌کند؛ نه وضعیت انتشار پست</small></div><div id="weatherVerificationList"></div><div class="section-title" style="margin-top:18px"><h3 style="margin:0">گزارش‌های تأییدشده</h3><small>سوابق اعتبارسنجی</small></div><div id="verifiedWeatherList"></div>';
    $("#postModerationQueue")?.insertAdjacentElement("afterend", panel);
  }
  if (!$("#weatherAlertsAdmin")) {
    const panel = document.createElement("section");
    panel.id = "weatherAlertsAdmin";
    panel.className = "section panel";
    panel.innerHTML = '<div class="section-title"><h2>مدیریت هشدارهای هواشناسی</h2><button class="back" id="newWeatherAlert">انتشار هشدار جدید</button></div><div id="weatherAlertsAdminList"></div>';
    $("#weatherVerificationQueue")?.insertAdjacentElement("afterend", panel);
    $("#newWeatherAlert")?.addEventListener("click", openNewWeatherAlert);
  }
  const reportPanel = $("#content .panel");
  if (reportPanel) {
    const title = $(".section-title", reportPanel);
    if (title) title.querySelector("small")?.replaceChildren(document.createTextNode("گزارش‌های واقعی پس از اتصال"));
  }
}

const SECURITY_FINDINGS = [
  {id:"direct-messages",level:"passed",title:"حریم خصوصی پیام‌های مستقیم",status:"کنترل عضویت تأیید شد",detail:"در جدول direct_messages، سیاست خواندن پیام‌ها فقط private.is_conversation_member را می‌پذیرد؛ جدول conversation_members نیز خواندن اعضا را به اعضای همان گفتگو یا مدیر محدود می‌کند.",evidence:"بررسی زنده Policyهای RLS در دیتابیس تولیدی"},
  {id:"chat-rooms",level:"review",title:"دسترسی خواندن پیام‌های اتاق‌ها",status:"نیازمند تعیین عمومی یا خصوصی بودن اتاق‌ها",detail:"سیاست‌های anon و authenticated پیام‌های تأییدشدهٔ اتاق‌های فعال را می‌خوانند. جدول chat_rooms در حال حاضر ستون is_private یا visibility ندارد؛ اگر اتاق خصوصی مدنظر است، این دسترسی باید به عضویت محدود شود.",evidence:"RLS chat_messages و ساختار chat_rooms بررسی شد؛ نشت DM از این مورد به‌تنهایی اثبات نمی‌شود."},
  {id:"profiles-grants",level:"review",title:"مجوز خواندن جدول profiles",status:"مجوز مستقیم برای هر دو نقش وجود ندارد",detail:"در بررسی زنده، has_table_privilege برای anon و authenticated هر دو false بود. این با گزارش قبلی مبنی بر خواندن پروفایل توسط anon مغایرت دارد و ممکن است علت خطای برنامه باشد؛ پیش از اعطای GRANT باید مسیر API، schema و محیط آزمایش بازتولید شود تا فیلدهای حساس ناخواسته عمومی نشوند.",evidence:"بررسی مستقیم مجوز جدول و نقش‌ها در دیتابیس تولیدی"},
  {id:"moderation-columns",level:"critical",title:"نمایش ستون‌های مدیریتی پست‌ها",status:"دسترسی ستونی تأیید شد",detail:"نقش‌های anon و authenticated در حال حاضر مجوز SELECT روی moderation_note، moderated_by و moderated_at در public.posts دارند. بهتر است فید عمومی از View امن با ستون‌های مجاز استفاده کند و ستون‌های مدیریتی از دسترس عمومی خارج شوند.",evidence:"has_column_privilege برای هر سه ستون در دیتابیس تولیدی true بود"},
  {id:"metadata-role",level:"review",title:"اعتماد به user_metadata برای نقش مدیریتی",status:"اسکن کامل مخزن لازم است",detail:"در social-app.js ارجاعی به user_metadata، raw_user_meta_data یا is_admin پیدا نشد؛ این به‌تنهایی نبود استفاده در تمام فایل‌ها و Edge Functionها را ثابت نمی‌کند. مرجع مجوز باید admin_users یا app_metadata مورداعتماد سرور باشد.",evidence:"بررسی فایل social-app.js؛ بررسی کل مخزن هنوز تکمیل نشده"},
  {id:"idor",level:"review",title:"آزمون IDOR روی پروفایل و پست دیگران",status:"نتیجه قطعی ثبت نشده",detail:"پاسخ 204 خالی به‌تنهایی موفقیت یا شکست UPDATE/DELETE را مشخص نمی‌کند. باید با return=representation و خواندن مجدد همان رکورد در حساب مجازِ آزمایشی، بدون دستکاری داده واقعی، بررسی شود.",evidence:"نیازمند اجرای سناریوی کنترل‌شده با دو حساب آزمایشی"},
  {id:"auth-rate-limit",level:"review",title:"محدودیت تلاش ورود و ثبت‌نام",status:"نیازمند بررسی تنظیمات Auth",detail:"تعداد تلاش‌های ناموفق گزارش‌شده به‌تنهایی ثابت نمی‌کند brute-force عملی است. تنظیمات rate limit، CAPTCHA و محدودیت ثبت‌نام باید در Supabase Auth بررسی و مستند شوند.",evidence:"تنظیمات فعلی Auth در این بررسی خوانده نشده‌اند"},
  {id:"stored-xss",level:"review",title:"آزمون XSS ذخیره‌شده",status:"نیازمند بازتولید کنترل‌شده",detail:"وجود payload در داده به‌تنهایی اجرای XSS را ثابت نمی‌کند. باید در محیط آزمایشی، خروجی DOM و رفتار مرورگر بررسی شود؛ از اجرای payload مخرب روی کاربران واقعی خودداری شود.",evidence:"تست مرورگر end-to-end در این نوبت اجرا نشده"},
  {id:"storage",level:"passed",title:"دسترسی عمومی باکت رسانه",status:"خصوصی بودن باکت قبلاً ثبت شده",detail:"باکت owj-media خصوصی تنظیم شده است. این موضوع به‌تنهایی امنیت تمام مسیرهای آپلود و signed URL را ثابت نمی‌کند؛ بررسی جداگانهٔ مجوز آپلود و انقضای لینک‌ها باقی است.",evidence:"وضعیت باکت؛ آزمون کامل آپلود و signed URL هنوز لازم است"},
  {id:"auth-password",level:"review",title:"محافظت در برابر رمزهای افشاشده",status:"هشدار Supabase فعال است",detail:"بررسی امنیت Supabase هشدار می‌دهد leaked password protection غیرفعال است. آن را در تنظیمات Auth فعال کنید.",evidence:"Security issue زنده: auth_leaked_password_protection"}
];
function renderSecurityFindings(filter="all") {
  const host=$("#securityFindings");
  if(!host)return;
  const items=SECURITY_FINDINGS.filter(item=>filter==="all"||(filter==="critical"&&item.level==="critical")||(filter==="review"&&item.level==="review")||(filter==="passed"&&item.level==="passed"));
  const labels={critical:"خطر بالا",review:"نیازمند بررسی",passed:"کنترل تأییدشده"};
  host.innerHTML=items.map(item=>`
    <article class="security-finding">
      <div><h3>${escapeHtml(item.title)}</h3><p><b>${escapeHtml(item.status)}:</b> ${escapeHtml(item.detail)}</p><small>شاهد: ${escapeHtml(item.evidence)}</small></div>
      <span class="security-status ${item.level}">${labels[item.level]}</span>
    </article>`).join("")||'<p class="footnote">موردی در این فیلتر نیست.</p>';
}
function initBroadcastCenter() {
  const allowed = ["owner", "admin"].includes(adminRole);
  const nav = $("#announcementsNav");
  const section = $("#announcements");
  if (nav) nav.hidden = !allowed;
  if (section) section.hidden = !allowed;
  const form = $("#broadcastForm");
  if (!allowed || !form || form.dataset.initialized === "true") return;
  form.dataset.initialized = "true";
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const button = form.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "در حال ارسال به کاربران…"; }
    try {
      const { data: result, error } = await supabase.functions.invoke("admin-user-action", {
        body: { target_user_id: null, target_type: "system", action: "broadcast",
          reason: ("پیام همگانی: " + String(data.title).trim()).slice(0, 1000),
          title: String(data.title).trim(), message: String(data.message).trim(), confirm_all: data.confirm_all === "on" }
      });
      if (error || !result?.success) throw new Error(await adminActionFailure(result, error, "ارسال پیام همگانی ناموفق بود."));
      const count = Number(result.metadata?.recipients ?? 0);
      form.reset();
      notice("پیام همگانی ثبت شد و برای " + count.toLocaleString("fa-IR") + " حساب ارسال شد.");
    } catch (error) { notice(error.message || "ارسال پیام همگانی ناموفق بود.", true); }
    finally { if (button?.isConnected) { button.disabled = false; button.textContent = "ارسال اعلان همگانی"; } }
  });
}
function initSecurityCenter() {
  const nav=$("#securityNav");
  if(nav)nav.hidden=!["owner","admin"].includes(adminRole);
  const section=$("#security");
  if(section)section.hidden=!["owner","admin"].includes(adminRole);
  if(!["owner","admin"].includes(adminRole))return;
  if(section?.dataset.initialized==="true")return;
  if(section)section.dataset.initialized="true";
  const counts={critical:SECURITY_FINDINGS.filter(x=>x.level==="critical").length,review:SECURITY_FINDINGS.filter(x=>x.level==="review").length,passed:SECURITY_FINDINGS.filter(x=>x.level==="passed").length};
  $("#securityCriticalCount").textContent=String(counts.critical);
  $("#securityReviewCount").textContent=String(counts.review);
  $("#securityPassedCount").textContent=String(counts.passed);
  $("#securityFilters")?.querySelectorAll("[data-security-filter]").forEach(button=>button.addEventListener("click",()=>{
    $("#securityFilters").querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===button));
    renderSecurityFindings(button.dataset.securityFilter);
  }));
  $("#securityRefresh")?.addEventListener("click",()=>{renderSecurityFindings($("#securityFilters .active")?.dataset.securityFilter||"all");notice("گزارش امنیتی بازخوانی شد؛ برای وضعیت تازهٔ دیتابیس بررسی مجدد لازم است.");});
  renderSecurityFindings();
}

async function initAdminApp() {
  installAdminControls();
  injectLivePanels();
  if (!CFG.supabaseUrl || !CFG.publishableKey) {
    const warning = $(".warning");
    if (warning) warning.textContent = "این صفحه فعلاً پیش‌نمایش است. برای اتصال عملیات واقعی باید URL و Publishable Key محیط آزمایشی در runtime-config.js تنظیم شود؛ سایت اصلی و دیتابیس تولیدی تغییر نمی‌کنند.";
    return;
  }
  supabase = createClient(CFG.supabaseUrl, CFG.publishableKey, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
  });
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    const valid = await ensureAdmin();
    if (valid) { initSecurityCenter(); initBroadcastCenter(); await loadDashboard(); }
  }
  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      adminUser = null;
      adminRole = null;
    }
  });
  injectUserManagement();
}
initAdminApp().catch(error => {
  console.error("Owj admin init:", error);
  notice("خطای پنل: " + String(error?.message || error).slice(0, 180), true);
});
