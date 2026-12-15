import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const social = await read("../social-app.js");
const community = await read("../community.html");
const home = await read("../home.html");
const homeStyles = await read("../home.css");
const webviewMode = await read("../webview-mode.js");
const worker = await read("../service-worker.js");
const styles = await read("../community.css");

test("profile navigation is delegated globally and covers feed, comments, public chat and private messages", () => {
  assert.ok(social.includes("function wirePublicProfileNavigation()"));
  assert.ok(social.includes('document.addEventListener("click", event => {'));
  assert.ok(social.includes('origin?.closest("[data-explore-profile]")'));
  assert.ok(social.includes("wirePublicProfileNavigation();"));
  assert.ok(social.includes("class=\"post-author-meta post-author-profile\" data-explore-profile="));
  assert.ok(social.includes("class=\"profile-avatar-trigger\" data-explore-profile="));
  assert.ok(social.includes("class=\"comment-author-profile\" data-explore-profile="));
  assert.ok(social.includes("chat-bubble-author profile-name-trigger\" data-explore-profile="));
  assert.ok(social.includes("profileCache.get(id)"));
  assert.ok(social.includes("requestVersion !== publicProfileRequestVersion"));
  assert.doesNotMatch(social, /profileButton=event\.target\.closest\("\[data-explore-profile\]"\)/);
});

test("signed media URLs and profile reads are deduplicated and cached in memory", () => {
  assert.ok(social.includes("const signedUrlPending = new Map()"));
  assert.ok(social.includes("const pending = signedUrlPending.get(path)"));
  assert.ok(social.includes("const profileCache = new Map()"));
  assert.ok(social.includes("const profilePending = new Map()"));
  assert.ok(social.includes("const PROFILE_CACHE_TTL_MS = 60_000"));
  assert.ok(social.includes("function clearSignedUrlCache()"));
  assert.ok(social.includes("function clearProfileCache()"));
  assert.ok(social.includes("clearSignedUrlCache();"));
  assert.ok(social.includes("clearProfileCache();"));
});

test("post publishing prepends a single new card instead of reloading the full feed", () => {
  const submit = social.slice(
    social.indexOf("async function submitPost(event) {"),
    social.indexOf("async function openStoryComposer()"),
  );
  assert.ok(submit.includes("prependPublishedPost(createdPost"));
  assert.doesNotMatch(submit, /loadFeed\s*\(/);
  assert.ok(social.includes('container.insertAdjacentHTML("afterbegin", cardHtml)'));
  assert.ok(social.includes("function renderCommentLine(comment, author)"));
  assert.ok(social.includes("function prependCommentToCard(card, comment)"));
});

test("comments and poll votes update only their own card without refreshing the feed", () => {
  const commentSubmit = social.slice(
    social.indexOf("async function submitComment(event) {"),
    social.indexOf("async function savePost(postId)"),
  );
  const pollVote = social.slice(
    social.indexOf("async function castPollVote(button) {"),
    social.indexOf("async function loadWeatherHub()"),
  );
  assert.doesNotMatch(commentSubmit, /loadFeed\s*\(|openExplorePostDetail\s*\(/);
  assert.ok(commentSubmit.includes("prependCommentToCard(card, createdComment)"));
  assert.ok(pollVote.includes("votesResult"));
  assert.ok(pollVote.includes("poll.querySelectorAll(\"[data-poll-vote]\")"));
  assert.doesNotMatch(pollVote, /loadFeed\s*\(/);
});

test("chat sends do not duplicate the history fetch already triggered by realtime", () => {
  const publicSend = social.slice(
    social.indexOf("async function sendChat(event) {"),
    social.indexOf("function switchChatMode(mode)"),
  );
  const privateSend = social.slice(
    social.indexOf("async function sendDirectMessage(event) {"),
    social.indexOf("async function editDirectMessage(messageId, currentBody)"),
  );
  assert.doesNotMatch(publicSend, /loadRoomMessages\s*\(/);
  assert.doesNotMatch(privateSend, /loadDirectMessages\s*\(/);
  assert.ok(social.includes('event: "INSERT", schema: "public", table: "chat_messages"'));
});

test("community assets invalidate old browser caches after the incremental UI update", () => {
  assert.ok(community.includes("social-app.js?v=20261215c"));
  assert.ok(worker.includes('owj-v47-android-webview-safe-area'));
  assert.doesNotMatch(social, /location\.reload\s*\(/);
  assert.ok(styles.includes(".profile-avatar-trigger"));
  assert.ok(styles.includes(".comment-author-profile"));
});


test("Android WebView receives an app-only bottom inset while regular browsers keep the original layout", () => {
  for (const page of [home, community]) {
    assert.ok(page.includes("webview-mode.js?v=20261215b"));
    assert.ok(page.includes('/Android/i.test(ua)'));
    assert.ok(page.includes("webview-mode.js?v=20261215b"));
    assert.ok(page.includes('href="./' + (page === home ? "home.css" : "community.css") + '?v=20261215-webview2"'));
  }

  assert.ok(webviewMode.includes('document.documentElement.classList.add("android-webview")'));
  assert.ok(homeStyles.includes("html.android-webview .mobile-nav"));
  assert.ok(homeStyles.includes("bottom: max(64px, env(safe-area-inset-bottom, 0px))"));
  assert.ok(styles.includes("html.android-webview .mobile-nav"));
  assert.ok(styles.includes("html.android-webview .toast"));
  assert.ok(styles.includes("bottom: 144px"));
  assert.ok(homeStyles.includes("html.android-webview body"));
  assert.ok(styles.includes("html.android-webview body"));
});


test("Android WebView mode supports app-builder UA overrides, persistence and diagnostics", () => {
  assert.ok(webviewMode.includes('params.get("owjapp") === "1"'));
  assert.ok(webviewMode.includes('localStorage.getItem("owj.android.webview")'));
  assert.ok(webviewMode.includes('localStorage.setItem("owj.android.webview", "1")'));
  assert.ok(webviewMode.includes('"AndroidBridge" in window'));
  assert.ok(webviewMode.includes('params.get("owjdebug") === "1"'));
  assert.ok(webviewMode.includes("Mobile nav bottom: "));
  assert.ok(homeStyles.includes("padding-bottom: 136px"));
});
