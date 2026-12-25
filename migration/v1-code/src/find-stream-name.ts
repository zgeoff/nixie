const STREAMS = ['stdout', 'stderr'] as const;

export type V1StreamName = (typeof STREAMS)[number];

// The stream of a v1 tool result that the file keeps whole, found anywhere in the result's opened
// fields as a stdout or stderr object that names the file; null for a file that the program wrote.
export function findStreamName(fields: unknown, fileID: string): V1StreamName | null {
  if (typeof fields !== 'object' || fields === null) {
    return null;
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(fields);

  const named = STREAMS.find((stream) =>
    entries.some(
      ([key, value]) =>
        key === stream &&
        typeof value === 'object' &&
        value !== null &&
        'file' in value &&
        value.file === fileID,
    ),
  );

  if (named !== undefined) {
    return named;
  }

  for (const [, value] of entries) {
    const found = findStreamName(value, fileID);

    if (found !== null) {
      return found;
    }
  }

  return null;
}
