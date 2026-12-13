(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  let city = PROVINCE_CITIES.find(item => item.id === (localStorage.getItem("owj_weather_city") || "qayen")) || PROVINCE_CITIES.find(item => item.id === "qayen");
  let weatherChart = null;
  let currentWeatherData = null;\n  let weatherRequestId = 0;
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
    currentWeatherData = data;
    renderWeatherExplorer(data);
  }

  async function loadProvinceCities() {
    const wrap = $("#provinceCities");
    const status = $("#provinceCitiesStatus");
    if (!wrap || typeof OwjApi === "undefined") return;
    const cities = PROVINCE_CITIES;
    wrap.replaceChildren();
    const cardById = new Map();
    for (const city of cities) {
      const card = document.createElement("article");
      card.className = "province-city-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", "نمایش هواشناسی " + city.name);
      card.addEventListener("click", () => selectWeatherCity(city.id));
      card.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectWeatherCity(city.id); } });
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
    const results = await OwjApi.fetchCitiesOverview(cities);
    for (const city of cities) {
      const data = results[city.id];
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
    if (status) status.textContent = "به‌روزرسانی شهرها تکمیل شد";
  }
  const metricNames={relative_humidity_2m:["رطوبت ساعتی","%"],pressure_msl:["فشار هوا","hPa"],cloud_cover:["پوشش ابر","%"],wind_speed_10m:["سرعت باد","km/h"],wind_direction_10m:["جهت باد","°"],dew_point_2m:["نقطه شبنم","°C"],visibility:["دید افقی","m"],uv_index:["شاخص UV",""],temperature_2m_max:["حداکثر دما","°C"],temperature_2m_min:["حداقل دما","°C"],precipitation_sum:["مجموع بارش","mm"],precipitation_probability_max:["احتمال بارش","%"],wind_speed_10m_max:["بیشینه سرعت باد","km/h"],wind_gusts_10m_max:["بیشینه تندباد","km/h"],uv_index_max:["شاخص UV",""],snowfall_sum:["بارش برف","cm"]};
  function renderWeatherExplorer(data) {
    const daily=data?.forecast?.daily,hourly=data?.forecast?.hourly;if(!daily?.time?.length)return;
    const metric=$("#weatherMetricSelect")?.value||"temperature_2m_max";
    const hourlyOnly=["relative_humidity_2m","pressure_msl","cloud_cover","wind_speed_10m","wind_direction_10m","dew_point_2m","visibility","uv_index"];
    const range=hourlyOnly.includes(metric)?"hourly":($("#weatherRangeSelect")?.value||"daily");
    if(hourlyOnly.includes(metric) && $("#weatherRangeSelect")) $("#weatherRangeSelect").value="hourly";
    const hourlyField={temperature_2m_max:"temperature_2m",temperature_2m_min:"temperature_2m",precipitation_sum:"precipitation_probability",precipitation_probability_max:"precipitation_probability",wind_speed_10m_max:"wind_speed_10m",wind_gusts_10m_max:"wind_speed_10m",uv_index_max:"uv_index",snowfall_sum:"snow_depth",relative_humidity_2m:"relative_humidity_2m",pressure_msl:"pressure_msl",cloud_cover:"cloud_cover",wind_speed_10m:"wind_speed_10m",wind_direction_10m:"wind_direction_10m",dew_point_2m:"dew_point_2m",visibility:"visibility",uv_index:"uv_index"};
    const field=range==="hourly"?(hourlyField[metric]||"temperature_2m"):metric,source=range==="hourly"?hourly:daily,count=range==="hourly"?24:7;
    const times=(source?.time||[]).slice(0,count),values=(source?.[field]||[]).slice(0,count),meta=metricNames[metric]||["وضعیت هوا",""];
    put("weatherChartTitle",meta[0]+(range==="hourly"?" · ۲۴ ساعت آینده":" · ۷ روز آینده"));put("weatherChartUnit",meta[1]);
    const labels=times.map(t=>range==="hourly"?new Date(t).toLocaleTimeString("fa-IR",{hour:"2-digit",timeZone:"Asia/Tehran"}):new Date(t+"T12:00:00").toLocaleDateString("fa-IR",{weekday:"short",timeZone:"Asia/Tehran"}));
    const canvas=$("#homeWeatherChart");if(canvas&&typeof Chart!=="undefined"){weatherChart?.destroy();weatherChart=new Chart(canvas.getContext("2d"),{type:"line",data:{labels,datasets:[{label:meta[0],data:values,borderColor:"#4c9fba",backgroundColor:"rgba(76,159,186,.14)",fill:true,tension:.34,pointRadius:3,borderWidth:2.5}]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},plugins:{legend:{display:false},tooltip:{rtl:true}},scales:{x:{ticks:{font:{family:"Vazirmatn"}},grid:{display:false}},y:{ticks:{font:{family:"Vazirmatn"}}}}}});}
    const c=data.forecast.current,h=data.forecast.hourly,metrics=[["دما",c.temperature_2m,"°C"],["دمای محسوس",c.apparent_temperature,"°C"],["رطوبت",c.relative_humidity_2m,"%"],["باد",c.wind_speed_10m,"km/h"],["فشار",c.pressure_msl,"hPa"],["ابرناکی",c.cloud_cover,"%"],["نقطه شبنم",h?.dew_point_2m?.[0],"°C"],["دید افقی",h?.visibility?.[0],"m"],["UV",h?.uv_index?.[0],""],["جهت باد",c.wind_direction_10m,"°"],["PM2.5",data.airQuality?.current?.pm2_5,"µg/m³"],["PM10",data.airQuality?.current?.pm10,"µg/m³"],["بارش",c.precipitation,"mm"]];
    const grid=$("#weatherMetricGrid");if(grid)grid.innerHTML=metrics.map(([n,v,u])=>`<article class="weather-metric"><small>${n}</small><b>${v==null?"—":Number(v).toLocaleString("fa-IR",{maximumFractionDigits:1})}<i>${u}</i></b></article>`).join("");
    const weekly=$("#weatherSevenDay");if(weekly)weekly.innerHTML=daily.time.slice(0,7).map((day,i)=>`<article class="weather-day"><b>${new Date(day+"T12:00:00").toLocaleDateString("fa-IR",{weekday:"long"})}</b><span>${icons(daily.weather_code?.[i]??0)}</span><strong>${Math.round(daily.temperature_2m_max?.[i]??0)}° <small>/ ${Math.round(daily.temperature_2m_min?.[i]??0)}°</small></strong><small>بارش ${daily.precipitation_probability_max?.[i]??0}% · ${Number(daily.precipitation_sum?.[i]??0).toLocaleString("fa-IR",{maximumFractionDigits:1})} mm</small></article>`).join("");
  }
  async function selectWeatherCity(id) {
    const selected=PROVINCE_CITIES.find(item=>item.id===id);if(!selected)return;
    city=selected;localStorage.setItem("owj_weather_city",id);
    const select=$("#weatherCitySelect");if(select)select.value=id;
    put("weatherCityLabel",city.name);put("weatherHeroCity",city.name);put("weatherHeroCityFooter",city.name+"، خراسان جنوبی");put("weatherDescription","در حال دریافت اطلاعات…");await loadWeather();
  }
  function setupWeatherSelectors() {
    const select=$("#weatherCitySelect");if(select){select.innerHTML=PROVINCE_CITIES.map(item=>`<option value="${item.id}">${item.name}</option>`).join("");select.value=city.id;select.addEventListener("change",()=>selectWeatherCity(select.value));}
    ["weatherMetricSelect","weatherRangeSelect"].forEach(id=>$("#"+id)?.addEventListener("change",()=>currentWeatherData&&renderWeatherExplorer(currentWeatherData)));
    put("weatherCityLabel",city.name);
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
    document.querySelectorAll("[data-open]").forEach(button =>
      button.addEventListener("click", () => openModal(button.dataset.open))
    );
    $("#closeModal")?.addEventListener("click", () => $("#modalBackdrop").hidden = true);
    $("#modalBackdrop")?.addEventListener("click", event => {
      if (event.target.id === "modalBackdrop") event.currentTarget.hidden = true;
    });

    const themeKey = "owj-theme";
    const savedTheme = localStorage.getItem(themeKey) || localStorage.getItem("owj-social-theme") || localStorage.getItem("owj_theme") || "light";
    document.body.classList.toggle("dark", savedTheme === "dark");
    $("#themeToggle")?.addEventListener("click", () => {
      const dark = document.body.classList.toggle("dark");
      localStorage.setItem(themeKey, dark ? "dark" : "light");
      localStorage.setItem("owj-social-theme", dark ? "dark" : "light");
      localStorage.setItem("owj_theme", dark ? "dark" : "light");
    });
    $("#openProfile")?.addEventListener("click", () => openModal("profile"));
  }

  setupWeatherSelectors();
  updateClock();
  setInterval(updateClock, 30000);
  wireInteractions();
  loadWeather();
  loadProvinceCities();
})();