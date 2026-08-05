// Controlled-but-growable vocabularies for the archive, plus the helpers that map
// the legacy freeform `type`/`role`/`client` fields onto the v2 arrays. Shared by
// the migration script, the admin editor, and the public UI so everything agrees
// on canonical spellings.

import type { Project } from "./types";

/** Top-level disciplines. `disciplines[0]` is the primary. */
export const DISCIPLINES = [
  "Film & Video",
  "Fashion",
  "Design",
  "Photography",
  "Writing",
  "Web",
  "Art",
  "Music",
] as const;

/** Optional medium sub-tag under the primary discipline. Growable. */
export const FORMATS = [
  "Documentary",
  "Launch",
  "Commercial",
  "Music Video",
  "Short Film",
  "Film",
  "Essay",
  "Editorial",
  "Collection",
  "Product",
  "Shoe",
  "Tattoo",
  "Website",
] as const;

/** Jordan's credits. `roles[0]` is the lead. Growable. */
export const ROLES = [
  "Director",
  "Producer",
  "Editor",
  "Creator",
  "Designer",
  "Writer",
  "Creative Director",
  "Writing Advisor",
] as const;

// ---------------------------------------------------------------------------
// Legacy → v2 mapping (used by the migration + as a fallback for old rows)
// ---------------------------------------------------------------------------

/** Old freeform `type` → { disciplines, format }. */
const TYPE_MAP: Record<string, { disciplines: string[]; format: string | null }> = {
  "youtube video": { disciplines: ["Film & Video"], format: null },
  video: { disciplines: ["Film & Video"], format: null },
  film: { disciplines: ["Film & Video"], format: "Film" },
  documentary: { disciplines: ["Film & Video"], format: "Documentary" },
  "music video": { disciplines: ["Film & Video"], format: "Music Video" },
  "launch video": { disciplines: ["Film & Video"], format: "Launch" },
  "commercial video": { disciplines: ["Film & Video"], format: "Commercial" },
  "short film": { disciplines: ["Film & Video"], format: "Short Film" },
  "fashion collection": { disciplines: ["Fashion"], format: "Collection" },
  "shoe design": { disciplines: ["Design"], format: "Shoe" },
  design: { disciplines: ["Design"], format: null },
  product: { disciplines: ["Design"], format: "Product" },
  "tattoo design": { disciplines: ["Design"], format: "Tattoo" },
  "editorial photography": { disciplines: ["Photography"], format: "Editorial" },
  essay: { disciplines: ["Writing"], format: "Essay" },
  art: { disciplines: ["Art"], format: null },
  website: { disciplines: ["Web"], format: "Website" },
};

/** Collapse casing/spelling drift in collaborator names to one canonical form. */
const COLLABORATOR_CANON: Record<string, string> = {
  personal: "Personal",
  "low key don": "Lowkey Don",
  "lowkey don": "Lowkey Don",
  "t floss": "T Floss",
};

/** Split a freeform role string like "Director & Producer" into parts. */
export function splitRoles(raw: string): string[] {
  return raw
    .split(/\s*(?:&|\/|,|\band\b)\s*/i)
    .map((r) => r.trim())
    .filter(Boolean);
}

/** Map a single legacy `type` value onto disciplines + format. */
export function mapLegacyType(type: string): { disciplines: string[]; format: string | null } {
  const key = type.trim().toLowerCase();
  if (!key) return { disciplines: [], format: null };
  return TYPE_MAP[key] ?? { disciplines: [type.trim()], format: null };
}

/** Canonicalize a collaborator/client name. */
export function canonCollaborator(raw: string): string {
  const t = raw.trim();
  if (!t) return "";
  return COLLABORATOR_CANON[t.toLowerCase()] ?? t;
}

// ---------------------------------------------------------------------------
// Legacy row shape (pre-migration) + a normalizer so the app never crashes on a
// row that still carries old fields.
// ---------------------------------------------------------------------------

type LegacyProject = Partial<Project> & {
  type?: string;
  role?: string;
  client?: string;
};

/**
 * Return a Project guaranteed to have the v2 arrays, deriving them from legacy
 * fields when needed. Idempotent: a row that already has `disciplines` passes
 * through untouched (aside from filling any missing arrays).
 */
export function normalizeProject(input: LegacyProject): Project {
  // Fall back to the legacy fields only when the v2 array is empty/absent, so
  // callers can pass `disciplines: []` and still get legacy `type` mapped.
  let disciplines = input.disciplines ?? [];
  let format = input.format ?? null;
  if (disciplines.length === 0 && input.type) {
    const mapped = mapLegacyType(input.type);
    disciplines = mapped.disciplines;
    if (!format) format = mapped.format;
  }

  let roles = input.roles ?? [];
  if (roles.length === 0 && input.role) roles = splitRoles(input.role);

  let collaborators = input.collaborators ?? [];
  if (collaborators.length === 0 && input.client) {
    const c = canonCollaborator(input.client);
    collaborators = c ? [c] : [];
  }

  return {
    id: input.id!,
    date: input.date ?? "",
    title: input.title ?? "",
    disciplines,
    format,
    roles,
    collaborators,
    featured: Boolean(input.featured),
    link_type: input.link_type === "external" ? "external" : "page",
    external_url: input.external_url ?? null,
    slug: input.slug ?? null,
    thumbnail: input.thumbnail ?? null,
    cover_image: input.cover_image ?? null,
    content: input.content ?? null,
    published: input.published !== false,
  };
}

// ---------------------------------------------------------------------------
// Display helpers (primary drives what's shown)
// ---------------------------------------------------------------------------

export const primaryDiscipline = (p: Project): string => p.disciplines[0] ?? "";
export const primaryRole = (p: Project): string => p.roles[0] ?? "";
export const primaryCollaborator = (p: Project): string => p.collaborators[0] ?? "";
