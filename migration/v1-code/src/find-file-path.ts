// The path a v1 tool result gave the file, found anywhere in its opened fields as an object with
// both the file's ID and a path; null when the fields name none.
export function findFilePath(fields: unknown, fileID: string): string | null {
  if (Array.isArray(fields)) {
    for (const item of fields) {
      const found = findFilePath(item, fileID);

      if (found !== null) {
        return found;
      }
    }

    return null;
  }

  if (typeof fields !== 'object' || fields === null) {
    return null;
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(fields);
  const file = entries.find(([key]) => key === 'file')?.[1];
  const path = entries.find(([key]) => key === 'path')?.[1];

  if (file === fileID && typeof path === 'string' && path !== '') {
    return path;
  }

  return findFilePath(
    entries.map(([, value]) => value),
    fileID,
  );
}
