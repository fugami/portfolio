"use server";

import { revalidatePath } from "next/cache";
import type { Project, Role } from "./types";
import { normalizeExternalUrl } from "./format";
import { resolveThumbnail } from "./thumbnail";
import {
  upsertProject,
  deleteProject,
  renameProjectFormat,
  upsertRole,
  deleteRole,
  isReadOnlyDeployment,
} from "./data";

/** Writes are impossible on hosted deployments without a database. */
function assertWritable() {
  if (isReadOnlyDeployment()) {
    throw new Error(
      "Read-only deployment: connect Supabase to edit content online."
    );
  }
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

/** Parse a hidden JSON-array input (["Director","Producer"]); trims + drops blanks. */
function arr(fd: FormData, key: string): string[] {
  const raw = str(fd, key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
  } catch {
    /* fall through */
  }
  return [];
}

function revalidateAll(slug?: string | null) {
  revalidatePath("/");
  revalidatePath("/admin");
  if (slug) revalidatePath(`/projects/${slug}`);
}

export async function saveProjectAction(fd: FormData): Promise<void> {
  assertWritable();
  const id = str(fd, "id") || `p_${crypto.randomUUID()}`;
  const title = str(fd, "title");
  const link_type = (str(fd, "link_type") || "page") as Project["link_type"];

  let slug = str(fd, "slug") || null;
  if (link_type === "page" && !slug) slug = slugify(title) || id;

  const manualThumb = str(fd, "thumbnail") || null;
  const project: Project = {
    id,
    date: str(fd, "date") || new Date().toISOString().slice(0, 10),
    title,
    disciplines: arr(fd, "disciplines"),
    format: str(fd, "format") || null,
    roles: arr(fd, "roles"),
    collaborators: arr(fd, "collaborators"),
    featured: fd.get("featured") === "on",
    link_type,
    external_url:
      link_type === "external"
        ? normalizeExternalUrl(str(fd, "external_url")) || null
        : null,
    slug: link_type === "page" ? slug : null,
    thumbnail: manualThumb,
    cover_image: str(fd, "cover_image") || null,
    content: link_type === "page" ? str(fd, "content") || null : null,
    published: fd.get("published") === "on",
  };

  // Auto-thumbnail: capture from the asset when there's no manual override, or
  // when the editor asked to re-capture. Best-effort — never blocks the save.
  const recapture = fd.get("recapture") === "on";
  if (!manualThumb && (recapture || !project.thumbnail)) {
    project.thumbnail = await resolveThumbnail(project, { force: recapture });
  }

  await upsertProject(project);
  revalidateAll(project.slug);
}

export async function deleteProjectAction(fd: FormData): Promise<void> {
  assertWritable();
  const id = str(fd, "id");
  if (id) await deleteProject(id);
  revalidateAll();
}

export async function renameFormatAction(
  fd: FormData
): Promise<{ count: number }> {
  assertWritable();
  const discipline = str(fd, "discipline");
  const fromFormat = str(fd, "from_format");
  const toFormat = str(fd, "to_format");

  if (!discipline || !fromFormat || !toFormat) {
    throw new Error("Discipline and both format names are required.");
  }
  if (fromFormat === toFormat) return { count: 0 };

  const result = await renameProjectFormat(discipline, fromFormat, toFormat);
  revalidateAll();
  for (const slug of result.slugs) revalidatePath(`/projects/${slug}`);
  return { count: result.count };
}

export async function saveRoleAction(fd: FormData): Promise<void> {
  assertWritable();
  const id = str(fd, "id") || `r_${crypto.randomUUID()}`;
  const startRaw = str(fd, "start_year");
  const endRaw = str(fd, "end_year");

  const role: Role = {
    id,
    start_year: Number(startRaw) || new Date().getFullYear(),
    end_year: endRaw === "" ? null : Number(endRaw),
    org: str(fd, "org"),
    role: str(fd, "role"),
    details: str(fd, "details") || null,
  };

  await upsertRole(role);
  revalidateAll();
}

export async function deleteRoleAction(fd: FormData): Promise<void> {
  assertWritable();
  const id = str(fd, "id");
  if (id) await deleteRole(id);
  revalidateAll();
}
