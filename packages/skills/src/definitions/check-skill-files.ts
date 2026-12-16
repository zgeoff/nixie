import { findHiddenCharacter } from './find-hidden-character.ts';

// The path checks v1 made of a skill the assistant wrote, before the folder checks: every path a
// plain relative path inside the folder, with no part that starts with a dot, and no two paths
// that one disk would hold as one file.
export function checkSkillFiles(paths: readonly string[]): readonly string[] {
  return paths.flatMap((path, index) => {
    const problem = findPathProblem(paths, index);

    return problem === null ? [] : [`${path}: ${problem}`];
  });
}

function findPathProblem(paths: readonly string[], index: number): string | null {
  const path = paths[index] ?? '';
  const parts = path.split('/');

  if (path === '' || path.startsWith('/') || parts.includes('..')) {
    return "the path is outside the skill's folder";
  }

  if (parts.some((part) => part === '' || part === '.') || path.includes('\\')) {
    return 'write the path in its plain form, with no ./, // or final /';
  }

  if (parts.some((part) => part.startsWith('.'))) {
    return 'a path with a part that starts with a dot is never read';
  }

  const hidden = findHiddenCharacter(path);

  if (hidden !== null) {
    return `the path holds ${hidden.codePoint}, a hidden or bidirectional control character`;
  }

  return findCollision(paths, index);
}

// A disk that ignores case holds SKILL.md and skill.md as one file, and no filesystem lets a path
// be both a file and a folder.
function findCollision(paths: readonly string[], index: number): string | null {
  const folded = (paths[index] ?? '').toLowerCase();

  if (paths.slice(0, index).some((other) => other.toLowerCase() === folded)) {
    return 'the path names a file that an earlier path names';
  }

  return paths.some((other) => other.toLowerCase().startsWith(`${folded}/`))
    ? 'the path names a file that another path uses as a folder'
    : null;
}
