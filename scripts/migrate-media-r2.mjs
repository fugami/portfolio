// One-time migration: push everything in public/uploads to Cloudflare R2 and
// rewrite /uploads/... references in data/store.json to the new public R2 URLs.
// Run AFTER creating an R2 bucket + API token and filling in .env.local:
//
//   npm run migrate-media-r2
//   npm run publish-content   # sync seed.json, then commit + push
//
// Idempotent: re-running upserts files and re-rewrites the same URLs. Uses
// multipart uploads (via @aws-sdk/lib-storage) so large videos upload reliably.
// Unlike Supabase's free tier, R2 has no per-file size cap.

import { S3Client, HeadObjectCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { createReadStream, promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

// fileURLToPath (not URL.pathname) so paths containing spaces decode correctly.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UPLOADS_DIR = path.join(ROOT, "public", "uploads");
const STORE_PATH = path.join(ROOT, "data", "store.json");

const TYPES = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
};

async function loadEnv() {
  if (process.env.R2_ACCOUNT_ID) return;
  try {
    const raw = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    /* fall through to the check below */
  }
}

await loadEnv();
const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucket = process.env.R2_BUCKET;
const publicBase = (process.env.R2_PUBLIC_BASE_URL || "").replace(/\/+$/, "");

if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBase) {
  console.error(
    "Missing R2 env vars. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_BASE_URL in .env.local."
  );
  process.exit(1);
}

const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId, secretAccessKey },
  maxAttempts: 5, // retry transient errors at the request level too
});

const publicUrl = (name) => `${publicBase}/${name}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Upload one file, but first skip it if an object of the same size already
// exists (makes the whole run resumable), and retry a few times on transient
// network/TLS errors (R2 occasionally drops a connection mid-upload).
async function putResumable(name, filePath, contentType, size) {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: name }));
    if (head.ContentLength === size) return "skip (already uploaded)";
  } catch {
    /* not present — upload it */
  }

  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const upload = new Upload({
        client: s3,
        params: { Bucket: bucket, Key: name, Body: createReadStream(filePath), ContentType: contentType },
        queueSize: 4,
        partSize: 8 * 1024 * 1024,
      });
      await upload.done();
      return attempt > 1 ? `ok (attempt ${attempt})` : "ok";
    } catch (e) {
      lastErr = e;
      if (attempt < 4) await sleep(600 * attempt * attempt); // 0.6s, 2.4s, 5.4s
    }
  }
  throw lastErr;
}

const files = (await fs.readdir(UPLOADS_DIR)).filter((f) => f !== ".gitkeep");
const urlByName = new Map();
const failed = [];

for (const [i, name] of files.entries()) {
  const filePath = path.join(UPLOADS_DIR, name);
  const { size } = await fs.stat(filePath);
  const contentType = TYPES[path.extname(name).toLowerCase()] ?? "application/octet-stream";
  process.stdout.write(`[${i + 1}/${files.length}] ${name} (${(size / 1e6).toFixed(1)}MB)… `);

  try {
    const status = await putResumable(name, filePath, contentType, size);
    urlByName.set(name, publicUrl(name));
    console.log(status);
  } catch (e) {
    console.log(`FAILED: ${e.message}`);
    failed.push({ name, reason: e.message });
  }
}

// Rewrite store.json references for everything that made it up.
let store = await fs.readFile(STORE_PATH, "utf8");
let rewritten = 0;
for (const [name, url] of urlByName) {
  const before = store;
  store = store.split(`/uploads/${name}`).join(url);
  if (store !== before) rewritten++;
}
await fs.writeFile(STORE_PATH, store, "utf8");

console.log(`\nUploaded ${urlByName.size}/${files.length} files; rewrote ${rewritten} referenced paths in data/store.json.`);
if (failed.length) {
  console.log(`\nFailed uploads:`);
  for (const f of failed) console.log(`  - ${f.name}: ${f.reason}`);
}
console.log(`\nNext: npm run publish-content, then commit + push.`);
