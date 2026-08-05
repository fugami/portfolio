import type { Project } from "./types";

export type FormatsByDiscipline = Record<string, string[]>;
export type TaxonomyFacet = "discipline" | "format" | "role" | "collaborator";
export type TaxonomyOptions = {
  disciplines: string[];
  formatsByDiscipline: FormatsByDiscipline;
  roles: string[];
  collaborators: string[];
};

function sortedUnique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
}

export function projectHasScopedFormat(
  project: Pick<Project, "disciplines" | "formats">,
  discipline: string,
  format: string
): boolean {
  return project.disciplines[0] === discipline && project.formats.includes(format);
}

/** Build the editable format vocabulary from the archive's actual records. */
export function buildFormatsByDiscipline(projects: Project[]): FormatsByDiscipline {
  const result: FormatsByDiscipline = {};
  for (const project of projects) {
    const discipline = project.disciplines[0];
    if (!discipline || project.formats.length === 0) continue;
    const formats = result[discipline] ?? (result[discipline] = []);
    for (const format of project.formats) {
      if (!formats.includes(format)) formats.push(format);
    }
  }
  for (const formats of Object.values(result)) formats.sort();
  return result;
}

/** Saved projects are the durable vocabulary for every growable admin facet. */
export function buildTaxonomyOptions(projects: Project[]): TaxonomyOptions {
  return {
    disciplines: sortedUnique(projects.flatMap((project) => project.disciplines)),
    formatsByDiscipline: buildFormatsByDiscipline(projects),
    roles: sortedUnique(projects.flatMap((project) => project.roles)),
    collaborators: sortedUnique(projects.flatMap((project) => project.collaborators)),
  };
}
