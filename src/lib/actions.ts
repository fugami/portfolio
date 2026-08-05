"use server";

import { revalidatePath } from "next/cache";
import type { DatePrecision, Project, Role } from "./types";
import { normalizeExternalUrl } from "./format";
import { resolveThumbnail } from "./thumbnail";
import {
  upsertProject,
  deleteProject,
  renameProjectTaxonomyValue,
  upsertRole,
  deleteRole,
  isReadOnlyDeployment,
} from "./data";
import type { TaxonomyFacet } from "./formatTaxonomy";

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

function projectDate(fd: FormData): { date: string; date_precision: DatePrecision } {
  const rawPrecision = str(fd, "date_precision");
  const date_precision: DatePrecision = rawPrecision === "year" || rawPrecision === "month"
    ? rawPrecision
    : "day";
  const raw = str(fd, "date");

  if (date_precision === "year" && /^\d{4}$/.test(raw)) {
    return { date: `${raw}-01-01`, date_precision };
  }
  if (date_precision === "month" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) {
    return { date: `${raw}-01`, date_precision };
  }
  if (date_precision === "day" && /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(raw)) {
    return { date: raw, date_precision };
  }
  throw new Error("Enter a valid date for the selected precision.");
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
  const formats = arr(fd, "formats");
  const projectDateValue = projectDate(fd);
  const project: Project = {
    id,
    ...projectDateValue,
    title,
    disciplines: arr(fd, "disciplines"),
    formats,
    format: formats[0] ?? null,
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

export async function renameTaxonomyValueAction(
  fd: FormData
): Promise<{ count: number }> {
  assertWritable();
  const facet = str(fd, "facet") as TaxonomyFacet;
  const discipline = str(fd, "discipline");
  const fromValue = str(fd, "from_value");
  const toValue = str(fd, "to_value");

  if (!["discipline", "format", "role", "collaborator"].includes(facet)) {
    throw new Error("A valid classification type is required.");
  }
  if (!fromValue || !toValue || (facet === "format" && !discipline)) {
    throw new Error("Both names are required. Formats also need a discipline.");
  }
  if (fromValue === toValue) return { count: 0 };

  const result = await renameProjectTaxonomyValue(
    facet,
    fromValue,
    toValue,
    discipline || undefined
  );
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
