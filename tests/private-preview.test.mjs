import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../private-preview.html", import.meta.url), "utf8");
const script = await readFile(new URL("../private-preview.js", import.meta.url), "utf8");

test("private login page exposes password recovery and confirmation resend", () => {
  assert.match(html, /id="forgotButton"/);
  assert.match(html, /id="resendConfirmationButton"/);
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
