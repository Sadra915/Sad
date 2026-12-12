const MiB = 1024 * 1024;

export const MEDIA_LIMITS = Object.freeze({
  freeImageBytes: 15 * MiB,
  premiumMediaBytes: 25 * MiB,
});

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);

export function getMediaDecision(file, premium = false) {
  if (!file || typeof file.size !== "number" || typeof file.type !== "string") {
    throw new TypeError("فایل معتبر انتخاب نشده است.");
  }
  const type = file.type.toLowerCase();
  const isImage = IMAGE_TYPES.has(type);
  const isVideo = VIDEO_TYPES.has(type);
  if (!isImage && !isVideo) {
    throw new Error("فقط عکس JPEG، PNG، WebP و ویدئوی MP4 یا WebM پشتیبانی می‌شود.");
  }
  if (isVideo && !premium) {
    throw new Error("انتشار ویدئو فقط برای حساب پرمیوم فعال است.");
  }
  const maxBytes = premium ? MEDIA_LIMITS.premiumMediaBytes : MEDIA_LIMITS.freeImageBytes;
  if (file.size <= 0 || file.size > maxBytes) {
    const maxMiB = Math.round(maxBytes / MiB);
    throw new Error(`حجم فایل باید بیشتر از صفر و حداکثر ${maxMiB} مگابایت باشد.`);
  }
  return Object.freeze({
    kind: isVideo ? "video" : "image",
    compress: isImage && !premium,
    preserveOriginal: !!premium,
    maxBytes,
  });
}

export function hasValidMediaSignature(type, input) {
  const bytes = input instanceof Uint8Array
    ? input
    : input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : null;
  if (!bytes || bytes.length < 8) return false;
  const ascii = (start, count) => String.fromCharCode(...bytes.slice(start, start + count));
  switch (String(type || "").toLowerCase()) {
    case "image/jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png":
      return [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((value, i) => bytes[i] === value);
    case "image/webp":
      return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "video/mp4":
      return bytes.length >= 12 && ascii(4, 4) === "ftyp";
    case "video/webm":
      return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    default:
      return false;
  }
}
