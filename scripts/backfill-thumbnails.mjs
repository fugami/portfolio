// Backfill index thumbnails for existing projects.
//
//   npm run backfill-thumbnails                # fill missing thumbnails (store.json)
//   node scripts/backfill-thumbnails.mjs --free-only   # local media + provider posters only
//   node scripts/backfill-thumbnails.mjs --limit 20    # cap the metered calls
//   node scripts/backfill-thumbnails.mjs --force       # re-capture existing
//   node scripts/backfill-thumbnails.mjs --seed        # also write data/seed.json
//   node scripts/backfill-thumbnails.mjs --supabase    # push results to Supabase too
//
// Mirrors the cascade in src/lib/thumbnail.ts:
//   1. embedded  — first image in a project page; or a JPEG frame generated
//                  from the first locally-hosted video.
//   2. provider  — YouTube, Vimeo, Instagram and X poster images. Free.
//   3. og:image  — direct page metadata, then Microlink. Microlink is metered.
//   4. screenshot— Microlink screenshot; for ordinary pages. Metered, expensive.
//
// The free Microlink tier rate-limits (HTTP 429) well before 119 URLs, so the
// script stops the metered steps on the first 429 and tells you what's left.
// Re-run later to continue, or set MICROLINK_API_KEY for a higher ceiling.

import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { execFile } from "child_process";
import { promisify } from "util";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STORE = path.join(ROOT, "data", "store.json");
const SEED = path.join(ROOT, "data", "seed.json");
const args = process.argv.slice(2);
const FORCE = args.includes("--force");
const ALSO_SEED = args.includes("--seed");
const FREE_ONLY = args.includes("--free-only");
const TO_SUPABASE = args.includes("--supabase");
const LIMIT = (() => {
  const i = args.indexOf("--limit");
  return i >= 0 ? Number(args[i + 1]) || Infinity : Infinity;
})();

const JUNK = ["abs.twimg.com/rweb/ssr/default", "/default/v2/og/image.png", "twitter_card_default", "instagram_default"];
const BROWSER_HEADERS = { "user-agent": "Mozilla/5.0 (compatible; JordanMitchellPortfolio/1.0)" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decodeHtml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function tagSources(content, tag) {
  const out = [];
  const tags = content.match(new RegExp(`<${tag}\\b[^>]*>`, "gi")) ?? [];
  for (const html of tags) {
    const src = html.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (src) out.push(decodeHtml(src));
  }
  return out;
}

function embeddedThumb(content) {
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

async function loadEnv() {
  try {
    const raw = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  } catch {
    /* optional */
  }
}

function r2Config() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_BASE_URL } = process.env;
  if (!(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET && R2_PUBLIC_BASE_URL)) return null;
  return {
    client: new S3Client({
      region: "auto",
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    }),
    bucket: R2_BUCKET,
    base: R2_PUBLIC_BASE_URL.replace(/\/+$/, ""),
  };
}

let rateLimited = false;

const ytId = (u) => {
  const m =
    u.match(/[?&]v=([A-Za-z0-9_-]{6,})/) ||
    u.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/) ||
    u.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
};

function xStatus(url) {
  try {
    const u = new URL(url);
    if (!/(^|\.)(?:x|twitter)\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/([^/]+)\/status\/(\d+)/i);
    return m ? { screenName: m[1], id: m[2] } : null;
  } catch {
    return null;
  }
}

function instagramPost(url) {
  try {
    const u = new URL(url);
    if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null;
    return u.pathname.match(/^\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/i)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function liveImage(u) {
  try {
    const r = await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(12000) });
    return r.ok && (r.headers.get("content-type") || "").startsWith("image/");
  } catch {
    return false;
  }
}

/** Provider posters — free and unmetered. */
async function providerThumb(u) {
  const id = ytId(u);
  if (id && /youtube\.com|youtu\.be/.test(u)) {
    for (const q of ["maxresdefault", "hqdefault"]) {
      const c = `https://i.ytimg.com/vi/${id}/${q}.jpg`;
      if (await liveImage(c)) return c;
    }
  }
  if (/vimeo\.com/.test(u)) {
    try {
      const r = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(u)}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) {
        const j = await r.json();
        if (j.thumbnail_url) return j.thumbnail_url;
      }
    } catch {
      /* fall through */
    }
  }

  const instagramId = instagramPost(u);
  if (instagramId) {
    return `https://www.instagram.com/p/${instagramId}/media/?size=l`;
  }

  const status = xStatus(u);
  if (status) {
    try {
      const r = await fetch(`https://api.fxtwitter.com/${encodeURIComponent(status.screenName)}/status/${status.id}`, {
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) {
        const j = await r.json();
        const media = j?.tweet?.media?.all ?? [];
        const candidate = media.find((item) => item.thumbnail_url)?.thumbnail_url
          ?? media.find((item) => item.type === "photo")?.url;
        if (candidate && !JUNK.some((x) => candidate.includes(x))) return candidate;
      }
    } catch {
      /* fall through */
    }
  }
  return null;
}

async function directOg(target) {
  try {
    const r = await fetch(target, {
      headers: {
        ...BROWSER_HEADERS,
        accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok || !(r.headers.get("content-type") || "").includes("text/html")) return null;
    const html = await r.text();
    for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
      const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
      if (!["og:image", "twitter:image", "twitter:image:src"].includes(name)) continue;
      const raw = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
      if (!raw) continue;
      const image = new URL(decodeHtml(raw), target).toString();
      if (!JUNK.some((x) => image.includes(x))) return image;
    }
  } catch {
    /* fall through */
  }
  return null;
}

async function videoFrame(videoUrl, projectId, r2) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "portfolio-thumb-"));
  const frame = path.join(dir, `${projectId}.jpg`);
  try {
    let captured = false;
    for (const seek of ["1", "0"]) {
      try {
        await execFileAsync("ffmpeg", [
          "-y", "-ss", seek, "-i", videoUrl, "-frames:v", "1",
          "-vf", "scale=1200:-2:force_original_aspect_ratio=decrease", "-q:v", "3", frame,
        ], { timeout: 90000, maxBuffer: 1024 * 1024 });
        captured = true;
        break;
      } catch {
        /* try the first frame */
      }
    }
    if (!captured) return null;
    const bytes = await fs.readFile(frame);
    const key = `thumb-${projectId}.jpg`;
    if (r2) {
      await r2.client.send(new PutObjectCommand({ Bucket: r2.bucket, Key: key, Body: bytes, ContentType: "image/jpeg" }));
      return `${r2.base}/${key}`;
    }
    const uploads = path.join(ROOT, "public", "uploads");
    await fs.mkdir(uploads, { recursive: true });
    await fs.writeFile(path.join(uploads, key), bytes);
    return `/uploads/${key}`;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function microlink(target, screenshot) {
  if (rateLimited) return null;
  const u = new URL("https://api.microlink.io/");
  u.searchParams.set("url", target);
  if (screenshot) {
    u.searchParams.set("screenshot", "true");
    u.searchParams.set("meta", "false");
    u.searchParams.set("filter", "screenshot.url");
  }
  const headers = process.env.MICROLINK_API_KEY ? { "x-api-key": process.env.MICROLINK_API_KEY } : {};
  try {
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(45000) });
    if (r.status === 429) {
      rateLimited = true;
      return null;
    }
    if (!r.ok) return null;
    const j = await r.json();
    if (screenshot) return j?.data?.screenshot?.url ?? null;
    const img = j?.data?.image?.url;
    return img && !JUNK.some((x) => img.includes(x)) ? img : null;
  } catch {
    return null;
  }
}

await loadEnv();
const r2 = r2Config();
console.log(r2 ? "R2 configured — images will be copied to your bucket." : "No R2 env — remote URLs will be stored as-is.");
if (FREE_ONLY) console.log("--free-only: embedded media + provider thumbnails, no metered calls.\n");

const store = JSON.parse(await fs.readFile(STORE, "utf8"));
const stats = { embeddedImage: 0, embeddedVideo: 0, provider: 0, og: 0, screenshot: 0, missed: 0, skipped: 0 };
let metered = 0;
const pending = [];

for (const p of store.projects) {
  if (p.thumbnail && !FORCE) {
    stats.skipped++;
    continue;
  }
  const embedded = embeddedThumb(p.content);
  const directMedia = p.cover_image
    ? { url: p.cover_image, kind: "image" }
    : embedded;

  if (directMedia?.kind === "image") {
    p.thumbnail = directMedia.url;
    stats.embeddedImage++;
    console.log(`  ✓ [page image] ${p.title}`);
    continue;
  }

  if (directMedia?.kind === "video") {
    p.thumbnail = (await videoFrame(directMedia.url, p.id, r2)) ?? directMedia.url;
    stats.embeddedVideo++;
    console.log(`  ✓ [video frame] ${p.title}`);
    continue;
  }

  const src = p.link_type === "external" && p.external_url ? p.external_url : null;
  if (!src) continue;

  let url = await providerThumb(src);
  let via = "provider";

  if (!url && !FREE_ONLY && metered < LIMIT) {
    via = "og";
    url = await directOg(src);
    if (!url) {
      url = await microlink(src, false);
      metered++;
      await sleep(800);
    }
    if (!url && !rateLimited) {
      via = "screenshot";
      url = await microlink(src, true);
      metered++;
      await sleep(800);
    }
  }

  if (!url) {
    stats.missed++;
    pending.push(`${p.title} (${src.slice(0, 60)})`);
    continue;
  }

  let finalUrl = url;
  if (r2) {
    try {
      const img = await fetch(url, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(30000) });
      const ct = img.headers.get("content-type") || "image/jpeg";
      const buf = Buffer.from(await img.arrayBuffer());
      const key = `thumb-${p.id}.${ct.includes("png") ? "png" : "jpg"}`;
      await r2.client.send(new PutObjectCommand({ Bucket: r2.bucket, Key: key, Body: buf, ContentType: ct }));
      finalUrl = `${r2.base}/${key}`;
    } catch {
      /* keep the remote URL */
    }
  }
  p.thumbnail = finalUrl;
  stats[via]++;
  console.log(`  ✓ [${via}] ${p.title}`);
}

await fs.writeFile(STORE, JSON.stringify(store, null, 2), "utf8");
if (ALSO_SEED) await fs.writeFile(SEED, JSON.stringify(store, null, 2), "utf8");

if (TO_SUPABASE) {
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const rows = store.projects.filter((p) => p.thumbnail).map((p) => ({ id: p.id, thumbnail: p.thumbnail }));
  let pushed = 0;
  let pushError = null;
  for (const row of rows) {
    const { error } = await sb.from("projects").update({ thumbnail: row.thumbnail }).eq("id", row.id);
    if (error) {
      pushError = error;
      break;
    }
    pushed++;
  }
  console.log(pushError ? `\nSupabase push stopped after ${pushed}: ${pushError.message}` : `\n✓ Pushed ${pushed} thumbnails to Supabase.`);
}

console.log(
  `\n=== done ===\n  page images: ${stats.embeddedImage}\n  video frames: ${stats.embeddedVideo}` +
    `\n  provider: ${stats.provider}\n  og:image: ${stats.og}\n  screenshot: ${stats.screenshot}` +
    `\n  missed: ${stats.missed}\n  already had one: ${stats.skipped}`
);
if (rateLimited) {
  console.log("\n⚠ Microlink rate-limited (429). Provider thumbnails still completed.");
  console.log("  Re-run later to continue, or set MICROLINK_API_KEY for a higher ceiling.");
}
if (pending.length) {
  console.log(`\n  ${pending.length} still without a thumbnail (procedural placeholder shown):`);
  pending.slice(0, 20).forEach((t) => console.log("   -", t));
}
