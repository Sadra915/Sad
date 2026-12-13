(() => {
  const config = window.OWJ_CONFIG ?? {};
  if (!config.supabaseUrl || !config.publishableKey || navigator.doNotTrack === "1") return;
  const endpoint = config.supabaseUrl.replace(/\/$/, "") + "/functions/v1/record-site-event";
  const makeId = () => {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  };
  let sessionId;
  try {
    sessionId = sessionStorage.getItem("owj-growth-session");
    if (!sessionId) {
      sessionId = makeId();
      sessionStorage.setItem("owj-growth-session", sessionId);
    }
  } catch {
    sessionId = makeId();
  }
  const params = new URLSearchParams(location.search);
  let referrerHost = "";
  try {
    if (document.referrer) referrerHost = new URL(document.referrer).hostname.toLowerCase();
  } catch { /* Ignore malformed referrers. */ }
  const cleanUtm = name => (params.get(name) || "").trim().replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 100);
  async function track(eventType, label = "") {
    try {
      await fetch(endpoint, {
        method: "POST",
        headers: { apikey: config.publishableKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          event_type: eventType,
          page_path: location.pathname.slice(0, 180) || "/",
          referrer_host: referrerHost || null,
          utm_source: cleanUtm("utm_source") || null,
          utm_medium: cleanUtm("utm_medium") || null,
          utm_campaign: cleanUtm("utm_campaign") || null,
          event_label: label ? String(label).replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 80) || null : null,
        }),
        keepalive: true,
      });
    } catch (error) {
      console.debug("Growth metric unavailable", error);
    }
  }
  window.OWJAnalytics = Object.freeze({ track });
  void track("page_view");
  document.addEventListener("click", event => {
    const target = event.target.closest?.("[data-owj-cta]");
    if (target) void track("cta_clicked", target.dataset.owjCta || "site_cta");
  });
})();
