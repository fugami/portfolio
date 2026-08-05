import Link from "next/link";
import AdminDashboard from "@/components/admin/AdminDashboard";
import { getProjects, getRoles, isReadOnlyDeployment } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin — Jordan Mitchell" };

export default async function AdminPage() {
  const [projects, roles] = await Promise.all([
    getProjects({ includeUnpublished: true }),
    getRoles(),
  ]);
  const supabase = isSupabaseConfigured();
  const readOnly = isReadOnlyDeployment();

  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="admin-masthead">
          <div>
            <Link href="/" className="admin-brand" aria-label="View portfolio">
              <span>Jordan Mitchell</span>
              <small>An Inconclusive Creative Timeline</small>
            </Link>
            <div className="admin-heading">
              <p>Archive control</p>
              <h1>Admin</h1>
            </div>
          </div>
          <div className="admin-masthead-actions">
            <Link href="/" className="admin-site-link">
              View site ↗
            </Link>
            <span
              className={`admin-status${supabase ? " is-connected" : ""}`}
            >
              {supabase ? "Supabase connected" : "Local store"}
            </span>
          </div>
        </header>

        {readOnly && (
          <div className="admin-notice">
            <strong>Read-only deployment.</strong> Connect Supabase to edit online; until then,
            make changes locally and publish the content snapshot from the repository.
          </div>
        )}

        <AdminDashboard projects={projects} roles={roles} readOnly={readOnly} />
      </div>
    </main>
  );
}
