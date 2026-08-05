// Machine-facing API for the SMS/Truffle agent.
//
//   POST /api/bot/projects   create or update a project (JSON body)
//   GET  /api/bot/projects   list existing projects (so the agent can dedupe)
//
// Auth: `Authorization: Bearer <API_TOKEN>` (see src/lib/api-auth.ts). This is
// separate from the human admin login. Writes go through the same data layer as
// the admin UI (upsertProject → Supabase when configured), so behaviour matches.
//
// New projects default to published:false (draft) so auto-generated entries wait
// for a human to review + publish them in /admin. Pass "published": true to go
// live immediately.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isApiTokenValid } from "@/lib/api-auth";
import { upsertProject, getProjects, isReadOnlyDeployment } from "@/lib/data";
import { normalizeExternalUrl } from "@/lib/format";
import { normalizeProject } from "@/lib/taxonomy";
import { resolveThumbnail } from "@/lib/thumbnail";
import type { DatePrecision, Project, LinkType } from "@/lib/types";

export const runtime = "nodejs";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function unauthorized() {
  return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
}

export async function GET(req: Request) {
  if (!isApiTokenValid(req)) return unauthorized();
  const projects = await getProjects({ includeUnpublished: true });
  // Trim to the fields an agent needs to spot duplicates / pick an id to update.
  const list = projects.map((p) => ({
    id: p.id,
    title: p.title,
    date: p.date,
    slug: p.slug ?? null,
    published: p.published,
  }));
  return NextResponse.json({ projects: list });
}

export async function POST(req: Request) {
  if (!isApiTokenValid(req)) return unauthorized();

  if (isReadOnlyDeployment()) {
    return NextResponse.json(
      { error: "This deployment has no database connected; set the Supabase env vars." },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON." }, { status: 400 });
  }

  const s = (k: string): string =>
    typeof body[k] === "string" ? (body[k] as string).trim() : "";
  const strArr = (k: string): string[] =>
    Array.isArray(body[k]) ? (body[k] as unknown[]).map((v) => String(v).trim()).filter(Boolean) : [];
  const title = s("title");
  if (!title) {
    return NextResponse.json({ error: "`title` is required." }, { status: 400 });
  }

  const id = s("id") || `p_${crypto.randomUUID()}`;
  const link_type: LinkType = s("link_type") === "external" ? "external" : "page";

  let slug = s("slug") || null;
  if (link_type === "page" && !slug) slug = slugify(title) || id;
  const rawDatePrecision = s("date_precision");
  const datePrecision: DatePrecision = rawDatePrecision === "year" || rawDatePrecision === "month"
    ? rawDatePrecision
    : "day";
  const rawDate = s("date") || new Date().toISOString().slice(0, 10);
  const date = datePrecision === "year" && /^\d{4}$/.test(rawDate)
    ? `${rawDate}-01-01`
    : datePrecision === "month" && /^\d{4}-\d{2}$/.test(rawDate)
      ? `${rawDate}-01`
      : rawDate;

  // Accept v2 arrays directly; fall back to legacy type/role/client via
  // normalizeProject so older callers keep working.
  const project: Project = normalizeProject({
    id,
    date,
    date_precision: datePrecision,
    title,
    disciplines: strArr("disciplines"),
    formats: strArr("formats"),
    format: s("format") || null,
    roles: strArr("roles"),
    collaborators: strArr("collaborators"),
    // legacy inputs (used only when the v2 arrays are empty):
    type: s("type"),
    role: s("role"),
    client: s("client"),
    featured: body.featured === true,
    link_type,
    external_url:
      link_type === "external" ? normalizeExternalUrl(s("external_url")) || null : null,
    slug: link_type === "page" ? slug : null,
    thumbnail: s("thumbnail") || null,
    cover_image: s("cover_image") || null,
    content: link_type === "page" ? s("content") || null : null,
    // Draft by default; only publish when explicitly told to.
    published: body.published === true,
  });

  // Auto-thumbnail from the asset when the caller didn't supply one.
  if (!project.thumbnail) {
    project.thumbnail = await resolveThumbnail(project);
  }

  try {
    await upsertProject(project);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Write failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  // Refresh the affected pages so changes show up without a redeploy.
  revalidatePath("/");
  revalidatePath("/admin");
  if (project.slug) revalidatePath(`/projects/${project.slug}`);

  return NextResponse.json({ project }, { status: 201 });
}
