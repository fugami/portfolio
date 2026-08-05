// Shared data model. These shapes map 1:1 to the Supabase tables defined in
// supabase/schema.sql, and to the local data/store.json fallback used until
// Supabase is configured.
//
// v2 archive model (Figures-of-Speech-style index):
//   - disciplines / roles / collaborators are MULTI-VALUE. Sorting & filtering
//     match on ANY value; the PRIMARY value (index 0) drives display.
//   - `format` is an optional medium sub-tag under the primary discipline.
//   - `thumbnail` is auto-derived from the asset (screenshot pipeline); it can be
//     overridden by hand. `cover_image` remains the hero for /projects/[slug].

export type LinkType = "external" | "page";

export type Project = {
  id: string;
  /** ISO date (yyyy-mm-dd). Rendered as YY.MM.DD in the timeline. */
  date: string;
  title: string;
  /**
   * Disciplines this work belongs to. `disciplines[0]` is the PRIMARY —
   * what shows in the index row and how it's grouped. Filtering matches any.
   * e.g. ["Fashion", "Film & Video"].
   */
  disciplines: string[];
  /** Optional medium sub-tag under the primary discipline, e.g. "Documentary". */
  format: string | null;
  /**
   * Jordan's credits. `roles[0]` is the LEAD credit shown in the index; the rest
   * are still filterable. e.g. ["Director", "Producer"].
   */
  roles: string[];
  /**
   * Blurred client/collaborator field (who it's for + who made it).
   * `collaborators[0]` is the PRIMARY shown right of the "//". e.g. ["HF0"].
   */
  collaborators: string[];
  /** Featured rows get the asterisk + hand-drawn box. */
  featured: boolean;
  /** "external" hyperlinks out; "page" opens /projects/[slug]. */
  link_type: LinkType;
  external_url?: string | null;
  /** Required when link_type === "page". */
  slug?: string | null;
  /**
   * Index thumbnail — auto-pulled from the first project-page image/video or
   * from external_url, with an optional manual override. Falls back to
   * cover_image, then to a procedural placeholder in the UI.
   */
  thumbnail?: string | null;
  /** Hero image for the project page (link_type === "page"). */
  cover_image?: string | null;
  /** Freeform Markdown body for the project page. */
  content?: string | null;
  /** Hidden from the public site when false. */
  published: boolean;
};

export type Role = {
  id: string;
  start_year: number;
  /** null => "present" (renders as "2026-"). */
  end_year: number | null;
  /** Center column, e.g. "HF0". */
  org: string;
  /** Right column, e.g. "Founding Team, Creative Director". */
  role: string;
  /** Markdown shown when the row is expanded. */
  details?: string | null;
};

export type Store = {
  projects: Project[];
  roles: Role[];
};
