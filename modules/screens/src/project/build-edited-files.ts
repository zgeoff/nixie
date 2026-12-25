import { isValidPath } from './is-valid-path.ts';

// One step of an edit, once each file it puts has its bytes.
export type FileStep<File extends { readonly path: string }> =
  | { readonly put: File }
  | { readonly move: { readonly path: string; readonly to: string } }
  | { readonly remove: { readonly path: string } };

export type PathRefusal =
  | { readonly kind: 'invalid-path'; readonly path: string }

  // a step on a path where no file is
  | { readonly kind: 'no-file'; readonly path: string }

  // by a file, or by a folder of the same name
  | { readonly kind: 'path-taken'; readonly path: string };

export type EditedFiles<File> =
  | { readonly kind: 'edited'; readonly files: readonly File[] }
  | { readonly kind: 'refused'; readonly refusal: PathRefusal };

// Applies every step in order, or none, and lists the files by their path.
export function buildEditedFiles<File extends { readonly path: string }>(
  initial: readonly File[],
  steps: readonly FileStep<File>[],
): EditedFiles<File> {
  let files: ReadonlyMap<string, File> = new Map(initial.map((file) => [file.path, file]));

  for (const step of steps) {
    const next = buildNextFiles(files, step);

    if (next.kind === 'refused') {
      return next;
    }

    files = next.files;
  }

  return {
    kind: 'edited',
    files: [...files.values()].toSorted((file, other) => (file.path < other.path ? -1 : 1)),
  };
}

type NextFiles<File> =
  | { readonly kind: 'next'; readonly files: ReadonlyMap<string, File> }
  | { readonly kind: 'refused'; readonly refusal: PathRefusal };

function buildNextFiles<File extends { readonly path: string }>(
  files: ReadonlyMap<string, File>,
  step: FileStep<File>,
): NextFiles<File> {
  if ('put' in step) {
    const path = step.put.path;
    const refusal = files.has(path) ? null : findPathRefusal(files, path);

    return refusal === null
      ? { kind: 'next', files: new Map([...files, [path, step.put]]) }
      : { kind: 'refused', refusal };
  }

  const path = 'move' in step ? step.move.path : step.remove.path;
  const held = files.get(path);

  if (held === undefined) {
    return { kind: 'refused', refusal: { kind: 'no-file', path } };
  }

  const others = new Map([...files].filter(([other]) => other !== path));

  if ('remove' in step) {
    return { kind: 'next', files: others };
  }

  const refusal = findPathRefusal(others, step.move.to);

  return refusal === null
    ? { kind: 'next', files: others.set(step.move.to, { ...held, path: step.move.to }) }
    : { kind: 'refused', refusal };
}

// Why no new file can go to the path, or null.
function findPathRefusal(files: ReadonlyMap<string, unknown>, path: string): PathRefusal | null {
  if (!isValidPath(path)) {
    return { kind: 'invalid-path', path };
  }

  const isTaken = [...files.keys()].some(
    (other) => other === path || other.startsWith(`${path}/`) || path.startsWith(`${other}/`),
  );

  return isTaken ? { kind: 'path-taken', path } : null;
}
