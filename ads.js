import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

(() => {
  const config = window.OWJ_CONFIG ?? {};
  if (!config.supabaseUrl || !config.publishableKey) return;
  let supabase = window.OWJ_SUPABASE ?? null;
  const onCommunity = /community\.html$/.test(location.pathname);
  if (!supabase && onCommunity) {
    window.addEventListener("owj:supabase-ready", () => {
      supabase = window.OWJ_SUPABASE ?? null;
      if (supabase) init();
    }, { once: true });
    return;
  }
  if (!supabase) {
    supabase = createClient(config.supabaseUrl, config.publishableKey, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
    });
  }
  const targets = {
    home_banner: "#ad-home-banner",
    weather_panel: "#ad-weather-panel",
    explore_featured: "#ad-explore-featured",
  };
  const exposed = new Set();
  const safeLink = value => {
    try {
      const url = new URL(value, location.href);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  };
  async function record(campaignId, eventType, placement) {
    try {
      await supabase.functions.invoke("record-ad-event", {
        body: {
          campaign_id: campaignId,
          event_type: eventType,
          placement,
          idempotency_key: crypto.randomUUID(),
        },
      });
    } catch (error) {
      console.debug("Ad metric was not recorded", error);
    }
  }
  async function isPremium() {
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return false;
      const { data } = await supabase.from("profiles")
        .select("premium_tick,premium_expires_at").eq("id", userData.user.id).maybeSingle();
      return !!(data?.premium_tick && (!data.premium_expires_at || new Date(data.premium_expires_at) > new Date()));
    } catch { return false; }
  }
  function observeImpression(card, ad) {
    const id = ad.id + ":" + ad.placement;
    if (exposed.has(id)) return;
    const send = () => {
      if (exposed.has(id)) return;
      exposed.add(id);
      void record(ad.id, "impression", ad.placement);
    };
    if (!("IntersectionObserver" in window)) {
      send();
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(item => item.isIntersecting && item.intersectionRatio >= 0.35)) {
        send();
        observer.disconnect();
      }
    }, { threshold: [0.35, 0.6] });
    observer.observe(card);
  }
  async function renderPlacement(placement, selector) {
    const mount = document.querySelector(selector);
    if (!mount || mount.dataset.adLoaded === "true") return;
    mount.dataset.adLoaded = "true";
    const now = new Date().toISOString();
    const { data, error } = await supabase.from("ad_campaigns")
      .select("id,title,body,creative_path,destination_url,placement,target_city,starts_at,ends_at,premium_excluded")
      .eq("placement", placement)
      .eq("status", "approved")
      .in("target_city", ["بیرجند", "همه شهرها"])
      .or("starts_at.is.null,starts_at.lte." + now)
      .or("ends_at.is.null,ends_at.gt." + now)
      .order("created_at", { ascending: false }).limit(12);
    if (error) {
      console.debug("Ad campaigns unavailable", error.message);
      return;
    }
    const premium = await isPremium();
    const campaign = (data ?? []).find(item => !premium || !item.premium_excluded);
    if (!campaign) return;
    let imageUrl = "";
    if (campaign.creative_path) {
      const { data: signed, error: signError } = await supabase.storage
        .from("owj-media").createSignedUrl(campaign.creative_path, 1800);
      if (!signError) imageUrl = signed?.signedUrl ?? "";
    }
    const card = document.createElement("article");
    card.className = "owj-ad-card owj-ad-" + placement;
    card.dataset.adId = campaign.id;
    const badge = document.createElement("span");
    badge.className = "owj-ad-sponsored";
    badge.textContent = "محتوای حمایت‌شده";
    const copy = document.createElement("div");
    copy.className = "owj-ad-copy";
    const title = document.createElement("b");
    title.className = "owj-ad-title";
    title.textContent = campaign.title;
    copy.append(badge, title);
    if (campaign.body) {
      const body = document.createElement("p");
      body.textContent = campaign.body;
      copy.append(body);
    }
    if (imageUrl) {
      const image = document.createElement("img");
      image.className = "owj-ad-image";
      image.src = imageUrl;
      image.alt = campaign.title;
      image.loading = "lazy";
      card.append(image);
    }
    const link = safeLink(campaign.destination_url);
    if (link) {
      const action = document.createElement("a");
      action.className = "owj-ad-action";
      action.href = link;
      action.target = "_blank";
      action.rel = "noopener noreferrer sponsored";
      action.textContent = "مشاهدهٔ بیشتر ←";
      action.addEventListener("click", () => void record(campaign.id, "click", placement), { once: true });
      copy.append(action);
    }
    card.append(copy);
    mount.replaceChildren(card);
    observeImpression(card, campaign);
  }
  function init() {
    for (const [placement, selector] of Object.entries(targets)) {
      void renderPlacement(placement, selector);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
