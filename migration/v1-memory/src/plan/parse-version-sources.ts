// v1 stores a version's sources as a JSON array of { eventID, kind, tool, task }, where eventID is
// a v1 record sequence.
export function parseVersionSources(column: string | null): readonly number[] {
  if (column === null) {
    return [];
  }

  const value: unknown = JSON.parse(column);

  if (!Array.isArray(value)) {
    throw new TypeError(`v1 version sources are not an array: ${column}`);
  }

  return value.map((source: unknown) => {
    if (
      typeof source !== 'object' ||
      source === null ||
      !('eventID' in source) ||
      typeof source.eventID !== 'number'
    ) {
      throw new Error(`a v1 version source has no eventID: ${column}`);
    }

    return source.eventID;
  });
}
