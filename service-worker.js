const CACHE_VERSION = "owj-v39-ads-growth-onboarding";
const SHELL_CACHE = CACHE_VERSION + "-shell";
const DATA_CACHE = CACHE_VERSION + "-weather";
const NATURE_MANIFEST_CACHE = "owj-nature-bot-manifest-v1";
const NATURE_IMAGE_CACHE = "owj-nature-bot-images-v1";
const NATURE_IMAGE_CACHE_LIMIT = 90;
const NATURE_IMAGE_CACHE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const NATURE_IMAGE_CACHE_META_URL = new URL("./__owj_nature_bot_cache_index__.json", self.location.href).href;
const SHELL_FILES = [
  "./","./index.html","./home.html","./dashboard.html",
  "./home.css","./style-2.css","./config.js","./weathercodes.js","./state.js","./api.js","./dust.js","./advice.js","./alerts.js","./ui.js","./map.js","./charts.js","./effects.js","./app.js","./home.js","./weather-alerts.js","./community.html","./community.css","./social-app.js","./media-policy.mjs","./ads.js","./analytics.js",
  "./admin.html","./admin-app.js","./runtime-config.js","./manifest.json","./favicon.svg",
  "./private-preview.html","./private-preview.js","./launch-gate.js"
];

async function natureManifestNetworkFirst(request) {
  const cache = await caches.open(NATURE_MANIFEST_CACHE);
  try {
    const response = await fetch(new Request(request, {cache: "no-store"}));
    if (response.ok) {
      await cache.put(request, response.clone());
      return response;
    }
  } catch {
    // Serve the last known gallery manifest when offline.
  }
  return await cache.match(request) || new Response(
    JSON.stringify({items: [], error: "offline"}),
    {status: 503, headers: {"Content-Type": "application/json", "Cache-Control": "no-store"}}
  );
}

async function readNatureImageIndex(cache) {
  try {
    const response = await cache.match(NATURE_IMAGE_CACHE_META_URL);
    return response ? await response.json() : {};
  } catch {
    return {};
  }
}
async function writeNatureImageIndex(cache, index) {
  await cache.put(
    NATURE_IMAGE_CACHE_META_URL,
    new Response(JSON.stringify(index), {
      headers: {"Content-Type": "application/json", "Cache-Control": "no-store"}
    })
  );
}
async function pruneNatureImageCache(cache, index) {
  const cutoff = Date.now() - NATURE_IMAGE_CACHE_MAX_AGE;
  for (const [url, usedAt] of Object.entries(index)) {
    if (!Number.isFinite(Number(usedAt)) || Number(usedAt) < cutoff) {
      await cache.delete(url);
      delete index[url];
    }
  }
  const leastRecent = Object.entries(index).sort((a, b) => Number(a[1]) - Number(b[1]));
  while (leastRecent.length > NATURE_IMAGE_CACHE_LIMIT) {
    const [oldestUrl] = leastRecent.shift();
    await cache.delete(oldestUrl);
    delete index[oldestUrl];
  }
  await writeNatureImageIndex(cache, index);
}
async function natureImageCacheFirst(request) {
  const cache = await caches.open(NATURE_IMAGE_CACHE);
  const index = await readNatureImageIndex(cache);
  let cached = await cache.match(request);
  if (cached && Date.now() - Number(index[request.url] || 0) <= NATURE_IMAGE_CACHE_MAX_AGE) {
    index[request.url] = Date.now();
    await cache.delete(request);
    await cache.put(request, cached.clone());
    await pruneNatureImageCache(cache, index);
    return cached;
  }
  if (cached) await cache.delete(request);
  delete index[request.url];

  try {
    const response = await fetch(request);
    // Wikimedia images may return opaque no-cors responses. Cache.put supports them.
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response.clone());
      index[request.url] = Date.now();
      await pruneNatureImageCache(cache, index);
    }
    return response;
  } catch {
    return await cache.match(request) || Response.error();
  }
}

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
    Promise.all(keys.filter(key => !key.startsWith(CACHE_VERSION) && key !== NATURE_MANIFEST_CACHE && key !== NATURE_IMAGE_CACHE).map(key => caches.delete(key)))
  ));
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.pathname === "/storage/v1/object/public/owj-nature-bot-cache/current.json" && /\.supabase\.co$/i.test(url.hostname)) {
    event.respondWith(natureManifestNetworkFirst(request));
    return;
  }
  if (request.destination === "image" && url.hostname === "upload.wikimedia.org" && url.pathname.startsWith("/wikipedia/commons/")) {
    event.respondWith(natureImageCacheFirst(request));
    return;
  }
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
