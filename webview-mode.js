/* Detect Android WebView and provide an app-only layout flag.
   The explicit query flag is useful when an APK builder overrides User-Agent. */
(() => {
  const root = document.documentElement;
  const ua = navigator.userAgent || "";
  const android = /Android/i.test(ua);
  const params = new URLSearchParams(window.location.search);
  const explicitAppMode = params.get("owjapp") === "1";
  const webViewUserAgent = android && (/\bwv\b/i.test(ua) || /Version\/4\.0\b/i.test(ua));
  const androidAppBridge = android && (
    "Android" in window ||
    "OWJAndroid" in window ||
    "OWJApp" in window ||
    "AndroidBridge" in window
  );
  const androidStandalone = android && (
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    navigator.standalone === true
  );

  let rememberedAppMode = false;
  try {
    rememberedAppMode = window.localStorage.getItem("owj.android.webview") === "1";
  } catch (_) {
    // Storage can be disabled in embedded browsers; UA/query detection still works.
  }

  const appMode = explicitAppMode || webViewUserAgent || androidAppBridge ||
    androidStandalone || rememberedAppMode;

  if (appMode) {
    root.classList.add("android-webview");
    try {
      window.localStorage.setItem("owj.android.webview", "1");
    } catch (_) {
      // The current page still receives the app-only class.
    }
  }

  if (params.get("owjdebug") === "1") {
    const showDiagnostics = () => {
      const panel = document.createElement("pre");
      panel.id = "owj-webview-diagnostics";
      panel.dir = "ltr";
      panel.style.cssText = [
        "position:fixed", "left:8px", "right:8px", "top:8px",
        "z-index:2147483647", "max-height:42vh", "overflow:auto",
        "margin:0", "padding:10px", "border-radius:10px",
        "background:#101820", "color:#d7f5ff", "font:11px/1.5 monospace",
        "white-space:pre-wrap", "overflow-wrap:anywhere"
      ].join(";");
      const nav = document.querySelector(".mobile-nav");
      const bottom = nav ? window.getComputedStyle(nav).bottom : "mobile-nav not found";
      panel.textContent = [
        "OWJ WebView diagnostics",
        "Android UA: " + android,
        "WebView UA marker: " + webViewUserAgent,
        "Native bridge: " + androidAppBridge,
        "Standalone: " + androidStandalone,
        "Stored app mode: " + rememberedAppMode,
        "App class active: " + root.classList.contains("android-webview"),
        "Mobile nav bottom: " + bottom,
        "Viewport: " + window.innerWidth + " x " + window.innerHeight,
        "User-Agent: " + ua.slice(0, 220)
      ].join("\n");
      document.body.append(panel);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", showDiagnostics, { once: true });
    } else {
      showDiagnostics();
    }
  }
})();
