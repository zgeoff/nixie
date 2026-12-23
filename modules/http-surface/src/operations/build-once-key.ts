// The key of one press. The session's own ID comes first, so two sessions that send one ID make two
// presses.
export function buildOnceKey(sessionID: string, clientActionID: string): string {
  return `${sessionID}/${clientActionID}`;
}
