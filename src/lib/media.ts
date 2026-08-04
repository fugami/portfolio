// Shared media-upload logic used by both the admin upload endpoint
// (api/upload) and the bot upload endpoint (api/bot/upload). Media lands in
// Cloudflare R2 when configured, then Supabase Storage, then the local
// /public/uploads folder as a last resort — matching the data-layer fallbacks.

import { promises as fs } from "fs";
import path from "path";
import {
  isSupabaseConfigured,
  getSupabaseWriteClient,
  SUPABASE_BUCKET,
} from "@/lib/supabase";
import { isR2Configured, uploadToR2 } from "@/lib/r2";

/** Build a collision-resistant, filesystem-safe object name from an upload. */
export function safeName(name: string): string {
  const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "");
  const base = path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${Date.now()}-${base || "image"}${ext || ".png"}`;
}

/**
 * Persist an uploaded file and return its public URL. Throws on failure.
 * Note: hosted platforms cap the request body (~4.5MB on Vercel), so very large
 * videos must be added locally + pushed, or uploaded straight to R2.
 */
export async function storeMedia(
  originalName: string,
  bytes: Buffer,
  contentType: string
): Promise<string> {
  const filename = safeName(originalName);

  // Cloudflare R2 — preferred host (no size cap, no egress fees).
  if (isR2Configured()) {
    return uploadToR2(filename, bytes, contentType);
  }

  // Supabase Storage.
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient();
    if (!sb) throw new Error("Supabase write client unavailable.");
    const { error } = await sb.storage
      .from(SUPABASE_BUCKET)
      .upload(filename, bytes, { contentType, upsert: false });
    if (error) throw new Error(error.message);
    const { data } = sb.storage.from(SUPABASE_BUCKET).getPublicUrl(filename);
    return data.publicUrl;
  }

  // Local fallback: write into /public/uploads.
  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  await fs.mkdir(uploadsDir, { recursive: true });
  await fs.writeFile(path.join(uploadsDir, filename), bytes);
  return `/uploads/${filename}`;
}
