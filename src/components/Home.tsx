import type { Project, Role } from "@/lib/types";
import type { ArchiveFilters } from "@/lib/archiveFilters";
import ArchiveIndex from "./ArchiveIndex";

/** The home page is the archive: a full-bleed ledger with List / Grid / Roles views. */
export default function Home({
  projects,
  roles,
  initialFilters,
}: {
  projects: Project[];
  roles: Role[];
  initialFilters?: ArchiveFilters;
}) {
  return <ArchiveIndex projects={projects} roles={roles} initialFilters={initialFilters} />;
}
