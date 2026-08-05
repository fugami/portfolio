// Auto-thumbnail pipeline. Given a project's content or asset URL, find the
// best available picture and persist it to our own media storage, so the index
// always has useful media with no manual upload step.
//
// A plain screenshot is NOT good enough: X/Twitter renders an "open in the app"
// interstitial (and an age gate on some posts) to headless browsers, so the shot
// comes back as a login wall rather than the video. Instead we cascade:
//
//   1. Project-page media  — first uploaded image, otherwise first uploaded
//                            video. Videos are rendered at a deterministic frame
//                            by the index UI.
//   2. Provider thumbnail  — YouTube, Vimeo, Instagram and X all expose a poster
//                            frame without requiring credentials.
//   3. OG image            — first read the page directly, then ask Microlink.
//   4. Screenshot          — last resort for ordinary pages with no preview.
//
// Env:
//   MICROLINK_API_KEY          optional; raises rate limits (sent as x-api-key)
//   SCREENSHOT_PROVIDER        "microlink" (default) | "screenshotone"
//   SCREENSHOTONE_ACCESS_KEY   required if SCREENSHOT_PROVIDER=screenshotone
//
// Every step is best-effort: total failure returns null and the UI falls back to
// its procedural placeholder. A thumbnail problem must never block a save.

import { storeMedia } from "./media";
import type { Project } from "./types";

const TIMEOUT_MS = 25_000;
const BROWSER_HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; JordanMitchellPortfolio/1.0)",
};

/** Provider "no image available" defaults — worse than our own placeholder. */
const JUNK_IMAGE = [
  "abs.twimg.com/rweb/ssr/default", // X's generic OG card
  "/default/v2/og/image.png",
  "twitter_card_default",
  "instagram_default",
];

async function fetchTimeout(url: string, init?: RequestInit, ms = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

const isJunk = (url: string) => JUNK_IMAGE.some((j) => url.includes(j));

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** URLs inside an HTML/Markdown project body, in authoring order. */
function tagSources(content: string, tag: string): string[] {
  const out: string[] = [];
  const tags = content.match(new RegExp(`<${tag}\\b[^>]*>`, "gi")) ?? [];
  for (const html of tags) {
    const src = html.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (src) out.push(decodeHtml(src));
  }
  return out;
}

export type EmbeddedThumbnail = { url: string; kind: "image" | "video" };

/** Prefer a still image in the page; use an uploaded video only when needed. */
export function embeddedThumbnail(content?: string | null): EmbeddedThumbnail | null {
  if (!content) return null;

  const htmlImages = tagSources(content, "img");
  const markdownImages = [...content.matchAll(/!\[[^\]]*\]\((?:<)?([^\s)>]+)(?:>)?(?:\s+["'][^"']*["'])?\)/g)]
    .map((match) => decodeHtml(match[1]));
  const image = htmlImages[0] ?? markdownImages[0];
  if (image && !image.startsWith("blob:")) return { url: image, kind: "image" };

  const video = [...tagSources(content, "video"), ...tagSources(content, "source")]
    .find((url) => !url.startsWith("blob:"));
  return video ? { url: video, kind: "video" } : null;
}

/** HEAD the URL to confirm it's a real, reachable image. */
async function isLiveImage(url: string): Promise<boolean> {
  try {
    const r = await fetchTimeout(url, { method: "HEAD" }, 12_000);
    return r.ok && (r.headers.get("content-type") || "").startsWith("image/");
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 1. Provider-specific thumbnails
// ---------------------------------------------------------------------------

function youTubeId(url: string): string | null {
  const m =
    url.match(/[?&]v=([A-Za-z0-9_-]{6,})/) ||
    url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/) ||
    url.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

function xStatus(url: string): { screenName: string; id: string } | null {
  try {
    const u = new URL(url);
    if (!/(^|\.)(?:x|twitter)\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/([^/]+)\/status\/(\d+)/i);
    return m ? { screenName: m[1], id: m[2] } : null;
  } catch {
    return null;
  }
}

function instagramPost(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null;
    return u.pathname.match(/^\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/i)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function providerThumbnail(url: string): Promise<string | null> {
  const id = youTubeId(url);
  if (id && /youtube\.com|youtu\.be/.test(url)) {
    // maxres doesn't exist for every upload; hq always does.
    for (const q of ["maxresdefault", "hqdefault"]) {
      const candidate = `https://i.ytimg.com/vi/${id}/${q}.jpg`;
      if (await isLiveImage(candidate)) return candidate;
    }
  }

  if (/vimeo\.com/.test(url)) {
    try {
      const r = await fetchTimeout(
        `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`
      );
      if (r.ok) {
        const j = (await r.json()) as { thumbnail_url?: string };
        if (j.thumbnail_url) return j.thumbnail_url;
      }
    } catch {
      /* fall through */
    }
  }

  // Instagram's public media route redirects to the current CDN image. We copy
  // the response into our own storage later so its signed CDN URL cannot expire.
  const instagramId = instagramPost(url);
  if (instagramId) {
    // Instagram rejects some HEAD requests even when the corresponding GET is
    // valid, so defer validation to the download-and-store step.
    return `https://www.instagram.com/p/${instagramId}/media/?size=l`;
  }

  // X's page metadata is a login-card placeholder. FxTwitter's public embed API
  // exposes the post's actual photo/video poster; no X credentials are needed.
  const status = xStatus(url);
  if (status) {
    try {
      const r = await fetchTimeout(
        `https://api.fxtwitter.com/${encodeURIComponent(status.screenName)}/status/${status.id}`
      );
      if (r.ok) {
        const j = (await r.json()) as {
          tweet?: {
            media?: {
              all?: Array<{ thumbnail_url?: string; url?: string; type?: string }>;
            };
          };
        };
        const media = j.tweet?.media?.all ?? [];
        const candidate = media.find((item) => item.thumbnail_url)?.thumbnail_url
          ?? media.find((item) => item.type === "photo")?.url;
        if (candidate && !isJunk(candidate)) return candidate;
      }
    } catch {
      /* fall through */
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// 2 & 3. Microlink metadata / screenshot
// ---------------------------------------------------------------------------

function microlinkUrl(target: string, screenshot: boolean): string {
  const u = new URL("https://api.microlink.io/");
  u.searchParams.set("url", target);
  if (screenshot) {
    u.searchParams.set("screenshot", "true");
    u.searchParams.set("meta", "false");
    u.searchParams.set("filter", "screenshot.url");
  }
  return u.toString();
}

function microlinkHeaders(): Record<string, string> {
  return process.env.MICROLINK_API_KEY
    ? { "x-api-key": process.env.MICROLINK_API_KEY }
    : {};
}

/** Read public page metadata directly before spending a Microlink request. */
async function directOgImage(target: string): Promise<string | null> {
  try {
    const r = await fetchTimeout(target, {
      headers: {
        ...BROWSER_HEADERS,
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (!r.ok || !(r.headers.get("content-type") || "").includes("text/html")) return null;
    const html = await r.text();
    const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
    for (const tag of tags) {
      const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
      if (name !== "og:image" && name !== "twitter:image" && name !== "twitter:image:src") continue;
      const raw = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
      if (!raw) continue;
      const image = new URL(decodeHtml(raw), target).toString();
      if (!isJunk(image)) return image;
    }
    return null;
  } catch {
    return null;
  }
}

/** og:image / twitter:image via Microlink, ignoring provider placeholders. */
async function microlinkOgImage(target: string): Promise<string | null> {
  try {
    const r = await fetchTimeout(microlinkUrl(target, false), { headers: microlinkHeaders() });
    if (!r.ok) return null;
    const j = (await r.json()) as { data?: { image?: { url?: string }; logo?: { url?: string } } };
    const img = j?.data?.image?.url;
    if (img && !isJunk(img)) return img;
    return null;
  } catch {
    return null;
  }
}

async function screenshot(target: string): Promise<string | null> {
  const provider = (process.env.SCREENSHOT_PROVIDER || "microlink").toLowerCase();

  if (provider === "screenshotone") {
    const key = process.env.SCREENSHOTONE_ACCESS_KEY;
    if (!key) return null;
    const u = new URL("https://api.screenshotone.com/take");
    u.searchParams.set("access_key", key);
    u.searchParams.set("url", target);
    u.searchParams.set("viewport_width", "1280");
    u.searchParams.set("viewport_height", "800");
    u.searchParams.set("format", "jpg");
    u.searchParams.set("block_ads", "true");
    u.searchParams.set("block_cookie_banners", "true");
    u.searchParams.set("cache", "true");
    return u.toString();
  }

  try {
    const r = await fetchTimeout(microlinkUrl(target, true), { headers: microlinkHeaders() });
    if (!r.ok) return null;
    const j = (await r.json()) as { data?: { screenshot?: { url?: string } } };
    return j?.data?.screenshot?.url ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Capture + persist
// ---------------------------------------------------------------------------

function keyFor(target: string, ext: string): string {
  const slug = target
    .replace(/^https?:\/\//, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `thumb-${Date.now()}-${slug || "asset"}.${ext}`;
}

/** Which strategy produced a thumbnail — useful for backfill reporting. */
export type ThumbSource = "provider" | "og" | "screenshot";

export async function findThumbnailUrl(
  target: string
): Promise<{ url: string; via: ThumbSource } | null> {
  const provider = await providerThumbnail(target);
  if (provider) return { url: provider, via: "provider" };
  const direct = await directOgImage(target);
  if (direct) return { url: direct, via: "og" };
  const og = await microlinkOgImage(target);
  if (og) return { url: og, via: "og" };
  const shot = await screenshot(target);
  if (shot) return { url: shot, via: "screenshot" };
  return null;
}

/**
 * Resolve the best image for `target`, copy it into our media storage, and
 * return the public URL. Falls back to the remote URL if storage is unavailable,
 * and null if nothing could be found.
 */
export async function captureThumbnail(target: string): Promise<string | null> {
  const found = await findThumbnailUrl(target);
  if (!found) return null;

  try {
    const img = await fetchTimeout(found.url, { headers: BROWSER_HEADERS });
    if (!img.ok) return found.url;
    const contentType = img.headers.get("content-type") || "image/jpeg";
    const ext = contentType.includes("png") ? "png" : "jpg";
    const bytes = Buffer.from(await img.arrayBuffer());
    try {
      return await storeMedia(keyFor(target, ext), bytes, contentType);
    } catch {
      return found.url; // storage down — the remote URL still renders
    }
  } catch {
    return found.url;
  }
}

/** The best URL to pull a picture from for a project. */
export function thumbnailSource(p: Project): string | null {
  if (p.link_type === "external" && p.external_url) return p.external_url;
  return null;
}

/**
 * Resolve a project's index thumbnail, capturing one if needed.
 * Order: existing thumbnail → cover_image → embedded page image/video → fresh
 * capture from an external asset.
 * `force` re-captures even when a thumbnail already exists.
 */
export async function resolveThumbnail(
  p: Project,
  opts: { force?: boolean } = {}
): Promise<string | null> {
  if (!opts.force && p.thumbnail) return p.thumbnail;
  if (!opts.force && p.cover_image) return p.cover_image;
  const embedded = embeddedThumbnail(p.content);
  if (embedded) return embedded.url;
  const src = thumbnailSource(p);
  if (!src) return p.thumbnail ?? p.cover_image ?? null;
  return (await captureThumbnail(src)) ?? p.thumbnail ?? p.cover_image ?? null;
}
