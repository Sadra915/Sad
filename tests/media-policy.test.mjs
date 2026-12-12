import test from "node:test";
import assert from "node:assert/strict";
import { getMediaDecision, hasValidMediaSignature } from "../media-policy.mjs";

test("Free can upload supported images and compression is enabled", () => {
  const result = getMediaDecision({ type: "image/jpeg", size: 2 * 1024 * 1024 }, false);
  assert.equal(result.kind, "image");
  assert.equal(result.compress, true);
  assert.equal(result.preserveOriginal, false);
});

test("Free cannot upload video", () => {
  assert.throws(
    () => getMediaDecision({ type: "video/mp4", size: 1024 }, false),
    /فقط برای حساب پرمیوم/
  );
});

test("Premium preserves images and can upload videos", () => {
  const image = getMediaDecision({ type: "image/png", size: 4 * 1024 * 1024 }, true);
  const video = getMediaDecision({ type: "video/mp4", size: 20 * 1024 * 1024 }, true);
  assert.equal(image.compress, false);
  assert.equal(image.preserveOriginal, true);
  assert.equal(video.kind, "video");
  assert.equal(video.preserveOriginal, true);
});

test("Invalid MIME types and oversized files are rejected", () => {
  assert.throws(() => getMediaDecision({ type: "image/svg+xml", size: 10 }, true));
  assert.throws(() => getMediaDecision({ type: "image/jpeg", size: 16 * 1024 * 1024 }, false));
  assert.throws(() => getMediaDecision({ type: "video/webm", size: 26 * 1024 * 1024 }, true));
});

test("Image magic bytes are checked", () => {
  assert.equal(hasValidMediaSignature("image/jpeg", Uint8Array.from([0xff,0xd8,0xff,0,0,0,0,0])), true);
  assert.equal(hasValidMediaSignature("image/png", Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])), true);
  assert.equal(hasValidMediaSignature("image/webp", new TextEncoder().encode("RIFF0000WEBP")), true);
  assert.equal(hasValidMediaSignature("image/jpeg", new TextEncoder().encode("hello-world")), false);
});

test("Video container signatures are checked", () => {
  const mp4 = new Uint8Array(16);
  mp4.set(new TextEncoder().encode("ftyp"), 4);
  assert.equal(hasValidMediaSignature("video/mp4", mp4), true);
  assert.equal(hasValidMediaSignature("video/webm", Uint8Array.from([0x1a,0x45,0xdf,0xa3,0,0,0,0])), true);
  assert.equal(hasValidMediaSignature("video/mp4", new TextEncoder().encode("not a video file")), false);
});
