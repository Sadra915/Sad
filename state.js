/**
 * state.js
 * مدیریت وضعیت سراسری برنامه + تنظیمات ماندگار در LocalStorage
 */

const OwjState = (() => {
  const storedCity = localStorage.getItem(CONFIG.LS_LAST_CITY);
  const storedTheme = localStorage.getItem("owj-theme") || localStorage.getItem("owj-social-theme") || localStorage.getItem(CONFIG.LS_THEME);
  const initialCity = PROVINCE_CITIES.some(city => city.id === storedCity) ? storedCity : CONFIG.DEFAULT_CITY;
  const state = {
    selectedCity: initialCity,
    theme: storedTheme || "dark",
    unit: localStorage.getItem(CONFIG.LS_UNIT) || "metric",
    allCityData: {},
    alerts: {},
    isOnline: navigator.onLine,
    lastUpdate: null,
    mapLayer: "temp"
  };

  function setSelectedCity(id) {
    state.selectedCity = id;
    localStorage.setItem(CONFIG.LS_LAST_CITY, id);
  }

  function setTheme(theme) {
    state.theme = theme;
    localStorage.setItem(CONFIG.LS_THEME, theme);
    localStorage.setItem("owj-theme", theme);
    localStorage.setItem("owj-social-theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
  }

  function toggleTheme() {
    setTheme(state.theme === "dark" ? "light" : "dark");
  }

  function setUnit(unit) {
    state.unit = unit;
    localStorage.setItem(CONFIG.LS_UNIT, unit);
  }

  function getCity(id) {
    return PROVINCE_CITIES.find(c => c.id === id);
  }

  return {
    state, setSelectedCity, setTheme, toggleTheme, setUnit, getCity
  };
})();
