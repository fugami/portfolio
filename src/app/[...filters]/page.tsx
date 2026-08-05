import { notFound, redirect } from "next/navigation";
import Home from "@/components/Home";
import { getProjects, getRoles } from "@/lib/data";
import {
  archiveFilterPath,
  buildFacetOptions,
  parseArchiveFilterSegments,
} from "@/lib/archiveFilters";

// Always reflect the latest store/Supabase data.
export const dynamic = "force-dynamic";

export default async function FilteredHomePage({
  params,
}: {
  params: Promise<{ filters: string[] }>;
}) {
  const { filters: segments } = await params;
  const [projects, roles] = await Promise.all([getProjects(), getRoles()]);
  const facetOptions = buildFacetOptions(projects);
  const initialFilters = parseArchiveFilterSegments(segments, facetOptions);

  if (!initialFilters) notFound();

  const canonicalPath = archiveFilterPath(initialFilters, facetOptions);
  if (canonicalPath !== `/${segments.join("/")}`) redirect(canonicalPath);

  return <Home projects={projects} roles={roles} initialFilters={initialFilters} />;
}
