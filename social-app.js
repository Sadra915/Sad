import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { getMediaDecision, hasValidMediaSignature } from "./media-policy.mjs";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const CFG = window.OWJ_CONFIG ?? {};
let supabase = null;
let session = null;
let currentUser = null;
let profile = null;
let activeRoomId = null;
let activeRoomChannel = null;
let activeDirectConversationId = null;
let activeDirectChannel = null;
let notificationChannel = null;
let currentKind = "all";
let feedOffset = 0;
let exploreOffset = 0;
let exploreKind = "all";
let exploreRequestVersion = 0;
let exploreReloadPending = false;
let exploreContentFilter = "all";
let exploreGalleryOffset = 0;
let exploreGalleryItems = [];
let exploreGalleryLoading = false;
let exploreGalleryReloadPending = false;
let exploreGalleryRequestVersion = 0;
let explorePeopleRequestVersion = 0;
let publicProfileRequestVersion = 0;
let feedNeedsRefresh = false;
const profileCache = new Map();
const profilePending = new Map();
let profileCacheEpoch = 0;
const PROFILE_CACHE_TTL_MS = 60_000;
const signedUrlPending = new Map();
let mediaCacheEpoch = 0;
const EXPLORE_PAGE_SIZE = 24;

const loadingFeedViews = new Set();
let activeView = "feed";
const viewScrollPositions = new Map();
const PAGE_SIZE = 12;
let toastTimer = null;
let pendingFile = null;
const signedUrlCache = new Map();


const PROVINCE_CITY_NAMES = ["بیرجند","آرین‌شهر","اسدیه","آیسک","بشرویه","دیهوک","ارسک","اسفدن","عشق‌آباد","اسلامیه","فردوس","گزیک","قاین","حاجی‌آباد","خوسف","خضری دشت‌بیاض","مود","نهبندان","نیمبلوک","قهستان","سرایان","سربیشه","سه‌قلعه","شوسف","طبس","طبس مسینا","زیرکوه","زهان"];
let selectedCommunityCity = "all";
function cityOptions(selected = "") {
  const placeholder = `<option value="" disabled ${selected ? "" : "selected"}>شهر را انتخاب کن</option>`;
  return placeholder + PROVINCE_CITY_NAMES.map(city =>
    `<option value="${esc(city)}" ${city === selected ? "selected" : ""}>${esc(city)}</option>`
  ).join("");
}

const REPORT_REASONS = [
  ["spam", "اسپم یا تبلیغات ناخواسته"],
  ["harassment", "آزار، توهین یا تهدید"],
  ["hate", "نفرت‌پراکنی"],
  ["impersonation", "جعل هویت"],
  ["privacy", "انتشار اطلاعات خصوصی"],
  ["misinformation", "اطلاعات گمراه‌کننده"],
  ["fake_weather_alert", "هشدار جعلی هواشناسی"],
  ["unsafe_ad", "تبلیغ مشکوک یا مخرب"],
  ["nudity", "محتوای جنسی نامناسب"],
  ["violence", "خشونت"],
  ["scam", "کلاهبرداری"],
  ["other", "سایر موارد"],
];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}
function safeUrl(value) {
  try {
    const url = new URL(value, location.href);
    return ["https:", "http:", "blob:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
function initials(name) {
  const clean = String(name ?? "").trim();
  return clean ? clean.slice(0, 1) : "ا";
}
function dateLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short" });
}
function dateMetaMarkup(value, editedAt = null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const exact = date.toLocaleString("fa-IR", {
    year: "numeric", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units = [
    ["year", 31536000], ["month", 2592000], ["week", 604800],
    ["day", 86400], ["hour", 3600], ["minute", 60],
  ];
  const [unit, divisor] = units.find(([, size]) => Math.abs(seconds) >= size) || ["second", 1];
  const relative = new Intl.RelativeTimeFormat("fa-IR", { numeric: "auto" })
    .format(Math.round(seconds / divisor), unit);
  return `<time datetime="${esc(date.toISOString())}" title="${esc(exact)}">${esc(relative)} · ${esc(exact)}${editedAt ? " · ویرایش‌شده" : ""}</time>`;
}
function isPremiumAccount(user = profile) {
  return !!user?.premium_tick &&
    (!user.premium_expires_at || new Date(user.premium_expires_at).getTime() > Date.now());
}
function mediaAcceptForAccount() {
  return isPremiumAccount()
    ? "image/jpeg,image/png,image/webp,video/mp4,video/webm"
    : "image/jpeg,image/png,image/webp";
}
function applyUploadAccepts() {
  const accept = mediaAcceptForAccount();
  ["#chatImage", "#directMessageFile"].forEach(selector => {
    const input = $(selector);
    if (input) input.setAttribute("accept", accept);
  });
}
function toast(message, error = false) {
  const node = $("#toast");
  if (!node) return;
  node.textContent = message;
  node.classList.toggle("error", error);
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 2800);
}
function setConnection(connected, message) {
  const badge = $("#connectionBadge");
  const warning = $("#stagingWarning");
  if (badge) {
    badge.textContent = message;
    badge.classList.toggle("online", connected);
    badge.classList.toggle("offline", !connected);
  }
  if (warning) warning.hidden = connected;
}
function backendReady() {
  return !!(CFG.supabaseUrl && CFG.publishableKey);
}
function requireBackend() {
  if (backendReady()) return true;
  toast("اتصال امن دیتابیس اوج هنوز در تنظیمات این نسخه وارد نشده است.", true);
  return false;
}
function requireAuth() {
  if (currentUser) return true;
  openAuthModal();
  return false;
}

function openModal(title, html) {
  publicProfileRequestVersion += 1;
  $(".modal-card")?.classList.remove("explore-detail-dialog", "explore-profile-dialog");
  $("#modalTitle").textContent = title;
  $("#modalContent").innerHTML = html;
  $("#modalBackdrop").hidden = false;
  document.body.classList.add("modal-open");
}
function closeModal() {
  publicProfileRequestVersion += 1;
  $("#modalBackdrop").hidden = true;
  document.body.classList.remove("modal-open");
}
function wireModal() {
  $("#closeModal").addEventListener("click", closeModal);
  $("#modalBackdrop").addEventListener("click", event => {
    if (event.target === $("#modalBackdrop")) closeModal();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("#modalBackdrop").hidden) closeModal();
  });
}

function switchView(view) {
  if (view !== activeView) viewScrollPositions.set(activeView, window.scrollY);
  activeView = view;
  $$(".view").forEach(section => section.classList.toggle("active", section.id === "view-" + view));
  $$("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === view));
  if (view === "feed" && feedNeedsRefresh) {
    feedNeedsRefresh = false;
    void loadFeed(false);
  }
  if (view === "weather") loadWeatherHub();
  if (view === "rooms") loadRooms();
  if (view === "saved") loadSaved();
  if (view === "profile") loadProfileView();
  if (view === "premium") loadCosmetics();
  if (view === "league") loadLeague();
  if (view === "explore") loadExplore();
  const savedPosition = viewScrollPositions.get(view) ?? 0;
  requestAnimationFrame(() => window.scrollTo({ top: savedPosition, behavior: "auto" }));
}
async function castPollVote(button) {
  if (!requireAuth() || !requireBackend()) return;
  button.disabled = true;
  const pollId = button.dataset.pollId;
  const { error } = await supabase.from("post_poll_votes").insert({
    poll_id: pollId,
    option_id: button.dataset.optionId,
    voter_id: currentUser.id,
  });
  if (error) {
    button.disabled = false;
    return toast(error.code === "23505" ? "این گزینه را قبلاً انتخاب کرده‌ای." : error.message, true);
  }
  const { data: pollResults, error: pollResultsError } = await supabase.rpc("get_owj_poll_results", { p_poll_id: pollId });
  if (pollResultsError || !pollResults) {
    toast("رأی ثبت شد؛ اما شمارش تازه دریافت نشد.", true);
    return;
  }
  const counts = new Map((pollResults.options ?? []).map(option => [option.id, Number(option.votes ?? 0)]));
  const mine = new Set(pollResults.my_votes ?? []);
  const total = Number(pollResults.total_votes ?? 0);
  const poll = button.closest(".post-poll");
  if (poll) {
    const multi = poll.dataset.allowMultiple === "true";
    const closed = poll.dataset.pollClosed === "true";
    poll.querySelectorAll("[data-poll-vote]").forEach(option => {
      const count = counts.get(option.dataset.optionId) ?? 0;
      const percent = total ? Math.round(count / total * 100) : 0;
      option.classList.toggle("selected", mine.has(option.dataset.optionId));
      const bar = option.querySelector(".poll-bar");
      const label = option.querySelector(".poll-count");
      if (bar) bar.style.width = percent + "%";
      if (label) label.textContent = percent.toLocaleString("fa-IR") + "٪ · " + count.toLocaleString("fa-IR");
      option.disabled = closed || (!multi && mine.size > 0);
    });
    const totalLabel = poll.querySelector(".poll-total");
    if (totalLabel) totalLabel.textContent = total.toLocaleString("fa-IR") + " رأی";
  }
  toast("رأی تو ثبت شد.");
}

async function loadWeatherHub() {
  if (!requireBackend()) return;
  const alertsPanel = $("#weatherAlertList");
  const observationsPanel = $("#weatherObservationsList");
  if (alertsPanel) alertsPanel.innerHTML = '<div class="loading-line">در حال دریافت هشدارها…</div>';
  if (observationsPanel) observationsPanel.innerHTML = '<div class="loading-line">در حال دریافت گزارش‌ها…</div>';
  const now = new Date().toISOString();
  const [alertsResult, observationsResult] = await Promise.all([
    supabase.from("weather_alerts")
      .select("id,title,body,alert_type,severity,city,neighborhood,starts_at,ends_at,source_label")
      .in("city", PROVINCE_CITY_NAMES).eq("status", "published").lte("starts_at", now)
      .order("starts_at", { ascending: false }).limit(12),
    supabase.from("weather_observations")
      .select("id,observation_type,description,city,neighborhood,observed_at,temperature_c,wind_speed_kmh,precipitation_mm")
      .in("city", PROVINCE_CITY_NAMES).eq("status", "verified")
      .order("observed_at", { ascending: false }).limit(25),
  ]);
  if (alertsPanel) {
    const alerts = (alertsResult.data ?? []).filter(item => !item.ends_at || new Date(item.ends_at).getTime() > Date.now());
    alertsPanel.innerHTML = alertsResult.error
      ? '<div class="inline-empty">دریافت هشدارها ناموفق بود.</div>'
      : alerts.map(alert => {
          const icon = ({rain:"🌧️",snow:"❄️",dust:"🌫️",wind:"💨",heat:"🌡️",cold:"🧊",storm:"⛈️",flood:"🌊",road:"🚧",general:"📢"})[alert.alert_type] || "📢";
          const severity = ({info:"اطلاع‌رسانی",watch:"مراقبت",warning:"هشدار",emergency:"اضطراری"})[alert.severity] || "اطلاعیه";
          return `<article class="weather-alert severity-${esc(alert.severity)}"><span class="weather-alert-icon">${icon}</span><div><b>${esc(alert.title)} · ${severity}</b><p>${esc(alert.body)}</p><small>${esc(alert.neighborhood || alert.city)} · ${esc(dateLabel(alert.starts_at))}${alert.source_label ? " · " + esc(alert.source_label) : ""}</small></div></article>`;
        }).join("") || '<div class="inline-empty">در حال حاضر هشدار فعالی برای شهرهای انتخاب‌شدهٔ استان ثبت نشده است.</div>';
  }
  if (observationsPanel) {
    const types = ({rain:"بارش",snow:"برف",dust:"گردوغبار",wind:"باد",fog:"مه",heat:"گرما",cold:"سرما",storm:"توفان",hail:"تگرگ",other:"سایر"});
    observationsPanel.innerHTML = observationsResult.error
      ? '<div class="inline-empty">دریافت گزارش‌ها ناموفق بود.</div>'
      : (observationsResult.data ?? []).map(item => {
          const details = [
            item.temperature_c == null ? "" : `🌡️ ${Number(item.temperature_c).toLocaleString("fa-IR")}°`,
            item.wind_speed_kmh == null ? "" : `💨 ${Number(item.wind_speed_kmh).toLocaleString("fa-IR")} km/h`,
            item.precipitation_mm == null ? "" : `🌧️ ${Number(item.precipitation_mm).toLocaleString("fa-IR")} mm`,
          ].filter(Boolean).join(" · ");
          return `<article class="weather-observation"><span class="weather-observation-icon">✓</span><div><b>${esc(types[item.observation_type] || item.observation_type)} · ${esc(item.neighborhood || item.city)}</b><p>${esc(item.description)}</p><small>${esc(dateLabel(item.observed_at))}${details ? " · " + esc(details) : ""}</small></div></article>`;
        }).join("") || '<div class="inline-empty">هنوز گزارش تأییدشده‌ای ثبت نشده است.</div>';
  }
}
function openWeatherObservationForm() {
  if (!requireAuth() || !requireBackend()) return;
  openModal("ثبت مشاهدهٔ هوا در استان", `
    <form class="modal-form" id="weatherObservationForm">
      <label>شهر<select name="city" required>${cityOptions()}</select></label>
      <label>نوع مشاهده<select name="observation_type" required>
        <option value="rain">بارش</option><option value="snow">برف</option><option value="dust">گردوغبار</option><option value="wind">باد</option><option value="fog">مه</option><option value="heat">گرما</option><option value="cold">سرما</option><option value="storm">توفان</option><option value="hail">تگرگ</option><option value="other">سایر</option>
      </select></label>
      <label>توضیحات<textarea name="description" minlength="5" maxlength="700" required placeholder="چه چیزی، کجا و چه زمانی مشاهده کردی؟"></textarea></label>
      <label>محله (اختیاری)<input name="neighborhood" maxlength="80" placeholder="مثلاً معلم یا مهرشهر"></label>
      <label>دمای مشاهده‌شده (°C)<input name="temperature_c" type="number" min="-90" max="65" step="0.1"></label>
      <label>سرعت باد (km/h)<input name="wind_speed_kmh" type="number" min="0" max="400" step="0.1"></label>
      <label>میزان بارش (mm)<input name="precipitation_mm" type="number" min="0" max="1500" step="0.1"></label>
      <label class="file-picker">＋ افزودن تصویر (اختیاری)<input name="evidence" type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit" type="submit">ارسال برای اعتبارسنجی</button>
      <small class="modal-hint">گزارش ابتدا در صف بررسی قرار می‌گیرد و فقط پس از تأیید مدیر در بخش عمومی نمایش داده می‌شود.</small>
    </form>`);
  $("#weatherObservationForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const button = $('button[type="submit"]', form);
    button.disabled = true;
    button.textContent = "در حال ارسال…";
    let media = null;
    try {
      const file = new FormData(form).get("evidence");
      if (file instanceof File && file.size) media = await uploadMedia(file, "weather");
      const selectedCity = String(values.city ?? "");
      if (!PROVINCE_CITY_NAMES.includes(selectedCity)) throw new Error("شهر محل مشاهده را انتخاب کن.");
      const toNumber = value => String(value ?? "").trim() === "" ? null : Number(value);
      const { error } = await supabase.from("weather_observations").insert({
        reporter_id: currentUser.id,
        city: selectedCity,
        neighborhood: String(values.neighborhood ?? "").trim() || null,
        observation_type: values.observation_type,
        description: String(values.description ?? "").trim(),
        temperature_c: toNumber(values.temperature_c),
        wind_speed_kmh: toNumber(values.wind_speed_kmh),
        precipitation_mm: toNumber(values.precipitation_mm),
        media_path: media?.path ?? null,
      });
      if (error) {
        if (media?.path) await supabase.storage.from("owj-media").remove([media.path]);
        throw error;
      }
      closeModal();
      toast("گزارشت به صف اعتبارسنجی ارسال شد.");
      loadWeatherHub();
    } catch (error) {
      showFormError(form, error.message || "ارسال گزارش انجام نشد.");
      button.disabled = false;
      button.textContent = "ارسال برای اعتبارسنجی";
    }
  });
}

function wireNavigation() {
  $$("[data-view]").forEach(button => button.addEventListener("click", () => switchView(button.dataset.view)));
  const themeKey = "owj-theme";
  const initialTheme = localStorage.getItem(themeKey) || localStorage.getItem("owj-social-theme") || localStorage.getItem("owj_theme") || "light";
  document.body.classList.toggle("dark", initialTheme === "dark");
  $("#themeToggle").addEventListener("click", () => {
    const dark = document.body.classList.toggle("dark");
    localStorage.setItem(themeKey, dark ? "dark" : "light");
    localStorage.setItem("owj-social-theme", dark ? "dark" : "light");
    localStorage.setItem("owj_theme", dark ? "dark" : "light");
  });
  const cityFilter = $("#communityCityFilter");
  if (cityFilter) {
    selectedCommunityCity = cityFilter.value || "all";
    cityFilter.addEventListener("change", () => {
      selectedCommunityCity = cityFilter.value || "all";
      feedOffset = 0;
      exploreOffset = 0;
      loadFeed();
      if (activeView === "explore") loadExplore();
    });
  }
  $("#authButton").addEventListener("click", openAuthModal);
  $("#profileButton").addEventListener("click", () => switchView("profile"));
  $("#openComposer").addEventListener("click", openComposer);
  $("#composerTrigger").addEventListener("click", openComposer);
  $("#mobileCreate").addEventListener("click", openComposer);
  $("#quickPhoto").addEventListener("click", () => openComposer("image"));
  $("#quickWeather").addEventListener("click", openWeatherObservationForm);
  $("#quickPoll").addEventListener("click", () => openComposer("poll"));
  $("#weatherReportButton")?.addEventListener("click", openWeatherObservationForm);
  $("#addStory").addEventListener("click", openStoryComposer);
  $("#requestPremium").addEventListener("click", () => openAccountRequest("premium"));
  $("#requestBlueTick")?.addEventListener("click", () => openAccountRequest("blue_tick"));
  $("#editProfile").addEventListener("click", openEditProfile);
  $("#feedFilters").addEventListener("click", event => {
    const button = event.target.closest("[data-kind]");
    if (!button) return;
    currentKind = button.dataset.kind;
    $$("#feedFilters button").forEach(item => item.classList.toggle("selected", item === button));
    feedOffset = 0;
    loadFeed();
  });
  $("#loadMorePosts").addEventListener("click", () => loadFeed(true));
  $("#loadMoreExplore").addEventListener("click", () => loadExploreGallery(true));
  $("#exploreFilters").addEventListener("click", event => {
    const button = event.target.closest("[data-explore-kind]");
    if (!button) return;
    exploreKind = button.dataset.exploreKind || "all";
    $$("#exploreFilters button").forEach(item => item.classList.toggle("selected", item === button));
    exploreOffset = 0;
    loadExplore();
  });
  $("#exploreContentFilters").addEventListener("click", event => {
    const button = event.target.closest("[data-explore-content]");
    if (!button) return;
    exploreContentFilter = button.dataset.exploreContent || "all";
    $$("#exploreContentFilters button").forEach(item => item.classList.toggle("selected", item === button));
    exploreGalleryOffset = 0;
    void loadExploreGallery(false);
  });
  wireExploreActionSurface($("#exploreGallery"));
  wireExploreActionSurface($("#explorePeopleResults"));
  $("#exploreHashtags").addEventListener("click", event => {
    const button = event.target.closest("[data-explore-tag]");
    if (!button) return;
    $("#exploreSearch").value = button.dataset.exploreTag;
    loadExplore();
  });
  $("#searchButton").addEventListener("click", loadExplore);
  let exploreSearchTimer = null;
  $("#exploreSearch").addEventListener("input", () => {
    clearTimeout(exploreSearchTimer);
    exploreSearchTimer = setTimeout(loadExplore, 320);
  });
  $("#exploreSearch").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      clearTimeout(exploreSearchTimer);
      loadExplore();
    }
  });
  $("#openReportHelp").addEventListener("click", () => openModal("قوانین و گزارش تخلف",
    '<p class="modal-hint">پست‌ها و پیام‌های عمومی بدون تأیید قبلی منتشر می‌شوند. هر کاربر می‌تواند محتوای نامناسب را گزارش کند. مدیران پس از بررسی می‌توانند محتوا را مخفی یا حذف کنند، اخطار بدهند یا محدودیت اعمال کنند. گزارش‌دهنده به‌طور عمومی نمایش داده نمی‌شود.</p>'));
}

function openAuthModal(initialMode = "login") {
  if (!requireBackend()) return;
  openModal("ورود یا ساخت حساب", `
    <div class="auth-tabs"><button type="button" class="${initialMode === "login" ? "selected" : ""}" data-auth-mode="login">ورود</button><button type="button" class="${initialMode === "signup" ? "selected" : ""}" data-auth-mode="signup">ثبت‌نام</button></div>
    <div id="authFormHost"></div>
  `);
  const startingMode = initialMode === "signup" ? "signup" : "login";
  renderAuthForm(startingMode);
  window.OWJAnalytics?.track("auth_opened", startingMode);
  $$("#modalContent [data-auth-mode]").forEach(button => button.addEventListener("click", () => {
    $$("#modalContent [data-auth-mode]").forEach(item => item.classList.toggle("selected", item === button));
    renderAuthForm(button.dataset.authMode);
  }));
}
function renderAuthForm(mode) {
  const host = $("#authFormHost");
  if (!host) return;
  host.innerHTML = mode === "signup" ? `
    <form class="modal-form" id="authForm">
      <label>نام نمایشی<input name="display_name" required minlength="2" maxlength="40" placeholder="نام شما"></label>
      <label>نام کاربری<input name="username" required pattern="[A-Za-z0-9_]{3,24}" maxlength="24" placeholder="username"></label>
      <label>ایمیل<input name="email" type="email" required autocomplete="email" placeholder="name@example.com"></label>
      <label>رمز عبور<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="حداقل ۸ نویسه"></label>
      <button class="modal-submit" type="submit">ساخت حساب و ورود</button>
      <small class="modal-hint">اگر تأیید ایمیل در تنظیمات پروژه فعال باشد، لینک تأیید برایت ارسال می‌شود. از ایمیلی استفاده کن که به آن دسترسی داری.</small>
    </form>` : `
    <form class="modal-form" id="authForm">
      <div class="auth-method"><label><input type="radio" name="login_method" value="email" checked> ایمیل</label><label><input type="radio" name="login_method" value="username"> نام کاربری</label></div>
      <label id="loginIdentityLabel">ایمیل<input name="identity" required autocomplete="username" placeholder="name@example.com"></label>
      <label>رمز عبور<input name="password" type="password" required autocomplete="current-password"></label>
      <button class="modal-submit" type="submit">ورود به اوج</button>
      <button type="button" class="text-button" id="forgotPassword">بازیابی رمز عبور</button>
      <small class="modal-hint">اگر تأیید ایمیل در تنظیمات پروژه فعال باشد، ابتدا ایمیلت را تأیید کن.</small>
    </form>`;
  if (mode === "login") {
    $$('input[name="login_method"]', host).forEach(radio => radio.addEventListener("change", () => {
      const isEmail = radio.value === "email" && radio.checked;
      const label = $("#loginIdentityLabel", host);
      label.firstChild.textContent = isEmail ? "ایمیل" : "نام کاربری";
      $('input[name="identity"]', host).placeholder = isEmail ? "name@example.com" : "username";
    }));
    $("#forgotPassword", host).addEventListener("click", openForgotPassword);
  }
  $("#authForm", host).addEventListener("submit", event => {
    event.preventDefault();
    mode === "signup" ? signUp(event.currentTarget) : signIn(event.currentTarget);
  });
}
async function signUp(form) {
  if (!requireBackend()) return;
  const data = Object.fromEntries(new FormData(form));
  const username = String(data.username).trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return toast("نام کاربری باید ۳ تا ۲۴ حرف انگلیسی، عدد یا زیرخط باشد.", true);
  const { data: result, error } = await supabase.auth.signUp({
    email: String(data.email).trim(),
    password: String(data.password),
    options: { data: { display_name: String(data.display_name).trim(), username } },
  });
  if (error) return toast(error.message, true);
  if (!result.session) {
    void window.OWJAnalytics?.track("signup_completed", "email_confirmation_required");
    toast("حسابت ساخته شد. لینک تأیید را در صندوق ورودی یا هرزنامهٔ ایمیلت باز کن؛ سپس با همان اطلاعات وارد شو.");
    return;
  }
  session = result.session;
  currentUser = result.user;
  void window.OWJAnalytics?.track("signup_completed", "session_created");
  closeModal();
  await afterLogin();
  toast("به اوج خوش آمدی!");
}
async function signIn(form) {
  if (!requireBackend()) return;
  const data = Object.fromEntries(new FormData(form));
  const { data: response, error } = await supabase.functions.invoke("username-login", {
    body: { identity: String(data.identity).trim(), password: String(data.password) },
  });
  if (error || !response?.access_token || !response?.refresh_token) {
    const message = String(response?.error || error?.message || "");
    if (/banned|ban_duration|user is banned|مسدود|بن شده/i.test(message)) {
      location.href = "./appeal.html";
      return;
    }
    return toast(response?.error || "ورود ناموفق بود. نام کاربری/ایمیل و رمز عبور را بررسی کن.", true);
  }
  const sessionResult = await supabase.auth.setSession({
    access_token: response.access_token,
    refresh_token: response.refresh_token,
  });
  if (sessionResult.error) return toast("ساخت نشست کاربری ناموفق بود.", true);
  session = sessionResult.data.session;
  currentUser = sessionResult.data.user;
  closeModal();
  await afterLogin();
  toast("ورود با موفقیت انجام شد.");
}

function openForgotPassword() {
  openModal("بازیابی رمز عبور", `
    <form id="forgotForm" class="modal-form">
      <label>ایمیل حساب<input name="email" type="email" required placeholder="name@example.com"></label>
      <button class="modal-submit">ارسال لینک بازیابی</button>
      <small class="modal-hint">برای بازیابی باید به صندوق ایمیل واردشده دسترسی داشته باشی.</small>
    </form>`);
  $("#forgotForm").addEventListener("submit", async event => {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    const { error } = await supabase.auth.resetPasswordForEmail(String(email).trim(), {
      redirectTo: location.origin + location.pathname,
    });
    if (error) return toast(error.message, true);
    closeModal();
    toast("در صورت معتبر بودن آدرس، لینک بازیابی ارسال شد.");
  });
}
async function logout() {
  if (!backendReady()) return;
  const { error } = await supabase.auth.signOut();
  if (error) return toast(error.message, true);
  session = null;
  currentUser = null;
  profile = null;
  clearSignedUrlCache();
  clearProfileCache();
  applyUploadAccepts();
  if (activeRoomChannel) await supabase.removeChannel(activeRoomChannel);
  if (activeDirectChannel) await supabase.removeChannel(activeDirectChannel);
        if (notificationChannel) await supabase.removeChannel(notificationChannel);
        notificationChannel = null;
  activeRoomChannel = null;
  activeDirectChannel = null;
  activeRoomId = null;
  activeDirectConversationId = null;
  updateAuthHeader();
  await loadFeed();
  toast("از حساب خارج شدی.");
}
function updateAuthHeader() {
  const authButton = $("#authButton");
  const profileButton = $("#profileButton");
  authButton.hidden = !!currentUser;
  profileButton.hidden = !currentUser;
  if (currentUser) {
    $("#headerName").textContent = profile?.display_name || currentUser.email?.split("@")[0] || "کاربر اوج";
    $("#headerAvatar").textContent = initials(profile?.display_name);
    $("#composerAvatar").textContent = initials(profile?.display_name);
  } else {
    $("#composerAvatar").textContent = "ا";
  }
}
async function enforceAccountRestriction() {
  if (!currentUser) return false;
  const { data, error } = await supabase.from("user_restrictions")
    .select("id,reason,expires_at").eq("user_id", currentUser.id)
    .eq("scope", "account").is("revoked_at", null).order("created_at", { ascending: false }).limit(5);
  if (error) {
    console.warn("Account restriction check unavailable:", error.message);
    return false;
  }
  const active = (data || []).find(item => !item.expires_at || new Date(item.expires_at).getTime() > Date.now());
  if (!active) return false;
  await supabase.auth.signOut();
  session = null;
  currentUser = null;
  profile = null;
  location.href = "./appeal.html";
  return true;
}
async function afterLogin() {
  if (await enforceAccountRestriction()) return;
  await loadMyProfile();
  updateAuthHeader();
  await Promise.all([loadFeed(), loadStories(), loadRooms(), loadNotifications()]);
  subscribeNotifications();
}
async function loadMyProfile() {
  if (!currentUser) return null;
  const { data, error } = await supabase.from("profiles").select("id,username,display_name,bio,avatar_path,blue_tick,premium_tick,admin_tick,active_user,reputation,created_at,updated_at,profile_cover_path,avatar_preset_slug,avatar_frame_slug,profile_theme_slug,chat_theme_slug,message_effect_slug,is_private,premium_expires_at").eq("id", currentUser.id).maybeSingle();
  if (error) {
    console.error(error);
    profile = null;
    return null;
  }
  profile = data;
  if (data) cacheProfile(data);
  applyUploadAccepts();
  return profile;
}

function clearSignedUrlCache() {
  mediaCacheEpoch += 1;
  signedUrlCache.clear();
  signedUrlPending.clear();
}
function signedUrl(path, seconds = 3600) {
  if (!path || !supabase) return Promise.resolve("");
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 60_000) return Promise.resolve(cached.url);
  const pending = signedUrlPending.get(path);
  if (pending) return pending;
  const epoch = mediaCacheEpoch;
  const request = supabase.storage.from("owj-media").createSignedUrl(path, seconds)
    .then(({ data, error }) => {
      if (error || !data?.signedUrl) return "";
      if (epoch === mediaCacheEpoch) {
        signedUrlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + seconds * 1000 });
      }
      return data.signedUrl;
    })
    .catch(error => {
      console.warn("Media URL could not be refreshed:", error);
      return "";
    })
    .finally(() => {
      if (signedUrlPending.get(path) === request) signedUrlPending.delete(path);
    });
  signedUrlPending.set(path, request);
  return request;
}
async function compressImage(file) {
  if (!file || !file.type.startsWith("image/")) return file;
  if (file.type === "image/gif" || file.type === "image/svg+xml") return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const maxDimension = 1920;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("Canvas is unavailable.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.82));
    if (!blob) throw new Error("Image encoding failed.");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp", lastModified: Date.now() });
  } finally {
    bitmap.close?.();
  }
}
function uploadPath(userId, folder, file) {
  const extension = file.type === "image/webp" ? "webp" :
    file.type === "image/png" ? "png" :
    file.type === "image/jpeg" ? "jpg" :
    file.type === "video/mp4" ? "mp4" :
    file.type === "video/webm" ? "webm" : "bin";
  return `${userId}/${folder}/${crypto.randomUUID()}.${extension}`;
}
async function uploadMedia(file, folder) {
  if (!requireAuth() || !requireBackend()) throw new Error("ورود و اتصال لازم است.");
  if (!file) return null;
  const decision = getMediaDecision(file, isPremiumAccount());
  let media = file;
  if (decision.compress) {
    try {
      media = await compressImage(file);
    } catch (error) {
      console.error("Image optimization failed:", error);
      throw new Error("بهینه‌سازی عکس انجام نشد؛ فایل اصلی بدون فشرده‌سازی ارسال نشد.");
    }
  }
  if (media.size > decision.maxBytes) throw new Error("حجم فایل پس از پردازش از حد مجاز بیشتر است.");

  const formData = new FormData();
  formData.set("folder", folder);
  formData.set("file", media, media.name || "upload");

  const { data, error } = await supabase.functions.invoke("owj-media-upload", { body: formData });
  if (error) {
    let message = error.message || "آپلود امن رسانه انجام نشد.";
    try {
      const response = error.context;
      if (response instanceof Response) {
        const payload = await response.clone().json();
        if (payload?.error) message = String(payload.error);
      }
    } catch {
    }
    throw new Error(message);
  }
  if (!data?.path || !["image", "video"].includes(data.type)) {
    throw new Error("پاسخ سرور آپلود رسانه معتبر نیست.");
  }
  return { ...data, originalSize: file.size, preservedOriginal: decision.preserveOriginal };
}

function showFormError(form, message) {
  const el = $("[data-form-error]", form);
  if (el) el.textContent = message;
  else toast(message, true);
}
function openComposer(prefill = "") {
  if (!requireAuth()) return;
  pendingFile = null;
  openModal("ثبت گزارش در خراسان جنوبی", `
    <form class="modal-form" id="postForm">
      <label>شهر<select name="city" required>${cityOptions(selectedCommunityCity === "all" ? "" : selectedCommunityCity)}</select></label>
      <label>عنوان<input name="title" minlength="3" maxlength="100" required placeholder="مثلاً آسمان نیمه‌ابری در محلهٔ شما"></label>
      <label>توضیحات<textarea name="body" maxlength="1500" placeholder="چه چیزی مشاهده کردی؟"></textarea></label>
      <label>نوع گزارش<select name="kind">
        <option value="general">گزارش عمومی</option><option value="rain">بارش</option><option value="dust">گردوغبار</option><option value="snow">برف</option><option value="storm">طوفان یا باد شدید</option>
      </select></label>
      <label class="file-picker">＋ افزودن عکس یا ویدئو<input name="media" type="file" accept="${mediaAcceptForAccount()}" hidden></label>
      <div id="filePreview"></div>
      <small class="modal-hint" id="mediaEntitlementHint">${isPremiumAccount() ? "پرمیوم: عکس و ویدئو با حفظ فایل اصلی و بدون فشرده‌سازی اجباری." : "حساب عادی: متن و عکس؛ عکس برای نمایش سریع‌تر فشرده می‌شود. انتشار ویدئو ویژهٔ پرمیوم است."}</small>
      <label>محدودهٔ تقریبی (اختیاری)<input name="location_label" maxlength="100" placeholder="مثلاً شمال شهر / محلهٔ معلم"></label>
      <label>مخاطب<select name="visibility"><option value="public">همهٔ کاربران</option><option value="followers">دنبال‌کنندگان</option><option value="private">فقط من</option></select></label>
      <label class="poll-toggle"><input type="checkbox" name="enable_poll" id="enablePoll"> افزودن نظرسنجی به این پست</label>
      <div id="pollFields" hidden>
        <label>پرسش نظرسنجی<input name="poll_question" minlength="5" maxlength="120" placeholder="نظر شما دربارهٔ وضعیت هوا چیست؟"></label>
        <label>گزینهٔ اول<input name="poll_option_1" maxlength="60" placeholder="مثلاً آفتابی"></label>
        <label>گزینهٔ دوم<input name="poll_option_2" maxlength="60" placeholder="مثلاً نیمه‌ابری"></label>
        <label>گزینهٔ سوم (اختیاری)<input name="poll_option_3" maxlength="60" placeholder="مثلاً ابری"></label>
        <label>گزینهٔ چهارم (اختیاری)<input name="poll_option_4" maxlength="60" placeholder="مثلاً بارانی"></label>
        <label><input type="checkbox" name="poll_allow_multiple"> امکان انتخاب چند گزینه</label>
      </div>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit" type="submit">انتشار فوری</button>
      <small class="modal-hint">پست عمومی پس از ثبت بلافاصله نمایش داده می‌شود. در صورت گزارش تخلف، مدیر می‌تواند آن را بررسی یا مخفی کند.</small>
    </form>`);
  const form = $("#postForm");
  if (prefill === "weather") $('select[name="kind"]', form).value = "rain";
  if (prefill === "poll") {
    $("#enablePoll", form).checked = true;
    $("#pollFields", form).hidden = false;
  }
  $("#enablePoll", form).addEventListener("change", event => {
    $("#pollFields", form).hidden = !event.target.checked;
  });
  $('input[name="media"]', form).addEventListener("change", event => {
    pendingFile = event.target.files?.[0] ?? null;
    $("#filePreview").innerHTML = pendingFile
      ? `<small class="modal-hint">${esc(pendingFile.name)} · ${(pendingFile.size / 1024 / 1024).toFixed(1)} MB</small>`
      : "";
  });
  form.addEventListener("submit", submitPost);
}
async function prependPublishedPost(post, includePoll = false) {
  if (!post?.id || !post.author_id) return;
  const matchesCity = selectedCommunityCity === "all" ||
    post.city === selectedCommunityCity;
  const matchesKind = currentKind === "all" || post.kind === currentKind;
  if (!matchesCity || !matchesKind) {
    feedNeedsRefresh = true;
    return;
  }
  const container = $("#feedList");
  if (!container) {
    feedNeedsRefresh = true;
    return;
  }
  if (container.querySelector(`[data-post-id="${CSS.escape(post.id)}"]`)) return;
  const profiles = await loadProfiles([post.author_id]);
  let poll = null;
  if (includePoll) {
    const { data: pollRow, error: pollError } = await supabase.from("post_polls")
      .select("id,question,allow_multiple,ends_at").eq("post_id", post.id).maybeSingle();
    if (!pollError && pollRow) {
      const { data: options, error: optionsError } = await supabase.from("post_poll_options")
        .select("id,poll_id,option_text,position").eq("poll_id", pollRow.id).order("position");
      if (!optionsError) {
        poll = {
          ...pollRow,
          options: (options ?? []).map(option => ({ ...option, count: 0, selected: false })),
          myVotes: [],
        };
      }
    }
  }
  const cardHtml = await renderPost(
    post,
    profiles.get(post.author_id),
    0,
    false,
    [],
    new Map(),
    false,
    currentUser?.id === post.author_id,
    poll,
  );
  const hadCards = !!container.querySelector(".post-card");
  const oldScrollY = window.scrollY;
  container.querySelectorAll(".inline-empty").forEach(node => node.remove());
  container.insertAdjacentHTML("afterbegin", cardHtml);
  wirePostActions(container);
  feedOffset = hadCards ? feedOffset + 1 : 1;
  $("#postCount").textContent = String(feedOffset);
  const inserted = container.querySelector(`[data-post-id="${CSS.escape(post.id)}"]`);
  if (activeView === "feed" && oldScrollY > 0 && inserted) {
    const height = inserted.getBoundingClientRect().height + 13;
    window.scrollTo({ top: oldScrollY + height, behavior: "auto" });
  }
  feedNeedsRefresh = false;
}
async function submitPost(event) {
  event.preventDefault();
  if (!requireAuth() || !requireBackend()) return;
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const title = String(data.title).trim();
  if (!PROVINCE_CITY_NAMES.includes(String(data.city ?? ""))) return showFormError(form, "شهر محل گزارش را انتخاب کن.");
  if (title.length < 3) return showFormError(form, "عنوان حداقل باید ۳ نویسه باشد.");
  const button = $('button[type="submit"]', form);
  button.disabled = true;
  button.textContent = "در حال انتشار…";
  let media = null;
  try {
    const mediaFile = $('[name=media]', form)?.files?.[0] ?? null;
    if (mediaFile) media = await uploadMedia(mediaFile, "posts");
    const row = {
      author_id: currentUser.id,
      title,
      body: String(data.body ?? "").trim(),
      kind: String(data.kind || "general"),
      city: String(data.city),
      location_label: String(data.location_label ?? "").trim() || null,
      visibility: String(data.visibility || "public"),
      media_path: media?.path ?? null,
      media_type: media?.type ?? null,
      media_size_bytes: media?.size ?? null,
      status: "approved",
    };
    const { data: createdPost, error } = await supabase.from("posts").insert(row)
      .select("id,author_id,title,body,kind,city,location_label,media_path,media_type,media_size_bytes,status,visibility,comments_enabled,view_count,created_at,published_at,edited_at")
      .single();
    if (error) {
      if (media?.path) await supabase.storage.from("owj-media").remove([media.path]);
      throw error;
    }
    void window.OWJAnalytics?.track("post_published", "post");
    let pollWarning = false;
    if (data.enable_poll === "on") {
      const options = [data.poll_option_1, data.poll_option_2, data.poll_option_3, data.poll_option_4]
        .map(value => String(value ?? "").trim()).filter(Boolean);
      const { error: pollError } = await supabase.rpc("create_post_poll", {
        p_post_id: createdPost.id,
        p_question: String(data.poll_question ?? "").trim(),
        p_options: options,
        p_allow_multiple: data.poll_allow_multiple === "on",
        p_ends_at: null,
      });
      if (pollError) {
        pollWarning = true;
        console.warn("Poll creation:", pollError.message);
      }
    }
    pendingFile = null;
    closeModal();
    try {
      await prependPublishedPost(createdPost, data.enable_poll === "on" && !pollWarning);
    } catch (renderError) {
      console.warn("Post published but feed insertion failed:", renderError);
      feedNeedsRefresh = true;
    }
    toast(pollWarning ? "پست منتشر شد؛ اما نظرسنجی ثبت نشد. متن پرسش و حداقل دو گزینه را بررسی کن." : "گزارشت منتشر شد.");
  } catch (error) {
    console.error(error);
    showFormError(form, error.message || "انتشار گزارش انجام نشد.");
    button.disabled = false;
    button.textContent = "انتشار فوری";
  }
}
async function openStoryComposer() {
  if (!requireAuth() || !requireBackend()) return;
  openModal("افزودن استوری ۲۴ ساعته", `
    <form class="modal-form" id="storyForm">
      <label class="file-picker story-file-picker" for="storyMediaInput">＋ انتخاب عکس یا ویدئو</label>
      <input id="storyMediaInput" name="media" type="file" accept="${mediaAcceptForAccount()}" required style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">
      <div id="storyMediaPreview" class="story-media-preview" aria-live="polite">هنوز فایلی انتخاب نشده است.</div>
      <label>توضیح کوتاه<input name="caption" maxlength="300" placeholder="یک جمله دربارهٔ وضعیت آسمان"></label>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit" type="submit" disabled>انتشار استوری</button>
      <small class="modal-hint">استوری بعد از ۲۴ ساعت ناپدید می‌شود. ویدئو برای حساب پرمیوم فعال است.</small>
    </form>`);
  const form = $("#storyForm"), fileInput = $("#storyMediaInput", form);
  const preview = $("#storyMediaPreview", form), submit = $('button[type="submit"]', form);
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0] ?? null;
    preview.textContent = file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "هنوز فایلی انتخاب نشده است.";
    submit.disabled = !file;
    showFormError(form, "");
    if (!file) return;
    try {
      // getMediaDecision validates supported types and limits by throwing on invalid files.
      // It intentionally does not return an "allowed" flag.
      getMediaDecision(file, isPremiumAccount());
      submit.disabled = false;
    } catch (error) {
      showFormError(form, error?.message || "این نوع فایل برای حساب شما مجاز نیست.");
      submit.disabled = true;
    }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!requireAuth() || !requireBackend()) return;
    const file = fileInput.files?.[0] ?? null;
    if (!(file instanceof File) || !file.size) return showFormError(form, "ابتدا یک عکس یا ویدئوی معتبر انتخاب کن.");
    submit.disabled = true; submit.textContent = "در حال ارسال رسانه…";
    let media = null;
    try {
      media = await uploadMedia(file, "stories");
      if (!media?.path || !["image", "video"].includes(media.type)) throw new Error("پاسخ سرویس آپلود رسانه معتبر نیست.");
      submit.textContent = "در حال ثبت استوری…";
      const { data: story, error } = await supabase.from("stories").insert({
        author_id: currentUser.id, media_path: media.path, media_type: media.type,
        caption: String(new FormData(form).get("caption") ?? "").trim() || null,
        visibility: "public", status: "approved",
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }).select("id").single();
      if (error) throw error;
      if (!story?.id) throw new Error("ثبت استوری در پایگاه داده تأیید نشد.");
      closeModal(); await loadStories(); toast("استوری با موفقیت منتشر شد.");
    } catch (error) {
      console.error("OWJ story publish failed:", error);
      if (media?.path) {
        const { error: cleanupError } = await supabase.storage.from("owj-media").remove([media.path]);
        if (cleanupError) console.warn("Story media cleanup failed:", cleanupError.message);
      }
      showFormError(form, error.message || "انتشار استوری انجام نشد.");
      submit.disabled = false; submit.textContent = "انتشار استوری";
    }
  });
}
function clearProfileCache() {
  profileCacheEpoch += 1;
  profileCache.clear();
  profilePending.clear();
}
function cacheProfile(user) {
  if (!user?.id) return;
  profileCache.set(user.id, { value: user, expiresAt: Date.now() + PROFILE_CACHE_TTL_MS });
}
async function loadProfiles(userIds) {
  const ids = [...new Set((userIds ?? []).filter(Boolean))];
  if (!ids.length || !supabase) return new Map();
  const now = Date.now();
  const missing = [];
  const waits = [];
  for (const id of ids) {
    const cached = profileCache.get(id);
    if (cached && cached.expiresAt > now) continue;
    if (profilePending.has(id)) waits.push(profilePending.get(id));
    else missing.push(id);
  }
  if (missing.length) {
    let finishBatch;
    const batch = new Promise(resolve => { finishBatch = resolve; });
    const epoch = profileCacheEpoch;
    missing.forEach(id => profilePending.set(id, batch));
    try {
      const { data, error } = await supabase.from("profiles")
        .select("id,username,display_name,bio,avatar_path,blue_tick,premium_tick,premium_expires_at,admin_tick,active_user,reputation,avatar_frame_slug,avatar_preset_slug,chat_theme_slug,message_effect_slug,profile_cover_path,profile_theme_slug,is_private")
        .in("id", missing);
      if (error) {
        console.warn("Profile lookup:", error.message);
      } else if (epoch === profileCacheEpoch) {
        const found = new Map((data ?? []).map(item => [item.id, item]));
        missing.forEach(id => profileCache.set(id, {
          value: found.get(id) ?? null,
          expiresAt: Date.now() + PROFILE_CACHE_TTL_MS,
        }));
      }
    } catch (error) {
      console.warn("Profile lookup:", error?.message || error);
    } finally {
      missing.forEach(id => {
        if (profilePending.get(id) === batch) profilePending.delete(id);
      });
      finishBatch();
    }
    waits.push(batch);
  }
  if (waits.length) await Promise.all(waits);
  const result = new Map();
  for (const id of ids) {
    const cached = profileCache.get(id);
    if (cached && cached.expiresAt > Date.now() && cached.value) result.set(id, cached.value);
  }
  return result;
}
function ticksMarkup(user) {
  const ticks = [];
  if (user?.blue_tick) ticks.push('<span class="tick" title="تأییدشده">✓</span>');
  if (user?.admin_tick) ticks.push('<span class="tick admin" title="مدیر">◆</span>');
  if (isPremiumAccount(user)) ticks.push('<span class="tick premium" title="پرمیوم">✦</span>');
  if (user?.active_user) ticks.push('<span class="active-tag">فعال</span>');
  return ticks.join("");
}
async function avatarMarkup(user, sizeClass = "") {
  const url = user?.avatar_path ? await signedUrl(user.avatar_path) : "";
  const frame = user?.avatar_frame_slug ? esc(user.avatar_frame_slug) : "";
  const preset = user?.avatar_preset_slug ? esc(user.avatar_preset_slug) : "";
  return `<span class="avatar ${sizeClass} ${frame ? "frame-" + frame : ""} ${preset ? "preset-" + preset : ""}">${url ? `<img src="${esc(safeUrl(url))}" alt="">` : esc(initials(user?.display_name))}</span>`;
}

async function loadFeedPage(append = false, overrideKind = null, containerId = "feedList") {
  if (!requireBackend()) {
    if (containerId === "feedList") {
      $("#feedList").innerHTML = '<div class="inline-empty">برای نمایش فید زنده، اتصال دیتابیس اوج را بررسی کن.</div>';
    }
    return;
  }
  const isExplore = containerId === "exploreFeed";
  const kind = overrideKind ?? currentKind;
  const offset = isExplore ? exploreOffset : feedOffset;
  const requestVersion = isExplore ? exploreRequestVersion : 0;
  const exploreTerm = isExplore ? $("#exploreSearch").value.trim() : "";
  const container = $("#" + containerId);
  if (!container) return;
  if (!append) container.innerHTML = '<div class="loading-line">در حال دریافت گزارش‌ها…</div>';
  let query = supabase.from("posts")
    .select("id,author_id,title,body,kind,city,location_label,media_path,media_type,media_size_bytes,status,visibility,comments_enabled,view_count,created_at,published_at,edited_at")
    .eq("status", "approved").is("deleted_at", null)
    .order("published_at", { ascending: false })
    .range(append ? offset : 0, (append ? offset : 0) + PAGE_SIZE - 1);
  query = selectedCommunityCity === "all"
    ? query.in("city", PROVINCE_CITY_NAMES)
    : query.eq("city", selectedCommunityCity);
  if (isExplore) {
    query = query.eq("visibility", "public");
    const safeTerm = exploreTerm.replace(/[%,()]/g, " ").trim();
    const searchFilter = safeTerm
      ? `or(title.ilike.%${safeTerm}%,body.ilike.%${safeTerm}%)`
      : null;
    const freeMediaFilter = !isPremiumAccount()
      ? "or(media_type.is.null,media_type.neq.video)"
      : null;
    if (searchFilter && freeMediaFilter) {
      query = query.or(`and(${freeMediaFilter},${searchFilter})`);
    } else if (searchFilter || freeMediaFilter) {
      const filter = searchFilter || freeMediaFilter;
      query = query.or(filter.startsWith("or(") ? filter.slice(3, -1) : filter);
    }
  }
  if (kind && kind !== "all") query = query.eq("kind", kind);
  const { data, error } = await query;
  if (isExplore && requestVersion !== exploreRequestVersion) {
    exploreReloadPending = true;
    return;
  }
  if (error) {
    container.innerHTML = `<div class="inline-empty">دریافت گزارش‌ها ناموفق بود: ${esc(error.message)}</div>`;
    return;
  }
  const posts = data ?? [];
  if (!posts.length && !append) {
    container.innerHTML = '<div class="inline-empty">هنوز گزارشی منتشر نشده است. اولین گزارش شهر خودت را ثبت کن.</div>';
    if (isExplore) $("#loadMoreExplore").hidden = true;
    else {
      $("#loadMorePosts").hidden = true;
      $("#postCount").textContent = "۰";
    }
    return;
  }
  if (!append) {
    if (isExplore) exploreOffset = 0;
    else feedOffset = 0;
  }
  const postIds = posts.map(post => post.id);
  const [likesResult, commentsResult, myLikesResult, pollResult] = await Promise.all([
    supabase.from("post_likes").select("post_id,user_id").in("post_id", postIds),
    supabase.from("comments").select("id,post_id,author_id,body,created_at,edited_at").in("post_id", postIds).eq("status", "approved").is("deleted_at", null).order("created_at", { ascending: false }).limit(PAGE_SIZE * 6),
    currentUser ? supabase.from("post_likes").select("post_id").eq("user_id", currentUser.id).in("post_id", postIds) : Promise.resolve({ data: [], error: null }),
    supabase.from("post_polls").select("id,post_id,question,allow_multiple,ends_at").in("post_id", postIds),
  ]);
  const pollRows = pollResult.data ?? [];
  const pollIds = pollRows.map(poll => poll.id);
  const [pollOptionsResult, pollResults] = pollIds.length
    ? await Promise.all([
        supabase.from("post_poll_options").select("id,poll_id,option_text,position").in("poll_id", pollIds).order("position"),
        Promise.all(pollIds.map(pollId => supabase.rpc("get_owj_poll_results", { p_poll_id: pollId }))),
      ])
    : [{ data: [], error: null }, []];
  const likeCounts = new Map();
  for (const like of likesResult.data ?? []) likeCounts.set(like.post_id, (likeCounts.get(like.post_id) ?? 0) + 1);
  const commentsByPost = new Map();
  for (const comment of commentsResult.data ?? []) {
    const list = commentsByPost.get(comment.post_id) ?? [];
    if (list.length < 3) list.push(comment);
    commentsByPost.set(comment.post_id, list);
  }
  const myLikes = new Set((myLikesResult.data ?? []).map(item => item.post_id));
  const pollCounts = new Map();
  const myPollOptions = new Set();
  for (const result of pollResults ?? []) {
    const summary = result?.data;
    for (const option of summary?.options ?? []) pollCounts.set(option.id, Number(option.votes ?? 0));
    for (const optionId of summary?.my_votes ?? []) myPollOptions.add(optionId);
  }
  const pollsByPost = new Map();
  for (const poll of pollRows) {
    const options = (pollOptionsResult.data ?? []).filter(option => option.poll_id === poll.id)
      .map(option => ({ ...option, count: pollCounts.get(option.id) ?? 0, selected: myPollOptions.has(option.id) }));
    pollsByPost.set(poll.post_id, { ...poll, options, myVotes: options.filter(option => option.selected).map(option => option.id) });
  }
  const profiles = await loadProfiles([
    ...posts.map(post => post.author_id),
    ...(commentsResult.data ?? []).map(comment => comment.author_id),
  ]);
  const followResult = currentUser
    ? await supabase.from("user_follows").select("followed_id")
        .eq("follower_id", currentUser.id)
        .in("followed_id", [...new Set(posts.map(post => post.author_id).filter(id => id !== currentUser.id))])
    : { data: [], error: null };
  const followedIds = new Set((followResult.data ?? []).map(item => item.followed_id));
  const html = await Promise.all(posts.map(post => renderPost(
    post,
    profiles.get(post.author_id),
    likeCounts.get(post.id) ?? 0,
    myLikes.has(post.id),
    commentsByPost.get(post.id) ?? [],
    profiles,
    followedIds.has(post.author_id),
    currentUser?.id === post.author_id,
    pollsByPost.get(post.id) ?? null,
  )));
  if (append) container.insertAdjacentHTML("beforeend", html.join(""));
  else container.innerHTML = html.join("");
  const nextOffset = (append ? offset : 0) + posts.length;
  if (isExplore) {
    exploreOffset = nextOffset;
    $("#loadMoreExplore").hidden = posts.length < PAGE_SIZE;
  } else {
    feedOffset = nextOffset;
    feedNeedsRefresh = false;
    $("#loadMorePosts").hidden = posts.length < PAGE_SIZE;
    $("#postCount").textContent = String(feedOffset);
    await maybeRenderAd(posts.length);
  }
  wirePostActions(container);
}
async function loadFeed(append = false, overrideKind = null, containerId = "feedList") {
  if (loadingFeedViews.has(containerId)) return;
  loadingFeedViews.add(containerId);
  try {
    return await loadFeedPage(append, overrideKind, containerId);
  } finally {
    loadingFeedViews.delete(containerId);
    if (containerId === "exploreFeed" && exploreReloadPending) {
      exploreReloadPending = false;
      queueMicrotask(() => loadExplore());
    }
  }
}
function renderPoll(poll) {
  if (!poll?.options?.length) return "";
  const total = poll.options.reduce((sum, option) => sum + option.count, 0);
  const closed = poll.ends_at && new Date(poll.ends_at).getTime() <= Date.now();
  const lockedSingle = !poll.allow_multiple && poll.myVotes?.length > 0;
  return `
    <section class="post-poll" data-poll-id="${esc(poll.id)}" data-allow-multiple="${poll.allow_multiple ? "true" : "false"}" data-poll-closed="${closed ? "true" : "false"}">
      <div class="post-poll-head"><b>${esc(poll.question)}</b><small>${poll.allow_multiple ? "چندانتخابی" : "یک انتخاب"} ${closed ? "· پایان‌یافته" : ""}</small></div>
      ${poll.options.map(option => {
        const percent = total ? Math.round(option.count / total * 100) : 0;
        const disabled = closed || lockedSingle;
        return `<button class="poll-option ${option.selected ? "selected" : ""}" data-poll-vote data-poll-id="${esc(poll.id)}" data-option-id="${esc(option.id)}" ${disabled ? "disabled" : ""}>
          <span class="poll-bar" style="width:${percent}%"></span>
          <span class="poll-option-text">${esc(option.option_text)}</span>
          <span class="poll-count">${percent.toLocaleString("fa-IR")}٪ · ${option.count.toLocaleString("fa-IR")}</span>
        </button>`;
      }).join("")}
      <small class="poll-total">${total.toLocaleString("fa-IR")} رأی</small>
    </section>`;
}
async function renderPost(post, author, likes, liked, comments, commentProfiles = new Map(), isFollowing = false, isOwnPost = false, poll = null, isExploreDetail = false) {
  const mediaUrl = post.media_path ? await signedUrl(post.media_path) : "";
  const avatar = await avatarMarkup(author);
  const media = mediaUrl ? (post.media_type === "video"
    ? `<video class="post-video" src="${esc(safeUrl(mediaUrl))}" controls playsinline preload="metadata"></video>`
    : `<img class="post-media" src="${esc(safeUrl(mediaUrl))}" alt="${esc(post.title)}" loading="lazy" decoding="async">`) : "";
  const pollHtml = poll ? renderPoll(poll) : "";
  const commentsHtml = comments.map(comment => renderCommentLine(comment, commentProfiles.get(comment.author_id))).join("");
  return `
    <article class="post-card" data-post-id="${esc(post.id)}" data-author-id="${esc(post.author_id)}">
      <header class="post-author">
        <button type="button" class="profile-avatar-trigger" data-explore-profile="${esc(post.author_id)}" aria-label="نمایش پروفایل ${esc(author?.display_name || author?.username || "کاربر")}">${avatar}</button>
        <button type="button" class="post-author-meta post-author-profile" data-explore-profile="${esc(post.author_id)}">
          <b>${esc(author?.display_name || author?.username || "کاربر اوج")} ${ticksMarkup(author)}</b>
          <small>@${esc(author?.username || "owj_user")} · ${dateMetaMarkup(post.published_at || post.created_at, post.edited_at)}</small>
        </button>
        ${!isOwnPost ? `<button class="follow-user ${isFollowing ? "following" : ""}" data-user-id="${esc(post.author_id)}">${isFollowing ? "دنبال می‌کنی" : "دنبال‌کردن"}</button>` : ""}
        ${isOwnPost ? `<button class="post-report" data-delete-post="${esc(post.id)}" type="button">حذف پست</button>` : `<button class="more-button" data-report-type="post" data-report-id="${esc(post.id)}" aria-label="گزارش پست">•••</button>`}
      </header>
      <span class="post-kind">${esc(kindLabel(post.kind))}</span>
      <h3 class="post-title">${esc(post.title)}</h3>
      ${post.body ? `<p class="post-body">${esc(post.body)}</p>` : ""}
      ${media}
      ${(post.city || post.location_label) ? `<div class="post-location">⌖ ${esc(post.city || "خراسان جنوبی")}${post.location_label ? ` · ${esc(post.location_label)}` : ""}</div>` : ""}
      ${pollHtml}
      <div class="post-stats"><span>${likes.toLocaleString("fa-IR")} پسند</span><span>${comments.length.toLocaleString("fa-IR")} دیدگاه قابل نمایش</span></div>
      <div class="post-actions">
        <button class="like-post ${liked ? "liked" : ""}" data-post-id="${esc(post.id)}">${liked ? "♥" : "♡"} <span>پسندیدن</span></button>
        <button class="focus-comment" data-post-id="${esc(post.id)}">▢ <span>دیدگاه</span></button>
        <button class="share-post" data-post-id="${esc(post.id)}">↗ <span>اشتراک</span></button>
        <button class="save-post" data-post-id="${esc(post.id)}" title="ذخیره">⌑</button>
      </div>
      <div class="comment-preview">
        ${commentsHtml}
        ${post.comments_enabled === false ? '<p class="modal-hint">دیدگاه‌گذاری برای این پست غیرفعال است.</p>' : `<form class="comment-form" data-post-id="${esc(post.id)}"><input name="body" maxlength="1000" placeholder="دیدگاهت را بنویس…" required><button>ارسال</button></form>`}
      </div>
    </article>`;
}
function renderCommentLine(comment, author) {
  return `<div class="comment-line" data-comment-id="${esc(comment.id)}">
    <button type="button" class="comment-author-profile" data-explore-profile="${esc(comment.author_id)}">${esc(author?.display_name || author?.username || "کاربر اوج")} ${ticksMarkup(author)}</button>
    ${esc(comment.body)}
    <small class="comment-meta">${dateMetaMarkup(comment.created_at, comment.edited_at)}</small>
    ${currentUser?.id === comment.author_id ? `<button class="post-report" type="button" data-delete-comment="${esc(comment.id)}">حذف</button>` : `<button class="post-report" data-report-type="comment" data-report-id="${esc(comment.id)}" data-reported-user-id="${esc(comment.author_id)}">گزارش</button>`}
  </div>`;
}
function kindLabel(kind) {
  return ({ general: "گزارش محلی", rain: "بارش", dust: "گردوغبار", snow: "برف", storm: "باد و طوفان" })[kind] || "گزارش";
}
function wirePostActions(container = document) {
  $$(".like-post", container).forEach(button => {
    if (button.dataset.bound) return;
    button.dataset.bound = "1";
    button.addEventListener("click", () => toggleLike(button.dataset.postId, button));
  });
  $$(".comment-form", container).forEach(form => {
    if (form.dataset.bound) return;
    form.dataset.bound = "1";
    form.addEventListener("submit", submitComment);
  });
  $$(".focus-comment", container).forEach(button => button.addEventListener("click", () => {
    const form = `[data-post-id="${CSS.escape(button.dataset.postId)}"] .comment-form input`;
    $(form)?.focus();
  }));
  $$(".save-post", container).forEach(button => button.addEventListener("click", () => savePost(button.dataset.postId)));
  $$("[data-delete-post]", container).forEach(button => {
    if (button.dataset.deleteBound) return;
    button.dataset.deleteBound = "1";
    button.addEventListener("click", () => deleteOwnContent("post", button.dataset.deletePost, button));
  });
  $$("[data-delete-comment]", container).forEach(button => {
    if (button.dataset.deleteBound) return;
    button.dataset.deleteBound = "1";
    button.addEventListener("click", () => deleteOwnContent("comment", button.dataset.deleteComment, button));
  });
  $$("[data-poll-vote]", container).forEach(button => {
    if (button.dataset.pollBound) return;
    button.dataset.pollBound = "1";
    button.addEventListener("click", () => castPollVote(button));
  });
  $$(".share-post", container).forEach(button => button.addEventListener("click", () => sharePost(button.dataset.postId)));
  $$(".follow-user", container).forEach(button => {
    if (button.dataset.followBound) return;
    button.dataset.followBound = "1";
    button.addEventListener("click", () => toggleFollow(button.dataset.userId, button));
  });
  $$("[data-report-type]", container).forEach(button => {
    if (button.dataset.reportBound) return;
    button.dataset.reportBound = "1";
    button.addEventListener("click", () => openReport(
      button.dataset.reportType,
      button.dataset.reportId,
      button.dataset.reportedUserId || button.closest("[data-author-id]")?.dataset.authorId,
    ));
  });
}
async function toggleFollow(userId, button) {
  if (!requireAuth() || !requireBackend()) return;
  if (userId === currentUser.id) return;
  button.disabled = true;
  const following = button.classList.contains("following");
  const result = following
    ? await supabase.from("user_follows").delete().eq("follower_id", currentUser.id).eq("followed_id", userId)
    : await supabase.from("user_follows").insert({ follower_id: currentUser.id, followed_id: userId });
  button.disabled = false;
  if (result.error) {
    if (!following && result.error.code === "23505") {
      button.classList.add("following");
      button.textContent = "دنبال می‌کنی";
      return;
    }
    return toast(result.error.message, true);
  }
  button.classList.toggle("following", !following);
  button.textContent = following ? "دنبال‌کردن" : "دنبال می‌کنی";
  toast(following ? "دنبال‌کردن لغو شد." : "اکنون این گزارشگر را دنبال می‌کنی.");
}

async function toggleLike(postId, button) {
  if (!requireAuth() || !requireBackend()) return;
  button.disabled = true;
  const isLiked = button.classList.contains("liked");
  const operation = isLiked
    ? supabase.from("post_likes").delete().eq("post_id", postId).eq("user_id", currentUser.id)
    : supabase.from("post_likes").insert({ post_id: postId, user_id: currentUser.id });
  const { error } = await operation;
  button.disabled = false;
  if (error) return toast(error.message, true);
  button.classList.toggle("liked", !isLiked);
  button.innerHTML = (isLiked ? "♡" : "♥") + " <span>پسندیدن</span>";
  const card = button.closest(".post-card");
  const stats = $(".post-stats span", card);
  const count = Number(String(stats?.textContent ?? "0").replace(/[^0-9]/g, "")) || 0;
  if (stats) stats.textContent = Math.max(0, count + (isLiked ? -1 : 1)).toLocaleString("fa-IR") + " پسند";
}
async function prependCommentToCard(card, comment) {
  const preview = $(".comment-preview", card);
  if (!preview) return;
  const profiles = await loadProfiles([comment.author_id]);
  const markup = renderCommentLine(comment, profiles.get(comment.author_id));
  const form = $(".comment-form", preview);
  if (form) form.insertAdjacentHTML("beforebegin", markup);
  else preview.insertAdjacentHTML("afterbegin", markup);
  const rows = $$(".comment-line", preview);
  rows.slice(3).forEach(row => row.remove());
  const count = card.querySelectorAll(".comment-line").length;
  const stat = $(".post-stats span:nth-child(2)", card);
  if (stat) stat.textContent = count.toLocaleString("fa-IR") + " دیدگاه قابل نمایش";
}
async function submitComment(event) {
  event.preventDefault();
  if (!requireAuth() || !requireBackend()) return;
  const form = event.currentTarget;
  const body = String(new FormData(form).get("body") ?? "").trim();
  if (!body) return;
  const button = $("button", form);
  button.disabled = true;
  const { data: createdComment, error } = await supabase.from("comments").insert({
    post_id: form.dataset.postId,
    author_id: currentUser.id,
    body,
    status: "approved",
  }).select("id,post_id,author_id,body,created_at,edited_at").single();
  button.disabled = false;
  if (error) return toast(error.message, true);
  form.reset();
  const card = form.closest(".post-card");
  if (card && createdComment) await prependCommentToCard(card, createdComment);
  toast("دیدگاهت منتشر شد.");
}
async function deleteOwnContent(kind, id, button) {
  if (!requireAuth() || !requireBackend() || !id) return;
  const labels = { post: "این پست", comment: "این دیدگاه", chat_message: "این پیام" };
  if (!confirm(labels[kind] + " برای همه حذف شود؟")) return;
  if (button) button.disabled = true;
  try {
    const table = kind === "post" ? "posts" : kind === "comment" ? "comments" : "chat_messages";
    const patch = kind === "post" ? { deleted_at: new Date().toISOString() } :
      { deleted_at: new Date().toISOString(), body: kind === "comment" ? "این دیدگاه حذف شد." : "این پیام حذف شد." };
    const { data, error } = await supabase.from(table).update(patch)
      .eq("id", id).eq("author_id", currentUser.id).is("deleted_at", null)
      .select("id").maybeSingle();
    if (error) throw error;
    if (!data?.id) throw new Error("محتوا پیدا نشد یا اجازهٔ حذف آن را نداری.");
    if (kind === "post") $$("[data-post-id]").filter(node => node.dataset.postId === id).forEach(node => node.remove());
    else if (kind === "comment") $$("[data-comment-id]").filter(node => node.dataset.commentId === id).forEach(node => node.remove());
    else await loadRoomMessages();
    toast(kind === "post" ? "پست حذف شد." : kind === "comment" ? "دیدگاه حذف شد." : "پیام حذف شد.");
  } catch (error) {
    toast(error.message || "حذف انجام نشد.", true);
    if (button) button.disabled = false;
  }
}

async function savePost(postId) {
  if (!requireAuth() || !requireBackend()) return;
  const { error } = await supabase.from("post_saves").insert({ user_id: currentUser.id, post_id: postId });
  if (error && error.code !== "23505") return toast(error.message, true);
  toast("گزارش به ذخیره‌شده‌ها اضافه شد.");
}
async function sharePost(postId) {
  const url = new URL("./community.html#post-" + postId, location.href).href;
  try {
    if (navigator.share) await navigator.share({ title: "گزارش اوج", url });
    else await navigator.clipboard.writeText(url);
    toast("پیوند گزارش آمادهٔ اشتراک‌گذاری است.");
  } catch { /* User cancelled share. */ }
}

function openReport(targetType, targetId, reportedUserId = null) {
  if (!requireAuth() || !requireBackend()) return;
  const reasonOptions = REPORT_REASONS.map(([key, title]) => `<option value="${key}">${esc(title)}</option>`).join("");
  openModal("گزارش تخلف", `
    <form id="reportForm" class="modal-form">
      <label>دلیل گزارش<select name="reason" required>${reasonOptions}</select></label>
      <label>توضیحات تکمیلی (اختیاری)<textarea name="details" maxlength="1500" placeholder="جزئیات لازم برای بررسی…"></textarea></label>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit">ارسال محرمانهٔ گزارش</button>
      <small class="modal-hint">کد پیگیری پس از ثبت نمایش داده می‌شود. هویت گزارش‌دهنده برای عموم قابل مشاهده نیست.</small>
    </form>`);
  $("#reportForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const { data: report, error } = await supabase.from("content_reports").insert({
      reporter_id: currentUser.id,
      target_type: targetType,
      target_id: targetId,
      reported_user_id: reportedUserId,
      reason: data.reason,
      details: String(data.details ?? "").trim() || null,
      status: "new",
    }).select("tracking_code").single();
    if (error) return showFormError(form, error.message);
    closeModal();
    toast("گزارش ثبت شد · کد پیگیری: " + report.tracking_code);
  });
}

async function loadStories() {
  if (!backendReady()) {
    $("#storiesStrip").innerHTML = '<div class="inline-empty">بعد از اتصال دیتابیس، استوری‌های ۲۴ ساعتهٔ کاربران نمایش داده می‌شود.</div>';
    return;
  }
  const { data, error } = await supabase.from("stories")
    .select("id,author_id,media_path,media_type,caption,created_at,expires_at")
    .eq("status", "approved").gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false }).limit(24);
  if (error) {
    $("#storiesStrip").innerHTML = '<div class="inline-empty">دریافت استوری‌ها ناموفق بود.</div>';
    return;
  }
  const profiles = await loadProfiles((data ?? []).map(story => story.author_id));
  const items = await Promise.all((data ?? []).map(async story => {
    const author = profiles.get(story.author_id);
    const media = await signedUrl(story.media_path);
    return `<button class="story-item" data-story-id="${esc(story.id)}" data-story-author="${esc(story.author_id)}" data-story-type="${esc(story.media_type)}" data-story-url="${esc(media)}" data-story-caption="${esc(story.caption || "")}" data-story-created="${esc(story.created_at)}">
      <span class="story-ring"><span>${media ? `<img src="${esc(safeUrl(media))}" alt="">` : esc(initials(author?.display_name))}</span></span>
      <span>${esc(author?.display_name || "کاربر اوج")}</span>
    </button>`;
  }));
  $("#storiesStrip").innerHTML = `<button class="story-item" id="createStoryQuick"><span class="story-ring add"><span>＋</span></span><span>استوری من</span></button>` + (items.join("") || '<div class="inline-empty">هنوز استوری فعالی ثبت نشده است.</div>');
  $("#createStoryQuick").addEventListener("click", openStoryComposer);
  $$(".story-item[data-story-url]").forEach(button => button.addEventListener("click", async () => {
    const url = button.dataset.storyUrl;
    const caption = button.dataset.storyCaption;
    const storyId = button.dataset.storyId;
    const mediaHtml = button.dataset.storyType === "video"
      ? `<video class="preview-file" src="${esc(safeUrl(url))}" controls autoplay playsinline></video>`
      : `<img class="preview-file" src="${esc(safeUrl(url))}" alt="">`;
    openModal("استوری اوج", `${mediaHtml}<p class="modal-hint">${esc(caption)}</p><small class="chat-time">${dateMetaMarkup(button.dataset.storyCreated)}</small>`);
    if (currentUser && button.dataset.storyAuthor !== currentUser.id) {
      const { error } = await supabase.from("story_views").insert({ story_id: storyId, viewer_id: currentUser.id });
      if (error && error.code !== "23505") console.debug("Story view was not stored:", error.message);
    }
  }));
}

async function loadRooms() {
  if (!backendReady()) {
    $("#roomsList").innerHTML = '<div class="inline-empty">اتاق‌ها پس از اتصال دیتابیس نمایش داده می‌شوند.</div>';
    return;
  }
  const { data, error } = await supabase.from("chat_rooms")
    .select("id,slug,title,city,is_active")
    .eq("is_active", true).order("title");
  if (error) {
    $("#roomsList").innerHTML = '<div class="inline-empty">بارگذاری اتاق‌ها ناموفق بود.</div>';
    return;
  }
  $("#roomCount").textContent = String(data?.length ?? 0);
  $("#roomsList").innerHTML = (data ?? []).map(room => `
    <button class="room-option ${room.id === activeRoomId ? "active" : ""}" data-room-id="${esc(room.id)}">
      <span class="room-icon">${esc(initials(room.title))}</span><span><b>${esc(room.title)}</b><small>${esc(room.city || "خراسان جنوبی")}</small></span><span>›</span>
    </button>`).join("") || '<div class="inline-empty">اتاق فعالی موجود نیست.</div>';
  document.querySelectorAll(".room-option").forEach(button => button.addEventListener("click", () => selectRoom(button.dataset.roomId)));
  if (!currentUser) {
    $("#chatMessages").innerHTML = '<div class="inline-empty">اتاق‌ها عمومی‌اند؛ برای مشاهدهٔ تاریخچه و ارسال پیام وارد حساب شو.</div>';
    return;
  }
  if (!activeRoomId && data?.length) {
    // Open the room with the most recent published message so existing
    // conversations are visible on first load instead of opening an empty
    // alphabetically-first room.
    const { data: latestMessage } = await supabase.from("chat_messages")
      .select("room_id")
      .in("room_id", data.map(room => room.id))
      .eq("status", "approved")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const latestRoom = data.find(room => room.id === latestMessage?.room_id);
    const configuredCity = String(window.OWJ_CONFIG?.city ?? "").trim();
    const preferredCityRoom = data.find(room => room.city === configuredCity);
    selectRoom(latestRoom?.id || preferredCityRoom?.id || data[0].id);
  }
}
async function selectRoom(roomId) {
  if (!requireAuth()) return;
  activeRoomId = roomId;
  $$(".room-option").forEach(button => button.classList.toggle("active", button.dataset.roomId === roomId));
  const room = $$(".room-option").find(button => button.dataset.roomId === roomId);
  $("#activeRoomTitle").textContent = room ? $("b", room).textContent : "گفتگوی عمومی";
  $("#activeRoomDescription").textContent = "اتاق عمومی · انتشار فوری";
  if (activeRoomChannel) await supabase.removeChannel(activeRoomChannel);
  await loadRoomMessages();
  activeRoomChannel = supabase.channel("owj-room-" + roomId)
    .on("postgres_changes", {
      event: "INSERT", schema: "public", table: "chat_messages",
      filter: "room_id=eq." + roomId,
    }, () => loadRoomMessages())
    .subscribe();
}
async function loadRoomMessages() {
  if (!currentUser || !activeRoomId || !backendReady()) return;
  const { data, error } = await supabase.from("chat_messages")
    .select("id,room_id,author_id,body,status,created_at,media_path,media_type,deleted_at")
    .eq("room_id", activeRoomId).eq("status", "approved")
    .is("deleted_at", null).order("created_at", { ascending: true }).limit(100);
  if (error) {
    $("#chatMessages").innerHTML = '<div class="inline-empty">دریافت پیام‌ها ناموفق بود.</div>';
    return;
  }
  const profiles = await loadProfiles((data ?? []).map(message => message.author_id));
  const messages = await Promise.all((data ?? []).map(async message => {
    const author = profiles.get(message.author_id);
    const isMine = message.author_id === currentUser?.id;
    const avatar = await avatarMarkup(author);
    const media = message.media_path ? await signedUrl(message.media_path) : "";
    const mediaHtml = media ? (message.media_type === "video"
      ? `<video src="${esc(safeUrl(media))}" controls playsinline></video>`
      : `<img src="${esc(safeUrl(media))}" alt="تصویر پیام" loading="lazy">`) : "";
    const chatTheme = author?.chat_theme_slug ? "theme-" + esc(author.chat_theme_slug) : "";
    const messageEffect = author?.message_effect_slug ? "effect-" + esc(author.message_effect_slug) : "";
    return `
      <article class="chat-message ${isMine ? "mine" : ""}" data-message-id="${esc(message.id)}" data-author-id="${esc(message.author_id)}">
        <button type="button" class="profile-avatar-trigger chat-profile-avatar" data-explore-profile="${esc(message.author_id)}" aria-label="نمایش پروفایل ${esc(author?.display_name || "کاربر")}">${avatar}</button>
        <div class="chat-bubble-wrap">
          <button type="button" class="chat-bubble-author profile-name-trigger" data-explore-profile="${esc(message.author_id)}">${esc(author?.display_name || "کاربر اوج")} ${ticksMarkup(author)}</button>
          <div class="chat-bubble ${chatTheme} ${messageEffect}">${message.body ? esc(message.body) : ""}${mediaHtml}</div>
          <small class="chat-time">${dateMetaMarkup(message.created_at)} · ${isMine ? `<button class="post-report" data-delete-chat-message="${esc(message.id)}">حذف پیام</button>` : `<button class="post-report" data-chat-report="${esc(message.id)}" data-author="${esc(message.author_id)}">گزارش</button>`}</small>
        </div>
      </article>`;
  }));
  $("#chatMessages").innerHTML = messages.join("") || '<div class="inline-empty">هنوز پیامی در این اتاق ارسال نشده است.</div>';
  $$("[data-chat-report]").forEach(button => button.addEventListener("click", () =>
    openReport("chat_message", button.dataset.chatReport, button.dataset.author)));
  $$("[data-delete-chat-message]").forEach(button => button.addEventListener("click", () =>
    deleteOwnContent("chat_message", button.dataset.deleteChatMessage, button)));
  $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
}
async function sendChat(event) {
  event.preventDefault();
  if (!requireAuth() || !requireBackend()) return;
  if (!activeRoomId) return toast("ابتدا یک اتاق را انتخاب کن.", true);
  const text = $("#chatText").value.trim();
  const file = $("#chatImage").files?.[0] ?? null;
  if (!text && !file) return;
  const button = $("#sendChatButton");
  button.disabled = true;
  let media = null;
  try {
    if (file) media = await uploadMedia(file, "chat");
    const { error } = await supabase.from("chat_messages").insert({
      room_id: activeRoomId,
      author_id: currentUser.id,
      body: text,
      status: "approved",
      media_path: media?.path ?? null,
      media_type: media?.type ?? null,
      media_size_bytes: media?.size ?? null,
    });
    if (error) {
      if (media?.path) await supabase.storage.from("owj-media").remove([media.path]);
      throw error;
    }
    $("#chatText").value = "";
    $("#chatImage").value = "";
    // The active room subscription refreshes the message list after INSERT.
  } catch (error) {
    toast(error.message || "ارسال پیام ناموفق بود.", true);
  } finally {
    button.disabled = false;
  }
}


function switchChatMode(mode) {
  const direct = mode === "direct";
  $("#publicRoomsView").hidden = direct;
  $("#directMessagesView").hidden = !direct;
  $("#roomsModeButton").classList.toggle("selected", !direct);
  $("#directModeButton").classList.toggle("selected", direct);
  if (direct) {
    if (!requireAuth()) {
      $("#publicRoomsView").hidden = false;
      $("#directMessagesView").hidden = true;
      $("#roomsModeButton").classList.add("selected");
      $("#directModeButton").classList.remove("selected");
      return;
    }
    loadDirectConversations();
  }
}

async function loadDirectConversations() {
  if (!requireAuth() || !requireBackend()) return;
  const panel = $("#directConversationsList");
  panel.innerHTML = '<div class="loading-line">در حال دریافت گفتگوها…</div>';
  const { data: memberships, error } = await supabase.from("conversation_members")
    .select("conversation_id,role,joined_at")
    .eq("user_id", currentUser.id)
    .order("joined_at", { ascending: false })
    .limit(100);
  if (error) {
    panel.innerHTML = '<div class="inline-empty">دریافت گفتگوها ناموفق بود.</div>';
    return;
  }
  const ids = (memberships ?? []).map(item => item.conversation_id);
  if (!ids.length) {
    panel.innerHTML = '<div class="inline-empty">هنوز گفتگوی خصوصی نداری. از «گفتگوی جدید» استفاده کن.</div>';
    return;
  }
  const [{ data: conversations, error: conversationsError }, { data: members, error: membersError }] = await Promise.all([
    supabase.from("conversations").select("id,conversation_type,title,created_by,updated_at").in("id", ids).order("updated_at", { ascending: false }),
    supabase.from("conversation_members").select("conversation_id,user_id,role").in("conversation_id", ids),
  ]);
  if (conversationsError || membersError) {
    panel.innerHTML = '<div class="inline-empty">فهرست گفتگوها بارگذاری نشد.</div>';
    return;
  }
  const others = (members ?? []).filter(member => member.user_id !== currentUser.id);
  const profiles = await loadProfiles(others.map(member => member.user_id));
  const otherByConversation = new Map(others.map(member => [member.conversation_id, profiles.get(member.user_id)]));
  panel.innerHTML = (conversations ?? []).map(conversation => {
    const other = otherByConversation.get(conversation.id);
    const title = conversation.conversation_type === "group"
      ? conversation.title || "گروه اوج"
      : other?.display_name || "گفتگوی خصوصی";
    const sub = conversation.conversation_type === "group"
      ? "گفتگوی گروهی"
      : other?.username ? "@" + other.username : "پیام خصوصی";
    return `<button class="direct-conversation ${conversation.id === activeDirectConversationId ? "active" : ""}" data-direct-id="${esc(conversation.id)}" data-direct-title="${esc(title)}">
      <span class="avatar">${esc(initials(title))}</span>
      <span><b>${esc(title)}</b><small>${esc(sub)}</small></span><span>›</span>
    </button>`;
  }).join("") || '<div class="inline-empty">گفتگویی یافت نشد.</div>';
  $$(".direct-conversation", panel).forEach(button => button.addEventListener("click", () =>
    selectDirectConversation(button.dataset.directId, button.dataset.directTitle)));
}

function openNewDirectConversation() {
  if (!requireAuth() || !requireBackend()) return;
  openModal("شروع گفتگوی خصوصی", `
    <form class="modal-form" id="newDirectForm">
      <label>نام کاربری مخاطب<input name="username" required pattern="[A-Za-z0-9_]{3,24}" maxlength="24" placeholder="username"></label>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit">شروع گفتگو</button>
      <small class="modal-hint">فقط نام کاربری عمومی را وارد کن. اگر مخاطب تو را مسدود کرده باشد، ایجاد گفتگو امکان‌پذیر نیست.</small>
    </form>`);
  $("#newDirectForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const username = String(new FormData(form).get("username") || "").trim().toLowerCase();
    const { data: target, error: targetError } = await supabase.from("profiles")
      .select("id,username,display_name").eq("username", username).maybeSingle();
    if (targetError || !target) return showFormError(form, "کاربری با این نام پیدا نشد یا پروفایل خصوصی است.");
    if (target.id === currentUser.id) return showFormError(form, "نمی‌توانی با خودت گفتگو شروع کنی.");

    const { data: mine, error: mineError } = await supabase.from("conversation_members")
      .select("conversation_id").eq("user_id", currentUser.id).limit(100);
    if (mineError) return showFormError(form, mineError.message);
    const myIds = (mine ?? []).map(item => item.conversation_id);
    let existing = null;
    if (myIds.length) {
      const { data: counterpart, error: counterpartError } = await supabase.from("conversation_members")
        .select("conversation_id").in("conversation_id", myIds).eq("user_id", target.id);
      if (counterpartError) return showFormError(form, counterpartError.message);
      const counterpartSet = new Set((counterpart ?? []).map(item => item.conversation_id));
      const { data: candidates } = await supabase.from("conversations")
        .select("id,conversation_type").in("id", myIds).eq("conversation_type", "direct");
      existing = (candidates ?? []).find(item => counterpartSet.has(item.id)) ?? null;
    }
    if (existing) {
      closeModal();
      await loadDirectConversations();
      await selectDirectConversation(existing.id, target.display_name);
      return;
    }

    const { data: conversation, error: createError } = await supabase.from("conversations")
      .insert({ conversation_type: "direct", created_by: currentUser.id, title: null })
      .select("id").single();
    if (createError) return showFormError(form, createError.message);

    const { error: membersError } = await supabase.from("conversation_members").insert([
      { conversation_id: conversation.id, user_id: currentUser.id, role: "admin" },
      { conversation_id: conversation.id, user_id: target.id, role: "member" },
    ]);
    if (membersError) {
      await supabase.from("conversations").delete().eq("id", conversation.id);
      return showFormError(form, membersError.message);
    }
    closeModal();
    await loadDirectConversations();
    await selectDirectConversation(conversation.id, target.display_name);
    toast("گفتگوی خصوصی ساخته شد.");
  });
}

function openNewGroupConversation() {
  if (!requireAuth() || !requireBackend()) return;
  openModal("ساخت گروه جدید", `
    <form class="modal-form" id="newGroupForm">
      <label>نام گروه<input name="title" required minlength="3" maxlength="60" placeholder="مثلاً گزارشگران آب‌وهوای خراسان جنوبی"></label>
      <label>نام کاربری اعضا<input name="usernames" required placeholder="user_one, user_two"></label>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit">ساخت گروه</button>
      <small class="modal-hint">حداقل دو عضو دیگر وارد کن. اعضا با نام کاربری عمومی دعوت می‌شوند و فقط اعضای گروه می‌توانند پیام‌ها را ببینند.</small>
    </form>`);
  $("#newGroupForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const title = String(values.title || "").trim();
    const usernames = [...new Set(String(values.usernames || "")
      .split(/[،,\s]+/).map(value => value.trim().toLowerCase())
      .filter(value => value && value !== profile?.username))];
    if (title.length < 3 || title.length > 60) return showFormError(form, "نام گروه باید بین ۳ تا ۶۰ نویسه باشد.");
    if (usernames.length < 2 || usernames.length > 20) return showFormError(form, "برای ساخت گروه، نام کاربری حداقل دو و حداکثر ۲۰ عضو را وارد کن.");
    if (usernames.some(value => !/^[a-zA-Z0-9_]{3,24}$/.test(value))) return showFormError(form, "یکی از نام‌های کاربری معتبر نیست.");
    const { data: members, error: membersError } = await supabase.from("profiles")
      .select("id,username").in("username", usernames);
    if (membersError || (members ?? []).length !== usernames.length) {
      return showFormError(form, "همهٔ اعضا پیدا نشدند یا دسترسی به بعضی پروفایل‌ها خصوصی است.");
    }
    const { data: conversation, error: createError } = await supabase.from("conversations")
      .insert({ conversation_type: "group", title, created_by: currentUser.id })
      .select("id").single();
    if (createError) return showFormError(form, createError.message);
    const rows = [
      { conversation_id: conversation.id, user_id: currentUser.id, role: "admin" },
      ...(members ?? []).map(member => ({ conversation_id: conversation.id, user_id: member.id, role: "member" }))
    ];
    const { error: insertError } = await supabase.from("conversation_members").insert(rows);
    if (insertError) {
      await supabase.from("conversations").delete().eq("id", conversation.id);
      return showFormError(form, insertError.message);
    }
    closeModal();
    await loadDirectConversations();
    await selectDirectConversation(conversation.id, title);
    toast("گروه ساخته شد و اعضا اضافه شدند.");
  });
}

async function selectDirectConversation(conversationId, title = "گفتگوی خصوصی") {
  activeDirectConversationId = conversationId;
  $("#activeDirectTitle").textContent = title;
  $("#activeDirectDescription").textContent = "گفتگوی خصوصی · فقط اعضا";
  $$(".direct-conversation").forEach(button => button.classList.toggle("active", button.dataset.directId === conversationId));
  if (activeDirectChannel) await supabase.removeChannel(activeDirectChannel);
  await loadDirectMessages();
  activeDirectChannel = supabase.channel("owj-dm-" + conversationId)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "direct_messages",
      filter: "conversation_id=eq." + conversationId,
    }, () => loadDirectMessages())
    .subscribe();
}

async function loadDirectMessages() {
  if (!activeDirectConversationId || !backendReady()) return;
  const { data, error } = await supabase.from("direct_messages")
    .select("id,conversation_id,sender_id,body,media_path,media_type,created_at,edited_at,deleted_at")
    .eq("conversation_id", activeDirectConversationId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) {
    $("#directMessages").innerHTML = '<div class="inline-empty">دریافت پیام خصوصی ناموفق بود.</div>';
    return;
  }
  const profiles = await loadProfiles((data ?? []).map(message => message.sender_id));
  const html = await Promise.all((data ?? []).map(async message => {
    const author = profiles.get(message.sender_id);
    const mine = message.sender_id === currentUser.id;
    const avatar = await avatarMarkup(author);
    const media = message.media_path ? await signedUrl(message.media_path) : "";
    const mediaHtml = media ? (message.media_type === "video"
      ? `<video src="${esc(safeUrl(media))}" controls playsinline></video>`
      : `<img src="${esc(safeUrl(media))}" alt="پیوست پیام" loading="lazy">`) : "";
    const theme = author?.chat_theme_slug ? "theme-" + esc(author.chat_theme_slug) : "";
    const effect = author?.message_effect_slug ? "effect-" + esc(author.message_effect_slug) : "";
    return `<article class="chat-message ${mine ? "mine" : ""}" data-dm-id="${esc(message.id)}" data-dm-author="${esc(message.sender_id)}">
      <button type="button" class="profile-avatar-trigger chat-profile-avatar" data-explore-profile="${esc(message.sender_id)}" aria-label="نمایش پروفایل ${esc(author?.display_name || "کاربر")}">${avatar}</button>
      <div class="chat-bubble-wrap">
        <button type="button" class="chat-bubble-author profile-name-trigger" data-explore-profile="${esc(message.sender_id)}">${esc(author?.display_name || "کاربر اوج")} ${ticksMarkup(author)}</button>
        <div class="chat-bubble ${theme} ${effect}">${esc(message.body || "")}${mediaHtml}</div>
        <small class="chat-time">${dateMetaMarkup(message.created_at, message.edited_at)}</small>
        <div class="message-tools">
          ${mine ? `<button data-edit-dm="${esc(message.id)}" data-body="${esc(message.body || "")}">ویرایش</button><button data-delete-dm="${esc(message.id)}">حذف برای همه</button>` : ""}
          <button data-report-dm="${esc(message.id)}" data-author="${esc(message.sender_id)}">گزارش</button>
        </div>
      </div>
    </article>`;
  }));
  $("#directMessages").innerHTML = html.join("") || '<div class="inline-empty">هنوز پیامی در این گفتگو وجود ندارد.</div>';
  $$("[data-edit-dm]").forEach(button => button.addEventListener("click", () => editDirectMessage(button.dataset.editDm, button.dataset.body)));
  $$("[data-delete-dm]").forEach(button => button.addEventListener("click", () => deleteDirectMessage(button.dataset.deleteDm)));
  $$("[data-report-dm]").forEach(button => button.addEventListener("click", () =>
    openReport("direct_message", button.dataset.reportDm, button.dataset.author)));
  $("#directMessages").scrollTop = $("#directMessages").scrollHeight;
}

async function sendDirectMessage(event) {
  event.preventDefault();
  if (!requireAuth() || !requireBackend()) return;
  if (!activeDirectConversationId) return toast("ابتدا گفتگوی خصوصی را انتخاب کن.", true);
  const text = $("#directMessageText").value.trim();
  const file = $("#directMessageFile").files?.[0] ?? null;
  if (!text && !file) return;
  const button = $("#sendDirectMessageButton");
  button.disabled = true;
  let media = null;
  try {
    if (file) media = await uploadMedia(file, "chat");
    const { data: insertedMessage, error } = await supabase.from("direct_messages").insert({
      conversation_id: activeDirectConversationId,
      sender_id: currentUser.id,
      body: text,
      media_path: media?.path ?? null,
      media_type: media?.type ?? null,
    }).select("id").single();
    if (error) {
      if (media?.path) await supabase.storage.from("owj-media").remove([media.path]);
      throw error;
    }
    $("#directMessageText").value = "";
    $("#directMessageFile").value = "";
    // If this direct conversation includes the dedicated OWJ AI account, request one idempotent automatic reply.
    if (insertedMessage?.id && text) {
      try {
        const { data: botProfile } = await supabase.from("profiles").select("id").eq("username", "owj_ai").maybeSingle();
        if (botProfile?.id) {
          const { data: botMember } = await supabase.from("conversation_members").select("user_id")
            .eq("conversation_id", activeDirectConversationId).eq("user_id", botProfile.id).maybeSingle();
          if (botMember) {
            const { error: replyError } = await supabase.functions.invoke("owj-ai", {
              body: { action: "dm_auto_reply", conversation_id: activeDirectConversationId, message_id: insertedMessage.id, message: text }
            });
            if (replyError) console.warn("OWJ AI DM auto-reply unavailable", replyError.message);
          }
        }
      } catch (replyError) {
        console.warn("OWJ AI DM auto-reply request failed", replyError);
      }
    }
    // The active conversation subscription refreshes the message list after INSERT.
  } catch (error) {
    toast(error.message || "ارسال پیام خصوصی ناموفق بود.", true);
  } finally {
    button.disabled = false;
  }
}

async function editDirectMessage(messageId, currentBody) {
  const updated = prompt("متن ویرایش‌شدهٔ پیام:", currentBody || "");
  if (updated === null) return;
  if (!updated.trim()) return toast("پیام نمی‌تواند خالی باشد.", true);
  const { error } = await supabase.from("direct_messages")
    .update({ body: updated.trim(), edited_at: new Date().toISOString() })
    .eq("id", messageId).eq("sender_id", currentUser.id);
  if (error) return toast(error.message, true);
  await loadDirectMessages();
}
async function deleteDirectMessage(messageId) {
  if (!confirm("این پیام برای همهٔ اعضای گفتگو حذف شود؟")) return;
  const { error } = await supabase.from("direct_messages")
    .update({ deleted_at: new Date().toISOString(), body: "این پیام حذف شد." })
    .eq("id", messageId).eq("sender_id", currentUser.id);
  if (error) return toast(error.message, true);
  await loadDirectMessages();
}

async function loadSaved() {
  if (!requireAuth() || !requireBackend()) return;
  const { data, error } = await supabase.from("post_saves")
    .select("post_id").eq("user_id", currentUser.id).order("created_at", { ascending: false });
  if (error) {
    $("#savedFeed").innerHTML = '<div class="inline-empty">ذخیره‌شده‌ها دریافت نشد.</div>';
    return;
  }
  const ids = (data ?? []).map(item => item.post_id);
  if (!ids.length) {
    $("#savedFeed").innerHTML = '<div class="inline-empty">هنوز گزارشی ذخیره نکرده‌ای.</div>';
    return;
  }
  const { data: posts } = await supabase.from("posts").select("*").in("id", ids).eq("status", "approved");
  $("#savedFeed").innerHTML = (posts ?? []).map(post => `
    <article class="post-card"><b>${esc(post.title)}</b><p class="post-body">${esc(post.body)}</p><small class="chat-time">${esc(dateLabel(post.created_at))}</small></article>`).join("");
}
async function loadProfileView() {
  if (!requireAuth() || !requireBackend()) return;
  await loadMyProfile();
  if (!profile) {
    $("#profilePanel").innerHTML = '<div class="inline-empty">پروفایل بارگیری نشد.</div>';
    return;
  }
  const [postsResult, followersResult, followingResult] = await Promise.all([
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", currentUser.id),
    supabase.from("user_follows").select("follower_id", { count: "exact", head: true }).eq("followed_id", currentUser.id),
    supabase.from("user_follows").select("followed_id", { count: "exact", head: true }).eq("follower_id", currentUser.id),
  ]);
  const avatar = await avatarMarkup(profile);
  const themeClass = profile.profile_theme_slug ? "theme-" + esc(profile.profile_theme_slug) : "";
  $("#profilePanel").innerHTML = `
    <div class="profile-cover ${themeClass}"></div>
    <div class="profile-head">${avatar}<div class="profile-meta"><h2>${esc(profile.display_name)} ${ticksMarkup(profile)}</h2><p>@${esc(profile.username || "بدون‌نام‌کاربری")}</p></div></div>
    <p class="profile-bio">${esc(profile.bio || "هنوز توضیحی برای پروفایل ثبت نشده است.")}</p>
    <div class="profile-stats">
      <span><b>${Number(postsResult.count ?? 0).toLocaleString("fa-IR")}</b><small>پست</small></span>
      <span><b>${Number(followersResult.count ?? 0).toLocaleString("fa-IR")}</b><small>دنبال‌کننده</small></span>
      <span><b>${Number(followingResult.count ?? 0).toLocaleString("fa-IR")}</b><small>دنبال‌شونده</small></span>
      <span><b>${Number(profile.reputation ?? 0).toLocaleString("fa-IR")}</b><small>اعتبار</small></span>
    </div>
    <div class="profile-actions">
      <button class="secondary-button" id="profileBlueRequest">درخواست تیک آبی</button>
      <button class="secondary-button" id="profilePremiumRequest">درخواست پرمیوم</button>
      <button class="secondary-button" id="profileActiveRequest">درخواست کاربر فعال</button>
      <button class="text-button" id="profileLogout">خروج از حساب</button>
    </div>
    <div class="profile-actions ai-dm-preference">
      <label for="owjAiDmOptIn"><input id="owjAiDmOptIn" type="checkbox"> اجازهٔ دریافت پیام خصوصی از هوش مصنوعی اوج</label>
      <small id="owjAiDmPreferenceStatus">برای دریافت پیام آغازشده از سوی اوج، این گزینه را فعال کن. به گفتگوهایی که خودت شروع می‌کنی نیز پاسخ داده می‌شود.</small>
    </div>`;
  $("#profileBlueRequest").addEventListener("click", () => openAccountRequest("blue_tick"));
  $("#profilePremiumRequest").addEventListener("click", () => openAccountRequest("premium"));
  $("#profileActiveRequest").addEventListener("click", () => openAccountRequest("active_user"));
  $("#profileLogout").addEventListener("click", logout);
  const aiDmToggle = $("#owjAiDmOptIn");
  const aiDmStatus = $("#owjAiDmPreferenceStatus");
  const { data: aiDmPreference } = await supabase.from("owj_ai_dm_preferences")
    .select("allow_ai_messages").eq("user_id", currentUser.id).maybeSingle();
  aiDmToggle.checked = aiDmPreference?.allow_ai_messages === true;
  aiDmToggle.addEventListener("change", async () => {
    aiDmToggle.disabled = true;
    const { error: preferenceError } = await supabase.from("owj_ai_dm_preferences").upsert({
      user_id: currentUser.id, allow_ai_messages: aiDmToggle.checked, updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    aiDmToggle.disabled = false;
    if (preferenceError) {
      aiDmToggle.checked = !aiDmToggle.checked;
      aiDmStatus.textContent = "ذخیرهٔ تنظیمات انجام نشد. دوباره تلاش کن.";
      return toast("ذخیرهٔ اجازهٔ پیام خصوصی ناموفق بود.", true);
    }
    aiDmStatus.textContent = aiDmToggle.checked
      ? "دریافت پیام خصوصی از هوش مصنوعی اوج فعال است. هر زمان بخواهی می‌توانی خاموشش کنی."
      : "دریافت پیام آغازشده از سوی اوج غیرفعال است؛ پاسخ به گفتگویی که خودت شروع کنی همچنان ممکن است.";
  });
  const { data: myPosts } = await supabase.from("posts").select("*").eq("author_id", currentUser.id).order("created_at", { ascending: false }).limit(10);
  $("#myPosts").innerHTML = (myPosts ?? []).map(post => `
    <article class="post-card"><h3 class="post-title">${esc(post.title)}</h3><p class="post-body">${esc(post.body)}</p><small class="chat-time">${esc(dateLabel(post.created_at))} · ${esc(post.status)}</small></article>`).join("") || '<div class="inline-empty">هنوز پستی ثبت نکرده‌ای.</div>';
}
function openEditProfile() {
  if (!requireAuth() || !requireBackend()) return;
  if (!profile) return toast("پروفایل در دسترس نیست.", true);
  openModal("ویرایش پروفایل", `
    <form class="modal-form" id="editProfileForm">
      <label>نام نمایشی<input name="display_name" required minlength="2" maxlength="40" value="${esc(profile.display_name || "")}"></label>
      <label>نام کاربری<input name="username" required pattern="[A-Za-z0-9_]{3,24}" minlength="3" maxlength="24" value="${esc(profile.username || "")}"></label>
      <label>معرفی کوتاه<textarea name="bio" maxlength="300">${esc(profile.bio || "")}</textarea></label>
      <label>تصویر آواتار<input name="avatar_file" type="file" accept="image/jpeg,image/png,image/webp"></label>
      ${profile.avatar_path ? '<button type="button" class="secondary-button" id="removeAvatarButton">حذف تصویر پروفایل</button>' : ''}
      <label>کاور پروفایل<input name="cover_file" type="file" accept="image/*"></label>
      <label>حساب<select name="is_private"><option value="false">عمومی</option><option value="true" ${profile.is_private ? "selected" : ""}>خصوصی</option></select></label>
      <div data-form-error class="form-error"></div><button type="submit" class="modal-submit">ذخیرهٔ تغییرات</button>
    </form>`);
  $("#removeAvatarButton")?.addEventListener("click", async () => {
    const button = $("#removeAvatarButton");
    if (!profile?.avatar_path || !button) return;
    if (!confirm("تصویر پروفایل حذف شود؟")) return;
    button.disabled = true;
    try {
      const oldPath = profile.avatar_path;
      const { data: saved, error } = await supabase.from("profiles")
        .update({ avatar_path: null }).eq("id", currentUser.id)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!saved) throw new Error("حذف تصویر ذخیره نشد؛ دسترسی حساب را بررسی کن.");
      signedUrlCache.delete(oldPath);
      profileCache.delete(currentUser.id);
      await supabase.storage.from("owj-media").remove([oldPath]);
      closeModal();
      await loadMyProfile();
      await loadProfileView();
      updateAuthHeader();
      toast("تصویر پروفایل حذف شد.");
    } catch (error) {
      button.disabled = false;
      toast(error.message || "حذف تصویر انجام نشد.", true);
    }
  });
  $("#editProfileForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const username = String(data.username).trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(username)) return toast("نام کاربری معتبر نیست.", true);
    const changes = {
      display_name: String(data.display_name).trim(),
      username,
      bio: String(data.bio ?? "").trim(),
      is_private: data.is_private === "true",
    };
    try {
      if (data.avatar_file instanceof File && data.avatar_file.size) {
        const avatar = await uploadMedia(data.avatar_file, "avatars");
        changes.avatar_path = avatar.path;
      }
      if (data.cover_file instanceof File && data.cover_file.size) {
        const cover = await uploadMedia(data.cover_file, "covers");
        changes.profile_cover_path = cover.path;
      }
        const { data: savedProfile, error } = await supabase.from("profiles")
        .update(changes)
        .eq("id", currentUser.id)
        .select("id,display_name,username,bio")
        .maybeSingle();
      if (error) {
        if (error.code === "23505") throw new Error("این نام کاربری قبلاً توسط شخص دیگری انتخاب شده است.");
        throw error;
      }
      if (!savedProfile) throw new Error("پروفایل ذخیره نشد؛ دسترسی حساب یا اتصال را بررسی کن و دوباره تلاش کن.");
      closeModal();
      await loadMyProfile();
      await loadProfileView();
      updateAuthHeader();
      toast("پروفایل به‌روزرسانی شد.");
    } catch (error) {
      toast(error.message || "به‌روزرسانی پروفایل انجام نشد.", true);
    }
  });
}


async function loadLeague() {
  const leaderboard = $("#leagueLeaderboard");
  const progress = $("#leagueMyProgress");
  const badgesPanel = $("#leagueBadges");
  if (!backendReady()) {
    if (leaderboard) leaderboard.innerHTML = '<div class="inline-empty">اتصال لیگ در دسترس نیست.</div>';
    return;
  }
  const today = new Date();
  const weekStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  const weekKey = weekStart.toISOString().slice(0, 10);
  if (leaderboard) leaderboard.innerHTML = '<div class="loading-line">در حال دریافت رتبه‌بندی هفتگی…</div>';
  const { data: scores, error } = await supabase.from("league_public_leaderboard")
    .select("username,display_name,blue_tick,premium_tick,points,contribution_count,is_me")
    .eq("week_start", weekKey).order("points", { ascending: false }).limit(20);
  if (error) {
    if (leaderboard) leaderboard.innerHTML = '<div class="inline-empty">جدول لیگ بارگذاری نشد؛ اتصال را دوباره بررسی کن.</div>';
    return;
  }
  const rows = scores ?? [];
  const myRow = currentUser ? rows.find(item => item.is_me) : null;
  const myRank = currentUser ? rows.findIndex(item => item.is_me) + 1 : 0;
  if (progress) {
    if (!currentUser) {
      progress.innerHTML = '<article class="league-stat"><strong>—</strong><small>امتیاز هفتگی · برای دیدن پیشرفت وارد شو</small></article><article class="league-stat"><strong>۶</strong><small>سطح‌های لیگ</small></article><article class="league-stat"><strong>۲۸</strong><small>شهر در جامعهٔ اوج</small></article>';
    } else {
      await loadMyProfile();
      progress.innerHTML = `
        <article class="league-stat"><strong>${Number(myRow?.points ?? 0).toLocaleString("fa-IR")}</strong><small>امتیاز این هفته</small></article>
        <article class="league-stat"><strong>${myRank ? "#" + myRank.toLocaleString("fa-IR") : "—"}</strong><small>جایگاه هفتگی در بین ۲۰ نفر اول</small></article>
        <article class="league-stat"><strong>${Number(profile?.reputation ?? 0).toLocaleString("fa-IR")}</strong><small>اعتبار کلی حساب</small></article>`;
    }
  }
  if (leaderboard) {
    leaderboard.innerHTML = rows.map((item, index) => {
      const user = item;
      const name = user?.display_name || user?.username || "عضو اوج";
      const marks = [user?.blue_tick ? " ✓" : "", user?.premium_tick ? " ✦" : ""].join("");
      return `<article class="league-row"><span class="league-rank">${(index + 1).toLocaleString("fa-IR")}</span><span class="league-user"><b>${esc(name)}${marks}</b><small>@${esc(user?.username || "owj_member")} · ${Number(item.contribution_count || 0).toLocaleString("fa-IR")} مشارکت</small></span><strong class="league-points">${Number(item.points || 0).toLocaleString("fa-IR")} امتیاز</strong></article>`;
    }).join("") || '<div class="inline-empty">هنوز امتیاز هفتگی ثبت نشده؛ اولین مشارکت مفید را انجام بده.</div>';
  }
  if (badgesPanel) {
    if (!currentUser) {
      badgesPanel.innerHTML = '<div class="inline-empty">برای دیدن نشان‌های خودت وارد حساب شو.</div>';
    } else {
      const { data: owned } = await supabase.from("user_badges").select("badge_id").eq("user_id", currentUser.id);
      const badgeIds = [...new Set((owned ?? []).map(item => item.badge_id))];
      const { data: badges } = badgeIds.length
        ? await supabase.from("badges").select("id,title,description,icon").in("id", badgeIds).eq("active", true)
        : { data: [] };
      badgesPanel.innerHTML = (badges ?? []).map(item => `<article class="league-badge"><span>${esc(item.icon || "🏅")}</span><b>${esc(item.title)}</b><small>${esc(item.description || "نشان افتخار اوج")}</small></article>`).join("") || '<div class="inline-empty">هنوز نشانی نگرفته‌ای؛ با مشارکت مفید شروع کن.</div>';
    }
  }
}

async function openAccountRequest(type) {
  if (!requireAuth() || !requireBackend()) return;
  const title = type === "premium" ? "درخواست اوج پرمیوم" : type === "blue_tick" ? "درخواست تیک آبی" : "درخواست کاربر فعال";
  const requestType = type;
  const { data: existingRequests } = await supabase.from("account_requests")
    .select("id,status,created_at").eq("user_id", currentUser.id).eq("request_type", requestType)
    .order("created_at", { ascending: false }).limit(1);
  const existing = existingRequests?.[0];
  if (existing?.status === "pending") return toast("درخواست قبلی هنوز در صف بررسی مدیر است.");
  if (type === "premium" && profile?.premium_tick && (!profile.premium_expires_at || new Date(profile.premium_expires_at) > new Date())) return toast("حساب تو هم‌اکنون پرمیوم فعال دارد.");
  if (type === "blue_tick" && profile?.blue_tick) return toast("تیک آبی از قبل برای حسابت فعال است.");
  openModal(title, `
    <form class="modal-form" id="accountRequestForm">
      <label>دلیل درخواست<textarea name="reason" minlength="5" maxlength="1000" required placeholder="دربارهٔ فعالیت و دلیل درخواستت توضیح بده…"></textarea></label>
      <div data-form-error class="form-error"></div>
      <button class="modal-submit">ارسال برای بررسی مدیر</button>
      <small class="modal-hint">ارسال درخواست به‌معنای اعطای خودکار تیک یا پرمیوم نیست؛ نتیجه بعد از بررسی مدیر اعلام می‌شود.</small>
    </form>`);
  $("#accountRequestForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const reason = String(new FormData(form).get("reason") ?? "").trim();
    const { error } = await supabase.from("account_requests").insert({
      user_id: currentUser.id, request_type: requestType, reason, status: "pending",
    });
    if (error) return showFormError(form, error.message);
    closeModal();
    toast("درخواستت برای بررسی ثبت شد.");
  });
}


async function loadWeatherWatchlist() {
  const panel = $("#weatherWatchlist");
  const select = $("#watchlistCity");
  const form = $("#weatherWatchlistForm");
  if (!panel || !select || !form) return;
  const cities = Array.isArray(window.OWJ_CITIES) ? window.OWJ_CITIES : [];
  select.innerHTML = '<option value="">شهر را انتخاب کن</option>' + cities.map(city =>
    `<option value="${esc(city.id)}">${esc(city.name)}</option>`
  ).join("");
  if (!requireBackend()) {
    panel.innerHTML = '<div class="inline-empty">اتصال شهرهای ذخیره‌شده در دسترس نیست.</div>';
    return;
  }
  if (!currentUser) {
    panel.innerHTML = '<div class="inline-empty">برای ذخیره و مدیریت شهرها وارد حساب شو.</div>';
    form.hidden = true;
    return;
  }
  form.hidden = false;
  const [{ data: saved, error }, { data: ownProfile }] = await Promise.all([
    supabase.from("weather_saved_places").select("id,label,city,is_default,created_at").eq("user_id", currentUser.id).order("created_at", { ascending: true }),
    supabase.from("profiles").select("premium_tick,premium_expires_at").eq("id", currentUser.id).maybeSingle(),
  ]);
  if (error) {
    panel.innerHTML = '<div class="inline-empty">فهرست شهرها بارگذاری نشد.</div>';
    return;
  }
  const activePremium = !!ownProfile?.premium_tick && (!ownProfile.premium_expires_at || new Date(ownProfile.premium_expires_at) > new Date());
  const limit = activePremium ? 20 : 3;
  const items = saved ?? [];
  panel.innerHTML = `
    <div class="watchlist-meter"><span>${items.length.toLocaleString("fa-IR")} از ${limit.toLocaleString("fa-IR")} شهر ذخیره‌شده</span><span>${activePremium ? "پرمیوم فعال" : "حساب عادی"}</span></div>
    <div class="watchlist-progress"><i style="width:${Math.min(100, items.length / limit * 100)}%"></i></div>
    <div class="watchlist-list">${items.map(item => `<article class="watchlist-item"><span>📍</span><b>${esc(item.label || item.city)}</b>${item.is_default ? '<small>پیش‌فرض</small>' : ""}<button type="button" data-remove-watchlist="${esc(item.id)}" aria-label="حذف ${esc(item.city)}">×</button></article>`).join("") || '<div class="inline-empty">هنوز شهری ذخیره نکرده‌ای.</div>'}</div>`;
  select.disabled = items.length >= limit;
  form.querySelector("button[type=submit]").disabled = items.length >= limit;
  form.querySelector("button[type=submit]").textContent = items.length >= limit ? "ظرفیت تکمیل است" : "افزودن شهر +";
  $$("[data-remove-watchlist]", panel).forEach(button => button.addEventListener("click", async () => {
    const { error: removeError } = await supabase.from("weather_saved_places").delete().eq("id", button.dataset.removeWatchlist).eq("user_id", currentUser.id);
    if (removeError) return toast(removeError.message, true);
    toast("شهر از فهرستت حذف شد.");
    await loadWeatherWatchlist();
  }));
  form.onsubmit = async event => {
    event.preventDefault();
    const city = cities.find(item => item.id === select.value);
    if (!city) return toast("یک شهر معتبر انتخاب کن.", true);
    const { error: insertError } = await supabase.from("weather_saved_places").insert({
      user_id: currentUser.id,
      label: city.name,
      city: city.name,
      latitude: city.lat,
      longitude: city.lon,
      country: "ایران",
      timezone: "Asia/Tehran",
      is_default: false,
    });
    if (insertError) {
      const message = insertError.code === "23505" ? "این شهر قبلاً ذخیره شده است."
        : insertError.code === "23514" ? (activePremium ? "سقف ۲۰ شهر ذخیره‌شده تکمیل شده است." : "حساب عادی تا ۳ شهر می‌تواند ذخیره کند؛ پرمیوم تا ۲۰ شهر را پشتیبانی می‌کند.")
        : insertError.message;
      return toast(message, true);
    }
    toast("شهر به فهرست موردعلاقه‌ها اضافه شد.");
    await loadWeatherWatchlist();
  };
}

async function loadCosmetics() {
  await loadWeatherWatchlist();
  if (!backendReady()) {
    $("#cosmeticsGrid").innerHTML = '<div class="inline-empty">فروشگاه ظاهرها در دسترس نیست؛ اتصال دیتابیس را بررسی کن.</div>';
    return;
  }
  const { data, error } = await supabase.from("cosmetic_catalog")
    .select("id,slug,name,description,cosmetic_type,tier,is_animated,config")
    .eq("is_active", true).order("tier").order("name");
  if (error) {
    $("#cosmeticsGrid").innerHTML = '<div class="inline-empty">کاتالوگ دریافت نشد.</div>';
    return;
  }
  const { data: inventory } = currentUser
    ? await supabase.from("user_cosmetics").select("cosmetic_id").eq("user_id", currentUser.id)
    : { data: [] };
  const owned = new Set((inventory ?? []).map(item => item.cosmetic_id));
  const activePremium = !!profile?.premium_tick && (!profile.premium_expires_at || new Date(profile.premium_expires_at) > new Date());
  $("#cosmeticsGrid").innerHTML = (data ?? []).map(item => {
    const canUse = item.tier === "free" || activePremium || owned.has(item.id);
    const previewClass = item.is_animated ? "animated" : "";
    return `
      <article class="cosmetic-card">
        <div class="cosmetic-preview ${previewClass}">${esc(cosmeticIcon(item.cosmetic_type))}</div>
        <b>${esc(item.name)}</b><small>${esc(item.description || item.cosmetic_type)} · ${item.tier === "premium" ? "پرمیوم" : "رایگان"}</small>
        <button data-equip-cosmetic="${esc(item.id)}" ${!currentUser || !canUse ? "disabled" : ""}>${currentUser && canUse ? "انتخاب ظاهر" : item.tier === "premium" ? "ویژهٔ پرمیوم" : "ورود لازم است"}</button>
      </article>`;
  }).join("") || '<div class="inline-empty">موردی در کاتالوگ نیست.</div>';
  $$("[data-equip-cosmetic]").forEach(button => button.addEventListener("click", () => equipCosmetic(button.dataset.equipCosmetic, data)));
}
function cosmeticIcon(type) {
  return ({ avatar: "☺", avatar_frame: "◉", profile_theme: "☁", chat_theme: "▣", message_effect: "✧", sticker_pack: "❀" })[type] || "✦";
}
async function equipCosmetic(id, catalog) {
  const item = catalog.find(entry => entry.id === id);
  if (!item || !requireAuth()) return;
  if (!["avatar", "avatar_frame", "profile_theme", "chat_theme", "message_effect"].includes(item.cosmetic_type)) {
    return toast("این بسته هنوز انتخاب مستقیم ندارد.");
  }
  const { error } = await supabase.rpc("equip_profile_cosmetic", {
    p_cosmetic_id: id,
  });
  if (error) return toast(error.message, true);
  await loadMyProfile();
  toast("ظاهر انتخاب‌شده ذخیره شد.");
}

async function maybeRenderAd(postCount) {
  const feed = $("#feedList");
  const old = $(".ad-inline-card", feed);
  old?.remove();
  if (!feed) return;
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("ad_campaigns")
    .select("id,title,body,creative_path,destination_url,placement,target_city,starts_at,ends_at,premium_excluded")
    .eq("status", "approved").in("target_city", ["بیرجند", "همه شهرها"]).eq("placement", "feed_inline")
    .or(`starts_at.is.null,starts_at.lte.${now}`)
    .or(`ends_at.is.null,ends_at.gt.${now}`)
    .order("created_at", { ascending: false }).limit(10);
  if (error) { console.debug("Ad campaigns unavailable", error.message); return; }
  const isPremium = !!(profile?.premium_tick && (!profile.premium_expires_at || new Date(profile.premium_expires_at) > new Date()));
  const ad = (data || []).find(item => !isPremium || !item.premium_excluded);
  if (!ad) return;
  const image = ad.creative_path ? await signedUrl(ad.creative_path) : "";
  const markup = `<article class="ad-inline-card" data-ad-id="${esc(ad.id)}">
    <div class="ad-inline-art">${image ? `<img src="${esc(safeUrl(image))}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:13px">` : "☀"}</div>
    <div><small>محتوای حمایت‌شده</small><b>${esc(ad.title)}</b><p>${esc(ad.body || "")}</p></div>
    <a href="${esc(safeUrl(ad.destination_url || "#"))}" target="_blank" rel="noopener" class="ad-click">مشاهده ←</a>
  </article>`;
  const postCards = $(".post-card", feed);
  const insertionPoint = postCards[1] || postCards[0];
  if (insertionPoint) insertionPoint.insertAdjacentHTML("afterend", markup);
  else feed.insertAdjacentHTML("afterbegin", markup);
  recordAdEvent(ad.id, "impression", "feed_inline");
  $(".ad-click", feed)?.addEventListener("click", () => recordAdEvent(ad.id, "click", "feed_inline"), { once: true });
}
async function recordAdEvent(campaignId, eventType, placement) {
  if (!backendReady()) return;
  try {
    await supabase.functions.invoke("record-ad-event", {
      body: { campaign_id: campaignId, event_type: eventType, placement, idempotency_key: crypto.randomUUID() },
    });
  } catch (error) {
    console.debug("Ad metric was not recorded", error);
  }
}

async function loadNotifications() {
  const button = $("#notificationsButton");
  if (button && button.dataset.bound !== "true") {
    button.dataset.bound = "true";
    button.addEventListener("click", openNotifications);
  }
  if (!currentUser || !backendReady()) {
    $("#notificationDot")?.remove();
    return;
  }
  const { data, error } = await supabase.from("notifications")
    .select("id,event_type,title,body,created_at,read_at")
    .eq("recipient_id", currentUser.id)
    .order("created_at", { ascending: false }).limit(30);
  if (error) { console.warn("Notifications could not be loaded", error); return; }
  const unread = (data ?? []).filter(item => !item.read_at).length;
  $("#notificationDot")?.remove();
  if (button && unread) {
    const badge = document.createElement("span");
    badge.id = "notificationDot";
    badge.className = "notification-dot";
    badge.textContent = unread > 9 ? "۹+" : String(unread);
    badge.title = unread + " اعلان خوانده‌نشده";
    button.append(badge);
  }
}
function subscribeNotifications() {
  if (!currentUser || !supabase) return;
  if (notificationChannel) supabase.removeChannel(notificationChannel);
  notificationChannel = supabase.channel("owj-notifications-" + currentUser.id)
    .on("postgres_changes", {
      event: "INSERT", schema: "public", table: "notifications",
      filter: "recipient_id=eq." + currentUser.id,
    }, payload => {
      loadNotifications();
      const title = String(payload.new?.title ?? "اعلان جدید");
      toast(title.slice(0, 100));
    }).subscribe();
}
async function openNotifications() {
  if (!currentUser) { toast("برای مشاهدهٔ اعلانات ابتدا وارد شو.", true); return; }
  const { data, error } = await supabase.from("notifications")
    .select("id,event_type,title,body,created_at,read_at")
    .eq("recipient_id", currentUser.id)
    .order("created_at", { ascending: false }).limit(30);
  if (error) { toast("دریافت اعلانات ناموفق بود.", true); return; }
  const rows = data ?? [];
  openModal("اعلانات اوج", `
    <div class="notification-center">
      <div class="notification-toolbar"><span>${rows.filter(row => !row.read_at).length} اعلان خوانده‌نشده</span><button type="button" class="back" id="markAllNotificationsRead">خواندن همه</button></div>
      <div class="notification-list">${rows.length ? rows.map(row => `
        <article class="notification-item ${row.read_at ? "" : "unread"}">
          <div><b>${esc(row.title || "اعلان اوج")}</b><p>${esc(row.body || "")}</p><small>${esc(new Date(row.created_at).toLocaleString("fa-IR"))}</small></div>
          ${row.read_at ? "" : `<button type="button" data-notification-read="${esc(row.id)}">خواندم</button>`}
        </article>`).join("") : '<p class="inline-empty">هنوز اعلانی نداری.</p>'}</div>
    </div>`);
  $("#markAllNotificationsRead")?.addEventListener("click", async () => {
    const { error: updateError } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
      .eq("recipient_id", currentUser.id).is("read_at", null);
    if (updateError) return toast("علامت‌گذاری اعلانات ناموفق بود.", true);
    closeModal(); await loadNotifications(); toast("همهٔ اعلانات خوانده شدند.");
  });
  $$("[data-notification-read]").forEach(button => button.addEventListener("click", async () => {
    const { error: updateError } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
      .eq("id", button.dataset.notificationRead).eq("recipient_id", currentUser.id);
    if (updateError) return toast("به‌روزرسانی اعلان ناموفق بود.", true);
    await openNotifications(); await loadNotifications();
  }));
}
function wireChatForm() {
  $("#chatForm").addEventListener("submit", sendChat);
  $("#directMessageForm").addEventListener("submit", sendDirectMessage);
  $("#directMessageFile").addEventListener("change", () => {
    const file = $("#directMessageFile").files?.[0];
    if (file) toast("فایل انتخاب شد: " + file.name);
  });
  $("#roomsModeButton").addEventListener("click", () => switchChatMode("rooms"));
  $("#directModeButton").addEventListener("click", () => switchChatMode("direct"));
  $("#newDirectConversation").addEventListener("click", openNewDirectConversation);
  $("#newGroupConversation").addEventListener("click", openNewGroupConversation);
  $("#directConversationInfo").addEventListener("click", () => {
    if (activeDirectConversationId) openModal("حریم خصوصی گفتگو", '<p class="modal-hint">این گفتگو فقط برای اعضای آن قابل دسترسی است. می‌توانی پیام را گزارش کنی یا گفتگو را ترک کنی.</p>');
  });
  $("#chatImage").addEventListener("change", () => {
    const file = $("#chatImage").files?.[0];
    if (file) toast("فایل انتخاب شد: " + file.name);
  });
}
async function initWeatherMini() {
  try {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=33.7267&longitude=59.1804&current=temperature_2m,weather_code&timezone=Asia%2FTehran";
    const response = await fetch(url);
    if (!response.ok) return;
    const result = await response.json();
    $("#miniTemp").textContent = Math.round(result.current.temperature_2m) + "°";
    $("#miniWeatherText").textContent = weatherLabel(result.current.weather_code);
  } catch {
    $("#miniWeatherText").textContent = "برای جزئیات بیشتر صفحهٔ هواشناسی را ببین.";
  }
}
function weatherLabel(code) {
  if ([95,96,99].includes(code)) return "احتمال رعدوبرق";
  if ([71,73,75,77,85,86].includes(code)) return "شرایط برفی";
  if ([61,63,65,80,81,82].includes(code)) return "بارش باران";
  if ([45,48].includes(code)) return "مه‌آلود";
  if ([1,2,3].includes(code)) return "نیمه‌ابری تا ابری";
  return "آسمان صاف یا عمدتاً صاف";
}

function exploreSafeSearchTerm(value) {
  return String(value || "").replace(/[%_(),]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}
function exploreSkeletonMarkup() {
  return Array.from({length: 8}, (_, index) =>
    `<div class="explore-skeleton skeleton-${index % 4}" aria-hidden="true"></div>`
  ).join("");
}
async function renderExploreCard(post, author, likes = 0) {
  const mediaUrl = post.media_path ? await signedUrl(post.media_path) : "";
  let mediaMarkup = "";
  if (mediaUrl && post.media_type === "video") {
    mediaMarkup = `<video class="explore-card-video" src="${esc(safeUrl(mediaUrl))}" muted playsinline preload="metadata"></video><span class="explore-video-badge">▶ ویدئو</span>`;
  } else if (mediaUrl) {
    mediaMarkup = `<img class="explore-card-image" src="${esc(safeUrl(mediaUrl))}" alt="${esc(post.title || "تصویر پست")}" loading="lazy" decoding="async">`;
  } else {
    mediaMarkup = `<div class="explore-text-art"><span>☁</span><b>${esc(kindLabel(post.kind))}</b></div>`;
  }
  const displayName = author?.display_name || author?.username || "کاربر اوج";
  const title = post.title || post.body || "پست بدون عنوان";
  const snippet = post.body && post.title ? post.body : "";
  return `<article class="explore-card" data-explore-post="${esc(post.id)}">
    <button class="explore-card-open" type="button" data-explore-post="${esc(post.id)}" aria-label="نمایش پست ${esc(title)}">
      <span class="explore-card-media ${mediaUrl ? "" : "text-only"}">${mediaMarkup}</span>
      <span class="explore-card-copy"><span class="explore-card-kind">${esc(kindLabel(post.kind))}</span><b>${esc(title)}</b>${snippet ? `<small>${esc(snippet.slice(0,110))}${snippet.length>110?"…":""}</small>` : ""}</span>
    </button>
    <div class="explore-card-meta"><button type="button" data-explore-profile="${esc(post.author_id)}">${esc(displayName)}</button><span>♥ ${Number(likes).toLocaleString("fa-IR")}</span></div>
  </article>`;
}
function renderExploreHashtags(posts) {
  const host = $("#exploreHashtags");
  if (!host) return;
  const counts = new Map();
  for (const post of posts) {
    const text = `${post.title || ""} ${post.body || ""}`;
    for (const tag of text.match(/#[\p{L}\d_]{2,30}/gu) || []) counts.set(tag,(counts.get(tag)||0)+1);
  }
  const tags = [...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12);
  host.innerHTML = tags.length
    ? `<span class="explore-hashtag-label">موضوعات واقعی پست‌ها</span>` + tags.map(([tag,count]) =>
        `<button type="button" data-explore-tag="${esc(tag)}">${esc(tag)} <small>${count.toLocaleString("fa-IR")}</small></button>`
      ).join("")
    : "";
}
async function loadExploreGallery(append = false) {
  const grid = $("#exploreGallery");
  if (!grid) return;
  if (!backendReady()) {
    grid.innerHTML = '<div class="inline-empty explore-empty">برای نمایش محتوای واقعی، اتصال دیتابیس اوج را بررسی کن.</div>';
    return;
  }
  if (exploreGalleryLoading) { exploreGalleryReloadPending = true; return; }
  exploreGalleryLoading = true;
  const requestVersion = ++exploreGalleryRequestVersion;
  const offset = append ? exploreGalleryOffset : 0;
  const term = exploreSafeSearchTerm($("#exploreSearch")?.value);
  if (!append) {
    exploreGalleryItems = [];
    exploreGalleryOffset = 0;
    grid.innerHTML = exploreSkeletonMarkup();
  }
  try {
    if (exploreContentFilter === "videos" && !isPremiumAccount()) {
      grid.innerHTML = '<div class="explore-empty-state"><span>▶</span><b>ویدئوها در اوج پرمیوم</b><p>برای مشاهدهٔ ویدئوهای کاربران، دسترسی پرمیوم لازم است.</p><button type="button" class="secondary-button" id="openExplorePremium">مشاهدهٔ امکانات پرمیوم</button></div>';
      $("#openExplorePremium")?.addEventListener("click",()=>switchView("premium"));
      $("#loadMoreExplore").hidden = true;
      exploreGalleryItems = [];
      return;
    }
    let query = supabase.from("posts")
      .select("id,author_id,title,body,kind,city,location_label,media_path,media_type,media_size_bytes,status,visibility,comments_enabled,view_count,created_at,published_at,edited_at")
      .eq("status", "approved").is("deleted_at", null).eq("visibility", "public");
    query = selectedCommunityCity === "all" ? query.in("city", PROVINCE_CITY_NAMES) : query.eq("city", selectedCommunityCity);
    if (exploreKind && exploreKind !== "all") query = query.eq("kind", exploreKind);
    if (exploreContentFilter === "images") query = query.eq("media_type", "image").not("media_path", "is", null);
    if (exploreContentFilter === "videos") query = query.eq("media_type", "video").not("media_path", "is", null);
    if (!isPremiumAccount() && exploreContentFilter !== "videos") query = query.or("media_type.is.null,media_type.neq.video");
    if (term) query = query.or(`title.ilike.%${term}%,body.ilike.%${term}%`);
    query = query.order(exploreContentFilter === "popular" ? "view_count" : "published_at",{ascending:false})
      .range(offset,offset+EXPLORE_PAGE_SIZE-1);
    const {data,error}=await query;
    if(requestVersion!==exploreGalleryRequestVersion)return;
    if(error)throw error;
    const posts=data||[];
    const seen=new Set(append?exploreGalleryItems.map(item=>item.id):[]);
    const uniquePosts=posts.filter(post=>!seen.has(post.id));
    if(!append)exploreGalleryItems=[];
    exploreGalleryItems=exploreGalleryItems.concat(uniquePosts);
    exploreGalleryOffset=offset+posts.length;
    renderExploreHashtags(exploreGalleryItems);
    if(!exploreGalleryItems.length){
      grid.innerHTML=`<div class="explore-empty-state"><span>⌕</span><b>محتوایی پیدا نشد</b><p>${term?"با این عبارت نتیجه‌ای در پست‌های عمومی پیدا نکردیم.":"هنوز پست عمومی واجد شرایطی برای این فیلتر وجود ندارد."}</p><button type="button" class="secondary-button" id="retryExploreGallery">تلاش دوباره</button></div>`;
      $("#retryExploreGallery")?.addEventListener("click",()=>loadExploreGallery(false));
      $("#loadMoreExplore").hidden=true;
      return;
    }
    const ids=uniquePosts.map(post=>post.id);
    const [profiles,likesResult]=await Promise.all([
      loadProfiles(uniquePosts.map(post=>post.author_id)),
      ids.length?supabase.from("post_likes").select("post_id,user_id").in("post_id",ids):Promise.resolve({data:[],error:null})
    ]);
    if(requestVersion!==exploreGalleryRequestVersion)return;
    const likeCounts=new Map();
    for(const like of likesResult.data||[])likeCounts.set(like.post_id,(likeCounts.get(like.post_id)||0)+1);
    const cards=await Promise.all(uniquePosts.map(post=>renderExploreCard(post,profiles.get(post.author_id),likeCounts.get(post.id)||0)));
    if(requestVersion!==exploreGalleryRequestVersion)return;
    if(append)grid.insertAdjacentHTML("beforeend",cards.join(""));
    else grid.innerHTML=cards.join("");
    $("#loadMoreExplore").hidden=posts.length<EXPLORE_PAGE_SIZE;
  }catch(error){
    console.error("Explore gallery:",error);
    if(!append&&!exploreGalleryItems.length){
      grid.innerHTML=`<div class="explore-empty-state error"><span>!</span><b>دریافت اکسپلور ناموفق بود</b><p>${esc(error.message||"خطا در دریافت اطلاعات.")}</p><button type="button" class="secondary-button" id="retryExploreGallery">تلاش دوباره</button></div>`;
      $("#retryExploreGallery")?.addEventListener("click",()=>loadExploreGallery(false));
    }else toast("بارگذاری مطالب بیشتر انجام نشد.",true);
  }finally{
    exploreGalleryLoading=false;
    if(exploreGalleryReloadPending){
      exploreGalleryReloadPending=false;
      queueMicrotask(()=>loadExploreGallery(false));
    }
  }
}
async function loadExplorePeople(termValue) {
  const host=$("#explorePeopleResults");
  if(!host)return;
  const term=exploreSafeSearchTerm(termValue);
  const requestVersion=++explorePeopleRequestVersion;
  if(!term||!backendReady()){host.hidden=true;host.innerHTML="";return;}
  host.hidden=false;
  host.innerHTML='<div class="loading-line">در حال جست‌وجوی کاربران…</div>';
  const {data,error}=await supabase.from("profiles")
    .select("id,username,display_name,bio,avatar_path,blue_tick,premium_tick,premium_expires_at,admin_tick,active_user,reputation,avatar_frame_slug,is_private")
    .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`).limit(8);
  if(requestVersion!==explorePeopleRequestVersion)return;
  if(error){host.innerHTML='<div class="explore-people-message">جست‌وجوی کاربران در حال حاضر در دسترس نیست.</div>';return;}
  const users=data||[];
  if(!users.length){host.innerHTML='<div class="explore-people-message">کاربری با این عبارت پیدا نشد.</div>';return;}
  const rows=await Promise.all(users.map(async user=>`<button class="explore-user-hit" type="button" data-explore-profile="${esc(user.id)}">
    ${await avatarMarkup(user,"explore-user-avatar")}
    <span><b>${esc(user.display_name||user.username||"کاربر اوج")} ${ticksMarkup(user)}</b><small>@${esc(user.username||"بدون‌نام‌کاربری")}</small></span><i>نمایش پروفایل ←</i>
  </button>`));
  if(requestVersion!==explorePeopleRequestVersion)return;
  host.innerHTML=rows.join("");
}
function wireExploreActionSurface(surface) {
  if(!surface||surface.dataset.exploreActionsBound)return;
  surface.dataset.exploreActionsBound="1";
  surface.addEventListener("click",event=>{
    const tagButton=event.target.closest("[data-explore-tag]");
    if(tagButton){$("#exploreSearch").value=tagButton.dataset.exploreTag||"";void loadExplore();return;}
    const postButton=event.target.closest("[data-explore-post]");
    if(postButton){event.preventDefault();void openExplorePostDetail(postButton.dataset.explorePost);}
  });
}
async function openExplorePostDetail(postId) {
  if(!backendReady())return;
  openModal("جزئیات پست",'<div class="loading-line">در حال دریافت پست…</div>');
  $(".modal-card")?.classList.add("explore-detail-dialog");
  const {data:post,error}=await supabase.from("posts")
    .select("id,author_id,title,body,kind,city,location_label,media_path,media_type,media_size_bytes,status,visibility,comments_enabled,view_count,created_at,published_at,edited_at")
    .eq("id",postId).eq("status","approved").is("deleted_at",null).eq("visibility","public").maybeSingle();
  if(post?.media_type==="video"&&!isPremiumAccount()){closeModal();toast("نمایش ویدئو به دسترسی پرمیوم نیاز دارد.",true);return;}
  if(error||!post){$("#modalContent").innerHTML='<div class="explore-empty-state"><b>این پست در دسترس نیست</b><p>ممکن است حذف شده یا دسترسی نمایش آن تغییر کرده باشد.</p></div>';return;}
  const [likesResult,commentsResult,myLikeResult,profiles]=await Promise.all([
    supabase.from("post_likes").select("post_id,user_id").eq("post_id",post.id),
    supabase.from("comments").select("id,post_id,author_id,body,created_at,edited_at").eq("post_id",post.id).eq("status","approved").is("deleted_at",null).order("created_at",{ascending:false}).limit(30),
    currentUser?supabase.from("post_likes").select("post_id").eq("post_id",post.id).eq("user_id",currentUser.id).maybeSingle():Promise.resolve({data:null,error:null}),
    loadProfiles([post.author_id])
  ]);
  const commentRows=commentsResult.data||[];
  const commentProfiles=await loadProfiles(commentRows.map(item=>item.author_id));
  for(const [id,value] of profiles)commentProfiles.set(id,value);
  const {data:followRows}=currentUser&&currentUser.id!==post.author_id
    ?await supabase.from("user_follows").select("followed_id").eq("follower_id",currentUser.id).eq("followed_id",post.author_id)
    :{data:[]};
  const cardsIndex=exploreGalleryItems.findIndex(item=>item.id===post.id);
  const prevId=cardsIndex>0?exploreGalleryItems[cardsIndex-1].id:null;
  const nextId=cardsIndex>=0&&cardsIndex<exploreGalleryItems.length-1?exploreGalleryItems[cardsIndex+1].id:null;
  const rendered=await renderPost(post,profiles.get(post.author_id),(likesResult.data||[]).length,!!myLikeResult.data,
    commentRows,commentProfiles,!!(followRows||[]).length,!!(currentUser&&currentUser.id===post.author_id),null,true);
  $("#modalTitle").textContent=post.title||"جزئیات پست";
  $("#modalContent").innerHTML=`<div class="explore-detail-shell">
    <nav class="explore-detail-navigation" aria-label="جابجایی بین پست‌ها">
      <button type="button" data-explore-nav="prev" ${prevId?"":"disabled"}>پست قبلی</button>
      <span>${cardsIndex>=0?`${(cardsIndex+1).toLocaleString("fa-IR")} از ${exploreGalleryItems.length.toLocaleString("fa-IR")}`:"نمایش پست"}</span>
      <button type="button" data-explore-nav="next" ${nextId?"":"disabled"}>پست بعدی</button>
    </nav>
    <div class="explore-detail-card">${rendered}</div>
  </div>`;
  const content=$("#modalContent");
  wirePostActions(content);
  wireExploreActionSurface(content);
  content.querySelector('[data-explore-nav="prev"]')?.addEventListener("click",()=>{if(prevId)void openExplorePostDetail(prevId);});
  content.querySelector('[data-explore-nav="next"]')?.addEventListener("click",()=>{if(nextId)void openExplorePostDetail(nextId);});
}
async function openExplorePublicProfile(userId) {
  if (!backendReady() || !userId) return;
  openModal("پروفایل کاربر", '<div class="loading-line">در حال دریافت پروفایل…</div>');
  const requestVersion = publicProfileRequestVersion;
  $(".modal-card")?.classList.add("explore-profile-dialog");
  const profiles = await loadProfiles([userId]);
  const user = profiles.get(userId);
  if (requestVersion !== publicProfileRequestVersion || $("#modalBackdrop").hidden) return;
  if (!user) {
    $("#modalContent").innerHTML = '<div class="explore-empty-state"><b>پروفایل در دسترس نیست</b><p>این کاربر وجود ندارد یا تنظیمات حریم خصوصی اجازهٔ نمایش پروفایل را نمی‌دهد.</p></div>';
    return;
  }
  const [followingResult, postsCount, followers, followingCount, postsResult] = await Promise.all([
    currentUser && currentUser.id !== userId
      ? supabase.from("user_follows").select("followed_id").eq("follower_id", currentUser.id).eq("followed_id", userId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", userId).eq("status", "approved").is("deleted_at", null).eq("visibility", "public"),
    supabase.from("user_follows").select("follower_id", { count: "exact", head: true }).eq("followed_id", userId),
    supabase.from("user_follows").select("followed_id", { count: "exact", head: true }).eq("follower_id", userId),
    supabase.from("posts").select("id,author_id,title,body,kind,city,location_label,media_path,media_type,media_size_bytes,status,visibility,comments_enabled,view_count,created_at,published_at,edited_at").eq("author_id", userId).eq("status", "approved").is("deleted_at", null).eq("visibility", "public").or("media_type.is.null,media_type.neq.video").order("published_at", { ascending: false }).limit(9),
  ]);
  if (requestVersion !== publicProfileRequestVersion || $("#modalBackdrop").hidden) return;
  const following = !!followingResult.data;
  const avatar = await avatarMarkup(user, "explore-profile-avatar");
  const profilePosts = await Promise.all((postsResult.data || []).map(post => renderExploreCard(post, user, 0)));
  if (requestVersion !== publicProfileRequestVersion || $("#modalBackdrop").hidden) return;
  const followControl = currentUser && currentUser.id !== userId
    ? `<button type="button" class="secondary-button explore-profile-follow ${following ? "following" : ""}" data-explore-follow="${esc(userId)}">${following ? "دنبال می‌کنی" : "دنبال‌کردن"}</button>`
    : "";
  $("#modalTitle").textContent = user.display_name || user.username || "پروفایل";
  $("#modalContent").innerHTML = `<section class="explore-public-profile">
    <div class="explore-profile-cover"></div>
    <div class="explore-profile-heading">${avatar}<div><h2>${esc(user.display_name || user.username || "کاربر اوج")} ${ticksMarkup(user)}</h2><small>@${esc(user.username || "بدون‌نام‌کاربری")}</small></div>${followControl}</div>
    <p class="explore-profile-bio">${esc(user.bio || "این کاربر هنوز توضیحی برای پروفایلش ثبت نکرده است.")}</p>
    <div class="explore-profile-stats"><span><b>${Number(postsCount.count || 0).toLocaleString("fa-IR")}</b><small>پست عمومی</small></span><span><b>${Number(followers.count || 0).toLocaleString("fa-IR")}</b><small>دنبال‌کننده</small></span><span><b>${Number(followingCount.count || 0).toLocaleString("fa-IR")}</b><small>دنبال‌شونده</small></span></div>
    <h3>پست‌های عمومی</h3>
    <div class="explore-profile-posts">${profilePosts.join("") || '<div class="inline-empty">هنوز پست عمومی قابل نمایشی وجود ندارد.</div>'}</div>
  </section>`;
  const content = $("#modalContent");
  wireExploreActionSurface(content);
  content.querySelector("[data-explore-follow]")?.addEventListener("click", event => toggleFollow(event.currentTarget.dataset.exploreFollow, event.currentTarget));
}
async function loadExplore() {
  const term=$("#exploreSearch")?.value||"";
  await Promise.all([loadExploreGallery(false),loadExplorePeople(term)]);
}
function setupInfiniteScroll() {
  const entries = [
    ["#loadMorePosts", () => loadFeed(true)],
    ["#loadMoreExplore", () => loadExploreGallery(true)],
  ];
  if (!("IntersectionObserver" in window)) return;
  for (const [selector, load] of entries) {
    const target = $(selector);
    if (!target) continue;
    const observer = new IntersectionObserver(items => {
      if (items.some(item => item.isIntersecting) && !target.hidden && !target.disabled) load();
    }, { root: null, rootMargin: "480px 0px", threshold: 0.01 });
    observer.observe(target);
  }
}
function wirePublicProfileNavigation() {
  if (document.documentElement.dataset.owjProfileNavigationBound) return;
  document.documentElement.dataset.owjProfileNavigationBound = "1";
  document.addEventListener("click", event => {
    const origin = event.target instanceof Element ? event.target : event.target?.parentElement;
    const trigger = origin?.closest("[data-explore-profile]");
    if (!trigger) return;
    const userId = trigger.dataset.exploreProfile;
    if (!userId) return;
    event.preventDefault();
    event.stopPropagation();
    void openExplorePublicProfile(userId);
  });
}
function wireReportHelp() {
  $("#openReportHelp").addEventListener("click", () => openModal("گزارش و امنیت", '<p class="modal-hint">برای هر پست، دیدگاه، استوری، پیام یا پروفایل می‌توانی گزارش ثبت کنی. گزارش‌دهنده به دیگر کاربران نمایش داده نمی‌شود. گزارش‌های تکراری فعال برای یک کاربر و یک محتوا در دیتابیس محدود می‌شوند.</p>'));
}

async function init() {
  wireModal();
  wirePublicProfileNavigation();
  wireNavigation();
  wireChatForm();
  setupInfiniteScroll();
  initWeatherMini();
  if (backendReady()) {
    supabase = createClient(CFG.supabaseUrl, CFG.publishableKey, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
    });
    window.OWJ_SUPABASE = supabase;
    window.dispatchEvent(new Event("owj:supabase-ready"));
    setConnection(true, "اتصال آماده");
    const { data } = await supabase.auth.getSession();
    session = data.session;
    currentUser = session?.user ?? null;
    if (currentUser) await afterLogin();
    else updateAuthHeader();
    supabase.auth.onAuthStateChange(async (_event, newSession) => {
      if (_event === "INITIAL_SESSION") return;
      const previousUserId = currentUser?.id ?? null;
      session = newSession;
      currentUser = newSession?.user ?? null;
      if (previousUserId !== (currentUser?.id ?? null)) {
        clearProfileCache();
        clearSignedUrlCache();
      }
      if (currentUser && await enforceAccountRestriction()) return;
      await loadMyProfile();
      updateAuthHeader();
      if (currentUser) {
        applyUploadAccepts();
        await Promise.all([loadFeed(), loadStories(), loadRooms(), loadNotifications()]);
        subscribeNotifications();
      } else {
        profile = null;
        $("#notificationDot")?.remove();
        clearSignedUrlCache();
        clearProfileCache();
        applyUploadAccepts();
        if (activeRoomChannel) await supabase.removeChannel(activeRoomChannel);
        if (activeDirectChannel) await supabase.removeChannel(activeDirectChannel);
        $("#chatMessages").innerHTML = '<div class="inline-empty">برای مشاهدهٔ تاریخچهٔ اتاق‌ها وارد حساب شو.</div>';
        activeRoomChannel = null;
        activeDirectChannel = null;
        activeRoomId = null;
        activeDirectConversationId = null;
        await loadRooms();
        $("#directMessages").innerHTML = '<div class="inline-empty">برای دیدن پیام‌های خصوصی وارد حساب شو.</div>';
        await loadFeed();
      }
    });
    if (!currentUser) await Promise.all([loadFeed(), loadStories(), loadRooms()]);
  } else {
    setConnection(false, "اتصال برقرار نیست");
    updateAuthHeader();
    $("#feedList").innerHTML = '<div class="inline-empty">برای فعال شدن فید، تنظیمات اتصال دیتابیس را بررسی کن.</div>';
    $("#storiesStrip").innerHTML = '<div class="inline-empty">سرویس استوری در دسترس نیست؛ اتصال دیتابیس را بررسی کن.</div>';
    $("#roomsList").innerHTML = '<div class="inline-empty">اتصال بخش گفتگو برقرار نیست؛ وضعیت سرویس را بررسی کن.</div>';
  }
  const query = new URLSearchParams(location.search);
  const requestedView = query.get("view");
  if (["feed","explore","weather","ai","rooms","saved","profile","premium","league"].includes(requestedView)) {
    switchView(requestedView);
  }
  if (query.get("signup") === "1") {
    if (currentUser) switchView("profile");
    else openAuthModal("signup");
  }
}
init().catch(error => {
  console.error("Owj social app init:", error);
  setConnection(false, "راه‌اندازی ناموفق");
  toast("راه‌اندازی جامعهٔ اوج با خطا روبه‌رو شد.", true);
});
