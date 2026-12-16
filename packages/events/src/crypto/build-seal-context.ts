// The authenticated data each ciphertext is sealed with, so a ciphertext moved to another event,
// kind, attachment or attachment position fails to open. The payload is sealed with its event's
// attachment IDs, so a lost or added attachment row makes the payload fail to open.
export function buildSealContext(
  eventID: string,
  kind: string,
  part:
    | { readonly attachmentIDs: readonly string[] }
    | { readonly attachmentID: string; readonly position: number },
): string[] {
  if ('attachmentIDs' in part) {
    return ['payload', eventID, kind, JSON.stringify(part.attachmentIDs)];
  }

  return ['attachment', eventID, kind, part.attachmentID, String(part.position)];
}
