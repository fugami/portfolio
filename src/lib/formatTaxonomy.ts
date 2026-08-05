import type { Project } from "./types";

export type FormatsByDiscipline = Record<string, string[]>;

export function projectHasScopedFormat(
  project: Pick<Project, "disciplines" | "format">,
  discipline: string,
  format: string
): boolean {
  return project.disciplines[0] === discipline && project.format === format;
}

/** Build the editable format vocabulary from the archive's actual records. */
export function buildFormatsByDiscipline(projects: Project[]): FormatsByDiscipline {
  const result: FormatsByDiscipline = {};
  for (const project of projects) {
    const discipline = project.disciplines[0];
    if (!discipline || !project.format) continue;
    const formats = result[discipline] ?? (result[discipline] = []);
    if (!formats.includes(project.format)) formats.push(project.format);
  }
  for (const formats of Object.values(result)) formats.sort();
  return result;
}
