"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Project, Role } from "@/lib/types";
import { formatTimelineDate, formatRolePeriod } from "@/lib/format";
import { buildFormatsByDiscipline } from "@/lib/formatTaxonomy";
import { deleteProjectAction, deleteRoleAction } from "@/lib/actions";
import ProjectEditor from "./ProjectEditor";
import RoleEditor from "./RoleEditor";
import { btnGhost, btnPrimary, btnDanger, cardClass } from "./ui";

type Section = "projects" | "roles";

export default function AdminDashboard({
  projects,
  roles,
  readOnly = false,
}: {
  projects: Project[];
  roles: Role[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [section, setSection] = useState<Section>("projects");
  const [editingProject, setEditingProject] = useState<Project | null | undefined>(
    undefined
  ); // undefined = not editing, null = new
  const [editingRole, setEditingRole] = useState<Role | null | undefined>(undefined);
  const [pending, startTransition] = useTransition();
  const knownFormatsByDiscipline = buildFormatsByDiscipline(projects);

  function refresh() {
    startTransition(() => router.refresh());
  }

  function removeProject(id: string) {
    if (!confirm("Delete this project?")) return;
    const fd = new FormData();
    fd.set("id", id);
    startTransition(async () => {
      await deleteProjectAction(fd);
      router.refresh();
    });
  }

  function removeRole(id: string) {
    if (!confirm("Delete this role?")) return;
    const fd = new FormData();
    fd.set("id", id);
    startTransition(async () => {
      await deleteRoleAction(fd);
      router.refresh();
    });
  }

  return (
    <div className="admin-dashboard">
      <div className="admin-dashboard-toolbar">
        <nav className="admin-tabs" aria-label="Admin sections">
          <SectionTab active={section === "projects"} onClick={() => setSection("projects")}>
            Projects <span>{projects.length}</span>
          </SectionTab>
          <SectionTab active={section === "roles"} onClick={() => setSection("roles")}>
            Roles <span>{roles.length}</span>
          </SectionTab>
        </nav>
        <button
          className={btnPrimary}
          disabled={readOnly}
          onClick={() => section === "projects" ? setEditingProject(null) : setEditingRole(null)}
        >
          + New {section === "projects" ? "project" : "role"}
        </button>
      </div>

      {section === "projects" ? (
        <div className="admin-records">
          {projects.map((p) => (
            <article key={p.id} className={`${cardClass}${p.featured ? " is-featured" : ""}`}>
              <time className="admin-record-date" dateTime={p.date}>
                {formatTimelineDate(p.date)}
              </time>
              <div className="admin-record-main">
                <div className="admin-record-title">
                  <strong>{p.title}</strong>
                  {p.featured && (
                    <span className="admin-badge is-featured">✳ Featured</span>
                  )}
                  {!p.published && (
                    <span className="admin-badge">Draft</span>
                  )}
                </div>
                <div className="admin-record-meta">
                  <span>{p.disciplines.join(" · ") || "No discipline"}</span>
                  <span>{p.roles.join(", ") || "No role"}</span>
                  <span>{p.collaborators.join(", ") || "No collaborator"}</span>
                </div>
                <div className="admin-record-destination">
                  {p.link_type === "external" ? `↗ ${p.external_url ?? "No URL"}` : `/projects/${p.slug ?? "no-slug"}`}
                </div>
              </div>
              <div className="admin-record-actions">
                <button className={btnGhost} disabled={readOnly} onClick={() => setEditingProject(p)}>
                  Edit
                </button>
                <button className={btnDanger} disabled={readOnly} onClick={() => removeProject(p.id)}>
                  Delete
                </button>
              </div>
            </article>
          ))}

          {projects.length === 0 && (
            <p className="admin-empty">No projects yet — add the first one.</p>
          )}
        </div>
      ) : (
        <div className="admin-records">
          {roles.map((r) => (
            <article key={r.id} className={cardClass}>
              <span className="admin-record-date">
                {formatRolePeriod(r)}
              </span>
              <div className="admin-record-main">
                <div className="admin-record-title"><strong>{r.org}</strong></div>
                <div className="admin-record-destination">{r.role}</div>
              </div>
              <div className="admin-record-actions">
                <button className={btnGhost} disabled={readOnly} onClick={() => setEditingRole(r)}>
                  Edit
                </button>
                <button className={btnDanger} disabled={readOnly} onClick={() => removeRole(r.id)}>
                  Delete
                </button>
              </div>
            </article>
          ))}

          {roles.length === 0 && <p className="admin-empty">No roles yet — add the first one.</p>}
        </div>
      )}

      {editingProject !== undefined && (
        <ProjectEditor
          project={editingProject}
          knownCollaborators={[...new Set(projects.flatMap((p) => p.collaborators))].sort()}
          knownFormatsByDiscipline={knownFormatsByDiscipline}
          onClose={() => setEditingProject(undefined)}
          onFormatsChanged={refresh}
          onSaved={() => {
            setEditingProject(undefined);
            refresh();
          }}
        />
      )}

      {editingRole !== undefined && (
        <RoleEditor
          role={editingRole}
          onClose={() => setEditingRole(undefined)}
          onSaved={() => {
            setEditingRole(undefined);
            refresh();
          }}
        />
      )}

      {pending && (
        <div className="admin-toast">
          Saving…
        </div>
      )}
    </div>
  );
}

function SectionTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`admin-tab${active ? " is-active" : ""}`}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
