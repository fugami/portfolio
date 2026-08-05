import type { Project, Role } from "@/lib/types";
import ArchiveIndex from "./ArchiveIndex";

/** The home page is the archive: a full-bleed ledger with List / Grid / Roles views. */
export default function Home({
  projects,
  roles,
}: {
  projects: Project[];
  roles: Role[];
}) {
  return <ArchiveIndex projects={projects} roles={roles} />;
}
