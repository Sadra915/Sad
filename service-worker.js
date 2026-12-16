const CACHE_VERSION = "owj-v73-rich-output-analytics"; // OWJ AI bot identity bootstrap and messaging
const SHELL_CACHE = CACHE_VERSION + "-shell";
const DATA_CACHE = CACHE_VERSION + "-weather";
const SHELL_FILES = [
  "./","./index.html","./home.html","./dashboard.html",
  "./home.css","./webview-mode.js","./style-2.css","./config.js","./weathercodes.js","./state.js","./api.js","./dust.js","./advice.js","./alerts.js","./ui.js","./map.js","./charts.js","./effects.js","./app.js","./home.js","./weather-alerts.js","./community.html","./community.css","./social-app.js","./owj-ai.js","./ai.html","./owj-ai.css","./owj-ai-page.js","./owj-weather-globe.js","./media-policy.mjs","./ads.js","./analytics.js",
  "./admin.html","./admin-app.js","./admin-user-center.js","./appeal.html","./runtime-config.js","./manifest.json","./favicon.svg",
  "./private-preview.html","./private-preview.js","./launch-gate.js"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache =>
    Promise.all(SHELL_FILES.map(url => fetch(url,{cache:"reload"})
      .then(response => { if(response.ok) return cache.put(url,response); })
      .catch(() => undefined)))
  ));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => !key.startsWith(CACHE_VERSION)).map(key => caches.delete(key)))
  ));
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (/supabase\.co$/i.test(url.hostname) || /\/rest\/v1\/|\/auth\/v1\/|\/functions\/v1\/|\/storage\/v1\//.test(url.pathname)) {
    event.respondWith(fetch(request));
    return;
  }
  if (url.origin === self.location.origin && /\/private-preview\.(?:html|js)$/.test(url.pathname)) {
    event.respondWith(fetch(request, { cache: "no-store" }).then(response => {
      if (response.ok) caches.open(SHELL_CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(() => caches.match(request)));
    return;
  }
  if (/open-meteo\.com|rainviewer\.com/.test(url.hostname)) {
    event.respondWith(fetch(request).then(response => {
      if(response.ok) caches.open(DATA_CACHE).then(cache=>cache.put(request,response.clone()));
      return response;
    }).catch(()=>caches.match(request)));
    return;
  }
  if(url.origin===self.location.origin && /\/(?:ai\.html|owj-ai\.css|owj-ai-page\.js)$/.test(url.pathname)) {
    event.respondWith(fetch(request,{cache:"no-store"}).then(response=>{
      if(response.ok) caches.open(SHELL_CACHE).then(cache=>cache.put(request,response.clone()));
      return response;
    }).catch(()=>caches.match(request)));
    return;
  }
  if(url.origin===self.location.origin) {
    event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{
      if(response.ok) caches.open(SHELL_CACHE).then(cache=>cache.put(request,response.clone()));
      return response;
    }).catch(()=>caches.match("./index.html"))));
    return;
  }
  if(/cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(url.hostname)) {
    event.respondWith(caches.match(request).then(cached=>{
      const fresh=fetch(request).then(response=>{
        if(response.ok) caches.open(SHELL_CACHE).then(cache=>cache.put(request,response.clone()));
        return response;
      }).catch(()=>cached);
      return cached||fresh;
    }));
  }
});
