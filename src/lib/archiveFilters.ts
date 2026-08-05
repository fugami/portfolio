import type { Project } from "./types";

export type FacetKey = "disc" | "fmt" | "role" | "collab";

export type ArchiveFilters = {
  disc: string | null;
  fmt: string | null;
  role: string | null;
  collab: string | null;
  featured: boolean;
};

export type FacetOptions = Record<FacetKey, string[]>;

export const FACET_KEYS: FacetKey[] = ["disc", "fmt", "role", "collab"];

export const EMPTY_ARCHIVE_FILTERS: ArchiveFilters = {
  disc: null,
  fmt: null,
  role: null,
  collab: null,
  featured: false,
};

export const DEFAULT_ARCHIVE_FILTERS: ArchiveFilters = {
  ...EMPTY_ARCHIVE_FILTERS,
  featured: true,
};

const FACET_NAMES: Record<FacetKey, string> = {
  disc: "discipline",
  fmt: "format",
  role: "role",
  collab: "collaborator",
};

const RESERVED_SEGMENTS = new Set(["all", "featured"]);

function unique(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value?.trim())))];
}

/** All values that can be selected from an archive project row. */
export function buildFacetOptions(projects: Project[]): FacetOptions {
  return {
    disc: unique(projects.flatMap((project) => project.disciplines)),
    fmt: unique(projects.flatMap((project) => project.formats)),
    role: unique(projects.flatMap((project) => project.roles)),
    collab: unique(projects.flatMap((project) => project.collaborators)),
  };
}

/** Convert a filter label into a readable URL segment. */
export function filterValueSlug(value: string): string {
  const asciiSlug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (asciiSlug) return asciiSlug;

  // Keep even non-Latin filter values shareable without relying on a server-only hash.
  return Array.from(value.trim())
    .map((character) => character.codePointAt(0)?.toString(36))
    .filter(Boolean)
    .join("-");
}

function candidates(options: FacetOptions) {
  return FACET_KEYS.flatMap((key) => options[key].map((value) => ({ key, value })));
}

function valueSignature(value: string): string {
  return Array.from(value)
    .map((character) => character.codePointAt(0)?.toString(36))
    .filter(Boolean)
    .join("_");
}

/**
 * Prefer a plain segment (`nike`). If two filter values share that slug, append
 * the facet (`fashion--collaborator`); same-facet collisions also get an exact
 * signature. This keeps common URLs short without making any value unshareable.
 */
export function facetSegment(key: FacetKey, value: string, options: FacetOptions): string {
  const base = filterValueSlug(value);
  const sameSlug = candidates(options).filter(
    (candidate) => filterValueSlug(candidate.value) === base
  );

  if (!RESERVED_SEGMENTS.has(base) && sameSlug.length <= 1) return base;

  const typedSegment = `${base}--${FACET_NAMES[key]}`;
  const sameFacet = sameSlug.filter((candidate) => candidate.key === key);
  return sameFacet.length <= 1 ? typedSegment : `${typedSegment}-${valueSignature(value)}`;
}

function resolveFacetSegment(
  segment: string,
  options: FacetOptions
): { key: FacetKey; value: string } | null {
  const matches = candidates(options).filter(
    (candidate) => facetSegment(candidate.key, candidate.value, options) === segment
  );
  return matches.length === 1 ? matches[0] : null;
}

/** Parse a shared route into the exact archive filter state it represents. */
export function parseArchiveFilterSegments(
  segments: string[],
  options: FacetOptions
): ArchiveFilters | null {
  if (segments.length === 1 && segments[0] === "all") {
    return { ...EMPTY_ARCHIVE_FILTERS };
  }
  if (segments.length === 0 || segments.includes("all")) return null;

  const filters: ArchiveFilters = { ...EMPTY_ARCHIVE_FILTERS };

  for (const segment of segments) {
    if (segment === "featured") {
      if (filters.featured) return null;
      filters.featured = true;
      continue;
    }

    const facet = resolveFacetSegment(segment, options);
    if (!facet || filters[facet.key]) return null;
    filters[facet.key] = facet.value;
  }

  return filters;
}

/** Produce the canonical shareable path for the current filter state. */
export function archiveFilterPath(filters: ArchiveFilters, options: FacetOptions): string {
  const segments = FACET_KEYS.flatMap((key) => {
    const value = filters[key];
    return value ? [facetSegment(key, value, options)] : [];
  });

  if (filters.featured) segments.push("featured");
  return segments.length ? `/${segments.join("/")}` : "/all";
}

export function hasFacetFilter(filters: ArchiveFilters): boolean {
  return FACET_KEYS.some((key) => Boolean(filters[key]));
}
