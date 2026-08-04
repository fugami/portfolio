// One-time content import: push data/store.json (projects + roles) into the
// Supabase Postgres tables defined in supabase/schema.sql. Run AFTER creating a
// Supabase project, running the schema, and filling in .env.local:
//
//   npm run import-supabase
//
// Idempotent: rows are upserted by `id`, so re-running syncs rather than
// duplicating. Uses the service-role key, which bypasses RLS. Media is left
// untouched — images/videos already live at absolute R2 URLs inside the content.

import { createClient } from "@supabase/supabase-js";
import { promises as fs } from "fs";
import path from "path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const STORE_PATH = path.join(ROOT, "data", "store.json");
const SEED_PATH = path.join(ROOT, "data", "seed.json");

async function loadEnv() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const raw = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {
    /* fall through to the check below */
  }
}

async function readStore() {
  for (const p of [STORE_PATH, SEED_PATH]) {
    try {
      return JSON.parse(await fs.readFile(p, "utf8"));
    } catch {
      /* try next */
    }
  }
  throw new Error("Could not read data/store.json or data/seed.json.");
}

function projectRow(p) {
  return {
    id: p.id,
    date: p.date,
    title: p.title,
    type: p.type ?? "",
    role: p.role ?? "",
    client: p.client ?? "",
    featured: Boolean(p.featured),
    link_type: p.link_type === "external" ? "external" : "page",
    external_url: p.external_url ?? null,
    slug: p.slug ?? null,
    cover_image: p.cover_image ?? null,
    content: p.content ?? null,
    published: p.published !== false,
  };
}

function roleRow(r) {
  return {
    id: r.id,
    start_year: Number(r.start_year),
    end_year: r.end_year === undefined ? null : r.end_year,
    org: r.org ?? "",
    role: r.role ?? "",
    details: r.details ?? null,
  };
}

await loadEnv();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error(
    "Missing env vars. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY\n" +
      "in .env.local (see .env.local.example), then re-run."
  );
  process.exit(1);
}

const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
const store = await readStore();
const projects = (store.projects ?? []).map(projectRow);
const roles = (store.roles ?? []).map(roleRow);

console.log(`Importing ${projects.length} projects and ${roles.length} roles → ${url}`);

if (projects.length) {
  const { error } = await sb.from("projects").upsert(projects, { onConflict: "id" });
  if (error) {
    console.error("Project import failed:", error.message);
    process.exit(1);
  }
  console.log(`  ✓ projects upserted (${projects.length})`);
}

if (roles.length) {
  const { error } = await sb.from("roles").upsert(roles, { onConflict: "id" });
  if (error) {
    console.error("Role import failed:", error.message);
    process.exit(1);
  }
  console.log(`  ✓ roles upserted (${roles.length})`);
}

console.log("Done. Reload /admin — it should now show \"Supabase connected\".");
