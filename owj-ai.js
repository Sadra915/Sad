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
let conversationId = localStorage.getItem("owj-ai-conversation-id") || null;
let busy = false;
let aiReady = false;
const aiShell = form?.closest(".owj-ai-shell");
const comingSoon = $("#owjAiComingSoon");
function setAiReady(ready) {
  aiReady = !!ready;
  aiShell?.classList.toggle("is-coming-soon", !aiReady);
  if (comingSoon) comingSoon.hidden = aiReady;
  if (send) send.disabled = !aiReady;
  if (quota && !aiReady) quota.textContent = "به‌زودی";
}
async function checkAiAvailability() {
  if (!cfg.supabaseUrl || !cfg.publishableKey) { setAiReady(false); return; }
  try {
    const response = await fetch(cfg.supabaseUrl + "/functions/v1/owj-ai", { method: "GET", headers: { apikey: cfg.publishableKey }, cache: "no-store" });
    const status = await response.json().catch(() => ({}));
    setAiReady(response.ok && status.ready === true);
  } catch { setAiReady(false); }
}
async function loadOwjAiQuota() {
  if (!quota || !cfg.supabaseUrl || !cfg.publishableKey) return;
  try {
    const { data: { session } } = await client.auth.getSession();
    const quotaHeaders = { apikey: cfg.publishableKey };
    if (session?.access_token) quotaHeaders.Authorization = "Bearer " + session.access_token;
    const response = await fetch(cfg.supabaseUrl + "/functions/v1/owj-ai?action=quota", {
      headers: quotaHeaders,
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.remaining_tokens == null) throw new Error(data.error || "quota unavailable");
    quota.textContent = "مانده " + Number(data.remaining_tokens).toLocaleString("fa-IR") + " از " + Number(data.token_limit ?? 0).toLocaleString("fa-IR") + " توکن";
    quota.title = "مصرف‌شده: " + Number(data.used_tokens ?? 0).toLocaleString("fa-IR") + " توکن؛ تمدید: " + (data.period_resets_at ? new Date(data.period_resets_at).toLocaleString("fa-IR") : "پایان دورهٔ سه‌روزه");
    quota.setAttribute("aria-label", quota.title);
  } catch {
    quota.textContent = "موجودی توکن در دسترس نیست";
    quota.title = "برای دریافت موجودی، اتصال سرویس را بررسی کن.";
  }
}
checkAiAvailability();
loadOwjAiQuota();
client?.auth.onAuthStateChange(() => { Promise.resolve().then(loadOwjAiQuota); });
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
  if (!aiReady) { addMessage("assistant", "دستیار هوشمند اوج به‌زودی فعال می‌شود. 🌦️"); return; }
  if (!client) { addMessage("assistant", "اتصال سرویس هوش مصنوعی پیکربندی نشده است."); return; }
  busy = true; send.disabled = true; send.textContent = "…";
  input.value = ""; addMessage("user", question);
  const pending = document.createElement("article"); pending.className = "owj-ai-message assistant"; pending.textContent = "در حال بررسی اطلاعات اوج…"; messages.append(pending);
  try {
    const { data: { session } } = await client.auth.getSession();
    const ownerKey = "owj-ai-conversation-owner";
    if (session?.user?.id && localStorage.getItem(ownerKey) && localStorage.getItem(ownerKey) !== session.user.id) { conversationId = null; localStorage.removeItem("owj-ai-conversation-id"); }
    if (session?.user?.id) localStorage.setItem(ownerKey, session.user.id);
    const response = await fetch(cfg.supabaseUrl + "/functions/v1/owj-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.publishableKey, ...(session?.access_token ? { Authorization: "Bearer " + session.access_token } : {}) },
      body: JSON.stringify({ message: question, conversation_id: conversationId, history: history.slice(-8) }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || (response.status === 429 ? "سهمیهٔ این دوره تمام شده؛ بعداً دوباره امتحان کن." : "پاسخ‌گویی موقتاً در دسترس نیست."));
    pending.remove();
    const answer = String(result.answer || "پاسخی دریافت نشد."); addMessage("assistant", answer);
    if (result.conversation_id) { conversationId = result.conversation_id; localStorage.setItem("owj-ai-conversation-id", conversationId); }
    history.push({ role: "user", content: question }, { role: "assistant", content: answer });
    if (quota && result.remaining_tokens != null) { quota.textContent = "مانده " + Number(result.remaining_tokens).toLocaleString("fa-IR") + " توکن"; loadOwjAiQuota(); } else loadOwjAiQuota();
  } catch (error) { pending.remove(); addMessage("assistant", error.message || "خطای ارتباط با دستیار."); }
  finally { busy = false; send.disabled = false; send.textContent = "ارسال ↗"; input?.focus(); }
});
