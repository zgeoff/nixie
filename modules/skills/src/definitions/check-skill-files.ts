import { findHiddenCharacter } from '@heynixie/text-edit';

// The path checks of a skill the assistant wrote, before the folder checks: every path a plain
// relative path inside the folder, with no part that starts with a dot, and no two paths that one
// disk would hold as one file.
export function checkSkillFiles(paths: readonly string[]): readonly string[] {
  const folded = paths.map((path) => path.toLowerCase());
  const folders = collectFolders(folded);

  const seen = new Set<string>();

  return paths.flatMap((path, index) => {
    const name = folded[index] ?? '';
    const problem = findPathProblem(path) ?? findCollision(name, seen, folders);

    seen.add(name);

    return problem === null ? [] : [`${path}: ${problem}`];
  });
}

// The paths that another path uses as a folder. Sorted, the paths inside a folder come right after it,
// so a skill of many files needs no check of each path against every other.
function collectFolders(folded: readonly string[]): ReadonlySet<string> {
  const keys = [...new Set(folded)].map((path) => `${path}/`).toSorted();
  const used = keys.filter((key, index) => keys[index + 1]?.startsWith(key) === true);

  return new Set(used.map((key) => key.slice(0, -1)));
}

function findPathProblem(path: string): string | null {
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

  // An object of files by path drops this key, so the file would be lost without a word.
  if (path === '__proto__') {
    return 'choose another name, because nixie cannot keep a file of this one';
  }

  const hidden = findHiddenCharacter(path);

  if (hidden !== null) {
    return `the path holds ${hidden.codePoint}, a hidden or bidirectional control character`;
  }

  return null;
}

// A disk that ignores case holds SKILL.md and skill.md as one file, and no filesystem lets a path
// be both a file and a folder.
function findCollision(
  folded: string,
  seen: ReadonlySet<string>,
  folders: ReadonlySet<string>,
): string | null {
  if (seen.has(folded)) {
    return 'the path names a file that an earlier path names';
  }

  return folders.has(folded) ? 'the path names a file that another path uses as a folder' : null;
}
