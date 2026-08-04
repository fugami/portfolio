// Cloudflare R2 media hosting. R2 is S3-compatible, so we talk to it with the
// AWS S3 client. When the R2_* env vars are present, uploads go here instead of
// Supabase Storage or the local /public/uploads folder (see api/upload/route.ts).
//
// Reading media needs no env vars at runtime: the app stores absolute public R2
// URLs in its data, so pages just load them directly. These vars are only used
// server-side for WRITES (admin uploads + the one-time migration script).

import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucket = process.env.R2_BUCKET;
// Public base URL objects are served from, e.g. https://pub-xxxx.r2.dev or a
// custom domain like https://media.findingfugami.com (no trailing slash needed).
const publicBase = process.env.R2_PUBLIC_BASE_URL;

export const R2_BUCKET = bucket;

/** True when every R2 env var needed to upload + build public URLs is present. */
export function isR2Configured(): boolean {
  return Boolean(accountId && accessKeyId && secretAccessKey && bucket && publicBase);
}

let client: S3Client | null = null;
function getClient(): S3Client {
  if (!client) {
    client = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
    });
  }
  return client;
}

/** Public URL an object with `key` is served from. */
export function r2PublicUrl(key: string): string {
  return `${publicBase!.replace(/\/+$/, "")}/${key}`;
}

/**
 * Create a presigned PUT URL so the browser can upload straight to R2, skipping
 * our serverless function (which caps request bodies at ~4.5MB on Vercel — too
 * small for videos). The client must PUT the bytes with a matching
 * `Content-Type` header. Returns the temporary upload URL + the final public URL.
 * Requires a CORS policy on the bucket allowing PUT from the site's origin.
 */
export async function presignPutUrl(
  key: string,
  contentType: string,
  expiresIn = 600
): Promise<{ uploadUrl: string; publicUrl: string }> {
  const cmd = new PutObjectCommand({
    Bucket: bucket!,
    Key: key,
    ContentType: contentType || "application/octet-stream",
  });
  const uploadUrl = await getSignedUrl(getClient(), cmd, { expiresIn });
  return { uploadUrl, publicUrl: r2PublicUrl(key) };
}

/** Upload bytes to R2 and return the public URL. */
export async function uploadToR2(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string
): Promise<string> {
  await getClient().send(
    new PutObjectCommand({
      Bucket: bucket!,
      Key: key,
      Body: body,
      ContentType: contentType || "application/octet-stream",
    })
  );
  return r2PublicUrl(key);
}
