// Hands the admin editor a presigned URL so the browser can upload media
// straight to R2, bypassing the serverless request-body cap (videos are too big
// to proxy through /api/upload on Vercel). Gated by the admin middleware.
//
// Response:
//   { uploadUrl, publicUrl }  → PUT the file to uploadUrl, then use publicUrl
//   { fallback: true }        → R2 not configured; client should use /api/upload

import { NextResponse } from "next/server";
import { isR2Configured, presignPutUrl } from "@/lib/r2";
import { safeName } from "@/lib/media";
import { isReadOnlyDeployment } from "@/lib/data";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (isReadOnlyDeployment()) {
    return NextResponse.json(
      { error: "Uploads are disabled on this deployment." },
      { status: 501 }
    );
  }

  if (!isR2Configured()) {
    // No direct-upload target; the client falls back to the proxy endpoint.
    return NextResponse.json({ fallback: true });
  }

  let body: { filename?: unknown; contentType?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const filename = typeof body.filename === "string" ? body.filename : "upload";
  const contentType =
    typeof body.contentType === "string" && body.contentType
      ? body.contentType
      : "application/octet-stream";

  try {
    const { uploadUrl, publicUrl } = await presignPutUrl(safeName(filename), contentType);
    return NextResponse.json({ uploadUrl, publicUrl });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not create upload URL";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
