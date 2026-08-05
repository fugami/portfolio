import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import RichContent from "@/components/RichContent";
import BackToTop from "@/components/BackToTop";
import { getProjectBySlug } from "@/lib/data";
import { formatTimelineDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = await getProjectBySlug(slug);
  if (!project) return { title: "Not found" };
  return {
    title: `${project.title} — Jordan Mitchell`,
  };
}

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const project = await getProjectBySlug(slug);

  if (!project || !project.published) notFound();

  const credits = [...project.roles, ...project.collaborators];

  return (
    <main className="project-page">
      <header className="project-nav">
        <Link href="/" className="project-brand" aria-label="Back to creative timeline">
          <span>Jordan Mitchell</span>
          <small>An Inconclusive Creative Timeline</small>
        </Link>
        <Link href="/" className="project-index-link">← Index</Link>
      </header>

      <article className="project-article">
        <header className="project-titleblock">
          <p className="project-kicker">
            <span>{formatTimelineDate(project.date, project.date_precision)}</span>
            {project.disciplines[0] && <span>{project.disciplines[0]}</span>}
            {project.format && <span>{project.format}</span>}
          </p>
          <h1>{project.title}</h1>
          {credits.length > 0 && <p className="project-credits">{credits.join(" / ")}</p>}
        </header>

        {project.cover_image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={project.cover_image}
            alt={project.title}
            className="project-cover"
          />
        )}

        {project.content && (
          <div className="project-body prose-garamond">
            <RichContent content={project.content} />
          </div>
        )}
      </article>

      <BackToTop />
    </main>
  );
}
