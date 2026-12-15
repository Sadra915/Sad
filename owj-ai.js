import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const cfg = window.OWJ_CONFIG ?? {};
const client = cfg.supabaseUrl && cfg.publishableKey
  ? createClient(cfg.supabaseUrl, cfg.publishableKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;
const $ = (selector) => document.querySelector(selector);
const form = $("#owjAiForm");
const input = $("#owjAiInput");
const send = $("#owjAiSend");
const messages = $("#owjAiMessages");
const quota = $("#owjAiQuota");
const history = [];
let busy = false;
$("#owjAiClearMemory")?.addEventListener("click", () => { if (!input) return; input.value = "حافظه‌ات را پاک کن"; form?.requestSubmit(); });
function addMessage(role, text) {
  const item = document.createElement("article");
  item.className = "owj-ai-message " + (role === "user" ? "user" : "assistant");
  const name = document.createElement("b"); name.textContent = role === "user" ? "شما" : "دستیار اوج";
  const body = document.createElement("p"); body.textContent = text;
  item.append(name, body); messages.append(item); messages.scrollTop = messages.scrollHeight;
}
form?.addEventListener("submit", async event => {
  event.preventDefault();
  const question = String(input?.value ?? "").trim();
  if (!question || busy) return;
  if (!client) { addMessage("assistant", "اتصال سرویس هوش مصنوعی پیکربندی نشده است."); return; }
  busy = true; send.disabled = true; send.textContent = "…";
  input.value = ""; addMessage("user", question);
  const pending = document.createElement("article"); pending.className = "owj-ai-message assistant"; pending.textContent = "در حال بررسی اطلاعات اوج…"; messages.append(pending);
  try {
    const { data: { session } } = await client.auth.getSession();
    const response = await fetch(cfg.supabaseUrl + "/functions/v1/owj-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.publishableKey, Authorization: "Bearer " + (session?.access_token || cfg.publishableKey) },
      body: JSON.stringify({ message: question, history: history.slice(-6) }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || (response.status === 429 ? "سهمیهٔ امروز تمام شده؛ بعداً دوباره امتحان کن." : "پاسخ‌گویی موقتاً در دسترس نیست."));
    pending.remove();
    const answer = String(result.answer || "پاسخی دریافت نشد."); addMessage("assistant", answer);
    history.push({ role: "user", content: question }, { role: "assistant", content: answer });
    if (quota && result.remaining_requests != null) quota.textContent = "مانده امروز: " + result.remaining_requests + " درخواست";
  } catch (error) { pending.remove(); addMessage("assistant", error.message || "خطای ارتباط با دستیار."); }
  finally { busy = false; send.disabled = false; send.textContent = "ارسال ↗"; input?.focus(); }
});
