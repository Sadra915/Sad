import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../private-preview.html", import.meta.url), "utf8");
const script = await readFile(new URL("../private-preview.js", import.meta.url), "utf8");

test("private owner page is login-only and has no email-confirmation flow", () => {
  assert.match(html, /id="loginForm"/);
  assert.match(html, /id="forgotButton"/);
  assert.doesNotMatch(html, /resendConfirmationButton|signupButton|signupFields|ایمیل تأیید/);
  assert.doesNotMatch(script, /auth\.resend|emailRedirectTo|email_not_confirmed|signupMode|signupButton|resendConfirmationButton/);
});

test("private access is granted only after server-side owner-role validation", () => {
  assert.match(script, /from\("admin_users"\)/);
  assert.match(script, /role\?\.role !== "owner"/);
  assert.match(script, /window\.location\.replace\("\.\/home\.html"\)/);
});

test("password recovery remains available", () => {
  assert.match(script, /resetPasswordForEmail\(email/);
  assert.match(script, /event === "PASSWORD_RECOVERY"/);
  assert.match(script, /client\.auth\.updateUser\(\{ password \}\)/);
});

test("private login page bypasses stale service-worker cache", async () => {
  const worker = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");
  assert.match(worker, /const CACHE_VERSION = "owj-v\\d+-[^"]+";/);
  assert.match(worker, /private-preview/);
  assert.ok(worker.includes('fetch(request, { cache: "no-store" })'));
});
