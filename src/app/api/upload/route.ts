import { NextResponse } from "next/server";
import { storeMedia } from "@/lib/media";
import { isReadOnlyDeployment } from "@/lib/data";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (isReadOnlyDeployment()) {
    return NextResponse.json(
      { error: "Uploads are disabled on this deployment until a database is connected." },
      { status: 501 }
    );
  }

  const form = await req.formData();
  const file = form.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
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
