import type { SkillFile } from './types.ts';

export interface FileChange {
  readonly path: string;

  // empty for a file that the change added
  readonly before: string;

  // empty for a file that the change removed
  readonly after: string;
}

// The files that differ between two versions, by path, with SKILL.md first.
export function collectFileChanges(
  before: readonly SkillFile[],
  after: readonly SkillFile[],
): readonly FileChange[] {
  const old = new Map(before.map((file) => [file.path, file.text]));
  const next = new Map(after.map((file) => [file.path, file.text]));

  const paths = [...new Set([...old.keys(), ...next.keys()])].toSorted((left, right) => {
    if (left === 'SKILL.md' || right === 'SKILL.md') {
      return left === 'SKILL.md' ? -1 : 1;
    }

    return left < right ? -1 : 1;
  });

  return paths
    .filter((path) => old.get(path) !== next.get(path))
    .map((path) => ({ path, before: old.get(path) ?? '', after: next.get(path) ?? '' }));
}
