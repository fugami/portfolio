"use client";

import { useRef, useState, useTransition } from "react";
import type { Role } from "@/lib/types";
import { saveRoleAction } from "@/lib/actions";
import Markdown from "@/components/Markdown";
import { inputClass, labelClass, btnPrimary, btnGhost } from "./ui";

export default function RoleEditor({
  role,
  onClose,
  onSaved,
}: {
  role: Role | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [details, setDetails] = useState(role?.details ?? "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(formRef.current!);
    startTransition(async () => {
      try {
        await saveRoleAction(fd);
        onSaved();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save");
      }
    });
  }

  return (
    <div className="admin-modal-backdrop">
      <div className="admin-editor is-role-editor" role="dialog" aria-modal="true" aria-labelledby="role-editor-title">
        <header className="admin-editor-header">
          <div>
            <p>{role ? "Role record" : "New timeline entry"}</p>
            <h2 id="role-editor-title">{role ? "Edit role" : "New role"}</h2>
          </div>
          <button type="button" onClick={onClose} className="admin-editor-close" aria-label="Close editor">
            ×
          </button>
        </header>

        <form ref={formRef} onSubmit={submit} className="admin-editor-form">
          <input type="hidden" name="id" defaultValue={role?.id ?? ""} />

          <div className="admin-form-body">
            <section className="admin-form-section">
              <header className="admin-section-heading">
                <span>01</span>
                <div><h3>Position</h3><p>The organization, title, and time period.</p></div>
              </header>
              <div className="admin-section-content admin-field-stack">
                <div className="admin-field-grid">
                  <div className="admin-field">
                    <label className={labelClass}>Start year</label>
                    <input type="number" name="start_year" defaultValue={role?.start_year ?? new Date().getFullYear()} className={inputClass} required />
                  </div>
                  <div className="admin-field">
                    <label className={labelClass}>End year</label>
                    <input type="number" name="end_year" defaultValue={role?.end_year ?? ""} className={inputClass} placeholder="Blank means present" />
                  </div>
                </div>
                <div className="admin-field-grid">
                  <div className="admin-field">
                    <label className={labelClass}>Organization</label>
                    <input name="org" defaultValue={role?.org ?? ""} className={inputClass} placeholder="HF0" required />
                  </div>
                  <div className="admin-field">
                    <label className={labelClass}>Role</label>
                    <input name="role" defaultValue={role?.role ?? ""} className={inputClass} placeholder="Founding Team, Creative Director" />
                  </div>
                </div>
              </div>
            </section>

            <section className="admin-form-section">
              <header className="admin-section-heading">
                <span>02</span>
                <div><h3>Expanded details</h3><p>Optional notes shown when the timeline row opens.</p></div>
              </header>
              <div className="admin-section-content">
                <div className="admin-role-details-grid">
                  <div className="admin-field">
                    <label className={labelClass}>Markdown</label>
                    <textarea
                      name="details"
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      rows={10}
                      className={`${inputClass} admin-code-input`}
                      placeholder={"- Most selective startup program in the world.\n- Early investors in…"}
                    />
                  </div>
                  <div className="admin-field">
                    <span className={labelClass}>Preview</span>
                    <div className="admin-role-preview">
                      <div className="role-details">
                        <Markdown>{details || "_Optional. Shown when the row is expanded._"}</Markdown>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {error && <p className="admin-error">{error}</p>}
          </div>

          <footer className="admin-editor-actions">
            <span />
            <div>
              <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
              <button type="submit" disabled={pending} className={btnPrimary}>
                {pending ? "Saving…" : "Save role"}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
