// Backfill index thumbnails for existing projects.
//
//   npm run backfill-thumbnails                # fill missing thumbnails (store.json)
//   node scripts/backfill-thumbnails.mjs --free-only   # ONLY ytimg/vimeo (no rate limits)
//   node scripts/backfill-thumbnails.mjs --limit 20    # cap the metered calls
//   node scripts/backfill-thumbnails.mjs --force       # re-capture existing
//   node scripts/backfill-thumbnails.mjs --seed        # also write data/seed.json
//   node scripts/backfill-thumbnails.mjs --supabase    # push results to Supabase too
//
// Mirrors the cascade in src/lib/thumbnail.ts:
//   1. provider  — i.ytimg.com / vimeo oEmbed. Free, unmetered, ~73% of this
//                  archive. Always run these first.
//   2. og:image  — Microlink metadata; recovers X video posters. METERED.
//   3. screenshot— Microlink screenshot; for ordinary pages. METERED, expensive.
//
// The free Microlink tier rate-limits (HTTP 429) well before 119 URLs, so the
// script stops the metered steps on the first 429 and tells you what's left.
// Re-run later to continue, or set MICROLINK_API_KEY for a higher ceiling.

import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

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

const JUNK = ["abs.twimg.com/rweb/ssr/default", "/default/v2/og/image.png", "twitter_card_default"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function liveImage(u) {
  try {
    const r = await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(12000) });
    return r.ok && (r.headers.get("content-type") || "").startsWith("image/");
  } catch {
    return false;
  }
}

/** Step 1 — free, unmetered. */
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
  return null;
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
if (FREE_ONLY) console.log("--free-only: provider thumbnails only, no metered calls.\n");

const store = JSON.parse(await fs.readFile(STORE, "utf8"));
const stats = { provider: 0, og: 0, screenshot: 0, missed: 0, skipped: 0 };
let metered = 0;
const pending = [];

for (const p of store.projects) {
  if (p.thumbnail && !FORCE) {
    stats.skipped++;
    continue;
  }
  const src =
    p.link_type === "external" && p.external_url ? p.external_url : p.cover_image ? p.cover_image : null;
  if (!src) continue;

  // cover_image is already an asset — use directly, no lookup.
  if (src === p.cover_image) {
    p.thumbnail = src;
    stats.provider++;
    continue;
  }

  let url = await providerThumb(src);
  let via = "provider";

  if (!url && !FREE_ONLY && metered < LIMIT) {
    via = "og";
    url = await microlink(src, false);
    metered++;
    await sleep(800);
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
      const img = await fetch(url, { signal: AbortSignal.timeout(30000) });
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
  const { error } = await sb.from("projects").upsert(rows, { onConflict: "id" });
  console.log(error ? `\nSupabase push failed: ${error.message}` : `\n✓ Pushed ${rows.length} thumbnails to Supabase.`);
}

console.log(
  `\n=== done ===\n  provider: ${stats.provider}\n  og:image: ${stats.og}\n  screenshot: ${stats.screenshot}` +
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
