import { createClient } from "@supabase/supabase-js";

const BUCKET = "owj-nature-bot-cache";
const MANIFEST_PATH = "current.json";
const MAX_FEED_ITEMS = 60;
const MAX_SEEN_IDS = 300;
const MAX_BATCH_SIZE = 50;
const MAX_IMAGE_CHECKS = 6;
const SOURCE_RETRY_MS = 10 * 60 * 1000;
const USER_AGENT = "SadNatureBot/1.0 (https://sadra915.github.io/community.html)";
const TOPICS = [
  "clouds",
  "thunderstorm",
  "rainfall",
  "snowy mountain",
  "lightning",
  "mountain landscape",
  "forest landscape",
  "ocean waves",
  "waterfall",
  "aurora",
  "sunset sky",
  "weather phenomena",
];

type NatureImage = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  width: number;
  height: number;
  author: string;
  license: string;
  licenseUrl: string | null;
  sourceUrl: string;
  sourceName: "Wikimedia Commons";
};

type NatureManifest = {
  version: 1;
  updated_at: string | null;
  checked_at: string | null;
  retry_after: string | null;
  last_error: string | null;
  last_topic: string | null;
  items: Array<NatureImage & { publishedAt: string }>;
  pool: NatureImage[];
  seen: string[];
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function readServiceKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw) as Record<string, unknown>;
      const preferred = keys.default;
      if (typeof preferred === "string" && preferred) return preferred;
      const anyKey = Object.values(keys).find(value => typeof value === "string" && value);
      if (typeof anyKey === "string") return anyKey;
    } catch {
      // Continue to the legacy variable below.
    }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Supabase server secret is not available in this Edge Function.");
}

function createAdminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL is not configured.");
  return createClient(url, readServiceKey(), {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

function htmlToText(value: unknown, limit = 220): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_match, code) => {
      const value = Number(code);
      return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : "";
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "upload.wikimedia.org" ||
      !url.pathname.startsWith("/wikipedia/commons/") ||
      !/\\.(?:jpe?g|png|webp)$/i.test(url.pathname)
    ) return null;
    return url.href;
  } catch {
    return null;
  }
}

function safeCommonsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "commons.wikimedia.org") return null;
    return url.href;
  } catch {
    return null;
  }
}

function safeLicenseUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !["creativecommons.org", "www.gnu.org", "commons.wikimedia.org"].includes(url.hostname)
    ) return null;
    return url.href;
  } catch {
    return null;
  }
}

function isValidNatureImage(value: unknown): value is NatureImage {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<NatureImage>;
  const title = String(item.title || "");
  const description = String(item.description || "");
  return Boolean(
    item.id &&
    natureBotPhotoTextAllowed(title + " " + description) &&
    safeImageUrl(item.imageUrl) &&
    safeCommonsUrl(item.sourceUrl) &&
    item.license &&
    isReusableLicense(item.license)
  );
}

function natureBotPhotoTextAllowed(value: string): boolean {
  return !/\\b(?:symbol|icon|logo|flag|map|chart|diagram|clipart|coat of arms|weather symbol)\\b/i.test(value);
}

function isReusableLicense(value: string): boolean {
  const normalized = value.trim().replace(/\s+/g, " ");
  return /^CC\s*0(?:\s|$)/i.test(normalized) ||
    /^CC\s+BY(?:-SA)?(?:\s|$)/i.test(normalized) ||
    /^Public\s+Domain(?:\s|$)/i.test(normalized) ||
    /^Public\s+domain\s+mark/i.test(normalized);
}

function randomInt(max: number): number {
  if (max <= 1) return 0;
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return bytes[0] % max;
}

function shuffle<T>(values: T[]): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function emptyManifest(): NatureManifest {
  return {
    version: 1,
    updated_at: null,
    checked_at: null,
    retry_after: null,
    last_error: null,
    last_topic: null,
    items: [],
    pool: [],
    seen: [],
  };
}

async function readManifest(admin: ReturnType<typeof createAdminClient>): Promise<NatureManifest> {
  const { data, error } = await admin.storage.from(BUCKET).download(MANIFEST_PATH);
  if (error) {
    const message = String(error.message || "").toLowerCase();
    if (message.includes("not found") || String((error as { statusCode?: string }).statusCode) === "404") {
      return emptyManifest();
    }
    throw new Error("Could not read the Nature Bot cache manifest: " + error.message);
  }
  if (!data) return emptyManifest();

  try {
    const parsed = JSON.parse(await data.text()) as Partial<NatureManifest>;
    return {
      ...emptyManifest(),
      ...parsed,
      items: Array.isArray(parsed.items) ? parsed.items.filter(isValidNatureImage).slice(-MAX_FEED_ITEMS) : [],
      pool: Array.isArray(parsed.pool) ? parsed.pool.filter(isValidNatureImage).slice(0, MAX_BATCH_SIZE) : [],
      seen: Array.isArray(parsed.seen) ? parsed.seen.slice(-MAX_SEEN_IDS) : [],
    };
  } catch {
    return emptyManifest();
  }
}

async function writeManifest(
  admin: ReturnType<typeof createAdminClient>,
  manifest: NatureManifest,
): Promise<void> {
  const body = new Blob([JSON.stringify(manifest)], { type: "application/json; charset=utf-8" });
  const { error } = await admin.storage.from(BUCKET).upload(MANIFEST_PATH, body, {
    contentType: "application/json",
    cacheControl: "10",
    upsert: true,
  });
  if (error) throw new Error("Could not update the Nature Bot cache manifest: " + error.message);
}

function toNatureImage(page: Record<string, unknown>): NatureImage | null {
  const pageId = page.pageid;
  const title = typeof page.title === "string" ? page.title : "";
  const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] as Record<string, unknown> : null;
  if (!pageId || !title || !info) return null;
  const ext = (info.extmetadata && typeof info.extmetadata === "object")
    ? info.extmetadata as Record<string, { value?: unknown }>
    : {};
  const license = htmlToText(ext.LicenseShortName?.value, 90);
  if (!license || !isReusableLicense(license)) return null;

  const imageUrl = safeImageUrl(info.thumburl) || safeImageUrl(info.url);
  const sourceUrl = safeCommonsUrl(info.descriptionurl);
  if (!imageUrl || !sourceUrl) return null;

  const mime = typeof info.mime === "string" ? info.mime.toLowerCase() : "";
  // This gallery is for real nature photographs, not vector icons, maps or charts.
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return null;

  const plainTitle = title.replace(/^File:/i, "").replace(/_/g, " ").trim();
  const description = htmlToText(ext.ImageDescription?.value || ext.ObjectName?.value, 280);
  if (/\\b(?:symbol|icon|logo|flag|map|chart|diagram|clipart|coat of arms|weather symbol)\\b/i.test(`${plainTitle} ${description}`)) {
    return null;
  }
  return {
    id: String(pageId),
    title: plainTitle.slice(0, 180) || "Nature photograph",
    description,
    imageUrl,
    width: Math.max(1, Math.min(8000, Number(info.thumbwidth || info.width) || 1440)),
    height: Math.max(1, Math.min(8000, Number(info.thumbheight || info.height) || 960)),
    author: htmlToText(ext.Artist?.value || ext.Credit?.value, 160),
    license,
    licenseUrl: safeLicenseUrl(ext.LicenseUrl?.value),
    sourceUrl,
    sourceName: "Wikimedia Commons",
  };
}

async function fetchImageBatch(topic: string, seen: Set<string>): Promise<NatureImage[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: topic,
    gsrnamespace: "6",
    gsrlimit: String(MAX_BATCH_SIZE),
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "1440",
    maxlag: "5",
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: {
      "Accept": "application/json",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Wikimedia Commons returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error.info || "Wikimedia API error."));
  const pages = Array.isArray(payload?.query?.pages) ? payload.query.pages : [];
  return shuffle(pages
    .map((page: Record<string, unknown>) => toNatureImage(page))
    .filter((item: NatureImage | null): item is NatureImage => Boolean(item && !seen.has(item.id))));
}

async function fetchCandidateBatch(manifest: NatureManifest): Promise<void> {
  const seen = new Set([
    ...manifest.seen,
    ...manifest.items.map(item => item.id),
  ]);
  const start = randomInt(TOPICS.length);
  let lastError = "No reusable images were found.";

  for (let attempt = 0; attempt < 3; attempt++) {
    const topic = TOPICS[(start + attempt) % TOPICS.length];
    try {
      const candidates = await fetchImageBatch(topic, seen);
      manifest.last_topic = topic;
      if (candidates.length) {
        manifest.pool = candidates.slice(0, MAX_BATCH_SIZE);
        manifest.last_error = null;
        manifest.retry_after = null;
        return;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Wikimedia request failed.";
      console.warn("Sad Nature Bot source request failed:", lastError);
    }
  }

  manifest.last_error = lastError.slice(0, 240);
  manifest.retry_after = new Date(Date.now() + SOURCE_RETRY_MS).toISOString();
}

async function isImageAvailable(imageUrl: string): Promise<boolean> {
  const options = {signal: AbortSignal.timeout(7000), redirect: "follow" as RequestRedirect};
  try {
    const response = await fetch(imageUrl, {...options, method: "HEAD"});
    const contentType = response.headers.get("content-type") || "";
    if (response.ok && contentType.toLowerCase().startsWith("image/")) return true;
    if (response.status !== 405 && response.status !== 501) return false;
  } catch {
    return false;
  }
  try {
    const response = await fetch(imageUrl, {
      ...options,
      method: "GET",
      headers: {"Range": "bytes=0-0"},
    });
    const contentType = response.headers.get("content-type") || "";
    await response.body?.cancel();
    return response.ok && contentType.toLowerCase().startsWith("image/");
  } catch {
    return false;
  }
}

async function nextValidImage(manifest: NatureManifest): Promise<NatureImage | null> {
  if (!manifest.pool.length) {
    const retryAfter = manifest.retry_after ? new Date(manifest.retry_after).getTime() : 0;
    if (retryAfter > Date.now()) return null;
    await fetchCandidateBatch(manifest);
  }

  for (let attempt = 0; attempt < MAX_IMAGE_CHECKS && manifest.pool.length; attempt++) {
    const index = randomInt(manifest.pool.length);
    const candidate = manifest.pool.splice(index, 1)[0];
    if (!candidate || manifest.seen.includes(candidate.id)) continue;
    if (await isImageAvailable(candidate.imageUrl)) return candidate;
    console.warn("Sad Nature Bot skipped unavailable image:", candidate.id);
  }

  if (!manifest.pool.length && !manifest.retry_after) {
    manifest.retry_after = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    manifest.last_error = "The current source batch had no reachable images.";
  }
  return null;
}

async function rotateOneImage(admin: ReturnType<typeof createAdminClient>) {
  const manifest = await readManifest(admin);
  manifest.checked_at = new Date().toISOString();

  const image = await nextValidImage(manifest);
  if (!image) {
    await writeManifest(admin, manifest);
    return {rotated: false, remaining: manifest.pool.length, reason: manifest.last_error || "waiting-for-source"};
  }

  const publishedAt = new Date().toISOString();
  manifest.items = [...manifest.items, {...image, publishedAt}].slice(-MAX_FEED_ITEMS);
  manifest.seen = [...new Set([...manifest.seen, image.id])].slice(-MAX_SEEN_IDS);
  manifest.updated_at = publishedAt;
  manifest.last_error = null;
  manifest.retry_after = null;
  await writeManifest(admin, manifest);

  console.log("Sad Nature Bot rotated image", {
    id: image.id,
    topic: manifest.last_topic,
    remainingInPool: manifest.pool.length,
    feedSize: manifest.items.length,
  });
  return {rotated: true, imageId: image.id, remaining: manifest.pool.length};
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json(405, {error: "Method not allowed."});

  const token = request.headers.get("x-owj-bot-token") || "";
  if (!token) return json(401, {error: "Unauthorized."});

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error("Sad Nature Bot server configuration error:", error);
    return json(500, {error: "Nature Bot server configuration is incomplete."});
  }

  const {data: validToken, error: tokenError} = await admin.rpc("owj_nature_bot_is_valid_token", {
    p_token: token,
  });
  if (tokenError || validToken !== true) return json(401, {error: "Unauthorized."});

  const {data: claimed, error: claimError} = await admin.rpc("owj_nature_bot_claim_rotation");
  if (claimError) {
    console.error("Sad Nature Bot lock error:", claimError.message);
    return json(500, {error: "Could not acquire the rotation lock."});
  }
  if (claimed !== true) return json(202, {rotated: false, reason: "rotation-already-running"});

  try {
    const result = await rotateOneImage(admin);
    return json(200, result);
  } catch (error) {
    console.error("Sad Nature Bot rotation failed:", error);
    return json(500, {error: "Nature Bot rotation failed."});
  } finally {
    const {error: releaseError} = await admin.rpc("owj_nature_bot_release_rotation");
    if (releaseError) console.error("Sad Nature Bot lock release failed:", releaseError.message);
  }
});
