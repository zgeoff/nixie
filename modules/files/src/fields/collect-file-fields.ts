import { collectMarkedValues } from '@heynixie/kernel';

export interface FileField {
  readonly path: readonly (string | number)[];
  readonly fileID: string;
  readonly mediaTypes: readonly string[] | null;
  readonly maxBytes: number | null;
  readonly isShown: boolean;
}

// Each stored file a value names, in the fields its JSON Schema marks. A file under several fields at
// once is held to all of them.
export function collectFileFields(schema: unknown, value: unknown): readonly FileField[] {
  const found = collectMarkedValues(schema, value).flatMap((marked) =>
    marked.mark.kind === 'file' && typeof marked.value === 'string'
      ? [
          {
            path: marked.path,
            fileID: marked.value,
            mediaTypes: marked.mark.mediaTypes,
            maxBytes: marked.mark.maxBytes,
            isShown: marked.mark.isShown,
          },
        ]
      : [],
  );

  return collectMergedFields(found);
}

// One field per path, with the tightest limit, the types every field there takes, and shown when
// any field shows it.
function collectMergedFields(found: readonly FileField[]): readonly FileField[] {
  const byPath = new Map<string, FileField>();

  for (const entry of found) {
    const key = JSON.stringify(entry.path);
    const known = byPath.get(key);

    const merged =
      known === undefined
        ? entry
        : {
            ...known,
            mediaTypes: pickSharedTypes(known.mediaTypes, entry.mediaTypes),
            maxBytes: pickLowerLimit(known.maxBytes, entry.maxBytes),
            isShown: known.isShown || entry.isShown,
          };

    byPath.set(key, merged);
  }

  return [...byPath.values()];
}

function pickSharedTypes(
  left: readonly string[] | null,
  right: readonly string[] | null,
): readonly string[] | null {
  if (left === null || right === null) {
    return left ?? right;
  }

  const shared = left.flatMap((one) =>
    right.flatMap((other) => {
      if (isCoveringType(one, other)) {
        return [other];
      }

      return isCoveringType(other, one) ? [one] : [];
    }),
  );

  return [...new Set(shared)];
}

function isCoveringType(type: string, other: string): boolean {
  return type === other || (type.endsWith('/*') && other.startsWith(type.slice(0, -1)));
}

function pickLowerLimit(left: number | null, right: number | null): number | null {
  return left === null || right === null ? (left ?? right) : Math.min(left, right);
}
