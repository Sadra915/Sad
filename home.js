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

  async function loadProvinceCities() {
    const wrap = $("#provinceCities");
    const status = $("#provinceCitiesStatus");
    if (!wrap || typeof OwjApi === "undefined") return;
    const cities = PROVINCE_CITIES.filter(item => !item.isCapital);
    wrap.replaceChildren();
    const cardById = new Map();
    for (const city of cities) {
      const card = document.createElement("article");
      card.className = "province-city-card";
      card.dataset.cityId = city.id;
      const name = document.createElement("b");
      name.className = "province-city-name";
      name.textContent = city.name;
      const temp = document.createElement("strong");
      temp.className = "province-city-temp";
      temp.textContent = "—°";
      const condition = document.createElement("span");
      condition.className = "province-city-condition";
      condition.textContent = "دریافت داده…";
      card.append(name, temp, condition);
      wrap.append(card);
      cardById.set(city.id, { temp, condition });
    }
    if (status) status.textContent = cities.length.toLocaleString("fa-IR") + " شهر و منطقه";
    for (let offset = 0; offset < cities.length; offset += 5) {
      const batch = cities.slice(offset, offset + 5);
      const results = await Promise.all(batch.map(async city => [city, await OwjApi.fetchCity(city)]));
      for (const [city, data] of results) {
        const nodes = cardById.get(city.id);
        if (!nodes) continue;
        if (data?.forecast?.current) {
          const current = data.forecast.current;
          nodes.temp.textContent = Math.round(current.temperature_2m) + "°";
          nodes.condition.textContent = (labels[current.weather_code] || "وضعیت جوی") + (data.isStale ? " · آخرین دادهٔ ذخیره‌شده" : "");
        } else {
          nodes.temp.textContent = "—°";
          nodes.condition.textContent = "داده موقتاً در دسترس نیست";
        }
      }
    }
    if (status) status.textContent = "به‌روزرسانی شهرها تکمیل شد";
  }
  async function loadWeather() {
    if (typeof OwjApi === "undefined") return;
    try { renderWeather(await OwjApi.fetchCity(city)); }
    catch (error) { console.error("Preview weather error:", error); renderWeather({ error: true }); }
  }
  function openModal(key) {
    const routes = {
      report: "./community.html?view=feed",
      profile: "./community.html?view=profile",
      badges: "./community.html?view=premium",
      premiumRequest: "./community.html?view=premium",
    };
    const target = routes[key];
    if (target) window.location.assign(target);
  }

  function wireInteractions() {
    document.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => openModal(button.dataset.open)));
    $("#closeModal").addEventListener("click", () => $("#modalBackdrop").hidden = true);
    $("#modalBackdrop").addEventListener("click", event => { if (event.target.id === "modalBackdrop") event.currentTarget.hidden = true; });
    const themeKey = "owj-theme";
    const savedTheme = localStorage.getItem(themeKey) || localStorage.getItem("owj-social-theme") || "light";
    document.body.classList.toggle("dark", savedTheme === "dark");
    $("#themeToggle").addEventListener("click", () => {
      const dark = document.body.classList.toggle("dark");
      localStorage.setItem(themeKey, dark ? "dark" : "light");
      localStorage.setItem("owj-social-theme", dark ? "dark" : "light");
    });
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
    const demoChat = $("#demoChat");
    demoChat?.addEventListener("submit", event => {
      event.preventDefault();
      window.location.assign("./community.html?view=rooms");
    });  }
  updateClock();
  setInterval(updateClock, 30000);
  wireInteractions();
  loadWeather();
  loadProvinceCities();
})();