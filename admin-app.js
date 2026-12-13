import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const $ = (selector, root = document) => root.querySelector(selector);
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
  node.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), 3000);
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
    const { error } = await supabase.auth.signInWithPassword({
      email: String(data.email).trim(),
      password: String(data.password),
    });
    if (error) return notice(error.message, true);
    const valid = await ensureAdmin();
    if (!valid) return;
    closeModal();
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
async function loadDashboard() {
  if (!adminUser) return;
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
  await Promise.all([loadReportQueue(), loadRequests(), loadCampaigns(), loadModerationHistory(), loadWeatherVerificationQueue(), loadWeatherAlertsAdmin()]);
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
        <option value="warn">اخطار</option><option value="restrict_post">محدودیت انتشار</option><option value="restrict_comment">محدودیت دیدگاه</option><option value="restrict_chat">محدودیت چت</option><option value="restrict_social">محدودیت تعامل اجتماعی</option><option value="suspend">تعلیق موقت حساب</option><option value="ban">بن حساب (دائمی یا مدت‌دار)</option><option value="restore">رفع تمام محدودیت‌ها و بن</option><option value="grant_blue_tick">اعطای تیک آبی</option><option value="revoke_blue_tick">لغو تیک آبی</option><option value="grant_premium">اعطای پرمیوم</option><option value="revoke_premium">لغو پرمیوم</option><option value="grant_active_user">اعطای نشان کاربر فعال</option><option value="revoke_active_user">لغو نشان کاربر فعال</option>
      </select></label>
      <label>مدت اقدام<select name="duration_unit" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"><option value="hours">ساعت</option><option value="days" selected>روز</option><option value="weeks">هفته</option><option value="months">ماه (۳۰ روز)</option></select></label>
      <label>مقدار مدت<input type="number" min="1" max="365" name="duration_value" placeholder="خالی = دائمی (برای بن/پرمیوم)" style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"></label>
      <small style="color:#8da0ab;line-height:1.8">برای تعلیق، مدت الزامی است. بن و پرمیوم می‌توانند دائمی باشند یا در زمان تعیین‌شده منقضی شوند. تعامل اجتماعی شامل پسندیدن، دنبال‌کردن و رأی‌دادن است.</small>
      <label>دلیل اقدام (اجباری)<textarea name="reason" minlength="5" maxlength="1000" required style="display:block;width:100%;padding:10px;border:1px solid #e3edf1;border-radius:10px"></textarea></label>
      <button class="modal-submit">ثبت اقدام و تاریخچه</button>
    </form>`);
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
    const formData = Object.fromEntries(new FormData(event.currentTarget));
    const durationValue = Number(formData.duration_value || 0);
    const durationFactor = ({hours:1,days:24,weeks:168,months:720})[formData.duration_unit] || 1;
    const durationHours = durationValue > 0 ? durationValue * durationFactor : 0;
    if (durationHours > 8760) return notice("حداکثر مدت قابل تنظیم ۳۶۵ روز است.", true);
    const { data, error } = await supabase.functions.invoke("admin-user-action", {
      body: {
        target_user_id: userId,
        target_type: "user",
        action: formData.action,
        duration_hours: durationHours,
        reason: String(formData.reason).trim(),
      },
    });
    if (error || !data?.success) return notice(data?.error || "اقدام انجام نشد.", true);
    closeModal();
    notice("اقدام مدیریتی ثبت شد.");
    await loadDashboard();
    const searchForm = $("#adminUserSearchForm");
    if (searchForm) await searchUsers({ preventDefault() {}, currentTarget: searchForm });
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
      <div class="actions"><button class="approve" data-hide-report="${escapeHtml(report.id)}" data-target-type="${escapeHtml(report.target_type)}" data-target-id="${escapeHtml(report.target_id)}" data-reported-user="${escapeHtml(report.reported_user_id || "")}">مخفی‌سازی</button><button class="report" data-resolve-report="${escapeHtml(report.id)}">بستن</button></div>
    </article>`).join("");
  $$("[data-hide-report]").forEach(button => button.addEventListener("click", () =>
    moderateReportedContent(button.dataset.hideReport, button.dataset.targetType, button.dataset.targetId, button.dataset.reportedUser)));
  $$("[data-resolve-report]").forEach(button => button.addEventListener("click", () => resolveReport(button.dataset.resolveReport, "resolved")));
}
async function moderateReportedContent(reportId, targetType, targetId, targetUserId) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const reason = prompt("دلیل مخفی‌سازی را بنویس:");
  if (!reason || reason.trim().length < 5) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: {
      target_user_id: targetUserId || null,
      target_type: targetType,
      target_id: targetId,
      action: "hide_content",
      reason: reason.trim(),
    },
  });
  if (error || !data?.success) return notice(data?.error || "مخفی‌سازی انجام نشد.", true);
  await resolveReport(reportId, "resolved", "محتوا پس از بررسی مخفی شد.");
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
  if (error || !data?.success) return notice(data?.error || "بستن گزارش ناموفق بود.", true);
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
      if (error || !data?.success) return notice(data?.error || "اعطای نشان انجام نشد.", true);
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

async function loadCampaigns() {
  const panel = $("#campaignList");
  if (!panel || !adminUser) return;
  const { data, error } = await supabase.from("ad_campaigns")
    .select("id,title,body,placement,status,target_city,starts_at,ends_at,created_at")
    .order("created_at", { ascending: false }).limit(30);
  if (error) {
    panel.innerHTML = '<p class="footnote">دسترسی تبلیغات محدود است یا داده‌ای موجود نیست.</p>';
    return;
  }
  panel.innerHTML = (data ?? []).map(campaign => `
    <div class="ad-row"><span><b>${escapeHtml(campaign.title)}</b><small style="display:block;color:#9aaab4">${escapeHtml(campaign.placement)} · ${escapeHtml(campaign.target_city)} · ${escapeHtml(campaign.status)}</small></span><span><button class="back" data-toggle-ad="${escapeHtml(campaign.id)}" data-state="${escapeHtml(campaign.status)}">${campaign.status === "approved" ? "توقف" : "فعال‌سازی"}</button></span></div>`).join("") || '<p class="footnote">کمپینی ثبت نشده است.</p>';
  $$("[data-toggle-ad]").forEach(button => button.addEventListener("click", async () => {
    if (!requireRole(["owner","admin","ads_manager"])) return;
    const next = button.dataset.state === "approved" ? "paused" : "approved";
    const { error: updateError } = await supabase.from("ad_campaigns")
      .update({ status: next, reviewed_by: adminUser.id, reviewed_at: new Date().toISOString(), review_note: "تغییر وضعیت از پنل مدیریت." })
      .eq("id", button.dataset.toggleAd);
    if (updateError) return notice(updateError.message, true);
    notice("وضعیت کمپین تغییر کرد.");
    await loadCampaigns();
  }));
}
function openNewCampaign() {
  if (!requireRole(["owner","admin","ads_manager"])) return;
  showModal("ایجاد کمپین تبلیغاتی", `
    <form id="newCampaignForm" style="display:grid;gap:9px;font:10px Vazirmatn">
      <label>عنوان<input name="title" required minlength="3" maxlength="120" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <label>متن تبلیغ<textarea name="body" maxlength="500" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></textarea></label>
      <label>پیوند مقصد<input name="destination_url" type="url" placeholder="https://" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <label>جایگاه<select name="placement" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"><option value="home_banner">بنر صفحهٔ اصلی</option><option value="feed_inline">بین پست‌های اکسپلور</option><option value="weather_panel">پنل هواشناسی</option><option value="explore_featured">اکسپلور ویژه</option></select></label>
      <label>شروع<input name="starts_at" type="datetime-local" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <label>پایان<input name="ends_at" type="datetime-local" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <label>سقف نمایش روزانه<input name="daily_impression_cap" type="number" min="1" placeholder="بدون سقف" style="display:block;width:100%;padding:10px;border:1px solid #e4edf1;border-radius:10px"></label>
      <button class="modal-submit">ثبت کمپین</button>
    </form>`);
  $("#newCampaignForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const { error } = await supabase.from("ad_campaigns").insert({
      advertiser_id: adminUser.id,
      title: String(form.title).trim(),
      body: String(form.body || "").trim(),
      destination_url: String(form.destination_url || "").trim() || null,
      placement: form.placement,
      target_city: "بیرجند",
      status: "approved",
      starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : new Date().toISOString(),
      ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
      daily_impression_cap: form.daily_impression_cap ? Number(form.daily_impression_cap) : null,
      reviewed_by: adminUser.id,
      reviewed_at: new Date().toISOString(),
      review_note: "ایجاد و تأیید توسط مدیر.",
    });
    if (error) return notice(error.message, true);
    closeModal();
    notice("کمپین ساخته شد.");
    await loadCampaigns();
    await loadDashboard();
  });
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
        <div class="actions"><button class="approve" data-verify-weather="${escapeHtml(post.id)}" data-author-id="${escapeHtml(post.author_id)}">تأیید پست</button></div>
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
  $("[data-verify-weather]", panel).forEach(button => button.addEventListener("click", () =>
    verifyWeatherPost(button.dataset.verifyWeather, button.dataset.authorId)));
  $("[data-review-observation]", panel).forEach(button => button.addEventListener("click", () =>
    reviewWeatherObservation(button.dataset.reviewObservation, button.dataset.reviewAction)));
}
async function reviewWeatherObservation(observationId, action) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const approved = action === "verify_weather_observation";
  const reason = prompt(approved ? "دلیل تأیید گزارش:" : "دلیل رد گزارش:", approved
    ? "گزارش از نظر محتوای هواشناسی بررسی شد." : "گزارش شواهد کافی برای تأیید ندارد.");
  if (!reason || reason.trim().length < 5) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: {
      target_user_id: null,
      target_type: "weather_observation",
      target_id: observationId,
      action,
      reason: reason.trim(),
    },
  });
  if (error || !data?.success) return notice(data?.error || "بررسی گزارش انجام نشد.", true);
  notice(approved ? "گزارش مردمی تأیید شد." : "گزارش مردمی رد شد.");
  await loadWeatherVerificationQueue();
  await loadModerationHistory();
}
async function verifyWeatherPost(postId, authorId) {
  if (!requireRole(["owner","admin","moderator"])) return;
  const reason = prompt("دلیل تأیید گزارش (برای سابقهٔ مدیریتی):", "گزارش از نظر محتوای هواشناسی بررسی شد.");
  if (!reason || reason.trim().length < 5) return;
  const { data, error } = await supabase.functions.invoke("admin-user-action", {
    body: {
      target_user_id: authorId,
      target_type: "post",
      target_id: postId,
      action: "verify_weather_post",
      reason: reason.trim(),
    },
  });
  if (error || !data?.success) return notice(data?.error || "تأیید گزارش انجام نشد.", true);
  notice("گزارش اعتبارسنجی شد؛ نشان‌های واجد شرایط به‌روزرسانی می‌شوند.");
  await loadWeatherVerificationQueue();
  await loadModerationHistory();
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
      <div class="actions">${item.status === "published" ? `<button class="reject" data-cancel-weather-alert="${escapeHtml(item.id)}">لغو هشدار</button>` : '<span class="footnote">بسته شده</span>'}</div>
    </article>`).join("") || '<p class="footnote">هنوز هشداری ثبت نشده است.</p>';
  $$("[data-cancel-weather-alert]", panel).forEach(button => button.addEventListener("click", () => cancelWeatherAlert(button.dataset.cancelWeatherAlert)));
}
async function cancelWeatherAlert(alertId) {
  if (!requireRole(["owner","admin","moderator"])) return;
  if (!confirm("این هشدار از دید عموم خارج شود؟")) return;
  const { error } = await supabase.from("weather_alerts")
    .update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", alertId);
  if (error) return notice(error.message, true);
  notice("هشدار لغو شد.");
  await loadWeatherAlertsAdmin();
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
  if (!$("#weatherVerificationQueue")) {
    const panel = document.createElement("section");
    panel.id = "weatherVerificationQueue";
    panel.className = "section panel";
    panel.innerHTML = '<div class="section-title"><h2>اعتبارسنجی گزارش‌های هواشناسی</h2><small>پست‌ها عمومی‌اند؛ تأیید برای نشان‌ها و اعتبار علمی است</small></div><div id="weatherVerificationList"></div>';
    $("#content")?.insertAdjacentElement("afterend", panel);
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
    if (valid) await loadDashboard();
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
  notice("راه‌اندازی پنل مدیریت ناموفق بود.", true);
});
