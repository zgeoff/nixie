// An error's own message, for the person who runs nixie.
export function toReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
