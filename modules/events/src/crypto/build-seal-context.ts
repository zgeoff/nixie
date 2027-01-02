// The authenticated data each payload is sealed with, so a ciphertext moved to another event or kind
// fails to open. It holds the event's attachment IDs, so a lost or added attachment row makes the
// payload fail to open.
export function buildSealContext(
  eventID: string,
  kind: string,
  attachmentIDs: readonly string[],
): string[] {
  return ['payload', eventID, kind, JSON.stringify(attachmentIDs)];
}
