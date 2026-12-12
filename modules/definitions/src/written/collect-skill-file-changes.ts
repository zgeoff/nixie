export interface SkillFileChange {
  readonly path: string;

  // null when the file is absent from that version
  readonly before: string | null;
  readonly after: string | null;
}

// The files that differ between 2 versions of a skill, in path order. A null version holds no files.
export function collectSkillFileChanges(
  before: ReadonlyMap<string, string> | null,
  after: ReadonlyMap<string, string>,
): readonly SkillFileChange[] {
  const paths = new Set([...(before?.keys() ?? []), ...after.keys()]);

  return [...paths]
    .toSorted((left, right) => left.localeCompare(right))
    .map((path) => ({ path, before: before?.get(path) ?? null, after: after.get(path) ?? null }))
    .filter((change) => change.before !== change.after);
}
