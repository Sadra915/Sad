(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const city = { id: "birjand", name: "بیرجند", lat: 32.8663, lon: 59.2211 };
  const labels = {
    0: "آسمان صاف", 1: "عمدتاً صاف", 2: "نیمه‌ابری", 3: "ابری",
    45: "مه‌آلود", 48: "مه یخ‌زن", 51: "نم‌نم باران", 53: "بارش ریز",
    55: "بارش ریز شدید", 61: "باران خفیف", 63: "باران", 65: "باران شدید",
    71: "برف خفیف", 73: "برف", 75: "برف شدید", 80: "رگبار خفیف",
    81: "رگبار", 82: "رگبار شدید", 95: "رعدوبرق", 96: "رعدوبرق و تگرگ",
    99: "رعدوبرق شدید"
  };
  const icons = code => code >= 95 ? "⛈️" : ([71,73,75,77,85,86].includes(code) ? "❄️" : ([61,63,65,80,81,82].includes(code) ? "🌧️" : ([45,48].includes(code) ? "🌫️" : ([1,2,3].includes(code) ? "🌤️" : "☀️"))));
  const faTime = value => new Date(value).toLocaleTimeString("fa-IR", { hour: "2-digit", timeZone: "Asia/Tehran" });
  const put = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
  function updateClock() {
    const now = new Date();
    put("localClock", now.toLocaleDateString("fa-IR", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" }) + " · " + now.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" }));
  }
  function setMeter(id, value, max = 100) {
    const el = document.getElementById(id);
    if (el) el.style.width = Math.max(0, Math.min(100, (Number(value || 0) / max) * 100)) + "%";
  }
  function renderHourly(hourly) {
    const wrap = $("#hourlyForecast");
    if (!wrap || !hourly?.time?.length) return;
    wrap.innerHTML = hourly.time.slice(0, 8).map((time, i) => {
      const code = hourly.weather_code?.[i] ?? 0;
      const rain = hourly.precipitation_probability?.[i];
      return `<article class="hour-card"><small>${i === 0 ? "اکنون" : faTime(time)}</small><span class="hour-icon">${icons(code)}</span><b>${Math.round(hourly.temperature_2m?.[i] ?? 0)}°</b><div class="hour-rain">${rain == null ? "—" : rain + "%"} بارش</div></article>`;
    }).join("");
  }
  function renderWeather(data) {
    if (!data || data.error) {
      put("weatherDescription", "دریافت اطلاعات هوا ممکن نشد");
      put("lastWeatherUpdate", "اتصال به منبع داده را بررسی کنید");
      return;
    }
    const current = data.forecast.current;
    const hourly = data.forecast.hourly;
    const code = current.weather_code ?? 0;
    put("weatherDescription", labels[code] || "وضعیت جوی متغیر");
    put("currentTemp", Math.round(current.temperature_2m) + "°");
    put("feelsLike", Math.round(current.apparent_temperature) + "°");
    put("humidity", Math.round(current.relative_humidity_2m) + "%");
    put("wind", Math.round(current.wind_speed_10m) + " km/h");
    const chance = hourly.precipitation_probability?.[0] ?? 0;
    put("rainChance", Math.round(chance) + "%");
    setMeter("humidityBar", current.relative_humidity_2m);
    setMeter("windBar", current.wind_speed_10m, 60);
    setMeter("rainBar", chance);
    const aqi = data.airQuality?.current?.aqi;
    const pm10 = data.airQuality?.current?.pm10;
    const aqiNames = { 1: "خوب", 2: "قابل قبول", 3: "متوسط", 4: "ناسالم", 5: "بسیار ناسالم" };
    put("airQuality", aqiNames[aqi] || "نامشخص");
    put("airQualityNote", pm10 == null ? "شاخص فعلی در دسترس نیست" : "PM10: " + Math.round(pm10) + " µg/m³");
    setMeter("airBar", aqi ? aqi * 20 : 0);
    put("lastWeatherUpdate", "به‌روزرسانی: " + new Date(data.fetchedAt || Date.now()).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" }));
    renderHourly(hourly);
  }
  async function loadWeather() {
    if (typeof OwjApi === "undefined") return;
    try { renderWeather(await OwjApi.fetchCity(city)); }
    catch (error) { console.error("Preview weather error:", error); renderWeather({ error: true }); }
  }
  const modalContent = {
    report: { title: "ثبت گزارش هوا", html: '<form class="modal-form" id="demoReport"><select aria-label="نوع گزارش"><option>نوع پدیده را انتخاب کن</option><option>بارش باران</option><option>گردوغبار</option><option>باد شدید</option><option>برف یا تگرگ</option><option>وضعیت آسمان</option><option>وضعیت جاده</option></select><input placeholder="محدوده یا محله (اختیاری)"><textarea placeholder="چه وضعیتی را مشاهده کردی؟"></textarea><label class="form-hint">افزودن عکس در نسخهٔ عملیاتی با فشرده‌سازی انجام می‌شود.</label><button class="modal-submit">پیش‌نمایش گزارش</button><small class="form-hint">این فرم آزمایشی است و اطلاعاتی ارسال نمی‌کند.</small></form>' },
    profile: { title: "حساب کاربری اوج", html: '<p class="modal-copy">در نسخهٔ نهایی می‌توانی با ایمیل و رمز عبور حساب بسازی، پروفایل و آواتار انتخاب کنی و درخواست نشان یا پرمیوم ثبت کنی. احراز هویت واقعی هنوز به این پیش‌نمایش متصل نیست.</p><div class="premium-request-card"><span class="request-symbol">☁</span><div><strong>پروفایل شخصی</strong><small>آواتار، کاور، نشان‌ها و سابقهٔ گزارش‌ها</small></div></div>' },
    badges: { title: "نشان‌های اوج", html: '<p class="modal-copy">چشم آسمان · دیده‌بان باران · شکارچی برف · نگهبان کویر · لنز آسمان · گزارشگر طلایی · یار همیشگی · پیش‌بینی‌گر دقیق · قهرمان بیرجند. نشان‌ها بر اساس فعالیت معتبر و قابل بررسی صادر می‌شوند.</p>' },
    premiumRequest: { title: "درخواست اوج پرمیوم", html: '<div class="premium-request-card"><span class="request-symbol">✦</span><div><strong>Owj Premium</strong><small>ظاهرها و امکانات شخصی‌سازی اختصاصی</small></div></div><form class="modal-form" id="premiumForm"><textarea placeholder="چرا دوست داری عضو پرمیوم اوج شوی؟"></textarea><button class="modal-submit">ثبت درخواست آزمایشی</button><small class="form-hint">در نسخهٔ نهایی درخواست برای بررسی مدیر ثبت می‌شود؛ این فرم آزمایشی است.</small></form>' }
  };
  function openModal(key) {
    const item = modalContent[key];
    if (!item) return;
    put("modalTitle", item.title);
    $("#modalContent").innerHTML = item.html;
    $("#modalBackdrop").hidden = false;
    const form = $("#modalContent form");
    if (form) form.addEventListener("submit", event => {
      event.preventDefault();
      $("#modalContent").innerHTML = '<p class="modal-copy">این تعامل در پیش‌نمایش انجام شد. هیچ داده‌ای به سرور ارسال نشده است.</p>';
    }, { once: true });
  }
  function wireInteractions() {
    document.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => openModal(button.dataset.open)));
    $("#closeModal").addEventListener("click", () => $("#modalBackdrop").hidden = true);
    $("#modalBackdrop").addEventListener("click", event => { if (event.target.id === "modalBackdrop") event.currentTarget.hidden = true; });
    $("#themeToggle").addEventListener("click", () => document.body.classList.toggle("dark"));
    document.querySelectorAll(".like-action").forEach(button => button.addEventListener("click", () => {
      const active = button.classList.toggle("is-liked");
      button.innerHTML = (active ? "♥" : "♡") + " <span>" + (active ? "پسندیده شد" : "پسندیدن") + "</span>";
    }));
    document.querySelectorAll(".filter-chip").forEach(button => button.addEventListener("click", () => {
      document.querySelectorAll(".filter-chip").forEach(other => other.classList.remove("selected"));
      button.classList.add("selected");
    }));
    $("#feedRefresh").addEventListener("click", () => {
      const button = $("#feedRefresh");
      button.classList.add("rotating");
      setTimeout(() => button.classList.remove("rotating"), 650);
    });
    $("#demoChat").addEventListener("submit", event => {
      event.preventDefault();
      const input = $("#chatInput");
      const value = input.value.trim();
      if (!value) return;
      const line = document.createElement("div");
      line.className = "chat-line mine";
      const avatar = document.createElement("span");
      avatar.className = "avatar avatar-peach";
      avatar.textContent = "ش";
      const wrap = document.createElement("div");
      wrap.className = "bubble-wrap";
      const name = document.createElement("b");
      name.textContent = "شما";
      const bubble = document.createElement("div");
      bubble.className = "chat-bubble";
      bubble.textContent = value;
      const note = document.createElement("small");
      note.textContent = "فقط در این پیش‌نمایش";
      wrap.append(name, bubble, note);
      line.append(avatar, wrap);
      $(".chat-messages").append(line);
      input.value = "";
      $(".chat-messages").scrollTop = $(".chat-messages").scrollHeight;
    });
  }
  updateClock();
  setInterval(updateClock, 30000);
  wireInteractions();
  loadWeather();
})();