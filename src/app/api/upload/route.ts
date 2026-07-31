import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import {
  isSupabaseConfigured,
  getSupabaseWriteClient,
  SUPABASE_BUCKET,
} from "@/lib/supabase";
import { isR2Configured, uploadToR2 } from "@/lib/r2";
import { isReadOnlyDeployment } from "@/lib/data";

export const runtime = "nodejs";

function safeName(name: string): string {
  const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "");
  const base = path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${Date.now()}-${base || "image"}${ext || ".png"}`;
}

export async function POST(req: Request) {
  if (isReadOnlyDeployment()) {
    return NextResponse.json(
      { error: "Uploads are disabled on this deployment until Supabase storage is connected." },
      { status: 501 }
    );
  }

  const form = await req.formData();
  const file = form.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }

  const filename = safeName(file.name);
  const bytes = Buffer.from(await file.arrayBuffer());

  // Cloudflare R2 (preferred media host when configured). Note: on hosted
  // deployments the platform caps request body size (~4.5MB on Vercel), so very
  // large videos must be added locally + pushed, or via a direct-to-R2 upload.
  if (isR2Configured()) {
    try {
      const url = await uploadToR2(filename, bytes, file.type);
      return NextResponse.json({ url });
    } catch (e) {
      const message = e instanceof Error ? e.message : "R2 upload failed";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // Supabase Storage path
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient();
    if (!sb) {
      return NextResponse.json({ error: "Supabase write client unavailable." }, { status: 500 });
    }
    const { error } = await sb.storage
      .from(SUPABASE_BUCKET)
      .upload(filename, bytes, { contentType: file.type, upsert: false });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    const { data } = sb.storage.from(SUPABASE_BUCKET).getPublicUrl(filename);
    return NextResponse.json({ url: data.publicUrl });
  }

  // Local fallback: write into /public/uploads
  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  await fs.mkdir(uploadsDir, { recursive: true });
  await fs.writeFile(path.join(uploadsDir, filename), bytes);
  return NextResponse.json({ url: `/uploads/${filename}` });
}
