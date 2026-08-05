// Server-side data access. Reads/writes Supabase when configured, otherwise
// falls back to a local JSON file (data/store.json) seeded from data/seed.json.
// Keeping both behind this module means pages and admin code never branch.

import { promises as fs } from "fs";
import path from "path";
import type { Project, Role, Store } from "./types";
import { normalizeProject } from "./taxonomy";
import type { TaxonomyFacet } from "./formatTaxonomy";
import {
  getSupabaseReadClient,
  getSupabaseWriteClient,
  isSupabaseConfigured,
} from "./supabase";
import type { SupabaseClient } from "@supabase/supabase-js";
// Static import so the seed snapshot is bundled into serverless builds, where
// runtime files under data/ don't exist and the filesystem is read-only.
import seedJson from "../../data/seed.json";

const DATA_DIR = path.join(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

/**
 * True on hosted deployments (Vercel) that have no database configured.
 * Pages serve the seed snapshot committed with the build; writes are rejected.
 */
export function isReadOnlyDeployment(): boolean {
  return Boolean(process.env.VERCEL) && !isSupabaseConfigured();
}

// ---------------------------------------------------------------------------
// Local JSON store (fallback)
// ---------------------------------------------------------------------------

async function readLocalStore(): Promise<Store> {
  if (isReadOnlyDeployment()) {
    // Clone: callers sort/mutate the arrays they get back.
    return structuredClone(seedJson) as unknown as Store;
  }
  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    return JSON.parse(raw) as Store;
  } catch {
    // First run: seed the working store from the committed seed file.
    const seed = structuredClone(seedJson) as unknown as Store;
    await writeLocalStore(seed);
    return seed;
  }
}

async function writeLocalStore(store: Store): Promise<void> {
  if (isReadOnlyDeployment()) {
    throw new Error(
      "This deployment is read-only: connect Supabase to edit content online, or edit locally and push."
    );
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

// ---------------------------------------------------------------------------
// Sorting helpers (shared by both backends)
// ---------------------------------------------------------------------------

const byDateDesc = (a: Project, b: Project) => b.date.localeCompare(a.date);
const byStartYearDesc = (a: Role, b: Role) => b.start_year - a.start_year;

/**
 * Every project leaves this module in the v2 shape. Rows written before the
 * schema migration (freeform type/role/client, no arrays) are mapped on read, so
 * the site renders correctly against a database that hasn't been migrated yet —
 * the deploy doesn't have to be ordered perfectly, and a stray legacy row can't
 * blank the page. Idempotent for rows that are already v2.
 */
const toV2 = (row: unknown): Project => normalizeProject(row as Parameters<typeof normalizeProject>[0]);

/** Keep the existing Supabase columns backward compatible without a migration. */
function storedFormat(project: Pick<Project, "formats" | "date_precision">): string | null {
  const { formats, date_precision } = project;
  if (date_precision !== "day") {
    return JSON.stringify({ formats, datePrecision: date_precision });
  }
  if (formats.length === 0) return null;
  return formats.length === 1 ? formats[0] : JSON.stringify(formats);
}

function projectDatabaseRow(project: Project) {
  const { formats, date_precision, ...row } = project;
  return { ...row, format: storedFormat({ formats, date_precision }) };
}

// ---------------------------------------------------------------------------
// Public reads
// ---------------------------------------------------------------------------

export async function getProjects(
  opts: { includeUnpublished?: boolean } = {}
): Promise<Project[]> {
  if (isSupabaseConfigured()) {
    // Public reads use the anon key (RLS restricts it to published rows). The
    // admin list needs drafts too, so it reads with the service-role client,
    // which bypasses RLS. This code path is always server-side.
    const sb = (opts.includeUnpublished
      ? getSupabaseWriteClient()
      : getSupabaseReadClient()) as SupabaseClient;
    let q = sb.from("projects").select("*").order("date", { ascending: false });
    if (!opts.includeUnpublished) q = q.eq("published", true);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []).map(toV2);
  }
  const store = await readLocalStore();
  return store.projects
    .filter((p) => opts.includeUnpublished || p.published)
    .sort(byDateDesc)
    .map(toV2);
}

export async function getProjectBySlug(slug: string): Promise<Project | null> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseReadClient()!;
    const { data, error } = await sb
      .from("projects")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();
    if (error) throw error;
    return data ? toV2(data) : null;
  }
  const store = await readLocalStore();
  const found = store.projects.find((p) => p.slug === slug);
  return found ? toV2(found) : null;
}

export async function getProjectById(id: string): Promise<Project | null> {
  if (isSupabaseConfigured()) {
    // Lookup-by-id is an admin/editing operation, so use the service-role
    // client to see drafts (anon RLS would hide unpublished rows).
    const sb = getSupabaseWriteClient() as SupabaseClient;
    const { data, error } = await sb
      .from("projects")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data ? toV2(data) : null;
  }
  const store = await readLocalStore();
  const found = store.projects.find((p) => p.id === id);
  return found ? toV2(found) : null;
}

export async function getRoles(): Promise<Role[]> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseReadClient()!;
    const { data, error } = await sb
      .from("roles")
      .select("*")
      .order("start_year", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Role[];
  }
  const store = await readLocalStore();
  return store.roles.sort(byStartYearDesc);
}

// ---------------------------------------------------------------------------
// Admin writes
// ---------------------------------------------------------------------------

export async function upsertProject(project: Project): Promise<void> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient()!;
    const { error } = await sb.from("projects").upsert(projectDatabaseRow(project));
    if (error) throw error;
    return;
  }
  const store = await readLocalStore();
  const idx = store.projects.findIndex((p) => p.id === project.id);
  if (idx >= 0) store.projects[idx] = project;
  else store.projects.push(project);
  await writeLocalStore(store);
}

export async function deleteProject(id: string): Promise<void> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient()!;
    const { error } = await sb.from("projects").delete().eq("id", id);
    if (error) throw error;
    return;
  }
  const store = await readLocalStore();
  store.projects = store.projects.filter((p) => p.id !== id);
  await writeLocalStore(store);
}

function replaceValue(values: string[], fromValue: string, toValue: string): string[] {
  return [...new Set(values.map((value) => (value === fromValue ? toValue : value)))];
}

function renameProjectTaxonomy(
  project: Project,
  facet: TaxonomyFacet,
  fromValue: string,
  toValue: string,
  discipline?: string
): { project: Project; changed: boolean } {
  if (facet === "format") {
    if (project.disciplines[0] !== discipline || !project.formats.includes(fromValue)) {
      return { project, changed: false };
    }
    const formats = replaceValue(project.formats, fromValue, toValue);
    return { project: { ...project, formats, format: formats[0] ?? null }, changed: true };
  }

  const key = facet === "discipline"
    ? "disciplines"
    : facet === "role"
      ? "roles"
      : "collaborators";
  if (!project[key].includes(fromValue)) return { project, changed: false };
  return {
    project: { ...project, [key]: replaceValue(project[key], fromValue, toValue) },
    changed: true,
  };
}

/** Rename a saved facet value everywhere it is used. Formats stay discipline-scoped. */
export async function renameProjectTaxonomyValue(
  facet: TaxonomyFacet,
  fromValue: string,
  toValue: string,
  discipline?: string
): Promise<{ count: number; slugs: string[] }> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient()!;
    const { data, error } = await sb.from("projects").select("*");
    if (error) throw error;

    const matches = (data ?? []).map(toV2).map((project) =>
      renameProjectTaxonomy(project, facet, fromValue, toValue, discipline)
    ).filter((result) => result.changed);

    for (const match of matches) {
      const { error: updateError } = await sb
        .from("projects")
        .upsert(projectDatabaseRow(match.project));
      if (updateError) throw updateError;
    }

    return {
      count: matches.length,
      slugs: matches
        .map(({ project }) => project.slug)
        .filter((slug): slug is string => Boolean(slug)),
    };
  }

  const store = await readLocalStore();
  const slugs: string[] = [];
  let count = 0;
  store.projects = store.projects.map((row) => {
    const result = renameProjectTaxonomy(toV2(row), facet, fromValue, toValue, discipline);
    if (!result.changed) return row;
    count += 1;
    if (result.project.slug) slugs.push(result.project.slug);
    return result.project;
  });
  if (count > 0) await writeLocalStore(store);
  return { count, slugs };
}

export async function upsertRole(role: Role): Promise<void> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient()!;
    const { error } = await sb.from("roles").upsert(role);
    if (error) throw error;
    return;
  }
  const store = await readLocalStore();
  const idx = store.roles.findIndex((r) => r.id === role.id);
  if (idx >= 0) store.roles[idx] = role;
  else store.roles.push(role);
  await writeLocalStore(store);
}

export async function deleteRole(id: string): Promise<void> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseWriteClient()!;
    const { error } = await sb.from("roles").delete().eq("id", id);
    if (error) throw error;
    return;
  }
  const store = await readLocalStore();
  store.roles = store.roles.filter((r) => r.id !== id);
  await writeLocalStore(store);
}
