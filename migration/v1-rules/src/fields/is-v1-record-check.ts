// The arguments of each v1 tool whose values are v1 record IDs. v2 gives each imported record a new
// ID, so no check on one carries over.
const V1_RECORD_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  'memory.recall': ['itemIDs'],
  'memory.remember': ['eventIDs', 'image.eventID'],
  'memory.edit': ['itemID', 'eventIDs'],
  'memory.retire': ['itemID'],
  'memory.pin': ['itemID'],
  'code.send-file': ['file'],
};

// Whether a v1 check reads an argument whose values are v1 record IDs, on any operation the fields
// name, or on any operation at all when they name none.
export function isV1RecordCheck(arg: unknown, operations: readonly string[] | null): boolean {
  const named = operations ?? Object.keys(V1_RECORD_ARGUMENTS);

  return (
    typeof arg === 'string' &&
    named.some((operation) => V1_RECORD_ARGUMENTS[operation]?.includes(arg) === true)
  );
}
