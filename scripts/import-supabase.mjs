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
import { fileURLToPath } from "url";

// fileURLToPath decodes %20 etc. — new URL().pathname would leave the project
// path percent-encoded and break fs reads when the folder name has spaces.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
  const formats = Array.isArray(p.formats)
    ? p.formats.map((value) => String(value).trim()).filter(Boolean)
    : p.format
      ? [p.format]
      : [];
  const datePrecision = p.date_precision === "year" || p.date_precision === "month"
    ? p.date_precision
    : "day";
  const storedFormat = datePrecision === "day"
    ? (formats.length > 1 ? JSON.stringify(formats) : formats[0] ?? null)
    : JSON.stringify({ formats, datePrecision });
  return {
    id: p.id,
    date: p.date,
    title: p.title,
    disciplines: Array.isArray(p.disciplines) ? p.disciplines : [],
    format: storedFormat,
    roles: Array.isArray(p.roles) ? p.roles : [],
    collaborators: Array.isArray(p.collaborators) ? p.collaborators : [],
    featured: Boolean(p.featured),
    link_type: p.link_type === "external" ? "external" : "page",
    external_url: p.external_url ?? null,
    slug: p.slug ?? null,
    thumbnail: p.thumbnail ?? null,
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
const missing = [
  !url && "NEXT_PUBLIC_SUPABASE_URL",
  !serviceKey && "SUPABASE_SERVICE_ROLE_KEY",
].filter(Boolean);
if (missing.length) {
  console.error(
    `Missing env var(s): ${missing.join(", ")}.\n` +
      "Set them in .env.local (see .env.local.example), then re-run."
  );
  process.exit(1);
}

// Guard against pasting the dashboard URL instead of the API URL. The API URL
// looks like https://<ref>.supabase.co — the dashboard URL won't connect.
if (url.includes("/dashboard/") || !/\.supabase\.(co|in)\/?$/.test(url)) {
  const ref = url.match(/project\/([a-z0-9]+)/)?.[1];
  const suggestion = ref ? `https://${ref}.supabase.co` : "https://<your-ref>.supabase.co";
  console.error(
    `NEXT_PUBLIC_SUPABASE_URL looks wrong:\n  ${url}\n` +
      "That's the dashboard URL. Use the API URL from Project Settings → API:\n" +
      `  ${suggestion}`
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
