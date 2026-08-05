// Populate the v2 columns on an existing Supabase `projects` table — ADDITIVELY.
//
//   node scripts/migrate-supabase-v2.mjs --dry   # report what would change
//   node scripts/migrate-supabase-v2.mjs         # apply
//
// Run AFTER adding the columns (see the ALTER in supabase/schema.sql).
//
// Why not `npm run import-supabase`? That upserts whole rows from data/store.json
// and would clobber anything edited online since the last export — Supabase holds
// MORE rows than store.json does. This script instead reads each live row, derives
// disciplines/format/roles/collaborators from THAT row's own legacy type/role/client,
// and writes back only the new columns. Existing content is never touched.
//
// Thumbnails are matched from data/store.json by project id (backfilled there by
// scripts/backfill-thumbnails.mjs) and only ever fill a blank.
//
// Idempotent: a row that already has disciplines is left alone unless --force.

import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const FORCE = args.includes("--force");

const TYPE_MAP = {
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
const COLLAB_CANON = {
  personal: "Personal",
  "low key don": "Lowkey Don",
  "lowkey don": "Lowkey Don",
  "t floss": "T Floss",
};

const mapType = (t) => {
  const k = (t ?? "").trim().toLowerCase();
  if (!k) return { disciplines: [], format: null };
  return TYPE_MAP[k] ?? { disciplines: [(t ?? "").trim()], format: null };
};
const splitRoles = (r) =>
  (r ?? "")
    .split(/\s*(?:&|\/|,|\band\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);
const canon = (c) => {
  const t = (c ?? "").trim();
  return t ? COLLAB_CANON[t.toLowerCase()] ?? t : "";
};

async function loadEnv() {
  const raw = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
  for (const line of raw.split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

await loadEnv();
const { createClient } = await import("@supabase/supabase-js");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// Preflight: make sure the columns exist before doing anything.
{
  const { error } = await sb.from("projects").select("disciplines").limit(1);
  if (error) {
    console.error("The v2 columns don't exist yet. Run this in the Supabase SQL editor first:\n");
    console.error(`alter table public.projects
  add column if not exists disciplines   text[] not null default '{}',
  add column if not exists format         text,
  add column if not exists roles          text[] not null default '{}',
  add column if not exists collaborators  text[] not null default '{}',
  add column if not exists thumbnail      text;`);
    process.exit(1);
  }
}

// Thumbnails backfilled locally, keyed by id.
let thumbs = new Map();
try {
  const store = JSON.parse(await fs.readFile(path.join(ROOT, "data", "store.json"), "utf8"));
  thumbs = new Map(store.projects.filter((p) => p.thumbnail).map((p) => [p.id, p.thumbnail]));
} catch {
  console.log("(no local store.json — skipping thumbnail fill)");
}

const { data: rows, error } = await sb.from("projects").select("*");
if (error) {
  console.error("Read failed:", error.message);
  process.exit(1);
}
console.log(`Read ${rows.length} rows from Supabase.\n`);

const updates = [];
const tally = { derived: 0, alreadyV2: 0, thumbAdded: 0 };

for (const r of rows) {
  const hasV2 = Array.isArray(r.disciplines) && r.disciplines.length > 0;
  const patch = { id: r.id };
  let changed = false;

  if (!hasV2 || FORCE) {
    const mapped = mapType(r.type);
    const c = canon(r.client);
    patch.disciplines = mapped.disciplines;
    patch.format = r.format ?? mapped.format;
    patch.roles = splitRoles(r.role);
    patch.collaborators = c ? [c] : [];
    changed = true;
    tally.derived++;
  } else {
    tally.alreadyV2++;
  }

  const t = thumbs.get(r.id);
  if (t && (!r.thumbnail || FORCE)) {
    patch.thumbnail = t;
    changed = true;
    tally.thumbAdded++;
  }

  if (changed) updates.push(patch);
}

console.log(`  derive v2 facets : ${tally.derived}`);
console.log(`  already v2       : ${tally.alreadyV2}`);
console.log(`  thumbnails to add: ${tally.thumbAdded}`);
console.log(`  rows to write    : ${updates.length}\n`);

if (DRY) {
  console.log("Dry run — nothing written. Sample:");
  updates.slice(0, 5).forEach((u) => console.log("  ", JSON.stringify(u).slice(0, 150)));
  process.exit(0);
}

// PATCH each row so we only ever touch the new columns.
let ok = 0;
let failed = 0;
for (const u of updates) {
  const { id, ...fields } = u;
  const { error: e } = await sb.from("projects").update(fields).eq("id", id);
  if (e) {
    failed++;
    if (failed <= 3) console.error(`  ! ${id}: ${e.message}`);
  } else ok++;
}

console.log(`\n✓ updated ${ok} rows${failed ? `, ${failed} failed` : ""}.`);
