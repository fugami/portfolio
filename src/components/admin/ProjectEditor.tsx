"use client";

import { useCallback, useId, useRef, useState, useTransition } from "react";
import type { DatePrecision, Project } from "@/lib/types";
import { renameTaxonomyValueAction, saveProjectAction } from "@/lib/actions";
import type { TaxonomyFacet, TaxonomyOptions } from "@/lib/formatTaxonomy";
import RichTextEditor from "./RichTextEditor";
import { uploadFile } from "./upload";
import { inputClass, labelClass, btnPrimary, btnGhost } from "./ui";

function isVideoUrl(src: string): boolean {
  try {
    return /\.(?:mp4|mov|m4v|webm|ogv)$/i.test(new URL(src, "https://local.invalid").pathname);
  } catch {
    return /\.(?:mp4|mov|m4v|webm|ogv)(?:[?#]|$)/i.test(src);
  }
}

function ThumbnailPreview({ src }: { src: string }) {
  if (isVideoUrl(src)) {
    return <video src={src} muted playsInline preload="metadata" className="admin-media-preview" />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="admin-media-preview" />;
}

function dateInputValue(date: string, precision: DatePrecision): string {
  if (precision === "year") return date.slice(0, 4);
  if (precision === "month") return date.slice(0, 7);
  return date.slice(0, 10);
}

function convertDateInput(value: string, nextPrecision: DatePrecision): string {
  const today = new Date().toISOString().slice(0, 10);
  const year = /^\d{4}/.test(value) ? value.slice(0, 4) : today.slice(0, 4);
  const month = /^\d{4}-(0[1-9]|1[0-2])/.test(value)
    ? value.slice(0, 7)
    : `${year}-${today.slice(5, 7)}`;
  if (nextPrecision === "year") return year;
  if (nextPrecision === "month") return month;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : `${month}-01`;
}

/** One growable, editable multi-value control shared by every project facet. */
function TaxonomyField({
  label,
  hint,
  facet,
  values,
  onChange,
  suggestions,
  discipline,
  disabled = false,
  onRename,
}: {
  label: string;
  hint: string;
  facet: TaxonomyFacet;
  values: string[];
  onChange: (v: string[]) => void;
  suggestions: readonly string[];
  discipline?: string | null;
  disabled?: boolean;
  onRename: (facet: TaxonomyFacet, fromValue: string, toValue: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamePending, startRenameTransition] = useTransition();
  const menuId = useId();
  const availableSuggestions = suggestions.filter(
    (suggestion) =>
      (!draft.trim() || suggestion.toLowerCase().includes(draft.trim().toLowerCase()))
  );
  const isNewValue = Boolean(
    draft.trim() && !suggestions.some((suggestion) =>
      suggestion.toLowerCase() === draft.trim().toLowerCase()
    )
  );

  function add(raw: string) {
    const v = raw.trim();
    if (!v) return;
    if (!values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setDraft("");
    setOpen(false);
  }
  const remove = (v: string) => onChange(values.filter((x) => x !== v));
  const makePrimary = (v: string) => onChange([v, ...values.filter((x) => x !== v)]);

  function beginRename(option: string) {
    setRenaming(option);
    setRenameDraft(option);
    setRenameError(null);
    setOpen(true);
  }

  function commitRename() {
    const next = renameDraft.trim();
    if (!renaming || !next || (facet === "format" && !discipline)) return;
    if (next === renaming) {
      setRenaming(null);
      return;
    }

    const fd = new FormData();
    fd.set("facet", facet);
    fd.set("from_value", renaming);
    fd.set("to_value", next);
    if (discipline) fd.set("discipline", discipline);

    setRenameError(null);
    startRenameTransition(async () => {
      try {
        await renameTaxonomyValueAction(fd);
        onRename(facet, renaming, next);
        setRenaming(null);
        setDraft("");
      } catch (error) {
        setRenameError(error instanceof Error ? error.message : `Could not rename ${label.toLowerCase()}`);
      }
    });
  }

  return (
    <div className="admin-field">
      <label className={labelClass}>{label}</label>
      {values.length > 0 && (
        <div className="admin-tags">
          {values.map((v, i) => (
            <span
              key={v}
              className={`admin-tag${i === 0 ? " is-primary" : ""}`}
            >
              {i === 0 && <span title="Primary" aria-hidden>✳</span>}
              {i !== 0 ? (
                <button type="button" onClick={() => makePrimary(v)} title="Make primary">
                  {v}
                </button>
              ) : (
                <span>{v}</span>
              )}
              <button type="button" onClick={() => remove(v)} className="admin-tag-remove" aria-label={`Remove ${v}`}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div
        className="admin-combobox"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setOpen(false);
            setRenaming(null);
          }
        }}
      >
        <div className="admin-tag-entry">
          <div className="admin-format-control">
            <input
              value={draft}
              disabled={disabled}
              onFocus={() => setOpen(true)}
              onChange={(event) => {
                setDraft(event.target.value);
                setOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add(draft);
                } else if (event.key === "Escape") {
                  setOpen(false);
                }
              }}
              className={inputClass}
              placeholder={disabled ? "Select a primary discipline first" : "Type a new value or choose one…"}
              role="combobox"
              aria-expanded={open}
              aria-controls={menuId}
              aria-autocomplete="list"
            />
            <button
              type="button"
              className="admin-combobox-toggle"
              disabled={disabled}
              onClick={() => setOpen((current) => !current)}
              aria-label={`Show ${label.toLowerCase()} options`}
            >
              ⌄
            </button>
          </div>
          <button type="button" disabled={disabled} onClick={() => add(draft)} className={btnGhost}>Add</button>
        </div>
        {open && !disabled && (
          <div className="admin-option-menu is-format-menu" id={menuId} role="listbox">
            {isNewValue && (
              <button type="button" className="admin-option-select is-create" onClick={() => add(draft)}>
                Add “{draft.trim()}”
              </button>
            )}
            {availableSuggestions.length === 0 && !isNewValue && (
              <p className="admin-option-empty">No saved options yet. Type the first one above.</p>
            )}
            {availableSuggestions.map((suggestion) => (
              renaming === suggestion ? (
                <div className="admin-option-edit" key={suggestion}>
                  <input
                    value={renameDraft}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitRename();
                      } else if (event.key === "Escape") {
                        setRenaming(null);
                      }
                    }}
                    className="admin-option-edit-input"
                    autoFocus
                    aria-label={`Rename ${suggestion}`}
                  />
                  <button type="button" onClick={commitRename} disabled={renamePending}>Save</button>
                  <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
                </div>
              ) : (
                <div className="admin-option-row" key={suggestion}>
                  <button
                    type="button"
                    className="admin-option-select"
                    role="option"
                    aria-selected={values.includes(suggestion)}
                    onClick={() => add(suggestion)}
                  >
                    {suggestion}
                  </button>
                  <button
                    type="button"
                    className="admin-option-edit-button"
                    onClick={() => beginRename(suggestion)}
                    title={`Rename ${suggestion}`}
                    aria-label={`Rename ${suggestion}`}
                  >
                    <span aria-hidden>✎</span>
                  </button>
                </div>
              )
            ))}
            {renameError && <p className="admin-option-error">{renameError}</p>}
          </div>
        )}
      </div>
      <p className="admin-hint">{hint}</p>
    </div>
  );
}

export default function ProjectEditor({
  project,
  knownTaxonomy,
  onClose,
  onTaxonomyChanged,
  onSaved,
}: {
  project: Project | null;
  knownTaxonomy: TaxonomyOptions;
  onClose: () => void;
  onTaxonomyChanged?: () => void;
  onSaved: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();

  const [linkType, setLinkType] = useState<Project["link_type"]>(project?.link_type ?? "page");
  const [datePrecision, setDatePrecision] = useState<DatePrecision>(project?.date_precision ?? "day");
  const [dateValue, setDateValue] = useState(() =>
    dateInputValue(project?.date ?? new Date().toISOString().slice(0, 10), project?.date_precision ?? "day")
  );
  const [disciplines, setDisciplines] = useState<string[]>(project?.disciplines ?? []);
  const [formats, setFormats] = useState<string[]>(project?.formats ?? []);
  const [taxonomy, setTaxonomy] = useState<TaxonomyOptions>(() => ({
    disciplines: [...knownTaxonomy.disciplines],
    formatsByDiscipline: Object.fromEntries(
      Object.entries(knownTaxonomy.formatsByDiscipline).map(([discipline, values]) => [discipline, [...values]])
    ),
    roles: [...knownTaxonomy.roles],
    collaborators: [...knownTaxonomy.collaborators],
  }));
  const [roles, setRoles] = useState<string[]>(project?.roles ?? []);
  const [collaborators, setCollaborators] = useState<string[]>(project?.collaborators ?? []);
  const [content, setContent] = useState(project?.content ?? "");
  const [coverImage, setCoverImage] = useState(project?.cover_image ?? "");
  const [thumbnail, setThumbnail] = useState(project?.thumbnail ?? "");
  const [thumbnailOpen, setThumbnailOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [bodyUploading, setBodyUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acceptThumbnailCandidate = useCallback((url: string) => {
    setThumbnail((current) => current || url);
  }, []);
  const primaryDiscipline = disciplines[0] ?? null;
  const availableFormats = primaryDiscipline ? (taxonomy.formatsByDiscipline[primaryDiscipline] ?? []) : [];

  function updateDisciplines(next: string[]) {
    const primaryChanged = next[0] !== disciplines[0];
    setDisciplines(next);
    if (primaryChanged) setFormats([]);
  }

  function renamed(values: string[], fromValue: string, toValue: string): string[] {
    return [...new Set(values.map((value) => value === fromValue ? toValue : value))];
  }

  function handleTaxonomyRename(facet: TaxonomyFacet, fromValue: string, toValue: string) {
    setTaxonomy((current) => {
      if (facet === "discipline") {
        const formatsByDiscipline = { ...current.formatsByDiscipline };
        const movedFormats = formatsByDiscipline[fromValue] ?? [];
        delete formatsByDiscipline[fromValue];
        formatsByDiscipline[toValue] = [...new Set([
          ...(formatsByDiscipline[toValue] ?? []),
          ...movedFormats,
        ])].sort();
        return {
          ...current,
          disciplines: renamed(current.disciplines, fromValue, toValue).sort(),
          formatsByDiscipline,
        };
      }
      if (facet === "format" && primaryDiscipline) {
        return {
          ...current,
          formatsByDiscipline: {
            ...current.formatsByDiscipline,
            [primaryDiscipline]: renamed(
              current.formatsByDiscipline[primaryDiscipline] ?? [],
              fromValue,
              toValue
            ).sort(),
          },
        };
      }
      const key = facet === "role" ? "roles" : "collaborators";
      return { ...current, [key]: renamed(current[key], fromValue, toValue).sort() };
    });

    if (facet === "discipline") setDisciplines((values) => renamed(values, fromValue, toValue));
    if (facet === "format") setFormats((values) => renamed(values, fromValue, toValue));
    if (facet === "role") setRoles((values) => renamed(values, fromValue, toValue));
    if (facet === "collaborator") setCollaborators((values) => renamed(values, fromValue, toValue));
    onTaxonomyChanged?.();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(formRef.current!);
    fd.set("disciplines", JSON.stringify(disciplines));
    fd.set("formats", JSON.stringify(formats));
    fd.set("roles", JSON.stringify(roles));
    fd.set("collaborators", JSON.stringify(collaborators));
    startTransition(async () => {
      try {
        await saveProjectAction(fd);
        onSaved();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save");
      }
    });
  }

  async function onCoverChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      setCoverImage(await uploadFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="admin-modal-backdrop">
      <div className="admin-editor" role="dialog" aria-modal="true" aria-labelledby="project-editor-title">
        <header className="admin-editor-header">
          <div>
            <p>{project ? "Project record" : "New archive entry"}</p>
            <h2 id="project-editor-title">{project ? "Edit project" : "New project"}</h2>
          </div>
          <button type="button" onClick={onClose} className="admin-editor-close" aria-label="Close editor">
            ×
          </button>
        </header>

        <form ref={formRef} onSubmit={submit} className="admin-editor-form">
          <input type="hidden" name="id" defaultValue={project?.id ?? ""} />
          <input type="hidden" name="cover_image" value={coverImage} />
          <input type="hidden" name="thumbnail" value={thumbnail} />

          <div className="admin-form-body">
            <section className="admin-form-section">
              <header className="admin-section-heading">
                <span>01</span>
                <div><h3>Essentials</h3><p>The information every archive entry needs.</p></div>
              </header>
              <div className="admin-section-content">
                <div className="admin-field-grid is-title-row">
                  <div className="admin-field">
                    <label className={labelClass}>Date</label>
                    <div className="admin-date-entry">
                      <select
                        name="date_precision"
                        value={datePrecision}
                        onChange={(event) => {
                          const next = event.target.value as DatePrecision;
                          setDateValue((current) => convertDateInput(current, next));
                          setDatePrecision(next);
                        }}
                        className={inputClass}
                        aria-label="Date precision"
                      >
                        <option value="day">Exact date</option>
                        <option value="month">Month &amp; year</option>
                        <option value="year">Year only</option>
                      </select>
                      <input
                        key={datePrecision}
                        type={datePrecision === "year" ? "number" : datePrecision === "month" ? "month" : "date"}
                        name="date"
                        value={dateValue}
                        onChange={(event) => setDateValue(event.target.value)}
                        min={datePrecision === "year" ? 1000 : undefined}
                        max={datePrecision === "year" ? 9999 : undefined}
                        placeholder={datePrecision === "year" ? "YYYY" : undefined}
                        className={inputClass}
                        required
                      />
                    </div>
                  </div>
                  <div className="admin-field">
                    <label className={labelClass}>Title</label>
                    <input name="title" defaultValue={project?.title ?? ""} className={inputClass} required />
                  </div>
                </div>
                <div className="admin-check-row">
                  <label className="admin-check">
                    <input type="checkbox" name="featured" defaultChecked={project?.featured ?? false} />
                    <span><strong>Featured</strong><small>Highlight this project in the archive.</small></span>
                  </label>
                  <label className="admin-check">
                    <input type="checkbox" name="published" defaultChecked={project?.published ?? true} />
                    <span><strong>Published</strong><small>Visible on the public site.</small></span>
                  </label>
                </div>
              </div>
            </section>

            <section className="admin-form-section">
              <header className="admin-section-heading">
                <span>02</span>
                <div><h3>Classification</h3><p>How people can browse and filter this work.</p></div>
              </header>
              <div className="admin-section-content admin-field-stack">
                <div className="admin-field-grid">
                  <TaxonomyField
                    label="Disciplines"
                    facet="discipline"
                    hint="The first discipline is primary; every value remains filterable."
                    values={disciplines}
                    onChange={updateDisciplines}
                    suggestions={taxonomy.disciplines}
                    onRename={handleTaxonomyRename}
                  />
                  <TaxonomyField
                    label={primaryDiscipline ? `Formats · ${primaryDiscipline}` : "Formats"}
                    facet="format"
                    hint={primaryDiscipline
                      ? "The first format is primary; every value remains filterable."
                      : "Choose a primary discipline before adding formats."}
                    discipline={primaryDiscipline}
                    disabled={!primaryDiscipline}
                    values={formats}
                    suggestions={availableFormats}
                    onChange={setFormats}
                    onRename={handleTaxonomyRename}
                  />
                </div>
                <div className="admin-field-grid">
                  <TaxonomyField
                    label="Roles"
                    facet="role"
                    hint="The first value is the lead credit."
                    values={roles}
                    onChange={setRoles}
                    suggestions={taxonomy.roles}
                    onRename={handleTaxonomyRename}
                  />
                  <TaxonomyField
                    label="Collaborators"
                    facet="collaborator"
                    hint="The first value is the collaborator shown in the index."
                    values={collaborators}
                    onChange={setCollaborators}
                    suggestions={taxonomy.collaborators}
                    onRename={handleTaxonomyRename}
                  />
                </div>
              </div>
            </section>

            <section className="admin-form-section">
              <header className="admin-section-heading">
                <span>03</span>
                <div><h3>Destination</h3><p>Choose what happens when someone opens the project.</p></div>
              </header>
              <div className="admin-section-content">
                <div className="admin-field-grid is-destination-row">
                  <div className="admin-field">
                    <label className={labelClass}>On click</label>
                    <select
                      name="link_type"
                      value={linkType}
                      onChange={(e) => setLinkType(e.target.value as Project["link_type"])}
                      className={inputClass}
                    >
                      <option value="page">Open project page</option>
                      <option value="external">Open external link</option>
                    </select>
                  </div>
                  {linkType === "external" ? (
                    <div className="admin-field">
                      <label className={labelClass}>External URL</label>
                      <input name="external_url" defaultValue={project?.external_url ?? ""} className={inputClass} placeholder="https://…" />
                    </div>
                  ) : (
                    <div className="admin-field">
                      <label className={labelClass}>Project slug</label>
                      <input name="slug" defaultValue={project?.slug ?? ""} className={inputClass} placeholder="Auto-generated from the title" />
                      <p className="admin-hint">Leave blank to generate it from the title.</p>
                    </div>
                  )}
                </div>
              </div>
            </section>

            <details
              className="admin-form-section admin-disclosure"
              open={thumbnailOpen}
              onToggle={(event) => setThumbnailOpen(event.currentTarget.open)}
            >
              <summary className="admin-section-heading">
                <span>04</span>
                <div><h3>Index image</h3><p>Optional thumbnail controls for the archive.</p></div>
                <b aria-hidden>+</b>
              </summary>
              <div className="admin-section-content">
                <div className="admin-field">
                  <label className={labelClass}>Thumbnail URL</label>
                  <input value={thumbnail} onChange={(e) => setThumbnail(e.target.value)} className={inputClass} placeholder="Auto-captured when left blank" />
                  <label className="admin-inline-check">
                    <input type="checkbox" name="recapture" />
                    Re-capture on save when no URL is set
                  </label>
                  {thumbnail && <ThumbnailPreview src={thumbnail} />}
                </div>
              </div>
            </details>

            {linkType === "page" && (
              <section className="admin-form-section">
                <header className="admin-section-heading">
                  <span>05</span>
                  <div><h3>Project page</h3><p>Hero media and the full story.</p></div>
                </header>
                <div className="admin-section-content admin-field-stack">
                  <div className="admin-field">
                    <label className={labelClass}>Cover image</label>
                    <div className="admin-upload-row">
                      <input value={coverImage} onChange={(e) => setCoverImage(e.target.value)} className={inputClass} placeholder="Paste an image URL or upload a file" />
                      <label className={`${btnGhost} admin-upload-button`}>
                        Upload
                        <input type="file" accept="image/*" className="hidden" onChange={onCoverChange} />
                      </label>
                    </div>
                    {coverImage && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={coverImage} alt="" className="admin-media-preview" />
                    )}
                  </div>

                  <div className="admin-field">
                    <label className={labelClass}>Page body</label>
                    <input type="hidden" name="content" value={content} />
                    <RichTextEditor
                      initialContent={content}
                      onChange={setContent}
                      onUploadingChange={(n) => setBodyUploading(n > 0)}
                      onThumbnailCandidate={acceptThumbnailCandidate}
                    />
                    <p className="admin-hint">Write like a document. Drag images or videos directly into the page.</p>
                  </div>
                </div>
              </section>
            )}

            {error && <p className="admin-error">{error}</p>}
          </div>

          <footer className="admin-editor-actions">
            {(uploading || bodyUploading) && <span>Uploading media…</span>}
            <div>
              <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
              <button type="submit" disabled={pending || uploading || bodyUploading} className={btnPrimary}>
                {pending ? "Saving…" : "Save project"}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
