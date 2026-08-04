// Uploads a media file and returns its public URL.
//
// Preferred path: ask the server for a presigned URL and PUT the bytes straight
// to R2. This skips the serverless request-body cap (~4.5MB on Vercel), so large
// videos work. Falls back to the /api/upload proxy when R2 isn't configured
// (e.g. local dev without R2, or Supabase Storage).

async function parseJsonSafe(res: Response): Promise<{ ok: boolean; data: any; text: string }> {
  const text = await res.text();
  try {
    return { ok: res.ok, data: JSON.parse(text), text };
  } catch {
    return { ok: res.ok, data: null, text };
  }
}

async function uploadViaProxy(file: File): Promise<string> {
  const fd = new FormData();
  fd.set("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: fd });
  const { ok, data, text } = await parseJsonSafe(res);
  if (!ok || !data?.url) {
    if (res.status === 413) {
      throw new Error(
        "This file is too large to upload through the server. Direct-to-R2 upload isn't set up (check R2 env vars + bucket CORS)."
      );
    }
    throw new Error(data?.error || text.slice(0, 140) || "Upload failed");
  }
  return data.url as string;
}

export async function uploadFile(file: File): Promise<string> {
  const contentType = file.type || "application/octet-stream";

  // 1. Ask for a presigned direct-to-R2 URL.
  let signed: { uploadUrl?: string; publicUrl?: string; fallback?: boolean } | null = null;
  try {
    const res = await fetch("/api/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name, contentType }),
    });
    if (res.ok) signed = await res.json();
  } catch {
    /* fall through to proxy */
  }

  // 2. Direct upload to R2 when available.
  if (signed?.uploadUrl && signed.publicUrl) {
    let putOk = false;
    let putStatus = 0;
    try {
      const put = await fetch(signed.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
      putOk = put.ok;
      putStatus = put.status;
    } catch {
      // Network/CORS failure surfaces here as a "Failed to fetch" TypeError;
      // swallow it so we can fall back (small files) or explain it (large ones).
    }
    if (putOk) return signed.publicUrl;
    // Direct upload didn't work — almost always the bucket CORS policy doesn't
    // include this site's origin. Small files still go via the proxy below;
    // large ones can't, so surface an actionable error naming the origin to add.
    if (file.size > 4_000_000) {
      const origin = typeof location !== "undefined" ? location.origin : "this site";
      throw new Error(
        `Direct upload to R2 was blocked${putStatus ? ` (status ${putStatus})` : " (CORS)"}. ` +
          `Add ${origin} to the bucket's CORS AllowedOrigins (PUT + GET).`
      );
    }
  }

  // 3. Proxy fallback.
  return uploadViaProxy(file);
}
