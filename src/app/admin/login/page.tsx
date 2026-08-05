import { loginAction } from "./actions";
import { inputClass, labelClass, btnPrimary } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin login — Jordan Mitchell" };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <main className="admin-page admin-login-page">
      <div className="admin-login-card">
        <div className="admin-brand">
          <span>Jordan Mitchell</span>
          <small>An Inconclusive Creative Timeline</small>
        </div>
        <div className="admin-heading">
          <p>Archive control</p>
          <h1>Admin</h1>
        </div>
        <p className="admin-login-copy">Enter the archive password to continue.</p>

        <form action={loginAction} className="admin-login-form">
          <div className="admin-field">
            <label htmlFor="password" className={labelClass}>Password</label>
            <input id="password" name="password" type="password" autoFocus autoComplete="current-password" className={inputClass} />
          </div>
          {error && <p className="admin-error">That password isn&rsquo;t right — try again.</p>}
          <button type="submit" className={btnPrimary}>Enter archive</button>
        </form>
      </div>
    </main>
  );
}
