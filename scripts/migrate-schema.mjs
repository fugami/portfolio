// One-time schema migration: legacy freeform type/role/client → v2 arrays.
//
//   node scripts/migrate-schema.mjs           # migrate data/store.json + seed.json
//   node scripts/migrate-schema.mjs --dry      # print the plan, write nothing
//
// Idempotent: a project that already has `disciplines` is left as-is. A timestamped
// backup of each file is written next to it before any change.
//
// Mapping mirrors src/lib/taxonomy.ts (kept in sync by hand — this runs in plain
// Node with no TS toolchain).

import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DRY = process.argv.includes("--dry");
const FILES = ["data/store.json", "data/seed.json"].map((f) => path.join(ROOT, f));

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

const mapType = (type) => {
  const key = (type ?? "").trim().toLowerCase();
  if (!key) return { disciplines: [], format: null };
  return TYPE_MAP[key] ?? { disciplines: [(type ?? "").trim()], format: null };
};
const splitRoles = (raw) =>
  (raw ?? "")
    .split(/\s*(?:&|\/|,|\band\b)\s*/i)
    .map((r) => r.trim())
    .filter(Boolean);
const canonCollab = (raw) => {
  const t = (raw ?? "").trim();
  if (!t) return "";
  return COLLAB_CANON[t.toLowerCase()] ?? t;
};

function migrateProject(p) {
  if (Array.isArray(p.disciplines)) return { row: p, changed: false }; // already v2
  const mapped = mapType(p.type);
  const collab = canonCollab(p.client);
  const row = {
    id: p.id,
    date: p.date,
    title: p.title,
    disciplines: mapped.disciplines,
    format: mapped.format,
    roles: splitRoles(p.role),
    collaborators: collab ? [collab] : [],
    featured: Boolean(p.featured),
    link_type: p.link_type === "external" ? "external" : "page",
    external_url: p.external_url ?? null,
    slug: p.slug ?? null,
    thumbnail: p.thumbnail ?? null,
    cover_image: p.cover_image ?? null,
    content: p.content ?? null,
    published: p.published !== false,
  };
  return { row, changed: true };
}

let totalChanged = 0;
const disciplineTally = new Map();

for (const file of FILES) {
  let raw;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch {
    console.log(`- skip ${path.relative(ROOT, file)} (not found)`);
    continue;
  }
  const store = JSON.parse(raw);
  const projects = store.projects ?? [];
  let changed = 0;
  store.projects = projects.map((p) => {
    const { row, changed: c } = migrateProject(p);
    if (c) {
      changed++;
      for (const d of row.disciplines)
        disciplineTally.set(d, (disciplineTally.get(d) ?? 0) + 1);
    }
    return row;
  });
  totalChanged += changed;
  const rel = path.relative(ROOT, file);
  if (changed === 0) {
    console.log(`- ${rel}: already v2 (${projects.length} projects), no change`);
    continue;
  }
  if (DRY) {
    console.log(`- ${rel}: WOULD migrate ${changed}/${projects.length} projects`);
    continue;
  }
  const backup = `${file}.bak-${Date.now()}`;
  await fs.writeFile(backup, raw, "utf8");
  await fs.writeFile(file, JSON.stringify(store, null, 2), "utf8");
  console.log(`- ${rel}: migrated ${changed}/${projects.length} projects (backup: ${path.basename(backup)})`);
}

console.log(`\nTotal projects migrated: ${totalChanged}`);
if (disciplineTally.size) {
  console.log("Discipline distribution (primary+secondary):");
  for (const [d, n] of [...disciplineTally.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(3)}  ${d}`);
  }
}
console.log(DRY ? "\nDry run — nothing written." : "\nDone.");
