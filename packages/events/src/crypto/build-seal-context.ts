// The authenticated data each ciphertext is sealed with, so a ciphertext moved to another event,
// kind, attachment or attachment position fails to open.
export function buildSealContext(
  eventID: string,
  kind: string,
  attachment: { readonly attachmentID: string; readonly position: number } | null,
): string[] {
  if (attachment === null) {
    return ['payload', eventID, kind];
  }

  return ['attachment', eventID, kind, attachment.attachmentID, String(attachment.position)];
}
