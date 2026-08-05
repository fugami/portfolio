"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import type { Project } from "@/lib/types";
import { saveProjectAction } from "@/lib/actions";
import { DISCIPLINES, FORMATS, ROLES } from "@/lib/taxonomy";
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
    return <video src={src} muted playsInline preload="metadata" className="mt-2 max-h-40 rounded border border-ink/15" />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="mt-2 max-h-40 rounded border border-ink/15" />;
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
  const listId = `dl-${label.replace(/\s+/g, "-").toLowerCase()}`;

  function add(raw: string) {
    const v = raw.trim();
    if (!v) return;
    if (!values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setDraft("");
  }
  const remove = (v: string) => onChange(values.filter((x) => x !== v));
  const makePrimary = (v: string) => onChange([v, ...values.filter((x) => x !== v)]);

  return (
    <div>
      <label className={labelClass}>{label}</label>
      {values.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {values.map((v, i) => (
            <span
              key={v}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm ${
                i === 0
                  ? "border-ink-strong bg-ink-strong/10 font-semibold text-ink-strong"
                  : "border-ink/25 text-ink"
              }`}
            >
              {i === 0 && <span title="Primary" aria-hidden>★</span>}
              {i !== 0 ? (
                <button type="button" onClick={() => makePrimary(v)} title="Make primary" className="hover:underline">
                  {v}
                </button>
              ) : (
                <span>{v}</span>
              )}
              <button type="button" onClick={() => remove(v)} className="text-ink/50 hover:text-ink" aria-label={`Remove ${v}`}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            }
          }}
          list={listId}
          className={inputClass + " flex-1"}
          placeholder="Type and press Enter…"
        />
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <button type="button" onClick={() => add(draft)} className={btnGhost}>
          Add
        </button>
      </div>
      <p className="mt-1 text-xs text-ink/50">{hint}</p>
    </div>
  );
}

export default function ProjectEditor({
  project,
  knownCollaborators = [],
  onClose,
  onSaved,
}: {
  project: Project | null;
  knownCollaborators?: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();

  const [linkType, setLinkType] = useState<Project["link_type"]>(project?.link_type ?? "page");
  const [disciplines, setDisciplines] = useState<string[]>(project?.disciplines ?? []);
  const [roles, setRoles] = useState<string[]>(project?.roles ?? []);
  const [collaborators, setCollaborators] = useState<string[]>(project?.collaborators ?? []);
  const [content, setContent] = useState(project?.content ?? "");
  const [coverImage, setCoverImage] = useState(project?.cover_image ?? "");
  const [thumbnail, setThumbnail] = useState(project?.thumbnail ?? "");
  const [uploading, setUploading] = useState(false);
  const [bodyUploading, setBodyUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acceptThumbnailCandidate = useCallback((url: string) => {
    setThumbnail((current) => current || url);
  }, []);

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
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 p-4 sm:p-8">
      <div className="w-full max-w-4xl rounded-xl bg-paper p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-hand text-3xl text-ink-strong">
            {project ? "Edit project" : "New project"}
          </h2>
          <button onClick={onClose} className="text-2xl leading-none text-ink/60 hover:text-ink">
            ×
          </button>
        </div>

        <form ref={formRef} onSubmit={submit} className="space-y-4">
          <input type="hidden" name="id" defaultValue={project?.id ?? ""} />
          <input type="hidden" name="cover_image" value={coverImage} />
          <input type="hidden" name="thumbnail" value={thumbnail} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={labelClass}>Date</label>
              <input
                type="date"
                name="date"
                defaultValue={project?.date ?? new Date().toISOString().slice(0, 10)}
                className={inputClass}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Title</label>
              <input name="title" defaultValue={project?.title ?? ""} className={inputClass} required />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TagField
              label="Discipline(s)"
              hint="First = primary (what shows in the index). Others still filterable."
              values={disciplines}
              onChange={setDisciplines}
              suggestions={DISCIPLINES}
            />
            <div>
              <label className={labelClass}>Format</label>
              <input name="format" defaultValue={project?.format ?? ""} list="dl-format" className={inputClass} placeholder="Documentary" />
              <datalist id="dl-format">
                {FORMATS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <p className="mt-1 text-xs text-ink/50">Optional medium sub-tag under the primary discipline.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TagField
              label="Role(s)"
              hint="First = lead credit. Add each role you held."
              values={roles}
              onChange={setRoles}
              suggestions={ROLES}
            />
            <TagField
              label="Collaborator(s)"
              hint="Clients + people, blurred. First = primary (shows right of the //)."
              values={collaborators}
              onChange={setCollaborators}
              suggestions={knownCollaborators}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={labelClass}>On click</label>
              <select
                name="link_type"
                value={linkType}
                onChange={(e) => setLinkType(e.target.value as Project["link_type"])}
                className={inputClass}
              >
                <option value="page">Open project page</option>
                <option value="external">Hyperlink out</option>
              </select>
            </div>
            {linkType === "external" ? (
              <div className="sm:col-span-2">
                <label className={labelClass}>External URL</label>
                <input
                  name="external_url"
                  defaultValue={project?.external_url ?? ""}
                  className={inputClass}
                  placeholder="https://youtube.com/watch?v=…"
                />
              </div>
            ) : (
              <div className="sm:col-span-2">
                <label className={labelClass}>Slug (auto from title if blank)</label>
                <input
                  name="slug"
                  defaultValue={project?.slug ?? ""}
                  className={inputClass}
                  placeholder="write-with-blood"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-base text-ink">
              <input type="checkbox" name="featured" defaultChecked={project?.featured ?? false} />
              Featured (asterisk + box)
            </label>
            <label className="flex items-center gap-2 text-base text-ink">
              <input type="checkbox" name="published" defaultChecked={project?.published ?? true} />
              Published
            </label>
          </div>

          {/* Index thumbnail: auto-captured from the asset on save; override here. */}
          <div>
            <label className={labelClass}>Index thumbnail</label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                value={thumbnail}
                onChange={(e) => setThumbnail(e.target.value)}
                className={inputClass + " flex-1"}
                placeholder="Leave blank to use page media or capture the external link"
              />
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm text-ink/70">
              <input type="checkbox" name="recapture" />
              Re-capture thumbnail on save (ignored if a URL is set above)
            </label>
            {thumbnail && (
              <ThumbnailPreview src={thumbnail} />
            )}
          </div>

          {linkType === "page" && (
            <>
              <div>
                <label className={labelClass}>Cover image (project page hero)</label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    value={coverImage}
                    onChange={(e) => setCoverImage(e.target.value)}
                    className={inputClass + " flex-1"}
                    placeholder="Paste an image URL or upload →"
                  />
                  <label className={btnGhost + " cursor-pointer"}>
                    Upload
                    <input type="file" accept="image/*" className="hidden" onChange={onCoverChange} />
                  </label>
                </div>
                {coverImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={coverImage} alt="" className="mt-2 max-h-40 rounded border border-ink/15" />
                )}
              </div>

              <div>
                <label className={labelClass}>Page body</label>
                <input type="hidden" name="content" value={content} />
                <RichTextEditor
                  initialContent={content}
                  onChange={setContent}
                  onUploadingChange={(n) => setBodyUploading(n > 0)}
                  onThumbnailCandidate={acceptThumbnailCandidate}
                />
                <p className="mt-1.5 text-sm text-ink/50">
                  Write like a doc: ⌘B bold, ⌘I italics, ⌘U underline. Type “- ” for a bullet,
                  “1. ” for a numbered list. Drag images straight into the page.
                </p>
              </div>
            </>
          )}

          {error && <p className="text-base text-red-800">{error}</p>}

          <div className="flex items-center justify-end gap-3 border-t border-ink/15 pt-4">
            {(uploading || bodyUploading) && (
              <span className="text-sm text-ink/60">Uploading… (save enables when done)</span>
            )}
            <button type="button" onClick={onClose} className={btnGhost}>
              Cancel
            </button>
            <button type="submit" disabled={pending || uploading || bodyUploading} className={btnPrimary}>
              {pending ? "Saving…" : "Save project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
