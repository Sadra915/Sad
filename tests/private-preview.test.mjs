import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../private-preview.html", import.meta.url), "utf8");
const script = await readFile(new URL("../private-preview.js", import.meta.url), "utf8");

test("private login page exposes password recovery and confirmation resend", () => {
  assert.match(html, /id="forgotButton"/);
  assert.match(html, /id="resendConfirmationButton"[^>]*hidden/);
  assert.match(html, /id="recoveryPanel"/);
  assert.match(html, /id="savePasswordButton"/);
});

test("private auth emails always return to the canonical GitHub Pages callback", () => {
  assert.match(script, /https:\/\/sadra915\.github\.io\/Sad\/private-preview\.html/);
  assert.match(script, /resetPasswordForEmail\(email,\s*\{\s*redirectTo:\s*PRIVATE_CALLBACK_URL/);
  assert.match(script, /emailRedirectTo:\s*PRIVATE_CALLBACK_URL/);
});

test("unconfirmed-account flow can resend signup confirmation", () => {
  assert.match(script, /client\.auth\.resend\(\{/);
  assert.match(script, /type:\s*"signup"/);
  assert.match(script, /resendConfirmationButton\.hidden\s*=\s*false/);
});

test("password recovery event opens a dedicated reset screen", () => {
  assert.match(script, /event === "PASSWORD_RECOVERY"/);
  assert.match(script, /function enterRecovery\(session\)/);
  assert.match(script, /client\.auth\.updateUser\(\{ password \}\)/);
});

test("private login explains ambiguous credentials and protects confirmation resend from spam", () => {
  assert.match(script, /رمز عبور نادرست است یا ایمیل هنوز تأیید نشده/);
  assert.match(script, /function startConfirmationCooldown/);
  assert.ok(script.includes("Date.now() < confirmationCooldownUntil"));
});
test("private login page bypasses stale service-worker cache", async () => {
  const worker = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");
  assert.match(worker, /owj-v21-offline-modules-security/);
  assert.match(worker, /private-preview/);
  assert.ok(worker.includes('fetch(request, { cache: "no-store" })'));
});
