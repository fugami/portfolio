"use client";

// The site IS the archive: a full-bleed maroon ledger in the spirit of the
// Figures of Speech "Index". Three views share one surface — List (ruled index),
// Grid (contact sheet) and Roles — switched by the icon nav in the header.
//
// Filtering is click-any-value: discipline chips, or any discipline / format /
// role / collaborator inside a row. Matches on ANY value; the primary (index 0)
// drives display.
//
// Type: the site's Garamond carries all chrome (nav, filters, titles); the
// typewriter face is reserved for ledger data, which is the Index homage.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Project, Role } from "@/lib/types";
import { formatTimelineDate, formatRolePeriod, projectHref } from "@/lib/format";
import {
  archiveFilterPath,
  buildFacetOptions,
  DEFAULT_ARCHIVE_FILTERS,
  EMPTY_ARCHIVE_FILTERS,
  hasFacetFilter,
  type ArchiveFilters,
  type FacetKey,
} from "@/lib/archiveFilters";
import Markdown from "./Markdown";

type View = "list" | "grid" | "roles";

/* ------------------------------- icons ---------------------------------- */

function IconList() {
  return (
    <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <line x1="3" y1="5" x2="17" y2="5" /><line x1="3" y1="10" x2="17" y2="10" /><line x1="3" y1="15" x2="17" y2="15" />
    </svg>
  );
}
function IconGrid() {
  return (
    <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <rect x="3" y="3" width="6" height="6" /><rect x="11" y="3" width="6" height="6" />
      <rect x="3" y="11" width="6" height="6" /><rect x="11" y="11" width="6" height="6" />
    </svg>
  );
}
function IconPerson() {
  return (
    <svg viewBox="0 0 20 20" width="17" height="17" fill="currentColor" aria-hidden>
      <circle cx="10" cy="6.2" r="3.4" />
      <path d="M10 11c-3.6 0-6.2 2.2-6.2 5.1 0 .5.4.9.9.9h10.6c.5 0 .9-.4.9-.9C16.2 13.2 13.6 11 10 11z" />
    </svg>
  );
}

/* ---- quiet fallback for essays/pages without visual media ---------------- */

function projectInitials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "JM";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

function Placeholder({ title }: { title: string }) {
  return <div className="arch-ph" aria-hidden><span>{projectInitials(title)}</span></div>;
}

function Thumb({ p }: { p: Project }) {
  const src = p.thumbnail || p.cover_image;
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  if (src && !failed && isVideoUrl(src)) {
    return (
      <video
        src={src}
        className="arch-thumb-img"
        muted
        playsInline
        preload="metadata"
        aria-hidden
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          if (!Number.isFinite(video.duration) || video.duration <= 0) return;
          // Pick a stable frame per project (10–75% in) so this never flashes a
          // different image on re-render and is less likely to land on black.
          let hash = 0;
          for (const char of p.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
          video.currentTime = video.duration * (0.1 + (hash % 66) / 100);
        }}
        onError={() => setFailed(true)}
      />
    );
  }
  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className="arch-thumb-img" loading="lazy" onError={() => setFailed(true)} />;
  }
  return <Placeholder title={p.title} />;
}

function isVideoUrl(src: string): boolean {
  try {
    return /\.(?:mp4|mov|m4v|webm|ogv)$/i.test(new URL(src, "https://local.invalid").pathname);
  } catch {
    return /\.(?:mp4|mov|m4v|webm|ogv)(?:[?#]|$)/i.test(src);
  }
}

/* ================================= page ================================== */

export default function ArchiveIndex({
  projects,
  roles,
  initialFilters = DEFAULT_ARCHIVE_FILTERS,
}: {
  projects: Project[];
  roles: Role[];
  initialFilters?: ArchiveFilters;
}) {
  const [view, setView] = useState<View>("list");
  const [f, setF] = useState<ArchiveFilters>(() => ({ ...initialFilters }));
  const facetOptions = useMemo(() => buildFacetOptions(projects), [projects]);

  function commitFilters(next: ArchiveFilters) {
    setF(next);
    window.history.replaceState(
      window.history.state,
      "",
      archiveFilterPath(next, facetOptions)
    );
  }

  function toggle(key: FacetKey, val: string) {
    const removing = f[key] === val;
    const next = { ...f, [key]: removing ? null : val };
    if (key === "disc") next.fmt = null; // format is scoped to the discipline

    // The bare homepage is Featured-first. Choosing the first actual facet
    // switches to that complete slice; Featured can then be explicitly added.
    if (!removing && f.featured && !hasFacetFilter(f)) next.featured = false;

    commitFilters(next);
    setView((v) => (v === "roles" ? "list" : v)); // filtering implies the archive
  }
  const toggleFeatured = () => {
    commitFilters({ ...f, featured: !f.featured });
    setView((v) => (v === "roles" ? "list" : v));
  };
  const clearAll = () => {
    commitFilters({ ...EMPTY_ARCHIVE_FILTERS });
  };
  const clearOne = (key: FacetKey) => {
    commitFilters({ ...f, [key]: null, ...(key === "disc" ? { fmt: null } : {}) });
  };

  const rows = useMemo(
    () =>
      projects.filter(
        (p) =>
          (!f.featured || p.featured) &&
          (!f.disc || p.disciplines.includes(f.disc)) &&
          (!f.fmt || p.formats.includes(f.fmt)) &&
          (!f.role || p.roles.includes(f.role)) &&
          (!f.collab || p.collaborators.includes(f.collab))
      ),
    [projects, f]
  );

  const formats = useMemo(() => {
    const scope = projects.filter((p) => !f.disc || p.disciplines.includes(f.disc));
    return [...new Set(scope.flatMap((p) => p.formats))];
  }, [projects, f.disc]);

  const activePairs = ([["disc", f.disc], ["fmt", f.fmt], ["role", f.role], ["collab", f.collab]] as const).filter(
    ([, v]) => v
  );
  const hasFilters = activePairs.length > 0 || f.featured;
  const isArchive = view !== "roles";

  return (
    <div className="arch-page">
      <style dangerouslySetInnerHTML={{ __html: ARCH_CSS }} />

      <header className="arch-head">
        <div className="arch-brand">
          <span className="arch-brand-name">Jordan Mitchell</span>
          <span className="arch-brand-sub">An Inconclusive Creative Timeline</span>
        </div>
        <nav className="arch-nav" aria-label="View">
          <button type="button" aria-pressed={view === "list"} aria-label="Index list" title="Index" onClick={() => setView("list")}><IconList /></button>
          <button type="button" aria-pressed={view === "grid"} aria-label="Contact sheet" title="Contact sheet" onClick={() => setView("grid")}><IconGrid /></button>
          <button type="button" aria-pressed={view === "roles"} aria-label="Roles" title="Roles" onClick={() => setView("roles")}><IconPerson /></button>
        </nav>
      </header>

      {isArchive && (
        <div className="arch-bar">
          <div className="arch-filters">
            <span className="arch-lbl">Discipline</span>
            {facetOptions.disc.map((d) => (
              <button key={d} type="button" className="arch-chip" aria-pressed={f.disc === d} onClick={() => toggle("disc", d)}>
                {d}
              </button>
            ))}
          </div>
          {/* Always rendered so applying a filter never shifts the layout. */}
          <div className="arch-subfilters">
            <span className={`arch-lbl${f.disc ? "" : " is-idle"}`}>Format</span>
            {f.disc &&
              formats.map((fmt) => (
                <button key={fmt} type="button" className="arch-schip" aria-pressed={f.fmt === fmt} onClick={() => toggle("fmt", fmt)}>
                  {fmt}
                </button>
              ))}
          </div>

          <div className="arch-featrow">
            <span className="arch-lbl">Featured</span>
            <button type="button" className="arch-chip" aria-pressed={f.featured} onClick={toggleFeatured}>
              <span aria-hidden>✳</span> Featured only
            </button>
          </div>

          <div className="arch-active">
            <span className="arch-cnt">{rows.length} / {projects.length} works</span>
            {f.featured && (
              <button type="button" className="arch-apill" onClick={toggleFeatured}>
                Featured <span aria-hidden>✕</span>
              </button>
            )}
            {activePairs.map(([k, v]) => (
              <button key={k} type="button" className="arch-apill" onClick={() => clearOne(k)}>
                {v} <span aria-hidden>✕</span>
              </button>
            ))}
            {hasFilters && (
              <button type="button" className="arch-clear" onClick={clearAll}>clear all</button>
            )}
          </div>
        </div>
      )}

      <div className="arch-stage">
        {view === "roles" ? (
          <RolesView roles={roles} />
        ) : rows.length === 0 ? (
          <div className="arch-empty">No works in this slice.</div>
        ) : view === "list" ? (
          <ListView rows={rows} onFilter={toggle} />
        ) : (
          <GridView rows={rows} onFilter={toggle} />
        )}
      </div>
    </div>
  );
}

/* -------------------------------- shared -------------------------------- */

function TitleLink({ p, children, className }: { p: Project; children: React.ReactNode; className?: string }) {
  const href = projectHref(p);
  if (!href) return <span className={className}>{children}</span>;
  return p.link_type === "external" ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
  ) : (
    <Link href={href} className={className}>{children}</Link>
  );
}

function FacetBtn({ k, v, secondary, onFilter }: { k: FacetKey; v: string; secondary?: boolean; onFilter: (k: FacetKey, v: string) => void }) {
  return (
    <button type="button" className={`arch-v${secondary ? " arch-2nd" : ""}`} onClick={() => onFilter(k, v)}>
      {v}
    </button>
  );
}

/* ------------------------------- list view ------------------------------- */

function ListView({ rows, onFilter }: { rows: Project[]; onFilter: (k: FacetKey, v: string) => void }) {
  return (
    <>
      <div className="arch-scroll arch-list-desktop">
        <table className="arch-idx">
        {/* Explicit columns + table-layout:fixed — widths must not re-measure
            against whatever rows a filter happens to leave behind. */}
        <colgroup>
          <col style={{ width: "86px" }} />
          <col style={{ width: "26%" }} />
          <col style={{ width: "148px" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "13%" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "15%" }} />
        </colgroup>
        <thead>
          <tr>
            <th className="arch-gap" />
            <th className="arch-wide"><span className="l">Works or Projects</span></th>
            <th className="arch-rot"><span className="l">Date</span></th>
            <th className="arch-rot"><span className="l">Discipline(s)</span></th>
            <th className="arch-rot"><span className="l">Format</span></th>
            <th className="arch-rot"><span className="l">Role(s)</span></th>
            <th className="arch-rot"><span className="l">Collaborator</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className={p.featured ? "is-featured" : undefined}>
              <td className="arch-thumb"><TitleLink p={p} className="arch-thumb-link"><Thumb p={p} /></TitleLink></td>
              <td className="arch-work">
                <TitleLink p={p} className="arch-worklink">{p.title}</TitleLink>
                {p.featured && <span className="arch-star" aria-hidden> ✳</span>}
              </td>
              <td className="arch-num">{formatTimelineDate(p.date, p.date_precision)}</td>
              <td>
                {p.disciplines.length ? p.disciplines.map((d, i) => (
                  <div key={d}>{i === 0 && <span className="arch-dot" aria-hidden />}<FacetBtn k="disc" v={d} secondary={i > 0} onFilter={onFilter} /></div>
                )) : <span className="arch-muted">—</span>}
              </td>
              <td>
                {p.formats.length ? p.formats.map((format, i) => (
                  <div key={format}>{i === 0 && <span className="arch-dot" aria-hidden />}<FacetBtn k="fmt" v={format} secondary={i > 0} onFilter={onFilter} /></div>
                )) : <span className="arch-muted">—</span>}
              </td>
              <td>
                {p.roles.length ? p.roles.map((r, i) => (
                  <span key={r}>{i > 0 && ", "}<FacetBtn k="role" v={r} secondary={i > 0} onFilter={onFilter} /></span>
                )) : <span className="arch-muted">—</span>}
              </td>
              <td className="arch-collab">
                {p.collaborators.length ? (
                  <>
                    <FacetBtn k="collab" v={p.collaborators[0]} onFilter={onFilter} />
                    {p.collaborators.length > 1 && <span className="arch-muted"> +{p.collaborators.length - 1}</span>}
                  </>
                ) : <span className="arch-muted">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
        </table>
      </div>

      <div className="arch-mobile-list" aria-label="Projects">
        {rows.map((p) => (
          <article key={p.id} className={`arch-mobile-row${p.featured ? " is-featured" : ""}`}>
            <TitleLink p={p} className="arch-mobile-thumb"><Thumb p={p} /></TitleLink>
            <div className="arch-mobile-copy">
              <div className="arch-mobile-meta">
                <span>{formatTimelineDate(p.date, p.date_precision)}</span>
                {p.disciplines[0] && (
                  <button type="button" onClick={() => onFilter("disc", p.disciplines[0])}>{p.disciplines[0]}</button>
                )}
              </div>
              <TitleLink p={p} className="arch-mobile-title">{p.title}</TitleLink>
              {p.featured && <span className="arch-mobile-star" aria-label="Featured">✳</span>}
              <div className="arch-mobile-detail">
                {p.roles[0] && <button type="button" onClick={() => onFilter("role", p.roles[0])}>{p.roles[0]}</button>}
                {p.roles[0] && p.collaborators[0] && <span> / </span>}
                {p.collaborators[0] && <button type="button" onClick={() => onFilter("collab", p.collaborators[0])}>{p.collaborators[0]}</button>}
                {p.format && <span> · {p.format}</span>}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

/* ------------------------------- grid view ------------------------------- */

function GridView({ rows, onFilter }: { rows: Project[]; onFilter: (k: FacetKey, v: string) => void }) {
  return (
    <div className="arch-sheet">
      {rows.map((p) => {
        const href = projectHref(p);
        return (
          <div key={p.id} className={`arch-cell${p.featured ? " is-featured" : ""}`}>
            <div className="arch-cell-media"><Thumb p={p} /></div>
            <div className="arch-grad" aria-hidden />
            {href && <TitleLink p={p} className="arch-cell-link"><span className="arch-sr">{p.title}</span></TitleLink>}
            {p.disciplines[0] && (
              <button type="button" className="arch-dtag" onClick={() => onFilter("disc", p.disciplines[0])}>{p.disciplines[0]}</button>
            )}
            <div className="arch-info">
              {p.featured && <span className="arch-fstar" aria-hidden>✳</span>}
              <span className="arch-cn">{formatTimelineDate(p.date, p.date_precision)}</span>
              <div className="arch-ct">{p.title}</div>
              <div className="arch-cd">
                {p.roles[0] && <button type="button" className="arch-cx" onClick={() => onFilter("role", p.roles[0])}>{p.roles[0]}</button>}
                {p.roles[0] && p.collaborators[0] && " — "}
                {p.collaborators[0] && <button type="button" className="arch-cx" onClick={() => onFilter("collab", p.collaborators[0])}>{p.collaborators[0]}</button>}
                {p.format && ` · ${p.format}`}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------- roles view ------------------------------ */

function RolesView({ roles }: { roles: Role[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (roles.length === 0) return <div className="arch-empty">No roles yet.</div>;

  return (
    <>
      <div className="arch-scroll arch-roles-desktop">
        <table className="arch-idx arch-roles">
        <colgroup>
          <col style={{ width: "46px" }} />
          <col style={{ width: "34%" }} />
          <col style={{ width: "96px" }} />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th className="arch-gap" />
            <th className="arch-wide"><span className="l">Organization</span></th>
            <th className="arch-rot"><span className="l">Years</span></th>
            <th className="arch-wide"><span className="l">Role</span></th>
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => {
            const open = openId === r.id;
            const hasDetails = Boolean(r.details && r.details.trim());
            return (
              <tr key={r.id} className={open ? "is-open" : undefined}>
                <td className="arch-rolemark">
                  {hasDetails ? (
                    <button
                      type="button"
                      className="arch-expand"
                      aria-expanded={open}
                      aria-label={open ? `Collapse ${r.org}` : `Expand ${r.org}`}
                      onClick={() => setOpenId(open ? null : r.id)}
                    >
                      {open ? "−" : "+"}
                    </button>
                  ) : (
                    <span className="arch-muted" aria-hidden>·</span>
                  )}
                </td>
                <td className="arch-work" colSpan={hasDetails && open ? 1 : 1}>
                  {hasDetails ? (
                    <button type="button" className="arch-worklink arch-orgbtn" onClick={() => setOpenId(open ? null : r.id)}>
                      {r.org}
                    </button>
                  ) : (
                    r.org
                  )}
                  {open && r.details && (
                    <div className="arch-details"><Markdown>{r.details}</Markdown></div>
                  )}
                </td>
                <td className="arch-num">{formatRolePeriod(r)}</td>
                <td className="arch-rolecell">{r.role || <span className="arch-muted">—</span>}</td>
              </tr>
            );
          })}
        </tbody>
        </table>
      </div>

      <div className="arch-mobile-roles" aria-label="Roles">
        {roles.map((r) => {
          const open = openId === r.id;
          const hasDetails = Boolean(r.details && r.details.trim());
          return (
            <article key={r.id} className={`arch-mobile-role${open ? " is-open" : ""}`}>
              <button
                type="button"
                className="arch-mobile-rolehead"
                aria-expanded={hasDetails ? open : undefined}
                onClick={() => hasDetails && setOpenId(open ? null : r.id)}
              >
                <span className="arch-mobile-roleyears">{formatRolePeriod(r)}</span>
                <strong>{r.org}</strong>
                <span>{r.role || "—"}</span>
                {hasDetails && <b aria-hidden>{open ? "−" : "+"}</b>}
              </button>
              {open && r.details && <div className="arch-mobile-roledetails"><Markdown>{r.details}</Markdown></div>}
            </article>
          );
        })}
      </div>
    </>
  );
}

/* --------------------------------- styles --------------------------------- */

const ARCH_CSS = `
.arch-page{
  --maroon:#4f141d; --ink:#f2e7d9; --muted:rgba(242,231,217,.62); --line:rgba(242,231,217,.24);
  --accent:#c3e435; --accent-ink:#25340a; --star:#c3e435;
  --featured-bg:#f2e7d9; --featured-ink:#4f141d; --featured-star:#b9858d;
  --mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
  position:relative;min-height:100vh;background:var(--maroon);color:var(--ink);
  padding:clamp(18px,3vw,34px) clamp(16px,3.4vw,44px) 90px;
  /* One face across the whole archive: the ledger typewriter. */
  font-family:var(--mono);
}
.arch-page button{font-family:inherit;cursor:pointer}
.arch-page :focus-visible{outline:2px solid var(--accent);outline-offset:2px}

/* header */
.arch-head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:clamp(20px,3vw,36px)}
.arch-brand{position:relative;line-height:1.5;color:var(--ink)}
.arch-brand-name{display:block;font-size:14px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}
.arch-brand-sub{display:block;font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;opacity:.6}
.arch-nav{display:inline-flex;border:1px solid var(--line);border-radius:100px;overflow:hidden;flex:none}
.arch-nav button{display:inline-flex;align-items:center;justify-content:center;width:42px;height:34px;
  background:none;border:none;color:var(--muted);transition:background .16s,color .16s}
.arch-nav button + button{border-left:1px solid var(--line)}
.arch-nav button:hover{color:var(--ink)}
.arch-nav button[aria-pressed="true"]{background:var(--ink);color:var(--maroon)}

/* filter bar — every row keeps its height whether or not it holds chips, so
   applying a filter never shifts the layout underneath it. */
.arch-bar{border-top:1px solid var(--line);padding-top:16px;margin-bottom:22px}
.arch-filters,.arch-subfilters,.arch-featrow,.arch-active{display:flex;flex-wrap:wrap;gap:8px;align-items:center;min-height:30px}
.arch-subfilters,.arch-featrow{margin-top:8px}
.arch-active{margin-top:10px;min-height:26px}
.arch-lbl{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:var(--muted);margin-right:4px;
  width:74px;flex:none;transition:opacity .16s}
.arch-lbl.is-idle{opacity:.4}
.arch-chip{font-size:11px;letter-spacing:.09em;text-transform:uppercase;background:transparent;
  color:var(--muted);border:1px solid var(--line);padding:5px 13px;border-radius:100px;transition:all .16s}
.arch-chip:hover{color:var(--ink);border-color:var(--ink)}
.arch-chip[aria-pressed="true"]{background:var(--ink);border-color:var(--ink);color:var(--maroon);font-weight:700}
.arch-schip{font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;background:transparent;
  color:var(--muted);border:1px dashed var(--line);padding:4px 11px;border-radius:100px;transition:all .16s}
.arch-schip:hover{color:var(--ink);border-color:var(--ink)}
.arch-schip[aria-pressed="true"]{background:var(--ink);border-style:solid;border-color:var(--ink);color:var(--maroon);font-weight:700}
.arch-cnt{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);
  width:74px;flex:none;font-variant-numeric:tabular-nums}
.arch-apill{font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;background:var(--ink);
  color:var(--maroon);border:none;padding:5px 11px;border-radius:100px;display:inline-flex;gap:7px;align-items:center;font-weight:700}
.arch-clear{font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);background:none;border:none;
  text-decoration:underline;text-underline-offset:4px}
.arch-clear:hover{color:var(--ink)}

.arch-stage{margin-top:4px}
.arch-empty{padding:52px 4px;color:var(--muted);font-size:12px;letter-spacing:.12em;text-transform:uppercase}
.arch-scroll{overflow-x:auto}
.arch-ph{display:flex;width:100%;height:100%;align-items:center;justify-content:center;background:var(--maroon);color:var(--ink)}
.arch-ph span{font-family:var(--font-hand),"Bradley Hand","Segoe Script",cursive;font-size:clamp(27px,4.2vw,56px);
  font-weight:400;letter-spacing:.03em;line-height:1;transform:rotate(-3deg);opacity:.92}
.arch-thumb-img{display:block;width:100%;height:100%;object-fit:cover}
.arch-mobile-list,.arch-mobile-roles{display:none}

/* ledger — the typewriter face lives only here */
.arch-idx{width:100%;min-width:880px;border-collapse:collapse;table-layout:fixed;font-size:12px;color:var(--ink)}
.arch-idx td{overflow-wrap:anywhere}
.arch-idx th,.arch-idx td{border:1px solid var(--line);vertical-align:top;padding:10px}
.arch-idx thead th{vertical-align:bottom;font-weight:700;text-align:left}
.arch-idx thead th.arch-rot{height:150px;width:64px;padding:8px 4px;text-align:center}
.arch-idx thead th.arch-rot .l{writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;display:inline-block;
  font-size:10px;letter-spacing:.14em;text-transform:uppercase}
.arch-idx thead th.arch-wide .l{font-size:10px;letter-spacing:.14em;text-transform:uppercase}
.arch-idx thead th.arch-gap{width:74px;border-top-color:transparent;border-left-color:transparent}
.arch-idx tbody tr{height:76px}
.arch-idx td.arch-thumb{position:relative;width:86px;height:76px;padding:0;overflow:hidden}
.arch-thumb-link{position:absolute;inset:0;display:block;overflow:hidden}
.arch-idx td.arch-work{width:26%;font-weight:700;letter-spacing:.02em;text-transform:uppercase;line-height:1.35}
.arch-worklink{color:inherit;text-decoration:none;background:none;border:none;padding:0;font:inherit;text-align:left}
.arch-worklink:hover{text-decoration:underline;text-underline-offset:3px}
.arch-idx tbody tr.is-featured td:not(.arch-thumb){background:var(--featured-bg);color:var(--featured-ink);
  border-color:rgba(79,20,29,.28)}
.arch-idx tbody tr.is-featured td.arch-work{position:relative;overflow:hidden}
.arch-idx tbody tr.is-featured .arch-worklink{position:relative;z-index:1;display:inline-block;max-width:calc(100% - 58px)}
.arch-idx tbody tr.is-featured .arch-muted{opacity:.48}
.arch-star{position:absolute;z-index:0;right:-10px;top:50%;transform:translateY(-46%);pointer-events:none;
  color:var(--featured-star);font-size:106px;font-weight:400;line-height:1}
.arch-num{white-space:normal;overflow:hidden;overflow-wrap:normal;word-break:normal;line-height:1.35;font-variant-numeric:tabular-nums}
.arch-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:currentColor;margin:0 6px 1px 0;vertical-align:middle}
.arch-v{background:none;border:none;color:inherit;padding:0;font:inherit;text-align:left}
.arch-v:hover{text-decoration:underline;text-underline-offset:2px}
.arch-2nd{opacity:.5}
.arch-muted{opacity:.5}

/* roles ledger */
.arch-roles td.arch-work{width:32%;text-transform:none;font-size:13px}
.arch-rolemark{width:44px;text-align:center}
.arch-expand{background:none;border:none;color:var(--muted);font:inherit;font-size:15px;line-height:1;padding:2px 6px}
.arch-expand:hover{color:var(--ink)}
.arch-roles tr.is-open{background:rgba(242,231,217,.05)}
.arch-rolecell{font-size:12px}
.arch-details{margin-top:12px;padding-top:12px;border-top:1px solid var(--line);
  font-size:12px;line-height:1.75;text-transform:none;font-weight:400;letter-spacing:.01em;color:var(--ink);opacity:.9}
.arch-details ul{list-style:disc;padding-left:1.2rem;margin:0}
.arch-details li{margin:.3rem 0}
.arch-details p{margin:0 0 .7rem}
.arch-details a{text-decoration:underline;text-underline-offset:3px}

/* contact sheet */
.arch-sheet{display:grid;grid-template-columns:repeat(auto-fill,minmax(198px,1fr));gap:2px;background:var(--line);
  border:1px solid var(--line)}
.arch-cell{background:var(--maroon);position:relative;aspect-ratio:4/5;overflow:hidden}
.arch-cell-media{position:absolute;inset:0}
.arch-cell-media canvas,.arch-cell-media img,.arch-cell-media video{transition:transform .5s ease}
.arch-cell:hover .arch-cell-media canvas,.arch-cell:hover .arch-cell-media img,.arch-cell:hover .arch-cell-media video{transform:scale(1.05)}
.arch-grad{position:absolute;inset:0;background:linear-gradient(to top,rgba(20,6,8,.92) 0%,rgba(20,6,8,.3) 42%,transparent 66%)}
.arch-cell-link{position:absolute;inset:0;z-index:1}
.arch-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
.arch-info{position:absolute;left:0;right:0;bottom:0;padding:13px 14px;color:#f5ece2;z-index:2;pointer-events:none}
.arch-cn{font-family:var(--mono);font-size:9px;letter-spacing:.13em;text-transform:uppercase;opacity:.72;display:block;
  margin-bottom:5px;font-variant-numeric:tabular-nums}
.arch-ct{font-size:12.5px;font-weight:700;line-height:1.3;letter-spacing:.04em;text-transform:uppercase;color:#f7efe6}
.arch-cd{font-family:var(--mono);font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;opacity:0;transform:translateY(6px);
  transition:opacity .25s,transform .25s;margin-top:7px;color:#f5ece2}
.arch-cell:hover .arch-cd{opacity:.9;transform:none}
.arch-cx{pointer-events:auto;background:none;border:none;color:inherit;font:inherit;padding:0;text-decoration:underline;text-underline-offset:2px}
.arch-dtag{position:absolute;top:10px;left:11px;z-index:2;font-family:var(--mono);font-size:8.5px;letter-spacing:.11em;
  text-transform:uppercase;color:#f5ece2;background:rgba(20,6,8,.55);padding:4px 8px;border-radius:3px;border:1px solid transparent}
.arch-dtag:hover{border-color:rgba(245,236,226,.5)}
.arch-cell.is-featured .arch-info{background:var(--featured-bg);color:var(--featured-ink);overflow:hidden}
.arch-cell.is-featured .arch-info > :not(.arch-fstar){position:relative;z-index:1}
.arch-cell.is-featured .arch-cn,.arch-cell.is-featured .arch-ct,.arch-cell.is-featured .arch-cd{color:var(--featured-ink)}
.arch-fstar{position:absolute;z-index:0;right:-13px;top:50%;transform:translateY(-44%);pointer-events:none;
  color:var(--featured-star);font-size:112px;font-weight:400;line-height:1;text-shadow:none}
@media (max-width:720px){
  .arch-page{padding:18px 14px 64px}
  .arch-head{align-items:center;margin-bottom:20px}
  .arch-brand-name{font-size:12px;letter-spacing:.16em}
  .arch-brand-sub{font-size:9px;letter-spacing:.17em}
  .arch-nav button{width:38px;height:32px}
  .arch-bar{padding-top:13px;margin-bottom:16px}
  .arch-filters,.arch-subfilters,.arch-featrow,.arch-active{gap:6px;min-height:0}
  .arch-subfilters,.arch-featrow{margin-top:10px}
  .arch-lbl{width:100%;margin:0 0 2px;font-size:9px}
  .arch-lbl.is-idle{display:none}
  .arch-chip{font-size:9.5px;padding:5px 9px}
  .arch-schip{font-size:9px;padding:4px 8px}
  .arch-cnt{width:auto;margin-right:5px;font-size:9px}
  .arch-apill,.arch-clear{font-size:9px}
  .arch-list-desktop,.arch-roles-desktop{display:none}
  .arch-mobile-list,.arch-mobile-roles{display:block;border-top:1px solid var(--line)}
  .arch-mobile-row{display:grid;grid-template-columns:94px minmax(0,1fr);min-height:112px;border-bottom:1px solid var(--line)}
  .arch-mobile-thumb{display:block;position:relative;min-height:112px;overflow:hidden;border-right:1px solid var(--line)}
  .arch-mobile-thumb .arch-thumb-img,.arch-mobile-thumb .arch-ph{position:absolute;inset:0}
  .arch-mobile-copy{position:relative;min-width:0;padding:11px 12px 12px}
  .arch-mobile-row.is-featured .arch-mobile-copy{background:var(--featured-bg);color:var(--featured-ink);overflow:hidden}
  .arch-mobile-row.is-featured .arch-mobile-meta,.arch-mobile-row.is-featured .arch-mobile-title,
  .arch-mobile-row.is-featured .arch-mobile-detail{position:relative;z-index:1}
  .arch-mobile-row.is-featured .arch-mobile-meta,.arch-mobile-row.is-featured .arch-mobile-detail{color:rgba(79,20,29,.64)}
  .arch-mobile-row.is-featured .arch-mobile-title{color:var(--featured-ink)}
  .arch-mobile-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;color:var(--muted);
    font-size:8.5px;letter-spacing:.11em;text-transform:uppercase;font-variant-numeric:tabular-nums}
  .arch-mobile-meta button,.arch-mobile-detail button{background:none;border:0;color:inherit;padding:0;font:inherit;text-align:left}
  .arch-mobile-title{display:inline;color:var(--ink);font-size:13px;font-weight:700;line-height:1.3;letter-spacing:.035em;
    text-decoration:none;text-transform:uppercase}
  .arch-mobile-star{position:absolute;z-index:0;right:-15px;top:50%;transform:translateY(-46%);pointer-events:none;
    color:var(--featured-star);font-size:146px;font-weight:400;line-height:1}
  .arch-mobile-detail{margin-top:12px;color:var(--muted);font-size:8.5px;line-height:1.5;letter-spacing:.065em;text-transform:uppercase}
  .arch-mobile-role{border-bottom:1px solid var(--line)}
  .arch-mobile-rolehead{display:grid;width:100%;grid-template-columns:58px minmax(0,1fr) auto;gap:5px 10px;align-items:start;
    padding:14px 3px;background:none;border:0;color:var(--ink);font-size:10px;line-height:1.35;text-align:left}
  .arch-mobile-rolehead strong{font-size:12px;letter-spacing:.03em;text-transform:uppercase}
  .arch-mobile-rolehead > span:nth-of-type(2){grid-column:2 / 4;color:var(--muted)}
  .arch-mobile-rolehead b{grid-column:3;grid-row:1;font-size:15px;font-weight:400;color:var(--muted)}
  .arch-mobile-roleyears{font-variant-numeric:tabular-nums;color:var(--muted)}
  .arch-mobile-roledetails{padding:0 12px 16px 71px;color:var(--ink);font-size:10.5px;line-height:1.7}
  .arch-mobile-roledetails ul{list-style:disc;padding-left:1.1rem}
  .arch-sheet{grid-template-columns:repeat(2,minmax(0,1fr))}
  .arch-cell{aspect-ratio:3/4}
  .arch-info{padding:10px}
  .arch-ct{font-size:10.5px}
  .arch-cd{display:none}
  .arch-dtag{top:7px;left:7px;max-width:calc(100% - 28px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:7px;padding:3px 5px}
  .arch-fstar{right:-10px;font-size:92px}
}
@media (max-width:360px){
  .arch-mobile-row{grid-template-columns:82px minmax(0,1fr)}
  .arch-mobile-thumb{min-height:106px}
  .arch-mobile-copy{padding-left:10px;padding-right:8px}
}
@media (prefers-reduced-motion:reduce){.arch-page *{transition:none!important}}
`;
