// Machine-facing media upload for the SMS/Truffle agent.
//
//   POST /api/bot/upload   multipart/form-data with a `file` field
//   → { "url": "https://.../<object>" }
//
// Auth: `Authorization: Bearer <API_TOKEN>`. The returned URL can be dropped
// straight into a project's `cover_image` or into `content` as an <img>/<video>
// tag when calling POST /api/bot/projects.
//
// Body-size note: hosted platforms cap request bodies (~4.5MB on Vercel). Large
// videos should be uploaded to R2 directly (they already live there) and their
// public URL referenced, rather than streamed through this endpoint.

import { NextResponse } from "next/server";
import { isApiTokenValid } from "@/lib/api-auth";
import { storeMedia } from "@/lib/media";
import { isReadOnlyDeployment } from "@/lib/data";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!isApiTokenValid(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (isReadOnlyDeployment()) {
    return NextResponse.json(
      { error: "This deployment has no writable storage configured." },
      { status: 503 }
    );
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No `file` provided." }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    const url = await storeMedia(file.name, bytes, file.type);
    return NextResponse.json({ url });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
