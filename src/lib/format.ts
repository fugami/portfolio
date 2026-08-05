import type { DatePrecision, Role } from "./types";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Render a stored ISO date at the precision that is actually known. */
export function formatTimelineDate(iso: string, precision: DatePrecision = "day"): string {
  const [y, m, d] = iso.split("-");
  if (!y) return iso;
  if (precision === "year") return y;
  if (!m) return iso;
  const month = Number(m);
  if (!Number.isInteger(month) || month < 1 || month > 12) return iso;
  if (precision === "month") return `${MONTHS[month - 1]} ${y}`;
  if (!d) return iso;
  const day = Number(d);
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return iso;
  }
  return `${MONTHS[month - 1]} ${day}, ${y}`;
}

/** "2026-" for an open-ended role, otherwise "2023-2026". */
export function formatRolePeriod(role: Role): string {
  return role.end_year == null
    ? `${role.start_year}-`
    : `${role.start_year}-${role.end_year}`;
}

/** Ensure an external URL has a scheme, so the browser treats it as an absolute
 *  link and not a path on this site. "youtube.com" → "https://youtube.com".
 *  Leaves existing schemes (http:, https:, mailto:, tel:) untouched. */
export function normalizeExternalUrl(url: string): string {
  const t = url.trim();
  if (!t) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t; // already has a scheme
  if (t.startsWith("//")) return `https:${t}`; // protocol-relative
  return `https://${t}`;
}

/** Where a project row should navigate. */
export function projectHref(p: {
  link_type: "external" | "page";
  external_url?: string | null;
  slug?: string | null;
}): string | null {
  if (p.link_type === "external") {
    return p.external_url ? normalizeExternalUrl(p.external_url) : null;
  }
  if (p.link_type === "page" && p.slug) return `/projects/${p.slug}`;
  return null;
}
