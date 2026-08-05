"use client";

import { useCallback, useId, useRef, useState, useTransition } from "react";
import type { Project } from "@/lib/types";
import { renameFormatAction, saveProjectAction } from "@/lib/actions";
import { DISCIPLINES, ROLES } from "@/lib/taxonomy";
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

/**
 * Multi-value tag input. Order matters: the FIRST value is the primary (drives
 * display); click a non-primary chip to promote it. Emits nothing itself — the
 * parent serializes the array to a hidden JSON input on submit.
 */
function TagField({
  label,
  hint,
  values,
  onChange,
  suggestions,
}: {
  label: string;
  hint: string;
  values: string[];
  onChange: (v: string[]) => void;
  suggestions: readonly string[];
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const availableSuggestions = suggestions.filter(
    (suggestion) =>
      !values.some((value) => value.toLowerCase() === suggestion.toLowerCase()) &&
      (!draft.trim() || suggestion.toLowerCase().includes(draft.trim().toLowerCase()))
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
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
      >
        <div className="admin-tag-entry">
          <div className="admin-format-control">
            <input
              value={draft}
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
              placeholder="Type a new value or choose one…"
              role="combobox"
              aria-expanded={open}
              aria-controls={menuId}
              aria-autocomplete="list"
            />
            <button
              type="button"
              className="admin-combobox-toggle"
              onClick={() => setOpen((current) => !current)}
              aria-label={`Show ${label.toLowerCase()} options`}
            >
              ⌄
            </button>
          </div>
          <button type="button" onClick={() => add(draft)} className={btnGhost}>Add</button>
        </div>
        {open && availableSuggestions.length > 0 && (
          <div className="admin-option-menu" id={menuId} role="listbox">
            {availableSuggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="admin-option-select"
                role="option"
                aria-selected="false"
                onClick={() => add(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="admin-hint">{hint}</p>
    </div>
  );
}

function FormatField({
  discipline,
  value,
  options,
  onChange,
  onRename,
}: {
  discipline: string | null;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onRename: (fromFormat: string, toFormat: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamePending, startRenameTransition] = useTransition();
  const menuId = useId();
  const filteredOptions = options.filter(
    (option) => !query.trim() || option.toLowerCase().includes(query.trim().toLowerCase())
  );
  const isNewValue = Boolean(
    value.trim() && !options.some((option) => option.toLowerCase() === value.trim().toLowerCase())
  );

  function beginRename(option: string) {
    setRenaming(option);
    setRenameDraft(option);
    setRenameError(null);
    setOpen(true);
  }

  function commitRename() {
    const next = renameDraft.trim();
    if (!discipline || !renaming || !next) return;
    if (next === renaming) {
      setRenaming(null);
      return;
    }

    const fd = new FormData();
    fd.set("discipline", discipline);
    fd.set("from_format", renaming);
    fd.set("to_format", next);
    setRenameError(null);
    startRenameTransition(async () => {
      try {
        await renameFormatAction(fd);
        onRename(renaming, next);
        setRenaming(null);
        setQuery("");
      } catch (error) {
        setRenameError(error instanceof Error ? error.message : "Could not rename format");
      }
    });
  }

  return (
    <div className="admin-field">
      <label className={labelClass}>Format{discipline ? ` · ${discipline}` : ""}</label>
      <input type="hidden" name="format" value={value} />
      <div
        className="admin-combobox"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setOpen(false);
            setRenaming(null);
          }
        }}
      >
        <div className="admin-format-control">
          <input
            value={value}
            disabled={!discipline}
            onFocus={() => {
              setQuery("");
              setOpen(true);
            }}
            onChange={(event) => {
              onChange(event.target.value);
              setQuery(event.target.value);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setOpen(false);
              } else if (event.key === "Escape") {
                setOpen(false);
              }
            }}
            className={inputClass}
            placeholder={discipline ? "Type a new format or choose one…" : "Select a discipline first"}
            role="combobox"
            aria-expanded={open}
            aria-controls={menuId}
            aria-autocomplete="list"
          />
          <button
            type="button"
            className="admin-combobox-toggle"
            disabled={!discipline}
            onClick={() => {
              setQuery("");
              setOpen((current) => !current);
            }}
            aria-label="Show format options"
          >
           ⌄
          </button>
        </div>

        {open && discipline && (
          <div className="admin-option-menu is-format-menu" id={menuId} role="listbox">
            {isNewValue && (
              <button type="button" className="admin-option-select is-create" onClick={() => setOpen(false)}>
                Use “{value.trim()}” as a new format
              </button>
            )}
            {filteredOptions.length === 0 && !isNewValue && (
              <p className="admin-option-empty">No saved formats yet. Type the first one above.</p>
            )}
            {filteredOptions.map((option) => (
              renaming === option ? (
                <div className="admin-option-edit" key={option}>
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
                    aria-label={`Rename ${option}`}
                  />
                  <button type="button" onClick={commitRename} disabled={renamePending}>Save</button>
                  <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
                </div>
              ) : (
                <div className="admin-option-row" key={option}>
                  <button
                    type="button"
                    className="admin-option-select"
                    role="option"
                    aria-selected={value === option}
                    onClick={() => {
                      onChange(option);
                      setOpen(false);
                    }}
                  >
                    {option}
                  </button>
                  <button
                    type="button"
                    className="admin-option-edit-button"
                    onClick={() => beginRename(option)}
                    title={`Rename ${option}`}
                    aria-label={`Rename ${option}`}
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
      <p className="admin-hint">
        {discipline
          ? "Choose an existing format, type a new one, or use the edit icon to rename it everywhere."
          : "Choose a primary discipline to add a format."}
      </p>
    </div>
  );
}

export default function ProjectEditor({
  project,
  knownCollaborators = [],
  knownFormatsByDiscipline = {},
  onClose,
  onFormatsChanged,
  onSaved,
}: {
  project: Project | null;
  knownCollaborators?: string[];
  knownFormatsByDiscipline?: Record<string, string[]>;
  onClose: () => void;
  onFormatsChanged?: () => void;
  onSaved: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();

  const [linkType, setLinkType] = useState<Project["link_type"]>(project?.link_type ?? "page");
  const [disciplines, setDisciplines] = useState<string[]>(project?.disciplines ?? []);
  const [format, setFormat] = useState(project?.format ?? "");
  const [formatOptions, setFormatOptions] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      Object.entries(knownFormatsByDiscipline).map(([discipline, formats]) => [discipline, [...formats]])
    )
  );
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
  const availableFormats = primaryDiscipline ? (formatOptions[primaryDiscipline] ?? []) : [];

  function updateDisciplines(next: string[]) {
    const primaryChanged = next[0] !== disciplines[0];
    setDisciplines(next);
    if (primaryChanged) setFormat("");
  }

  function handleFormatRename(fromFormat: string, toFormat: string) {
    if (!primaryDiscipline) return;
    setFormatOptions((current) => {
      const next = { ...current };
      next[primaryDiscipline] = [...new Set(
        (current[primaryDiscipline] ?? []).map((option) => option === fromFormat ? toFormat : option)
      )].sort();
      return next;
    });
    setFormat((current) => current === fromFormat ? toFormat : current);
    onFormatsChanged?.();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(formRef.current!);
    fd.set("disciplines", JSON.stringify(disciplines));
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
                    <input
                      type="date"
                      name="date"
                      defaultValue={project?.date ?? new Date().toISOString().slice(0, 10)}
                      className={inputClass}
                      required
                    />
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
                  <TagField
                    label="Disciplines"
                    hint="The first discipline is primary; every value remains filterable."
                    values={disciplines}
                    onChange={updateDisciplines}
                    suggestions={DISCIPLINES}
                  />
                  <FormatField
                    discipline={primaryDiscipline}
                    value={format}
                    options={availableFormats}
                    onChange={setFormat}
                    onRename={handleFormatRename}
                  />
                </div>
                <div className="admin-field-grid">
                  <TagField
                    label="Roles"
                    hint="The first value is the lead credit."
                    values={roles}
                    onChange={setRoles}
                    suggestions={ROLES}
                  />
                  <TagField
                    label="Collaborators"
                    hint="The first value is the collaborator shown in the index."
                    values={collaborators}
                    onChange={setCollaborators}
                    suggestions={knownCollaborators}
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
